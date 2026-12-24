import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useHass } from "./ha/HassContext";
import { onReset, store } from "./ha/store";
import { LOG_NAME } from "./automation";
import { norm } from "./discovery";
import { quoted } from "./format";

/* ------------------------------------------------------------------------- *
 * Verlauf: Läufe (wann lief ein Gerät, wie lange, wie viel Energie) aus dem
 * Leistungsverlauf und Ereignisse aus dem Logbuch von Home Assistant.
 * ------------------------------------------------------------------------- */

export interface Run {
  start: number; // ms
  end: number; // ms
  ongoing: boolean;
  kwh: number;
  avgW: number;
  maxW: number;
}

type HistoryPoint = { s: string; lu: number; lc?: number };
type HistoryResult = Record<string, HistoryPoint[]>;

/** Beginn des Kalendertags n Tage später – Tage mit Zeitumstellung haben 23 oder 25 Stunden */
export function addDays(ms: number, n: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + n);
  return d.getTime();
}

export function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * Läufe aus einem Leistungsverlauf. Ein Wert gilt bis zur nächsten Änderung.
 * Kurze Pausen (z. B. Regelung fährt kurz auf 0) werden zu einem Lauf zusammengefasst.
 */
export function computeRuns(points: { t: number; w: number }[], until: number, thresholdW = 30, mergeGapMs = 3 * 60_000): Run[] {
  type Open = Run & { ws: number; dur: number };
  const runs: Open[] = [];
  let cur: Open | null = null;
  for (let i = 0; i < points.length; i++) {
    const { t, w } = points[i];
    const next = i + 1 < points.length ? points[i + 1].t : until;
    const dt = Math.max(0, next - t);
    if (w > thresholdW) {
      if (cur && t - cur.end <= mergeGapMs) {
        cur.end = next;
      } else {
        if (cur) runs.push(cur);
        cur = { start: t, end: next, ongoing: false, kwh: 0, avgW: 0, maxW: 0, ws: 0, dur: 0 };
      }
      cur.ws += (w * dt) / 1000;
      cur.dur += dt;
      cur.maxW = Math.max(cur.maxW, w);
    }
  }
  if (cur) runs.push(cur);
  return runs.map(({ ws, dur, ...r }) => ({
    ...r,
    kwh: ws / 3.6e6,
    avgW: dur > 0 ? (ws * 1000) / dur : 0,
    ongoing: r.end >= until - 1000 && (points[points.length - 1]?.w ?? 0) > thresholdW,
  }));
}

export function fmtDuration(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 1) return "< 1 min";
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return `${h} h ${String(min % 60).padStart(2, "0")} min`;
}

export function fmtClock(ms: number): string {
  return new Date(ms).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
}

export function fmtDay(ms: number): string {
  const today = startOfDay(Date.now());
  const day = startOfDay(ms);
  if (day === today) return "Heute";
  if (day === addDays(today, -1)) return "Gestern";
  return new Date(ms).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" });
}

/** Beginn des heutigen Tages – springt um Mitternacht weiter. */
export function useToday(): number {
  const [today, setToday] = useState(() => startOfDay(Date.now()));
  useEffect(() => {
    // kurz nach Mitternacht neu rechnen (Timer kann nach Ruhezustand zu spät kommen → jede Minute prüfen)
    const timer = window.setInterval(() => setToday(startOfDay(Date.now())), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return today;
}

/* --------------------------------------------------------- Messreihen ---- */

export interface Sample {
  t: number;
  s: string;
}

/**
 * Verlauf je Entität im Speicher. Nach dem ersten Laden wird nur noch das Neue geholt –
 * sonst liest Home Assistant jede Minute dieselben Tage von der SD-Karte.
 */
interface Cached {
  from: number;
  until: number;
  samples: Sample[];
}
const cache = new Map<string, Cached>();
// andere Verbindung (Demo beendet, neu angemeldet) → anderes Haus
onReset.add(() => {
  cache.clear();
  logbook = undefined;
});
/** Spät geschriebene Werte: der Recorder speichert gebündelt, deshalb ein Stück überlappen */
const OVERLAP_MS = 60_000;

type Ws = <T>(msg: Record<string, unknown>) => Promise<T>;

export function mergeSamples(old: Sample[], fresh: Sample[], since: number): Sample[] {
  if (!fresh.length) return old;
  const keep = old.filter((x) => x.t < since);
  // Der erste neue Punkt ist der Zustand *am* Beginn der Abfrage – nur behalten, wenn er etwas Neues sagt
  const last = keep[keep.length - 1];
  const rest = fresh.filter((x, i) => !(i === 0 && last && x.s === last.s));
  return [...keep, ...rest];
}

export async function loadSamples(ws: Ws, ids: string[], from: number): Promise<Record<string, Sample[]>> {
  const now = Date.now();
  // unveränderte Vorgeschichte wiederverwenden, wenn sie weit genug zurückreicht
  const groups = new Map<number, string[]>();
  for (const id of ids) {
    const c = cache.get(id);
    const start = c && c.from <= from ? Math.max(from, c.until - OVERLAP_MS) : from;
    groups.set(start, [...(groups.get(start) ?? []), id]);
  }
  await Promise.all(
    [...groups].map(async ([start, list]) => {
      const res = await ws<HistoryResult>({
        type: "history/history_during_period",
        start_time: new Date(start).toISOString(),
        end_time: new Date(now).toISOString(),
        entity_ids: list,
        minimal_response: true,
        no_attributes: true,
        significant_changes_only: false,
      });
      for (const id of list) {
        const fresh = (res[id] ?? []).map((p) => ({ t: Math.max(start, (p.lc ?? p.lu) * 1000), s: p.s }));
        const c = cache.get(id);
        if (c && c.from <= from) cache.set(id, { from: c.from, until: now, samples: mergeSamples(c.samples, fresh, start) });
        else cache.set(id, { from, until: now, samples: fresh });
      }
    }),
  );
  const out: Record<string, Sample[]> = {};
  for (const id of ids) {
    const all = cache.get(id)?.samples ?? [];
    // Wert zu Beginn des Zeitraums mitnehmen
    let i = all.findIndex((x) => x.t > from);
    if (i < 0) i = all.length;
    const before = i > 0 ? [{ t: from, s: all[i - 1].s }] : [];
    out[id] = [...before, ...all.slice(i)];
  }
  return out;
}

/** Lädt beim Öffnen und danach jede Minute – aber nur, solange die Seite zu sehen ist */
function usePolling(load: () => void, ms = 60_000) {
  useEffect(() => {
    load();
    const visible = () => document.visibilityState === "visible" && load();
    const timer = window.setInterval(visible, ms);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [load, ms]);
}

/** Verlauf mehrerer Entitäten ab `from` */
export function useSamples(entityIds: (string | undefined)[], from: number) {
  const { ws, status } = useHass();
  const key = entityIds.filter(Boolean).join(",");
  const [data, setData] = useState<{ key: string; from: number; samples: Record<string, Sample[]>; until: number }>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  // Nur die Antwort der jüngsten Anfrage zählt – ältere (anderer Zeitraum) verwerfen
  const request = useRef(0);
  const load = useCallback(async () => {
    const req = ++request.current;
    if (!key || status !== "connected") return setLoading(false);
    setLoading(true);
    try {
      const samples = await loadSamples(ws, key.split(","), from);
      if (req !== request.current) return;
      setData({ key, from, samples, until: Date.now() });
      setError(undefined);
    } catch (err) {
      if (req === request.current) setError((err as { message?: string })?.message ?? "Verlauf nicht lesbar");
    } finally {
      if (req === request.current) setLoading(false);
    }
  }, [key, from, status, ws]);
  useEffect(() => () => void request.current++, [load]);
  usePolling(load);
  // Antwort zu anderen Entitäten oder anderem Zeitraum nie unter der neuen Überschrift zeigen
  const current = data && data.key === key && data.from === from ? data : undefined;
  return { samples: current?.samples, until: current?.until ?? Date.now(), loading, error, reload: load };
}

/** Läufe mehrerer Leistungssensoren ab `from`. Aktualisiert sich jede Minute. */
export function useRuns(entityIds: (string | undefined)[], from: number, thresholdW = 30) {
  const { samples, until, loading, error, reload } = useSamples(entityIds, from);
  const runs = useMemo(() => {
    const out: Record<string, Run[]> = {};
    for (const [id, list] of Object.entries(samples ?? {})) {
      const unit = String(store.states[id]?.attributes.unit_of_measurement ?? "W");
      const factor = unit === "kW" ? 1000 : unit === "MW" ? 1e6 : 1;
      const points = list.map((p) => ({ t: p.t, w: Number(p.s) * factor })).map((p) => ({ ...p, w: isFinite(p.w) ? p.w : 0 }));
      out[id] = computeRuns(points, until, thresholdW);
    }
    return out;
  }, [samples, until, thresholdW]);
  return { runs, loaded: !!samples, loading, error, reload };
}

/* --------------------------------------------------------- Ereignisse ---- */

export interface LogbookEntry {
  when: number;
  name?: string;
  message?: string;
  entity_id?: string;
  state?: string;
  domain?: string;
  source?: string;
  context_user_id?: string;
  context_event_type?: string;
  context_name?: string;
  context_message?: string;
  context_entity_id?: string;
  context_domain?: string;
  context_service?: string;
}

export type Category = "warmwasser" | "wallbox" | "batterie" | "heizung" | "automation" | "sonstiges";

export const CATEGORY_LABEL: Record<Category, string> = {
  warmwasser: "Warmwasser",
  wallbox: "Wallbox",
  batterie: "Batterie",
  heizung: "Heizung",
  automation: "Automationen",
  sonstiges: "Sonstiges",
};

const RE: [Category, RegExp][] = [
  ["warmwasser", /ac ?thor|acthor|my ?pv|elwa|warmwasser|heizstab|tubratherm|boiler/],
  ["wallbox", /wallbox|charger|ocpp|go ?e|goe|epro|free2move|ladestation|lademodus|auto (sofort )?laden/],
  ["batterie", /batter|encharge|akku|powerwall|hausspeicher/],
  ["heizung", /^climate |climate |heizung|thermostat|fenster|froeling|pellet|kessel|sommerbetrieb|heizzeit|abwesen/],
];

// Einträge, die im Verlauf nur stören
const NOISE = /^(sun|weather|update|person|zone|device_tracker|event|tts|conversation|backup|sensor\.backup|binary_sensor\.remote_ui|image|camera|media_player)\b/;

export function categorize(e: LogbookEntry, extra: Record<string, Category> = {}): Category {
  if (e.name === LOG_NAME) return "automation";
  if (e.entity_id && extra[e.entity_id]) return extra[e.entity_id];
  const text = norm(`${e.entity_id ?? ""} ${e.name ?? ""} ${e.message ?? ""} ${e.context_name ?? ""} ${e.context_entity_id ?? ""}`);
  for (const [cat, re] of RE) if (re.test(text)) return cat;
  const domain = e.domain ?? e.entity_id?.split(".")[0];
  if (domain === "automation" || domain === "script") return "automation";
  return "sonstiges";
}

export interface EventRow {
  key: string;
  first: number;
  last: number;
  count: number;
  category: Category;
  title: string;
  text: string;
  cause?: string;
  manual: boolean;
  decision: boolean;
}

/** Wer oder was hat es ausgelöst? Die Entscheidung eines eigenen Ablaufs nennt ihren Grund schon selbst. */
export function describeCause(e: LogbookEntry, userNames: Record<string, string>): { cause?: string; manual: boolean } {
  if (e.name === LOG_NAME) return { manual: false };
  if (e.context_event_type === "automation_triggered" && e.context_name) return { cause: `durch Automation ${quoted(e.context_name)}`, manual: false };
  if (e.context_event_type === "script_started" && e.context_name) return { cause: `durch Skript ${quoted(e.context_name)}`, manual: false };
  if (e.context_user_id) return { cause: `von Hand${userNames[e.context_user_id] ? ` (${userNames[e.context_user_id]})` : ""}`, manual: true };
  return { manual: false };
}

/** Logbuch-Texte von Home Assistant sind englisch – die häufigen übersetzen */
const PHRASES: [RegExp, string][] = [
  [/^triggered by /, "ausgelöst durch "],
  [/^triggered$/, "gestartet"],
  // Zigbee2MQTT: „mqtt topic zigbee2mqtt/Taster Flur/action“
  [/\bmqtt topic [^/]+\/(.+)\/action$/, "Tastendruck an „$1“"],
  [/\bmqtt topic /, "MQTT-Nachricht "],
  [/\bnumeric state of /, "Wert von "],
  [/\bstate of /, "Zustand von "],
  [/\btime pattern\b/, "Zeitraster"],
  [/\bHome Assistant starting\b/, "Start von Home Assistant"],
  [/\bHome Assistant stopping\b/, "Stopp von Home Assistant"],
  [/\bevent /, "Ereignis "],
  [/\bservice /, "Dienst "],
  [/\baction /, "Aktion "],
  [/\btemplate\b/, "Vorlage"],
  [/\bsun\b/, "Sonnenstand"],
  [/\btime\b/, "Uhrzeit"],
  [/^started$/, "gestartet"],
  [/^turned on$/, "eingeschaltet"],
  [/^turned off$/, "ausgeschaltet"],
];

export function translate(text: string): string {
  return PHRASES.reduce((t, [re, de]) => t.replace(re, de), text);
}

/** Gleiche Einträge mit höchstens diesem Abstand werden zu einer Zeile zusammengefasst */
const MERGE_GAP_MS = 20 * 60_000;

/**
 * Logbuch → Zeilen, neueste zuerst. Wiederkehrende gleiche Einträge (z. B. eine Automation, die
 * jede Minute läuft) werden zu einer Zeile mit Anzahl und Zeitspanne zusammengefasst.
 */
export function toRows(
  entries: LogbookEntry[],
  names: (id: string) => string,
  userNames: Record<string, string>,
  extra: Record<string, Category> = {},
  formatState: (id: string, state: string) => string = (_id, st) => stateText(st),
): EventRow[] {
  const rows: EventRow[] = [];
  const open = new Map<string, EventRow>();
  const sorted = [...entries].sort((a, b) => a.when - b.when);
  // Eigene Abläufe nennen selbst, was sie tun und warum. „ausgelöst durch …“ wäre dasselbe noch einmal, beim Dimmen auch fürs Loslassen
  const own = new Set(entries.flatMap((e) => (e.name === LOG_NAME && e.context_entity_id ? [e.context_entity_id] : [])));
  const reload = new Set<string>();
  for (const e of sorted) {
    if (e.entity_id && (NOISE.test(e.entity_id) || (own.has(e.entity_id) && e.message?.startsWith("triggered by ")))) continue;
    // Beim Speichern lädt Home Assistant den Ablauf neu: kurz nicht erreichbar, dann wieder wie vorher
    if (e.entity_id?.startsWith("automation.") && !e.message) {
      if (e.state === "unavailable") reload.add(e.entity_id);
      if (e.state === "unavailable" || reload.delete(e.entity_id)) continue;
    }
    // Skripte melden "started" und zusätzlich an/aus – das an/aus ist doppelt
    if (e.entity_id?.startsWith("script.") && e.state !== undefined && !e.message) continue;
    // Automationen: der Zustand an/aus ist aktivieren/deaktivieren, das Auslösen steht in message
    const category = categorize(e, extra);
    const decision = /^jotunland/i.test(e.name ?? "") && !!e.message && !e.entity_id?.startsWith("automation.") && !e.entity_id?.startsWith("script.");
    const title = e.name ?? (e.entity_id ? names(e.entity_id) : "Ereignis");
    // entity_ids in Meldungen ("Zustand von input_select.x") durch Namen ersetzen
    const message = e.message ? translate(e.message).replace(/\b[a-z_]+\.[a-z0-9_]+\b/g, (id) => names(id)) : undefined;
    const text = message ?? (e.state !== undefined ? `→ ${e.entity_id ? formatState(e.entity_id, e.state) : stateText(e.state)}` : "");
    const { cause, manual } = describeCause(e, userNames);
    const key = `${category}|${title}|${text}|${cause ?? ""}`;
    const t = e.when * 1000;
    const prev = open.get(key);
    if (prev && t - prev.last <= MERGE_GAP_MS) {
      prev.count++;
      prev.last = t;
      continue;
    }
    const row: EventRow = { key, first: t, last: t, count: 1, category, title, text, cause, manual, decision };
    open.set(key, row);
    rows.push(row);
  }
  return rows.sort((a, b) => b.last - a.last);
}

const STATE_DE: Record<string, string> = { on: "an", off: "aus", open: "offen", closed: "zu", heat: "Heizen", auto: "Automatik", unavailable: "nicht erreichbar", unknown: "unbekannt" };

export function stateText(s: string): string {
  return STATE_DE[s] ?? s;
}

/** Logbuch im Speicher – nach dem ersten Laden wird nur das Neue geholt */
let logbook: { from: number; until: number; entries: LogbookEntry[] } | undefined;

async function loadLogbook(ws: Ws, from: number): Promise<LogbookEntry[]> {
  const now = Date.now();
  const cached = logbook && logbook.from <= from ? logbook : undefined;
  const start = cached ? Math.max(from, cached.until - OVERLAP_MS) : from;
  const list = await ws<LogbookEntry[]>({ type: "logbook/get_events", start_time: new Date(start).toISOString(), end_time: new Date(now).toISOString() });
  const entries = cached ? [...cached.entries.filter((e) => e.when * 1000 < start), ...list.filter((e) => e.when * 1000 >= start)] : list;
  logbook = { from: cached?.from ?? from, until: now, entries };
  return entries.filter((e) => e.when * 1000 >= from);
}

export function useLogbook(from: number) {
  const { ws, status } = useHass();
  const [data, setData] = useState<{ from: number; entries: LogbookEntry[] }>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const request = useRef(0);

  const load = useCallback(async () => {
    const req = ++request.current;
    if (status !== "connected") return setLoading(false);
    setLoading(true);
    try {
      const entries = await loadLogbook(ws, from);
      if (req !== request.current) return;
      setData({ from, entries });
      setError(undefined);
    } catch (err) {
      if (req === request.current) setError((err as { message?: string })?.message ?? "Logbuch nicht lesbar");
    } finally {
      if (req === request.current) setLoading(false);
    }
  }, [from, status, ws]);
  useEffect(() => () => void request.current++, [load]);
  usePolling(load);
  const current = data?.from === from ? data : undefined;
  return { entries: current?.entries ?? EMPTY, loaded: !!current, loading, error, reload: load };
}
const EMPTY: LogbookEntry[] = [];

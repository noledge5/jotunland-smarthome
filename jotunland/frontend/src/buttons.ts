import { useCallback, useEffect, useRef, useState } from "react";
import { errorText, useHass } from "./ha/HassContext";
import { createStore } from "./ha/store";
import type { DeviceInfo } from "./ha/types";

/* ------------------------------------------------------------------------- *
 * Taster und Fernbedienungen. In Home Assistant haben sie meist keine Entität,
 * sondern „Geräte-Auslöser“ (device triggers) – bei Zigbee2MQTT sogar erst,
 * nachdem die Taste einmal gedrückt wurde. Deshalb hört der Baukasten mit.
 * ------------------------------------------------------------------------- */

/** Felder eines Geräte-Auslösers außer dem Gerät: domain, type, subtype … */
export type Press = Record<string, string | number>;
export const PRESS_KEYS = ["domain", "type", "subtype", "discovery_id", "unique_id"];

/** Ohne discovery_id: die ist seit HA 2024.2 veraltet und fehlt je nach Version */
export const pressKey = (p: Press) => `${p.type}|${p.subtype ?? ""}`;
/** Shelly sagt btn_down, btn_up und long_push button1, wo alle anderen press, release und long_press button_1 sagen */
const plain = (text: string) => text.toLowerCase().replace(/btn[ _]down/, "press").replace(/btn[ _]up/, "release").replace("push", "press").replace(/button(\d)/, "button $1");
const words = (p: Press) => plain(pressKey(p)).split(/[^a-z0-9]+/).filter(Boolean);
/** Welche Taste gemeint ist – ohne die Wörter, die nur sagen, wie sie gedrückt wird */
const keyOf = (p: Press) => words(p).filter((w) => !/^(action|click|remote|button|initial|long|hold|press|released?|stop|move|repeat)$/.test(w));
const numberOf = (p: Press) => keyOf(p).filter((w) => /^\d+$/.test(w));
const has = (p: Press, how: RegExp) => words(p).some((w) => how.test(w));
/** „1_hold“ und „1_single“ liegen auf derselben Taste */
const sameKey = (...l: [Press, Press]) => new Set(l.map((p) => keyOf(p).filter((w) => !/^(single|short)$/.test(w)).join())).size === 1;

/** Loslassen folgt jedem Halten von selbst */
export const isRelease = (p: Press) => has(p, /^(release|stop)/);
/** „long“, „1_hold“, „brightness_move_up“; Hue meldet beim Halten immer wieder „repeat“ */
export const isHold = (p: Press) => !isRelease(p) && has(p, /^(long|hold|move|repeat)$/) && !has(p, /^to$/);
/**
 * Das Loslassen, das zu diesem Halten gehört: „up_hold“ → „up_hold_release“, „brightness_move_up“ → „brightness_stop“.
 * undefined, wenn es kein Halten ist oder der Taster das Loslassen nicht meldet (viele kleine Funktaster).
 */
export function releaseOf(p: Press, all: Press[]): Press | undefined {
  // Schalter ohne Batterie (Friends of Hue) kennen nur „press_1“ und „release_1“, kein eigenes Halten
  const bare = !isHold(p) && !isRelease(p) && has(p, /^press$/) && !has(p, /^(short|single|double|triple|quadruple|quintuple)$/) && !all.some(isHold);
  if (!isHold(p) && !bare) return undefined;
  const mine = keyOf(p), long = (x: Press) => has(x, /^(long|hold)$/);
  // Hat ein Loslassen eine Nummer, haben sie alle eine: Weder „2_release“ noch „release“ gehört dann zu „1_hold“
  const shared = !all.some((x) => isRelease(x) && numberOf(x).length);
  // „up_press_release“ beendet nur einen kurzen Druck, „up_hold_release“ nur ein langes Halten
  const fits = all.filter((x) => isRelease(x) && (long(x) ? !bare : !has(x, /^press$/)) && keyOf(x).every((w) => mine.includes(w)) && (shared || numberOf(p).every((w) => keyOf(x).includes(w))));
  return fits.sort((a, b) => keyOf(b).length - keyOf(a).length || Number(long(b)) - Number(long(a)))[0];
}

/** Wohin eine Taste von sich aus weist: „Heller“, „Hoch“, „Ein“ – oder das Gegenteil */
export const wayOf = (p: Press): "up" | "down" | undefined => (has(p, /^(up|on|open|raise|plus|high|bright)$/) ? "up" : has(p, /^(down|off|close|lower|minus|low|dim)$/) ? "down" : undefined);
const PAIRS = [["up", "down"], ["on", "off"], ["open", "close"], ["raise", "lower"], ["plus", "minus"], ["high", "low"]];
const TURN = Object.fromEntries(PAIRS.flatMap(([a, b]) => [[a, b], [b, a]])) as Record<string, string | undefined>;
/** Die Gegentaste: „Heller“ ↔ „Dunkler“, „Ein“ ↔ „Aus“. Zigbee2MQTT kennt sie erst nach dem ersten Druck, der Name steht aber fest. */
export function oppositeOf(p: Press, all: Press[]): Press | undefined {
  const turn = (v: string | number | undefined) => String(v ?? "").split(/([^a-zA-Z]+)/).map((w) => TURN[w] ?? w).join("");
  const key = `${turn(p.type)}|${turn(p.subtype)}`;
  if (key === pressKey(p)) return undefined;
  return all.find((x) => pressKey(x) === key) ?? (p.domain === "mqtt" ? { domain: "mqtt", type: turn(p.type), subtype: turn(p.subtype) } : undefined);
}
/** Kurzes Drücken und langes Halten derselben Taste */
export const shortOf = (p: Press, all: Press[]) => all.find((x) => has(x, /^(single|short|click)$/) && !isRelease(x) && !isHold(x) && sameKey(x, p));
export const longOf = (p: Press, all: Press[]) => all.find((x) => isHold(x) && !!releaseOf(x, all) && sameKey(x, p));

/** Antwort von device_automation/trigger/list → nur Tasten. Auslöser mit entity_id gehören zu Lampen, Sensoren usw. */
export function pressesOf(list: Record<string, unknown>[]): Press[] {
  const out = new Map<string, Press>();
  for (const t of list) {
    if (t.entity_id !== undefined || typeof t.type !== "string" || typeof t.domain !== "string") continue;
    const p: Press = {};
    for (const k of PRESS_KEYS) if (typeof t[k] === "string" || typeof t[k] === "number") p[k] = t[k] as string | number;
    out.set(pressKey(p), p);
  }
  return [...out.values()];
}

/** Der Reihe nach: der erste Treffer gilt */
const HOW: [RegExp, string][] = [
  [/ (long|hold)( press)? release /, "nach langem Halten loslassen"],
  [/ (short press|short|press) release /, "kurz drücken und loslassen"],
  [/ double( press| click)? /, "doppelt drücken"],
  [/ triple( press| click)? /, "dreimal drücken"],
  [/ quadruple( press| click)? /, "viermal drücken"],
  [/ (long|hold)( press| click)? /, "lange halten"],
  [/ (single|short)( press| click)? /, "kurz drücken"],
  [/ (move )?(release|stop) /, "loslassen"],
  [/ move /, "lange halten"],
  [/ rotate left /, "nach links drehen"],
  [/ rotate right /, "nach rechts drehen"],
  [/ click /, "kurz drücken"],
  [/ (initial )?press /, "drücken"],
];
const WHERE: [RegExp, string][] = [
  [/ arrow left /, "Pfeil links"],
  [/ arrow right /, "Pfeil rechts"],
  [/ top left /, "Oben links"],
  [/ top right /, "Oben rechts"],
  [/ bottom left /, "Unten links"],
  [/ bottom right /, "Unten rechts"],
  [/ left right /, "Links und rechts"],
  [/ left cent(er|re) /, "Links und Mitte"],
  [/ cent(er|re) right /, "Mitte und rechts"],
  [/ left /, "Links"],
  [/ right /, "Rechts"],
  [/ top /, "Oben"],
  [/ bottom /, "Unten"],
  [/ (cent(er|re)|middle) /, "Mitte"],
  [/ both /, "Beide Tasten"],
  [/ all (?!zones)/, "Alle Tasten"],
  [/ wireless /, "Funktaste"],
];
const WHICH: [RegExp, string][] = [
  [/ (brightness up|dim up|bright|high) /, "„Heller“"],
  [/ (brightness down|dim down|dim|low) /, "„Dunkler“"],
  [/ brightness /, "Dimmen:"],
  [/ color temperature up /, "„Lichtfarbe +“"],
  [/ color temperature down /, "„Lichtfarbe –“"],
  [/ color temperature /, "Lichtfarbe:"],
  [/ volume up /, "„Lauter“"],
  [/ volume down /, "„Leiser“"],
  [/ arm all zones /, "„Alarm scharf“"],
  [/ arm day zones /, "„Alarm scharf, Tag“"],
  [/ arm night zones /, "„Alarm scharf, Nacht“"],
  [/ disarm /, "„Alarm aus“"],
  [/ (emergency|panic) /, "„Notruf“"],
  [/ power /, "„Ein/Aus“"],
  [/ plus /, "„+“"],
  [/ minus /, "„–“"],
  [/ on /, "„Ein“"],
  [/ off /, "„Aus“"],
  [/ toggle /, "„Umschalten“"],
  [/ open /, "„Öffnen“"],
  [/ close /, "„Schließen“"],
  [/ up /, "„Hoch“"],
  [/ down /, "„Runter“"],
];
/** Womit die Nummer gemeint ist; „l1“ und „s1“ sind Kanäle eines Wandschalters */
const NUMBER = / (?:(input|row|scene|recall|dots) )?[ls]?(\d{1,2})(?: and (\d{1,2}))? /;
const NUMBERED: Record<string, string> = { input: "Eingang", row: "Reihe", scene: "Szene", recall: "Szene", dots: "Punkte-Taste" };

/** „Taste 1 doppelt drücken“. Unbekanntes bleibt, wie das Gerät es nennt. */
export function pressLabel(p: Press): string {
  const raw = plain([String(p.type ?? "").replace(/^(action|click)$/, "").replace(/^remote_/, ""), p.subtype ?? ""].filter((x) => x !== "").join(" ").replace(/[\s_-]+/g, " "));
  let text = ` ${raw} `;
  const first = (rules: [RegExp, string][]) => {
    const r = rules.find(([re]) => re.test(text));
    if (r) text = text.replace(r[0], " ");
    return r?.[1];
  };
  const how = first(HOW);
  text = text.replace(/ (button|btn|turn|step)(?= )/g, "");
  const [found, kind, n, and] = NUMBER.exec(text) ?? [];
  if (found) text = text.replace(found, " ");
  const which = [n && `${NUMBERED[kind!] ?? "Taste"} ${n}${and ? ` und ${and}` : ""}`, first(WHERE), first(WHICH)].filter(Boolean).join(" ");
  if (text.trim() || (!which && !how)) return `„${raw}“`;
  const label = `${which} ${how ?? "drücken"}`.trim();
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/* ------------------------------------------------------------- Mithören -- */

/** Alle Tasten, die bisher bekannt sind, je Gerät */
export const pressStore = createStore<Record<string, Press[]>>({});
type Ws = ReturnType<typeof useHass>["ws"];
const listPresses = async (ws: Ws, id: string) => pressesOf(await ws<Record<string, unknown>[]>({ type: "device_automation/trigger/list", device_id: id }));
/** Tasten eines Geräts (neu) lesen. Klappt es nicht, bleibt, was bekannt war. */
const learn = (ws: Ws, id: string) => listPresses(ws, id).then((p) => pressStore.set((k) => ({ ...k, [id]: p })), () => undefined);
/** Vor dem Speichern noch einmal nachsehen, höchstens 2 s lang: Manche Taste kennt Zigbee2MQTT erst seit eben */
export const refreshPresses = (ws: Ws, ids: string[]) => Promise.race([Promise.all(ids.map((id) => learn(ws, id))), new Promise((r) => setTimeout(r, 2000))]);

/** Holt die Tasten der Geräte, die ein Ablauf schon nutzt */
export function usePresses(ids: string[]) {
  const { ws, status } = useHass();
  const known = pressStore.use(), open = ids.filter((id) => !known[id]).join();
  useEffect(() => {
    if (status !== "connected" || !open) return;
    for (const id of open.split(",")) void learn(ws, id);
  }, [ws, status, open]);
}

export interface Heard {
  device: string;
  press: Press;
  /** zählt hoch, damit derselbe Tastendruck zweimal zählt */
  n: number;
}
const BATCH = 8;
/** Zigbee2MQTT legt die Taste beim ersten Druck an – so lange braucht Home Assistant höchstens dafür */
const NEW_MS = [150, 400, 1000, 2500];
/** Wer die Taste beim Weitertippen noch hält, lässt sie erst los, wenn hier niemand mehr zuhört: dann noch einmal nachsehen */
const LATE_MS = [600, 2500];

/** Alle Tasten im Haus. Hört mit, solange die Komponente offen ist. */
export function useButtons() {
  const { ws, subscribe, devices, status } = useHass();
  const presses = pressStore.use();
  const [searched, setSearched] = useState(false);
  const [heard, setHeard] = useState<Heard>();
  const [error, setError] = useState<string>();
  const known = useRef(devices);
  known.current = devices;
  const subs = useRef(new Map<string, () => void>());
  const alive = useRef(true);
  const count = useRef(0);
  const connected = status === "connected";
  const any = Object.keys(devices).length > 0;

  const last = useRef<string>(undefined);
  const hear = useCallback((device: string, press: Press) => {
    if (!alive.current) return;
    last.current = device;
    setHeard({ device, press, n: ++count.current });
  }, []);

  /** Je Gerät ein eigenes Abo: ein ungültiger Auslöser würde sonst alle anderen mitreißen */
  const listen = useCallback(
    async (device: string, presses: Press[]) => {
      const off = await subscribe<{ variables?: { trigger?: { id?: string } } }>(
        { type: "subscribe_trigger", trigger: presses.map((p, i) => ({ ...p, trigger: "device", device_id: device, id: String(i) })) },
        (ev) => {
          const p = presses[Number(ev.variables?.trigger?.id)];
          if (p) hear(device, p);
        },
      ).catch(() => undefined);
      if (!off) return;
      if (!alive.current) return off();
      subs.current.get(device)?.();
      subs.current.set(device, off);
    },
    [subscribe, hear],
  );

  useEffect(() => {
    if (!connected || !any) return;
    alive.current = true;
    let stopped = false;
    const fresh: Record<string, Press[]> = {};
    setError(undefined);
    (async () => {
      const ids = Object.keys(known.current), found: Record<string, Press[]> = {};
      let failed = 0, last: unknown;
      for (let i = 0; i < ids.length && !stopped; i += BATCH)
        await Promise.all(ids.slice(i, i + BATCH).map((id) => listPresses(ws, id).then((p) => void (p.length && (found[id] = p)), (e) => void (failed++, (last = e)))));
      if (stopped) return;
      if (failed === ids.length) setError(errorText(last));
      // Was beim Suchen schon neu gedrückt wurde, behalten
      pressStore.set((old) => ({ ...old, ...found, ...fresh }));
      setSearched(true);
      for (const [id, p] of Object.entries(found)) if (!subs.current.has(id)) void listen(id, p);
    })();

    // Allererster Druck: Zigbee2MQTT meldet die Taste gerade erst an
    let off: (() => void) | undefined;
    subscribe<{ payload: string; retain?: number | boolean }>({ type: "mqtt/subscribe", topic: "+/device_automation/+/+/config" }, async (m) => {
      if (m.retain || !m.payload) return;
      let c: { subtype?: string; type?: string; device?: { identifiers?: string | string[] } };
      try {
        c = JSON.parse(m.payload);
      } catch {
        return;
      }
      const idents = [c.device?.identifiers ?? []].flat();
      for (const ms of NEW_MS) {
        await new Promise((r) => setTimeout(r, ms));
        if (stopped) return;
        const d = Object.values(known.current).find((x: DeviceInfo) => x.identifiers?.some(([, i]) => idents.includes(i)));
        const presses = d && (await listPresses(ws, d.id).catch(() => undefined));
        const p = presses?.find((x) => x.type === c.type && x.subtype === c.subtype);
        if (stopped || !d || !presses || !p) continue;
        fresh[d.id] = presses;
        pressStore.set((old) => ({ ...old, [d.id]: presses }));
        void listen(d.id, presses);
        hear(d.id, p);
        return;
      }
    }).then((u) => (stopped ? u() : (off = u)), () => undefined); // ohne MQTT nur die bekannten Tasten
    const mine = subs.current;
    return () => {
      stopped = true;
      alive.current = false;
      off?.();
      mine.forEach((u) => u());
      mine.clear();
      const id = last.current;
      if (id) LATE_MS.forEach((ms) => window.setTimeout(() => void learn(ws, id), ms));
    };
  }, [connected, any, ws, subscribe, listen, hear]);

  return { byDevice: presses, searched, heard, error };
}

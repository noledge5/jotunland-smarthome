import type { HassEntities } from "home-assistant-js-websocket";
import { complete, describeTrigger, entitiesOf, HOME, isWait, nameOf, type Cond, type Model, type Part, type Test, type Trigger } from "./automation";
import { isHold } from "./buttons";
import { cheapIn, momentOf, outlookOf, periodAt, PRICES, type Outlook } from "./cheap";
import { isDimmable } from "./dim";
import { dayKey } from "./roomPlan";
import { SUNLESS, sunStatusOf } from "./sun";
import type { Sample } from "./history";

/* ------------------------------------------------------------------------- *
 * Prüft einen Ablauf, bevor er gespeichert ist: Was gilt gerade? Wie oft wäre
 * er in den letzten Tagen gelaufen? Wo steckt ein Denkfehler? Rechnet mit
 * denselben Regeln wie Home Assistant (helpers/condition.py, triggers/*.py).
 * ------------------------------------------------------------------------- */

const MIN = 60_000;
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const offline = (s: string | undefined) => s === undefined || s === "unavailable" || s === "unknown";
const numeric = (s: string | undefined) => (s === undefined || s.trim() === "" ? NaN : Number(s));

/** Unter diesem Schlüssel steht der Wert: Thermostate haben Zustand *und* Raumtemperatur */
export const seriesOf = (x: { k: string }, id: string) => (x.k === "number" && id.startsWith("climate.") ? `${id}#temp` : id);
export type Read = (key: string) => string | undefined;
export const liveRead = (s: HassEntities): Read => (key) => {
  const [id, temp] = key.split("#");
  return temp ? (s[id]?.attributes.current_temperature == null ? undefined : String(s[id].attributes.current_temperature)) : s[id]?.state;
};

const beyond = (x: { op: "above" | "below"; value: number }, v: number) => (x.op === "above" ? v > x.value : v < x.value);
const clock = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

function testHolds(x: Test, read: Read): boolean {
  const ids = entitiesOf(x as Cond);
  if (x.k === "number") return ids.every((id) => beyond(x, numeric(read(seriesOf(x, id)))));
  return x.any ? ids.some((id) => read(id) === x.to) : ids.every((id) => read(id) === x.to);
}

/** Gilt diese Bedingung zu diesem Zeitpunkt? */
export function holds(c: Cond, read: Read, at: number, lastRun?: number): boolean {
  switch (c.k) {
    case "state": case "number": return testHolds(c, read);
    case "time": {
      const d = new Date(at), now = d.getHours() * 60 + d.getMinutes(), a = clock(c.from), b = clock(c.to);
      return a <= b ? now >= a && now < b : now >= a || now < b;
    }
    case "days": return c.days.includes(DAYS[new Date(at).getDay()]);
    case "dark": return read("sun.sun") === (c.dark ? "below_horizon" : "above_horizon");
    case "pause": return lastRun === undefined || at - lastRun >= c.min * MIN;
  }
}

/** Erste Bedingung, die den Lauf verhindert; −1 = er läuft */
export function blockedBy(m: Pick<Model, "conditions" | "any">, read: Read, at: number, lastRun?: number): number {
  const ok = m.conditions.map((c) => !complete(c) || holds(c, read, at, lastRun));
  const free = m.any ? m.conditions.findIndex((c, i) => c.k !== "pause" && ok[i]) : -1;
  return ok.findIndex((x, i) => !x && (free < 0 || m.conditions[i].k === "pause"));
}

/* ------------------------------------------------------- Rückblick -- */

export type Past = Record<string, Sample[]>;
export interface Shot {
  t: number;
  /** Auslöser */
  i: number;
  /** Gerät, das ihn ausgelöst hat */
  id?: string;
  /** Bedingung, die ihn verhindert hat */
  stop?: number;
}

function stateAt(list: Sample[] | undefined, t: number): string | undefined {
  if (!list) return undefined;
  let lo = 0, hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].t <= t) lo = mid + 1;
    else hi = mid;
  }
  return list[lo - 1]?.s;
}

/** Zeitpunkte, an denen ein Auslöser zwischen from und to anschlägt */
function shotsOf(t: Trigger, i: number, past: Past, from: number, to: number, o: Outlook): Shot[] {
  const out: Shot[] = [];
  const add = (at: number, id?: string) => at >= from && at <= to && out.push({ t: at, i, ...(id ? { id } : {}) });
  if (t.k === "time") {
    const d = new Date(from);
    d.setHours(Number(t.at.slice(0, 2)), Number(t.at.slice(3, 5)), 0, 0);
    for (; d.getTime() <= to; d.setDate(d.getDate() + 1)) add(d.getTime());
  } else if (t.k === "cheap") {
    for (let a = periodAt(t, from); a <= to; a = periodAt(t, a, 1)) {
      const x = cheapIn(t, o, a);
      if (x.ct !== undefined) add(momentOf(t, x));
    }
  } else if (t.k === "sun") {
    const list = past["sun.sun"] ?? [], want = t.event === "sunset" ? "below_horizon" : "above_horizon";
    list.forEach((x, k) => k && x.s === want && list[k - 1].s !== want && !offline(list[k - 1].s) && add(x.t + t.offset * MIN));
  } else if (t.k === "state" || t.k === "number") {
    const hits = t.k === "state" ? (s: string) => s === t.to : (s: string) => beyond(t, numeric(s));
    for (const id of entitiesOf(t)) {
      const list = past[seriesOf(t, id)] ?? [];
      // Messwert: erst „scharf“, wenn er einmal auf der anderen Seite lag. Der erste Punkt ist der Stand zu Beginn.
      let armed = t.k === "number" && list.length > 0 && !Number.isNaN(numeric(list[0].s)) && !hits(list[0].s);
      for (let k = 1; k < list.length; k++) {
        const x = list[k];
        if (t.k === "number") {
          if (Number.isNaN(numeric(x.s))) continue;
          if (!hits(x.s)) {
            armed = true;
            continue;
          }
          if (!armed) continue;
          armed = false;
        } else if (!hits(x.s) || hits(list[k - 1].s) || offline(list[k - 1].s)) continue;
        const end = t.min ? list.find((y, n) => n > k && !hits(y.s)) : undefined;
        if (!end || end.t >= x.t + t.min * MIN) add(x.t + t.min * MIN, id);
      }
    }
  }
  return out;
}

/** Wann wäre der Ablauf gelaufen, und wann hätte ihn eine Bedingung verhindert? o: Börsenpreise und Sonnenstrom dieser Tage */
export function simulate(m: Pick<Model, "triggers" | "conditions" | "any">, past: Past, from: number, to: number, o: Outlook = { days: {}, suns: [] }): Shot[] {
  let last: number | undefined;
  return m.triggers
    .filter(complete)
    .flatMap((t) => shotsOf(t, m.triggers.indexOf(t), past, from, to, o))
    .sort((a, b) => a.t - b.t)
    .map((x) => {
      const stop = blockedBy(m, (key) => stateAt(past[key], x.t), x.t, last);
      if (stop >= 0) return { ...x, stop };
      last = x.t;
      return x;
    });
}

/** Was für den Rückblick aus dem Verlauf gebraucht wird */
export function neededSeries(m: Pick<Model, "triggers" | "conditions">): string[] {
  const out = new Set<string>();
  for (const x of [...m.triggers, ...m.conditions]) {
    if (!complete(x)) continue;
    if (x.k === "sun" || x.k === "dark") out.add("sun.sun");
    else for (const id of entitiesOf(x)) out.add(seriesOf(x, id));
  }
  return [...out];
}

/* -------------------------------------------------------- Denkfehler -- */

export interface Hint {
  part: Part;
  i: number;
  /** warn: so läuft er nicht wie gedacht; info: gut zu wissen */
  tone: "warn" | "info";
  text: string;
}

/** Hinweise zu einzelnen Schritten – nur, was sich sicher sagen lässt */
export function hints(m: Model, s: HassEntities): Hint[] {
  const out: Hint[] = [];
  const say = (part: Part, i: number, tone: Hint["tone"], text: string) => out.push({ part, i, tone, text });
  const read = liveRead(s);
  const all = m.conditions.filter(() => !m.any); // bei „Eines genügt“ schließt sich nichts aus
  const window = all.find((c) => c.k === "time" && complete(c)) as Extract<Cond, { k: "time" }> | undefined;
  const dark = all.find((c) => c.k === "dark") as Extract<Cond, { k: "dark" }> | undefined;

  for (const part of ["triggers", "conditions", "actions"] as const)
    m[part].forEach((x, i) => {
      const gone = entitiesOf(x).filter((id) => !s[id]);
      if (gone.length) say(part, i, "warn", `${gone.join(", ")} gibt es in Home Assistant nicht mehr.`);
      else {
        const off = entitiesOf(x).filter((id) => s[id].state === "unavailable");
        if (off.length) say(part, i, "info", `${off.map((id) => nameOf(s, id)).join(", ")}: gerade nicht erreichbar.`);
      }
    });

  m.triggers.forEach((t, i) => {
    if (!complete(t)) return;
    if (t.k === "number" && t.entity !== HOME && entitiesOf(t).length === 1) {
      const v = numeric(read(seriesOf(t, t.entity)));
      if (beyond(t, v)) say("triggers", i, "info", `Liegt gerade schon ${t.op === "above" ? "darüber" : "darunter"}. Er startet erst, wenn der Wert wieder ${t.op === "above" ? "von unten" : "von oben"} kommt.`);
    }
    if (t.k === "time") {
      const at = new Date();
      at.setHours(Number(t.at.slice(0, 2)), Number(t.at.slice(3, 5)), 0, 0);
      if (window && !holds(window, read, at.getTime())) say("triggers", i, "warn", `Liegt außerhalb von ${window.from}–${window.to} Uhr – so startet er nie.`);
    }
    if (t.k === "cheap") {
      if (!s[PRICES]) say("triggers", i, "warn", "Home Assistant kennt die Preise noch nicht. Einmal in der Einrichtung die Automationen aktualisieren, dann schon.");
      else if (!outlookOf(s).days[dayKey(new Date())]) say("triggers", i, "warn", "Die Börsenpreise von heute fehlen gerade. Kommen sie nicht mehr, startet er so spät wie möglich.");
      else if (window) say("triggers", i, "warn", `Läuft nur, wenn die günstigste Zeit zufällig zwischen ${window.from} und ${window.to} Uhr liegt. Stell den Zeitraum besser hier ein.`);
      else if (t.sun && sunStatusOf(s) !== "da") say("triggers", i, "info", SUNLESS[sunStatusOf(s) as keyof typeof SUNLESS]);
    }
    if (t.k === "button" && !t.release && isHold(t.press) && m.actions.some((a) => a.k === "dim")) say("triggers", i, "info", "Der Taster meldet kein Loslassen: Jedes Halten macht eine Stufe.");
    if (t.k === "sun" && dark) {
      // Kurz vor Untergang und kurz nach Aufgang ist es hell; genau am Umschlag ist es Zufall
      const isDark = t.event === "sunset" ? t.offset > 0 : t.offset < 0;
      if (!t.offset) say("triggers", i, "warn", `In diesem Moment wechselt „dunkel“ gerade. Lass die Bedingung weg, der Auslöser genügt.`);
      else if (isDark !== dark.dark) say("triggers", i, "warn", `Da ist es noch ${dark.dark ? "hell" : "dunkel"} – so startet er nie.`);
    }
  });

  if (window && window.from > window.to && all.some((c) => c.k === "days")) say("conditions", m.conditions.findIndex((c) => c.k === "days"), "info", "Nach Mitternacht zählt schon der nächste Tag.");
  all.forEach((c, i) => {
    if (!complete(c) || (c.k !== "state" && c.k !== "number")) return;
    const clash = all.slice(0, i).some((d) => {
      if (d.k === "state" && c.k === "state") return !d.any && !c.any && d.to !== c.to && entitiesOf(d).some((id) => entitiesOf(c).includes(id));
      if (d.k === "number" && c.k === "number" && d.op !== c.op && entitiesOf(d).some((id) => entitiesOf(c).includes(id))) return (d.op === "above" ? d.value : c.value) >= (d.op === "above" ? c.value : d.value);
      return false;
    });
    if (clash) say("conditions", i, "warn", "Widerspricht einer Bedingung darüber – so läuft er nie.");
  });

  m.conditions.forEach((c, i) => {
    if (c.k === "pause" && m.triggers.length > 0 && m.triggers.every((t) => t.k === "cheap" && c.min > t.len)) say("conditions", i, "warn", "Lass sie weg: Er läuft ohnehin nur einmal je Zeitraum, und liegt die günstigste Zeit früher als am Vortag, fiele er damit aus.");
  });

  const held = m.actions.findIndex((a) => a.k === "dim" && a.hold);
  m.actions.forEach((a, i) => {
    if (!complete(a)) return;
    if (held >= 0 && i > held) say("actions", i, "warn", "Kommt nicht mehr dran: Beim Loslassen endet der Ablauf.");
    if (a.k === "dim") {
      const rigid = entitiesOf(a).filter((id) => s[id] && s[id].state !== "unavailable" && !isDimmable(s[id]));
      if (rigid.length) say("actions", i, "warn", `${rigid.map((id) => nameOf(s, id)).join(" und ")} ${rigid.length > 1 ? "lassen" : "lässt"} sich nur ein- und ausschalten, nicht dimmen.`);
    }
    if (isWait(a) && i === m.actions.length - 1 && i > 0) say("actions", i, "info", "Danach kommt kein Schritt mehr. Was soll nach dem Warten passieren?");
    if (a.k === "do" && a.service === "toggle" && m.triggers.some((t) => t.k === "state" && entitiesOf(t).some((id) => entitiesOf(a).includes(id)))) say("actions", i, "warn", "Schaltet dasselbe Gerät um, das ihn auslöst – das kann endlos hin und her gehen.");
    if (a.k === "notify" && /\[Wert\]/.test(`${a.title}${a.message}`) && !m.triggers.some((t) => t.k === "number")) say("actions", i, "info", "[Wert] braucht einen Messwert als Auslöser.");
    if (a.k === "notify" && /\[Ende\]/.test(`${a.title}${a.message}`) && !m.triggers.some((t) => t.k === "cheap")) say("actions", i, "info", "[Ende] braucht „Günstigste Zeit“ als Auslöser.");
    if (a.k === "notify" && /\[Gerät\]/.test(`${a.title}${a.message}`) && m.triggers.length > 0 && !m.triggers.some((t) => t.k === "state" || t.k === "number")) say("actions", i, "info", `[Gerät] wird hier zu „Ein Gerät“: „${describeTrigger(m.triggers[0], s)}“ nennt keines.`);
  });
  return out;
}

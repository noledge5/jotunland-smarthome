import type { HassEntities, HassEntity } from "home-assistant-js-websocket";
import { fmtNum, fmtState, fmtUnit, name, quoted } from "./format";
import { deviceNames } from "./ha/store";
import { longOf, oppositeOf, PRESS_KEYS, pressKey, pressLabel, releaseOf, shortOf, wayOf, type Press } from "./buttons";
import { CHEAP_END, cheapGuard, cheapTrigger, isCheapGuard, nextCheap, outlookOf, readCheap, SHORTEST, spanOf, wholeDay, type Cheap } from "./cheap";
import { buildDim, isDimmable, PACE, readDim, same, STAIR } from "./dim";

/* ------------------------------------------------------------------------- *
 * Baukasten „Wenn → Nur wenn → Dann“. Gespeichert wird eine normale
 * Home-Assistant-Automation (automations.yaml), die auch der HA-Editor kennt.
 * parse() liest nur zurück, was der Baukasten vollständig versteht – sonst
 * ginge beim Speichern etwas verloren, das jemand im HA-Editor ergänzt hat.
 * ------------------------------------------------------------------------- */

export type Op = "above" | "below";
/** both: beim Halten im Wechsel, je Druck reihum */
export type Way = "up" | "down" | "both";
/** Prüfung an einem Gerät. more: gleichartige Geräte im selben Schritt; want: Art, die eine Vorlage erwartet (nur bis zur Auswahl) */
export type StateTest = { k: "state"; entity: string; more?: string[]; /** eines genügt statt alle */ any?: boolean; to: string; want?: string[] };
export type NumberTest = { k: "number"; entity: string; more?: string[]; op: Op; value: number; want?: string[] };
export type Test = StateTest | NumberTest;
export type Trigger =
  /** min: so viele Minuten muss es gelten (0 = sofort). Bei mehreren Geräten genügt immer eines. */
  | (StateTest & { min: number })
  | (NumberTest & { min: number })
  | { k: "time"; at: string }
  /** Taster oder Fernbedienung; press leer = Taste noch nicht gewählt. release nur beim Dimmen: so meldet er das Loslassen */
  | { k: "button"; device: string; press: Press; release?: Press }
  /** offset in Minuten, negativ = vorher */
  | { k: "sun"; event: "sunrise" | "sunset"; offset: number }
  /** billigste Stunden am Stück */
  | ({ k: "cheap" } & Cheap);
export type Cond =
  | StateTest
  | NumberTest
  | { k: "time"; from: string; to: string }
  | { k: "days"; days: string[] }
  | { k: "dark"; dark: boolean }
  /** Mindestabstand zum letzten Lauf; gilt immer, auch wenn sonst eine Bedingung genügt */
  | { k: "pause"; min: number };
export type Action =
  | { k: "do"; entity: string; more?: string[]; service: string; value?: number | string; /** Lichtfarbe */ kelvin?: number; want?: string[] }
  /** Licht dimmen. hold: gleitet, bis die Taste losgelassen wird (step = Prozent je Takt); sonst macht jeder Druck eine Stufe von step Prozent */
  | { k: "dim"; entity: string; more?: string[]; dir: Way; step: number; hold?: boolean; want?: string[] }
  | { k: "notify"; title: string; message: string }
  | { k: "wait"; min: number }
  /** min: so lange muss es gelten; max: spätestens dann geht es weiter – oder mit stop nicht */
  | { k: "until"; test: Test; min: number; max: number; stop?: boolean };
export type Step = Trigger | Cond | Action;
export type Part = "triggers" | "conditions" | "actions";

export interface Model {
  alias: string;
  description?: string;
  mode?: string;
  triggers: Trigger[];
  conditions: Cond[];
  /** eine Bedingung genügt statt alle */
  any?: boolean;
  actions: Action[];
}
export type Config = Record<string, unknown>;

export const ID_PREFIX = "jotunland_eigen_";
export const LOG_NAME = "Jotunland Automation";
export const SURPLUS = "sensor.jotunland_pv_ueberschuss";
/** Lademodus der Wallbox aus dem Paket */
export const CHARGE_MODE = "input_select.jotunland_wallbox_modus";
export const AWAY = "input_boolean.jotunland_abwesend";
export const MELDEN = "script.jotunland_melden";
/** Zustand = Anzahl der Personen, die zuhause sind */
export const HOME = "zone.home";
export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
export const DAY_DE: Record<string, string> = { mon: "Mo", tue: "Di", wed: "Mi", thu: "Do", fri: "Fr", sat: "Sa", sun: "So" };

export const emptyModel = (): Model => ({ alias: "", triggers: [], conditions: [], actions: [] });
export const newId = () => `${ID_PREFIX}${Date.now().toString(36)}`;
const domainOf = (id: string) => id.split(".")[0];
/** Alle Geräte eines Schritts */
export const entitiesOf = (x: Step): string[] => (x.k === "until" ? entitiesOf(x.test) : "entity" in x && x.entity ? [x.entity, ...(x.more ?? [])] : []);
export const isWait = (a: Action) => a.k === "wait" || a.k === "until";

/* ------------------------------------------------------------ Bausteine -- */

export interface Service {
  service: string;
  /** Auswahl im Baukasten */
  label: string;
  /** „Stehlampe einschalten“ */
  verb: string;
  field?: { key: string; label: string; unit?: string; min?: number; max?: number; step?: number; start?: number; optional?: boolean; options?: boolean };
  fixed?: Record<string, unknown>;
}
const ON: Service = { service: "turn_on", label: "Einschalten", verb: "einschalten" };
const OFF: Service = { service: "turn_off", label: "Ausschalten", verb: "ausschalten" };
const TOGGLE: Service = { service: "toggle", label: "Umschalten", verb: "umschalten" };
const PICK: Service = { service: "select_option", label: "Auswählen", verb: "auf", field: { key: "option", label: "Einstellung", options: true } };
const SET: Service = { service: "set_value", label: "Wert", verb: "auf", field: { key: "value", label: "Wert" } };
const PRESS: Service = { service: "press", label: "Drücken", verb: "drücken" };

export const SERVICES: Record<string, Service[]> = {
  light: [{ ...ON, field: { key: "brightness_pct", label: "Helligkeit", unit: "%", min: 1, max: 100, step: 1, start: 60, optional: true } }, OFF, TOGGLE],
  switch: [ON, OFF, TOGGLE],
  input_boolean: [ON, OFF, TOGGLE],
  fan: [ON, OFF, TOGGLE],
  humidifier: [ON, OFF, TOGGLE],
  climate: [
    { service: "set_temperature", label: "Temperatur", verb: "auf", field: { key: "temperature", label: "Solltemperatur", unit: "°C", min: 5, max: 30, step: 0.5, start: 20 } },
    { service: "set_hvac_mode", label: "Aus", verb: "ausschalten", fixed: { hvac_mode: "off" } },
    { service: "set_hvac_mode", label: "Heizen", verb: "wieder heizen lassen", fixed: { hvac_mode: "heat" } },
  ],
  cover: [
    { service: "open_cover", label: "Öffnen", verb: "öffnen" },
    { service: "close_cover", label: "Schließen", verb: "schließen" },
    { service: "set_cover_position", label: "Position", verb: "auf", field: { key: "position", label: "Position", unit: "%", min: 0, max: 100, step: 5, start: 50 } },
    { service: "stop_cover", label: "Anhalten", verb: "anhalten" },
  ],
  // Aufschließen fehlt mit Absicht: das soll kein Ablauf von allein tun
  lock: [{ service: "lock", label: "Verriegeln", verb: "verriegeln" }],
  media_player: [OFF, { service: "media_pause", label: "Pausieren", verb: "pausieren" }, { service: "media_play", label: "Abspielen", verb: "abspielen lassen" }, ON],
  vacuum: [{ service: "start", label: "Saugen", verb: "saugen lassen" }, { service: "return_to_base", label: "Zur Station", verb: "zur Station schicken" }],
  input_select: [PICK],
  select: [PICK],
  input_number: [SET],
  number: [SET],
  button: [PRESS],
  input_button: [PRESS],
  scene: [{ service: "turn_on", label: "Aktivieren", verb: "aktivieren" }],
  script: [{ service: "turn_on", label: "Starten", verb: "starten" }],
};

/** Welcher Eintrag aus SERVICES gemeint ist – „Aus“ und „Heizen“ nutzen denselben Dienst mit festem Wert */
export function serviceOf(a: { entity: string; service: string; value?: number | string }): Service | undefined {
  const list = (SERVICES[domainOf(a.entity)] ?? []).filter((s) => s.service === a.service);
  return list.find((s) => s.fixed && Object.values(s.fixed)[0] === a.value) ?? list.find((s) => !s.fixed);
}

/* Zustände in Worten: [„… geht auf“ (Ereignis), „… ist offen“ (Bedingung)] */
type Words = Record<string, [event: string, is: string]>;
const ONOFF: Words = { on: ["geht an", "ist an"], off: ["geht aus", "ist aus"] };
const OPEN: Words = { on: ["wird geöffnet", "ist offen"], off: ["wird geschlossen", "ist zu"] };
const MOTION: Words = { on: ["erkennt Bewegung", "erkennt Bewegung"], off: ["erkennt keine Bewegung mehr", "erkennt keine Bewegung"] };
const GAS: Words = { on: ["meldet Gas", "meldet Gas"], off: ["meldet kein Gas mehr", "meldet kein Gas"] };
const RUNS: Words = { on: ["läuft an", "läuft"], off: ["hört auf zu laufen", "steht still"] };
const BY_CLASS: Record<string, Words> = {
  window: OPEN, door: OPEN, opening: OPEN, garage_door: OPEN,
  motion: MOTION, occupancy: MOTION, presence: MOTION, moving: MOTION, vibration: MOTION,
  moisture: { on: ["meldet Wasser", "meldet Wasser"], off: ["ist wieder trocken", "ist trocken"] },
  smoke: { on: ["meldet Rauch", "meldet Rauch"], off: ["meldet keinen Rauch mehr", "meldet keinen Rauch"] },
  gas: GAS, carbon_monoxide: GAS,
  problem: { on: ["meldet eine Störung", "meldet eine Störung"], off: ["ist wieder in Ordnung", "ist in Ordnung"] },
  connectivity: { on: ["ist wieder verbunden", "ist verbunden"], off: ["verliert die Verbindung", "ist getrennt"] },
  battery: { on: ["wird schwach", "ist schwach"], off: ["ist wieder voll", "ist in Ordnung"] },
  running: RUNS, power: RUNS,
  lock: { on: ["wird entriegelt", "ist entriegelt"], off: ["wird verriegelt", "ist verriegelt"] },
};
const BY_DOMAIN: Record<string, Words> = {
  cover: { open: ["wird geöffnet", "ist offen"], closed: ["wird geschlossen", "ist zu"] },
  lock: { locked: ["wird verriegelt", "ist verriegelt"], unlocked: ["wird entriegelt", "ist entriegelt"] },
  person: { home: ["kommt nach Hause", "ist zuhause"], not_home: ["geht weg", "ist weg"] },
  climate: { off: ["wird ausgeschaltet", "ist aus"], heat: ["wird auf Heizen gestellt", "steht auf Heizen"], auto: ["wird auf Automatik gestellt", "steht auf Automatik"] },
  media_player: { playing: ["spielt", "spielt"], paused: ["pausiert", "ist pausiert"], off: ["geht aus", "ist aus"] },
  vacuum: { cleaning: ["fängt an zu saugen", "ist am Saugen"], docked: ["kommt an der Station an", "steht an der Station"], error: ["meldet eine Störung", "meldet eine Störung"] },
};

export function stateWords(e: HassEntity | undefined, id: string): Words {
  if (id === AWAY) return { on: ["wird eingeschaltet", "ist an"], off: ["wird ausgeschaltet", "ist aus"] };
  const d = domainOf(id);
  const options = e?.attributes.options as string[] | undefined;
  if ((d === "input_select" || d === "select") && options) return Object.fromEntries(options.map((o) => [o, [`wechselt auf „${o}“`, `steht auf „${o}“`]]));
  if (d === "climate") {
    const modes = (e?.attributes.hvac_modes as string[] | undefined) ?? Object.keys(BY_DOMAIN.climate);
    return Object.fromEntries(Object.entries(BY_DOMAIN.climate).filter(([m]) => modes.includes(m)));
  }
  return BY_DOMAIN[d] ?? (d === "binary_sensor" ? BY_CLASS[String(e?.attributes.device_class ?? "")] : undefined) ?? ONOFF;
}

/* ---------------------------------------------------------- Beschreibung -- */

export function minutes(m: number): string {
  const sec = Math.round(m * 60);
  if (sec < 60) return `${sec} s`;
  if (sec % 3600 === 0) return `${sec / 3600} Std.`;
  if (m < 120) return `${fmtNum(m, sec % 60 ? 1 : 0)} min`;
  return `${Math.floor(m / 60)} Std. ${Math.round(m % 60)} min`;
}
export const nameOf = (s: HassEntities, id: string) => (id === SURPLUS ? "PV-Überschuss" : name(s[id], id));
export const unitOf = (s: HassEntities, id: string): string => (id.startsWith("climate.") ? "°C" : String(s[id]?.attributes.unit_of_measurement ?? ""));

/** „Fenster Bad oder Fenster Küche“; ab vier Geräten „…, … und 2 weitere“, kurz schon ab drei „Fenster Bad +2“ */
export function namesOf(s: HassEntities, x: Step, word: "und" | "oder", brief?: boolean): string {
  const l = entitiesOf(x).map((id) => nameOf(s, id));
  if (brief && l.length > 2) return `${l[0]} +${l.length - 1}`;
  if (l.length > 3) l.splice(2, l.length, `${l.length - 2} weitere`);
  const last = l.pop()!;
  return l.length ? `${l.join(", ")} ${word} ${last}` : last;
}
const PLURAL: Record<string, string> = { ist: "sind", geht: "gehen", steht: "stehen", erkennt: "erkennen", meldet: "melden", spielt: "spielen", läuft: "laufen" };
/** Verb voran („ist zu“), in der Mehrzahl oder am Ende eines Nebensatzes („zu ist“) */
const verb = (words: string, many: boolean, last = false) => {
  const [v, ...rest] = words.split(" ");
  const w = many ? PLURAL[v] ?? v : v;
  return (last ? [...rest, w] : [w, ...rest]).join(" ");
};
/** Anwesenheit steckt in der Zahl der Personen zuhause */
const presence = (x: NumberTest): boolean | undefined => (x.entity !== HOME ? undefined : x.op === "below" && x.value === 1 ? false : x.op === "above" && x.value === 0 ? true : undefined);

function describeTest(x: Test, s: HassEntities, last = false): string {
  const many = !!x.more?.length && !(x.k === "state" && x.any);
  if (x.k === "state") return `${namesOf(s, x, many ? "und" : "oder")} ${verb(stateWords(s[x.entity], x.entity)[x.to]?.[1] ?? `ist „${x.to}“`, many, last)}`;
  const there = presence(x);
  if (there !== undefined) return last ? (there ? "jemand da ist" : "niemand mehr da ist") : there ? "Jemand ist da" : "Niemand ist da";
  return `${namesOf(s, x, "und")} ${x.op === "above" ? "über" : "unter"} ${fmtUnit(x.value, unitOf(s, x.entity))}${last ? (many ? " liegen" : " liegt") : ""}`;
}

export function describeTrigger(t: Trigger, s: HassEntities, brief?: boolean): string {
  const gap = missing(t);
  if (gap && t.k !== "button" && t.k !== "cheap") return gap;
  switch (t.k) {
    case "time":
      return `Um ${t.at} Uhr`;
    case "sun": {
      const at = t.event === "sunset" ? "Sonnenuntergang" : "Sonnenaufgang";
      return t.offset ? `${minutes(Math.abs(t.offset))} ${t.offset < 0 ? "vor" : "nach"} ${at}` : `Bei ${at}`;
    }
    case "cheap": {
      const when = t.end ? "Nach der günstigsten Zeit" : "Zur günstigsten Zeit";
      return brief ? when : gap ? `${when}: ${gap}` : `${when}${t.sun ? " mit Sonne" : ""} (${minutes(t.len)}${wholeDay(t) ? "" : ` zwischen ${t.from} und ${t.to} Uhr`})`;
    }
    case "button": {
      if (!t.device) return gap;
      const label = pressLabel(t.press);
      return `${deviceNames.get(t.device) ?? "Unbekannter Taster"}: ${gap || (/^(Kurz|Lange|Doppelt|Dreimal|Viermal|Drücken|Loslassen|Nach) ?/.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label)}`;
    }
    case "state": {
      const w = stateWords(s[t.entity], t.entity)[t.to];
      const who = namesOf(s, t, "oder", brief);
      return t.min ? `${who} ${w?.[1] ?? `ist „${t.to}“`} – seit ${minutes(t.min)}` : `${who} ${w?.[0] ?? `wechselt auf „${t.to}“`}`;
    }
    case "number": {
      const there = presence(t);
      const what = there !== undefined ? (there ? "Der Erste kommt nach Hause" : t.min ? "Niemand ist mehr da" : "Der Letzte geht") : `${namesOf(s, t, "oder", brief)} ${t.op === "above" ? "über" : "unter"} ${fmtUnit(t.value, unitOf(s, t.entity))}`;
      return `${what}${t.min ? ` – seit ${minutes(t.min)}` : ""}`;
    }
  }
}

export function describeCond(c: Cond, s: HassEntities): string {
  const gap = missing(c);
  if (gap) return gap;
  switch (c.k) {
    case "time":
      return `Zwischen ${c.from} und ${c.to} Uhr`;
    case "days": {
      const d = DAYS.filter((x) => c.days.includes(x));
      const list = d.join();
      return list === "mon,tue,wed,thu,fri" ? "Montag bis Freitag" : list === "sat,sun" ? "Am Wochenende" : d.length === 7 ? "An jedem Tag" : `Am ${d.map((x) => DAY_DE[x]).join(", ")}`;
    }
    case "dark":
      return c.dark ? "Es ist dunkel" : "Es ist hell";
    case "pause":
      return `Höchstens einmal in ${minutes(c.min)}`;
    default:
      return describeTest(c, s);
  }
}

const WAY_DE: Record<Way, string> = { up: "heller", down: "dunkler", both: "heller oder dunkler" };
const kelvinText = (k: number) => (k < 3300 ? "warmweiß" : k < 5300 ? "neutralweiß" : "tageslichtweiß");

export function describeAction(a: Action, s: HassEntities, brief?: boolean): string {
  const gap = missing(a);
  if (gap) return gap;
  switch (a.k) {
    case "wait":
      return `${minutes(a.min)} warten`;
    case "until": {
      const text = describeTest(a.test, s, true);
      // „bis Bewegung Flur keine Bewegung erkennt – seit 3 min“
      return `Warten, bis ${text}${a.min ? ` – seit ${minutes(a.min)}` : ""}`;
    }
    case "notify":
      return `Meldung: ${quoted(named(a.message, s))}`;
    case "dim": {
      const who = namesOf(s, a, "und", brief);
      if (a.hold) return `${who} ${brief && a.dir === "both" ? "dimmen" : WAY_DE[a.dir]}${brief ? "" : ", bis du loslässt"}`;
      return `${who} ${a.dir === "both" ? "eine Stufe weiter" : `eine Stufe ${WAY_DE[a.dir]}`}${brief ? "" : ` (${fmtUnit(a.step, "%")})`}`;
    }
    case "do": {
      const sv = serviceOf(a);
      const f = sv?.field;
      const value = !f || a.value === undefined ? "" : typeof a.value === "string" ? `„${a.value}“` : fmtUnit(a.value, f.unit ?? unitOf(s, a.entity));
      const extra = [f?.optional ? value : "", a.kelvin ? kelvinText(a.kelvin) : ""].filter(Boolean).join(", ");
      return `${namesOf(s, a, "und", brief)} ${f && !f.optional ? `auf ${value}` : `${sv?.verb ?? a.service}${extra ? ` (${extra})` : ""}`}`;
    }
  }
}

/** Vorschlag für den Namen: „Stehlampe einschalten · Bei Sonnenuntergang“ */
export function suggestAlias(m: Model, s: HassEntities): string {
  const a = m.actions.find((x) => !isWait(x)), t = m.triggers[0];
  if (!a || !t || missing(a) || missing(t)) return "";
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
  return `${cap(a.k === "notify" ? "Meldung" : describeAction(a, s, true))} · ${describeTrigger(t, s, true).split(" – seit ")[0]}`;
}

/** Was eine Vorlage sucht, beim Namen genannt: Domäne oder Geräteklasse → Wort */
const WANTED: Record<string, string> = {
  window: "Fenster", motion: "Bewegungsmelder", light: "Licht", climate: "Thermostat", cover: "Rollladen", humidity: "Feuchtefühler",
  temperature: "Thermometer", power: "Messsteckdose", moisture: "Wassermelder", smoke: "Rauchmelder", battery: "Batterien",
};
const pickText = (x: { want?: string[] }, other: string) => `${WANTED[x.want?.[0] ?? ""] ?? other} wählen`;
const CLOCK = /^\d\d:\d\d$/;
/** Was an diesem Schritt noch fehlt – leer, wenn er fertig ist */
export function missing(x: Step): string {
  switch (x.k) {
    case "state": return !x.entity ? pickText(x, "Gerät") : x.to ? "" : "Zustand wählen";
    case "number": return !x.entity ? pickText(x, "Messwert") : Number.isFinite(x.value) ? "" : "Wert eingeben";
    case "time":
      if ("at" in x) return CLOCK.test(x.at) ? "" : "Uhrzeit eingeben";
      return !CLOCK.test(x.from) || !CLOCK.test(x.to) ? "Uhrzeiten eingeben" : x.from === x.to ? "Zwei verschiedene Uhrzeiten wählen" : "";
    case "cheap":
      if (x.sun && !(x.sun.watt > 0)) return "Verbrauch eingeben";
      return !(x.len >= SHORTEST) ? x.len ? "Dauer länger wählen" : "Dauer wählen" : !CLOCK.test(x.from) || !CLOCK.test(x.to) ? "Uhrzeiten eingeben" : x.len <= spanOf(x) ? "" : wholeDay(x) ? "Kürzere Dauer wählen" : "Zeitraum länger wählen";
    case "button": return !x.device ? "Taster wählen" : x.press.type ? "" : "Taste wählen";
    case "days": return x.days.length ? "" : "Tage wählen";
    case "notify": return x.message.trim() ? "" : "Text der Meldung eingeben";
    case "wait": case "pause": return x.min > 0 ? "" : "Dauer eingeben";
    case "until": return missing(x.test) || (x.max > 0 ? "" : "Dauer eingeben");
    case "dim": return !x.entity ? pickText(x, "Licht") : x.dir && x.step > 0 ? "" : "Richtung wählen";
    case "do": {
      if (!x.entity) return pickText(x, "Gerät");
      const f = serviceOf(x)?.field;
      if (!serviceOf(x)) return "Aktion wählen";
      return f && !f.optional && (x.value === undefined || x.value === "" || Number.isNaN(x.value)) ? `${f.label} wählen` : "";
    }
    default: return "";
  }
}
export const complete = (x: Step): boolean => !missing(x);

export interface Gap {
  part: Part;
  /** −1 = es fehlt noch ein ganzer Schritt */
  i: number;
  text: string;
}
/** Erste Stelle, an der noch etwas fehlt – dorthin führt der Baukasten als Nächstes */
export function nextGap(m: Model): Gap | null {
  if (!m.triggers.length) return { part: "triggers", i: -1, text: "Auslöser wählen" };
  for (const part of ["triggers", "conditions", "actions"] as const)
    for (const [i, x] of m[part].entries()) {
      const text = missing(x);
      if (text) return { part, i, text };
    }
  return m.actions.some((a) => !isWait(a)) ? null : { part: "actions", i: -1, text: "Aktion wählen" };
}
export const ready = (m: Model): boolean => !nextGap(m);

/** Welche Art von Gerät dieser Schritt noch sucht (Vorlagen) */
export const wantOf = (x?: Step): string[] | undefined => (x?.k === "until" ? x.test.want : x && "want" in x ? x.want : undefined);

/** Vorlagen fragen jedes Gerät nur einmal: andere leere Schritte, die dasselbe suchen, bekommen es auch */
export function fillSame(m: Model, want: string[] | undefined, from: Step): Model {
  const [entity, ...more] = entitiesOf(from);
  if (!want || !entity) return m;
  const fill = <T extends Step>(x: T): T => {
    if (x.k === "until") return { ...x, test: fill(x.test) };
    if (!("want" in x) || x.entity || String(x.want) !== String(want)) return x;
    const { want: _w, ...rest } = x;
    return { ...rest, entity, ...(more.length ? { more } : {}) } as T;
  };
  return { ...m, triggers: m.triggers.map(fill), conditions: m.conditions.map(fill), actions: m.actions.map(fill) };
}

/* ------------------------------------------------- Platzhalter in Meldungen -- */

/* Im Baukasten [Gerät], in Home Assistant eine Vorlage. „is defined“, weil ein von Hand gestarteter Ablauf keinen
   Auslöser hat: ohne die Prüfung bricht er ab und die Meldung kommt nie an. Zur günstigsten Zeit ist kein Gerät der Anlass. */
const NOT_CHEAP = " and guenstig is not defined";
const COMMA = "| replace('.', ',')";
const reading = (id: string, quoted = `'${id}'`) =>
  id.startsWith("climate.") ? `(state_attr(${quoted}, 'current_temperature') ~ ' °C')` : `states(${quoted}, rounded=True, with_unit=True)`;
const HOLDERS: Record<string, string> = {
  "[Gerät]": `{{ trigger.to_state.name if trigger.to_state is defined${NOT_CHEAP} else 'Ein Gerät' }}`,
  "[Wert]": `{{ (${reading("climate.", "trigger.entity_id")} if trigger.entity_id.startswith('climate.') else ${reading("", "trigger.entity_id")}) ${COMMA} if trigger.entity_id is defined${NOT_CHEAP} else '' }}`,
  "[Uhrzeit]": "{{ now().strftime('%H:%M') }}",
  "[Ende]": CHEAP_END,
};
const sensorHolder = (id: string) => `{{ ${reading(id)} ${COMMA} }}`;
const HOLDER = /\[(?:Gerät|Wert|Uhrzeit|Ende|[a-z_]+\.[a-z0-9_]+)\]/g;
const toTemplate = (text: string) => text.replace(HOLDER, (h) => HOLDERS[h] ?? sensorHolder(h.slice(1, -1)));
const fromTemplate = (text: string) =>
  Object.entries(HOLDERS)
    // Bis 1.9.0 gab es die günstigste Zeit noch nicht
    .reduce((t, [h, tpl]) => t.split(tpl).join(h).split(tpl.replace(NOT_CHEAP, "")).join(h), text)
    .replace(/\{\{ \(?stat[^{}]*?\('([a-z_]+\.[a-z0-9_]+)'[^{}]*\}\}/g, (all, id: string) => (all === sensorHolder(id) ? `[${id}]` : all));

/** [sensor.aussentemperatur] → [Außentemperatur] */
const named = (text: string, s: HassEntities) => text.replace(HOLDER, (h) => (HOLDERS[h] ? h : `[${nameOf(s, h.slice(1, -1))}]`));
/** Messwert jetzt; bei Thermostaten die Raumtemperatur */
export const readingNow = (s: HassEntities, id: string): string =>
  id.startsWith("climate.") && s[id]?.attributes.current_temperature != null ? fmtUnit(Number(s[id].attributes.current_temperature), "°C") : fmtState(s[id]);
/** So käme die Meldung jetzt an */
export function previewText(text: string, m: Pick<Model, "triggers">, s: HassEntities): string {
  const id = m.triggers.map((t) => entitiesOf(t)[0]).find(Boolean), cheap = m.triggers.find((t) => t.k === "cheap");
  const clock = (t: number) => new Date(t).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  const holder = (h: string) => {
    switch (h) {
      case "[Gerät]": return id ? nameOf(s, id) : "Ein Gerät";
      case "[Wert]": return id ? readingNow(s, id) : "";
      case "[Uhrzeit]": return clock(Date.now());
      case "[Ende]": return cheap && complete(cheap) ? clock(nextCheap(cheap, outlookOf(s), Date.now()).end) : "";
      default: return readingNow(s, h.slice(1, -1));
    }
  };
  return text.replace(HOLDER, holder);
}

/* ------------------------------------------------- Modell → HA-Automation -- */

const hms = (min: number) => {
  const sec = Math.round(Math.abs(min) * 60);
  return `${min < 0 ? "-" : ""}${[Math.floor(sec / 3600), Math.floor((sec % 3600) / 60), sec % 60].map((n) => String(n).padStart(2, "0")).join(":")}`;
};
const OFFLINE = ["unavailable", "unknown"];
/** Thermostate haben keinen Messwert als Zustand – die Raumtemperatur steht im Attribut */
const attr = (id: string) => (id.startsWith("climate.") ? { attribute: "current_temperature" } : {});
const target = (x: { entity: string; more?: string[] }) => (x.more?.length ? [x.entity, ...x.more] : x.entity);

const buildTrigger = (t: Trigger): Config => {
  switch (t.k) {
    // not_from: ein Gerät, das nach Funkloch oder Neustart wieder auftaucht, hat nichts „geöffnet“
    case "state": return { trigger: "state", entity_id: target(t), not_from: OFFLINE, to: t.to, ...(t.min ? { for: hms(t.min) } : {}) };
    case "number": return { trigger: "numeric_state", entity_id: target(t), ...attr(t.entity), [t.op]: t.value, ...(t.min ? { for: hms(t.min) } : {}) };
    case "time": return { trigger: "time", at: `${t.at}:00` };
    case "button": return { trigger: "device", device_id: t.device, ...t.press };
    case "sun": return { trigger: "sun", event: t.event, ...(t.offset ? { offset: hms(t.offset) } : {}) };
    case "cheap": return cheapTrigger(t);
  }
};
const buildCond = (c: Cond): Config => {
  switch (c.k) {
    case "state": return { condition: "state", entity_id: target(c), ...(c.any && c.more?.length ? { match: "any" } : {}), state: c.to };
    case "number": return { condition: "numeric_state", entity_id: target(c), ...attr(c.entity), [c.op]: c.value };
    case "time": return { condition: "time", after: `${c.from}:00`, before: `${c.to}:00` };
    case "days": return { condition: "time", weekday: DAYS.filter((d) => c.days.includes(d)) };
    case "dark": return { condition: "state", entity_id: "sun.sun", state: c.dark ? "below_horizon" : "above_horizon" };
    case "pause": return { condition: "template", value_template: pauseTemplate(c.min) };
  }
};
const buildConds = (m: Model): Config[] => {
  const pause = m.conditions.filter((c) => c.k === "pause"), rest = m.conditions.filter((c) => c.k !== "pause").map(buildCond);
  return [...(m.any && rest.length > 1 ? [{ condition: "or", conditions: rest }] : rest), ...pause.map(buildCond)];
};
const pauseTemplate = (min: number) => `{{ this.attributes.last_triggered is none or (now() - this.attributes.last_triggered).total_seconds() >= ${Math.round(min * 60)} }}`;

/** „Warten, bis …“ als Vorlage statt als Auslöser: sie gilt auch, wenn der Zustand beim Warten schon besteht */
function waitTemplate(x: Test, min: number): string {
  const one = (id: string) => {
    if (x.k === "state") return `is_state("${id}", ${JSON.stringify(x.to)})${min ? ` and (now() - states["${id}"].last_changed).total_seconds() >= ${Math.round(min * 60)}` : ""}`;
    const value = id.startsWith("climate.") ? `state_attr("${id}", "current_temperature")` : `states("${id}")`;
    return `is_number(${value}) and ${value} | float ${x.op === "above" ? ">" : "<"} ${x.value}`;
  };
  return `{{ ${entitiesOf(x).map(one).join(" and ")} }}`;
}

const buildAction = (a: Action, melden: boolean): Config[] => {
  switch (a.k) {
    case "wait": return [{ delay: hms(a.min) }];
    case "until": return [{ wait_template: waitTemplate(a.test, a.min), timeout: hms(a.max), continue_on_timeout: !a.stop }];
    case "dim": return buildDim(a);
    case "notify": {
      const title = toTemplate(a.title || "Jotunland"), text = toTemplate(a.message);
      return [melden ? { action: MELDEN, data: { titel: title, nachricht: text } } : { action: "persistent_notification.create", data: { title, message: text } }];
    }
    case "do": {
      const sv = serviceOf(a);
      const data = { ...(sv?.fixed ?? (sv?.field && a.value !== undefined ? { [sv.field.key]: a.value } : {})), ...(a.kelvin && a.service === "turn_on" ? { color_temp_kelvin: a.kelvin } : {}) };
      return [{ action: `${domainOf(a.entity)}.${a.service}`, target: { entity_id: target(a) }, ...(Object.keys(data).length ? { data } : {}) }];
    }
  }
};

/* Dimmen, solange die Taste gehalten wird: Halten und Loslassen sind zwei Auslöser mit eigener id. */
const HOLD = "halten", LET = "loslassen";
type Button = Extract<Trigger, { k: "button" }>;
/** Stufenlos geht nur, wenn jeder Auslöser ein Halten ist, dessen Loslassen der Taster auch meldet */
const allHeld = (l: Trigger[]): l is Required<Button>[] => l.length > 0 && l.every((t) => t.k === "button" && !!t.release);
/** Von Hand gestartet fehlt das Loslassen */
export const RUN_HELD = "Ohne Taste dimmt er weiter, bis das Licht ganz hell oder ganz dunkel ist.";
/** Läuft dieser Ablauf nur, solange jemand eine Taste hält? */
export const isHeld = (m: Pick<Model, "triggers" | "actions">) => m.actions.some((a) => a.k === "dim") && allHeld(m.triggers);

/** Loslassen bricht nur ab. Von Hand gestartet gibt es keins: dann läuft die Lampe bis ans Ende. */
const NOT_LET = { condition: "not", conditions: [{ condition: "trigger", id: LET }] };
/** Loslassen zählt nur, während gedimmt wird, Halten nur davor: Manche Taster (Hue) melden es jede Sekunde neu */
const HELD_GUARD = { condition: "template", value_template: `{{ (trigger.id == '${LET}') == (this.attributes.current | int(0) > 0) }}` };
const heldTriggers = (l: Required<Button>[]): Config[] => {
  const all = l.flatMap((t) => [{ trigger: "device", id: HOLD, device_id: t.device, ...t.press }, { trigger: "device", id: LET, device_id: t.device, ...t.release }]);
  // „Heller“ und „Dunkler“ teilen sich oft ein Loslassen
  return all.filter((x, i) => !all.slice(0, i).some((y) => same(x, y)));
};
/** Bedingungen gelten fürs Halten; das Loslassen muss immer durchkommen */
const heldConds = (conds: Config[]): Config[] => [HELD_GUARD, ...(conds.length ? [{ condition: "or", conditions: [{ condition: "trigger", id: LET }, { condition: "and", conditions: conds }] }] : [])];

/** Entscheidung fürs Logbuch: was passiert und warum. Geschweifte Klammern hielte HA für eine Vorlage. */
const logText = (m: Model, s: HassEntities) => {
  const what = m.actions.filter((a) => !isWait(a)).map((a) => (a.k === "notify" ? "Meldung" : describeAction(a, s, a.k === "dim"))).join(", ");
  const why = m.triggers.map((t) => describeTrigger(t, s)).join(" oder ");
  // Der vorgeschlagene Name sagt schon dasselbe – nur eigene Namen voranstellen
  const own = m.alias && m.alias !== suggestAlias(m, s) ? `${m.alias}: ` : "";
  return `${own}${what} – ${why}`.replace(/[{}]/g, "");
};

/** Mit Wartezeit: neuer Anlass beginnt von vorn (Licht bleibt an, solange sich etwas bewegt). Beim Dimmen in Stufen zählt jeder Druck, auch schnelle. */
const usualMode = (l: Action[]) => (l.some(isWait) ? "restart" : l.some((a) => a.k === "dim") ? "queued" : "single");

export function build(m: Model, s: HassEntities): Config {
  const first = m.actions.find((a) => a.k === "do" || a.k === "dim"), held = isHeld(m);
  const steps = m.actions.flatMap((a) => buildAction(a.k === "dim" ? { ...a, hold: held } : a, !!s[MELDEN]));
  // Die Entscheidung zuerst: nach „warten“ käme sie zu spät. Nur wenn es beim Dimmen gar nichts zu tun gibt, steht auch nichts im Logbuch
  const lead = held && m.actions[0].k === "dim" ? 2 : 0;
  return {
    alias: m.alias,
    description: m.description ?? "",
    triggers: held ? heldTriggers(m.triggers as Required<Button>[]) : m.triggers.map(buildTrigger),
    conditions: held ? heldConds(buildConds(m)) : [...(m.triggers.some((t) => t.k === "cheap") ? [cheapGuard(Date.now())] : []), ...buildConds(m)],
    actions: [
      ...(held ? [NOT_LET] : []),
      ...steps.slice(0, lead),
      { action: "logbook.log", data: { name: LOG_NAME, message: logText(m, s), ...(first ? { entity_id: entitiesOf(first)[0] } : {}) } },
      ...steps.slice(lead),
    ],
    mode: held ? "restart" : m.mode ?? usualMode(m.actions),
  };
}

/** Nur die Aktion, für „Ausprobieren“ – ohne Auslöser, deshalb Platzhalter schon ausgefüllt */
export const buildTry = (a: Action, m: Model, s: HassEntities): Config => buildAction(a.k === "notify" ? { ...a, title: previewText(a.title, m, s), message: previewText(a.message, m, s) } : a, !!s[MELDEN])[0];

/**
 * Dimmen richtet sich nach den Tasten: Kennt der Taster zum Halten auch das Loslassen, geht es stufenlos, sonst macht
 * jeder Druck eine Stufe. Nach jeder Änderung an einem Schritt aufrufen. known: alle Tasten je Gerät; before: Stand
 * davor – ist die Taste neu, gibt sie die Richtung vor: „Heller“ macht heller.
 */
export function settle(m: Model, known: Record<string, Press[]> = {}, before?: Model): Model {
  if (!m.actions.some((a) => a.k === "dim")) return { ...m, triggers: m.triggers.map(noRelease) };
  const triggers = m.triggers.map((t): Trigger => {
    if (t.k !== "button" || !t.press.type) return noRelease(t);
    const release = releaseOf(t.press, [...(t.release ? [t.release] : []), ...(known[t.device] ?? [])]);
    return { ...(noRelease(t) as Button), ...(release ? { release } : {}) };
  });
  const hold = allHeld(triggers), [t] = triggers, old = before?.triggers[0];
  const way = before && triggers.length === 1 && t.k === "button" && !(old?.k === "button" && pressKey(old.press) === pressKey(t.press)) ? wayOf(t.press) : undefined;
  return {
    ...m,
    triggers: hold ? triggers : triggers.map(noRelease),
    actions: m.actions.map((a) => {
      if (a.k !== "dim") return a;
      const { hold: was, ...rest } = a;
      return { ...rest, dir: way ?? a.dir, step: !!was === hold ? a.step : hold ? PACE : STAIR, ...(hold ? { hold } : {}) };
    }),
  };
}
const noRelease = (t: Trigger): Trigger => (t.k === "button" ? { k: t.k, device: t.device, press: t.press } : t);

/* ------------------------------------------------- HA-Automation → Modell -- */

const list = (v: unknown): unknown[] => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);
const isObj = (v: unknown): v is Config => typeof v === "object" && v !== null && !Array.isArray(v);
class Unknown extends Error {}
const fail = (): never => {
  throw new Unknown();
};

/** Dauer in Minuten: "00:10:00", 600 oder { minutes: 10 } */
function toMin(v: unknown): number {
  if (v === undefined) return 0;
  if (typeof v === "number") return v / 60;
  if (typeof v === "string") {
    const m = /^([+-]?)(\d+):(\d\d)(?::(\d\d))?$/.exec(v.trim());
    if (m) return ((m[1] === "-" ? -1 : 1) * (Number(m[2]) * 3600 + Number(m[3]) * 60 + Number(m[4] ?? 0))) / 60;
    return /^[+-]?\d+$/.test(v.trim()) ? Number(v) / 60 : fail();
  }
  if (!isObj(v)) return fail();
  const { days = 0, hours = 0, minutes: mi = 0, seconds = 0, ...rest } = v;
  if (Object.values(rest).some((x) => Number(x) !== 0)) return fail();
  const sum = Number(days) * 1440 + Number(hours) * 60 + Number(mi) + Number(seconds) / 60;
  return Number.isFinite(sum) ? sum : fail();
}
const toClock = (v: unknown): string => {
  const m = typeof v === "string" ? /^(\d?\d):(\d\d)(?::00)?$/.exec(v) : null;
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : fail();
};
const toNumber = (v: unknown): number => (typeof v === "number" || (typeof v === "string" && v.trim() !== "" && !isNaN(Number(v))) ? Number(v) : fail());
const toText = (v: unknown): string => (typeof v === "string" ? v : fail());
/** Ein Gerät oder mehrere in einem Schritt */
const which = (v: unknown): { entity: string; more?: string[] } => {
  const l = [...new Set(list(v).map(toText).flatMap((x) => x.split(",").map((y) => y.trim())))];
  if (!l.length || !l.every((x) => /^[a-z_]+\.\w+$/.test(x))) return fail();
  return { entity: l[0], ...(l.length > 1 ? { more: l.slice(1) } : {}) };
};
/** Nur bekannte Felder – alles andere kennt der Baukasten nicht und dürfte es nicht verlieren */
function only(o: unknown, keys: string[]): Config {
  if (!isObj(o)) return fail();
  const rest = Object.entries(o).filter(([k, v]) => !keys.includes(k) && !(k === "enabled" && v === true) && !((k === "metadata" || k === "data") && isObj(v) && !Object.keys(v).length));
  return rest.length ? fail() : o;
}
/** Ein Thermostat ohne Attribut hätte keinen Zahlenwert, ein Fühler mit Attribut einen anderen */
const numbers = (o: Config) => {
  const w = which(o.entity_id);
  const climates = [w.entity, ...(w.more ?? [])].filter((id) => id.startsWith("climate.")).length;
  if (o.attribute === undefined ? climates : o.attribute !== "current_temperature" || climates !== 1 + (w.more?.length ?? 0)) fail();
  return w;
};

function parseTrigger(o: unknown): Trigger[] {
  const kind = isObj(o) ? o.trigger ?? o.platform : undefined;
  if (kind === "state") {
    const t = only(o, ["trigger", "platform", "entity_id", "to", "for", "not_from"]);
    if (t.not_from !== undefined && !list(t.not_from).every((x) => OFFLINE.includes(String(x)))) fail();
    const to = list(t.to).map(toText);
    if (!to.length) fail();
    return to.map((x) => ({ k: "state", ...which(t.entity_id), to: x, min: toMin(t.for) }));
  }
  if (kind === "numeric_state") {
    const t = only(o, ["trigger", "platform", "entity_id", "above", "below", "for", "attribute"]);
    if ((t.above === undefined) === (t.below === undefined)) fail();
    const op: Op = t.above !== undefined ? "above" : "below";
    return [{ k: "number", ...numbers(t), op, value: toNumber(t[op]), min: toMin(t.for) }];
  }
  if (kind === "time") return list(only(o, ["trigger", "platform", "at"]).at).map((at) => ({ k: "time", at: toClock(at) }));
  if (kind === "device") {
    const { trigger: _t, platform: _p, device_id, enabled: _e, metadata: _m, ...press } = only(o, ["trigger", "platform", "device_id", ...PRESS_KEYS]);
    if (!press.domain || !press.type || !Object.values(press).every((v) => typeof v === "string" || typeof v === "number")) fail();
    return [{ k: "button", device: toText(device_id), press: press as Press }];
  }
  if (kind === "sun") {
    const t = only(o, ["trigger", "platform", "event", "offset"]);
    return [{ k: "sun", event: t.event === "sunset" || t.event === "sunrise" ? t.event : fail(), offset: toMin(t.offset) }];
  }
  if (kind === "template") {
    const t = only(o, ["trigger", "platform", "value_template", "variables"]);
    return [{ k: "cheap", ...(readCheap(t.value_template, t.variables) ?? fail()) }];
  }
  return fail();
}

function parseCond(o: unknown): Cond[] {
  const kind = isObj(o) ? o.condition : undefined;
  if (kind === "state") {
    const c = only(o, ["condition", "entity_id", "state", "match"]);
    const st = list(c.state).map(toText);
    if (st.length !== 1) fail(); // mehrere Zustände heißen „oder“
    if (c.match !== undefined && c.match !== "all" && c.match !== "any") fail();
    const w = which(c.entity_id);
    if (w.entity === "sun.sun" && !w.more) return [{ k: "dark", dark: st[0] === "below_horizon" }];
    return [{ k: "state", ...w, ...(c.match === "any" && w.more ? { any: true } : {}), to: st[0] }];
  }
  if (kind === "numeric_state") {
    const c = only(o, ["condition", "entity_id", "above", "below", "attribute"]);
    const ops = (["above", "below"] as const).filter((x) => c[x] !== undefined);
    if (!ops.length) fail();
    return ops.map((op) => ({ k: "number", ...numbers(c), op, value: toNumber(c[op]) }));
  }
  if (kind === "time") {
    const c = only(o, ["condition", "after", "before", "weekday"]);
    const out: Cond[] = [];
    if (c.after !== undefined || c.before !== undefined) out.push({ k: "time", from: toClock(c.after), to: toClock(c.before) });
    if (c.weekday !== undefined) out.push({ k: "days", days: list(c.weekday).map((d) => (DAYS.includes(String(d)) ? String(d) : fail())) });
    return out.length ? out : fail();
  }
  if (kind === "template") {
    const tpl = toText(only(o, ["condition", "value_template"]).value_template);
    const min = Number(/>= (\d+)/.exec(tpl)?.[1]) / 60;
    return min > 0 && pauseTemplate(min) === tpl ? [{ k: "pause", min }] : fail();
  }
  return fail();
}

function parseConds(all: unknown[]): Pick<Model, "conditions" | "any"> {
  const or = all.find((c) => isObj(c) && c.condition === "or");
  if (!or) return { conditions: all.flatMap(parseCond) };
  // Neben „Eines genügt“ stellt der Baukasten nur noch die Pause dar
  const pause = all.filter((c) => c !== or).flatMap(parseCond);
  const inner = list(only(or, ["condition", "conditions"]).conditions).map(parseCond);
  if (!inner.length || inner.some((x) => x.length !== 1 || x[0].k === "pause") || pause.some((c) => c.k !== "pause")) return fail();
  return { conditions: [...inner.flat(), ...pause], ...(inner.length > 1 ? { any: true } : {}) };
}

/** Vorlage aus waitTemplate() zurücklesen – nur, wenn sie Zeichen für Zeichen dieselbe ist */
function parseWait(tpl: string): { test: Test; min: number } {
  const w = which([...tpl.matchAll(/(?:is_state|states|state_attr)\("([a-z_]+\.\w+)"/g)].map((m) => m[1]));
  const to = /is_state\("[^"]+", ("(?:[^"\\]|\\.)*")\)/.exec(tpl)?.[1], num = /\| float ([<>]) (-?[\d.]+)/.exec(tpl);
  const min = Number(/>= (\d+)/.exec(tpl)?.[1] ?? 0) / 60;
  const test: Test = to ? { k: "state", ...w, to: String(JSON.parse(to)) } : num ? { k: "number", ...w, op: num[1] === ">" ? "above" : "below", value: Number(num[2]) } : fail();
  return waitTemplate(test, min) === tpl ? { test, min } : fail();
}

function parseAction(o: unknown): Action {
  if (!isObj(o)) return fail();
  if ("delay" in o) {
    const min = toMin(only(o, ["delay"]).delay);
    return min > 0 ? { k: "wait", min } : fail();
  }
  if ("wait_template" in o) {
    const w = only(o, ["wait_template", "timeout", "continue_on_timeout"]);
    const max = toMin(w.timeout), go = w.continue_on_timeout ?? true;
    return max > 0 && typeof go === "boolean" ? { k: "until", ...parseWait(toText(w.wait_template)), max, ...(go ? {} : { stop: true }) } : fail();
  }
  const service = o.action ?? o.service;
  const { target: at, data = {}, entity_id } = only(o, ["action", "service", "target", "data", "entity_id"]);
  if (!isObj(data)) return fail();
  if (service === MELDEN || service === "persistent_notification.create") {
    const [t, n] = service === MELDEN ? ["titel", "nachricht"] : ["title", "message"];
    only(data, [t, n]);
    if (at !== undefined || entity_id !== undefined) fail();
    return { k: "notify", title: data[t] === undefined ? "" : fromTemplate(toText(data[t])), message: fromTemplate(toText(data[n])) };
  }
  const [domain, sv] = toText(service).split(".");
  const { entity_id: inData, color_temp_kelvin: kelvin, ...values } = data;
  const w = which(at === undefined ? entity_id ?? inData : only(at, ["entity_id"]).entity_id);
  if ([w.entity, ...(w.more ?? [])].some((id) => domainOf(id) !== domain)) fail();
  if (kelvin !== undefined && service !== "light.turn_on") fail();
  const base = { k: "do" as const, ...w, service: sv, ...(kelvin === undefined ? {} : { kelvin: toNumber(kelvin) }) };
  const options = (SERVICES[domain] ?? []).filter((x) => x.service === sv);
  const keys = Object.keys(values);
  if (!keys.length) return options.some((x) => !x.fixed && (!x.field || x.field.optional)) ? base : fail();
  if (keys.length > 1) fail();
  const v = values[keys[0]];
  if (options.some((x) => x.fixed && x.fixed[keys[0]] === v)) return { ...base, value: v as string };
  const f = options.find((x) => x.field?.key === keys[0])?.field;
  if (!f || (typeof v === "string" && /[{}]/.test(v))) return fail();
  return { ...base, value: f.options ? toText(v) : toNumber(v) };
}

/** Dimmen sind mehrere Schritte in Home Assistant, alles andere ist einer */
function parseActions(all: unknown[], held: boolean): Action[] {
  const rest = held ? (same(all[0], NOT_LET) ? all.slice(1) : fail()) : [...all], out: Action[] = [];
  while (rest.length) {
    const dim = isObj(rest[0]) && "variables" in rest[0] ? readDim(rest, held) ?? fail() : null;
    out.push(dim ? dim.a : parseAction(rest[0]));
    rest.splice(0, dim?.used ?? 1);
  }
  return !held || out.some((a) => a.k === "dim") ? out : fail();
}

/** Dimmt dieser gespeicherte Ablauf, solange jemand eine Taste hält? */
export const isHeldConfig = (c: Config) => list(c.triggers ?? c.trigger).some((t) => isObj(t) && t.id === HOLD);
/** Bedingungen aus heldConds() wieder herausholen */
function innerConds(c: Config): unknown[] {
  const [guard, or, ...more] = list(c.conditions ?? c.condition);
  const [let_, and, ...rest] = or === undefined ? [] : list(only(or, ["condition", "conditions"]).conditions);
  const inner = or === undefined ? [] : list(only(and, ["condition", "conditions"]).conditions);
  return !more.length && !rest.length && let_ !== null && same([guard, ...(or === undefined ? [] : [or])], heldConds(inner as Config[])) ? inner : fail();
}
/** Auslöser aus heldTriggers(): zu jedem Halten das Loslassen, das als nächstes kommt – oder schon da war, weil zwei Tasten es teilen */
function parseHeld(all: unknown[]): Trigger[] {
  const items = all.map((o) => {
    const { id, ...rest } = isObj(o) ? o : fail();
    const [t] = parseTrigger(rest);
    return t.k === "button" && (id === HOLD || id === LET) ? { id, t } : fail();
  });
  const out = items.flatMap((x, i) => {
    if (x.id !== HOLD) return [];
    const next = items[i + 1], lets = items.filter((l) => l.id === LET && l.t.device === x.t.device).map((l) => l.t.press);
    return [{ ...x.t, release: next?.id === LET ? next.t.press : releaseOf(x.t.press, lets) ?? lets[0] ?? fail() }];
  });
  return same(heldTriggers(out), all) ? out : fail();
}

/** Hat dieser gespeicherte Ablauf die günstigste Zeit als Auslöser? Dann steht vor den eigenen Bedingungen eine, die doppelte Starts verhindert */
export const isCheapConfig = (c: Config) => isCheapGuard(list(c.conditions ?? c.condition)[0]);

/** Bedingung, an der ein Lauf scheiterte – last_step aus dem Protokoll heißt z. B. „condition/1/entity_id/0“ */
export function describeStop(c: Config, step: string, s: HassEntities): string {
  const held = isHeldConfig(c), i = (held ? /^condition\/1\/conditions\/1\/conditions\/(\d+)/ : /^condition\/(\d+)/).exec(step)?.[1];
  const cond = i && (held ? innerConds(c) : list(c.conditions ?? c.condition))[Number(i)];
  if (!cond) return "";
  try {
    const m = parseConds([cond]);
    return m.conditions.map((x) => describeCond(x, s)).join(m.any ? " oder " : " und ");
  } catch {
    return "";
  }
}

/** null = im HA-Editor gebaut und reicher, als der Baukasten es darstellen kann */
export function parse(c: Config): Model | null {
  try {
    const known = ["id", "alias", "description", "triggers", "trigger", "conditions", "condition", "actions", "action", "mode"];
    if (Object.keys(c).some((k) => !known.includes(k))) return null;
    const held = isHeldConfig(c), triggers = list(c.triggers ?? c.trigger);
    const actions = parseActions(list(c.actions ?? c.action).filter((a) => !(isObj(a) && a.action === "logbook.log" && isObj(a.data) && a.data.name === LOG_NAME)), held);
    const parsed = held ? parseHeld(triggers) : triggers.flatMap(parseTrigger), cheap = parsed.some((t) => t.k === "cheap");
    if (cheap !== isCheapConfig(c)) return null; // ohne diese Bedingung liefe er nach einem Neustart doppelt
    const auto = held ? "restart" : usualMode(actions);
    const mode = c.mode === undefined ? "single" : toText(c.mode);
    if (held && mode !== auto) return null; // ohne Neustart hörte das Loslassen nicht auf
    return {
      alias: toText(c.alias ?? ""),
      ...(c.description ? { description: toText(c.description) } : {}),
      ...(mode !== auto ? { mode } : {}),
      triggers: parsed,
      ...parseConds(held ? innerConds(c) : list(c.conditions ?? c.condition).slice(cheap ? 1 : 0)),
      actions,
    };
  } catch (e) {
    if (e instanceof Unknown) return null;
    throw e;
  }
}

/* ------------------------------------------------------------ Gegenstück -- */

const FLIP: Record<string, string> = { on: "off", off: "on", open: "closed", closed: "open", home: "not_home", not_home: "home", turn_on: "turn_off", turn_off: "turn_on", open_cover: "close_cover", close_cover: "open_cover" };

const FLIPS = ["light", "switch", "input_boolean", "fan", "cover"];
/** Zurück heißt beim Laden: wieder mit Sonne */
const FLIP_CHARGE: Record<string, string> = { Sofort: "PV-Überschuss", "PV-Überschuss": "Sofort" };
const flipped = (a: Action): Action | null =>
  a.k === "dim" ? (a.dir === "both" ? null : { ...a, dir: a.dir === "up" ? "down" : "up" })
  : a.k === "do" && a.entity === CHARGE_MODE && FLIP_CHARGE[String(a.value)] ? { ...a, value: FLIP_CHARGE[String(a.value)] }
  : a.k === "do" && FLIP[a.service] && FLIPS.includes(domainOf(a.entity)) ? { k: "do", entity: a.entity, ...(a.more ? { more: a.more } : {}), service: FLIP[a.service] } : null;

/** Was zu einer Taste noch passt: „Heller“ → „Dunkler“, „Ein“ → „Aus“, und auf derselben Taste lange halten ↔ kurz drücken */
function partner(t: Button, a: Action, s: HassEntities, all: Press[]): Model | null {
  if (a.k !== "do" && a.k !== "dim") return null;
  const lamps = { entity: a.entity, ...(a.more ? { more: a.more } : {}) };
  const pair = (press: Press | undefined, action: Action | null, release?: Press): Model | null =>
    press && action ? settle({ alias: "", triggers: [{ k: "button", device: t.device, press, ...(release ? { release } : {}) }], conditions: [], actions: [action] }, { [t.device]: all }) : null;
  const other = pair(oppositeOf(t.press, all), flipped(a), t.release && (oppositeOf(t.release, all) ?? t.release));
  if (other) return other;
  if (a.k === "dim") return pair(shortOf(t.press, all), { k: "do", ...lamps, service: "toggle" });
  return a.service === "toggle" && entitiesOf(a).every((id) => isDimmable(s[id])) ? pair(longOf(t.press, all), { k: "dim", ...lamps, dir: "both", step: PACE }) : null;
}

/** „Einschalten bei Überschuss“ → „Ausschalten, wenn er weg ist“. null, wenn es kein eindeutiges Gegenteil gibt. */
export function counterpart(m: Model, s: HassEntities = {}, known: Record<string, Press[]> = {}): Model | null {
  if (m.triggers.length !== 1 || m.actions.length !== 1) return null;
  const t = m.triggers[0];
  if (t.k === "button") return partner(t, m.actions[0], s, known[t.device] ?? []);
  const a = m.actions[0].k === "do" ? flipped(m.actions[0]) : null;
  // „Eines der Fenster geht auf“ hat kein einfaches Gegenteil: das andere könnte noch offen sein
  if (!a || ("more" in t && t.more?.length)) return null;
  let back: Trigger;
  if (t.k === "state" && FLIP[t.to]) back = { ...t, to: FLIP[t.to], min: t.min || (domainOf(t.entity) === "binary_sensor" ? 3 : 0) };
  else if (t.k === "number" && t.entity === HOME) back = { ...t, op: t.op === "above" ? "below" : "above", value: t.op === "above" ? 1 : 0, min: 0 };
  // Läuft das Gerät, verbraucht es den Überschuss selbst – aus also erst, wenn fast nichts mehr übrig ist
  else if (t.k === "number") back = { ...t, op: t.op === "above" ? "below" : "above", value: t.entity === SURPLUS ? 100 : t.value };
  else if (t.k === "sun") back = { k: "sun", event: t.event === "sunset" ? "sunrise" : "sunset", offset: 0 };
  else if (t.k === "cheap") {
    const { end, ...rest } = t;
    back = end ? rest : { ...rest, end: true };
  } else if (t.k === "time") back = { k: "time", at: `${String((Number(t.at.slice(0, 2)) + 2) % 24).padStart(2, "0")}:${t.at.slice(3)}` };
  else return null;
  // Wer inzwischen von Hand umgestellt hat, behält das
  const mode: Cond[] = a.k === "do" && a.entity === CHARGE_MODE ? [{ k: "state", entity: CHARGE_MODE, to: FLIP_CHARGE[String(a.value)] }] : [];
  return { alias: "", triggers: [back], conditions: mode, actions: [a] };
}

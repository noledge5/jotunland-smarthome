import type { HassEntities, HassEntity } from "home-assistant-js-websocket";
import { fmtNum, name } from "./format";
import { deviceNames } from "./ha/store";
import { PRESS_KEYS, pressLabel, type Press } from "./buttons";

/* ------------------------------------------------------------------------- *
 * Baukasten „Wenn → Nur wenn → Dann“. Gespeichert wird eine normale
 * Home-Assistant-Automation (automations.yaml), die auch der HA-Editor kennt.
 * parse() liest nur zurück, was der Baukasten vollständig versteht – sonst
 * ginge beim Speichern etwas verloren, das jemand im HA-Editor ergänzt hat.
 * ------------------------------------------------------------------------- */

export type Op = "above" | "below";
export type Trigger =
  /** min: so viele Minuten muss der Zustand gelten (0 = sofort) */
  | { k: "state"; entity: string; to: string; min: number }
  | { k: "number"; entity: string; op: Op; value: number; min: number }
  | { k: "time"; at: string }
  /** Taster oder Fernbedienung; press leer = Taste noch nicht gewählt */
  | { k: "button"; device: string; press: Press }
  /** offset in Minuten, negativ = vorher */
  | { k: "sun"; event: "sunrise" | "sunset"; offset: number };
export type Cond =
  | { k: "state"; entity: string; to: string }
  | { k: "number"; entity: string; op: Op; value: number }
  | { k: "time"; from: string; to: string }
  | { k: "days"; days: string[] }
  | { k: "dark"; dark: boolean };
export type Action =
  | { k: "do"; entity: string; service: string; value?: number | string }
  | { k: "notify"; title: string; message: string }
  | { k: "wait"; min: number };
export type Step = Trigger | Cond | Action;

export interface Model {
  alias: string;
  description?: string;
  mode?: string;
  triggers: Trigger[];
  conditions: Cond[];
  actions: Action[];
}
export type Config = Record<string, unknown>;

export const NOT_LOADED = "Gespeichert, aber Home Assistant lädt den Ablauf nicht. Vermutlich fehlt in der configuration.yaml die Zeile „automation: !include automations.yaml“.";
export const ID_PREFIX = "jotunland_eigen_";
export const LOG_NAME = "Jotunland Automation";
export const SURPLUS = "sensor.jotunland_pv_ueberschuss";
export const AWAY = "input_boolean.jotunland_abwesend";
export const MELDEN = "script.jotunland_melden";
export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
export const DAY_DE: Record<string, string> = { mon: "Mo", tue: "Di", wed: "Mi", thu: "Do", fri: "Fr", sat: "Sa", sun: "So" };

export const emptyModel = (): Model => ({ alias: "", triggers: [], conditions: [], actions: [] });
export const newId = () => `${ID_PREFIX}${Date.now().toString(36)}`;
const domainOf = (id: string) => id.split(".")[0];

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

export const SERVICES: Record<string, Service[]> = {
  light: [{ ...ON, field: { key: "brightness_pct", label: "Helligkeit", unit: "%", min: 1, max: 100, step: 1, start: 60, optional: true } }, OFF, TOGGLE],
  switch: [ON, OFF, TOGGLE],
  input_boolean: [ON, OFF, TOGGLE],
  fan: [ON, OFF, TOGGLE],
  climate: [
    { service: "set_temperature", label: "Temperatur", verb: "auf", field: { key: "temperature", label: "Solltemperatur", unit: "°C", min: 5, max: 30, step: 0.5, start: 20 } },
    { service: "set_hvac_mode", label: "Aus", verb: "ausschalten", fixed: { hvac_mode: "off" } },
    { service: "set_hvac_mode", label: "Heizen", verb: "wieder heizen lassen", fixed: { hvac_mode: "heat" } },
  ],
  cover: [
    { service: "open_cover", label: "Öffnen", verb: "öffnen" },
    { service: "close_cover", label: "Schließen", verb: "schließen" },
    { service: "set_cover_position", label: "Position", verb: "auf", field: { key: "position", label: "Position", unit: "%", min: 0, max: 100, step: 5, start: 50 } },
  ],
  lock: [{ service: "lock", label: "Verriegeln", verb: "verriegeln" }],
  media_player: [OFF, { service: "media_pause", label: "Pausieren", verb: "pausieren" }],
  input_select: [PICK],
  select: [PICK],
  input_number: [{ service: "set_value", label: "Wert", verb: "auf", field: { key: "value", label: "Wert" } }],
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
const BY_CLASS: Record<string, Words> = {
  window: OPEN, door: OPEN, opening: OPEN, garage_door: OPEN,
  motion: MOTION, occupancy: MOTION, presence: MOTION,
  moisture: { on: ["meldet Wasser", "meldet Wasser"], off: ["ist wieder trocken", "ist trocken"] },
  smoke: { on: ["meldet Rauch", "meldet Rauch"], off: ["meldet keinen Rauch mehr", "meldet keinen Rauch"] },
  problem: { on: ["meldet eine Störung", "meldet eine Störung"], off: ["ist wieder in Ordnung", "ist in Ordnung"] },
};
const BY_DOMAIN: Record<string, Words> = {
  cover: { open: ["wird geöffnet", "ist offen"], closed: ["wird geschlossen", "ist zu"] },
  lock: { locked: ["wird verriegelt", "ist verriegelt"], unlocked: ["wird entriegelt", "ist entriegelt"] },
  person: { home: ["kommt nach Hause", "ist zuhause"], not_home: ["geht weg", "ist weg"] },
  climate: { off: ["wird ausgeschaltet", "ist aus"], heat: ["wird auf Heizen gestellt", "steht auf Heizen"], auto: ["wird auf Automatik gestellt", "steht auf Automatik"] },
  media_player: { playing: ["spielt", "spielt"], paused: ["pausiert", "ist pausiert"], off: ["geht aus", "ist aus"] },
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

const minutes = (m: number) => (m % 60 === 0 && m >= 60 ? `${m / 60} Std.` : `${fmtNum(m, m % 1 ? 1 : 0)} min`);
const valueText = (v: number, unit?: unknown) => `${fmtNum(v, Number.isInteger(v) ? 0 : 1)}${unit ? ` ${unit}` : ""}`;
const nameOf = (s: HassEntities, id: string) => (id === SURPLUS ? "PV-Überschuss" : name(s[id], id));
const unitOf = (s: HassEntities, id: string) => (id.startsWith("climate.") ? "°C" : s[id]?.attributes.unit_of_measurement);

export function describeTrigger(t: Trigger, s: HassEntities): string {
  switch (t.k) {
    case "time":
      return `Um ${t.at} Uhr`;
    case "sun": {
      const at = t.event === "sunset" ? "Sonnenuntergang" : "Sonnenaufgang";
      return t.offset ? `${minutes(Math.abs(t.offset))} ${t.offset < 0 ? "vor" : "nach"} ${at}` : `Bei ${at}`;
    }
    case "button": {
      if (!t.device) return "Taster wählen";
      const label = pressLabel(t.press);
      return `${deviceNames.get(t.device) ?? "Unbekannter Taster"}: ${!t.press.type ? "Taste wählen" : /^(Kurz|Lange|Doppelt|Dreimal|Viermal|Drücken|Loslassen|Nach) ?/.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label}`;
    }
    case "state": {
      if (!t.entity) return "Gerät wählen";
      const w = stateWords(s[t.entity], t.entity)[t.to];
      return t.min ? `${nameOf(s, t.entity)} ${w?.[1] ?? `ist „${t.to}“`} – seit ${minutes(t.min)}` : `${nameOf(s, t.entity)} ${w?.[0] ?? `wechselt auf „${t.to}“`}`;
    }
    case "number":
      return t.entity ? `${nameOf(s, t.entity)} ${t.op === "above" ? "über" : "unter"} ${valueText(t.value, unitOf(s, t.entity))}${t.min ? ` – seit ${minutes(t.min)}` : ""}` : "Messwert wählen";
  }
}

export function describeCond(c: Cond, s: HassEntities): string {
  switch (c.k) {
    case "time":
      return `Zwischen ${c.from} und ${c.to} Uhr`;
    case "days": {
      const d = DAYS.filter((x) => c.days.includes(x));
      const list = d.join();
      return list === "mon,tue,wed,thu,fri" ? "Montag bis Freitag" : list === "sat,sun" ? "Am Wochenende" : d.length ? `Am ${d.map((x) => DAY_DE[x]).join(", ")}` : "Tage wählen";
    }
    case "dark":
      return c.dark ? "Es ist dunkel" : "Es ist hell";
    case "state":
      return c.entity ? `${nameOf(s, c.entity)} ${stateWords(s[c.entity], c.entity)[c.to]?.[1] ?? `ist „${c.to}“`}` : "Gerät wählen";
    case "number":
      return c.entity ? `${nameOf(s, c.entity)} ${c.op === "above" ? "über" : "unter"} ${valueText(c.value, unitOf(s, c.entity))}` : "Messwert wählen";
  }
}

export function describeAction(a: Action, s: HassEntities): string {
  switch (a.k) {
    case "wait":
      return `${minutes(a.min)} warten`;
    case "notify":
      return a.message ? `Meldung: „${a.message}“` : "Text der Meldung eingeben";
    case "do": {
      if (!a.entity) return "Gerät wählen";
      const sv = serviceOf(a);
      const f = sv?.field;
      const value = !f || a.value === undefined ? "" : typeof a.value === "string" ? `„${a.value}“` : valueText(a.value, f.unit ?? unitOf(s, a.entity));
      return `${nameOf(s, a.entity)} ${f && !f.optional ? `auf ${value}` : `${sv?.verb ?? a.service}${value ? ` (${value})` : ""}`}`;
    }
  }
}

/** Vorschlag für den Namen: „Stehlampe einschalten · Bei Sonnenuntergang“ */
export function suggestAlias(m: Model, s: HassEntities): string {
  const a = m.actions.find((x) => x.k !== "wait"), t = m.triggers[0];
  if (!a || !t || !complete(a) || !complete(t)) return "";
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
  return `${cap(a.k === "notify" ? "Meldung" : describeAction(a, s))} · ${describeTrigger(t, s).split(" – seit ")[0]}`;
}

/** Fehlt an diesem Schritt noch etwas? */
export function complete(x: Step): boolean {
  switch (x.k) {
    case "state": return !!x.entity && !!x.to;
    case "number": return !!x.entity && Number.isFinite(x.value);
    case "time": return "at" in x ? /^\d\d:\d\d$/.test(x.at) : /^\d\d:\d\d$/.test(x.from) && /^\d\d:\d\d$/.test(x.to) && x.from !== x.to;
    case "button": return !!x.device && !!x.press.type;
    case "days": return x.days.length > 0;
    case "notify": return !!x.message.trim();
    case "wait": return x.min > 0;
    case "do": {
      const f = x.entity ? serviceOf(x) : undefined;
      return !!f && (!f.field || f.field.optional || (x.value !== undefined && x.value !== "" && !Number.isNaN(x.value)));
    }
    default: return true;
  }
}
export const ready = (m: Model) => m.triggers.length > 0 && m.actions.some((a) => a.k !== "wait") && [...m.triggers, ...m.conditions, ...m.actions].every(complete);

/* ------------------------------------------------- Modell → HA-Automation -- */

const hms = (min: number) => {
  const sec = Math.round(Math.abs(min) * 60);
  return `${min < 0 ? "-" : ""}${[Math.floor(sec / 3600), Math.floor((sec % 3600) / 60), sec % 60].map((n) => String(n).padStart(2, "0")).join(":")}`;
};
const OFFLINE = ["unavailable", "unknown"];
/** Thermostate haben keinen Messwert als Zustand – die Raumtemperatur steht im Attribut */
const attr = (id: string) => (id.startsWith("climate.") ? { attribute: "current_temperature" } : {});

const buildTrigger = (t: Trigger): Config => {
  switch (t.k) {
    // not_from: ein Gerät, das nach Funkloch oder Neustart wieder auftaucht, hat nichts „geöffnet“
    case "state": return { trigger: "state", entity_id: t.entity, not_from: OFFLINE, to: t.to, ...(t.min ? { for: hms(t.min) } : {}) };
    case "number": return { trigger: "numeric_state", entity_id: t.entity, ...attr(t.entity), [t.op]: t.value, ...(t.min ? { for: hms(t.min) } : {}) };
    case "time": return { trigger: "time", at: `${t.at}:00` };
    case "button": return { trigger: "device", device_id: t.device, ...t.press };
    case "sun": return { trigger: "sun", event: t.event, ...(t.offset ? { offset: hms(t.offset) } : {}) };
  }
};
const buildCond = (c: Cond): Config => {
  switch (c.k) {
    case "state": return { condition: "state", entity_id: c.entity, state: c.to };
    case "number": return { condition: "numeric_state", entity_id: c.entity, ...attr(c.entity), [c.op]: c.value };
    case "time": return { condition: "time", after: `${c.from}:00`, before: `${c.to}:00` };
    case "days": return { condition: "time", weekday: DAYS.filter((d) => c.days.includes(d)) };
    case "dark": return { condition: "state", entity_id: "sun.sun", state: c.dark ? "below_horizon" : "above_horizon" };
  }
};
const buildAction = (a: Action, melden: boolean): Config => {
  switch (a.k) {
    case "wait": return { delay: hms(a.min) };
    case "notify":
      return melden
        ? { action: MELDEN, data: { titel: a.title || "Jotunland", nachricht: a.message } }
        : { action: "persistent_notification.create", data: { title: a.title || "Jotunland", message: a.message } };
    case "do": {
      const sv = serviceOf(a);
      const data = sv?.fixed ?? (sv?.field && a.value !== undefined ? { [sv.field.key]: a.value } : undefined);
      return { action: `${domainOf(a.entity)}.${a.service}`, target: { entity_id: a.entity }, ...(data ? { data } : {}) };
    }
  }
};

/** Entscheidung fürs Logbuch: was passiert und warum. Geschweifte Klammern hielte HA für eine Vorlage. */
const logText = (m: Model, s: HassEntities) => {
  const what = m.actions.filter((a) => a.k !== "wait").map((a) => (a.k === "notify" ? "Meldung" : describeAction(a, s))).join(", ");
  const why = m.triggers.map((t) => describeTrigger(t, s)).join(" oder ");
  // Der vorgeschlagene Name sagt schon dasselbe – nur eigene Namen voranstellen
  const own = m.alias && m.alias !== suggestAlias(m, s) ? `${m.alias}: ` : "";
  return `${own}${what} – ${why}`.replace(/[{}]/g, "");
};

export function build(m: Model, s: HassEntities): Config {
  const target = m.actions.find((a) => a.k === "do");
  return {
    alias: m.alias,
    description: m.description ?? "",
    triggers: m.triggers.map(buildTrigger),
    conditions: m.conditions.map(buildCond),
    actions: [
      // zuerst die Entscheidung: nach „warten“ käme sie zu spät
      { action: "logbook.log", data: { name: LOG_NAME, message: logText(m, s), ...(target?.k === "do" ? { entity_id: target.entity } : {}) } },
      ...m.actions.map((a) => buildAction(a, !!s[MELDEN])),
    ],
    // Mit Wartezeit: neuer Anlass beginnt von vorn (Licht bleibt an, solange sich etwas bewegt)
    mode: m.mode ?? (m.actions.some((a) => a.k === "wait") ? "restart" : "single"),
  };
}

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
const ids = (v: unknown): string[] => {
  const l = list(v).map(toText).flatMap((x) => x.split(",").map((y) => y.trim()));
  return l.length && l.every((x) => /^[a-z_]+\.\w+$/.test(x)) ? l : fail();
};
/** Nur bekannte Felder – alles andere kennt der Baukasten nicht und dürfte es nicht verlieren */
function only(o: unknown, keys: string[]): Config {
  if (!isObj(o)) return fail();
  const rest = Object.entries(o).filter(([k, v]) => !keys.includes(k) && !(k === "enabled" && v === true) && !((k === "metadata" || k === "data") && isObj(v) && !Object.keys(v).length));
  return rest.length ? fail() : o;
}
const noAttr = (id: string, a: unknown) => a === undefined || (id.startsWith("climate.") && a === "current_temperature") || fail();
/** Ein Thermostat ohne Attribut hätte keinen Zahlenwert */
const number = (o: Config) => ids(o.entity_id).map((entity) => (noAttr(entity, o.attribute), entity));

function parseTrigger(o: unknown): Trigger[] {
  const kind = isObj(o) ? o.trigger ?? o.platform : undefined;
  if (kind === "state") {
    const t = only(o, ["trigger", "platform", "entity_id", "to", "for", "not_from"]);
    if (t.not_from !== undefined && !list(t.not_from).every((x) => OFFLINE.includes(String(x)))) fail();
    const to = list(t.to).map(toText);
    if (!to.length) fail();
    return ids(t.entity_id).flatMap((entity) => to.map((x) => ({ k: "state" as const, entity, to: x, min: toMin(t.for) })));
  }
  if (kind === "numeric_state") {
    const t = only(o, ["trigger", "platform", "entity_id", "above", "below", "for", "attribute"]);
    if ((t.above === undefined) === (t.below === undefined)) fail();
    const op: Op = t.above !== undefined ? "above" : "below";
    return number(t).map((entity) => ({ k: "number", entity, op, value: toNumber(t[op]), min: toMin(t.for) }));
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
  return fail();
}

function parseCond(o: unknown): Cond[] {
  const kind = isObj(o) ? o.condition : undefined;
  if (kind === "state") {
    const c = only(o, ["condition", "entity_id", "state"]);
    const st = list(c.state).map(toText);
    if (st.length !== 1) fail(); // mehrere Zustände heißen „oder“
    return ids(c.entity_id).map((entity) => (entity === "sun.sun" ? { k: "dark", dark: st[0] === "below_horizon" } : { k: "state", entity, to: st[0] }));
  }
  if (kind === "numeric_state") {
    const c = only(o, ["condition", "entity_id", "above", "below", "attribute"]);
    const ops = (["above", "below"] as const).filter((x) => c[x] !== undefined);
    if (!ops.length) fail();
    return number(c).flatMap((entity) => ops.map((op) => ({ k: "number" as const, entity, op, value: toNumber(c[op]) })));
  }
  if (kind === "time") {
    const c = only(o, ["condition", "after", "before", "weekday"]);
    const out: Cond[] = [];
    if (c.after !== undefined || c.before !== undefined) out.push({ k: "time", from: toClock(c.after), to: toClock(c.before) });
    if (c.weekday !== undefined) out.push({ k: "days", days: list(c.weekday).map((d) => (DAYS.includes(String(d)) ? String(d) : fail())) });
    return out.length ? out : fail();
  }
  return fail();
}

function parseAction(o: unknown): Action[] {
  if (!isObj(o)) return fail();
  if ("delay" in o) {
    const min = toMin(only(o, ["delay"]).delay);
    return min > 0 ? [{ k: "wait", min }] : fail();
  }
  const service = o.action ?? o.service;
  const { target, data = {}, entity_id } = only(o, ["action", "service", "target", "data", "entity_id"]);
  if (!isObj(data)) return fail();
  if (service === MELDEN || service === "persistent_notification.create") {
    const [t, n] = service === MELDEN ? ["titel", "nachricht"] : ["title", "message"];
    only(data, [t, n]);
    if (target !== undefined || entity_id !== undefined) fail();
    return [{ k: "notify", title: data[t] === undefined ? "" : toText(data[t]), message: toText(data[n]) }];
  }
  const [domain, sv] = toText(service).split(".");
  const { entity_id: inData, ...values } = data;
  const where = target === undefined ? entity_id ?? inData : only(target, ["entity_id"]).entity_id;
  return ids(where).map((entity) => {
    if (domainOf(entity) !== domain) fail();
    const options = (SERVICES[domain] ?? []).filter((x) => x.service === sv);
    const keys = Object.keys(values);
    if (!keys.length) return options.some((x) => !x.fixed && (!x.field || x.field.optional)) ? { k: "do", entity, service: sv } : fail();
    if (keys.length > 1) fail();
    const v = values[keys[0]];
    if (options.some((x) => x.fixed && x.fixed[keys[0]] === v)) return { k: "do", entity, service: sv, value: v as string };
    const f = options.find((x) => x.field?.key === keys[0])?.field;
    if (!f || (typeof v === "string" && /[{}]/.test(v))) return fail();
    return { k: "do", entity, service: sv, value: f.options ? toText(v) : toNumber(v) };
  });
}

/** null = im HA-Editor gebaut und reicher, als der Baukasten es darstellen kann */
export function parse(c: Config): Model | null {
  try {
    const known = ["id", "alias", "description", "triggers", "trigger", "conditions", "condition", "actions", "action", "mode"];
    if (Object.keys(c).some((k) => !known.includes(k))) return null;
    const actions = list(c.actions ?? c.action).filter((a) => !(isObj(a) && a.action === "logbook.log" && isObj(a.data) && a.data.name === LOG_NAME));
    const auto = actions.some((a) => isObj(a) && "delay" in a) ? "restart" : "single";
    const mode = c.mode === undefined ? "single" : toText(c.mode);
    return {
      alias: toText(c.alias ?? ""),
      ...(c.description ? { description: toText(c.description) } : {}),
      ...(mode !== auto ? { mode } : {}),
      triggers: list(c.triggers ?? c.trigger).flatMap(parseTrigger),
      conditions: list(c.conditions ?? c.condition).flatMap(parseCond),
      actions: actions.flatMap(parseAction),
    };
  } catch (e) {
    if (e instanceof Unknown) return null;
    throw e;
  }
}

/* ------------------------------------------------------------ Gegenstück -- */

const FLIP: Record<string, string> = { on: "off", off: "on", open: "closed", closed: "open", home: "not_home", not_home: "home", turn_on: "turn_off", turn_off: "turn_on", open_cover: "close_cover", close_cover: "open_cover" };

/** „Einschalten bei Überschuss“ → „Ausschalten, wenn er weg ist“. null, wenn es kein eindeutiges Gegenteil gibt. */
export function counterpart(m: Model): Model | null {
  if (m.triggers.length !== 1 || m.actions.length !== 1) return null;
  const t = m.triggers[0], a = m.actions[0];
  if (a.k !== "do" || !FLIP[a.service] || !["light", "switch", "input_boolean", "fan", "cover"].includes(domainOf(a.entity))) return null;
  let back: Trigger;
  if (t.k === "state" && FLIP[t.to]) back = { ...t, to: FLIP[t.to], min: t.min || (domainOf(t.entity) === "binary_sensor" ? 3 : 0) };
  // Läuft das Gerät, verbraucht es den Überschuss selbst – aus also erst, wenn fast nichts mehr übrig ist
  else if (t.k === "number") back = { ...t, op: t.op === "above" ? "below" : "above", value: t.entity === SURPLUS ? 100 : t.value };
  else if (t.k === "sun") back = { k: "sun", event: t.event === "sunset" ? "sunrise" : "sunset", offset: 0 };
  else if (t.k === "time") back = { k: "time", at: `${String((Number(t.at.slice(0, 2)) + 2) % 24).padStart(2, "0")}:${t.at.slice(3)}` };
  else return null;
  return { alias: "", triggers: [back], conditions: [], actions: [{ k: "do", entity: a.entity, service: FLIP[a.service] }] };
}

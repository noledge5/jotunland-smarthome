import type { HassEntities, HassEntity } from "home-assistant-js-websocket";
import type { Action, Config, Way } from "./automation";

/* ------------------------------------------------------------------------- *
 * „Dimmen“ im Baukasten. Solange die Taste gehalten wird, gibt Home Assistant
 * alle 0,4 s die nächste Helligkeit vor. Das Loslassen ist ein zweiter Auslöser
 * desselben Ablaufs und bricht den laufenden Durchgang ab (mode: restart). Er
 * hört immer zu und geht deshalb nicht verloren, während ein Befehl unterwegs
 * ist – anders als ein „Warten auf …“ zwischen zwei Schritten.
 * ------------------------------------------------------------------------- */

export type Dim = Extract<Action, { k: "dim" }>;

/** Takt beim Halten: schneller kommt Zigbee mit mehreren Lampen nicht mehr mit */
export const TICK_MS = 400;
/** Etwas länger als der Takt, sonst bliebe die Lampe zwischen zwei Vorgaben kurz stehen */
export const GLIDE_S = 0.5;
/** So viele Takte steht sie am Ende still, bevor es im Wechsel zurückgeht */
const REST = 2;
/** Vorgaben: Prozent je Takt beim Halten, Prozent je Druck */
export const PACE = 10, STAIR = 20;

const WAYS: Record<string, Way> = { heller: "up", dunkler: "down", wechsel: "both", reihum: "both" };
const wayName = (a: Dim) => (a.dir === "up" ? "heller" : a.dir === "down" ? "dunkler" : a.hold ? "wechsel" : "reihum");
/** Kennt die Lampe mehr als an und aus? */
export const isDimmable = (e?: HassEntity) => !!e?.entity_id.startsWith("light.") && ((e.attributes.supported_color_modes as string[] | undefined) ?? []).some((m) => m !== "onoff");
/** Helligkeit in Prozent; undefined, wenn sie aus ist oder keine kennt */
export const brightnessOf = (e?: HassEntity) => (e?.attributes.brightness == null ? undefined : Math.max(1, Math.round((Number(e.attributes.brightness) / 255) * 100)));
export const lampsOf = (a: Dim) => [a.entity, ...(a.more ?? [])];

/* ---------------------------------------------- Rechnung für „Ausprobieren“ -- */

/** Helligkeit jetzt in Prozent, 0 = aus */
export const levelsNow = (a: Dim, s: HassEntities): number[] =>
  lampsOf(a).map((id) => (s[id]?.state === "on" ? brightnessOf(s[id]) ?? 0 : 0));

export interface DimRun {
  /** zuerst heller? */
  up: boolean;
  /** Takte bis ans erste Ende */
  way: number;
  /** Takte insgesamt; 0 = es gibt nichts zu tun */
  end: number;
}
export function dimRun(a: Dim, start: number[]): DimRun {
  const low = Math.min(...start), high = Math.max(...start);
  const up = a.dir === "up" || (a.dir === "both" && high <= 50);
  const way = Math.ceil((up ? 100 - low : high - 1) / a.step);
  return { up, way, end: Math.max(0, a.dir === "both" ? way + REST + Math.ceil(99 / a.step) : way) };
}
/** Helligkeit beim i-ten Takt (ab 1). 0 = die Lampe war aus und bleibt es. */
export function dimAt(a: Dim, start: number[], i: number): number[] {
  const { up, way } = dimRun(a, start);
  const there = Math.min(i, way) * a.step, back = Math.max(i - way - REST, 0) * a.step;
  return start.map((x) => (!up && !x ? 0 : up ? Math.max(Math.min(x + there, 100) - back, 1) : Math.min(Math.max(x - there, 1) + back, 100)));
}
/** Helligkeit nach einem Druck. Reihum rastet auf ganze Stufen ein und fängt nach „ganz hell“ unten wieder an. */
export function dimStep(a: Dim, start: number[]): number[] {
  const n = (Math.floor(Math.max(...start) / a.step + 0.4) + 1) * a.step;
  return start.map((x) => (a.dir === "up" ? Math.min(x + a.step, 100) : a.dir === "both" ? (n <= 100 ? n : a.step) : x ? Math.max(x - a.step, 1) : 0));
}

/* ------------------------------------------------- Dasselbe als Vorlagen -- */

const START = "[{% for l in dimmen.lampen %}{% set b = state_attr(l, 'brightness') | int(0) %}{{ [(b / 2.55) | round, 1] | max if b else 0 }},{% endfor %}]";
const UP = "{{ dimmen.richtung == 'heller' or (dimmen.richtung == 'wechsel' and start | max <= 50) }}";
const WAY = "{{ ((100 - start | min if auf else start | max - 1) / dimmen.stufe) | round(0, 'ceil') }}";
const END = `{{ weg + ${REST} + (99 / dimmen.stufe) | round(0, 'ceil') if dimmen.richtung == 'wechsel' else weg }}`;
const GLIDE = `[{% set hin = [repeat.index, weg] | min * dimmen.stufe %}{% set her = [repeat.index - weg - ${REST}, 0] | max * dimmen.stufe %}{% for x in start %}{{ ([[x + hin, 100] | min - her, 1] | max if auf else [[x - hin, 1] | max + her, 100] | min) if auf or x else 0 }},{% endfor %}]`;
const PRESSED = "[{% set n = ((start | max / dimmen.stufe + 0.4) | round(0, 'floor') + 1) * dimmen.stufe %}{% for x in start %}{{ [x + dimmen.stufe, 100] | min if dimmen.richtung == 'heller' else (n if n <= 100 else dimmen.stufe) if dimmen.richtung == 'reihum' else [x - dimmen.stufe, 1] | max if x else 0 }},{% endfor %}]";

const template = (value_template: string): Config => ({ condition: "template", value_template });

/** Beim Halten: [Werte, „gibt es etwas zu tun?“, Schleife], sonst [Werte, je Lampe ein Befehl] */
export function buildDim(a: Dim): Config[] {
  const lamps = lampsOf(a);
  const dimmen = { lampen: lamps, richtung: wayName(a), stufe: a.step };
  // Dunkler macht ausgeschaltete Lampen nicht an
  const mayStayOff = a.hold ? a.dir !== "up" && lamps.length > 1 : a.dir === "down";
  const set = lamps.map((entity_id, k): Config => {
    const call = { action: "light.turn_on", target: { entity_id }, data: { brightness_pct: `{{ hell[${k}] }}`, transition: GLIDE_S } };
    return mayStayOff ? { if: [template(`{{ hell[${k}] > 0 }}`)], then: [call] } : call;
  });
  if (!a.hold) return [{ variables: { dimmen, start: START, hell: PRESSED } }, ...set];
  return [
    { variables: { dimmen, start: START, auf: UP, weg: WAY, ende: END } },
    template("{{ ende > 0 }}"),
    { repeat: { sequence: [{ variables: { hell: GLIDE } }, ...set, { delay: { milliseconds: TICK_MS } }], until: [template("{{ repeat.index >= ende }}")] } },
  ];
}

/** Gleicher Inhalt, egal in welcher Reihenfolge die Felder stehen */
export const same = (a: unknown, b: unknown): boolean =>
  a === b || (typeof a === "object" && typeof b === "object" && !!a && !!b && Array.isArray(a) === Array.isArray(b) && Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, v]) => same(v, (b as Config)[k])));

/** Schritte aus buildDim() zurücklesen, mit der Zahl der verbrauchten. null, sobald jemand etwas daran geändert hat. */
export function readDim(rest: unknown[], hold: boolean): { a: Dim; used: number } | null {
  const d = (rest[0] as { variables?: { dimmen?: { lampen?: unknown; richtung?: unknown; stufe?: unknown } } } | undefined)?.variables?.dimmen;
  const lamps = Array.isArray(d?.lampen) ? (d.lampen as unknown[]) : [], dir = WAYS[String(d?.richtung)], step = d?.stufe;
  if (!lamps.length || !lamps.every((x) => typeof x === "string" && /^light\.\w+$/.test(x)) || !dir || typeof step !== "number" || !(step > 0 && step <= 100)) return null;
  const [entity, ...more] = lamps as string[];
  const a: Dim = { k: "dim", entity, ...(more.length ? { more } : {}), dir, step, ...(hold ? { hold: true } : {}) };
  const made = buildDim(a);
  return same(made, rest.slice(0, made.length)) ? { a, used: made.length } : null;
}

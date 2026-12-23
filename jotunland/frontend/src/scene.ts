import type { HassEntities, HassEntity } from "home-assistant-js-websocket";
import type { Mapping, RoomConfig } from "./config";
import { norm, type EntityInfo } from "./discovery";
import { balance } from "./energy";
import { num, unavailable } from "./format";

/* Was das Hausbild zeigt – alles aus echten Werten, damit das Bild nie etwas behauptet, was nicht stimmt.
   Fehlt ein Wert, bleibt das Bauteil ruhig. */

/* ---------------------------------------------------------------- Himmel ---- */

export type Phase = "night" | "dawn" | "day" | "dusk";
export interface Sky {
  phase: Phase;
  /** Weg der Sonne (nachts des Mondes): 0 = Aufgang, 1 = Untergang */
  p: number;
  /** Höhe der Bahn 0–1: im Winter steht die Sonne tief */
  high: number;
}

const minuteOf = (t: number) => new Date(t).getHours() * 60 + new Date(t).getMinutes();
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));

/** Stand des Himmels zur Zeit t. sun.sun nennt nur die nächsten Zeiten – die von heute weichen davon um höchstens ein paar Minuten ab. */
export function skyAt(t: number, sun?: HassEntity): Sky {
  const at = (key: string, fallback: number) => {
    const ms = Date.parse(String(sun?.attributes[key] ?? ""));
    return isNaN(ms) ? fallback : minuteOf(ms);
  };
  const rise = at("next_rising", 7 * 60), set = at("next_setting", 19 * 60), m = minuteOf(t), day = set - rise;
  const phase: Phase = m >= rise - 25 && m < rise + 45 ? "dawn" : m >= set - 45 && m < set + 25 ? "dusk" : m >= rise && m < set ? "day" : "night";
  const p = phase === "night" ? ((m - set + 1440) % 1440) / (1440 - day) : (m - rise) / day;
  return { phase, p: clamp(p), high: 0.5 + 0.5 * clamp((day - 480) / 510) };
}

/** Mondphase: 0 = Neumond, 0,5 = Vollmond (gerechnet ab dem Neumond vom 6. Januar 2000) */
export const moonPhase = (t: number) => (((t - Date.UTC(2000, 0, 6, 18, 14)) / 86_400_000 / 29.530588853) % 1 + 1) % 1;

export type Season = "spring" | "summer" | "autumn" | "winter";
export const seasonOf = (t: number): Season => (["winter", "winter", "spring", "spring", "spring", "summer", "summer", "summer", "summer", "autumn", "autumn", "winter"] as Season[])[new Date(t).getMonth()];
/** Lichterkette vom 1. Dezember bis Dreikönig */
export const festive = (t: number) => new Date(t).getMonth() === 11 || (new Date(t).getMonth() === 0 && new Date(t).getDate() <= 6);

/** Zu dieser Uhrzeit brennt abends oder früh Licht im Haus, nachts nicht */
export const awake = (t: number) => new Date(t).getHours() >= 6 && new Date(t).getHours() < 23;

/* ---------------------------------------------------------------- Wetter ---- */

export interface Weather {
  /** 0 = klar … 4 = geschlossene Wolkendecke */
  clouds: number;
  /** 0 = trocken, 1 = Regen, 2 = Starkregen */
  rain: number;
  snow: number;
  fog: boolean;
  storm: boolean;
  /** km/h */
  wind: number;
  /** Wind aus Osten: Wolken ziehen nach links */
  back: boolean;
}

const SKY_OF: Record<string, Partial<Weather>> = {
  partlycloudy: { clouds: 2 }, cloudy: { clouds: 4 }, exceptional: { clouds: 2 }, fog: { clouds: 2, fog: true }, hail: { clouds: 4, rain: 2 },
  lightning: { clouds: 4, storm: true }, "lightning-rainy": { clouds: 4, rain: 2, storm: true }, pouring: { clouds: 4, rain: 2 }, rainy: { clouds: 4, rain: 1 },
  snowy: { clouds: 4, snow: 2 }, "snowy-rainy": { clouds: 4, rain: 1, snow: 1 }, windy: { clouds: 1, wind: 45 }, "windy-variant": { clouds: 3, wind: 45 },
};
const KMH: Record<string, number> = { "km/h": 1, "m/s": 3.6, mph: 1.609, kn: 1.852, "ft/s": 1.097 };

export function weatherOf(e?: HassEntity): Weather {
  const a = e?.attributes ?? {}, speed = Number(a.wind_speed) * (KMH[String(a.wind_speed_unit)] ?? 1);
  const w = { clouds: 0, rain: 0, snow: 0, fog: false, storm: false, wind: 8, back: Number(a.wind_bearing) > 0 && Number(a.wind_bearing) < 180, ...SKY_OF[e?.state ?? ""] };
  // auf 5 km/h gerundet: Wolken sollen nicht bei jeder Messung ihr Tempo ändern
  return speed >= 0 ? { ...w, wind: Math.round(speed / 5) * 5 } : w;
}

/* ----------------------------------------------------------------- Räume ---- */

/** Ein Fenster am Haus steht für einen echten Raum */
export interface Pane {
  heat: boolean;
  open: boolean;
  light: boolean;
}
export interface PanePlan {
  panes: { climates: string[]; contacts: string[]; lights: string[] }[];
  door?: string;
}
/** So viele Fenster hat das Haus */
export const PANES = 6;

const CONTACT = ["window", "door", "opening"];
const DOOR = /haust(ü|ue)r|eingang|front ?door/i;

/** Welches Fenster zeigt welchen Raum? Erst die beheizten Räume, dann alle übrigen mit Licht oder Fensterkontakt. */
export function planPanes(rooms: RoomConfig[], infos: EntityInfo[]): PanePlan {
  const areaOf = new Map(infos.map((i) => [i.id, i.meta?.area_id ?? ""]));
  const list: PanePlan["panes"] = [], known = new Map<string, PanePlan["panes"][number]>();
  const paneOf = (room: string) => {
    let pane = known.get(room);
    if (pane) return pane;
    // mehr Räume als Fenster: zusammenlegen statt weglassen
    if (list.length < PANES) list.push((pane = { climates: [], contacts: [], lights: [] }));
    else pane = list[known.size % PANES];
    known.set(room, pane);
    return pane;
  };
  const keyOf = (r: RoomConfig) => areaOf.get(r.climate) || r.climate;
  for (const r of rooms) {
    const pane = paneOf(keyOf(r));
    pane.climates.push(r.climate);
    if (r.window) pane.contacts.push(r.window);
  }
  const placed = new Set(rooms.map((r) => r.window));
  let door: string | undefined;
  for (const i of infos) {
    const contact = i.domain === "binary_sensor" && CONTACT.includes(i.deviceClass);
    if (i.meta?.hidden || placed.has(i.id) || (!contact && i.domain !== "light")) continue;
    if (contact && DOOR.test(i.name)) door ??= i.id;
    else {
      // In Home Assistant keinem Raum zugeordnet: „Fenster Schlafzimmer“ gehört trotzdem zum Schlafzimmer
      const named = rooms.find((r) => norm(i.name).includes(norm(r.name)));
      const pane = paneOf(areaOf.get(i.id) || (named ? keyOf(named) : ""));
      (contact ? pane.contacts : pane.lights).push(i.id);
    }
  }
  return { panes: list, door };
}

/* ----------------------------------------------------------------- Szene ---- */

export interface Scene {
  /** Leistungen in W; Batterie + = Entladen, Netz + = Bezug */
  pv: number;
  grid: number;
  battery: number;
  tank: number;
  car: number;
  soc?: number;
  /** Speicher 0–1: von kalt bis zur Abschalttemperatur */
  warm?: number;
  /** Auto angesteckt? undefined = nicht bekannt */
  plugged?: boolean;
  boiler: boolean;
  panes: Pane[];
  door: boolean;
  /** Home Assistant kennt keine Leuchten, aber jemand ist da: Abends brennt trotzdem Licht */
  cosy: boolean;
  weather: Weather;
}

/** Steht das Auto an der Wallbox? Kennt OCPP („SuspendedEV“), go-e und deutsche Texte. */
export function carAt(state?: string): boolean | undefined {
  if (!state) return undefined;
  if (/nicht|disconnected|not.?connected|no.?(car|vehicle)|^(available|idle|frei|bereit)$/i.test(state)) return false;
  return /charg|preparing|suspended|finishing|connected|complete|plugged|lädt|laden|angesteckt|verbunden/i.test(state) || undefined;
}

/** Brennt der Pelletkessel? */
export const boilerRuns = (state = "") => /heizen|zünd|vorw[äa]rm|feuererhalt|last|läuft|burn|heating|running|firing/i.test(state) && !/\baus\b|bereit|störung|\boff\b|idle|standby/i.test(state);

const step = (v: number | undefined, by: number) => Math.round((v ?? 0) / by) * by;

export function sceneOf(s: HassEntities, mapping: Mapping, plan: PanePlan, weather?: string): Scene {
  const n = balance(s, mapping);
  const slot = (k: string) => (mapping[k] ? s[mapping[k]!] : undefined);
  const known = (e?: HassEntity) => (e && !unavailable(e) ? e.state : undefined);
  const on = (id: string) => s[id]?.state === "on";
  const status = known(slot("wallbox.status")), temp = num(slot("acthor.temperature")), limit = num(s["input_number.ac_thor_max_temp_messwert"]) ?? 60;
  const lights = plan.panes.some((p) => p.lights.length), people = Object.keys(s).filter((id) => id.startsWith("person."));
  return {
    // gerundet, damit ein paar Watt mehr nicht das ganze Bild neu zeichnen
    pv: step(n.pv, 10), grid: step(n.grid, 10), battery: step(n.battery, 10), tank: step(n.acthor, 10), car: step(n.wallbox, 10),
    soc: n.batterySoc === undefined ? undefined : Math.round(n.batterySoc),
    warm: temp === undefined ? undefined : Math.round(clamp((temp - 15) / Math.max(10, limit - 15)) * 50) / 50,
    plugged: (n.wallbox ?? 0) > 100 || carAt(status),
    boiler: boilerRuns(known(slot("pellet.state"))),
    panes: plan.panes.map((p) => ({ heat: p.climates.some((id) => s[id]?.attributes.hvac_action === "heating"), open: p.contacts.some(on), light: p.lights.some(on) })),
    door: !!plan.door && on(plan.door),
    // „unknown“ heißt nur: Dieser Person ist kein Handy zugeordnet
    cosy: !lights && !on("input_boolean.jotunland_abwesend") && (!people.length || people.some((id) => ["home", "unknown", "unavailable"].includes(s[id].state))),
    weather: weatherOf(weather ? s[weather] : undefined),
  };
}

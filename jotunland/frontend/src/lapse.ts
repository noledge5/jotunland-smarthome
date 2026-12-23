import type { HassEntities } from "home-assistant-js-websocket";
import { loadSamples } from "./history";

/* Zeitraffer: das Hausbild mit den Werten der letzten 24 Stunden – so ist immer ein ganzer Tag und eine ganze Nacht dabei */

const LAPSE_MS = 24 * 3_600_000;
/** Ein Schritt sind zehn Minuten */
export const LAPSE_STEP = 600_000;
/** Der letzte Schritt ist jetzt */
export const LAPSE_STEPS = LAPSE_MS / LAPSE_STEP;

/** Ein Augenblick: die Uhrzeit und alles, was damals galt */
export interface Moment {
  at: number;
  states: HassEntities;
}

/** Zustand ab einem Zeitpunkt; Thermostate und Wetter mit ihren Attributen von damals */
export interface Then {
  t: number;
  s: string;
  a?: Record<string, unknown>;
}
export type Past = Record<string, Then[]>;

/** Beginn, auf volle zehn Minuten gelegt */
export const lapseStart = (now: number) => Math.ceil(now / LAPSE_STEP) * LAPSE_STEP - LAPSE_MS;

/** Welche Entitäten liest `read`? So lädt der Zeitraffer genau das, was das Bild zeigt, und kein Wert bleibt heimlich auf dem Stand von jetzt stehen. */
export function readIds(states: HassEntities, read: (s: HassEntities) => unknown): string[] {
  const ids = new Set<string>();
  read(new Proxy(states, { get: (all, id: string) => (id in all && ids.add(id), all[id]) }));
  return [...ids];
}

/** Zustände zur Zeit t, nur aus dem Verlauf: Was damals nicht aufgezeichnet wurde, gilt als nicht erreichbar */
export function statesAt(now: HassEntities, past: Past, t: number): HassEntities {
  const out: HassEntities = {};
  for (const [id, list] of Object.entries(past)) {
    if (!now[id]) continue;
    let a = 0, b = list.length; // erster Eintrag nach t
    while (a < b) {
      const m = (a + b) >> 1;
      if (list[m].t > t) b = m;
      else a = m + 1;
    }
    const then = list[a - 1];
    out[id] = { ...now[id], state: then?.s ?? "unavailable", attributes: then?.a ?? now[id].attributes };
  }
  return out;
}

/** Temperatur, Heizbetrieb und Wind stehen in den Attributen, die der normale Verlauf weglässt */
const RICH = /^(climate|weather)\./;
type Point = { s: string; lu: number; a?: Record<string, unknown> };

export async function loadPast(ws: <T>(msg: Record<string, unknown>) => Promise<T>, ids: string[], from: number): Promise<Past> {
  const rich = ids.filter((id) => RICH.test(id));
  const [plain, full] = await Promise.all([
    loadSamples(ws, ids.filter((id) => !RICH.test(id)), from),
    rich.length ? ws<Record<string, Point[]>>({ type: "history/history_during_period", start_time: new Date(from).toISOString(), end_time: new Date().toISOString(), entity_ids: rich, minimal_response: false, no_attributes: false, significant_changes_only: false }) : {},
  ]);
  return { ...plain, ...Object.fromEntries(rich.map((id) => [id, ((full as Record<string, Point[]>)[id] ?? []).map((p) => ({ t: p.lu * 1000, s: p.s, a: p.a }))])) };
}

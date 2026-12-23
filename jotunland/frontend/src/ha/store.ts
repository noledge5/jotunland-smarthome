import { useRef, useSyncExternalStore } from "react";
import type { HassEntities, HassEntity } from "home-assistant-js-websocket";

/* ------------------------------------------------------------------------- *
 * Zustände liegen außerhalb von React. Jede Komponente abonniert nur, was sie
 * wirklich zeigt – eine neue PV-Leistung zeichnet nicht mehr die ganze Seite neu.
 * ------------------------------------------------------------------------- */

type Listener = () => void;

/** Kleiner Speicher für seltene Dinge (Meldungen, Entscheidungen, offene Dialoge) */
export function createStore<T>(initial: T) {
  let value = initial;
  const listeners = new Set<Listener>();
  const get = () => value;
  const subscribe = (l: Listener) => {
    listeners.add(l);
    return () => void listeners.delete(l);
  };
  return {
    get,
    subscribe,
    set(next: T | ((v: T) => T)) {
      const v = typeof next === "function" ? (next as (v: T) => T)(value) : next;
      if (Object.is(v, value)) return;
      value = v;
      for (const l of [...listeners]) l();
    },
    use: () => useSyncExternalStore(subscribe, get),
  };
}

const offline = (e: HassEntity) => e.state === "unavailable" || e.state === "unknown";

/** Was für die Erkennung zählt: Einheit, Klasse, Name und ob der Wert eine Zahl ist – nicht der Messwert */
function shapeOf(e: HassEntity): string {
  const a = e.attributes;
  const kind = offline(e) ? "?" : e.state !== "" && !isNaN(Number(e.state)) ? "n" : "t";
  return `${a.unit_of_measurement ?? ""}|${a.device_class ?? ""}|${a.friendly_name ?? ""}|${kind}`;
}

export class StateStore {
  states: HassEntities = {};
  /** Zuletzt erreichbarer Stand je Entität: ein kurz "unavailable" Sensor ändert die Zuordnung nicht */
  known: HassEntities = {};
  /** zählt hoch, wenn Entitäten dazukommen, verschwinden oder ihre Art wechseln */
  shape = 0;
  private shapes = new Map<string, string>();
  private byId = new Map<string, Set<Listener>>();
  private all = new Set<Listener>();
  private shapeListeners = new Set<Listener>();

  set(next: HassEntities) {
    const prev = this.states;
    if (next === prev) return;
    const changed: string[] = [];
    let shapeChanged = false;
    for (const id in next) {
      const e = next[id];
      if (e === prev[id]) continue;
      changed.push(id);
      const known = this.known[id];
      // offline gemeldet, aber schon einmal gesehen → letzter bekannter Stand bleibt Grundlage der Erkennung
      if (offline(e) && known && !offline(known)) continue;
      this.known[id] = e;
      const s = shapeOf(e);
      if (this.shapes.get(id) !== s) {
        this.shapes.set(id, s);
        shapeChanged = true;
      }
    }
    for (const id in prev) {
      if (id in next) continue;
      changed.push(id);
      delete this.known[id];
      this.shapes.delete(id);
      shapeChanged = true;
    }
    this.states = next;
    if (shapeChanged) this.shape++;
    if (!changed.length) return;
    const due = new Set<Listener>(this.all);
    for (const id of changed) this.byId.get(id)?.forEach((l) => due.add(l));
    if (shapeChanged) this.shapeListeners.forEach((l) => due.add(l));
    for (const l of due) l();
  }

  subscribe = (l: Listener) => {
    this.all.add(l);
    return () => void this.all.delete(l);
  };
  subscribeShape = (l: Listener) => {
    this.shapeListeners.add(l);
    return () => void this.shapeListeners.delete(l);
  };
  subscribeId(id: string, l: Listener) {
    let set = this.byId.get(id);
    if (!set) this.byId.set(id, (set = new Set()));
    set.add(l);
    return () => {
      set.delete(l);
      if (!set.size && this.byId.get(id) === set) this.byId.delete(id);
    };
  }
}

export const store = new StateStore();
/** Namen der Geräte – für Taster, die selbst keine Entität haben */
export const deviceNames = new Map<string, string>();
/** Aufräumen beim Wechsel der Verbindung (Zwischenspeicher anderer Module) */
export const onReset = new Set<Listener>();

export function shallowEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** Eine Entität – zeichnet nur neu, wenn genau sie sich ändert */
export function useEntityById(id?: string | null): HassEntity | undefined {
  const sub = useRef<{ id: string; fn: (l: Listener) => () => void }>(undefined);
  if (id && sub.current?.id !== id) sub.current = { id, fn: (l) => store.subscribeId(id, l) };
  return useSyncExternalStore(id ? sub.current!.fn : noSubscribe, () => (id ? store.states[id] : undefined));
}
const noSubscribe = () => () => undefined;

/** Auswahl aus allen Zuständen – zeichnet nur neu, wenn sich das Ergebnis ändert */
export function useStates<T>(select: (s: HassEntities) => T, equal: (a: T, b: T) => boolean = shallowEqual): T {
  const cache = useRef<{ states: HassEntities; select: unknown; value: T }>(undefined);
  return useSyncExternalStore(store.subscribe, () => {
    const c = cache.current;
    const states = store.states;
    if (c && c.states === states && c.select === select) return c.value;
    const v = select(states);
    const value = c && equal(c.value, v) ? c.value : v;
    cache.current = { states, select, value };
    return value;
  });
}

/** Ändert sich nur, wenn Entitäten dazukommen/verschwinden oder ihre Art wechseln */
export const useShape = () => useSyncExternalStore(store.subscribeShape, () => store.shape);

/** Wartet, bis ein Zustand eintritt. false = nach `ms` immer noch nicht. */
export const until = (check: (s: HassEntities) => boolean, ms: number) =>
  new Promise<boolean>((resolve) => {
    if (check(store.states)) return resolve(true);
    const done = (ok: boolean) => (off(), window.clearTimeout(t), resolve(ok));
    const off = store.subscribe(() => check(store.states) && done(true));
    const t = window.setTimeout(() => done(false), ms);
  });

/** Automation zur ID aus automations.yaml – die entity_id vergibt Home Assistant nach dem Namen */
export const automationById = (s: HassEntities, id: string): HassEntity | undefined =>
  Object.values(s).find((e) => e.attributes.id === id && e.entity_id.startsWith("automation."));

export const NOT_LOADED = "Gespeichert, aber Home Assistant lädt den Ablauf nicht. Vermutlich fehlt in der configuration.yaml die Zeile „automation: !include automations.yaml“.";
/** Hat Home Assistant die gespeicherte Automation auch geladen? */
export const automationAppears = (id: string, ms: number) => until((s) => !!automationById(s, id), ms);

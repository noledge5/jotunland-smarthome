import { emptyModel, type Config, type Model } from "./automation";
import { createStore } from "./ha/store";

/* Angefangene Abläufe überstehen Seitenwechsel, Neuladen und ein Update des Add-ons */

export interface Draft {
  /** wechselt mit jedem neuen Entwurf */
  n: number;
  model: Model;
  /** ist selbst schon ein Gegenstück */
  back?: boolean;
  /** Schritt für Schritt durch alles führen, was noch fehlt */
  lead?: boolean;
}

const KEY = "jotunland.entwurf";
/** erhöhen, wenn alte Entwürfe nicht mehr zum Modell passen */
const VERSION = 1;

function read<T>(key: string): T | null {
  try {
    const x = JSON.parse(localStorage.getItem(key) ?? "null") as (T & { v?: number }) | null;
    return x?.v === VERSION ? x : null;
  } catch {
    return null;
  }
}
function write(key: string, x: object | null) {
  try {
    if (x) localStorage.setItem(key, JSON.stringify({ v: VERSION, ...x }));
    else localStorage.removeItem(key);
  } catch {
    // Speicher voll oder gesperrt: der Entwurf lebt dann nur bis zum Neuladen
  }
}

const saved = read<Draft>(KEY);
export const draftStore = createStore<Draft | null>(saved && { n: 0, model: saved.model, back: saved.back });
draftStore.subscribe(() => {
  const d = draftStore.get();
  write(KEY, d && { model: d.model, back: d.back });
});
let n = 0;

/** Baukasten mit einer Vorlage öffnen */
export function startDraft(model: Partial<Model> = {}, how: Pick<Draft, "back" | "lead"> = {}) {
  draftStore.set({ n: ++n, model: { ...emptyModel(), ...model }, ...how });
  window.location.hash = "#/automationen/neu/entwurf";
}

/** Nicht gespeicherte Änderung an einem vorhandenen Ablauf; raw = Stand, auf dem sie beruht */
export interface Edit {
  model: Model;
  raw: Config;
}
export const readEdit = (id: string) => read<Edit>(`${KEY}.${id}`);
export const writeEdit = (id: string, edit: Edit | null) => write(`${KEY}.${id}`, edit);

/** Gerade gespeicherter Ablauf – die Liste zeigt ihn einmal her */
export const freshStore = createStore<string | null>(null);

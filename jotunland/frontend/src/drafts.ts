import { emptyModel, type Model } from "./automation";
import { createStore } from "./ha/store";

/** Angefangener Ablauf: bleibt erhalten, wenn man zwischendurch auf eine andere Seite wechselt */
export const draftStore = createStore<{ n: number; model: Model; /** ist selbst schon ein Gegenstück */ back?: boolean } | null>(null);
let n = 0;

/** Baukasten mit einer Vorlage öffnen */
export function startDraft(model: Partial<Model> = {}, back = false) {
  draftStore.set({ n: ++n, model: { ...emptyModel(), ...model }, back });
  window.location.hash = "#/automationen/neu/entwurf";
}

import type { HassEntities, HassEntity } from "home-assistant-js-websocket";

/* Zustände, wie Home Assistant sie über subscribe_entities schickt: erst alle, dann nur, was sich ändert. Die Bibliothek
   kopiert bei jeder Meldung alle Entitäten – bei vielen Geräten spürt das ein Handy. Hier sammeln sich die Änderungen,
   kopiert wird erst, wenn jemand den Stand abholt. */

type Context = HassEntity["context"];
interface Full {
  s: string;
  a: HassEntity["attributes"];
  c: string | Context;
  /** Sekunden seit 1970; `lu` nur, wenn es von `lc` abweicht */
  lc: number;
  lu?: number;
}
interface Diff {
  "+"?: Partial<Omit<Full, "c">> & { c?: string | Partial<Context> };
  "-"?: { a?: string[] };
}
export interface EntityEvent {
  a?: Record<string, Full>;
  r?: string[];
  c?: Record<string, Diff>;
}

const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

function full(entity_id: string, { s, a, c, lc, lu }: Full): HassEntity {
  const last_changed = iso(lc);
  return { entity_id, state: s, attributes: a, context: typeof c === "string" ? { id: c, parent_id: null, user_id: null } : c, last_changed, last_updated: lu ? iso(lu) : last_changed };
}

function changed(e: HassEntity, { "+": add, "-": drop }: Diff): HassEntity {
  const next = { ...e };
  if (add?.s !== undefined) next.state = add.s;
  if (add?.c) next.context = { ...e.context, ...(typeof add.c === "string" ? { id: add.c } : add.c) };
  if (add?.lc) next.last_changed = next.last_updated = iso(add.lc);
  else if (add?.lu) next.last_updated = iso(add.lu);
  if (add?.a || drop?.a) {
    next.attributes = { ...e.attributes, ...add?.a };
    for (const key of drop?.a ?? []) delete next.attributes[key];
  }
  return next;
}

export class EntityFeed {
  private states: HassEntities = {};
  /** Der Stand ist abgeholt und darf sich nicht mehr ändern */
  private taken = false;
  private fresh = false;

  /** Neu verbunden: Der nächste volle Stand ersetzt den alten, sonst blieben inzwischen gelöschte Entitäten stehen */
  restart = () => {
    this.fresh = true;
  };
  add({ a, r = [], c }: EntityEvent) {
    if (a && this.fresh) this.states = {};
    else if (this.taken) this.states = { ...this.states };
    if (a) this.fresh = false;
    this.taken = false;
    for (const id in a) this.states[id] = full(id, a[id]);
    for (const id of r) delete this.states[id];
    for (const id in c) if (this.states[id]) this.states[id] = changed(this.states[id], c[id]);
  }
  take = (): HassEntities => {
    this.taken = true;
    return this.states;
  };
}

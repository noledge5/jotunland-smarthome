import { useDeferredValue, useMemo, useRef, useState } from "react";
import { Check, Plus, Power, Search, X } from "lucide-react";
import { useHass } from "../ha/HassContext";
import { store, useEntityById, useStates } from "../ha/store";
import { nameOf, readingNow, SERVICES, stateWords } from "../automation";
import { INTERNAL_SCRIPT } from "../setup";
import type { EntityInfo } from "../discovery";
import { isDimmable } from "../dim";
import { fmtState, isNumeric, name, norm, unavailable } from "../format";
import { iconFor } from "./controls";
import { Empty, haptic } from "./ui";

/** Wofür ein Gerät gesucht wird. test: Zustand oder Messwert, auf den ein Ablauf wartet */
export type Use = "state" | "number" | "test" | "do" | "dim" | "climate" | "scene";
const STATE_DOMAINS = ["binary_sensor", "light", "switch", "input_boolean", "cover", "lock", "person", "climate", "media_player", "fan", "vacuum", "input_select", "select"];
const HELPERS = /^(input_|scene|script|person)/;

function usable(i: EntityInfo, use: Use): boolean {
  // Batteriestände gelten in Home Assistant als nebensächlich – für „Batterie schwach“ braucht man sie
  if (i.meta?.hidden && !HELPERS.test(i.domain) && (i.meta.off || i.deviceClass !== "battery")) return false;
  // Speichermodus und Netzladen der Hausbatterie gehören ihrem Energiemanager
  if (use === "do") return i.domain in SERVICES && !["scene", "script"].includes(i.domain) && i.meta?.platform !== "enphase_envoy";
  if (use === "dim") return isDimmable(i.entity);
  if (use === "climate") return i.domain === "climate";
  if (use === "scene") return (i.domain === "scene" && !/^scene\.jotunland_/.test(i.id)) || (i.domain === "script" && !INTERNAL_SCRIPT.test(i.id));
  if (use === "test") return usable(i, "number") || usable(i, "state");
  if (use === "number") return i.domain === "climate" || (i.domain === "sensor" && isNumeric(i.entity) && !!i.unit);
  return STATE_DOMAINS.includes(i.domain);
}

/** Gleichartig = lässt sich in einem Schritt zusammenfassen: dieselben Zustände, dieselbe Einheit, dieselben Dienste */
function sameKind(i: EntityInfo, like: string, use: Use): boolean {
  if (i.domain !== like.split(".")[0]) return false;
  const e = store.states[like];
  if (use === "number") return i.domain === "climate" || i.unit === String(e?.attributes.unit_of_measurement ?? "");
  return use !== "state" || JSON.stringify(stateWords(i.entity, i.id)) === JSON.stringify(stateWords(e, like));
}

/** Gibt es noch ein gleichartiges Gerät, das in denselben Schritt passt? */
export const hasMore = (infos: EntityInfo[], use: Use, ids: string[]) => infos.some((i) => !ids.includes(i.id) && usable(i, use) && sameKind(i, ids[0], use));

/** Alle Geräte, die eine Vorlage meint – gleichartig, damit sie in einen Schritt passen */
export function candidates(infos: EntityInfo[], use: Use, want: string[], skip: string[] = []): string[] {
  const fit = infos.filter((i) => usable(i, use) && (want.includes(i.domain) || want.includes(i.deviceClass)) && !skip.includes(i.meta?.platform ?? "")).sort((a, b) => a.name.localeCompare(b.name, "de"));
  return fit.filter((i) => sameKind(i, fit[0].id, use)).map((i) => i.id);
}

export function EntityPicker({ use, want, like, picked, onPick }: {
  use: Use;
  /** nur diese Domänen oder Geräteklassen (Vorlagen) – lässt sich aufheben */
  want?: string[];
  /** Mehrfachauswahl: nur gleichartige Geräte wie dieses */
  like?: string;
  picked?: string[];
  /** ein Gerät – bei Mehrfachauswahl die neue Auswahl */
  onPick: (ids: string[]) => void;
}) {
  const { infos, areaName } = useHass();
  const [q, setQ] = useState("");
  const query = useDeferredValue(q);
  const [wide, setWide] = useState(false);
  const all = useMemo(() => infos.filter((i) => usable(i, use) && (!like || sameKind(i, like, use))), [infos, use, like]);
  const narrow = useMemo(() => (want ? all.filter((i) => want.includes(i.domain) || want.includes(i.deviceClass)) : all), [all, want]);
  const filtered = !wide && narrow.length > 0 && narrow.length < all.length;
  const pool = filtered ? narrow : all;

  const groups = useMemo(() => {
    const words = norm(query).split(" ").filter(Boolean);
    const by = new Map<string, EntityInfo[]>();
    for (const i of pool) {
      const area = areaName(i.meta?.area_id) ?? (i.domain.startsWith("input_") ? "Stellschrauben" : "Ohne Raum");
      const text = `${i.own} ${norm(area)}`;
      if (words.every((w) => text.includes(w))) by.set(area, [...(by.get(area) ?? []), i]);
    }
    const rank = (a: string) => (a === "Stellschrauben" ? 2 : a === "Ohne Raum" ? 1 : 0);
    return [...by].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b, "de")).map(([t, l]) => [t, l.sort((a, b) => a.name.localeCompare(b.name, "de"))] as const);
  }, [pool, areaName, query]);

  // Unklarer Name? Fenster öffnen oder Licht schalten – was sich dabei bewegt, steht oben
  const start = useRef(store.states);
  const moved = useStates((s) => (!["state", "do", "dim"].includes(use) ? [] : pool.filter((i) => s[i.id] && start.current[i.id] && s[i.id].state !== start.current[i.id].state && !unavailable(s[i.id]) && !unavailable(start.current[i.id])).map((i) => i.id)));

  const toggle = (ids: string[], on: boolean) => {
    haptic();
    const rest = (picked ?? []).filter((id) => !ids.includes(id));
    onPick(on ? [...rest, ...ids] : rest);
  };
  const row = (i: EntityInfo, fresh = false) => {
    const Icon = iconFor(i.entity), on = picked?.includes(i.id);
    return (
      <li key={i.id}>
        <button type="button" className={`pick ${fresh ? "fresh" : ""}`} role={picked ? "checkbox" : undefined} aria-checked={picked ? !!on : undefined} onClick={() => (picked ? toggle([i.id], !on) : onPick([i.id]))}>
          <Icon size={18} /><span>{i.name}</span><small>{use === "number" ? readingNow(store.states, i.id) : fmtState(store.states[i.id] ?? i.entity)}</small>
          {picked && <i className="tick" aria-hidden="true">{on && <Check size={14} />}</i>}
        </button>
      </li>
    );
  };
  return (
    <div className="picker">
      <label className="search">
        <Search size={18} />
        <input type="search" placeholder="Suchen" aria-label="Gerät suchen" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      {moved.length > 0 && !q && (
        <section className="moved">
          <h3>Gerade geändert</h3>
          <ul>{pool.filter((i) => moved.includes(i.id)).map((i) => row(i, true))}</ul>
        </section>
      )}
      {groups.length === 0 && <Empty icon={Search}>{q ? `Nichts zu „${q}“ gefunden.` : "Dafür gibt es noch kein passendes Gerät."}</Empty>}
      {groups.map(([title, list]) => {
        const every = !!picked && list.every((i) => picked.includes(i.id));
        return (
          <section key={title}>
            <h3>
              {title}
              {picked && list.length > 1 && <button type="button" className="link" onClick={() => toggle(list.map((i) => i.id), !every)}>{every ? "Keins" : "Alle"}</button>}
            </h3>
            <ul>{list.map((i) => row(i))}</ul>
          </section>
        );
      })}
      {filtered && <button type="button" className="btn small" onClick={() => setWide(true)}>Alle Geräte zeigen</button>}
      {!picked && use === "state" && !moved.length && !q && <p className="hint">Nicht sicher, welches es ist? Öffne das Fenster oder schalte das Licht – es erscheint dann ganz oben.</p>}
    </div>
  );
}

function ChosenRow({ id, use, only, onChange, onRemove }: { id: string; use: Use; only: boolean; onChange: () => void; onRemove: () => void }) {
  const { areaName, meta } = useHass();
  const e = useEntityById(id);
  const Icon = e ? iconFor(e) : Power;
  const now = e && `jetzt ${use === "number" ? readingNow(store.states, id) : fmtState(e)}`;
  const inner = (
    <>
      <span className="icon-disc"><Icon size={18} /></span>
      <span><b>{nameOf(store.states, id)}</b><small>{e ? [areaName(meta[id]?.area_id), now].filter(Boolean).join(" · ") : "gibt es in Home Assistant nicht mehr"}</small></span>
    </>
  );
  return only ? (
    <button type="button" className="chosen" onClick={onChange}>{inner}<span className="muted">Ändern</span></button>
  ) : (
    <div className="chosen">{inner}<button type="button" className="icon-btn" aria-label={`${name(e, id)} entfernen`} onClick={onRemove}><X size={18} /></button></div>
  );
}

/** Gewählte Geräte eines Schritts. Mehrere gleichartige teilen sich Zustand, Wert und Aktion. */
export function Chosen({ ids, use, onChange, onRemove, onMore }: { ids: string[]; use: Use; onChange: () => void; onRemove: (id: string) => void; /** fehlt, wo nur ein Gerät Sinn ergibt */ onMore?: () => void }) {
  return (
    <div className="chosen-list">
      {ids.map((id) => <ChosenRow key={id} id={id} use={use} only={ids.length === 1} onChange={onChange} onRemove={() => onRemove(id)} />)}
      {onMore && <button type="button" className="link" onClick={onMore}><Plus size={16} /> Weiteres Gerät</button>}
    </div>
  );
}

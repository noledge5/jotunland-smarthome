import { useDeferredValue, useMemo, useState } from "react";
import { ArrowUp, ChevronRight, Search, Star } from "lucide-react";
import { useHass } from "../ha/HassContext";
import { useStates } from "../ha/store";
import { moveUp, pin, unpin, useFavorites } from "../favorites";
import { norm } from "../format";
import type { EntityInfo } from "../discovery";
import { EntityTile, iconFor } from "./controls";
import { Empty, haptic, Sheet } from "./ui";

const CONTROLS = ["light", "switch", "cover", "fan", "lock", "media_player"];
const FOUND = [...CONTROLS, "climate", "sensor", "binary_sensor"];

/** „Auf die Startseite“ im Blatt eines Geräts */
export function FavoriteButton({ id }: { id: string }) {
  const { list, change } = useFavorites();
  const on = list.includes(id);
  return (
    <button type="button" className={`btn small star ${on ? "on" : ""}`} aria-pressed={on} onClick={() => (haptic(), change(on ? unpin(id) : pin(id)))}>
      <Star size={15} /> {on ? "Auf der Startseite" : "Auf die Startseite"}
    </button>
  );
}

function Row({ info, on, area, onToggle, onUp }: { info: EntityInfo; on: boolean; area?: string; onToggle: () => void; onUp?: () => void }) {
  const Icon = iconFor(info.entity);
  return (
    <li>
      <button type="button" className="pick" role="switch" aria-checked={on} aria-label={`${info.name} auf der Startseite`} onClick={onToggle}>
        <Icon size={18} />
        <span>{info.name}{area && <small>{area}</small>}</span>
        <Star size={20} className={`star-mark ${on ? "on" : ""}`} />
      </button>
      {onUp && <button type="button" className="icon-btn" aria-label={`${info.name} nach vorn`} title="Nach vorn" onClick={onUp}><ArrowUp size={18} /></button>}
    </li>
  );
}

function Picker({ onClose }: { onClose: () => void }) {
  const { infos, areaName } = useHass();
  const { list, change } = useFavorites();
  const [q, setQ] = useState("");
  const query = useDeferredValue(q);
  const byId = useMemo(() => new Map(infos.map((i) => [i.id, i])), [infos]);
  const words = norm(query).split(" ").filter(Boolean);
  const area = (i: EntityInfo) => areaName(i.meta?.area_id);
  const match = (i: EntityInfo) => words.every((w) => `${i.own} ${norm(area(i) ?? "")}`.includes(w));
  const pinned = list.flatMap((id) => byId.get(id) ?? []);
  // Messwerte kommen erst mit der Suche dazu, sonst ginge das Licht zwischen hundert Sensoren unter
  const rest = infos
    .filter((i) => (words.length ? FOUND : CONTROLS).includes(i.domain) && !i.meta?.hidden && !list.includes(i.id) && match(i))
    .sort((a, b) => FOUND.indexOf(a.domain) - FOUND.indexOf(b.domain) || a.name.localeCompare(b.name, "de"));
  return (
    <Sheet title="Favoriten" sub="Was auf der Startseite steht" icon={Star} onClose={onClose}>
      <div className="picker favorites">
        <label className="search">
          <Search size={18} />
          <input type="search" placeholder="Gerät oder Raum suchen" aria-label="Suchen" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        {!words.length && pinned.length > 0 && (
          <section>
            <h3>Auf der Startseite</h3>
            <ul>{pinned.map((i, n) => <Row key={i.id} info={i} on area={area(i)} onToggle={() => change(unpin(i.id))} onUp={n ? () => change(moveUp(i.id)) : undefined} />)}</ul>
          </section>
        )}
        {words.length > 0 && pinned.some(match) && <ul>{pinned.filter(match).map((i) => <Row key={i.id} info={i} on area={area(i)} onToggle={() => change(unpin(i.id))} />)}</ul>}
        {rest.length > 0 && (
          <section>
            {!words.length && <h3>Geräte</h3>}
            <ul>{rest.slice(0, 60).map((i) => <Row key={i.id} info={i} on={false} area={area(i)} onToggle={() => change(pin(i.id))} />)}</ul>
            {rest.length > 60 && <p className="hint">{rest.length - 60} weitere – die Suche grenzt ein.</p>}
          </section>
        )}
        {!rest.length && !pinned.some(match) && <Empty icon={Search}>{q ? `Nichts zu „${q}“ gefunden.` : "Keine Geräte gefunden."}</Empty>}
      </div>
    </Sheet>
  );
}

/** Lieblingsgeräte auf der Startseite, direkt zu schalten */
export function Favorites() {
  const { infos } = useHass();
  const { list } = useFavorites();
  const [edit, setEdit] = useState(false);
  const shown = useStates((s) => list.filter((id) => s[id]));
  const any = useMemo(() => infos.some((i) => CONTROLS.includes(i.domain) && !i.meta?.hidden), [infos]);
  if (!shown.length && !any && !edit) return null;
  return (
    <section>
      {shown.length > 0 && <h2 className="section-title">Favoriten <button type="button" onClick={() => setEdit(true)}>Bearbeiten <ChevronRight size={16} /></button></h2>}
      {shown.length > 0 ? (
        <div className="tiles">{shown.map((id) => <EntityTile key={id} id={id} />)}</div>
      ) : (
        <button type="button" className="add-tile" onClick={() => setEdit(true)}>
          <Star size={20} />
          <span><b>Favoriten wählen</b><small>Licht, Rollladen oder Steckdose direkt hier schalten</small></span>
          <ChevronRight size={18} />
        </button>
      )}
      {edit && <Picker onClose={() => setEdit(false)} />}
    </section>
  );
}

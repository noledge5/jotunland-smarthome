import { lazy, memo, useDeferredValue, useMemo, useState } from "react";
import { LightbulbOff, Plus, Search } from "lucide-react";
import { useHass } from "../ha/HassContext";
import { Empty, Segments } from "../components/ui";
import { EntityTile, useLightsOn } from "../components/controls";
import { norm } from "../format";
import type { EntityInfo } from "../discovery";

const NewDevice = lazy(() => import("./NewDevice").then((m) => ({ default: m.NewDevice })));

const CONTROLS = ["light", "switch", "cover", "fan", "lock", "climate", "media_player"];
const SENSORS = ["sensor", "binary_sensor"];

const AreaGroup = memo(function AreaGroup({ title, items }: { title: string; items: EntityInfo[] }) {
  const { callService } = useHass();
  const lights = useLightsOn(items.map((i) => i.id));
  return (
    <section className="area-group">
      <h2 className="section-title">
        <span>{title} <span className="count">{items.length}</span></span>
        {lights.length > 0 && (
          <button type="button" className="btn small" onClick={() => callService("light", "turn_off", { entity_id: lights }).catch(() => undefined)}>
            <LightbulbOff size={14} /> {lights.length === 1 ? "Licht aus" : `${lights.length} Lichter aus`}
          </button>
        )}
      </h2>
      <div className="tiles">{items.map((i) => <EntityTile key={i.id} id={i.id} />)}</div>
    </section>
  );
});

export function Devices({ sub }: { sub: string[] }) {
  return sub[0] === "neu" ? <NewDevice /> : <DeviceList />;
}

function DeviceList() {
  const { infos, areas } = useHass();
  const [filter, setFilter] = useState("controls");
  const [q, setQ] = useState("");
  const query = useDeferredValue(q);

  const groups = useMemo(() => {
    const domains = filter === "controls" ? CONTROLS : filter === "sensors" ? SENSORS : [...CONTROLS, ...SENSORS];
    const words = norm(query).split(" ").filter(Boolean);
    const areaName = new Map(areas.map((a) => [a.area_id, norm(a.name)]));
    const byArea = new Map<string, EntityInfo[]>();
    for (const i of infos) {
      if (!domains.includes(i.domain) || i.meta?.hidden) continue;
      const a = i.meta?.area_id ?? "";
      const text = `${i.own} ${areaName.get(a) ?? ""}`;
      if (!words.every((w) => text.includes(w))) continue;
      const list = byArea.get(a);
      if (list) list.push(i);
      else byArea.set(a, [i]);
    }
    return [...areas.map((a) => ({ id: a.area_id, title: a.name })), { id: "", title: "Ohne Raum" }]
      .map((g) => ({ ...g, items: (byArea.get(g.id) ?? []).sort((x, y) => CONTROLS.indexOf(x.domain) - CONTROLS.indexOf(y.domain) || x.name.localeCompare(y.name, "de")) }))
      .filter((g) => g.items.length);
  }, [infos, areas, filter, query]);

  return (
    <div className="view">
      <header className="view-head"><h1>Geräte</h1><a className="btn primary small" href="#/geraete/neu"><Plus size={16} /> Neues Gerät</a></header>
      <div className="toolbar">
        <label className="search">
          <Search size={18} />
          <input type="search" placeholder="Gerät oder Raum suchen" aria-label="Suchen" value={q} onChange={(ev) => setQ(ev.target.value)} />
        </label>
        <Segments label="Anzeigen" value={filter} onChange={setFilter} options={[{ value: "controls", label: "Bedienbar" }, { value: "sensors", label: "Sensoren" }, { value: "all", label: "Alle" }]} />
      </div>
      {groups.length === 0 && <Empty icon={Search}>{q ? `Nichts zu „${q}“ gefunden.` : "Keine Geräte gefunden."}</Empty>}
      {groups.map((g) => <AreaGroup key={g.id} title={g.title} items={g.items} />)}
    </div>
  );
}

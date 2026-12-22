import { FavoriteButton } from "./Favorites";
import { RoomPlan } from "./RoomPlan";
import { useEffect, useMemo, useState } from "react";
import { BatteryMedium, Car, Droplets, Flame, Pencil, Thermometer } from "lucide-react";
import { useEntity, useHass } from "../ha/HassContext";
import { store, useEntityById } from "../ha/store";
import { fmtNum, fmtPower, fmtState, fmtTemp, isNumeric, name, relTime, unavailable } from "../format";
import { useSamples } from "../history";
import { Empty, Guard, Segments, Sheet, Skeleton } from "./ui";
import { DevicePanel, EntityTile, iconFor, LightsOff, ThermostatPanel } from "./controls";
import { LinkBadge, useMinute } from "./feedback";
import { clockTicks, Legend, StateStrip, TimeChart, type Series } from "./charts";
import { closeSheet, sheetStore, type SystemId } from "./sheets";
import { AcThorBody, batteryState, BatteryBody, PelletBody, useAcThorStatus, useWallbox, WallboxBody } from "./systems";
import { useEnergy } from "../energy";

const HOUR = 3_600_000;

/** Home Assistant speichert nur Änderungen: Über lange Pausen galt der alte Wert weiter, bis der neue kam –
    ohne diesen Stützpunkt zöge die Kurve eine Schräge durch die Nacht. */
export function holdValues(points: { t: number; v: number | undefined }[], gap = 900_000) {
  return points.flatMap((p, i) => (i && p.t - points[i - 1].t > gap ? [{ t: p.t - 1000, v: points[i - 1].v }, p] : [p]));
}

/** Viele Messpunkte auf höchstens n Mittelwerte verdichten – mehr Punkte als Pixel sieht niemand */
export function downsample(points: { t: number; v: number | undefined }[], n: number): { t: number; v: number | undefined }[] {
  if (points.length <= n) return points;
  const from = points[0].t, size = (points[points.length - 1].t - from) / n || 1;
  const out: { t: number; v: number | undefined }[] = [];
  let slot = -1, sum = 0, count = 0, t = from;
  const flush = () => count && out.push({ t, v: sum / count });
  for (const p of points) {
    const k = Math.min(n - 1, Math.floor((p.t - from) / size));
    if (k !== slot || p.v === undefined) {
      flush();
      slot = k;
      sum = count = 0;
      t = p.t;
    }
    if (p.v === undefined) {
      out.push(p); // Lücken (nicht erreichbar) bleiben sichtbar
      slot = -1;
    } else {
      sum += p.v;
      count++;
    }
  }
  flush();
  return out;
}

const ACTIVE = /^(on|open|opening|heat|auto|heat_cool|cool|unlocked|playing|home|charging|lädt)$/i;

/** Verlauf einer Entität: Zahlen als Kurve, Zustände als Band */
export function EntityHistory({ id }: { id: string }) {
  const [range, setRange] = useState("24");
  const entity = useEntityById(id);
  // auf volle 5 Minuten gerundet, damit ein Neuzeichnen keinen neuen Zeitraum bedeutet
  const from = useMemo(() => Math.floor((Date.now() - Number(range) * HOUR) / 300_000) * 300_000, [range]);
  const { samples, until, error } = useSamples([id], from);
  const list = samples?.[id];
  const numeric = isNumeric(entity) || (!!list?.length && !!entity?.attributes.unit_of_measurement);
  const unit = String(entity?.attributes.unit_of_measurement ?? "");
  const kw = unit === "W" && !!list?.some((p) => Math.abs(Number(p.s)) >= 1000);
  const series: Series[] = useMemo(
    () => [{ key: id, label: "Wert", color: "var(--primary)", points: numeric ? downsample(holdValues([...(list ?? []).map((p) => ({ t: p.t, v: p.s === "" || !isFinite(Number(p.s)) ? undefined : Number(p.s) })), ...(list?.length ? [{ t: until, v: isFinite(Number(list[list.length - 1].s)) ? Number(list[list.length - 1].s) : undefined }] : [])]), 360) : [] }],
    [id, list, numeric, until],
  );
  return (
    <section className="sheet-section">
      <div className="section-head">
        <h3>Verlauf</h3>
        <Segments label="Zeitraum" value={range} onChange={setRange} options={[{ value: "24", label: "24 h" }, { value: "168", label: "7 Tage" }]} />
      </div>
      {error ? (
        <p className="hint bad">{error}</p>
      ) : !list ? (
        <Skeleton h={numeric ? 170 : 44} />
      ) : !list.length ? (
        <p className="hint">Home Assistant hat für diesen Zeitraum nichts aufgezeichnet.</p>
      ) : numeric ? (
        <TimeChart
          label={`Verlauf ${name(entity)}`}
          series={series}
          from={from}
          to={until}
          height={170}
          zero={unit === "W" || unit === "kW"}
          unit={kw ? "kW" : unit}
          format={(v) => (kw ? fmtPower(v) : `${fmtNum(v, Math.abs(v) < 100 ? 1 : 0)} ${unit}`)}
          tick={(v) => ((n) => fmtNum(n, Number.isInteger(n) ? 0 : Math.abs(n) < 1 ? 2 : 1))(kw ? v / 1000 : v)}
          xTicks={clockTicks(from, until, 4)}
        />
      ) : (
        <>
          <StateStrip samples={list} from={from} to={until} active={(s) => ACTIVE.test(s)} />
          <div className="strip-ends"><span>{clockTicks(from, until, 1)[0].label}</span><span>jetzt</span></div>
          <ul className="rows compact">
            {[...list].reverse().slice(0, 5).map((p) => (
              <li key={p.t}>
                <span>{entity ? fmtState({ ...entity, state: p.s }) : p.s}</span>
                <time className="muted">{p.t <= from ? "davor" : new Date(p.t).toLocaleString("de-DE", { weekday: "short", hour: "2-digit", minute: "2-digit" })}</time>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** Raumtemperatur und Sollwert stehen in den Attributen des Thermostats, nicht in seinem Zustand */
function ClimateHistory({ id }: { id: string }) {
  const { ws } = useHass();
  const [data, setData] = useState<{ from: number; to: number; series: Series[] } | "leer">();
  useEffect(() => {
    let stop = false;
    const to = Date.now(), from = to - 24 * HOUR;
    type P = { s: string; lu: number; a?: Record<string, unknown> };
    ws<Record<string, P[]>>({ type: "history/history_during_period", start_time: new Date(from).toISOString(), end_time: new Date(to).toISOString(), entity_ids: [id], minimal_response: false, no_attributes: false, significant_changes_only: false }).then(
      (res) => {
        if (stop) return;
        const list = res[id] ?? [];
        const col = (key: string) => {
          const pts = list.map((p) => ({ t: Math.max(from, p.lu * 1000), v: p.a?.[key] == null || p.s === "unavailable" ? undefined : Number(p.a[key]) }));
          return pts.length ? [...pts, { t: to, v: pts[pts.length - 1].v }] : [];
        };
        const cur = downsample(holdValues(col("current_temperature")), 300);
        if (!cur.some((p) => p.v !== undefined)) return setData("leer");
        setData({
          from, to,
          series: [
            { key: "ist", label: "Gemessen", color: "var(--heat)", points: cur },
            { key: "soll", label: "Soll", color: "var(--water)", step: true, points: col("temperature") },
          ],
        });
      },
      () => !stop && setData("leer"),
    );
    return () => {
      stop = true;
    };
  }, [id, ws]);
  if (data === "leer") return null;
  return (
    <section className="sheet-section">
      <div className="section-head"><h3>Temperatur, 24 Stunden</h3></div>
      {!data ? (
        <Skeleton h={190} />
      ) : (
        <>
          <Legend line items={data.series} />
          <TimeChart label="Raumtemperatur der letzten 24 Stunden" series={data.series} from={data.from} to={data.to} height={170} format={(v) => fmtTemp(v)} tick={(v) => `${fmtNum(v, Number.isInteger(v) ? 0 : 1)}°`} xTicks={clockTicks(data.from, data.to, 4)} />
        </>
      )}
    </section>
  );
}

/** Name und Raum ändern – schreibt direkt in die HA-Registry */
function RenameForm({ id, onDone }: { id: string; onDone: () => void }) {
  const { areas, meta, ws, refreshRegistry, registryAvailable, notify } = useHass();
  const [value, setValue] = useState(() => name(store.states[id]));
  const [area, setArea] = useState(meta[id]?.area_id ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const save = async () => {
    setBusy(true);
    setErr(undefined);
    try {
      await ws({ type: "config/entity_registry/update", entity_id: id, name: value.trim() || null, ...(area !== (meta[id]?.area_id ?? "") ? { area_id: area || null } : {}) });
      await refreshRegistry();
      notify("Gespeichert", "ok");
      onDone();
    } catch (x) {
      const m = (x as { message?: string })?.message;
      setErr(`Nicht gespeichert${m ? `: ${m}` : ""}. Nötig sind Administrator-Rechte, und das Gerät muss sich in Home Assistant umbenennen lassen.`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="panel"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <label className="field">
        <span>Name</span>
        <input className="input" value={value} onChange={(e) => setValue(e.target.value)} />
      </label>
      {registryAvailable && (
        <label className="field">
          <span>Raum</span>
          <select className="input" value={area} onChange={(e) => setArea(e.target.value)}>
            <option value="">– wie Gerät –</option>
            {areas.map((a) => <option key={a.area_id} value={a.area_id}>{a.name}</option>)}
          </select>
        </label>
      )}
      {err && <p className="hint bad">{err}</p>}
      <div className="btn-row">
        <button type="button" className="btn" onClick={onDone}>Abbrechen</button>
        <button type="submit" className="btn primary" disabled={busy}>Speichern</button>
      </div>
    </form>
  );
}

function EntitySheet({ id }: { id: string }) {
  const { meta, areaName, rooms } = useHass();
  const e = useEntityById(id);
  const [edit, setEdit] = useState(false);
  useMinute();
  if (!e) return <Sheet title="Nicht gefunden" onClose={closeSheet}><Empty>Diese Entität gibt es in Home Assistant nicht mehr.</Empty></Sheet>;
  const Icon = iconFor(e);
  const climate = id.startsWith("climate.");
  return (
    <Sheet title={name(e)} sub={areaName(meta[id]?.area_id) ?? "Ohne Raum"} icon={Icon} onClose={closeSheet}>
      {!climate && (
        <div className="big-state">
          <b className={unavailable(e) ? "muted" : ""}>{fmtState(e)}</b>
          <span className="muted">{relTime(e.last_changed)} geändert <LinkBadge entity={id} /></span>
        </div>
      )}
      {climate ? <ThermostatPanel id={id} windowId={rooms.find((r) => r.climate === id)?.window} /> : <DevicePanel id={id} />}
      {climate && <RoomPlan key={id} climate={id} />}
      {climate ? <ClimateHistory id={id} /> : <EntityHistory id={id} />}
      {edit ? (
        <RenameForm id={id} onDone={() => setEdit(false)} />
      ) : (
        <div className="sheet-meta">
          <code>{id}</code>
          <div className="btn-row">
            <FavoriteButton id={id} />
            <button type="button" className="btn small" onClick={() => setEdit(true)}><Pencil size={14} /> Name und Raum</button>
          </div>
        </div>
      )}
    </Sheet>
  );
}

const ROOM_DOMAINS = ["light", "cover", "switch", "fan", "media_player", "lock"];

function RoomSheet({ climate }: { climate: string }) {
  const { rooms, infos, meta } = useHass();
  const room = rooms.find((r) => r.climate === climate);
  const area = meta[climate]?.area_id;
  const inArea = useMemo(() => (area ? infos.filter((i) => i.meta?.area_id === area && !i.meta.hidden && i.id !== climate) : []), [infos, area, climate]);
  const devices = inArea.filter((i) => ROOM_DOMAINS.includes(i.domain)).sort((a, b) => ROOM_DOMAINS.indexOf(a.domain) - ROOM_DOMAINS.indexOf(b.domain) || a.name.localeCompare(b.name, "de"));
  const sensors = inArea.filter((i) => (i.domain === "sensor" && ["temperature", "humidity", "carbon_dioxide"].includes(i.deviceClass)) || (i.domain === "binary_sensor" && ["window", "door", "opening", "motion", "occupancy", "moisture", "smoke"].includes(i.deviceClass)));
  return (
    <Sheet title={room?.name ?? name(store.states[climate], "Raum")} icon={Thermometer} tone="heat" onClose={closeSheet}>
      <ThermostatPanel id={climate} windowId={room?.window} />
      <RoomPlan key={climate} climate={climate} />
      <ClimateHistory id={climate} />
      {devices.length > 0 && (
        <section className="sheet-section">
          <div className="section-head">
            <h3>Geräte im Raum</h3>
            <LightsOff ids={devices.map((d) => d.id)} />
          </div>
          <div className="tiles">{devices.map((d) => <EntityTile key={d.id} id={d.id} />)}</div>
        </section>
      )}
      {sensors.length > 0 && (
        <section className="sheet-section">
          <div className="section-head"><h3>Sensoren</h3></div>
          <div className="tiles">{sensors.map((d) => <EntityTile key={d.id} id={d.id} />)}</div>
        </section>
      )}
    </Sheet>
  );
}

function SystemSheet({ id }: { id: SystemId }) {
  const { mapping } = useHass();
  const n = useEnergy();
  const wb = useWallbox();
  const thor = useAcThorStatus();
  const pellet = useEntity("pellet.state");
  if (id === "battery")
    return (
      <Sheet title="Batterie" sub={batteryState(n.battery)} icon={BatteryMedium} tone="battery" onClose={closeSheet}>
        <BatteryBody />
        {mapping["energy.battery_soc"] && <EntityHistory id={mapping["energy.battery_soc"]} />}
      </Sheet>
    );
  if (id === "wallbox")
    return (
      <Sheet title="Wallbox" sub={wb.text} icon={Car} tone="car" onClose={closeSheet}>
        <WallboxBody />
        {wb.power && <EntityHistory id={wb.power.entity_id} />}
      </Sheet>
    );
  if (id === "acthor")
    return (
      <Sheet title="Warmwasser" sub={`AC THOR · ${thor.text}`} icon={Droplets} tone="water" onClose={closeSheet}>
        <AcThorBody />
        {mapping["acthor.temperature"] && <EntityHistory id={mapping["acthor.temperature"]} />}
      </Sheet>
    );
  return (
    <Sheet title="Pelletkessel" sub={pellet ? fmtState(pellet) : "Fröling"} icon={Flame} tone="heat" onClose={closeSheet}>
      <PelletBody />
      {mapping["pellet.boiler_temp"] && <EntityHistory id={mapping["pellet.boiler_temp"]} />}
    </Sheet>
  );
}

export default function SheetHost() {
  const t = sheetStore.use();
  // Link im Blatt angetippt → Blatt schließen, damit die Zielseite zu sehen ist
  useEffect(() => {
    window.addEventListener("hashchange", closeSheet);
    return () => window.removeEventListener("hashchange", closeSheet);
  }, []);
  if (!t) return null;
  const key = t.kind === "room" ? t.climate : t.id;
  return (
    <Guard key={key} name="Dieses Blatt">
      {t.kind === "entity" ? <EntitySheet id={t.id} /> : t.kind === "room" ? <RoomSheet climate={t.climate} /> : <SystemSheet id={t.id} />}
    </Guard>
  );
}

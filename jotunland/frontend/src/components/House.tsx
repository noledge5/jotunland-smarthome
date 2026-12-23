import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import type { HassEntities } from "home-assistant-js-websocket";
import { Play, Plus, X } from "lucide-react";
import { useEntity, useHass } from "../ha/HassContext";
import { store, useStates } from "../ha/store";
import { balance, headline, QUIET_W, useEnergy } from "../energy";
import type { Moment } from "../lapse";
import { load } from "../load";
import { fmtNum, fmtPower, fmtState, fmtTarget, fmtTemp, name, num, unavailable, watts } from "../format";
import { linkOf } from "./feedback";
import { acThorRoles } from "./systems";
import { openEntity, openRoom, openSystem, type SheetTarget } from "./sheets";
import { haptic, Roll, Skeleton, Tip, tipDone, type Tone } from "./ui";
import { CROP, H, PARTS, W } from "./houseArt";
import { HouseScene, isNight, useScene, useView, type View } from "./HouseScene";
import { useOnScreen, useScale } from "./motion";
import { Stream } from "./Stream";

const Timelapse = lazy(() => load(() => import("./Timelapse")).then((m) => ({ default: m.Timelapse })));

/** Die eine Aussage zur Energie – groß über dem Haus */
function EnergyHeadline({ then }: { then?: Moment }) {
  const { mapping } = useHass();
  const now = useEnergy(), h = headline(then ? balance(then.states, mapping) : now);
  if (!h) return null;
  return (
    <a className="headline" data-tone={h.tone} href="#/energie">
      <span>{h.label}</span>
      <b>{then ? h.value : <Roll text={h.value} />}</b>
      <small>{h.sub}</small>
    </a>
  );
}

/* ---------------------------------------------------------- Schilder ---- */

interface Pin {
  id: string;
  name: string;
  value: string;
  target?: SheetTarget;
}
type Layout = Record<string, [number, number]>;

const at = (x: number, y: number): [number, number] => [+((x / W) * 100).toFixed(1), +((y / H) * 100).toFixed(1)];
// Standard rund ums Haus, damit Fenster, Batterie und Speicher frei bleiben
const DEFAULT_AT: Record<string, [number, number]> = {
  pv: at(240, 120), netz: at(850, 164), batterie: at(470, 470), warmwasser: at(690, 480), wallbox: at(150, 400), raum: at(165, 508),
};

const samePins = (a: Pin[], b: Pin[]) => a.length === b.length && a.every((p, i) => p.id === b[i].id && p.name === b[i].name && p.value === b[i].value);

/** Liest alle Werte, die es im Haus wirklich gibt – nie Beispielwerte. */
function usePinReader() {
  const { mapping, rooms, infos, meta } = useHass();
  const thor = useMemo(() => acThorRoles(infos), [infos]);
  // Raumfühler (Zigbee benennt sie …_temperature / …_humidity), Strompreis und Wetter: nur einmal suchen
  const found = useMemo(() => {
    const roomIds = new Set(rooms.flatMap((r) => [r.climate, r.humidity]));
    const ids = new Set(infos.map((i) => i.id));
    return {
      weather: infos.find((i) => i.domain === "weather")?.id,
      price: infos.find((i) => i.domain === "sensor" && /^(EUR|€|ct)\/kWh$/.test(i.unit) && num(i.entity) !== undefined)?.id,
      probes: infos
        .filter((i) => /^sensor\..+_temperature$/.test(i.id) && i.deviceClass === "temperature" && !roomIds.has(i.id) && ids.has(i.id.replace(/_temperature$/, "_humidity")))
        .map((i) => i.id),
    };
  }, [infos, rooms]);

  return useCallback((s: HassEntities) => {
    const n = balance(s, mapping);
    const slot = (k: string) => (mapping[k] ? s[mapping[k]!] : undefined);
    const kw = (w?: number) => fmtPower(w === undefined ? undefined : Math.abs(w));
    const entity = (id?: string): SheetTarget | undefined => (id ? { kind: "entity", id } : undefined);
    const pins: Pin[] = [];
    if (n.pv !== undefined) pins.push({ id: "pv", name: "PV", value: kw(n.pv), target: entity(mapping["energy.pv_power"]) });
    if (n.grid !== undefined) pins.push({ id: "netz", name: Math.abs(n.grid) < QUIET_W ? "Netz · ausgeglichen" : n.grid < 0 ? "Netz · Einspeisung" : "Netz · Bezug", value: kw(n.grid), target: entity(mapping["energy.grid"]) });
    if (n.batterySoc !== undefined || n.battery !== undefined) {
      const b = n.battery ?? 0;
      pins.push({ id: "batterie", name: b < -QUIET_W ? `Batterie · lädt ${kw(b)}` : b > QUIET_W ? `Batterie · entlädt ${kw(b)}` : "Batterie", value: n.batterySoc === undefined ? kw(b) : `${fmtNum(n.batterySoc, 0)} %`, target: { kind: "system", id: "battery" } });
    }
    const thorTemp = slot("acthor.temperature"), thorPower = slot("acthor.power");
    if (thorTemp || thorPower) {
      const w = watts(thorPower) ?? 0;
      const full = !!thor.full && s[thor.full.id]?.state === "on";
      pins.push({ id: "warmwasser", name: w > QUIET_W ? `Warmwasser · ${fmtPower(w)}` : full ? "Warmwasser · voll" : "Warmwasser", value: thorTemp ? fmtTemp(num(thorTemp)) : fmtPower(w), target: { kind: "system", id: "acthor" } });
    }
    for (const r of rooms) {
      const c = s[r.climate];
      if (!c) continue;
      const open = r.window ? s[r.window]?.state === "on" : false;
      const cur = c.attributes.current_temperature;
      const link = linkOf(s, meta, r.climate);
      const what = link.offline ? "offline" : open ? "Fenster offen" : c.state === "off" ? "aus" : `${c.attributes.hvac_action === "heating" ? "heizt auf" : "Soll"} ${fmtTarget(c.attributes)}`;
      pins.push({ id: `raum:${r.climate}`, name: `${r.name} · ${what}${link.weak ? " · Funk schwach" : ""}`, value: cur == null ? fmtState(c) : `${fmtNum(Number(cur), 1)} °C`, target: { kind: "room", climate: r.climate } });
    }
    const wbStatus = slot("wallbox.status"), wbPower = slot("wallbox.power"), wbMode = slot("wallbox.mode");
    if (wbStatus || wbPower || wbMode) {
      const w = watts(wbPower);
      // ohne Sensor der Wallbox selbst gibt es keine Zahl, nur den Zustand
      pins.push({ id: "wallbox", name: wbMode && !unavailable(wbMode) ? `Wallbox · ${wbMode.state}` : "Wallbox", value: w !== undefined ? fmtPower(w) : wbStatus && !unavailable(wbStatus) ? fmtState(wbStatus) : "nicht verbunden", target: { kind: "system", id: "wallbox" } });
    }
    const pellet = slot("pellet.state"), summer = s["input_boolean.jotunland_sommerbetrieb"];
    if (pellet || summer) pins.push({ id: "pellet", name: "Pelletkessel", value: pellet && !unavailable(pellet) ? fmtState(pellet) : summer?.state === "on" ? "Sommerbetrieb" : "Heizbetrieb", target: { kind: "system", id: "pellet" } });
    if (n.consumption !== undefined) pins.push({ id: "verbrauch", name: "Verbrauch", value: kw(n.consumption), target: entity(mapping["energy.consumption"]) });
    const weather = found.weather ? s[found.weather] : undefined, outside = slot("pellet.outside_temp");
    if (typeof weather?.attributes.temperature === "number") pins.push({ id: "aussen", name: `Außen · ${fmtState(weather)}`, value: fmtTemp(weather.attributes.temperature), target: entity(weather.entity_id) });
    else if (outside) pins.push({ id: "aussen", name: "Außen", value: fmtTemp(num(outside)), target: entity(outside.entity_id) });
    const price = found.price ? s[found.price] : undefined;
    if (price && num(price) !== undefined) {
      const ct = /^ct/.test(String(price.attributes.unit_of_measurement)) ? num(price)! : num(price)! * 100;
      pins.push({ id: "preis", name: "Strompreis", value: `${fmtNum(ct, 1)} ct/kWh`, target: entity(price.entity_id) });
    }
    for (const id of found.probes) {
      const e = s[id], hum = s[id.replace(/_temperature$/, "_humidity")];
      if (!e || num(e) === undefined) continue;
      pins.push({ id: `fuehler:${id}`, name: `${name(e).replace(/\s*(temperatur|temperature)$/i, "")}${hum ? ` · ${fmtState(hum)}` : ""}`, value: fmtTemp(num(e)), target: entity(id) });
    }
    for (const [id, label] of [["input_number.jotunland_komfort_temperatur", "Komforttemperatur"], ["input_number.jotunland_batterie_vorrang", "Batterie-Vorrang"]] as const) {
      if (s[id] && !unavailable(s[id])) pins.push({ id, name: label, value: fmtState(s[id]), target: entity(id) });
    }
    return pins;
  }, [mapping, rooms, meta, thor, found]);
}

const openTarget = (t: SheetTarget) => (t.kind === "entity" ? openEntity(t.id) : t.kind === "room" ? openRoom(t.climate) : openSystem(t.id));

/** Antippbare Bauteile auf dem Handy: Mitte und Größe in den Maßen des Hausbilds */
const ZONES: [string, string, number, number, number, number][] = [
  ["pv", "Photovoltaik", 448, 150, 230, 170],
  ["wallbox", "Wallbox", 205, 275, 180, 110],
  ["raum", "Heizung", 425, 292, 120, 72],
  ["batterie", "Batterie", 540, 400, 90, 150],
  ["warmwasser", "Warmwasser", 640, 400, 100, 150],
  ["netz", "Stromnetz", 870, 290, 100, 220],
  ["aussen", "Wetter", 806, 92, 220, 148],
];

/** Hausbild auf dem Handy: ohne Schilder, dafür öffnet jedes Bauteil seine Bedienung.
    Dieselben Blätter öffnen die Messwerte darunter – deshalb hier für Vorleseprogramme und Tastatur stumm. */
function HouseTap({ view, pins }: { view: View; pins: Pin[] }) {
  const go = (id: string) => {
    haptic();
    tipDone("haus");
    const pin = pins.find((p) => p.id === id);
    if (id === "raum") window.location.hash = "#/heizung";
    else if (id === "netz") window.location.hash = "#/energie";
    else if (pin?.target) openTarget(pin.target);
  };
  return (
    <>
      <div className="house-tap" aria-hidden="true">
        <HouseScene view={view} crop />
        {ZONES.filter(([id]) => (id === "raum" ? pins.some((p) => p.id.startsWith("raum:")) : pins.some((p) => p.id === id))).map(([id, label, x, y, w, h]) => (
          <button key={id} type="button" tabIndex={-1} title={label} style={{ left: `${((x - w / 2 - CROP[0]) / CROP[2]) * 100}%`, top: `${((y - h / 2 - CROP[1]) / CROP[3]) * 100}%`, width: `${(w / CROP[2]) * 100}%`, height: `${(h / CROP[3]) * 100}%` }} onClick={() => go(id)} />
        ))}
      </div>
      <Tip id="haus">Tippe auf Dach, Einfahrt, Fenster oder Speicher.</Tip>
    </>
  );
}

/* ---------- Anordnung: pro HA-Benutzer gespeichert, lokal als Fallback ---------- */

const USER_KEY = "jotunland_house";
const LOCAL_KEY = "jotunland.house";

function useLayout(pins: Pin[]) {
  const { ws, rooms, status } = useHass();
  const [saved, setSaved] = useState<Layout | null>(() => {
    try {
      return JSON.parse(localStorage.getItem(LOCAL_KEY) ?? "null");
    } catch {
      return null;
    }
  });
  useEffect(() => {
    if (status !== "connected") return;
    ws<{ value: Layout | null }>({ type: "frontend/get_user_data", key: USER_KEY })
      .then((r) => r?.value && setSaved(r.value))
      .catch(() => undefined); // Demo oder alte HA-Version → localStorage
  }, [ws, status]);

  const firstRoom = rooms[0] ? `raum:${rooms[0].climate}` : "";
  const defaults: Layout = {};
  for (const p of pins) {
    const pos = DEFAULT_AT[p.id === firstRoom ? "raum" : p.id];
    if (pos) defaults[p.id] = pos;
  }
  const save = (next: Layout | null) => {
    setSaved(next);
    try {
      if (next) localStorage.setItem(LOCAL_KEY, JSON.stringify(next));
      else localStorage.removeItem(LOCAL_KEY);
    } catch {
      /* egal */
    }
    ws({ type: "frontend/set_user_data", key: USER_KEY, value: next }).catch(() => undefined); // bleibt lokal
  };
  return { layout: saved ?? defaults, save, reset: () => save(null) };
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Leitungen zu verschobenen Schildern */
function Links({ links, run }: { links: { id: string; tone: Tone; w: number; d: string }[]; run: boolean }) {
  const [ref, scale] = useScale<HTMLDivElement>(W);
  return (
    <div ref={ref} className="house-links" aria-hidden="true" style={{ "--s": scale } as CSSProperties}>
      <svg className="house-art" viewBox={`0 0 ${W} ${H}`}>{links.map((l) => <path key={l.id} className="wire" d={l.d} />)}</svg>
      {scale > 0 && <div className="layer">{links.map((l) => <Stream key={l.id} d={l.d} w={l.w} tone={l.tone} run={run} gap={26} size={7} />)}</div>}
    </div>
  );
}

/** Haus mit frei platzierbaren Schildern (großer Bildschirm). Antippen öffnet die Bedienung. */
function House({ view, pins, action, children }: { view: View; pins: Pin[]; /** Knopf neben „Schilder anordnen“ */ action: ReactNode; children?: ReactNode }) {
  const { layout, save, reset } = useLayout(pins);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Layout | null>(null); // während des Ziehens
  const fig = useRef<HTMLElement>(null);
  const art = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; isNew: boolean; x0: number; y0: number; moved: boolean; inside: boolean } | null>(null);

  const shown = draft ?? layout;
  const placed = pins.filter((p) => shown[p.id]);
  const free = pins.filter((p) => !shown[p.id]);

  // Ein verschobenes Schild bleibt angeschlossen: Leitung vom Bauteil zum Schild, mit derselben Energie wie am Bauteil
  const { pv, battery, tank, car, grid } = view.scene;
  const links = ([
    ["pv", "sun", pv, false], ["netz", "grid", grid, grid < 0], ["batterie", "battery", battery, battery < 0], ["warmwasser", "water", tank, true], ["wallbox", "car", car, true],
  ] as [string, Tone, number, boolean][]).flatMap(([id, tone, w, toPin]) => {
    const s = shown[id], d = DEFAULT_AT[id];
    if (!s || (s[0] === d[0] && s[1] === d[1])) return [];
    const pin = `${((s[0] * W) / 100).toFixed(1)},${((s[1] * H) / 100).toFixed(1)}`;
    return [{ id, tone, w: Math.abs(w), d: toPin ? `M${PARTS[id]}L${pin}` : `M${pin}L${PARTS[id]}` }];
  });
  const [stage, seen] = useOnScreen<HTMLDivElement>();

  const pos = (e: PointerEvent) => {
    const r = art.current!.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 100, y = ((e.clientY - r.top) / r.height) * 100;
    return { inside: x >= 0 && x <= 100 && y >= 0 && y <= 100, at: [+clamp(x, 4, 96).toFixed(1), +clamp(y, 4, 96).toFixed(1)] as [number, number] };
  };
  const startDrag = (e: PointerEvent, id: string, isNew: boolean) => {
    if (!editing || e.button > 0) return;
    drag.current = { id, isNew, x0: e.clientX, y0: e.clientY, moved: false, inside: !isNew };
    if (isNew) setDraft({ ...layout, [id]: pos(e).at });
    fig.current!.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const onMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 4)) return;
    d.moved = true;
    const p = pos(e);
    d.inside = p.inside;
    setDraft((cur) => ({ ...(cur ?? layout), [d.id]: p.at }));
  };
  const onUp = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    const next = { ...(draft ?? layout) };
    if (d.isNew && !d.inside) delete next[d.id]; // neben dem Haus losgelassen
    if (d.isNew && !d.moved) next[d.id] = [50, 50]; // nur angetippt
    setDraft(null);
    if (d.moved || d.isNew) save(next);
  };
  const remove = (id: string) => {
    const next = { ...layout };
    delete next[id];
    save(next);
  };
  const onKey = (e: KeyboardEvent, id: string) => {
    if (!editing) return;
    const step = e.shiftKey ? 5 : 1;
    const m = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, number[]>)[e.key];
    if (m) {
      const [x, y] = layout[id];
      save({ ...layout, [id]: [clamp(x + m[0], 4, 96), clamp(y + m[1], 4, 96)] });
      e.preventDefault();
    } else if (e.key === "Delete" || e.key === "Backspace") remove(id);
  };

  const outside = drag.current?.isNew && drag.current.moved && !drag.current.inside ? drag.current.id : null;

  return (
    <figure ref={fig} className={`house ${editing ? "editing" : ""}`} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <div className="house-top">
        {children}
        <div className="btn-row">
          {!editing && action}
          {editing && <button type="button" className="btn small" onClick={reset}>Zurücksetzen</button>}
          <button type="button" className={`btn small ${editing ? "primary" : ""}`} onClick={() => setEditing(!editing)}>{editing ? "Fertig" : "Schilder anordnen"}</button>
        </div>
      </div>
      <div ref={stage} className="house-stage">
        <div ref={art}><HouseScene view={view} /></div>
        {links.length > 0 && <Links links={links} run={seen} />}
        <ul className="house-pins">
          {placed.map((p) => (
            <li
              key={p.id}
              className={`house-pin ${outside === p.id ? "outside" : ""} ${drag.current?.id === p.id ? "dragging" : ""}`}
              style={{ ["--x" as string]: `${shown[p.id][0]}%`, ["--y" as string]: `${shown[p.id][1]}%` }}
              tabIndex={editing ? 0 : undefined}
              aria-label={editing ? `${p.name} verschieben (Pfeiltasten, Entf entfernt)` : undefined}
              onPointerDown={(e) => startDrag(e, p.id, false)}
              onKeyDown={(e) => onKey(e, p.id)}
            >
              <button type="button" className="house-pin-head" disabled={!p.target && !editing} tabIndex={editing ? -1 : undefined} onClick={() => !editing && p.target && openTarget(p.target)}>
                <span className="house-pin-name">{p.name}</span>
                <span className="house-pin-value">{p.value}</span>
              </button>
              {editing && (
                <button type="button" className="house-pin-x" aria-label={`${p.name} entfernen`} onPointerDown={(e) => e.stopPropagation()} onClick={() => remove(p.id)}>
                  <X size={16} />
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
      {editing && (
        <div className="house-tray">
          <p>{free.length ? "Auf das Haus ziehen oder antippen" : "Alle Werte sind auf dem Haus"}</p>
          {free.map((p) => (
            <button key={p.id} type="button" className="house-chip" onPointerDown={(e) => startDrag(e, p.id, true)}>
              <Plus size={16} /> {p.name} <b>{p.value}</b>
            </button>
          ))}
        </div>
      )}
    </figure>
  );
}

/** Die große Karte der Startseite: Himmel über der ganzen Karte, nachts in Nachtfarben */
export function HouseCard({ wide }: { wide: boolean }) {
  const scene = useScene(), pinsOf = usePinReader();
  const [lapse, setLapse] = useState(false), [shown, setShown] = useState<Moment>();
  // Der letzte Schritt kann noch eintreffen, nachdem der Zeitraffer schon zu ist – dann gilt trotzdem jetzt
  const then = lapse ? shown : undefined;
  const view = useView(scene, then), now = useStates(pinsOf, samePins);
  const pins = useMemo(() => (then ? pinsOf(then.states) : now), [then, now, pinsOf]);
  const opener = useRef<HTMLButtonElement>(null);
  const open = () => {
    haptic();
    setShown(undefined);
    setLapse(true);
  };
  const close = () => {
    setLapse(false);
    requestAnimationFrame(() => opener.current?.focus());
  };
  const play = !lapse && (
    <button ref={opener} type="button" className="btn small lapse-open" title="Die letzten 24 Stunden abspielen" onClick={open}>
      <Play size={16} /> {wide ? "Zeitraffer" : <span aria-label="Die letzten 24 Stunden abspielen">24 h</span>}
    </button>
  );
  const { clouds, rain, snow, fog } = view.scene.weather;
  return (
    <section className="card hero" data-sky={view.sky.phase} data-grey={clouds > 3 || rain > 0 || snow > 0 || fog || undefined} data-lapse={lapse || undefined} data-theme={isNight(view) ? "dark" : undefined}>
      {wide ? <House view={view} pins={pins} action={play}><EnergyHeadline then={then} /></House> : <><EnergyHeadline then={then} />{play}<HouseTap view={view} pins={pins} /></>}
      {lapse && <Suspense fallback={<Skeleton h={124} />}><Timelapse read={(s) => [scene(s), pinsOf(s)]} show={setShown} onClose={close} /></Suspense>}
    </section>
  );
}

/** Außentemperatur und Wetter für die Kopfzeile */
export function useWeather(): string | undefined {
  const { infos } = useHass();
  const id = useMemo(() => infos.find((i) => i.domain === "weather")?.id, [infos]);
  const outside = useEntity("pellet.outside_temp");
  return useStates(() => {
    const w = id ? store.states[id] : undefined;
    if (w && typeof w.attributes.temperature === "number") return `${fmtState(w)}, ${fmtTemp(w.attributes.temperature)}`;
    return outside && num(outside) !== undefined ? `${fmtTemp(num(outside))} draußen` : undefined;
  });
}

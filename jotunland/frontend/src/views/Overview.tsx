import { useMemo, useState, type ReactNode } from "react";
import { BatteryMedium, Car, ChevronRight, CircleAlert, Droplets, Flame, Home, Info, ListChecks, LogOut, Plane, Play, Sun, TriangleAlert, UtilityPole, Zap, type LucideIcon } from "lucide-react";
import { useAlerts, type Alert } from "../alerts";
import { INTERNAL_SCRIPT, useSetupState } from "../setup";
import { useEntity, useHass, useDecisions } from "../ha/HassContext";
import { automationById, useEntityById, useShape, useStates, store } from "../ha/store";
import { ask, Card, Guard, haptic, Roll, type Tone } from "../components/ui";
import { Favorites } from "../components/Favorites";
import { LightsOff, useLightsOn } from "../components/controls";
import { BOOST, boostUntil } from "../roomPlan";
import { HouseCard, useWeather } from "../components/House";
import { StatusLine, useConfirm, useMinute, WAIT } from "../components/feedback";
import { batteryState, useAcThorStatus, useWallbox } from "../components/systems";
import { openEntity, openRoom, openSystem } from "../components/sheets";
import { useEnergy } from "../energy";
import { livePrice, useTariffs } from "../price";
import { useMedia } from "../media";
import { cents, fmtCent, fmtNum, fmtPower, fmtState, fmtTargetShort, fmtTemp, name, num, QUIET_W, unavailable } from "../format";
import type { RoomConfig } from "../config";

const REGELUNGEN: [string, string][] = [["Jotunland AC THOR", "Warmwasser"], ["Jotunland Heizung", "Heizung"], ["Jotunland Wallbox", "Wallbox"]];
const AWAY = "input_boolean.jotunland_abwesend";

function AwayButton() {
  const away = useEntityById(AWAY);
  const fb = useConfirm<boolean>();
  if (!away) return null;
  const on = fb.sending ? !!fb.value : away.state === "on";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={unavailable(away)}
      className={`away ${on ? "on" : ""}`}
      onClick={() => {
        haptic();
        fb.send(!on, (s) => s[AWAY]?.state === (on ? "off" : "on"), WAIT.schalter, "input_boolean", on ? "turn_off" : "turn_on", { entity_id: AWAY });
      }}
    >
      <span key={String(on)} className={fb.sending ? "pop" : ""}>{on ? <Plane size={18} /> : <Home size={18} />}</span> {on ? "Abwesend" : "Zuhause"}
    </button>
  );
}

function Header() {
  useMinute();
  const weather = useWeather();
  const now = new Date();
  const h = now.getHours();
  return (
    <header className="view-head home">
      <div>
        <h1>{h < 5 ? "Gute Nacht" : h < 11 ? "Guten Morgen" : h < 18 ? "Guten Tag" : "Guten Abend"}</h1>
        <p className="sub">{now.toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" })}{weather && ` · ${weather}`}</p>
      </div>
      <AwayButton />
    </header>
  );
}

const ALERT_ICON = { bad: TriangleAlert, warn: CircleAlert, info: Info } as const;

function AlertRow({ a }: { a: Alert }) {
  const Icon = ALERT_ICON[a.tone];
  return (
    <button type="button" className="alert" data-tone={a.tone} onClick={() => (a.room ? openRoom(a.room) : a.entity && openEntity(a.entity))}>
      <Icon size={20} />
      <span><b>{a.title}</b><small>{a.text}</small></span>
      <ChevronRight size={18} />
    </button>
  );
}

function Alerts() {
  const list = useAlerts();
  const setup = useSetupState();
  const [all, setAll] = useState(false);
  if (!list.length && !setup.open) return null;
  const shown = all ? list : list.slice(0, 3);
  return (
    <section className="alerts" aria-label="Hinweise">
      {shown.map((a) => <AlertRow key={a.id} a={a} />)}
      {list.length > shown.length && <button type="button" className="link" onClick={() => setAll(true)}>{list.length - shown.length} weitere Hinweise</button>}
      {setup.open > 0 && (
        <a className="alert" data-tone="info" href="#/einrichtung">
          <ListChecks size={20} />
          <span><b>Einrichtung abschließen</b><small>noch {setup.open} {setup.open === 1 ? "Schritt" : "Schritte"}</small></span>
          <ChevronRight size={18} />
        </a>
      )}
    </section>
  );
}

function Metric({ icon: Icon, tone, label, value, sub, on, onClick, href, level }: { icon: LucideIcon; tone: Tone; label: string; value: string; sub?: string; on?: boolean; onClick?: () => void; href?: string; level?: number }) {
  const body = (
    <>
      <span className="metric-top"><Icon size={18} /> {label}</span>
      <b><Roll text={value} /></b>
      <small>{sub || "\u00a0"}</small>
      {level !== undefined && <span className="metric-level"><i style={{ transform: `scaleX(${Math.max(0, Math.min(1, level / 100))})` }} /></span>}
    </>
  );
  const cls = `metric ${on ? "on" : ""}`;
  return href ? <a className={cls} data-tone={tone} href={href}>{body}</a> : <button type="button" className={cls} data-tone={tone} onClick={onClick}>{body}</button>;
}

function Metrics() {
  const { mapping } = useHass();
  const n = useEnergy();
  const today = useEntity("energy.pv_today");
  const temp = useEntity("acthor.temperature");
  const mode = useEntity("wallbox.mode");
  const wb = useWallbox();
  const thor = useAcThorStatus();
  const price = livePrice(useTariffs().tariffs, cents(useEntity("energy.price")));
  const battery = mapping["energy.battery_soc"] || mapping["energy.battery_power"];
  return (
    <div className="metrics">
      {n.pv !== undefined && <Metric icon={Sun} tone="sun" label="Solar" value={fmtPower(n.pv)} on={n.pv >= QUIET_W} sub={today && !unavailable(today) ? `heute ${fmtState(today)}` : undefined} onClick={() => openEntity(mapping["energy.pv_power"]!)} />}
      {battery && <Metric icon={BatteryMedium} tone="battery" label="Batterie" value={n.batterySoc === undefined ? fmtPower(Math.abs(n.battery ?? 0)) : `${fmtNum(n.batterySoc, 0)} %`} level={n.batterySoc} on={Math.abs(n.battery ?? 0) >= QUIET_W} sub={Math.abs(n.battery ?? 0) < QUIET_W ? batteryState(n.battery) : `${batteryState(n.battery)} ${fmtPower(Math.abs(n.battery!))}`} onClick={() => openSystem("battery")} />}
      {n.grid !== undefined && <Metric icon={UtilityPole} tone="grid" label="Netz" value={fmtPower(Math.abs(n.grid))} on={Math.abs(n.grid) >= QUIET_W} sub={Math.abs(n.grid) < QUIET_W ? "ausgeglichen" : n.grid < 0 ? "Einspeisung" : price === undefined ? "Bezug" : `Bezug zu ${fmtCent(price)}`} href="#/energie" />}
      {n.house !== undefined && <Metric icon={Home} tone="house" label="Haus" value={fmtPower(n.house)} on={n.house >= QUIET_W} sub="Verbrauch" href="#/energie" />}
      {temp && <Metric icon={Droplets} tone="water" label="Warmwasser" value={fmtTemp(num(temp))} on={thor.on} sub={thor.on ? `heizt ${fmtPower(n.acthor)}` : thor.text} onClick={() => openSystem("acthor")} />}
      {(wb.present || mode) && <Metric icon={Car} tone="car" label="Wallbox" value={wb.charging ? fmtPower(wb.w) : wb.present ? wb.text.charAt(0).toUpperCase() + wb.text.slice(1) : "–"} on={wb.charging} sub={wb.present ? (mode && !unavailable(mode) ? mode.state : undefined) : "nicht verbunden"} onClick={() => openSystem("wallbox")} />}
    </div>
  );
}

function RoomTile({ r }: { r: RoomConfig }) {
  const c = useEntityById(r.climate);
  const open = useEntityById(r.window)?.state === "on";
  if (!c) return null;
  const dead = unavailable(c), off = c.state === "off", heating = c.attributes.hvac_action === "heating" && !off && !dead;
  const cur = c.attributes.current_temperature;
  return (
    <button type="button" className={`room-tile ${heating ? "heating" : ""} ${dead ? "dead" : ""}`} onClick={() => openRoom(r.climate)}>
      <span>{r.name}</span>
      <b><Roll text={dead || cur == null ? "–" : `${fmtNum(Number(cur), 1)}°`} /></b>
      <small>{dead ? "offline" : open ? "Fenster offen" : off ? "aus" : `${heating ? "heizt auf" : "Soll"} ${fmtTargetShort(c.attributes)}`}</small>
    </button>
  );
}

function Rooms() {
  const { rooms } = useHass();
  if (!rooms.length) return null;
  return (
    <section>
      <h2 className="section-title">Räume <a href="#/heizung">Heizung <ChevronRight size={16} /></a></h2>
      <div className="room-tiles">{rooms.map((r) => <RoomTile key={r.climate} r={r} />)}</div>
    </section>
  );
}

function Regelungen() {
  const decisions = useDecisions();
  const active = REGELUNGEN.filter(([r]) => decisions[r]);
  if (!active.length) return null;
  return (
    <section>
      <h2 className="section-title">Regelungen <a href="#/verlauf">Verlauf <ChevronRight size={16} /></a></h2>
      <Card className="list-card">{active.map(([r, label]) => <StatusLine key={r} name={r} title={label} />)}</Card>
    </section>
  );
}

const ACTION_ICON: [RegExp, LucideIcon][] = [[/alles_aus|verlassen/, LogOut], [/heiz|boost/, Flame], [/laden|auto/, Zap]];
const actionIcon = (id: string) => ACTION_ICON.find(([re]) => re.test(id))?.[1] ?? Play;

/** Skripte, die viel auf einmal schalten, fragen vorher nach */
const ASK_FIRST = /alles_aus|verlassen/;

function QuickActions() {
  const { callService, notify, infos } = useHass();
  useMinute();
  const lights = useMemo(() => infos.filter((i) => i.domain === "light" && !i.meta?.hidden).map((i) => i.id), [infos]);
  const lit = useLightsOn(lights).length > 0;
  const shape = useShape();
  const ids = useMemo(() => Object.keys(store.states).filter((id) => id.startsWith("script.jotunland_") && !INTERNAL_SCRIPT.test(id)), [shape]);
  const running = useStates((s) => ids.filter((id) => s[id]?.state === "on"));
  const boost = useStates(boostUntil, (a, b) => a?.getTime() === b?.getTime());
  if (!ids.length && !lit) return null;
  /** Anhalten allein ließe die Heizkörper bis zum nächsten Wechsel zu warm: danach stellt der Heizplan sie zurück */
  const stopBoost = async () => {
    haptic();
    try {
      await callService("script", "turn_off", { entity_id: BOOST });
      const plan = automationById(store.states, "jotunland_heizzeiten");
      if (plan) await callService("automation", "trigger", { entity_id: plan.entity_id });
      notify("Boost beendet, der Heizplan gilt wieder", "ok");
    } catch {
      /* den Fehler meldet callService */
    }
  };
  const start = async (id: string) => {
    const label = name(store.states[id]);
    if (ASK_FIRST.test(id) && !(await ask({ title: label, text: "Damit werden viele Geräte auf einmal geschaltet.", action: "Ausführen" }))) return;
    haptic();
    callService("script", "turn_on", { entity_id: id }).then(() => notify(`${label} gestartet`, "ok"), () => undefined);
  };
  return (
    <section>
      <h2 className="section-title">Schnellaktionen</h2>
      <div className="quick">
        <LightsOff ids={lights} className="" />
        {ids.map((id) => {
          const Icon = actionIcon(id);
          if (id === BOOST && boost) return <button key={id} type="button" className="btn running" onClick={stopBoost}><Icon size={18} /> <span>Boost beenden<small>noch {Math.max(1, Math.ceil((boost.getTime() - Date.now()) / 60_000))} min</small></span></button>;
          return <button key={id} type="button" className={`btn ${running.includes(id) ? "running" : ""}`} onClick={() => start(id)}><Icon size={18} /> <span>{name(store.states[id])}</span></button>;
        })}
      </div>
    </section>
  );
}

export function Overview() {
  const wide = useMedia("(min-width: 1280px)"); // darunter stünden die Schilder am Haus übereinander
  const part = (label: string, el: ReactNode) => <Guard name={label}>{el}</Guard>;
  return (
    <div className="view">
      <Header />
      {part("Hinweise", <Alerts />)}
      <div className="home-grid">
        <div className="home-main">
          {part("Das Haus", <HouseCard wide={wide} />)}
          {part("Messwerte", <Metrics />)}
        </div>
        <div className="home-side">
          {part("Favoriten", <Favorites />)}
          {part("Räume", <Rooms />)}
          {part("Schnellaktionen", <QuickActions />)}
          {part("Regelungen", <Regelungen />)}
        </div>
      </div>
    </div>
  );
}

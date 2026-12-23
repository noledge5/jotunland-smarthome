import { useMemo, type ReactNode } from "react";
import { AlertTriangle, BatteryMedium, Car, ChevronRight, Droplets, Flame, SlidersHorizontal } from "lucide-react";
import type { HassEntities } from "home-assistant-js-websocket";
import { useEntity, useHass } from "../ha/HassContext";
import { useEntityById, useStates } from "../ha/store";
import { MYPV, type EntityInfo } from "../discovery";
import { useEnergy } from "../energy";
import { fmtClock, useRuns, useToday } from "../history";
import { DayStrip, runSummary, StripScale } from "./Timeline";
import { fmtNum, fmtPower, fmtState, fmtTemp, num, QUIET_W, unavailable, watts } from "../format";
import { Badge, Bar, Card, Empty, Segments, Stat, Toggle } from "./ui";
import { HelperControl, type Confirm } from "./controls";
import { Fb, StatusLine, useConfirm, WAIT } from "./feedback";

function Missing({ what, guide }: { what: string; guide: string }) {
  return (
    <Empty>
      {what} noch nicht verbunden. So geht’s: <a href={`#/einrichtung/anleitungen/${guide}`}>Anleitung</a> – oder die Entität unter <a href="#/einrichtung/zuordnung">Zuordnung</a> wählen.
    </Empty>
  );
}

/** Selten gebrauchte Stellschrauben eingeklappt */
export function Fine({ title = "Feineinstellungen", children }: { title?: string; children: ReactNode }) {
  return (
    <details className="fine">
      <summary><SlidersHorizontal size={16} /> {title} <ChevronRight size={16} className="chev" /></summary>
      <div className="helpers">{children}</div>
    </details>
  );
}

/* ------------------------------------------------------------- Batterie ---- */

export const batteryState = (w?: number) => (w === undefined ? "" : Math.abs(w) < QUIET_W ? "ruht" : w > 0 ? "entlädt" : "lädt");

export function BatteryBody() {
  const n = useEnergy();
  const vorrang = useEntityById("input_number.jotunland_batterie_vorrang");
  const b = n.battery;
  return (
    <>
      <div className="stats">
        <Stat big label="Ladestand" value={n.batterySoc === undefined ? "–" : `${fmtNum(n.batterySoc, 0)} %`} />
        <Stat label={batteryState(b) === "entlädt" ? "Entlädt mit" : batteryState(b) === "lädt" ? "Lädt mit" : "Leistung"} value={fmtPower(b === undefined ? undefined : Math.abs(b))} />
      </div>
      <Bar value={n.batterySoc} max={100} tone="battery" />
      {vorrang && (
        <>
          <HelperControl id={vorrang.entity_id} label="Vorrang vor dem Auto bis" tone="battery" />
          <p className="hint">Bis zu diesem Ladestand bekommt die Batterie den Überschuss zuerst, darüber lädt das Auto mit. Warmwasser kommt nach dem Auto.</p>
        </>
      )}
    </>
  );
}

export function BatteryCard() {
  const { mapping } = useHass();
  const n = useEnergy();
  if (!mapping["energy.battery_power"] && !mapping["energy.battery_soc"]) return null;
  const z = batteryState(n.battery);
  return (
    <Card title="Batterie" icon={BatteryMedium} tone="battery" action={z && <Badge tone={z === "ruht" ? "muted" : "battery"}>{z}</Badge>}>
      <BatteryBody />
    </Card>
  );
}

/* -------------------------------------------------------------- Wallbox ---- */

const WALLBOX_TUNING = ["input_number.jotunland_wallbox_min_ampere", "input_number.jotunland_wallbox_max_ampere", "input_number.jotunland_wallbox_phasen"];

export function useWallbox() {
  const status = useEntity("wallbox.status");
  const power = useEntity("wallbox.power");
  const sw = useEntity("wallbox.charging_switch");
  const w = watts(power);
  const present = !!(status || power || sw);
  const charging = (w ?? 0) > 100;
  return {
    status, power, sw, w, present, charging,
    text: !present ? "nicht verbunden" : charging ? "lädt" : status && !unavailable(status) ? fmtState(status) : unavailable(status ?? power ?? sw) ? "nicht erreichbar" : "bereit",
  };
}

export function WallboxBody() {
  const { callService } = useHass();
  const { status, power, sw, w, present, charging } = useWallbox();
  const session = useEntity("wallbox.session_energy");
  const current = useEntity("wallbox.current");
  const mode = useEntity("wallbox.mode");
  const tuning = useStates((s) => WALLBOX_TUNING.filter((id) => s[id]));
  const fb = useConfirm<boolean>();
  const automatic = mode?.state === "PV-Überschuss" || mode?.state === "Min + PV";
  // Angekommen ist der Befehl erst, wenn die Wallbox selbst lädt (OCPP-Status „Charging“) bzw. aufhört
  const loads = (e: HassEntities) => (status && /charging|lädt/i.test(e[status.entity_id]?.state ?? "")) || (power ? (watts(e[power.entity_id]) ?? 0) > 100 : false);
  return (
    <>
      {!present && <Missing what="Die Wallbox ist" guide="wallbox" />}
      {present && (
        <div className="stats">
          <Stat big label="Ladeleistung" value={fmtPower(w)} sub={!charging && status ? fmtState(status) : undefined} />
          <Stat label="Geladen" value={session ? fmtState(session) : "–"} />
          <Stat label="Strom" value={current ? fmtState(current) : "–"} />
        </div>
      )}
      <StatusLine name="Jotunland Wallbox" />
      {mode && <HelperControl id={mode.entity_id} label="Lademodus" />}
      {sw?.entity_id.startsWith("switch.") && (
        <div className="helper">
          <span className="helper-label"><span>Laden freigeben</span> <Fb fb={fb} entity={sw.entity_id} /></span>
          <Toggle
            on={fb.sending ? !!fb.value : sw.state === "on"}
            busy={fb.sending}
            disabled={unavailable(sw)}
            label="Laden freigeben"
            onChange={(v) => fb.send(v, (e) => (v ? loads(e) : e[sw.entity_id]?.state === "off" && !loads(e)), WAIT.wallbox, "switch", v ? "turn_on" : "turn_off", { entity_id: sw.entity_id })}
          />
        </div>
      )}
      {sw?.entity_id.startsWith("select.") && (
        <div className="helper wide">
          <span className="helper-label">Ladefreigabe</span>
          <Segments
            label="Ladefreigabe"
            value={sw.state}
            disabled={unavailable(sw)}
            options={((sw.attributes.options as string[]) ?? []).map((o) => ({ value: o, label: o }))}
            onChange={(o) => callService("select", "select_option", { entity_id: sw.entity_id, option: o }).catch(() => undefined)}
          />
        </div>
      )}
      {current && !automatic && <HelperControl id={current.entity_id} label="Ladestrom" tone="car" />}
      {current && automatic && <p className="hint">Der Ladestrom folgt automatisch dem PV-Überschuss.</p>}
      {tuning.length > 0 && (
        <Fine title="PV-Überschussladen einstellen">
          {tuning.map((id) => <HelperControl key={id} id={id} tone="car" />)}
          <p className="hint">Geladen wird, sobald der Überschuss für den Mindeststrom reicht. Fällt er 5 Minuten darunter, pausiert die Wallbox. Das Auto hat Vorrang vor dem Warmwasser, aber nie vor dem Netz: Für PV-Laden wird kein Strom gekauft und die Batterie nicht entladen.</p>
        </Fine>
      )}
    </>
  );
}

export function WallboxCard() {
  const { charging, present, text } = useWallbox();
  return (
    <Card title="Wallbox" icon={Car} tone="car" action={<Badge tone={charging ? "car" : "muted"}>{present ? text : "nicht verbunden"}</Badge>}>
      <WallboxBody />
    </Card>
  );
}

/* -------------------------------------------------------------- AC THOR ---- */

const CONTROL_ORDER = ["input_select", "select", "input_boolean", "switch", "input_number", "number", "input_button", "button", "script"];
const isNumber = (i: EntityInfo) => i.domain === "input_number" || i.domain === "number";
const isBool = (i: EntityInfo) => i.domain === "input_boolean" || i.domain === "switch";
const HAND = /hand|manu/;
const AUTO = /ueberschuss|surplus|automat/;

/** Rollen der AC-THOR-Entitäten – hängt nur an Namen und Einheiten, nicht an Messwerten */
export function acThorRoles(infos: EntityInfo[]) {
  const controls = infos
    .filter((i) => CONTROL_ORDER.includes(i.domain) && MYPV.test(i.own))
    .sort((a, b) => CONTROL_ORDER.indexOf(a.domain) - CONTROL_ORDER.indexOf(b.domain) || a.name.localeCompare(b.name, "de"));
  const select = controls.find((c) => c.domain.endsWith("select") && /modus|mode|betrieb/.test(c.own));
  const hand = select ? undefined : controls.find((c) => isBool(c) && HAND.test(c.own));
  const auto = select ? undefined : controls.find((c) => isBool(c) && AUTO.test(c.own) && c !== hand);
  const handPower = controls.find((c) => isNumber(c) && c.unit === "W" && HAND.test(c.own));
  // Rechenwert der Automatik – nur zum Lesen, von Hand gestellt überschreibt sie ihn sofort wieder
  const autoPower = controls.find((c) => isNumber(c) && c.unit === "W" && c !== handPower && /sollwert|setpoint|auto/.test(c.own));
  const limit = controls.find((c) => isNumber(c) && c.unit === "°C" && /max|grenze|limit|abschalt/.test(c.own));
  const full = infos.find((i) => i.domain === "binary_sensor" && MYPV.test(i.own) && /voll|full|sperr|block/.test(i.own));
  const used = new Set([select, hand, auto, handPower, autoPower]);
  // Skripte „Hand 3 kW“, „zurück auf Automatik“ macht schon die Auswahl darüber
  const rest = controls.filter((c) => !used.has(c) && !(c.domain === "script" && (HAND.test(c.own) || /auto/.test(c.own))));
  return { select, hand, auto, handPower, limit, full, rest };
}

type ThorMode = "auto" | "hand" | "aus";
const optionFor = (options: string[], m: ThorMode) => options.find((o) => (m === "hand" ? /hand|manu/i : m === "aus" ? /^(aus|off)\b/i : /auto|überschuss|pv/i).test(o));

/** Alle Stellschrauben des AC THOR – auch die der eigenen Regelung – und was daraus folgt */
export function useAcThor() {
  const { infos, callService } = useHass();
  const power = useEntity("acthor.power");
  const r = useMemo(() => acThorRoles(infos), [infos]);
  const select = useEntityById(r.select?.id), hand = useEntityById(r.hand?.id), auto = useEntityById(r.auto?.id);
  const full = useEntityById(r.full?.id)?.state === "on";
  const limit = num(useEntityById(r.limit?.id));
  const fb = useConfirm<ThorMode>();
  const options = (select?.attributes.options as string[] | undefined) ?? [];

  const read = (e: HassEntities): ThorMode | undefined => {
    if (r.select) {
      const st = e[r.select.id]?.state ?? "";
      return (["hand", "aus", "auto"] as const).find((m) => optionFor(options, m) === st);
    }
    if (!r.hand && !r.auto) return undefined;
    if (r.hand && e[r.hand.id]?.state === "on") return "hand";
    return !r.auto || e[r.auto.id]?.state === "on" ? "auto" : "aus";
  };
  const real = useStates(read);
  const modes = (["auto", "hand", "aus"] as const).filter((m) => (r.select ? !!optionFor(options, m) : m === "hand" ? !!r.hand : m === "auto" ? !!(r.hand || r.auto) : !!r.auto));
  const setMode = (m: ThorMode) =>
    fb.run(m, (e) => read(e) === m, WAIT.schalter, async () => {
      if (r.select) return callService(r.select.id.split(".")[0], "select_option", { entity_id: r.select.id, option: optionFor(options, m) });
      const turn = (i: EntityInfo | undefined, on: boolean) => (i ? callService(i.domain, on ? "turn_on" : "turn_off", { entity_id: i.id }) : undefined);
      // erst die Automatik stellen, dann Hand lösen – Hand geht vor, dazwischen ändert sich nichts
      if (m !== "hand") await turn(r.auto, m === "auto");
      await turn(r.hand, m === "hand");
    });
  const mode = fb.sending ? fb.value : real;
  const since = select ?? (hand?.state === "on" ? hand : auto);
  // Handleistung: angekommen, wenn der Heizstab ±10 % davon aufnimmt. Er fährt ~60 W/s hoch.
  const powerConfirm: Confirm | undefined =
    mode === "hand" && !full && power
      ? (v) => ({ check: (e) => Math.abs((watts(e[power.entity_id]) ?? 0) - Number(v)) <= Math.max(Number(v) * 0.1, 50), ms: (Number(v) / 60) * 1000 + 30_000 })
      : undefined;
  return { roles: r, mode, modes, setMode, fb, full, limit, powerConfirm, since: since ? Date.parse(since.last_changed) : undefined, modeDead: unavailable(select ?? hand ?? auto) };
}

/** Name einer AC-THOR-Stellschraube ohne den Gerätenamen davor */
export const acThorLabel = (label: string) => label.replace(/^(my-?pv\s*)?ac[ -]?thor\s*/i, "") || label;

const MODE_LABEL: Record<ThorMode, string> = { auto: "Automatik", hand: "Hand", aus: "Aus" };

export function AcThorBody({ runs: showRuns = true }: { runs?: boolean }) {
  const power = useEntity("acthor.power");
  const temp = useEntity("acthor.temperature");
  const target = useEntity("acthor.target");
  const thor = useAcThor();
  const { roles, mode, full, limit } = thor;
  const today = useToday();
  const { runs, loaded } = useRuns([showRuns ? power?.entity_id : undefined], today);
  if (!power && !temp) return <Missing what="Der AC THOR ist" guide="acthor" />;
  const t = num(temp);
  const tt = target?.attributes.unit_of_measurement === "°C" ? num(target) : undefined;
  const w = watts(power);
  const todayRuns = power ? (runs[power.entity_id] ?? []) : [];
  const handButIdle = mode === "hand" && !thor.fb.sending && !full && (w ?? 0) < 50 && thor.since !== undefined && Date.now() - thor.since > 90_000;

  return (
    <>
      <div className="stats">
        <Stat big label="Speicher" value={fmtTemp(t)} sub={full ? "voll" : tt !== undefined ? `Soll ${fmtTemp(tt)}` : limit !== undefined ? `Abschaltung bei ${fmtTemp(limit)}` : undefined} />
        <Stat label="Heizstab" value={fmtPower(w)} />
      </div>
      <Bar value={t} max={tt ?? limit ?? 70} tone="water" />
      <StatusLine name="Jotunland AC THOR" />
      {thor.modes.length > 1 && (
        <div className="helper wide">
          <span className="helper-label"><span>Betrieb</span> <Fb fb={thor.fb} /></span>
          <Segments label="Betrieb" value={mode} disabled={thor.modeDead} options={thor.modes.map((m) => ({ value: m, label: MODE_LABEL[m] }))} onChange={(m) => thor.setMode(m as ThorMode)} />
        </div>
      )}
      {roles.handPower && mode === "hand" && <HelperControl id={roles.handPower.id} label="Heizleistung" tone="water" confirm={thor.powerConfirm} blocked={full ? "Speicher voll" : undefined} />}
      {full && (
        <p className="note">
          Der Speicher ist voll – geheizt wird erst wieder, wenn er abgekühlt ist, auch im Handbetrieb.
          {t !== undefined && limit !== undefined && ` Messwert ${fmtTemp(t)}, Grenze ${fmtTemp(limit)}.`}
          {t !== undefined && limit !== undefined && t < limit - 5 && " Der Messwert liegt deutlich unter der Grenze – die Sperre müsste eigentlich aus sein. Bitte die Regelung im Verlauf prüfen."}
        </p>
      )}
      {handButIdle && (
        <p className="note bad">
          Handbetrieb ist seit {fmtClock(thor.since!)} an, aber der Heizstab nimmt keine Leistung auf. Mögliche Gründe: Temperaturgrenze, Modbus-Verbindung oder Watchdog der Regelung – mehr im <a href="#/verlauf">Verlauf</a>.
        </p>
      )}
      {showRuns && power && loaded && (
        <a className="today-runs" href="#/verlauf">
          <span>Heute: {runSummary(todayRuns)}</span>
          <DayStrip runs={todayRuns} day={today} tone="water" />
          <StripScale />
        </a>
      )}
      {roles.rest.length > 0 && (
        <Fine>{roles.rest.map((c) => <HelperControl key={c.id} id={c.id} label={acThorLabel(c.name)} tone="water" />)}</Fine>
      )}
    </>
  );
}

export function useAcThorStatus(): { text: string; on: boolean } {
  const w = watts(useEntity("acthor.power")) ?? 0;
  const { full, mode } = useAcThor();
  return { on: w > 50, text: w > 50 ? "heizt" : full ? "voll" : mode === "aus" ? "aus" : mode === "hand" ? "Hand" : "bereit" };
}

export function AcThorCard() {
  const s = useAcThorStatus();
  const { mapping } = useHass();
  const present = mapping["acthor.power"] || mapping["acthor.temperature"];
  return (
    <Card title="Warmwasser" sub="AC THOR" icon={Droplets} tone="water" action={present && <Badge tone={s.on ? "water" : "muted"}>{s.text}</Badge>}>
      <AcThorBody />
    </Card>
  );
}

/* --------------------------------------------------------- Pelletkessel ---- */

function Tank({ top, bottom }: { top?: number; bottom?: number }) {
  // warm oben, kühler unten – die Grenze folgt der mittleren Temperatur (30 °C leer, 75 °C voll)
  const mid = ((top ?? 30) + (bottom ?? top ?? 30)) / 2;
  const p = Math.max(0.06, Math.min(1, (mid - 30) / 45));
  return (
    <div className="tank" role="img" aria-label={`Pufferspeicher: oben ${fmtTemp(top)}, unten ${fmtTemp(bottom)}`}>
      <span className="tank-fill" style={{ transform: `scaleY(${p})` }} />
      <b>{fmtNum(top, 0)}°</b>
      <b>{fmtNum(bottom, 0)}°</b>
    </div>
  );
}

export function PelletBody() {
  const state = useEntity("pellet.state");
  const boiler = useEntity("pellet.boiler_temp");
  const top = useEntity("pellet.buffer_top");
  const bottom = useEntity("pellet.buffer_bottom");
  const outside = useEntity("pellet.outside_temp");
  const stock = useEntity("pellet.pellet_stock");
  const error = useEntity("pellet.error");
  const summer = useEntityById("input_boolean.jotunland_sommerbetrieb");
  const stockVal = num(stock);
  const percent = stock?.attributes.unit_of_measurement === "%";
  return (
    <>
      {!state && !boiler && <Missing what="Der Fröling-Kessel ist" guide="froeling" />}
      {(state || boiler) && (
        <>
          <div className="pellet">
            <div className="stats">
              <Stat big label="Kessel" value={fmtTemp(num(boiler))} />
              {outside && <Stat label="Außen" value={fmtTemp(num(outside))} />}
              {stock && <Stat label="Pelletvorrat" value={fmtState(stock)} sub={percent && stockVal !== undefined && stockVal < 20 ? "bald nachbestellen" : undefined} />}
            </div>
            {(top || bottom) && <Tank top={num(top)} bottom={num(bottom)} />}
          </div>
          {percent && <Bar value={stockVal} tone={stockVal !== undefined && stockVal < 20 ? "bad" : "heat"} />}
          {error?.state === "on" && <p className="note bad">Der Kessel meldet eine Störung.</p>}
        </>
      )}
      {summer && <HelperControl id={summer.entity_id} label="Sommerbetrieb (Pellets aus)" />}
    </>
  );
}

export function PelletCard() {
  const state = useEntity("pellet.state");
  const fault = useEntity("pellet.error")?.state === "on";
  return (
    <Card title="Pelletkessel" sub="Fröling" icon={Flame} tone="heat" action={fault ? <Badge tone="bad"><AlertTriangle size={12} /> Störung</Badge> : state ? <Badge tone="muted">{fmtState(state)}</Badge> : undefined}>
      <PelletBody />
    </Card>
  );
}


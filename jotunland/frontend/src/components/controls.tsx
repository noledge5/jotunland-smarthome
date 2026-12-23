import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import type { HassEntities, HassEntity } from "home-assistant-js-websocket";
import {
  AppWindow, Battery, Blinds, CircleGauge, DoorOpen, Droplet, Droplets, Eye, Fan, Flame, Gauge, Lightbulb, LightbulbOff, Lock, Minus, Play, Plug, Plus, Power, Thermometer, ToggleRight, Tv,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useHass } from "../ha/HassContext";
import { store, useEntityById, useStates } from "../ha/store";
import { fmtNum, fmtState, fmtTarget, fmtTargetShort, fmtTemp, name, unavailable } from "../format";
import { openEntity } from "./sheets";
import { Dial } from "./Dial";
import { Badge, haptic, Roll, Segments, Slider, tipDone, Toggle } from "./ui";
import { RoomSensor } from "./RoomSensor";
import { Fb, LinkBadge, useConfirm, WAIT } from "./feedback";

/** Auf die Schrittweite runden – ohne Gleitkomma-Rest (20.200000000000003 → 20.2) */
export function roundStep(v: number, step: number): number {
  const decimals = (String(step).split(".")[1] ?? "").length;
  return Number((Math.round(v / step) * step).toFixed(decimals));
}

/** Meldet das Thermostat den gesendeten Sollwert? (Toleranz halbe Schrittweite) */
export const sameTarget = (t: unknown, v: number, step: number) => t != null && Math.abs(Number(t) - v) < step / 2;

const HVAC_LABEL: Record<string, string> = { heat: "Heizen", auto: "Auto", off: "Aus", cool: "Kühlen", heat_cool: "Auto", dry: "Trocknen", fan_only: "Lüfter" };

/* ---------------------------------------------------------- Thermostat ---- */

const SEND_AFTER_MS = 700;

/** Bedienlogik eines Thermostats: Tastendrücke sammeln, senden, auf die Rückmeldung warten */
export function useThermostat(id: string, windowId?: string) {
  const { callService } = useHass();
  const entity = useEntityById(id);
  const windowOpen = useEntityById(windowId)?.state === "on";
  const summer = useEntityById("input_boolean.jotunland_sommerbetrieb")?.state === "on";
  const fbT = useConfirm<number>();
  const fbM = useConfirm<string>();
  const a = entity?.attributes ?? {};
  const step = Number(a.target_temp_step ?? 0.5);
  const min = Number(a.min_temp ?? 5);
  const max = Number(a.max_temp ?? 30);
  const server = a.temperature === undefined || a.temperature === null ? undefined : Number(a.temperature);
  // draft: noch nicht gesendet, danach wartet fbT auf das Thermostat
  const [draft, setDraft] = useState<number>();
  const pending = useRef<{ timer: number; value: number }>(undefined);
  const callRef = useRef(callService);
  callRef.current = callService;
  useEffect(
    () => () => {
      // Seite verlassen, bevor gesendet wurde: die Änderung trotzdem abschicken
      const p = pending.current;
      if (!p) return;
      window.clearTimeout(p.timer);
      pending.current = undefined;
      callRef.current("climate", "set_temperature", { entity_id: id, temperature: p.value }).catch(() => undefined);
    },
    [id],
  );
  const target = draft ?? (fbT.sending ? fbT.value : server);
  const dead = !entity || unavailable(entity);
  const off = entity?.state === "off";

  const change = (dir: 1 | -1) => {
    if (dead || off || target === undefined) return;
    const next = Math.min(max, Math.max(min, roundStep(target + dir * step, step)));
    if (next === target) return;
    haptic();
    set(next);
  };
  /** Wert übernehmen; mehrere kurz nacheinander werden zu einem Befehl */
  const set = (next: number) => {
    if (dead || off) return;
    setDraft(next);
    window.clearTimeout(pending.current?.timer);
    pending.current = {
      value: next,
      timer: window.setTimeout(() => {
        pending.current = undefined;
        setDraft(undefined);
        fbT.send(next, (e) => sameTarget(e[id]?.attributes.temperature, next, step), WAIT.thermostat, "climate", "set_temperature", { entity_id: id, temperature: next });
      }, SEND_AFTER_MS),
    };
  };
  const setMode = (m: string) => fbM.send(m, (e) => e[id]?.state === m, WAIT.thermostat, "climate", "set_hvac_mode", { entity_id: id, hvac_mode: m });

  return {
    entity, target, off, dead, windowOpen, change, set, setMode, min, max, step,
    heating: a.hvac_action === "heating" && !off,
    locked: dead || off || target === undefined,
    atMin: target !== undefined && target <= min,
    atMax: target !== undefined && target >= max,
    targetText: dead ? "–" : off ? "Aus" : target === undefined ? fmtTarget(a) : fmtTemp(target),
    current: a.current_temperature == null ? undefined : Number(a.current_temperature),
    modes: ((a.hvac_modes as string[] | undefined) ?? []).filter((m) => HVAC_LABEL[m]).map((m) => ({ value: m, label: HVAC_LABEL[m] })),
    mode: fbM.sending ? fbM.value : entity?.state,
    fb: { sending: fbT.sending || fbM.sending, timedOut: fbT.timedOut || fbM.timedOut },
    unsent: draft !== undefined,
    blocked: !off ? undefined : windowOpen ? "Fenster offen" : summer ? "Sommerbetrieb" : undefined,
    battery: Number(a.battery ?? a.battery_level ?? NaN),
  };
}
type Thermo = ReturnType<typeof useThermostat>;

export function Stepper({ t }: { t: Thermo }) {
  return (
    <div className="stepper">
      <button type="button" className="round" aria-label="Kälter" disabled={t.locked || t.atMin} onClick={() => t.change(-1)}><Minus size={18} /></button>
      <output className={t.fb.sending ? "sending" : ""}>
        <small>Soll</small>
        <b><Roll text={t.targetText} /></b>
      </output>
      <button type="button" className="round" aria-label="Wärmer" disabled={t.locked || t.atMax} onClick={() => t.change(1)}><Plus size={18} /></button>
    </div>
  );
}

function ThermoBadges({ t, id }: { t: Thermo; id: string }) {
  return (
    <>
      {t.dead && <Badge tone="bad">offline</Badge>}
      {t.windowOpen && <Badge tone="info"><AppWindow size={12} /> Fenster offen</Badge>}
      {t.heating && <Badge tone="heat"><Flame size={12} /> heizt</Badge>}
      {t.battery < 20 && <Badge tone="bad"><Battery size={12} /> {t.battery} %</Badge>}
      <LinkBadge entity={id} />
    </>
  );
}

/** Raum mit Thermostat als kompakte Karte: Ist, Soll ± – alles Weitere im Detail */
export function RoomCard({ id, title, windowId, humidityId, onOpen }: { id: string; title: string; windowId?: string; humidityId?: string; onOpen?: () => void }) {
  const t = useThermostat(id, windowId);
  const humidity = useEntityById(humidityId);
  if (!t.entity) return null;
  return (
    <article className={`room ${t.heating ? "heating" : ""} ${t.off || t.dead ? "off" : ""}`}>
      <button type="button" className="room-open" onClick={onOpen ?? (() => openEntity(id))} aria-label={`${title} öffnen`}>
        <span className="room-name">{title}</span>
        <span className="room-now">
          <b><Roll text={fmtNum(t.current, 1)} /></b>{t.current !== undefined && <i>°C</i>}
        </span>
        <span className="room-sub">
          {humidity && !unavailable(humidity) && <span><Droplet size={12} /> {fmtState(humidity)}</span>}
          <ThermoBadges t={t} id={id} />
        </span>
      </button>
      <Stepper t={t} />
      <Fb fb={t.fb} blocked={t.blocked} entity={id} />
    </article>
  );
}

/** Volle Bedienung im Detailblatt */
export function ThermostatPanel({ id, windowId }: { id: string; windowId?: string }) {
  const t = useThermostat(id, windowId);
  if (!t.entity) return null;
  return (
    <div className="panel">
      <Dial value={t.target} current={t.current} min={t.min} max={t.max} step={t.step} heating={t.heating} locked={t.locked} text={t.targetText} sending={t.fb.sending} onCommit={t.set}>
        <button type="button" className="round" aria-label="Kälter" disabled={t.locked || t.atMin} onClick={() => t.change(-1)}><Minus size={24} /></button>
        <button type="button" className="round" aria-label="Wärmer" disabled={t.locked || t.atMax} onClick={() => t.change(1)}><Plus size={24} /></button>
      </Dial>
      <div className="dial-badges"><ThermoBadges t={t} id={id} /></div>
      {t.modes.length > 1 && <Segments label="Modus" value={t.mode} options={t.modes} disabled={t.dead} onChange={t.setMode} />}
      <Fb fb={t.fb} blocked={t.blocked} entity={id} />
      <RoomSensor key={id} climate={id} />
    </div>
  );
}

/* ------------------------------------------------------- Stellschrauben ---- */

type Wert = string | number | boolean;
export type Confirm = (v: Wert) => { check: (e: HassEntities) => boolean; ms: number };

/** Stimmt der gemeldete Zustand mit dem gesendeten Wert überein? */
function reached(e: HassEntity | undefined, v: Wert): boolean {
  if (!e) return false;
  if (typeof v === "boolean") return e.state === (v ? "on" : "off");
  if (typeof v === "number") return Math.abs(Number(e.state) - v) < 1e-6;
  return e.state === v;
}

/** Uhrzeit: erst senden, wenn die Eingabe fertig ist – sonst löst jeder Zwischenschritt die Automationen aus */
function TimeInput({ value, label, onCommit, disabled }: { value: string; label: string; onCommit: (v: string) => void; disabled?: boolean }) {
  const [draft, setDraft] = useState<string>();
  const commit = () => {
    if (draft && draft !== value) onCommit(draft);
    setDraft(undefined);
  };
  return (
    <input
      type="time"
      className="input time"
      aria-label={label}
      disabled={disabled}
      value={draft ?? value}
      onChange={(ev) => setDraft(ev.target.value)}
      onBlur={commit}
      onKeyDown={(ev) => ev.key === "Enter" && ev.currentTarget.blur()}
    />
  );
}

/**
 * Bedienelement für Helfer (input_*) und number-Entitäten – die "Stellschrauben" der Automationen.
 * `confirm` ersetzt die Rückmeldung (z. B. AC THOR: Leistung statt Sollwert), `blocked` zeigt eine Sperre.
 */
export function HelperControl({ id, label, confirm, blocked, tone }: { id: string; label?: string; confirm?: Confirm; blocked?: string; tone?: "sun" | "heat" | "water" | "car" | "battery" }) {
  const entity = useEntityById(id);
  const { callService } = useHass();
  const fb = useConfirm<Wert>();
  if (!entity) return null;
  const domain = id.split(".")[0];
  const a = entity.attributes;
  const title = label ?? name(entity);
  const dead = unavailable(entity);
  const shown = fb.sending ? fb.value : undefined;
  // Helfer bestätigt Home Assistant sofort, echte Geräte (number, switch, select) brauchen länger
  const set = (v: Wert, service: string, data: Record<string, unknown>) => {
    const c = confirm?.(v) ?? { check: (e: HassEntities) => reached(e[id], v), ms: domain.startsWith("input_") ? WAIT.schalter : WAIT.thermostat };
    return fb.send(v, c.check, c.ms, domain, service, { entity_id: id, ...data });
  };

  let control: ReactNode = <span className="muted">{fmtState(entity)}</span>;
  let wide = false;
  if (domain === "input_boolean" || domain === "switch") {
    control = <Toggle on={typeof shown === "boolean" ? shown : entity.state === "on"} busy={fb.sending} disabled={dead} label={title} onChange={(v) => set(v, v ? "turn_on" : "turn_off", {})} />;
  } else if (domain === "input_number" || domain === "number") {
    const min = Number(a.min ?? 0);
    const max = Number(a.max ?? 100);
    const step = Number(a.step ?? 1) || 1;
    const unit = a.unit_of_measurement ? ` ${a.unit_of_measurement}` : "";
    const few = (max - min) / step <= 4;
    wide = !few;
    control = few ? (
      <Segments
        label={title}
        disabled={dead}
        value={String(typeof shown === "number" ? shown : Number(entity.state))}
        options={Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => String(roundStep(min + i * step, step))).map((v) => ({ value: v, label: `${fmtNum(Number(v), step < 1 ? 1 : 0)}${unit}` }))}
        onChange={(v) => set(Number(v), "set_value", { value: Number(v) })}
      />
    ) : (
      <Slider
        label={title}
        tone={tone}
        value={typeof shown === "number" ? shown : dead ? NaN : Number(entity.state)}
        disabled={dead}
        min={min}
        max={max}
        step={step}
        format={(v) => `${fmtNum(v, step < 1 ? 1 : 0)}${unit}`}
        onCommit={(v) => set(v, "set_value", { value: v })}
      />
    );
  } else if (domain === "input_select" || domain === "select") {
    const options = (a.options as string[] | undefined) ?? [];
    wide = true;
    const value = typeof shown === "string" ? shown : entity.state;
    const pick = (o: string) => void set(o, "select_option", { option: o });
    control =
      options.length <= 4 && options.join("").length <= 40 ? (
        <Segments label={title} disabled={dead} value={value} options={options.map((o) => ({ value: o, label: o }))} onChange={pick} />
      ) : (
        <select className="input" aria-label={title} disabled={dead} value={value} onChange={(e) => pick(e.target.value)}>
          {!options.includes(value) && <option value={value}>{fmtState(entity)}</option>}
          {options.map((o) => <option key={o}>{o}</option>)}
        </select>
      );
  } else if (domain === "input_datetime" && a.has_time && !a.has_date) {
    control = <TimeInput label={title} disabled={dead} value={typeof shown === "string" ? shown : dead ? "" : entity.state.slice(0, 5)} onCommit={(v) => fb.send(v, (e) => e[id]?.state.slice(0, 5) === v, WAIT.schalter, "input_datetime", "set_datetime", { entity_id: id, time: `${v}:00` })} />;
  } else if (domain === "script" || domain === "input_button" || domain === "button") {
    control = (
      <button type="button" className="btn small" disabled={dead} onClick={() => callService(domain, domain === "script" ? "turn_on" : "press", { entity_id: id }).catch(() => undefined)}>
        <Play size={14} /> Start
      </button>
    );
  }

  return (
    <div className={`helper ${wide ? "wide" : ""}`}>
      <span className="helper-label">
        <span>{title}</span> <Fb fb={fb} blocked={blocked} entity={id} />
      </span>
      {control}
    </div>
  );
}

/* -------------------------------------------------------------- Geräte ---- */

export function iconFor(e: HassEntity): LucideIcon {
  const d = e.entity_id.split(".")[0];
  const dc = String(e.attributes.device_class ?? "");
  if (d === "light") return Lightbulb;
  if (d === "switch") return dc === "outlet" || /steckdose|plug|maschine/i.test(e.entity_id) ? Plug : Power;
  if (d === "cover") return Blinds;
  if (d === "climate") return Thermometer;
  if (d === "fan") return Fan;
  if (d === "lock") return Lock;
  if (d === "media_player") return Tv;
  if (dc === "temperature") return Thermometer;
  if (dc === "humidity") return Droplet;
  if (dc === "moisture") return Droplets;
  if (dc === "door" || dc === "garage_door") return DoorOpen;
  if (dc === "window" || dc === "opening") return AppWindow;
  if (dc === "power" || dc === "energy" || dc === "current" || dc === "voltage") return Gauge;
  if (dc === "battery") return Battery;
  if (dc === "motion" || dc === "occupancy" || dc === "presence") return Eye;
  if (d === "input_boolean") return ToggleRight;
  return CircleGauge;
}

export const isOn = (e: HassEntity) => ["on", "open", "opening", "heat", "auto", "cool", "heat_cool", "unlocked", "playing"].includes(e.state);
export const canToggle = (id: string) => ["light", "switch", "input_boolean", "fan"].includes(id.split(".")[0]);
export const isDimmable = (e: HassEntity) => e.entity_id.startsWith("light.") && ((e.attributes.supported_color_modes as string[] | undefined) ?? []).some((m) => m !== "onoff");
export const brightnessOf = (e?: HassEntity) => (e?.attributes.brightness == null ? undefined : Math.max(1, Math.round((Number(e.attributes.brightness) / 255) * 100)));

export function useToggle(id: string) {
  const e = useEntityById(id);
  const fb = useConfirm<boolean>();
  const on = fb.sending ? !!fb.value : e?.state === "on";
  const toggle = (v = !on) => fb.send(v, (s) => s[id]?.state === (v ? "on" : "off"), WAIT.schalter, id.split(".")[0], v ? "turn_on" : "turn_off", { entity_id: id });
  return { on, toggle, fb };
}

function tileState(e: HassEntity): string {
  const d = e.entity_id.split(".")[0];
  if (unavailable(e)) return fmtState(e);
  if (d === "light" && e.state === "on") {
    const b = brightnessOf(e);
    return b === undefined ? "An" : `An · ${b} %`;
  }
  if (d === "cover") {
    const p = e.attributes.current_position;
    return p == null || p === 0 || p === 100 ? fmtState(e) : `${p} % offen`;
  }
  if (d === "climate") {
    const cur = e.attributes.current_temperature;
    return `${cur == null ? fmtState(e) : `${fmtNum(Number(cur), 1)}°`}${e.state === "off" ? " · Aus" : ` · Soll ${fmtTargetShort(e.attributes)}`}`;
  }
  return fmtState(e);
}

/** Seitliches Wischen über eine Kachel verstellt Helligkeit oder Öffnung. Senkrecht bleibt Scrollen. */
function useSwipeLevel(id: string, entity: HassEntity | undefined, toggle: (v?: boolean) => void) {
  const fb = useConfirm<number>();
  const cover = id.startsWith("cover.");
  const can = !!entity && !unavailable(entity) && (isDimmable(entity) || (cover && entity.attributes.current_position != null));
  const now = !entity ? 0 : cover ? Number(entity.attributes.current_position ?? 0) : entity.state === "on" ? (brightnessOf(entity) ?? 100) : 0;
  const start = useRef<{ x: number; from: number; id: number; active: boolean } | null>(null);
  const swiped = useRef(false);
  const [local, setLocal] = useState<number>();
  const level = local ?? (fb.sending ? fb.value! : now);
  const down = (e: PointerEvent) => {
    swiped.current = false;
    if (e.button === 0) start.current = { x: e.clientX, from: level, id: e.pointerId, active: false };
  };
  const move = (e: PointerEvent<HTMLElement>) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x;
    if (!s.active) {
      if (Math.abs(dx) < 10) return;
      s.active = swiped.current = true;
      s.x = e.clientX;
      e.currentTarget.setPointerCapture(e.pointerId);
      haptic();
      return setLocal(s.from);
    }
    const grid = cover ? 5 : 1;
    setLocal(Math.max(0, Math.min(100, Math.round((s.from + (dx / e.currentTarget.clientWidth) * 100) / grid) * grid)));
  };
  const up = () => {
    const s = start.current;
    start.current = null;
    if (!s?.active || local === undefined) return;
    setLocal(undefined);
    if (local === s.from) return;
    haptic("success");
    tipDone("wischen");
    const near = (x: unknown, tol: number) => x != null && Math.abs(Number(x) - local) <= tol;
    if (cover) void fb.send(local, (e) => near(e[id]?.attributes.current_position, 4), WAIT.wallbox, "cover", "set_cover_position", { entity_id: id, position: local });
    else if (local === 0) toggle(false);
    else void fb.send(local, (e) => e[id]?.state === "on" && near(brightnessOf(e[id]), 2), WAIT.schalter, "light", "turn_on", { entity_id: id, brightness_pct: local });
  };
  const cancel = () => {
    start.current = null;
    setLocal(undefined);
  };
  // Nach dem Wischen folgt noch ein „click“ – der soll weder öffnen noch schalten
  const onClickCapture = (e: MouseEvent) => {
    if (!swiped.current) return;
    swiped.current = false;
    e.stopPropagation();
    e.preventDefault();
  };
  return { can, level, fb, dragging: local !== undefined, cover, handlers: can ? { onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: cancel, onClickCapture } : {} };
}

/** Kachel: Antippen öffnet die Details, der Knopf links schaltet direkt, Wischen dimmt */
export function EntityTile({ id }: { id: string }) {
  const entity = useEntityById(id);
  const { on, toggle, fb } = useToggle(id);
  const swipe = useSwipeLevel(id, entity, toggle);
  if (!entity) return null;
  const Icon = iconFor(entity);
  const dead = unavailable(entity);
  const active = canToggle(id) ? on : isOn(entity);
  const domain = id.split(".")[0];
  return (
    <article className={`tile ${active ? "on" : ""} ${dead ? "dead" : ""} ${swipe.can ? "dims" : ""} ${swipe.dragging ? "swiping" : ""}`} data-domain={domain} {...swipe.handlers}>
      {swipe.can && <span className="tile-level" aria-hidden="true"><i style={{ transform: `scaleX(${swipe.level / 100})` }} /></span>}
      {canToggle(id) ? (
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={`${name(entity)} ${on ? "ausschalten" : "einschalten"}`}
          className={`tile-icon ${fb.sending ? "sending" : ""}`}
          disabled={dead}
          onClick={() => {
            haptic();
            toggle();
          }}
        >
          <Icon size={20} />
        </button>
      ) : (
        <span className="tile-icon"><Icon size={20} /></span>
      )}
      <button type="button" className="tile-open" onClick={() => openEntity(id)}>
        <span className="tile-name">{name(entity)}</span>
        <span className="tile-state">{swipe.dragging ? (swipe.cover ? `${swipe.level} % offen` : swipe.level ? `${swipe.level} %` : "Aus") : swipe.fb.timedOut ? <span className="fb bad">keine Rückmeldung</span> : fb.sending ? (fb.value ? "wird eingeschaltet …" : "wird ausgeschaltet …") : fb.timedOut ? <span className="fb bad">keine Rückmeldung</span> : tileState(entity)}</span>
      </button>
    </article>
  );
}

/** Licht-, Rollladen- und Lüfterregler im Detailblatt */
export function DevicePanel({ id }: { id: string }) {
  const { callService } = useHass();
  const e = useEntityById(id);
  const { on, toggle, fb } = useToggle(id);
  const level = useConfirm<number>();
  const warm = useConfirm<number>();
  if (!e) return null;
  const d = id.split(".")[0];
  const a = e.attributes;
  const dead = unavailable(e);
  const call = (service: string, data = {}) => {
    haptic();
    callService(d, service, { entity_id: id, ...data }).catch(() => undefined);
  };
  const near = (x: unknown, v: number, tol: number) => x != null && Math.abs(Number(x) - v) <= tol;

  if (d === "light" || d === "switch" || d === "input_boolean" || d === "fan") {
    const minK = Number(a.min_color_temp_kelvin ?? 2200), maxK = Number(a.max_color_temp_kelvin ?? 6500);
    const hasTemp = ((a.supported_color_modes as string[] | undefined) ?? []).includes("color_temp");
    return (
      <div className="panel">
        <div className="helper">
          <span className="helper-label"><span>{on ? "Eingeschaltet" : "Ausgeschaltet"}</span> <Fb fb={fb} entity={id} /></span>
          <Toggle on={on} busy={fb.sending} disabled={dead} label={name(e)} onChange={toggle} />
        </div>
        {isDimmable(e) && (
          <div className="helper wide">
            <span className="helper-label"><span>Helligkeit</span> <Fb fb={level} entity={id} /></span>
            <Slider
              label="Helligkeit"
              tone="sun"
              value={level.sending ? level.value! : e.state === "on" ? (brightnessOf(e) ?? 100) : 0}
              min={0}
              max={100}
              step={1}
              disabled={dead}
              format={(v) => `${v} %`}
              // Lampen runden die Helligkeit auf 0–255 – ±2 % gilt als angekommen
              onCommit={(v) =>
                v === 0
                  ? toggle(false)
                  : level.send(v, (s) => s[id]?.state === "on" && near(brightnessOf(s[id]), v, 2), WAIT.schalter, "light", "turn_on", { entity_id: id, brightness_pct: v })
              }
            />
          </div>
        )}
        {hasTemp && e.state === "on" && (
          <div className="helper wide">
            <span className="helper-label"><span>Lichtfarbe</span> <Fb fb={warm} entity={id} /></span>
            <Slider
              label="Lichtfarbe"
              tone="warm"
              value={warm.sending ? warm.value! : Number(a.color_temp_kelvin ?? minK)}
              min={minK}
              max={maxK}
              step={50}
              disabled={dead}
              format={(v) => (v < 3000 ? "Warm" : v < 4500 ? "Neutral" : "Kalt")}
              onCommit={(v) => warm.send(v, (s) => near(s[id]?.attributes.color_temp_kelvin, v, 120), WAIT.schalter, "light", "turn_on", { entity_id: id, color_temp_kelvin: v })}
            />
          </div>
        )}
        {d === "fan" && a.percentage != null && (
          <div className="helper wide">
            <span className="helper-label"><span>Stufe</span></span>
            <Slider label="Stufe" value={level.sending ? level.value! : Number(a.percentage)} min={0} max={100} step={Number(a.percentage_step ?? 1) || 1} disabled={dead} format={(v) => `${Math.round(v)} %`} onCommit={(v) => level.send(v, (s) => near(s[id]?.attributes.percentage, v, 2), WAIT.schalter, "fan", "set_percentage", { entity_id: id, percentage: v })} />
          </div>
        )}
      </div>
    );
  }
  if (d === "cover")
    return (
      <div className="panel">
        <div className="btn-row even">
          <button type="button" className="btn" disabled={dead || a.current_position === 100} onClick={() => call("open_cover")}>Auf</button>
          <button type="button" className="btn" disabled={dead} onClick={() => call("stop_cover")}>Stopp</button>
          <button type="button" className="btn" disabled={dead || a.current_position === 0} onClick={() => call("close_cover")}>Zu</button>
        </div>
        {a.current_position != null && (
          <div className="helper wide">
            <span className="helper-label"><span>Öffnung</span> <Fb fb={level} entity={id} /></span>
            {/* Rollläden fahren bis zu einer Minute */}
            <Slider label="Öffnung" value={level.sending ? level.value! : Number(a.current_position)} min={0} max={100} step={5} disabled={dead} format={(v) => `${v} %`} onCommit={(v) => level.send(v, (s) => near(s[id]?.attributes.current_position, v, 4), WAIT.wallbox, "cover", "set_cover_position", { entity_id: id, position: v })} />
          </div>
        )}
      </div>
    );
  if (d === "lock")
    return (
      <div className="btn-row even">
        <button type="button" className="btn" disabled={dead || e.state === "locked"} onClick={() => call("lock")}>Verriegeln</button>
        <button type="button" className="btn" disabled={dead || e.state === "unlocked"} onClick={() => call("unlock")}>Aufschließen</button>
      </div>
    );
  return null;
}

/** Wie viele Lichter in dieser Liste sind an? */
export const useLightsOn = (ids: string[]) => useStates((s) => ids.filter((id) => id.startsWith("light.") && s[id]?.state === "on"));

/** Lichter eines Raums aus, mit „Rückgängig“ und der Helligkeit von vorher */
export function LightsOff({ ids, className = "small" }: { ids: string[]; className?: string }) {
  const { callService, notify } = useHass();
  const lights = useLightsOn(ids);
  if (!lights.length) return null;
  const off = async () => {
    haptic();
    const before = lights.map((id) => [id, store.states[id]?.attributes.brightness] as const);
    try {
      await callService("light", "turn_off", { entity_id: lights });
    } catch {
      return; // den Fehler meldet callService
    }
    notify(lights.length === 1 ? "Licht aus" : `${lights.length} Lichter aus`, "ok", {
      label: "Rückgängig",
      run: () => {
        for (const [entity_id, brightness] of before) callService("light", "turn_on", { entity_id, ...(typeof brightness === "number" ? { brightness } : {}) }).catch(() => undefined);
      },
    });
  };
  return <button type="button" className={`btn ${className}`} onClick={off}><LightbulbOff size={className ? 14 : 18} /> {lights.length === 1 ? "Licht aus" : `${lights.length} Lichter aus`}</button>;
}

/** Aktueller Zustand einer Entität als Text – zeichnet nur sich selbst neu */
export function LiveState({ id }: { id: string }) {
  return <>{useStates((s) => (s[id] ? fmtState(s[id]) : "–"))}</>;
}

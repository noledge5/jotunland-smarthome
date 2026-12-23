import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import type { HassEntities } from "home-assistant-js-websocket";
import { BatteryCharging, Car, Droplets, Pause, Play, RotateCcw, Sun, X, type LucideIcon } from "lucide-react";
import { useHass } from "../ha/HassContext";
import { store } from "../ha/store";
import { balance, QUIET_W } from "../energy";
import { fmtPower } from "../format";
import { fmtClock, fmtDay } from "../history";
import { LAPSE_STEP, LAPSE_STEPS, lapseStart, loadPast, readIds, statesAt, type Moment, type Past } from "../lapse";
import { skyAt } from "../scene";
import { still, useOnScreen } from "./motion";
import { haptic, type Tone } from "./ui";

/** Millisekunden je Schritt: Die Nacht vergeht schneller als der Tag */
const DAY = 150, NIGHT = 75;

/** Fläche unter der Kurve, ein Schritt breit je Einheit und 100 hoch */
function areaOf(values: number[]): string {
  const top = Math.max(...values, 500); // ein paar Watt im Winter sind kein Berg
  return `M0 100${values.map((v, i) => `L${i} ${(100 - (v / top) * 92).toFixed(1)}`).join("")}L${values.length - 1} 100Z`;
}

/**
 * Die letzten 24 Stunden im Hausbild: abspielen oder mit dem Finger durch den Tag fahren.
 * `read` sagt, welche Werte das Bild braucht; `show` bekommt den Augenblick, am Ende keinen – dann gilt wieder jetzt.
 */
export function Timelapse({ read, show, onClose }: { read: (s: HassEntities) => unknown; show: (m?: Moment) => void; onClose: () => void }) {
  const { ws, mapping } = useHass();
  const [from] = useState(() => lapseStart(Date.now()));
  const [past, setPast] = useState<Past>(), [error, setError] = useState<string>();
  const [i, setI] = useState(() => (still() ? LAPSE_STEPS : 0)), [playing, setPlaying] = useState(() => !still());
  const [box, seen] = useOnScreen<HTMLDivElement>();
  const track = useRef<HTMLDivElement>(null), drag = useRef<{ x: number; id: number; active: boolean }>(undefined);
  const end = i >= LAPSE_STEPS, at = from + i * LAPSE_STEP;

  useEffect(() => {
    let gone = false;
    loadPast(ws, readIds(store.states, read), from).then((p) => !gone && setPast(p), (e) => !gone && setError((e as { message?: string })?.message ?? "Verlauf nicht lesbar"));
    return () => void (gone = true);
  }, [ws, from]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Sonnenleistung und Nacht je Schritt */
  const day = useMemo(() => {
    if (!past) return undefined;
    const steps = Array.from({ length: LAPSE_STEPS + 1 }, (_, k) => from + k * LAPSE_STEP), sun = store.states["sun.sun"];
    const night = steps.map((t) => skyAt(t, sun).phase === "night");
    const nights: [number, number][] = [];
    night.forEach((x, k) => x && (night[k - 1] ? (nights[nights.length - 1][1] = k) : nights.push([k, k])));
    return { night, nights, area: areaOf(steps.map((t) => Math.max(0, balance(statesAt(store.states, past, t), mapping).pv ?? 0))) };
  }, [past, from, mapping]);

  const states = useMemo(() => (past && !end ? statesAt(store.states, past, at) : undefined), [past, end, at]);
  useEffect(() => show(states && { at, states }), [states]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!day || !playing || !seen) return;
    if (end) return setPlaying(false);
    const t = window.setTimeout(() => setI(i + 1), day.night[i] ? NIGHT : DAY);
    return () => window.clearTimeout(t);
  }, [day, playing, seen, end, i]);
  // void: Neuere Browser geben hier ein Promise zurück, das React für das Aufräumen hielte
  useEffect(() => void box.current!.scrollIntoView({ block: "nearest", behavior: still() ? "auto" : "smooth" }), [box]);

  const toggle = () => {
    haptic();
    if (end) setI(0);
    setPlaying(!playing || end);
  };
  const to = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    setPlaying(false);
    setI(Math.round(Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * LAPSE_STEPS));
  };
  // Senkrecht wischen scrollt weiter die Seite, erst waagerecht fährt der Finger durch den Tag
  const down = (e: PointerEvent) => {
    if (!day || e.button > 0) return;
    drag.current = { x: e.clientX, id: e.pointerId, active: e.pointerType === "mouse" };
    if (!drag.current.active) return;
    track.current!.setPointerCapture(e.pointerId);
    to(e.clientX);
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (!d.active) {
      if (Math.abs(e.clientX - d.x) < 6) return;
      d.active = true;
      track.current!.setPointerCapture(e.pointerId);
    }
    to(e.clientX);
  };
  const up = (e: PointerEvent) => {
    if (drag.current?.id !== e.pointerId) return;
    drag.current = undefined;
    to(e.clientX);
  };
  const key = (e: KeyboardEvent) => {
    const by = ({ ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 6, PageDown: -6, Home: -LAPSE_STEPS, End: LAPSE_STEPS } as Record<string, number>)[e.key];
    if (!by || !day) return;
    e.preventDefault();
    setPlaying(false);
    setI((n) => Math.min(LAPSE_STEPS, Math.max(0, n + by)));
  };

  const n = states && balance(states, mapping);
  const busy = (w: number | undefined, label: string, Icon: LucideIcon, tone: Tone) => ((w ?? 0) >= QUIET_W ? [{ label, Icon, tone, text: fmtPower(w) }] : []);
  const facts = n && [
    ...busy(n.pv, "Sonne", Sun, "sun"),
    ...(n.batterySoc === undefined ? [] : [{ label: "Batterie", Icon: BatteryCharging, tone: "battery" as Tone, text: `${Math.round(n.batterySoc)} %` }]),
    ...busy(n.wallbox, "Auto", Car, "car"), ...busy(n.acthor, "Warmwasser", Droplets, "water"),
  ];
  const time = end ? "Jetzt" : `${fmtDay(at)}, ${fmtClock(at)} Uhr`;
  return (
    <div ref={box} className="lapse" role="group" aria-label="Die letzten 24 Stunden">
      <div className="lapse-head">
        <button type="button" className="btn primary round-btn" autoFocus disabled={!day} aria-label={end ? "Noch einmal abspielen" : playing ? "Anhalten" : "Abspielen"} onClick={toggle}>
          {end ? <RotateCcw size={20} /> : playing ? <Pause size={20} /> : <Play size={20} />}
        </button>
        <p>
          <b>{day ? time : error ? "Verlauf nicht lesbar" : "Lädt den Verlauf …"}</b>
          <small>{error ?? (facts ? facts.map(({ label, Icon, tone, text }) => <span key={label} data-tone={tone} title={label}><Icon size={14} /> {text}</span>) : day && "Ziehe durch den Tag")}</small>
        </p>
        <button type="button" className="icon-btn" aria-label="Zeitraffer beenden" onClick={onClose}><X size={20} /></button>
      </div>
      {!error && (
        <div
          ref={track} className={`lapse-track ${day ? "" : "skeleton"}`} role="slider" tabIndex={day ? 0 : -1}
          aria-label="Zeitpunkt" aria-valuemin={0} aria-valuemax={LAPSE_STEPS} aria-valuenow={i} aria-valuetext={[time, ...(facts ?? []).map((f) => `${f.label} ${f.text}`)].join(", ")} aria-disabled={!day || undefined}
          style={{ "--p": i / LAPSE_STEPS } as CSSProperties} data-playing={playing || undefined}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => (drag.current = undefined)} onKeyDown={key}
        >
          {day && (
            <>
              <svg viewBox={`0 0 ${LAPSE_STEPS} 100`} preserveAspectRatio="none" aria-hidden="true">
                {day.nights.map(([a, b]) => <rect key={a} x={a - 0.5} width={b - a + 1} height={100} />)}
                <path d={day.area} />
              </svg>
              <svg className="done" viewBox={`0 0 ${LAPSE_STEPS} 100`} preserveAspectRatio="none" aria-hidden="true"><path d={day.area} /></svg>
              <i className="lapse-line" />
              {day.night.map((_, k) => {
                const d = new Date(from + k * LAPSE_STEP), p = k / LAPSE_STEPS;
                return d.getMinutes() === 0 && d.getHours() % 6 === 0 && p > 0.03 && p < 0.97 ? <span key={k} style={{ left: `${p * 100}%` }}>{d.getHours()} Uhr</span> : null;
              })}
            </>
          )}
        </div>
      )}
    </div>
  );
}

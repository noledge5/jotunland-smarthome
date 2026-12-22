import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { fmtTemp } from "../format";
import { haptic, Roll } from "./ui";

const START = 135, SWEEP = 270, R = 104, C = 120;
const point = (p: number, r = R) => {
  const a = ((START + p * SWEEP) * Math.PI) / 180;
  return [C + r * Math.cos(a), C + r * Math.sin(a)];
};
const arc = (() => {
  const [x0, y0] = point(0), [x1, y1] = point(1);
  return `M${x0.toFixed(1)} ${y0.toFixed(1)} A${R} ${R} 0 1 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
})();

/**
 * Drehregler für die Solltemperatur. Greifen lässt sich mit dem Finger nur der Knopf,
 * damit beim Scrollen über den Ring nichts verstellt wird; mit der Maus der ganze Ring.
 */
export function Dial({ value, current, min, max, step, heating, locked, text, sending, onCommit, children }: {
  value?: number;
  current?: number;
  min: number;
  max: number;
  step: number;
  heating?: boolean;
  locked?: boolean;
  /** Text in der Mitte, wenn gerade nicht gezogen wird */
  text: string;
  sending?: boolean;
  onCommit: (v: number) => void;
  children?: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<number>();
  const last = useRef(0);
  const lo = Math.min(Math.max(min, 5), value ?? 5), hi = Math.max(Math.min(max, 30), value ?? 30);
  const part = (v: number) => Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
  const shown = drag ?? value;
  const p = shown === undefined ? 0 : part(shown);
  const snap = (x: number) => Math.min(hi, Math.max(lo, Number((Math.round((lo + x * (hi - lo)) / step) * step).toFixed(2))));

  const at = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect(), k = r.width / 240;
    const a = (Math.atan2(e.clientY - r.top - C * k, e.clientX - r.left - C * k) * 180) / Math.PI;
    const rel = (a - START + 720) % 360;
    return rel > SWEEP ? (rel > SWEEP + (360 - SWEEP) / 2 ? 0 : 1) : rel / SWEEP;
  };
  const down = (e: PointerEvent, ring?: boolean) => {
    if (locked || e.button > 0 || (ring && e.pointerType !== "mouse")) return;
    box.current!.setPointerCapture(e.pointerId);
    last.current = ring ? at(e) : p;
    setDrag(ring ? snap(last.current) : value);
  };
  const move = (e: PointerEvent) => {
    if (drag === undefined) return;
    const x = at(e);
    if (Math.abs(x - last.current) > 0.5) return; // nicht über die Lücke unten von kalt nach heiß springen
    last.current = x;
    const v = snap(x);
    if (v === drag) return;
    haptic();
    setDrag(v);
  };
  const up = () => {
    if (drag === undefined) return;
    setDrag(undefined);
    if (drag !== value) onCommit(drag);
  };
  const key = (e: KeyboardEvent) => {
    if (locked || value === undefined) return;
    const d = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step, PageUp: 1, PageDown: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    onCommit(Math.min(hi, Math.max(lo, Number((value + d).toFixed(2)))));
  };

  const [tx, ty] = point(p), now = current === undefined ? undefined : point(part(current), R);
  return (
    <div
      ref={box}
      className={`dial ${heating ? "heating" : ""} ${drag !== undefined ? "active" : ""} ${locked ? "locked" : ""}`}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => setDrag(undefined)}
    >
      <svg viewBox="0 0 240 212" aria-hidden="true">
        <path className="dial-track" d={arc} />
        {!locked && <path className="dial-fill" d={arc} pathLength={1} style={{ strokeDashoffset: 1 - p }} />}
        {now && <circle className="dial-now" cx={now[0]} cy={now[1]} r="4" />}
        <path className="dial-hit" d={arc} onPointerDown={(e) => down(e, true)} />
      </svg>
      {!locked && (
        <span
          className="dial-thumb"
          role="slider"
          tabIndex={0}
          aria-label="Solltemperatur"
          aria-valuemin={lo}
          aria-valuemax={hi}
          aria-valuenow={shown}
          aria-valuetext={fmtTemp(shown)}
          style={{ left: `${(tx / 240) * 100}%`, top: `${(ty / 212) * 100}%` } as CSSProperties}
          onPointerDown={(e) => down(e)}
          onKeyDown={key}
        />
      )}
      <div className="dial-mid">
        <small>Soll</small>
        <b className={sending ? "sending" : ""}>{drag === undefined ? <Roll text={text} /> : fmtTemp(drag)}</b>
        <span>{current === undefined ? "\u00a0" : `gemessen ${fmtTemp(current)}`}</span>
      </div>
      <div className="dial-foot">{children}</div>
    </div>
  );
}

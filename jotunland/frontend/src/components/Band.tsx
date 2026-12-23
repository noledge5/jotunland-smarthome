import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { useMinute } from "./feedback";
import { haptic } from "./ui";

const DAY = 1440, STEP = 15, GAP = 30;
export const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const clock = (m: number) => `${String(Math.floor((m % DAY) / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
/** Zeitraum als Stücke auf dem Band; über Mitternacht sind es zwei. Gleiche Zeiten heißen: ganzer Tag. */
export const pieces = (from: number, to: number): [number, number][] => (from < to ? [[from, to]] : [[0, to], [from, DAY]].filter(([a, b]) => b > a) as [number, number][]);

export type Edge = "start" | "ende";
const EDGES = ["start", "ende"] as const;

/** Ein Tag als Band: Zeitraum zwischen zwei Griffen, die man zieht. onChange kommt erst beim Loslassen. */
export function Band({ start, ende, onChange, labels, now: today, inside, outside, sending }: {
  start: string;
  ende: string;
  onChange: (edge: Edge, time: string) => void;
  labels: Record<Edge, string>;
  /** Strich für jetzt */
  now?: boolean;
  /** Beschriftung im längsten Stück innerhalb und außerhalb des Zeitraums */
  inside?: ReactNode;
  outside?: ReactNode;
  sending?: Record<Edge, boolean>;
}) {
  useMinute();
  const box = useRef<HTMLDivElement>(null);
  const grab = useRef<{ edge: Edge; x: number; from: number; id: number; active: boolean } | null>(null);
  const [drag, setDrag] = useState<{ edge: Edge; at: number }>();
  const value = (e: Edge) => {
    const m = drag?.edge === e ? drag.at : minutesOf(e === "start" ? start : ende);
    return e === "ende" && m === 0 ? DAY : m;
  };
  const v = { start: value("start"), ende: value("ende") };
  const limit = (edge: Edge, m: number) => {
    const next = Math.max(0, Math.min(DAY, Math.round(m / STEP) * STEP));
    const other = v[edge === "start" ? "ende" : "start"];
    return Math.abs(next - other) < GAP ? v[edge] : next;
  };
  const commit = (edge: Edge, m: number) => {
    const t = clock(m);
    if (t === (edge === "start" ? start : ende).slice(0, 5)) return;
    haptic();
    onChange(edge, t);
  };
  const down = (e: PointerEvent, edge: Edge) => {
    if (e.button > 0) return;
    grab.current = { edge, x: e.clientX, from: v[edge], id: e.pointerId, active: false };
  };
  const move = (e: PointerEvent) => {
    const g = grab.current;
    if (!g || g.id !== e.pointerId) return;
    if (!g.active) {
      if (Math.abs(e.clientX - g.x) < 5) return;
      g.active = true;
      box.current!.setPointerCapture(e.pointerId);
    }
    const at = limit(g.edge, g.from + ((e.clientX - g.x) / box.current!.clientWidth) * DAY);
    if (drag?.at !== at) {
      if (drag) haptic();
      setDrag({ edge: g.edge, at });
    }
  };
  const up = () => {
    if (grab.current?.active && drag) commit(drag.edge, drag.at);
    grab.current = null;
    setDrag(undefined);
  };
  const key = (e: KeyboardEvent, edge: Edge) => {
    const d = { ArrowRight: STEP, ArrowUp: STEP, ArrowLeft: -STEP, ArrowDown: -STEP }[e.key];
    if (!d) return;
    e.preventDefault();
    commit(edge, limit(edge, v[edge] + d));
  };
  const pct = (m: number) => `${(m / DAY) * 100}%`;
  const longest = (l: [number, number][]) => l.reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a));
  const list = pieces(v.start, v.ende), widest = longest(list);
  const free = longest(v.start < v.ende ? [[0, v.start], [v.ende, DAY]] : [[v.ende, v.start]]);
  const now = new Date();
  return (
    <>
      <div ref={box} className={`day-band ${drag ? "active" : ""}`} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { grab.current = null; setDrag(undefined); }}>
        <div className="day-rail">
          {list.map(([a, b], i) => <span key={i} className="day-warm" style={{ left: pct(a), width: pct(b - a) }}>{b - a >= 240 && a === widest[0] && inside}</span>)}
          {outside && free[1] - free[0] >= 300 && <span className="day-cool" style={{ left: pct(free[0]), width: pct(free[1] - free[0]) }}>{outside}</span>}
          {today && <i className="day-now" style={{ left: pct(now.getHours() * 60 + now.getMinutes()) }} />}
        </div>
        {EDGES.map((edge) => (
          <span
            key={edge}
            className={`day-grip ${sending?.[edge] ? "sending" : ""}`}
            role="slider"
            tabIndex={0}
            aria-label={labels[edge]}
            aria-valuemin={0}
            aria-valuemax={DAY}
            aria-valuenow={v[edge]}
            aria-valuetext={`${clock(v[edge])} Uhr`}
            style={{ left: pct(v[edge]) } as CSSProperties}
            onPointerDown={(e) => down(e, edge)}
            onKeyDown={(e) => key(e, edge)}
          >
            {drag?.edge === edge && <output>{clock(v[edge])}</output>}
          </span>
        ))}
      </div>
      <div className="day-scale" aria-hidden="true">{[0, 6, 12, 18, 24].map((h) => <span key={h}>{h}</span>)}</div>
    </>
  );
}

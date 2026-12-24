import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { ChevronsUpDown } from "lucide-react";
import { nameOf, type NumberTest } from "../automation";
import { store } from "../ha/store";
import { addDays, type Sample } from "../history";
import { fmtNum, fmtTick, fmtUnit, isEuroPrice } from "../format";
import { PAST_DAYS, usePast } from "../past";
import { seriesOf, simulate } from "../simulate";
import { niceTicks, useWidth } from "./charts";
import { haptic, Skeleton } from "./ui";

const H = 168, PAD = { l: 36, r: 34, t: 14, b: 22 };
const STEPS = [0.005, 0.01, 0.05, 0.1, 0.5, 1, 5, 10, 50, 100, 500, 1000, 5000];
/** Feinste Stufe, die beim Ziehen noch zu treffen ist und zur Einheit passt */
export const stepFor = (span: number, unit: string) => STEPS.find((s) => s >= Math.max(span / 70, unit === "°C" ? 0.5 : unit === "%" ? 1 : unit === "W" ? 10 : isEuroPrice(unit) ? 0.005 : 0.1)) ?? 5000;
const snap = (v: number, step: number) => Number((Math.round(v / step) * step).toFixed(3));
const num = (s: string) => (s.trim() === "" ? NaN : Number(s));

/** Viele Messpunkte auf Pixel verdichten; Höchst- und Tiefstwert bleiben, denn auf die kommt es bei einer Schwelle an */
export function envelope(list: { t: number; v: number }[], from: number, to: number, slots: number): { t: number; v: number }[] {
  if (list.length <= slots * 2) return list;
  const size = (to - from) / slots, out: { t: number; v: number }[] = [];
  let slot = -1, lo = list[0], hi = list[0];
  const flush = () => slot >= 0 && out.push(...(lo === hi ? [lo] : lo.t < hi.t ? [lo, hi] : [hi, lo]));
  for (const p of list) {
    const k = Math.floor((p.t - from) / size);
    if (k !== slot) {
      flush();
      slot = k;
      lo = hi = p;
    } else {
      if (p.v < lo.v) lo = p;
      if (p.v > hi.v) hi = p;
    }
  }
  flush();
  return out;
}

/** Tiefst- und Höchstwert – ohne Spread, das können Zehntausende Werte sein */
const range = (list: Sample[]) =>
  list.reduce<{ lo: number; hi: number } | undefined>((r, x) => {
    const v = num(x.s);
    return Number.isNaN(v) ? r : r ? { lo: Math.min(r.lo, v), hi: Math.max(r.hi, v) } : { lo: v, hi: v };
  }, undefined);

/** Schwelle auf dem Verlauf der letzten Tage: Linie ziehen, und es zählt mit, wie oft sie überschritten worden wäre */
export function Threshold({ x, min, unit, onChange }: { x: NumberTest; /** Dauer eines Auslösers; fehlt bei Bedingungen */ min?: number; unit: string; onChange: (v: number) => void }) {
  const key = seriesOf(x, x.entity);
  const { past, from, error } = usePast([key]);
  const [ref, w] = useWidth<HTMLDivElement>();
  const list = past?.[key];
  const to = useMemo(() => Date.now(), [past]); // eslint-disable-line react-hooks/exhaustive-deps
  const data = useMemo(() => list && range(list), [list]);
  const grab = useRef<{ id: number; lo: number; hi: number } | null>(null);
  const [drag, setDrag] = useState<number>();
  const value = drag ?? x.value, set = Number.isFinite(value);

  // Einmal je Gerät einen Wert vorschlagen, damit die Linie schon irgendwo Sinnvollem steht
  const asked = useRef<string>(undefined);
  useEffect(() => {
    if (!data || asked.current === x.entity) return;
    asked.current = x.entity;
    if (!Number.isFinite(x.value)) onChange(snap(data.lo + (data.hi - data.lo) * (x.op === "above" ? 0.8 : 0.2), stepFor(data.hi - data.lo, unit)));
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const box = useMemo(() => {
    if (!data) return undefined;
    if (grab.current) return { lo: grab.current.lo, hi: grab.current.hi };
    const a = Math.min(data.lo, set ? value : data.lo), b = Math.max(data.hi, set ? value : data.hi);
    const pad = Math.max((b - a) * 0.12, isEuroPrice(unit) ? 0.01 : 1);
    return { lo: a - pad, hi: b + pad };
  }, [data, value, set, unit]);

  const iw = Math.max(1, w - PAD.l - PAD.r), ih = H - PAD.t - PAD.b;
  const px = (t: number) => PAD.l + ((t - from) / (to - from)) * iw;
  const py = (v: number) => PAD.t + (1 - (v - box!.lo) / (box!.hi - box!.lo)) * ih;
  const path = useMemo(() => {
    if (!list || !box || !w) return "";
    let d = "", open = false;
    const flat = list.map((p) => ({ t: p.t, v: num(p.s) }));
    // Lücken (nicht erreichbar) unterbrechen die Linie
    let run: { t: number; v: number }[] = [];
    const draw = () => {
      for (const p of envelope(run, from, to, Math.max(1, Math.floor(iw / 2)))) {
        d += open ? `H${px(p.t).toFixed(1)}V${py(p.v).toFixed(1)}` : `M${px(p.t).toFixed(1)},${py(p.v).toFixed(1)}`;
        open = true;
      }
      run = [];
      open = false;
    };
    for (const p of flat) Number.isNaN(p.v) ? draw() : run.push(p);
    const last = run[run.length - 1];
    if (last) run.push({ t: to, v: last.v });
    draw();
    return d;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, box, w, from, to]);

  const step = data ? stepFor(data.hi - data.lo, unit) : 1;
  const text = (v: number) => fmtUnit(v, unit);
  const shots = useMemo(() => (past && set && min !== undefined ? simulate({ triggers: [{ ...x, more: undefined, value, min }], conditions: [] }, past, from, to) : []), [past, set, min, x, value, from, to]);
  const share = useMemo(() => {
    if (!list || !set || min !== undefined) return undefined;
    let on = 0, all = 0;
    list.forEach((p, i) => {
      const v = num(p.s), d = (list[i + 1]?.t ?? to) - p.t;
      if (Number.isNaN(v)) return;
      all += d;
      if (x.op === "above" ? v > value : v < value) on += d;
    });
    return all ? on / all : undefined;
  }, [list, set, min, x.op, value, to]);

  if (error || (list && !data)) return <p className="hint">{error ? `Verlauf nicht lesbar: ${error}` : "Zu diesem Messwert hat Home Assistant noch nichts aufgezeichnet."}</p>;

  const at = (e: PointerEvent) => {
    const g = grab.current ?? { lo: box!.lo, hi: box!.hi }, r = ref.current!.getBoundingClientRect();
    const p = Math.max(0, Math.min(1, (e.clientY - r.top - PAD.t) / ih));
    return snap(g.hi - p * (g.hi - g.lo), step);
  };
  const move = (e: PointerEvent) => {
    if (grab.current?.id !== e.pointerId) return;
    const v = at(e);
    if (v !== drag) {
      if (drag !== undefined) haptic();
      setDrag(v);
    }
  };
  const drop = (commit: boolean) => {
    if (!grab.current) return;
    grab.current = null;
    if (commit && drag !== undefined) onChange(drag);
    setDrag(undefined);
  };
  const keys = (e: KeyboardEvent) => {
    const d = { ArrowUp: step, ArrowRight: step, ArrowDown: -step, ArrowLeft: -step }[e.key];
    if (!d || !set) return;
    e.preventDefault();
    onChange(snap(value + d, step));
  };
  const days = Array.from({ length: PAST_DAYS }, (_, i) => addDays(from, i));
  const y = box && set ? py(value) : 0;
  const count = shots.length;
  const peak = data && (x.op === "above" ? `höchstens ${text(data.hi)}` : `mindestens ${text(data.lo)}`);
  const always = data && set && (x.op === "above" ? data.lo > value : data.hi < value);
  return (
    <div className="threshold" data-tone="water">
      <div
        ref={ref} className="threshold-chart" style={{ height: H }}
        onClick={(e) => box && !(e.target as Element).closest(".threshold-grip") && onChange(at(e as unknown as PointerEvent))}
      >
        {!box || !w ? <Skeleton h={H} /> : (
          <svg width={w} height={H} aria-hidden="true">
            {niceTicks(box.lo, box.hi, 3).filter((v) => v > box.lo && v < box.hi).map((v) => (
              <g key={v}><line className="grid-line" x1={PAD.l} x2={w - PAD.r} y1={py(v)} y2={py(v)} /><text className="axis" x={PAD.l - 6} y={py(v) + 4} textAnchor="end">{fmtTick(v)}</text></g>
            ))}
            {days.map((t, i) => <text key={t} className="axis" x={(px(t) + px(Math.min(to, addDays(t, 1)))) / 2} y={H - 5} textAnchor="middle">{i === PAST_DAYS - 1 ? (px(to) - px(t) > 34 ? "heute" : "") : new Date(t).toLocaleDateString("de-DE", { weekday: "short" })}</text>)}
            {set && <rect className="threshold-zone" x={PAD.l} width={iw} y={x.op === "above" ? PAD.t : y} height={Math.max(0, x.op === "above" ? y - PAD.t : PAD.t + ih - y)} />}
            <path className="threshold-line" d={path} />
            {set && (
              <>
                <clipPath id="threshold-over"><rect x={0} width={w} y={x.op === "above" ? 0 : y} height={x.op === "above" ? Math.max(0, y) : H} /></clipPath>
                <path className="threshold-line over" d={path} clipPath="url(#threshold-over)" />
                <line className="threshold-mark" x1={PAD.l} x2={w - PAD.r + 4} y1={y} y2={y} />
                {shots.slice(-200).map((s) => <circle key={s.t} className="threshold-shot" cx={px(s.t)} cy={y} r={4} />)}
              </>
            )}
          </svg>
        )}
        {box && set && (
          <span
            className={`threshold-grip ${drag !== undefined ? "active" : ""}`} style={{ top: y }} role="slider" tabIndex={0} aria-label="Schwelle" aria-orientation="vertical"
            aria-valuemin={snap(box.lo, step)} aria-valuemax={snap(box.hi, step)} aria-valuenow={value} aria-valuetext={text(value)}
            onPointerDown={(e) => {
              if (e.button > 0) return;
              grab.current = { id: e.pointerId, lo: box.lo, hi: box.hi };
              e.currentTarget.setPointerCapture(e.pointerId);
              setDrag(value);
            }}
            onPointerMove={move} onPointerUp={() => drop(true)} onPointerCancel={() => drop(false)} onKeyDown={keys}
          >
            <ChevronsUpDown size={16} />
            {drag !== undefined && <output>{text(drag)}</output>}
          </span>
        )}
      </div>
      {past && set && (
        <p className="threshold-count" role="status">
          {min === undefined
            ? share === undefined ? "" : `Galt in den letzten ${PAST_DAYS} Tagen ${share > 0 && share < 0.01 ? "unter 1" : fmtNum(share * 100, 0)} % der Zeit.`
            : count ? <><b>{count}-mal</b> in den letzten {PAST_DAYS} Tagen</>
            : always ? `${nameOf(store.states, x.entity)} lag die ganze Zeit ${x.op === "above" ? "darüber" : "darunter"}.`
            : `Nie in den letzten ${PAST_DAYS} Tagen – ${peak}`}
        </p>
      )}
    </div>
  );
}

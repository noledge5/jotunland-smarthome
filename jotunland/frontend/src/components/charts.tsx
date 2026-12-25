import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { still } from "./motion";

/* Diagramme zeichnen in echter Pixelbreite: Schrift und Linien bleiben auf jedem Gerät gleich groß. */

export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current!;
    setW(el.clientWidth);
    const o = new ResizeObserver(() => setW(el.clientWidth));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Runde Achsenschritte: 1, 2, 2.5, 5 × 10ⁿ */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (!(max > min)) max = min + 1;
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw * 0.999)!;
  const out: number[] = [];
  for (let v = Math.floor(min / step + 1e-9) * step; v < max + step * 0.999; v += step) out.push(Number(v.toFixed(6)));
  return out;
}

export interface Series {
  key: string;
  label: string;
  /** CSS-Farbvariable, z. B. var(--sun) */
  color: string;
  area?: boolean;
  /** Stufen statt schräger Linien (Sollwerte, seltene Meldungen) */
  step?: boolean;
  /** gestrichelt: erwartet statt gemessen */
  dash?: boolean;
  /** gemessen: bleibt kräftig, auch wenn es vorbei ist */
  real?: boolean;
  /** in den hervorgehobenen Zeiten nicht nachziehen */
  quiet?: boolean;
  /** nur Fläche, ohne Linie */
  fill?: boolean;
  points: { t: number; v: number | undefined }[];
}

const PAD = { l: 34, r: 10, t: 22, b: 22 };

/** Zeitverlauf mit Fadenkreuz. Eine gemeinsame Achse für alle Reihen. */
export function TimeChart({ series, from, to, height = 200, format, tick, xTicks, label, zero, max: fixedMax, ticks: tickCount = 4, unit, bands, now, fade }: {
  series: Series[];
  from: number;
  to: number;
  height?: number;
  format: (v: number) => string;
  /** Achsenbeschriftung (kürzer als format) */
  tick: (v: number) => string;
  xTicks: { t: number; label: string }[];
  label: string;
  zero?: boolean;
  max?: number;
  /** ungefähre Zahl der Gitterlinien */
  ticks?: number;
  /** Einheit der Achse, steht einmal oben links */
  unit?: string;
  /** hervorgehobene Zeiten. Rückt eine mit derselben id woanders hin, gleitet sie */
  bands?: { id: number; start: number; end: number }[];
  /** Strich für jetzt; was davor liegt, tritt zurück */
  now?: number;
  /** weitere Zeiten, die zurücktreten */
  fade?: { start: number; end: number }[];
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [at, setAt] = useState<number>();
  const clip = useId();
  const box = useMemo(() => {
    let lo = Infinity, hi = -Infinity;
    for (const s of series) for (const p of s.points) if (p.v !== undefined) (lo = Math.min(lo, p.v)), (hi = Math.max(hi, p.v));
    if (!isFinite(lo)) return null;
    if (zero) lo = Math.min(0, lo);
    // fast konstante Werte nicht zu einem Zickzack aufblasen
    if (!zero && hi - lo < 1) (lo -= 0.5), (hi += 0.5);
    const ticks = niceTicks(lo, fixedMax ?? hi, tickCount);
    return { ticks, lo: ticks[0], hi: ticks[ticks.length - 1] };
  }, [series, zero, fixedMax, tickCount]);
  const iw = Math.max(1, w - PAD.l - PAD.r), ih = height - PAD.t - PAD.b;
  const x = (t: number) => PAD.l + ((t - from) / (to - from)) * iw;
  const y = (v: number) => PAD.t + (1 - (v - box!.lo) / (box!.hi - box!.lo)) * ih;
  const picks = (bands ?? []).map((b) => ({ key: b.id, x: x(b.start), width: Math.max(2, x(b.end) - x(b.start)) }));
  const past = now !== undefined && now > from && now < to ? now : undefined;
  const faded = [...(past === undefined ? [] : [{ start: from, end: past }]), ...(fade ?? []).map((f) => ({ start: Math.max(f.start, past ?? from), end: Math.min(f.end, to) }))].filter((f) => f.end > f.start);

  const paths = useMemo(() => {
    if (!box || !w) return [];
    return series.map((s) => {
      const parts: string[] = [];
      const areas: string[] = [];
      let seg: [number, number][] = [];
      const close = () => {
        if (seg.length) {
          const d = seg.map(([a, b], i) => (i === 0 ? `M${a.toFixed(1)},${b.toFixed(1)}` : s.step ? `H${a.toFixed(1)}V${b.toFixed(1)}` : `L${a.toFixed(1)},${b.toFixed(1)}`)).join("");
          parts.push(seg.length === 1 ? `${d}h0.01` : d);
          const base = y(Math.max(0, box.lo)).toFixed(1);
          areas.push(`${d}V${base}H${seg[0][0].toFixed(1)}Z`);
        }
        seg = [];
      };
      for (const p of s.points) {
        if (p.v === undefined) close(); // Lücke bleibt Lücke
        else seg.push([x(p.t), y(p.v)]);
      }
      close();
      return { line: parts.join(""), area: s.area || s.fill ? areas.join("") : "" };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, box, w, height, from, to]);

  // Fadenkreuz rastet auf dem nächsten Messpunkt ein
  const times = useMemo(() => [...new Set(series.flatMap((s) => s.points.filter((p) => p.v !== undefined).map((p) => p.t)))].sort((a, b) => a - b), [series]);
  const snap = (t: number) => times.reduce((best, c) => (Math.abs(c - t) < Math.abs(best - t) ? c : best), times[0]);
  const move = (e: PointerEvent) => {
    if (!times.length) return;
    const r = ref.current!.getBoundingClientRect();
    setAt(snap(from + ((e.clientX - r.left - PAD.l) / iw) * (to - from)));
  };
  const key = (e: KeyboardEvent) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d || !times.length) return;
    e.preventDefault();
    const i = at === undefined ? times.length - 1 : times.indexOf(at);
    setAt(times[Math.max(0, Math.min(times.length - 1, i + d * Math.max(1, Math.round(times.length / 48))))]);
  };
  const draw = (s: Series, i: number) => paths[i] && (
    <g key={s.key}>
      {paths[i].area && <path d={paths[i].area} fill={s.color} opacity={s.fill ? 0.3 : 0.14} />}
      {!s.fill && <path d={paths[i].line} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={s.dash ? "1 5" : undefined} />}
    </g>
  );
  // Beim Neuladen verschwundene Zeitpunkte nicht weiter anzeigen
  const cursor = at !== undefined && times.includes(at) ? at : undefined;
  const valueAt = (s: Series, t: number) => {
    let v: number | undefined;
    for (const p of s.points) {
      if (p.t > t) break;
      v = p.v;
    }
    return v;
  };

  return (
    <div ref={ref} className="chart" style={{ height }} role="img" aria-label={label} tabIndex={0} onKeyDown={key} onBlur={() => setAt(undefined)} onPointerDown={move} onPointerMove={move} onPointerLeave={() => setAt(undefined)} onPointerCancel={() => setAt(undefined)}>
      {w > 0 && !box && <p className="chart-empty">Für diesen Zeitraum gibt es keine Messwerte.</p>}
      {w > 0 && box && (
        <svg width={w} height={height} aria-hidden="true">
          {box.ticks.map((v) => (
            <g key={v}>
              <line className="grid-line" x1={PAD.l} x2={w - PAD.r} y1={y(v)} y2={y(v)} />
              <text className="axis" x={PAD.l - 6} y={y(v) + 4} textAnchor="end">{tick(v)}</text>
            </g>
          ))}
          {unit && <text className="axis" x={0} y={9}>{unit}</text>}
          {xTicks.map((k) => (
            <text key={k.t} className="axis" x={x(k.t)} y={height - 5} textAnchor={k.t <= from ? "start" : k.t >= to ? "end" : "middle"}>{k.label}</text>
          ))}
          {picks.map(({ key: k, ...r }) => <PickBand key={k} {...r} y={PAD.t} height={ih} />)}
          {series.map((s, i) => !s.real && draw(s, i))}
          {picks.length > 0 && (
            <>
              <clipPath id={clip}>{picks.map(({ key: k, ...r }) => <rect key={k} {...r} y={0} height={height} />)}</clipPath>
              {paths.map((p, i) => !series[i].quiet && <path key={`${series[i].key}${picks.map((r) => `${r.x} ${r.width}`)}`} className="pick-line" d={p.line} clipPath={`url(#${clip})`} />)}
            </>
          )}
          {faded.map((f) => <rect key={f.start} className="past" x={x(f.start)} width={x(f.end) - x(f.start)} y={PAD.t - 3} height={ih + 6} />)}
          {series.map((s, i) => s.real && draw(s, i))}
          {past !== undefined && (
            <>
              <line className="now" x1={x(past)} x2={x(past)} y1={PAD.t} y2={PAD.t + ih} />
              {series.map((s) => {
                const v = s.dash || s.fill ? undefined : valueAt(s, past);
                return v === undefined ? null : <circle key={s.key} cx={x(past)} cy={y(v)} r={5} className="now-dot" />;
              })}
            </>
          )}
          {cursor !== undefined && (
            <>
              <line className="cursor" x1={x(cursor)} x2={x(cursor)} y1={PAD.t} y2={PAD.t + ih} />
              {series.map((s) => {
                const v = valueAt(s, cursor);
                return v === undefined ? null : <circle key={s.key} cx={x(cursor)} cy={y(v)} r={4.5} fill={s.color} className="cursor-dot" />;
              })}
            </>
          )}
        </svg>
      )}
      {cursor !== undefined && (
        <Tip x={x(cursor)} w={w}>
          <time>{new Date(cursor).toLocaleString("de-DE", to - from > 90_000_000 ? { weekday: "short", hour: "2-digit", minute: "2-digit" } : { hour: "2-digit", minute: "2-digit" })}</time>
          {series.map((s) => {
            const v = valueAt(s, cursor);
            return <TipRow key={s.key} color={s.color} value={v === undefined ? "–" : format(v)} label={s.label} />;
          })}
        </Tip>
      )}
    </div>
  );
}

/** Hervorgehobene Zeit. Ändert sie sich, gleitet der Balken an seine neue Stelle */
function PickBand({ x, width, y, height }: { x: number; width: number; y: number; height: number }) {
  const ref = useRef<SVGRectElement>(null), last = useRef<{ x: number; width: number }>(undefined);
  useLayoutEffect(() => {
    const old = last.current;
    last.current = { x, width };
    if (!old || (old.x === x && old.width === width) || still()) return;
    ref.current!.animate([{ transform: `translateX(${old.x - x}px) scaleX(${old.width / width})` }, { transform: "none" }], { duration: 420, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
  }, [x, width]);
  return <rect ref={ref} className="pick-band" x={x} width={width} y={y} height={height} rx={4} />;
}

function Tip({ x, w, children }: { x: number; w: number; children: ReactNode }) {
  const right = x < w / 2;
  return <div className="tip" style={right ? { left: x + 10 } : { right: w - x + 10 }}>{children}</div>;
}
const TipRow = ({ color, value, label }: { color: string; value: string; label: string }) => (
  <span className="tip-row"><i style={{ background: color }} /><b>{value}</b><small>{label}</small></span>
);

/** Gruppierte Säulen je Stunde oder Tag */
export function BarChart({ groups, series, height = 200, format, tick, label, unit }: {
  groups: { key: number; label: string; title: string; values: (number | undefined)[]; /** letzte Zeile beim Antippen */ note?: string }[];
  series: { key: string; label: string; color: string; /** steht auf der Säule davor */ stack?: boolean }[];
  height?: number;
  format: (v: number) => string;
  tick: (v: number) => string;
  label: string;
  unit?: string;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [at, setAt] = useState<number>();
  /** Säulen einer Gruppe, von unten nach oben */
  const bars: number[][] = [];
  series.forEach((s, i) => (s.stack && bars.length ? bars[bars.length - 1].push(i) : bars.push([i])));
  const plus = (v?: number) => Math.max(0, v ?? 0);
  const hi = Math.max(0, ...groups.flatMap((g) => bars.map((b) => b.reduce((a, i) => a + plus(g.values[i]), 0))));
  const ticks = niceTicks(0, hi || 1);
  const top = ticks[ticks.length - 1];
  const iw = Math.max(1, w - PAD.l - PAD.r), ih = height - PAD.t - PAD.b;
  const band = iw / Math.max(1, groups.length);
  const bw = Math.max(2, Math.min(18, (band * 0.72 - 2 * (bars.length - 1)) / bars.length));
  const every = Math.ceil(groups.length / Math.max(1, Math.floor(iw / 34)));
  const y = (v: number) => PAD.t + (1 - v / top) * ih;
  const cx = (i: number) => PAD.l + band * (i + 0.5);
  const move = (e: PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const i = Math.floor((e.clientX - r.left - PAD.l) / band);
    setAt(i >= 0 && i < groups.length ? i : undefined);
  };
  const key = (e: KeyboardEvent) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    setAt(Math.max(0, Math.min(groups.length - 1, (at ?? (d > 0 ? -1 : groups.length)) + d)));
  };
  const g = at === undefined ? undefined : groups[at];
  return (
    <div ref={ref} className="chart" style={{ height }} role="img" aria-label={label} tabIndex={0} onKeyDown={key} onBlur={() => setAt(undefined)} onPointerDown={move} onPointerMove={move} onPointerLeave={() => setAt(undefined)} onPointerCancel={() => setAt(undefined)}>
      {w > 0 && (
        <svg width={w} height={height} aria-hidden="true">
          {ticks.map((v) => (
            <g key={v}>
              <line className="grid-line" x1={PAD.l} x2={w - PAD.r} y1={y(v)} y2={y(v)} />
              <text className="axis" x={PAD.l - 6} y={y(v) + 4} textAnchor="end">{tick(v)}</text>
            </g>
          ))}
          {unit && <text className="axis" x={0} y={9}>{unit}</text>}
          {g && <rect className="band" x={PAD.l + band * at!} y={PAD.t} width={band} height={ih} rx={6} />}
          {groups.map((x, i) => (
            <g key={x.key}>
              {bars.map((b, k) => {
                const left = cx(i) - (bars.length * bw + (bars.length - 1) * 2) / 2 + k * (bw + 2);
                // Was in einem Stapel dünner als ein Strich samt Fuge wäre, steht nur beim Antippen und in der Tabelle
                const parts = b.filter((n, j) => (plus(x.values[n]) / top) * ih > (b.length < 2 ? 0 : j ? 2.5 : 0.6));
                let base = PAD.t + ih;
                return parts.map((n, j) => {
                  const full = (plus(x.values[n]) / top) * ih, gap = j ? 2 : 0, h = Math.max(1, full - gap);
                  const r = j === parts.length - 1 ? Math.min(4, bw / 2, h) : 0;
                  const d = `M${left},${base - gap}v${-(h - r)}q0,${-r} ${r},${-r}h${bw - 2 * r}q${r},0 ${r},${r}v${h - r}z`;
                  base -= full;
                  return <path key={series[n].key} fill={series[n].color} d={d} />;
                });
              })}
              {i % every === 0 && <text className="axis" x={cx(i)} y={height - 5} textAnchor="middle">{x.label}</text>}
            </g>
          ))}
        </svg>
      )}
      {g && (
        <Tip x={cx(at!)} w={w}>
          <time>{g.title}</time>
          {series.map((s, k) => <TipRow key={s.key} color={s.color} value={g.values[k] === undefined ? "–" : format(g.values[k]!)} label={s.label} />)}
          {g.note && <small>{g.note}</small>}
        </Tip>
      )}
    </div>
  );
}

/** line: Striche statt Kästchen; einzelne Einträge können gestrichelt oder ein Kästchen sein */
export function Legend({ items, line }: { items: { label: string; color: string; as?: "dash" | "box" }[]; line?: boolean }) {
  return (
    <ul className={`legend ${line ? "line" : ""}`}>
      {items.map((i) => <li key={i.label}><i data-as={i.as} style={{ color: i.color }} />{i.label}</li>)}
    </ul>
  );
}

/** Zustand über die Zeit (an/aus, offen/zu) als farbiges Band */
export function StateStrip({ samples, from, to, active }: { samples: { t: number; s: string }[]; from: number; to: number; active: (s: string) => boolean }) {
  const now = Math.min(to, Date.now());
  const parts = samples.map((p, i) => ({ a: Math.max(from, p.t), b: Math.min(now, samples[i + 1]?.t ?? now), s: p.s })).filter((p) => p.b > p.a && active(p.s));
  return (
    <div className="strip">
      {parts.map((p) => <span key={p.a} className="strip-run" style={{ left: `${((p.a - from) / (to - from)) * 100}%`, width: `max(2px, ${((p.b - p.a) / (to - from)) * 100}%)` }} />)}
    </div>
  );
}

/** Uhrzeit-Marken für einen Tag bzw. ein gleitendes Fenster */
export function clockTicks(from: number, to: number, n = 4): { t: number; label: string }[] {
  const wide = to - from > 90_000_000;
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = from + ((to - from) * i) / n;
    return { t, label: new Date(t).toLocaleString("de-DE", wide ? { weekday: "short", day: "numeric" } : { hour: "2-digit", minute: "2-digit" }) };
  });
}

import { memo, useLayoutEffect, useRef, type CSSProperties } from "react";
import type { Sky, Weather } from "../scene";

/* Der Himmel hinter dem Haus, in den Maßen des Hausbilds. Was sich ständig bewegt, ist je eine eigene Ebene –
   die verschiebt die Grafikkarte, ohne dass etwas neu gezeichnet wird. */

/** Rechts neben dem Dach: aufgehen hinter dem Haus, untergehen hinter dem Netzmast */
const orbit = (p: number, height: number) => {
  const up = Math.sin(Math.PI * p);
  return { transform: `translate(${(782 - 122 * Math.cos(Math.PI * p)).toFixed(1)}px, ${(222 - height * up).toFixed(1)}px)`, opacity: Math.min(1, up * 5) };
};

/** Beleuchteter Teil des Mondes (0 = Neumond, 0,5 = Vollmond, zunehmend von rechts) */
export function moonPath(f: number, r: number): string {
  const edge = Math.abs(Math.cos(2 * Math.PI * f)) * r, waxing = f < 0.5;
  return `M0 ${-r}A${r} ${r} 0 0 ${waxing ? 1 : 0} 0 ${r}A${edge.toFixed(2)} ${r} 0 0 ${(f > 0.25 && f < 0.5) || f > 0.75 ? 1 : 0} 0 ${-r}Z`;
}

const STARS = [
  [[820, 58, 2.6], [612, 20, 2.4], [150, 70, 2.6], [300, 34, 1.8], [905, 128, 2]],
  [[716, 104, 2], [94, 130, 2], [472, 8, 2.4], [880, 30, 2], [212, 22, 2.2]],
  [[668, 60, 2.4], [40, 48, 2.2], [220, 118, 2], [548, -18, 1.8], [934, 74, 2.4]],
];
/** [oberer Rand, Größe, Platz auf der Strecke] – je nach Bewölkung die ersten davon */
const CLOUDS = [[34, 1, 0.12], [58, 0.72, 0.8], [6, 1.25, 0.47], [82, 0.86, 0.64], [22, 1.1, 0.3]];
const SHOWN = [0, 1, 2, 3, 5];

function Clouds({ weather }: { weather: Weather }) {
  const ref = useRef<HTMLDivElement>(null);
  const n = SHOWN[weather.clouds], rate = (8 + weather.wind) / 16;
  // Tempo über die Abspielrate: eine andere Dauer ließe die Wolken springen
  useLayoutEffect(() => ref.current?.getAnimations?.({ subtree: true }).forEach((a) => (a.playbackRate = rate)), [rate, n]);
  return (
    <div ref={ref} data-dark={weather.rain + weather.snow > 0 || weather.storm || undefined}>
      {CLOUDS.slice(0, n).map(([top, size, at], i) => (
        <svg key={i} className={`cloud${weather.back ? " back" : ""}`} viewBox="0 0 98 48" width={98 * size} height={48 * size} style={{ top, transform: `translateX(${at * 900}px)`, animationDelay: `${(-at * 120).toFixed(1)}s` }}>
          <path d="M13 47a16 16 0 0 1 2-31A24 24 0 0 1 59 9 17 17 0 0 1 85 23 12 12 0 0 1 82 47Z" />
        </svg>
      ))}
    </div>
  );
}

export const SkyArt = memo(function SkyArt({ sky, weather, moon }: { sky: Sky; weather: Weather; /** Mondphase */ moon: number }) {
  const night = sky.phase === "night", cover = weather.clouds >= 3;
  const hidden: CSSProperties = { opacity: 0 };
  return (
    <div className="layer sky" data-cover={cover || undefined}>
      {night && !cover && STARS.map((g, k) => <svg key={k} className="stars" width={1} height={1}>{g.map(([x, y, r]) => <circle key={x} cx={x} cy={y} r={r} />)}</svg>)}
      <div className="moon" style={night ? orbit(sky.p, 168) : hidden}>
        <svg width={1} height={1}><circle r={24} /><path d={moonPath(moon, 24)} /></svg>
      </div>
      <div className="sun" style={night ? hidden : orbit(sky.p, 200 * sky.high)}>
        <svg className="rays" width={120} height={120} viewBox="-60 -60 120 120"><path d={Array.from({ length: 12 }, (_, i) => { const c = Math.cos((i * Math.PI) / 6), s = Math.sin((i * Math.PI) / 6); return `M${(39 * c).toFixed(1)} ${(39 * s).toFixed(1)}L${((i % 2 ? 46 : 50) * c).toFixed(1)} ${((i % 2 ? 46 : 50) * s).toFixed(1)}`; }).join("")} /></svg>
        <i />
      </div>
      <Clouds weather={weather} />
    </div>
  );
});

/** Regen, Schnee, Nebel und Blitze vor dem Haus */
export const Fall = memo(function Fall({ weather }: { weather: Weather }) {
  const { rain, snow, fog, storm } = weather;
  return (
    <>
      {storm && <div className="flash" />}
      {fog && <div className="fog"><i /><i /><i /></div>}
      {(rain > 0 || snow > 0) && (
        <div className="drops">
          {rain > 0 && <i className="rain" />}
          {rain > 1 && <i className="rain far" />}
          {snow > 0 && <i className="snow" />}
          {snow > 1 && <i className="snow far" />}
        </div>
      )}
    </>
  );
});

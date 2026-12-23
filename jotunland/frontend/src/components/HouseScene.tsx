import { memo, useCallback, useMemo, type CSSProperties } from "react";
import type { HassEntities } from "home-assistant-js-websocket";
import { useHass } from "../ha/HassContext";
import { store, useStates } from "../ha/store";
import { QUIET_W } from "../energy";
import type { Moment } from "../lapse";
import { awake, festive, moonPhase, planPanes, sceneOf, seasonOf, skyAt, type Scene, type Sky } from "../scene";
import { useMinute } from "./feedback";
import { Building, CELL_AT, CELL_HULLS, CHIMNEY, CROP, FLAME, H, LIGHTS, PANE_AT, PANE_POINTS, PANEL_PATH, TANK, Tree, W, WIRES } from "./houseArt";
import { useOnScreen, useScale } from "./motion";
import { Fall, SkyArt } from "./Sky";
import { Stream } from "./Stream";
import type { Tone } from "./ui";

/** Alles, was das Bild zu einem Zeitpunkt zeigt */
export interface View {
  scene: Scene;
  sky: Sky;
  at: number;
}

const same = (a: Scene, b: Scene) => JSON.stringify(a) === JSON.stringify(b);

/** Liest aus den Zuständen, was das Haus zeigt */
export function useScene() {
  const { mapping, rooms, infos } = useHass();
  const plan = useMemo(() => planPanes(rooms, infos), [rooms, infos]);
  const weather = useMemo(() => infos.find((i) => i.domain === "weather")?.id, [infos]);
  return useCallback((s: HassEntities) => sceneOf(s, mapping, plan, weather), [mapping, plan, weather]);
}

/** Haus und Himmel, wie sie gerade sind – im Zeitraffer, wie sie damals waren */
export function useView(read: (s: HassEntities) => Scene, then?: Moment): View {
  const live = useStates(read, same);
  useMinute();
  const at = then?.at ?? Math.floor(Date.now() / 60_000) * 60_000;
  const scene = useMemo(() => (then ? read(then.states) : live), [then, live, read]);
  return useMemo(() => ({ scene, at, sky: skyAt(at, store.states["sun.sun"]) }), [scene, at]);
}

/** Dunkel genug für Sterne, Lichterkette und die Nachtfarben */
export const isNight = (v: View) => v.sky.phase === "night";

/** Leitungen mit Strom, je Richtung eine: beim Umkehren blendet die eine aus und die andere ein */
const Flows = memo(function Flows({ scene: { pv, grid, battery, tank, car }, run }: { scene: Scene; run: boolean }) {
  const list: [string, string, number, Tone][] = [
    ["gridIn", WIRES.grid, grid, "grid"], ["gridOut", WIRES.gridBack, -grid, "grid"], ["pv", WIRES.pv, pv, "sun"],
    ["charge", WIRES.battery, -battery, "battery"], ["discharge", WIRES.batteryBack, battery, "battery"], ["tank", WIRES.tank, tank, "water"], ["car", WIRES.car, car, "car"],
  ];
  return <>{list.map(([key, d, w, tone]) => <Stream key={key} d={d} w={Math.max(0, w)} tone={tone} run={run} gap={22} size={7} />)}</>;
});

/** Was sich am Haus bewegt. Jede Bewegung ist eine eigene Ebene über der Zeichnung. */
const Effects = memo(function Effects({ view, crop }: { view: View; crop?: boolean }) {
  const { scene, sky, at } = view, { weather } = scene;
  const heating = scene.panes.flatMap((p, i) => (p.heat ? [i] : [])), open = scene.panes.flatMap((p, i) => (p.open ? [i] : []));
  const shine = scene.pv >= QUIET_W && sky.phase !== "night" && weather.clouds < 4;
  return (
    <>
      {shine && <div className="sheen" style={{ width: W, height: H, clipPath: `path("${PANEL_PATH}")` }}><i /></div>}
      {heating.length > 0 && <svg className="glow-panes" viewBox={`0 0 ${W} ${H}`} width={W} height={H}>{heating.map((i) => <polygon key={i} points={PANE_POINTS[i]} />)}</svg>}
      {open.map((i) => <svg key={i} className="breeze" width={1} height={1} style={{ left: PANE_AT[i][0], top: PANE_AT[i][1] }}><path d="M-26 6q7-7 14 0t14 0M-20 15q6-6 12 0t12 0" /></svg>)}
      {scene.battery <= -QUIET_W && <div className="charge" style={{ width: W, height: H, clipPath: `path("${CELL_HULLS}")` }}>{CELL_AT.map(([x, y], i) => <i key={x} style={{ left: x, top: y, animationDelay: `${-i * 0.9}s` }} />)}</div>}
      {scene.tank >= QUIET_W && <div className="bubbles" style={{ width: W, height: H, clipPath: `path("${TANK.hull}")` }}>{[-7, 1, 7].map((dx, i) => <i key={dx} style={{ left: TANK.x + dx - 2.5, top: TANK.bottom - 2, animationDelay: `${-i * 0.7}s` }} />)}</div>}
      {scene.boiler && (
        <>
          <i className="fire-glow" style={{ left: FLAME[0], top: FLAME[1] }} />
          <div className="smoke" style={{ left: CHIMNEY[0], top: CHIMNEY[1], "--drift": `${(weather.back ? -1 : 1) * Math.min(90, 14 + weather.wind * 1.6)}px` } as CSSProperties}><i /><i /><i /><i /></div>
        </>
      )}
      {festive(at) && sky.phase !== "day" && LIGHTS.map((g, k) => <svg key={k} className="fairy" width={1} height={1}>{g.map(([x, y]) => <circle key={x} cx={x} cy={y} r={crop ? 3.4 : 2.8} />)}</svg>)}
    </>
  );
});

/** Das lebende Hausbild: Himmel, Haus, Strom, Wetter – jedes Teil nur bewegt, solange es wirklich arbeitet und zu sehen ist */
export function HouseScene({ view, crop }: { view: View; crop?: boolean }) {
  const [box, seen] = useOnScreen<HTMLDivElement>(), [size, scale] = useScale<HTMLDivElement>(crop ? CROP[2] : W);
  const { scene, sky, at } = view;
  const moon = Math.round(moonPhase(at) * 60) / 60, season = seasonOf(at);
  const [x, y] = crop ? CROP : [0, 0];
  return (
    <div ref={box} className="scene" aria-hidden="true" style={{ "--s": scale, "--x": `${-x}px`, "--y": `${-y}px` } as CSSProperties}>
      {scale > 0 && <SkyArt sky={sky} weather={scene.weather} moon={moon} />}
      <div ref={size}><Building scene={scene} cosy={scene.cosy && isNight(view) && awake(at)} snow={scene.weather.snow > 1} crop={crop} /></div>
      {scale > 0 && (
        <div className="layer">
          <Tree season={season} wind={scene.weather.wind} />
          <Effects view={view} crop={crop} />
          <Flows scene={scene} run={seen} />
        </div>
      )}
      <Fall weather={scene.weather} />
    </div>
  );
}

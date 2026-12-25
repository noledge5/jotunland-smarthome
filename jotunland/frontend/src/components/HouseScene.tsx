import { useCallback, useMemo } from "react";
import type { HassEntities } from "home-assistant-js-websocket";
import { useHass } from "../ha/HassContext";
import { store, useStates } from "../ha/store";
import { weatherId } from "../discovery";
import type { Moment } from "../lapse";
import { awake, festive, moonPhase, planPanes, sceneOf, seasonOf, skyAt, type Scene, type Sky } from "../scene";
import { useMinute } from "./feedback";
import type { Life } from "../stage/house";
import { CROP, W, WIRES } from "../stage/shape";
import type { Air } from "../stage/sky";
import type { Flow } from "../stage/streams";
import { Building } from "./houseArt";
import { Stage } from "./Stage";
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
  const weather = useMemo(() => weatherId(mapping, infos), [mapping, infos]);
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

/** Strom auf den Leitungen, je Richtung eine: beim Umkehren blendet die eine aus und die andere ein */
const flowsOf = ({ pv, grid, battery, tank, car }: Scene): Flow[] =>
  ([
    ["gridIn", WIRES.grid, grid, "grid"], ["gridOut", WIRES.gridBack, -grid, "grid"], ["pv", WIRES.pv, pv, "sun"],
    ["charge", WIRES.battery, -battery, "battery"], ["discharge", WIRES.batteryBack, battery, "battery"], ["tank", WIRES.tank, tank, "water"], ["car", WIRES.car, car, "car"],
  ] as [string, string, number, Tone][]).map(([key, d, w, tone]) => ({ key, d, w, tone }));

/** Das lebende Hausbild: hinten der Himmel, dann das Haus, davor alles, was sich bewegt */
export function HouseScene({ view, crop, links }: { view: View; crop?: boolean; /** Leitungen zu verschobenen Schildern */ links?: Flow[] }) {
  const { scene, sky, at } = view, { rain, snow, fog, storm } = scene.weather;
  const [x, y, width] = crop ? CROP : [0, 0, W];
  const air = useMemo<Air>(() => ({ sky, weather: scene.weather, moon: Math.round(moonPhase(at) * 60) / 60 }), [sky, scene.weather, at]);
  const life = useMemo<Life>(
    () => ({ scene, phase: sky.phase, season: seasonOf(at), fairy: festive(at) && sky.phase !== "day", flows: [...(links ?? []), ...flowsOf(scene)] }),
    [scene, sky, at, links],
  );
  return (
    <div className="scene" aria-hidden="true">
      <Stage kind="sky" data={air} x={x} y={y} width={width} mood={sky.phase} className="wide" />
      <Building scene={scene} cosy={scene.cosy && isNight(view) && awake(at)} snow={scene.weather.snow > 1} crop={crop} />
      <Stage kind="house" data={life} x={x} y={y} width={width} mood={sky.phase} className={rain || snow || fog || storm ? "wide" : ""} />
    </div>
  );
}

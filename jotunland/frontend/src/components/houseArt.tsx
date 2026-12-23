import { memo, type CSSProperties } from "react";
import type { Pane, Scene } from "../scene";
import { QUIET_W } from "../format";
import { CELL_HULLS, CELLS, CROP, FLAME, FRONT, H, P, PANE_POINTS, PANELS, points, pt, SIDE, TANK_HULL, TB, TRX, TRY, TT, TX, W, WIRES, type Six, type V3 } from "../stage/shape";

/* Unbewegliches als SVG-Text: einmal eingesetzt, danach fasst React es nie wieder an */
const poly = (cls: string, ps: V3[]) => `<polygon class="${cls}" points="${points(ps)}"/>`;
// sichtbare Seiten eines Quaders: vorne (y=y1), rechts (x=x1), oben (z=z1)
const faces = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): V3[][] => [
  [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]],
  [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]],
  [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]],
];
const box = (b: Six, front = "part", right = "part shade", top = "part") => faces(...b).map((f, i) => poly([front, right, top][i], f)).join("");
const dot = (x: number, y: number, z: number, r: number, cls: string) => {
  const [cx, cy] = P(x, y, z);
  return `<circle class="${cls}" cx="${cx}" cy="${cy}" r="${r}"/>`;
};
const Fixed = ({ svg }: { svg: string }) => <g dangerouslySetInnerHTML={{ __html: svg }} />;

const GROUND = [
  // Sockel mit Rasen, Einfahrt und Weg
  poly("part shade", [[520, 0, 0], [520, 340, 0], [520, 340, -14], [520, 0, -14]]),
  poly("part shade", [[0, 340, 0], [520, 340, 0], [520, 340, -14], [0, 340, -14]]),
  poly("part earth", [[0, 0, 0], [520, 0, 0], [520, 340, 0], [0, 340, 0]]),
  poly("part", [[20, 246, 0], [134, 246, 0], [134, 340, 0], [20, 340, 0]]),
  poly("part", [[180, 230, 0], [202, 230, 0], [202, 340, 0], [180, 340, 0]]),
  // Netzmast hinten rechts
  `<path class="stroke wide" d="M${pt(500, 20, 0)} L${pt(500, 20, 172)} M${pt(500, 6, 164)} L${pt(500, 34, 164)}"/>`,
  // Dach hinten, Wände
  poly("part roof-shade", [[140, 150, 200], [370, 150, 200], [370, 58, 119.5], [140, 58, 119.5]]),
  poly("part", [[150, 230, 0], [360, 230, 0], [360, 230, 130], [150, 230, 130]]),
  poly("part shade", [[360, 70, 0], [360, 230, 0], [360, 230, 130], [360, 150, 200], [360, 70, 130]]),
  // halb hinter dem Anbau
  poly("part glass", [[360, 92, 24], [360, 128, 24], [360, 128, 54], [360, 92, 54]]),
].join("");

const ROOF = box([300, 318, 118, 136, 160, 232], "part", "part shade", "part roof-shade") + poly("part roof", [[140, 150, 200], [370, 150, 200], [370, 242, 119.5], [140, 242, 119.5]]);

const ANNEX_BOX: Six = [360, 480, 140, 230, 0, 84];
const ANNEX = [
  poly("part roof-shade", [[370, 150, 200], [370, 242, 119.5], [370, 242, 111.5], [370, 150, 192]]),
  poly("part roof-shade", [[370, 150, 200], [370, 58, 119.5], [370, 58, 111.5], [370, 150, 192]]),
  // Technik-Anbau, offen nach vorn: Batterie, Speicher mit Heizstab, Pelletkessel
  box(ANNEX_BOX, "part", "part shade", "part earth"),
  poly("part cave", [[372, 230, 6], [468, 230, 6], [468, 230, 72], [372, 230, 72]]),
].join("");

const WIRE_ART = [WIRES.grid, WIRES.pv, WIRES.battery, WIRES.tank, WIRES.car].map((d) => `<path class="wire" d="${d}"/>`).join("");

// ---------- Fenster ----------
const BARS = [
  ...FRONT.map(([x0, x1, z0, z1]) => `M${pt((x0 + x1) / 2, 230, z0)} L${pt((x0 + x1) / 2, 230, z1)} M${pt(x0, 230, (z0 + z1) / 2)} L${pt(x1, 230, (z0 + z1) / 2)}`),
  ...SIDE.map(([y0, y1, z0, z1]) => `M${pt(360, (y0 + y1) / 2, z0)} L${pt(360, (y0 + y1) / 2, z1)}`),
];
/** Aufgeklappter Flügel, an der äußeren Kante angeschlagen, damit er die Öffnung nicht verdeckt; `w` = Breite des Flügels */
const sash = (x: number, y: number, z0: number, z1: number, w: number): V3[] => [[x, y, z0], [x + w * 0.4, y + w * 0.9, z0], [x + w * 0.4, y + w * 0.9, z1], [x, y, z1]];
const SASHES = [...FRONT.map(([x0, x1, z0, z1]) => sash(x0, 230, z0, z1, (x1 - x0) * 0.72)), ...SIDE.map(([y0, y1, z0, z1]): V3[] => {
  const w = (y1 - y0) * 0.72;
  return [[360, y0, z0], [360 + w * 0.9, y0 + w * 0.4, z0], [360 + w * 0.9, y0 + w * 0.4, z1], [360, y0, z1]];
})].map(points);

const Win = memo(function Win({ i, heat, open, light }: Pane & { i: number }) {
  return (
    <g className="pane" data-light={light || undefined} data-heat={heat || undefined} data-open={open || undefined}>
      <polygon className="part glass" points={PANE_POINTS[i]} />
      {!open && <path className="stroke thin" d={BARS[i]} />}
      {open && <polygon className="part sash" points={SASHES[i]} />}
    </g>
  );
});

// ---------- Batterie, Speicher, Kessel ----------
const CELL_ART = CELLS.map((b) => box(b, "part", "part", "part"));
const CELL_HIGH = 52;
/** Pegel in einem Behälter: der volle Inhalt, um das Fehlende nach unten geschoben und am Rand abgeschnitten */
const level = (share: number, high: number): CSSProperties => ({ transform: `translateY(${((1 - share) * high).toFixed(1)}px)` });

const BOILER = box([446, 464, 206, 224, 6, 48]);

const Plant = memo(function Plant({ soc, warm, battery, tank, boiler }: { soc?: number; warm?: number; battery: boolean; tank: boolean; boiler: boolean }) {
  return (
    <>
      <g data-tone="battery" className={battery ? "busy" : undefined}>
        {CELLS.map((b, i) => (
          <g key={i}>
            <Fixed svg={CELL_ART[i]} />
            {soc !== undefined && (
              <g clipPath={`url(#cell${i})`}>
                <g className="level" style={level(soc / 100, CELL_HIGH)}>{faces(...b).map((f, k) => <polygon key={k} className={k === 2 ? "top" : undefined} points={points(f)} />)}</g>
              </g>
            )}
            <g className="edges">{faces(...b).map((f, k) => <polygon key={k} points={points(f)} />)}</g>
          </g>
        ))}
      </g>
      <g data-tone="water" className={tank ? "busy" : undefined}>
        <path className="part" d={TANK_HULL} />
        {warm !== undefined && (
          <g clipPath="url(#tank)">
            <g className="level" style={level(warm, TB - TT)}>
              <path d={`M${TX - TRX} ${TT}V${TB + TRY}H${TX + TRX}V${TT}Z`} />
              <ellipse className="top" cx={TX} cy={TT} rx={TRX} ry={TRY} />
            </g>
          </g>
        )}
        <path className="edges" d={TANK_HULL} />
        <ellipse className="edges" cx={TX} cy={TT} rx={TRX} ry={TRY} />
      </g>
      <g data-tone="heat" className={boiler ? "busy" : undefined}>
        <Fixed svg={BOILER} />
        <circle className="part fire" cx={FLAME[0]} cy={FLAME[1]} r={5.5} />
      </g>
    </>
  );
});

// ---------- Einfahrt ----------
const PILLAR = box([136, 146, 266, 276, 0, 44], "part body", "part shade body", "part body");
const CAR = [
  box([26, 124, 262, 298, 8, 26], "part body", "part shade body", "part body"),
  poly("part glass", [[50, 298, 26], [104, 298, 26], [94, 298, 42], [62, 298, 42]]),
  poly("part shade body", [[104, 266, 26], [104, 298, 26], [94, 298, 42], [94, 266, 42]]),
  poly("part body", [[62, 266, 42], [94, 266, 42], [94, 298, 42], [62, 298, 42]]),
  `<path class="stroke thin" d="M${pt(78, 298, 26)} L${pt(78, 298, 42)}"/>`,
  dot(46, 298, 8, 9, "ink"), dot(104, 298, 8, 9, "ink"), dot(124, 290, 18, 3, "part lamp"),
].join("");

const Drive = memo(function Drive({ plugged, charging }: { plugged?: boolean; charging: boolean }) {
  return (
    <g data-tone="car" className={`drive${charging ? " busy" : ""}`} data-plugged={plugged === undefined ? undefined : String(plugged)}>
      <Fixed svg={PILLAR} />
      {/* Fährt entlang der Einfahrt herein, sobald es angesteckt ist, und wieder hinaus */}
      <g className="car"><Fixed svg={CAR} /></g>
      <path className="stroke cable" d={`M${pt(140, 276, 33)} C${pt(140, 300, 20)} ${pt(136, 304, 0)} ${pt(124, 284, 15)}`} />
    </g>
  );
});

const DOOR = points([[176, 230, 0], [206, 230, 0], [206, 230, 62], [176, 230, 62]]);
const DOOR_LEAF = points(sash(176, 230, 0, 62, 28));
/** Busch vorn */
const [BX, BY] = P(214, 330, 8);
const BUSH = `<circle class="part leaf" cx="${BX}" cy="${BY - 2}" r="14"/><circle class="part leaf-shade" cx="${BX + 16}" cy="${BY + 2}" r="10"/>`;

/** Das Haus. Ein Bauteil bekommt seine Farbe, solange es arbeitet; Behälter stehen so hoch wie ihr Messwert. */
export const Building = memo(function Building({ scene, cosy, snow, crop }: { scene: Scene; /** abends Licht in zwei Fenstern */ cosy: boolean; snow: boolean; crop?: boolean }) {
  const live = (w: number) => Math.abs(w) >= QUIET_W;
  const none: Pane = { heat: false, open: false, light: false };
  return (
    <svg className="house-art" viewBox={crop ? CROP.join(" ") : `0 0 ${W} ${H}`} data-snow={snow || undefined} aria-hidden="true">
      <defs>
        {CELL_HULLS.map((b, i) => <clipPath key={i} id={`cell${i}`}><path d={b} /></clipPath>)}
        <clipPath id="tank"><path d={TANK_HULL} /></clipPath>
      </defs>
      <Fixed svg={GROUND} />
      {PANE_POINTS.map((_, i) => {
        const p = scene.panes[i] ?? none, spare = i - scene.panes.length;
        // nur Fenster, die zu keinem echten Raum gehören – für die anderen wäre es eine falsche Auskunft
        return <Win key={i} i={i} {...p} light={p.light || (cosy && spare >= 0 && spare < 2)} />;
      })}
      <polygon className={`part door${scene.door ? " open" : ""}`} points={DOOR} />
      {scene.door && <polygon className="part roof-shade" points={DOOR_LEAF} />}
      <Fixed svg={ROOF} />
      <g className="panels">{PANELS.map((p) => <polygon key={p} className="part" points={p} />)}</g>
      <g className="panels gold" style={{ opacity: live(scene.pv) ? Math.min(1, 0.72 + scene.pv / 14000) : 0 }}>{PANELS.map((p) => <polygon key={p} points={p} />)}</g>
      <Fixed svg={ANNEX} />
      <Plant soc={scene.soc} warm={scene.warm} battery={live(scene.battery)} tank={live(scene.tank)} boiler={scene.boiler} />
      <Fixed svg={WIRE_ART} />
      <Drive plugged={scene.plugged} charging={live(scene.car)} />
      <Fixed svg={BUSH} />
    </svg>
  );
});

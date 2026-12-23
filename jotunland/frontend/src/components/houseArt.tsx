import { memo, type CSSProperties, type ReactNode } from "react";
import type { Pane, Scene, Season } from "../scene";
import { QUIET_W } from "../energy";

// ---------- Abbildung: Isometrie 2:1, x nach rechts unten, y nach links unten, z nach oben ----------
export const W = 960, H = 580, OX = 390, OY = 110;
export type V3 = [number, number, number];
const P = (x: number, y: number, z: number) => [OX + (x - y), OY + (x + y) / 2 - z];
export const pt = (x: number, y: number, z: number) => P(x, y, z).map((n) => +n.toFixed(1)).join(",");
const points = (ps: V3[]) => ps.map((p) => pt(...p)).join(" ");

/* Unbewegliches als SVG-Text: einmal eingesetzt, danach fasst React es nie wieder an */
const poly = (cls: string, ps: V3[]) => `<polygon class="${cls}" points="${points(ps)}"/>`;
// sichtbare Seiten eines Quaders: vorne (y=y1), rechts (x=x1), oben (z=z1)
const faces = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): V3[][] => [
  [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]],
  [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]],
  [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]],
];
type Six = [number, number, number, number, number, number];
const box = (b: Six, front = "part", right = "part shade", top = "part") => faces(...b).map((f, i) => poly([front, right, top][i], f)).join("");
const dot = (x: number, y: number, z: number, r: number, cls: string) => {
  const [cx, cy] = P(x, y, z);
  return `<circle class="${cls}" cx="${cx}" cy="${cy}" r="${r}"/>`;
};
/** Umriss eines Quaders – Maske für alles, was darin steht */
const hull = ([x0, x1, y0, y1, z0, z1]: Six): V3[] => [[x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z1]];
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
/** Mitte der Schornsteinöffnung */
export const CHIMNEY = P(309, 127, 232);

const ANNEX_BOX: Six = [360, 480, 140, 230, 0, 84];
const ANNEX = [
  poly("part roof-shade", [[370, 150, 200], [370, 242, 119.5], [370, 242, 111.5], [370, 150, 192]]),
  poly("part roof-shade", [[370, 150, 200], [370, 58, 119.5], [370, 58, 111.5], [370, 150, 192]]),
  // Technik-Anbau, offen nach vorn: Batterie, Speicher mit Heizstab, Pelletkessel
  box(ANNEX_BOX, "part", "part shade", "part earth"),
  poly("part cave", [[372, 230, 6], [468, 230, 6], [468, 230, 72], [372, 230, 72]]),
].join("");

// ---------- PV: Dachneigung vorne, y 150 → 230 entspricht z 200 → 130 ----------
const roofZ = (y: number) => 200 - ((y - 150) * 70) / 80 + 2;
const PANELS = [[196, 222], [164, 190]].flatMap(([y0, y1]) => [[172, 210], [214, 252], [256, 294], [298, 336]].map(([x0, x1]) => points([[x0, y1, roofZ(y1)], [x1, y1, roofZ(y1)], [x1, y0, roofZ(y0)], [x0, y0, roofZ(y0)]])));
/** Umriss aller Module, z. B. als Maske für den Glanz */
export const PANEL_PATH = PANELS.map((p) => `M${p.replace(/ /g, "L")}Z`).join("");

// ---------- Leitungen: hier treffen sich alle, am Zählerschrank rechts an der Hauswand ----------
const M = pt(352, 231, 70);
/** immer in Fahrtrichtung vom Zählerschrank weg bzw. zu ihm hin; `Stream` kennt beide Richtungen */
export const WIRES = {
  grid: `M${pt(500, 20, 166)} Q${pt(440, 70, 120)} ${pt(360, 100, 122)}`,
  gridBack: `M${pt(360, 100, 122)} Q${pt(440, 70, 120)} ${pt(500, 20, 166)}`,
  pv: `M${pt(300, 242, 119)} Q${pt(352, 240, 112)} ${M}`,
  battery: `M${M} Q${pt(372, 238, 72)} ${pt(392, 224, 40)}`,
  batteryBack: `M${pt(392, 224, 40)} Q${pt(372, 238, 72)} ${M}`,
  tank: `M${M} Q${pt(404, 240, 84)} ${pt(428, 228, 50)}`,
  car: `M${M} L${pt(352, 236, 0)} L${pt(141, 236, 0)} L${pt(141, 266, 0)}`,
};
const WIRE_ART = [WIRES.grid, WIRES.pv, WIRES.battery, WIRES.tank, WIRES.car].map((d) => `<path class="wire" d="${d}"/>`).join("");
/** Wo eine Leitung zu einem verschobenen Schild am Bauteil ansetzt */
export const PARTS: Record<string, string> = { pv: pt(172, 222, roofZ(222)), netz: pt(500, 20, 166), batterie: pt(392, 224, 40), warmwasser: pt(428, 228, 50), wallbox: pt(141, 276, 22) };

// ---------- Fenster: das erste gehört dem ersten Raum ----------
/** [x0, x1, z0, z1] in der Vorderwand (y = 230) */
const FRONT: [number, number, number, number][] = [[250, 284, 74, 107], [240, 280, 24, 58], [180, 214, 74, 107], [304, 344, 24, 58], [312, 342, 74, 107]];
/** [y0, y1, z0, z1] in der Giebelwand (x = 360) */
const SIDE: [number, number, number, number][] = [[92, 128, 78, 108]];
const frontPane = ([x0, x1, z0, z1]: (typeof FRONT)[number]): V3[] => [[x0, 230, z0], [x1, 230, z0], [x1, 230, z1], [x0, 230, z1]];
const sidePane = ([y0, y1, z0, z1]: (typeof SIDE)[number]): V3[] => [[360, y0, z0], [360, y1, z0], [360, y1, z1], [360, y0, z1]];
export const PANE_POINTS = [...FRONT.map(frontPane), ...SIDE.map(sidePane)].map(points);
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
/** Wo die kalte Luft hereinzieht: vor dem offenen Fenster */
export const PANE_AT = [...FRONT.map(([x0, , z0]) => P(x0, 262, z0 + 14)), ...SIDE.map(([y0, y1, z0]) => P(388, (y0 + y1) / 2, z0 + 10))];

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
const CELLS: Six[] = [[378, 390, 208, 224, 6, 58], [394, 406, 208, 224, 6, 58]];
const CELL_ART = CELLS.map((b) => box(b, "part", "part", "part"));
const CELL_HIGH = 52;
/** Beide Batterien als Umriss, und wo darin beim Laden das Licht aufsteigt */
export const CELL_HULLS = CELLS.map((b) => `M${points(hull(b)).replace(/ /g, "L")}Z`).join("");
export const CELL_AT = CELLS.map(([x0, , , y1, z0]) => P(x0, y1, z0));
/** Pegel in einem Behälter: der volle Inhalt, um das Fehlende nach unten geschoben und am Rand abgeschnitten */
const level = (share: number, high: number): CSSProperties => ({ transform: `translateY(${((1 - share) * high).toFixed(1)}px)` });

const [TX, TB] = P(428, 216, 6), TT = P(428, 216, 66)[1], TRX = 14.4, TRY = 7.2;
const TANK_HULL = `M${TX - TRX} ${TT}V${TB}A${TRX} ${TRY} 0 0 0 ${TX + TRX} ${TB}V${TT}A${TRX} ${TRY} 0 0 0 ${TX - TRX} ${TT}Z`;
/** Innenraum des Speichers, für die Blasen */
export const TANK = { x: TX, top: TT, bottom: TB, hull: TANK_HULL };

const BOILER = box([446, 464, 206, 224, 6, 48]);
export const FLAME = P(455, 224, 26);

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
export const Building = memo(function Building({ scene, cosy, snow, crop, children }: { scene: Scene; /** abends Licht in zwei Fenstern */ cosy: boolean; snow: boolean; crop?: boolean; children?: ReactNode }) {
  const live = (w: number) => Math.abs(w) >= QUIET_W;
  const none: Pane = { heat: false, open: false, light: false };
  return (
    <svg className="house-art" viewBox={crop ? CROP.join(" ") : `0 0 ${W} ${H}`} data-snow={snow || undefined} aria-hidden="true">
      <defs>
        {CELLS.map((b, i) => <clipPath key={i} id={`cell${i}`}><polygon points={points(hull(b))} /></clipPath>)}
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
      {children}
    </svg>
  );
});
/** Ausschnitt fürs Handy */
export const CROP = [36, 18, 896, 542];

// ---------- Baum: eigene Zeichnung, damit er sich im Wind wiegen kann ----------
const [GX, GY] = P(450, 40, 0);
export const TREE = { x: GX, y: GY };
const LEAVES: Record<Season, string> = {
  spring: `<circle class="part leaf-shade" cx="12" cy="-70" r="26"/><circle class="part leaf" cx="-8" cy="-80" r="30"/><g class="bloom">${[[-22, -92], [-4, -100], [8, -82], [-16, -72], [22, -66], [-30, -78]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3"/>`).join("")}</g>`,
  summer: `<circle class="part leaf-shade" cx="12" cy="-70" r="26"/><circle class="part leaf" cx="-8" cy="-80" r="30"/>`,
  autumn: `<circle class="part gold-shade" cx="12" cy="-70" r="26"/><circle class="part gold" cx="-8" cy="-80" r="30"/>`,
  winter: `<path class="stroke twig" d="M0-46V-104M0-58L-24-82M-12-70L-14-92M0-66L20-88M10-77L26-80M0-82L-10-102M0-86L10-106"/>`,
};
export const Tree = memo(function Tree({ season, wind }: { season: Season; wind: number }) {
  // Sturm biegt weiter und schneller als ein laues Lüftchen
  const style = { "--sway": `${Math.min(6, 0.6 + wind / 12).toFixed(1)}deg`, animationDuration: `${Math.max(1.6, 5.5 - wind / 14).toFixed(1)}s` } as CSSProperties;
  return (
    <svg className="house-art tree" width={1} height={1} style={{ left: GX, top: GY, ...style }}>
      <path className="stroke wide" d="M0 0V-46" />
      <Fixed svg={LEAVES[season]} />
    </svg>
  );
});

/** Lichterkette an der Dachrinne: zwei Gruppen, die abwechselnd leuchten */
export const LIGHTS = [0, 1].map((k) => Array.from({ length: 6 }, (_, i) => P(154 + (i * 2 + k) * 18.6, 242, 117 - Math.abs(((i * 2 + k) % 4) - 2))));

/* Maße des Hausbilds – für die Zeichnung (`components/houseArt`) und für alles, was sich darin bewegt (`stage/house`) */

// ---------- Abbildung: Isometrie 2:1, x nach rechts unten, y nach links unten, z nach oben ----------
export const W = 960, H = 580;
const OX = 390, OY = 110;
export type V3 = [number, number, number];
export const P = (x: number, y: number, z: number) => [OX + (x - y), OY + (x + y) / 2 - z];
export const pt = (x: number, y: number, z: number) => P(x, y, z).map((n) => +n.toFixed(1)).join(",");
export const points = (ps: V3[]) => ps.map((p) => pt(...p)).join(" ");
/** Ausschnitt fürs Handy */
export const CROP = [36, 18, 896, 542];

export type Six = [number, number, number, number, number, number];
/** Umriss eines Quaders – Maske für alles, was darin steht */
const hull = ([x0, x1, y0, y1, z0, z1]: Six): V3[] => [[x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z1]];
/** Mitte der Schornsteinöffnung */
export const CHIMNEY = P(309, 127, 232);

// ---------- PV: Dachneigung vorne, y 150 → 230 entspricht z 200 → 130 ----------
const roofZ = (y: number) => 200 - ((y - 150) * 70) / 80 + 2;
export const PANELS = [[196, 222], [164, 190]].flatMap(([y0, y1]) => [[172, 210], [214, 252], [256, 294], [298, 336]].map(([x0, x1]) => points([[x0, y1, roofZ(y1)], [x1, y1, roofZ(y1)], [x1, y0, roofZ(y0)], [x0, y0, roofZ(y0)]])));
/** Umriss aller Module */
export const PANEL_PATH = PANELS.map((p) => `M${p.replace(/ /g, "L")}Z`).join("");

// ---------- Leitungen: hier treffen sich alle, am Zählerschrank rechts an der Hauswand ----------
const M = pt(352, 231, 70);
/** in Fahrtrichtung; wo der Strom umkehren kann, gibt es beide */
export const WIRES = {
  grid: `M${pt(500, 20, 166)} Q${pt(440, 70, 120)} ${pt(360, 100, 122)}`,
  gridBack: `M${pt(360, 100, 122)} Q${pt(440, 70, 120)} ${pt(500, 20, 166)}`,
  pv: `M${pt(300, 242, 119)} Q${pt(352, 240, 112)} ${M}`,
  battery: `M${M} Q${pt(372, 238, 72)} ${pt(392, 224, 40)}`,
  batteryBack: `M${pt(392, 224, 40)} Q${pt(372, 238, 72)} ${M}`,
  tank: `M${M} Q${pt(404, 240, 84)} ${pt(428, 228, 50)}`,
  car: `M${M} L${pt(352, 236, 0)} L${pt(141, 236, 0)} L${pt(141, 266, 0)}`,
};
/** Wo eine Leitung zu einem verschobenen Schild am Bauteil ansetzt */
export const PARTS: Record<string, string> = { pv: pt(172, 222, roofZ(222)), netz: pt(500, 20, 166), batterie: pt(392, 224, 40), warmwasser: pt(428, 228, 50), wallbox: pt(141, 276, 22) };

// ---------- Fenster: das erste gehört dem ersten Raum ----------
/** [x0, x1, z0, z1] in der Vorderwand (y = 230) */
export const FRONT: [number, number, number, number][] = [[250, 284, 74, 107], [240, 280, 24, 58], [180, 214, 74, 107], [304, 344, 24, 58], [312, 342, 74, 107]];
/** [y0, y1, z0, z1] in der Giebelwand (x = 360) */
export const SIDE: [number, number, number, number][] = [[92, 128, 78, 108]];
const frontPane = ([x0, x1, z0, z1]: (typeof FRONT)[number]): V3[] => [[x0, 230, z0], [x1, 230, z0], [x1, 230, z1], [x0, 230, z1]];
const sidePane = ([y0, y1, z0, z1]: (typeof SIDE)[number]): V3[] => [[360, y0, z0], [360, y1, z0], [360, y1, z1], [360, y0, z1]];
export const PANE_POINTS = [...FRONT.map(frontPane), ...SIDE.map(sidePane)].map(points);
/** Wo die kalte Luft hereinzieht: vor dem offenen Fenster */
export const PANE_AT = [...FRONT.map(([x0, , z0]) => P(x0, 262, z0 + 14)), ...SIDE.map(([y0, y1, z0]) => P(388, (y0 + y1) / 2, z0 + 10))];

// ---------- Batterie, Speicher, Kessel ----------
export const CELLS: Six[] = [[378, 390, 208, 224, 6, 58], [394, 406, 208, 224, 6, 58]];
/** Beide Batterien als Umriss und ihre vordere untere Ecke */
export const CELL_HULLS = CELLS.map((b) => `M${points(hull(b)).replace(/ /g, "L")}Z`);
export const CELL_AT = CELLS.map(([, x1, , y1, z0]) => P(x1, y1, z0));
export const [TX, TB] = P(428, 216, 6), TT = P(428, 216, 66)[1], TRX = 14.4, TRY = 7.2;
export const TANK_HULL = `M${TX - TRX} ${TT}V${TB}A${TRX} ${TRY} 0 0 0 ${TX + TRX} ${TB}V${TT}A${TRX} ${TRY} 0 0 0 ${TX - TRX} ${TT}Z`;
/** Innenraum des Speichers, für die Blasen */
export const TANK = { x: TX, bottom: TB };
export const FLAME = P(455, 224, 26);

// ---------- Baum hinter dem Haus: malt `house`, damit er sich im Wind wiegen kann ----------
const [GX, GY] = P(450, 40, 0);
export const TREE = { x: GX, y: GY };
/** Kahle Äste im Winter */
export const TWIGS = "M0-46V-104M0-58L-24-82M-12-70L-14-92M0-66L20-88M10-77L26-80M0-82L-10-102M0-86L10-106";

/** Lichterkette an der Dachrinne: zwei Gruppen, die abwechselnd leuchten */
export const LIGHTS = [0, 1].map((k) => Array.from({ length: 6 }, (_, i) => P(154 + (i * 2 + k) * 18.6, 242, 117 - Math.abs(((i * 2 + k) % 4) - 2))));

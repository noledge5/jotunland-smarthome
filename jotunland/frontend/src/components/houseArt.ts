// ---------- Abbildung: Isometrie 2:1, x nach rechts unten, y nach links unten, z nach oben ----------
export const W = 960, H = 580, OX = 390, OY = 110;
export type V3 = [number, number, number];
const P = (x: number, y: number, z: number) => [OX + (x - y), OY + (x + y) / 2 - z];
export const pt = (x: number, y: number, z: number) => P(x, y, z).map((n) => +n.toFixed(1)).join(",");
const poly = (cls: string, ps: V3[], attrs = "") => `<polygon class="${cls}" points="${ps.map((p) => pt(...p)).join(" ")}"${attrs}/>`;
// sichtbare Seiten eines Quaders: vorne (y=y1), rechts (x=x1), oben (z=z1)
const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, front = "part", right = "part shade", top = "part", attrs = "") =>
  poly(front, [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], attrs) +
  poly(right, [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], attrs) +
  poly(top, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], attrs);
const winFront = (y: number, x0: number, x1: number, z0: number, z1: number, attrs = "", cls = "part glass") =>
  poly(cls, [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], attrs) +
  `<path class="stroke thin" d="M${pt((x0 + x1) / 2, y, z0)} L${pt((x0 + x1) / 2, y, z1)} M${pt(x0, y, (z0 + z1) / 2)} L${pt(x1, y, (z0 + z1) / 2)}"/>`;
const winRight = (x: number, y0: number, y1: number, z0: number, z1: number) =>
  poly("part glass", [[x, y0, z0], [x, y1, z0], [x, y1, z1], [x, y0, z1]]) + `<path class="stroke thin" d="M${pt(x, (y0 + y1) / 2, z0)} L${pt(x, (y0 + y1) / 2, z1)}"/>`;
// Dachneigung vorne: y 150 → 230 entspricht z 200 → 130
export const roofZ = (y: number) => 200 - ((y - 150) * 70) / 80;
const panel = (x0: number, x1: number, y0: number, y1: number, on: string) =>
  poly(`part${on}`, [[x0, y1, roofZ(y1) + 2], [x1, y1, roofZ(y1) + 2], [x1, y0, roofZ(y0) + 2], [x0, y0, roofZ(y0) + 2]], ` data-tone="sun"`);
const cyl = (x: number, y: number, z0: number, z1: number, r: number, cls: string) => {
  const [cx, b] = P(x, y, z0), t = P(x, y, z1)[1], rx = r * 1.2, ry = r * 0.6;
  return `<path class="${cls}" data-tone="heat" d="M${cx - rx} ${t} V${b} A${rx} ${ry} 0 0 0 ${cx + rx} ${b} V${t}"/><ellipse class="${cls}" data-tone="heat" cx="${cx}" cy="${t}" rx="${rx}" ry="${ry}"/>`;
};
const dot = (x: number, y: number, z: number, r: number, cls: string, attrs = "") => {
  const [cx, cy] = P(x, y, z);
  return `<circle class="${cls}" cx="${cx}" cy="${cy}" r="${r}"${attrs}/>`;
};

/** Leistungen in W: bat + = Entladen, grid + = Bezug */
export interface ArtState { pv: number; bat: number; tank: number; car: number; grid: number; room: boolean; plugged: boolean; night: boolean; cloud: boolean }

// Energie wandert als Punkte durch die Leitung, schneller bei mehr Leistung. Pfad in Richtung des Flusses, `rev` dreht um.
// Der SVG-Text hängt nur an diesen Stufen – React tauscht das SVG nur, wenn sich eine Stufe ändert, die Punkte laufen sonst weiter.
const live = (w: number) => Math.abs(w) >= 50;
const speed = (w: number) => (w < 500 ? 2.4 : w < 2000 ? 1.4 : w < 5000 ? 0.9 : 0.6);
export const flow = (d: string, tone: string, w: number, rev = false) => {
  if (!live(w)) return `<path class="wire" d="${d}"/>`;
  const a = ` d="${d}" style="animation-duration:${speed(Math.abs(w))}s"`;
  const r = rev ? " reverse" : "";
  return `<path class="wire" d="${d}"/><path class="dots${r}"${a}/><path class="dots fill${r}" data-tone="${tone}"${a}/>`;
};
// Zählerschrank: hier treffen sich alle Leitungen (rechts an der Hauswand)
const M = pt(352, 231, 70);

/** Das Haus als SVG-Text. Ein Bauteil bekommt `on` (Fläche in seiner Energieart), solange es arbeitet. */
export function houseSvg(s: ArtState) {
  const on = (v: boolean | number) => ((typeof v === "number" ? live(v) : v) ? " on" : "");
  const rays = Array.from({ length: 8 }, (_, i) => {
    const c = Math.cos((i * Math.PI) / 4), si = Math.sin((i * Math.PI) / 4);
    return `<line x1="${(880 + 38 * c).toFixed(1)}" y1="${(72 + 38 * si).toFixed(1)}" x2="${(880 + 48 * c).toFixed(1)}" y2="${(72 + 48 * si).toFixed(1)}"/>`;
  }).join("");
  const panels = [[196, 222], [164, 190]].flatMap(([y0, y1]) => [[172, 210], [214, 252], [256, 294], [298, 336]].map(([x0, x1]) => panel(x0, x1, y0, y1, on(s.pv))));
  const car = ` data-tone="car"`;
  const lit = s.night ? "part glass lit" : "part glass";
  return [
    s.night
      ? `<path class="part moon" d="M${880 + 8} 44 a30 30 0 1 0 22 46 a25 25 0 0 1 -22 -46 Z"/><g class="stars"><circle cx="820" cy="58" r="2.5"/><circle cx="796" cy="104" r="2"/><circle cx="846" cy="112" r="2"/><circle cx="612" cy="60" r="2.5"/><circle cx="150" cy="70" r="2.5"/><circle cx="94" cy="130" r="2"/><circle cx="220" cy="118" r="2"/></g>`
      : (live(s.pv) ? `<g class="rays">${rays}</g>` : "") + `<circle class="part${on(s.pv)}" data-tone="sun" cx="880" cy="72" r="30"/>`,
    s.cloud ? `<path class="part cloud" d="M70 96 a18 18 0 0 1 16 -26 a24 24 0 0 1 44 -6 a16 16 0 0 1 26 14 a14 14 0 0 1 -4 26 h-72 a12 12 0 0 1 -10 -8 Z"/>` : "",
    // Sockel mit Rasen, Weg und Einfahrt
    poly("part shade", [[520, 0, 0], [520, 340, 0], [520, 340, -14], [520, 0, -14]]),
    poly("part shade", [[0, 340, 0], [520, 340, 0], [520, 340, -14], [0, 340, -14]]),
    poly("part earth", [[0, 0, 0], [520, 0, 0], [520, 340, 0], [0, 340, 0]]),
    poly("part", [[20, 246, 0], [134, 246, 0], [134, 340, 0], [20, 340, 0]]),
    poly("part", [[180, 230, 0], [202, 230, 0], [202, 340, 0], [180, 340, 0]]),
    // Netzmast hinten rechts
    `<path class="stroke wide" d="M${pt(500, 20, 0)} L${pt(500, 20, 172)} M${pt(500, 6, 164)} L${pt(500, 34, 164)}"/>`,
    // Dach hinten, Wände, Fenster, Tür
    poly("part roof-shade", [[140, 150, 200], [370, 150, 200], [370, 58, 119.5], [140, 58, 119.5]]),
    poly("part", [[150, 230, 0], [360, 230, 0], [360, 230, 130], [150, 230, 130]]),
    poly("part shade", [[360, 70, 0], [360, 230, 0], [360, 230, 130], [360, 150, 200], [360, 70, 130]]),
    winFront(230, 180, 214, 78, 112, "", lit),
    winFront(230, 250, 284, 78, 112, ` data-tone="heat"`, `part glass${on(s.room)}`),
    winFront(230, 312, 342, 78, 112),
    winFront(230, 240, 280, 24, 58, "", lit),
    winFront(230, 304, 344, 24, 58, "", lit),
    poly("part roof-shade", [[176, 230, 0], [206, 230, 0], [206, 230, 62], [176, 230, 62]]),
    winRight(360, 92, 128, 78, 108),
    winRight(360, 92, 128, 24, 54),
    // Schornstein (Pelletkessel)
    box(300, 318, 118, 136, 160, 232, "part", "part shade", "part roof-shade"),
    // Dach vorne mit PV
    poly("part roof", [[140, 150, 200], [370, 150, 200], [370, 242, 119.5], [140, 242, 119.5]]),
    ...panels,
    poly("part roof-shade", [[370, 150, 200], [370, 242, 119.5], [370, 242, 111.5], [370, 150, 192]]),
    poly("part roof-shade", [[370, 150, 200], [370, 58, 119.5], [370, 58, 111.5], [370, 150, 192]]),
    // Technik-Anbau, offen nach vorn: Batterie, Speicher mit Heizstab, Pelletkessel
    box(360, 480, 140, 230, 0, 84, "part", "part shade", "part earth"),
    poly("part roof-shade", [[372, 230, 6], [468, 230, 6], [468, 230, 72], [372, 230, 72]]),
    box(378, 390, 208, 224, 6, 58, `part${on(s.bat)}`, `part${on(s.bat)}`, `part${on(s.bat)}`, ` data-tone="battery"`),
    box(394, 406, 208, 224, 6, 58, `part${on(s.bat)}`, `part${on(s.bat)}`, `part${on(s.bat)}`, ` data-tone="battery"`),
    cyl(428, 216, 6, 66, 12, `part${on(s.tank)}`),
    box(446, 464, 206, 224, 6, 48),
    dot(455, 224, 26, 5, "part"),
    // Leitungen: Netz (Bezug zum Haus, Einspeisung zum Mast), PV vom Dach, Batterie, Heizstab, Wallbox
    flow(`M${pt(500, 20, 166)} Q${pt(440, 70, 120)} ${pt(360, 100, 122)}`, "grid", s.grid, s.grid < 0),
    flow(`M${pt(300, 242, 119)} Q${pt(352, 240, 112)} ${M}`, "sun", s.pv),
    flow(`M${M} Q${pt(372, 238, 72)} ${pt(392, 224, 40)}`, "battery", s.bat, s.bat > 0),
    flow(`M${M} Q${pt(404, 240, 84)} ${pt(428, 228, 50)}`, "heat", s.tank),
    flow(`M${M} L${pt(352, 236, 0)} L${pt(141, 236, 0)} L${pt(141, 266, 0)}`, "car", s.car),
    // Einfahrt: Wallbox-Säule und Auto
    box(136, 146, 266, 276, 0, 44, `part${on(s.car)}`, `part shade${on(s.car)}`, `part${on(s.car)}`, car),
    s.plugged ? `<path class="stroke" d="M${pt(141, 276, 30)} Q${pt(132, 296, 4)} ${pt(120, 280, 18)}"/>` : "",
    box(26, 124, 262, 298, 8, 26, `part${on(s.car)}`, `part shade${on(s.car)}`, `part${on(s.car)}`, car),
    poly("part glass", [[50, 298, 26], [104, 298, 26], [94, 298, 42], [62, 298, 42]]),
    poly(`part shade${on(s.car)}`, [[104, 266, 26], [104, 298, 26], [94, 298, 42], [94, 266, 42]], car),
    poly(`part${on(s.car)}`, [[62, 266, 42], [94, 266, 42], [94, 298, 42], [62, 298, 42]], car),
    `<path class="stroke thin" d="M${pt(78, 298, 26)} L${pt(78, 298, 42)}"/>`,
    dot(46, 298, 8, 9, "ink"),
    dot(104, 298, 8, 9, "ink"),
    dot(124, 290, 18, 3, "part"),
    // Baum hinten rechts, Busch vorn
    `<path class="stroke wide" d="M${pt(450, 40, 0)} V${P(450, 40, 46)[1]}"/>`,
    `<circle class="part leaf-shade" cx="${P(450, 40, 0)[0] + 12}" cy="${P(450, 40, 70)[1]}" r="26"/>`,
    `<circle class="part leaf" cx="${P(450, 40, 0)[0] - 8}" cy="${P(450, 40, 80)[1]}" r="30"/>`,
    `<circle class="part leaf" cx="${P(214, 330, 0)[0]}" cy="${P(214, 330, 10)[1]}" r="14"/>`,
    `<circle class="part leaf-shade" cx="${P(214, 330, 0)[0] + 16}" cy="${P(214, 330, 6)[1]}" r="10"/>`,
  ].join("");
}

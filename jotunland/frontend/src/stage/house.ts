import { QUIET_W } from "../format";
import type { Phase, Scene, Season } from "../scene";
import { CALM, cycle, disc, glow, SLOW, Soft, stamp, wave, type Frame, type Painter } from "./brush";
import { CELL_AT, CELL_HULLS, CHIMNEY, FLAME, LIGHTS, PANE_AT, PANE_POINTS, PANEL_PATH, TANK, TREE, TWIGS } from "./shape";
import { weatherPainter } from "./sky";
import { Streams, type Flow } from "./streams";

/* Was sich am Haus bewegt, in den Maßen des Hausbilds – jedes Teil nur, solange es wirklich arbeitet */

export interface Life {
  scene: Scene;
  phase: Phase;
  season: Season;
  /** Lichterkette */
  fairy: boolean;
  flows: Flow[];
}

/** Baum hinter dem Haus; `lean` = Neigung im Wind */
function tree({ g, ink }: Frame, season: Season, lean: number, twigs: Path2D) {
  const line = ink("--art-line");
  const ball = (x: number, y: number, r: number, color: string) => {
    g.fillStyle = ink(color);
    g.lineWidth = 1.6;
    g.beginPath();
    disc(g, x, y, r);
    g.fill();
    g.stroke();
  };
  g.save();
  g.translate(TREE.x, TREE.y);
  g.rotate(lean);
  g.strokeStyle = line;
  g.lineCap = g.lineJoin = "round";
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(0, -46);
  g.stroke();
  if (season === "winter") {
    g.lineWidth = 2.4;
    g.stroke(twigs);
  } else {
    const leaf = season === "autumn" ? "--art-gold" : "--art-leaf";
    ball(12, -70, 26, `${leaf}-shade`);
    ball(-8, -80, 30, leaf);
    if (season === "spring") {
      g.fillStyle = "#f0b3c6";
      g.beginPath();
      for (const [x, y] of [[-22, -92], [-4, -100], [8, -82], [-16, -72], [22, -66], [-30, -78]]) disc(g, x, y, 3);
      g.fill();
    }
  }
  g.restore();
}

export function housePainter(): Painter<Life> {
  let d: Life, sway = 0;
  const soft = new Soft(), weather = weatherPainter();
  const streams = new Streams({ gap: 40, speed: 52, dot: [3.6, 2.1], ring: "--surface" });
  const panels = new Path2D(PANEL_PATH), cells = CELL_HULLS.map((p) => new Path2D(p)), panes = PANE_POINTS.map((p) => new Path2D(`M${p.replace(/ /g, "L")}Z`));
  const wind = new Path2D("M-26 6q7-7 14 0t14 0M-20 15q6-6 12 0t12 0"), twigs = new Path2D(TWIGS);

  return {
    set(next) {
      d = next;
      streams.set(next.flows);
    },
    paint(f) {
      const { g, t, dt, ink, px, rich, still } = f, { scene, phase } = d, air = scene.weather;
      /** Wie stark ist es gerade zu sehen? Blendet weich ein und aus. */
      const show = (key: string, on: boolean) => soft.fade(f, key, on && !still);
      let a: number;
      soft.busy = false;

      // Sturm biegt weiter und schneller als ein laues Lüftchen
      sway += dt / Math.max(3.2, 11 - air.wind / 7);
      const bend = (Math.min(6, 0.6 + air.wind / 12) * Math.PI) / 180;
      g.globalAlpha = 1;
      tree(f, d.season, still || !rich ? 0 : bend * (1.35 * wave(sway) - 0.35), twigs);

      // Glanz läuft über die Module, solange die Sonne Strom bringt
      const p = cycle(t, 7) / 0.34;
      if ((a = show("sheen", rich && scene.pv >= QUIET_W && phase !== "night" && air.clouds < 4)) && p < 1) {
        const x = 210 + 440 * (p < 0.5 ? 2 * p * p : 1 - 2 * (1 - p) ** 2), band = g.createLinearGradient(x, 140, x + 67, 170);
        band.addColorStop(0, "rgba(255, 255, 255, 0)");
        band.addColorStop(0.5, "rgba(255, 255, 255, 0.6)");
        band.addColorStop(1, "rgba(255, 255, 255, 0)");
        g.globalAlpha = a;
        g.fillStyle = band;
        g.fill(panels);
      }

      scene.panes.forEach((pane, i) => {
        // Fenster glüht, solange der Raum heizt
        if (panes[i] && (a = show(`heat${i}`, pane.heat))) {
          g.globalAlpha = a * 0.6 * wave(t, 3.4);
          g.fillStyle = "#ffc49f";
          g.fill(panes[i]);
        }
        // Kalte Luft zieht herein, solange es offen steht
        if (PANE_AT[i] && (a = soft.fade(f, `open${i}`, pane.open))) {
          const q = still ? 0.45 : cycle(t + i, 2.8);
          g.save();
          g.translate(PANE_AT[i][0] + 12 - 22 * q, PANE_AT[i][1] - 6 + 11 * q);
          g.globalAlpha = a * Math.min(1, q / 0.45, (1 - q) / 0.55);
          g.strokeStyle = ink("--water");
          g.lineWidth = Math.max(2.6, 1.5 * px);
          g.lineCap = "round";
          g.stroke(wind);
          g.restore();
        }
      });

      // Licht steigt durch die Batterien, wenn sie laden, und sinkt, wenn sie abgeben
      if ((a = show("cells", rich && Math.abs(scene.battery) >= QUIET_W)))
        CELL_AT.forEach(([x, y], i) => {
          const q = cycle(t + 0.9 * i, 1.8), at = y + 8 - 66 * (scene.battery < 0 ? q : 1 - q);
          const band = g.createLinearGradient(x + 8, at - 14, x - 6, at + 14);
          band.addColorStop(0, "rgba(255, 255, 255, 0)");
          band.addColorStop(0.5, "rgba(255, 255, 255, 0.75)");
          band.addColorStop(1, "rgba(255, 255, 255, 0)");
          g.globalAlpha = a * Math.min(1, 3 * q, 3 * (1 - q));
          g.fillStyle = band;
          g.fill(cells[i]);
        });

      // Blasen im Speicher, solange der Heizstab läuft
      if ((a = show("bubbles", rich && scene.tank >= QUIET_W))) {
        g.fillStyle = "#fff";
        [-8, 1, 7, -3, 4].forEach((x, i) => {
          const q = cycle(t + 0.47 * i, 2.1);
          g.globalAlpha = a * Math.min(0.9, 4 * q, 2 * (1 - q));
          g.beginPath();
          disc(g, TANK.x + x + Math.sin(6 * q + i), TANK.bottom - 50 * q * q - 2, 2 + (i % 2) * 0.8);
          g.fill();
        });
      }

      if ((a = show("fire", scene.boiler))) {
        g.globalAlpha = a * (0.55 + 0.3 * wave(t, 0.7) + 0.15 * wave(t, 0.31));
        stamp(g, glow(ink("--heat")), FLAME[0], FLAME[1], 17);
        const puff = glow(ink("--art-smoke"), 0.45), drift = (air.back ? -1 : 1) * Math.min(90, 14 + air.wind * 1.6);
        for (let i = 0; i < 5; i++) {
          const q = cycle(t + i, 5);
          g.globalAlpha = a * 0.8 * Math.min(q / 0.12, (1 - q) / 0.88);
          stamp(g, puff, CHIMNEY[0] + drift * q + 3 * Math.sin(5 * q + i), CHIMNEY[1] + 2 - 72 * q, 6 + 16 * q);
        }
      }

      if ((a = soft.fade(f, "fairy", d.fairy))) {
        const lamp = Math.max(2.8, 1.3 * px);
        LIGHTS.forEach((row, k) => {
          const on = a * (still ? 1 : 1 - 0.65 * wave(t + 1.1 * k, 2.2));
          for (const [x, y] of row) {
            g.globalAlpha = on * 0.8;
            stamp(g, glow("#ffcb52"), x, y, 3.2 * lamp);
          }
          g.globalAlpha = on;
          g.fillStyle = "#ffe9b0";
          g.beginPath();
          for (const [x, y] of row) disc(g, x, y, lamp);
          g.fill();
        });
      }

      const flowing = streams.paint(f), falling = weather(f, air);
      const busy = soft.busy || scene.boiler || air.wind > 30 || scene.panes.some((x) => x.heat || x.open);
      return Math.min(flowing, falling, busy ? SLOW : CALM);
    },
  };
}

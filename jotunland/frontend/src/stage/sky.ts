import type { Sky, Weather } from "../scene";
import { CALM, cycle, disc, glow, NOW, REST, SLOW, Soft, stamp, wave, type Frame, type Painter } from "./brush";

/* Der Himmel hinter dem Haus und das Wetter davor, in den Maßen des Hausbilds */

export interface Air {
  sky: Sky;
  weather: Weather;
  /** Mondphase */
  moon: number;
}

/** Rechts neben dem Dach: aufgehen hinter dem Haus, untergehen hinter dem Netzmast */
const orbit = (p: number, height: number) => {
  const up = Math.sin(Math.PI * p);
  return { x: 782 - 122 * Math.cos(Math.PI * p), y: 222 - height * up, up: Math.min(1, up * 5) };
};

/** Beleuchteter Teil des Mondes (0 = Neumond, 0,5 = Vollmond, zunehmend von rechts) */
export function moonPath(f: number, r: number): string {
  const edge = Math.abs(Math.cos(2 * Math.PI * f)) * r, waxing = f < 0.5;
  return `M0 ${-r}A${r} ${r} 0 0 ${waxing ? 1 : 0} 0 ${r}A${edge.toFixed(2)} ${r} 0 0 ${(f > 0.25 && f < 0.5) || f > 0.75 ? 1 : 0} 0 ${-r}Z`;
}

/** Drei Gruppen, die verschieden schnell funkeln: [x, y, Halbmesser] */
const STARS: { every: number; at: [number, number, number][] }[] = [
  { every: 4.6, at: [[820, 58, 2.6], [612, 20, 2.4], [150, 70, 2.6], [300, 34, 1.8], [905, 128, 2]] },
  { every: 6.1, at: [[716, 104, 2], [94, 130, 2], [472, 8, 2.4], [880, 30, 2], [212, 22, 2.2]] },
  { every: 5.3, at: [[668, 60, 2.4], [40, 48, 2.2], [220, 118, 2], [548, -18, 1.8], [934, 74, 2.4]] },
];
/** [oberer Rand, Größe, Platz auf der Strecke] – je nach Bewölkung die ersten davon */
const CLOUDS = [[34, 1, 0.12], [58, 0.72, 0.8], [6, 1.25, 0.47], [82, 0.86, 0.64], [22, 1.1, 0.3]];
const SHOWN = [0, 1, 2, 3, 5];
const CLOUD = "M13 47a16 16 0 0 1 2-31A24 24 0 0 1 59 9 17 17 0 0 1 85 23 12 12 0 0 1 82 47Z";

/** Sonne, Mond, Sterne und Wolken */
export function skyPainter(): Painter<Air> {
  let d: Air, way = 0, lit: Path2D;
  const soft = new Soft(), cloud = new Path2D(CLOUD);
  return {
    set(next) {
      if (d?.moon !== next.moon) lit = new Path2D(moonPath(next.moon, 24));
      d = next;
    },
    paint(f) {
      const { g, t, dt, ink } = f, { sky, weather } = d;
      const night = sky.phase === "night", cover = weather.clouds >= 3, low = sky.phase === "dusk" || sky.phase === "dawn";
      soft.busy = false;

      const dark = soft.fade(f, "stars", night && !cover);
      if (dark) {
        g.fillStyle = ink("--art-star");
        STARS.forEach(({ every, at }, i) => {
          g.globalAlpha = dark * (1 - 0.65 * wave(t + 1.7 * i, every));
          g.beginPath();
          for (const s of at) disc(g, ...s);
          g.fill();
        });
      }

      const mo = orbit(sky.p, 168), shine = soft.fade(f, "moon", night) * mo.up;
      if (shine) {
        g.save();
        g.translate(soft.to(f, "mx", mo.x, 0.12), soft.to(f, "my", mo.y, 0.12));
        g.globalAlpha = shine * 0.5;
        stamp(g, glow("rgba(246, 227, 164, 0.5)", 0.3), 0, 0, 46);
        g.globalAlpha = shine;
        g.fillStyle = "#2a3554";
        g.beginPath();
        disc(g, 0, 0, 24);
        g.fill();
        g.fillStyle = "#f6e3a4";
        g.fill(lit);
        g.restore();
      }

      const so = orbit(sky.p, 200 * sky.high), sun = soft.fade(f, "sun", !night) * so.up;
      if (sun) {
        const clear = soft.to(f, "clear", cover ? 0 : 1), warm = soft.to(f, "warm", low ? 1 : 0);
        g.save();
        g.translate(soft.to(f, "sx", so.x, 0.12), soft.to(f, "sy", so.y, 0.12));
        g.globalAlpha = sun * (0.35 + 0.65 * clear);
        stamp(g, glow("rgba(240, 180, 60, 0.5)", 0.35), 0, 0, 74);
        g.fillStyle = ink("--sun");
        g.beginPath();
        disc(g, 0, 0, 30);
        g.fill();
        // Morgens und abends glüht sie orange
        g.globalAlpha *= warm;
        g.fillStyle = "#e58534";
        g.fill();
        g.globalAlpha = sun * clear;
        g.strokeStyle = ink("--sun");
        g.lineWidth = 3.6;
        g.lineCap = "round";
        g.beginPath();
        for (let i = 0; i < 12; i++) {
          const a = ((i / 12 + t / 90) % 1) * 2 * Math.PI, end = i % 2 ? 46 : 50;
          g.moveTo(39 * Math.cos(a), 39 * Math.sin(a));
          g.lineTo(end * Math.cos(a), end * Math.sin(a));
        }
        g.stroke();
        g.restore();
      }

      // Mehr Wind, schnellere Wolken: Der Weg zählt weiter, damit sie beim Tempowechsel nicht springen
      way += (dt * (8 + weather.wind)) / 1920;
      g.fillStyle = ink(weather.rain + weather.snow > 0 || weather.storm ? "--art-cloud-dark" : "--art-cloud");
      g.strokeStyle = ink("--art-cloud-line");
      g.lineWidth = 1.6;
      g.lineJoin = "round";
      CLOUDS.forEach(([top, size, at], i) => {
        const show = soft.fade(f, `cloud${i}`, i < SHOWN[weather.clouds], 0.6);
        if (!show) return;
        const q = cycle(at + (weather.back ? -way : way));
        g.save();
        g.globalAlpha = show * Math.min(1, q / 0.06, (1 - q) / 0.06);
        g.translate(1120 * q - 130, top);
        g.scale(size, size);
        g.fill(cloud);
        g.stroke(cloud);
        g.restore();
      });
      return soft.busy ? SLOW : CALM;
    },
  };
}

/** Feste „Zufallszahlen“, damit jeder Tropfen in jedem Bild derselbe ist */
const SEEDS = Array.from({ length: 640 }, (_, i) => cycle(Math.sin(i * 127.1 + 311.7) * 43758.5453));
/** Oben und unten läuft das Wetter weich aus, sonst sähe man die Kante der Fläche. Vier Stufen, je ein Zug. */
const SHADES = [0.25, 0.5, 0.75, 1];
const shade = (p: number) => Math.min(4, Math.ceil(Math.min(p, 1 - p) * 20)) - 1;

/** Regen, Schnee, Nebel und Wetterleuchten vor dem Haus */
export function weatherPainter() {
  const soft = new Soft();
  return (f: Frame, { rain, snow, fog, storm, wind, back }: Weather): number => {
    const { g, t, ink, px, rich, box: [x0, y0, x1, y1] } = f, w = x1 - x0, h = y1 - y0;
    // so dicht auf jedem Bildschirm: Teilchen je Fläche in CSS-Pixeln
    const many = (each: number, most: number) => Math.round(Math.min(most, (w * h) / (px * px) / each) * (rich ? 1 : 0.5));
    const lean = (back ? -1 : 1) * Math.min(0.75, 0.18 + wind / 90);
    soft.busy = false;

    const pour = (n: number, from: number, speed: number, length: number, alpha: number) => {
      for (let k = 0; k < SHADES.length; k++) {
        g.globalAlpha = alpha * SHADES[k];
        g.beginPath();
        for (let i = from; i < from + n; i++) {
          const p = cycle(SEEDS[i] + (t * speed * px * (0.9 + 0.2 * SEEDS[i + 1])) / h);
          if (shade(p) !== k) continue;
          const x = x0 + w * cycle(SEEDS[i + 2] + (lean * p * h) / w), y = y0 + p * h;
          g.moveTo(x, y);
          g.lineTo(x - lean * length * px, y - length * px);
        }
        g.stroke();
      }
    };
    const wet = soft.fade(f, "rain", rain > 0), heavy = soft.fade(f, "heavy", rain > 1);
    if (wet) {
      g.strokeStyle = ink("--art-rain");
      g.lineCap = "round";
      g.lineWidth = 1.3 * px;
      pour(many(1400, 180), 0, 320, 14, wet);
      g.lineWidth = px;
      if (heavy) pour(many(1000, 220), 200, 250, 10, heavy * 0.6);
    }

    const drift = (n: number, from: number, speed: number, size: number, alpha: number) => {
      for (let k = 0; k < SHADES.length; k++) {
        g.globalAlpha = alpha * SHADES[k];
        g.beginPath();
        for (let i = from; i < from + n; i++) {
          const p = cycle(SEEDS[i] + (t * speed * px * (0.7 + 0.6 * SEEDS[i + 1])) / h);
          if (shade(p) !== k) continue;
          const sway = 9 * px * Math.sin(t * (0.5 + SEEDS[i + 1]) + 6 * SEEDS[i + 2]);
          disc(g, x0 + w * cycle(SEEDS[i + 2] + (0.8 * lean * p * h + sway) / w), y0 + p * h, size * px * (0.7 + 0.6 * SEEDS[i + 3]));
        }
        g.fill();
      }
    };
    const white = soft.fade(f, "snow", snow > 0), thick = soft.fade(f, "thick", snow > 1);
    if (white) {
      g.fillStyle = ink("--art-flake");
      drift(many(1500, 160), 0, 30, 2.1, white);
      if (thick) drift(many(900, 240), 200, 22, 1.4, thick * 0.75);
    }

    const mist = soft.fade(f, "fog", fog, 0.8);
    if (mist) {
      const patch = glow(ink("--art-fog"));
      [[0.31, 19], [0.55, -26], [0.77, 22]].forEach(([y, every]) => {
        g.globalAlpha = mist;
        stamp(g, patch, x0 + w * (0.38 + 0.24 * wave(t, 2 * every)), y0 + h * y, w * 0.7, h * 0.17);
      });
    }

    // Wetterleuchten: weich und selten, nie ein Blitzgewitter fürs Auge
    const q = cycle(t, 11), flash = !storm || f.still ? 0 : q > 0.9 && q < 0.93 ? (0.5 * (q - 0.9)) / 0.03 : q >= 0.93 && q < 0.945 ? 0.5 - (0.35 * (q - 0.93)) / 0.015 : q >= 0.945 && q < 0.955 ? 0.15 + (0.2 * (q - 0.945)) / 0.01 : q >= 0.955 ? (0.35 * (1 - q)) / 0.045 : 0;
    if (flash) {
      g.globalAlpha = flash;
      stamp(g, glow("#fff6cf"), x0 + w * 0.3, y0 + h * 0.2, w * 0.7, h * 0.8);
    }
    return wet || flash ? NOW : white || soft.busy ? SLOW : mist || storm ? CALM : REST;
  };
}

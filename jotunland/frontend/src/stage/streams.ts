import type { Tone } from "../components/ui";
import { QUIET_W } from "../format";
import { disc, paced, Soft, type Frame } from "./brush";

/* Strom auf Leitungen: Punkte mit Schweif wandern von der Quelle zum Ziel. Mehr Leistung = schneller und dicker. */

export type { Tone };
export interface Flow {
  key: string;
  /** SVG-Strecke von der Quelle zum Ziel, in den Einheiten der Zeichnung */
  d: string;
  w: number;
  tone: Tone;
  /** Die Leitung gehört nicht zur Zeichnung: mitmalen, auch wenn nichts fließt */
  wire?: boolean;
}

interface Track {
  length: number;
  /** Stützpunkte in gleichem Abstand: x, y, x, y … */
  at: Float32Array;
}

/** Misst eine Strecke aus geraden Stücken und einfachen Bögen (M, L, H, V, Q) */
export function measure(d: string): Track {
  const line: [x: number, y: number, way: number][] = [];
  let x = 0, y = 0, way = 0;
  const go = (nx: number, ny: number) => {
    if (line.length) way += Math.hypot(nx - x, ny - y);
    line.push([(x = nx), (y = ny), way]);
  };
  for (const [, cmd, args] of d.matchAll(/([MLHVQ])([^A-Z]*)/g)) {
    const n = args.match(/-?[\d.]+/g)!.map(Number);
    if (cmd !== "Q") go(cmd === "V" ? x : n[0], cmd === "V" ? n[0] : cmd === "H" ? y : n[1]);
    else for (let i = 1, x0 = x, y0 = y; i <= 16; i++) {
      const q = i / 16, a = (1 - q) ** 2, b = 2 * q * (1 - q), c = q * q;
      go(a * x0 + b * n[0] + c * n[2], a * y0 + b * n[1] + c * n[3]);
    }
  }
  const steps = Math.max(2, Math.ceil(way / 3)), at = new Float32Array(2 * steps + 2);
  for (let i = 0, k = 1; i <= steps; i++) {
    const s = (i / steps) * way;
    while (k < line.length - 1 && line[k][2] < s) k++;
    const [ax, ay, from] = line[k - 1], [bx, by, to] = line[k], q = to > from ? Math.min(1, (s - from) / (to - from)) : 0;
    at.set([ax + (bx - ax) * q, ay + (by - ay) * q], 2 * i);
  }
  return { length: way, at };
}

const tracks = new Map<string, Track & { path: Path2D }>();
function trackOf(d: string) {
  let track = tracks.get(d);
  if (!track) {
    if (tracks.size > 60) tracks.clear(); // beim Verschieben der Schilder entsteht laufend eine neue Strecke
    tracks.set(d, (track = { ...measure(d), path: new Path2D(d) }));
  }
  return track;
}

/** Punkt auf der Strecke, `s` Einheiten nach der Quelle */
export function along({ at, length }: Track, s: number): [number, number] {
  const n = at.length / 2 - 1, f = Math.min(1, Math.max(0, s / length)) * n, i = Math.min(n - 1, Math.floor(f)), r = f - i, k = 2 * i;
  return [at[k] + (at[k + 2] - at[k]) * r, at[k + 1] + (at[k + 3] - at[k + 1]) * r];
}

/** Tempo je Leistung: 50 W kriechen, 400 W gehen, 5 kW eilen */
export const tempo = (w: number) => 0.6 + 0.4 * Math.log2(1 + w / 400);

/** Der Schweif verblasst nach hinten: [Anfang, Ende, Deckkraft, Breite] als Anteil */
const TAIL = [[1, 0.66, 0.16, 0.5], [0.66, 0.33, 0.34, 0.8], [0.33, 0, 0.6, 1.1]];

export class Streams {
  private live = new Map<string, { flow: Flow; way: number }>();
  private soft = new Soft();
  constructor(private o: {
    /** Abstand der Punkte und Tempo bei 400 W, in Einheiten */
    gap: number;
    speed: number;
    /** Halbmesser eines Punkts bei kleiner Leistung: mindestens so viele Einheiten und so viele CSS-Pixel */
    dot: [units: number, px: number];
    /** Farbe des Rands, der die Punkte von der Zeichnung abhebt */
    ring?: string;
  }) {}

  set(flows: Flow[]) {
    const old = this.live;
    this.live = new Map(flows.map((flow) => [flow.key, { flow, way: old.get(flow.key)?.way ?? 0 }]));
  }

  /** `only`: nur Strom dieser Farbe zeigen, der andere verblasst. Sagt, wann das nächste Bild nötig ist. */
  paint(f: Frame, only?: Tone): number {
    const { g, dt, px, ink, still } = f, { gap, speed, dot, ring } = this.o;
    let fastest = 0;
    for (const l of this.live.values()) {
      const { key, d, w, tone, wire } = l.flow, track = trackOf(d), { length, path } = track, on = w >= QUIET_W;
      g.lineCap = g.lineJoin = "round";
      if (wire) {
        g.globalAlpha = 1;
        g.strokeStyle = ink("--art-wire");
        g.lineWidth = 2.5;
        g.stroke(path);
      }
      const show = this.soft.to(f, key, on ? (only && only !== tone ? 0.12 : 1) : 0, 0.18, 0);
      if (!show) continue;
      const strength = this.soft.to(f, `${key}:w`, on ? tempo(w) : 0.6, 0.5), color = ink(`--${tone}`);
      const r = Math.max(dot[0], dot[1] * px) * (0.85 + 0.25 * Math.min(2.2, strength)), step = length / Math.max(1, Math.round(length / Math.max(gap, r * 5)));
      g.strokeStyle = g.fillStyle = color;
      // Unter Strom trägt die ganze Leitung die Farbe der Quelle
      g.globalAlpha = show * 0.32;
      g.lineWidth = Math.max(2.5, 1.7 * px);
      g.stroke(path);
      g.globalAlpha = show;
      if (still) {
        // Pfeile sagen die Richtung auch ohne Bewegung
        g.lineWidth = Math.max(2, 1.6 * px);
        g.beginPath();
        for (let s = step / 2; s < length; s += step) {
          const [x, y] = along(track, s + r), [bx, by] = along(track, s - r), a = Math.atan2(y - by, x - bx);
          g.moveTo(x - 1.9 * r * Math.cos(a - 0.65), y - 1.9 * r * Math.sin(a - 0.65));
          g.lineTo(x, y);
          g.lineTo(x - 1.9 * r * Math.cos(a + 0.65), y - 1.9 * r * Math.sin(a + 0.65));
        }
        g.stroke();
        continue;
      }
      fastest = Math.max(fastest, (speed * strength) / px);
      l.way = (l.way + speed * strength * dt) % step;
      const tail = r * 6.5;
      g.lineCap = "butt";
      for (const [a, b, alpha, width] of TAIL) {
        g.beginPath();
        for (let s = l.way; s < length + tail; s += step) {
          if (s - tail * b <= 0 || s - tail * a >= length) continue;
          g.moveTo(...along(track, s - tail * a));
          g.lineTo(...along(track, s - tail * b));
        }
        g.globalAlpha = show * alpha;
        g.lineWidth = r * width;
        g.stroke();
      }
      g.globalAlpha = show;
      // Am Anfang wächst der Punkt aus der Quelle, am Ende verschwindet er im Ziel
      for (const [more, fill] of ring ? [[1.1 * px, ink(ring)], [0, color]] as const : [[0, color]] as const) {
        g.fillStyle = fill;
        g.beginPath();
        for (let s = l.way; s < length; s += step) {
          const size = Math.min(1, s / (2 * r), (length - s) / (1.5 * r));
          if (size > 0.05) disc(g, ...along(track, s), (r + more) * size);
        }
        g.fill();
      }
    }
    return paced(fastest);
  }
}

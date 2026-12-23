/* Handwerkszeug der Maler. Alles unter `stage/` kann in einem eigenen Thread laufen und kennt weder React noch die Seite. */

export interface Frame {
  /** gemalt wird in den Einheiten der Zeichnung, auf der die Fläche liegt */
  g: CanvasRenderingContext2D;
  /** Sekunden, die sich hier schon etwas bewegt, und Sekunden seit dem letzten Bild */
  t: number;
  dt: number;
  /** Farbe einer CSS-Variable aus `INKS` */
  ink: (name: string) => string;
  /** sichtbarer Ausschnitt: links, oben, rechts, unten */
  box: [number, number, number, number];
  /** Einheiten je CSS-Pixel – für alles, was auf jedem Bildschirm gleich groß sein soll */
  px: number;
  /** ohne Bewegung: ein Standbild, das trotzdem alles sagt */
  still: boolean;
  /** false: Das Gerät kommt nicht mit, nur noch das Wichtigste malen */
  rich: boolean;
}
export interface Painter<T> {
  set(data: T): void;
  /** Malt ein Bild und sagt, in wie vielen Millisekunden es das nächste braucht: `NOW`, `SLOW`, `CALM` oder `REST` */
  paint(f: Frame): number;
}

export const NOW = 0;
/** Was gemächlich wandert, sieht mit 30 Bildern je Sekunde genauso aus und kostet halb so viel Akku */
export const SLOW = 33;
/** Für Wolken und Blätter genügen noch weniger */
export const CALM = 80;
export const REST = Infinity;
/** Takt zu einem Tempo in CSS-Pixeln je Sekunde: bis anderthalb Pixel je Bild sieht das Auge keinen Sprung */
export const paced = (speed: number) => (speed > 48 ? NOW : speed > 0 ? SLOW : REST);

/** Farben aus styles.css, mit denen gemalt wird. Die Seite schickt ihre Werte mit (hell, dunkel, Nacht im Hausbild). */
export const INKS = [
  ...["sun", "water", "battery", "car", "heat", "grid", "house", "surface", "battery-soft", "battery-fill"],
  ...["line", "wire", "leaf", "leaf-shade", "gold", "gold-shade", "smoke", "cloud", "cloud-line", "cloud-dark", "star", "rain", "flake", "fog"].map((x) => `art-${x}`),
].map((x) => `--${x}`);

/** Nähert sich dem Ziel, erst schnell, dann sanft; `tau` = Sekunden, bis zwei Drittel geschafft sind */
export const ease = (from: number, to: number, dt: number, tau: number) => (Math.abs(to - from) < 0.004 ? to : to + (from - to) * Math.exp(-dt / tau));
/** 0 → 1 → 0 im Lauf von `every` Sekunden */
export const wave = (t: number, every = 1) => 0.5 - 0.5 * Math.cos((2 * Math.PI * t) / every);
/** Fortschritt 0–1 in einem Kreislauf von `every` Sekunden */
export const cycle = (t: number, every = 1) => (((t / every) % 1) + 1) % 1;

/** Merkt sich Werte über die Bilder hinweg und führt sie weich zum Ziel, statt zu springen */
export class Soft {
  /** Ist noch etwas unterwegs? Vor jedem Bild zurücksetzen. */
  busy = false;
  private at: Record<string, number> = {};
  /** `from`: Startwert beim ersten Mal, sonst gleich das Ziel */
  to(f: Frame, key: string, goal: number, tau = 0.3, from = goal): number {
    const v = f.still ? goal : ease(this.at[key] ?? from, goal, f.dt, tau);
    if (v !== goal) this.busy = true;
    return (this.at[key] = v);
  }
  /** ein- oder ausblenden */
  fade = (f: Frame, key: string, on: boolean, tau?: number) => this.to(f, key, +on, tau, 0);
}

type Img = HTMLCanvasElement | OffscreenCanvas;
const glows = new Map<string, Img>();
/** Weicher Fleck in einer Farbe, bis `core` (0–1) voll gedeckt. Einmal gemalt, danach nur noch kopiert: Weichzeichnen in jedem Bild ist teuer. */
export function glow(color: string, core = 0): Img {
  const key = `${color}|${core}`;
  let c = glows.get(key);
  if (c) return c;
  c = typeof document === "undefined" ? new OffscreenCanvas(64, 64) : Object.assign(document.createElement("canvas"), { width: 64, height: 64 });
  const g = c.getContext("2d") as CanvasRenderingContext2D, fade = g.createRadialGradient(32, 32, 32 * core, 32, 32, 32);
  fade.addColorStop(0, "#000");
  fade.addColorStop(1, "rgba(0, 0, 0, 0)");
  g.fillStyle = color;
  g.fillRect(0, 0, 64, 64);
  g.globalCompositeOperation = "destination-in";
  g.fillStyle = fade;
  g.fillRect(0, 0, 64, 64);
  if (glows.size > 40) glows.clear();
  glows.set(key, c);
  return c;
}
/** Bild um einen Mittelpunkt */
export const stamp = (g: CanvasRenderingContext2D, img: Img, x: number, y: number, rx: number, ry = rx) => g.drawImage(img, x - rx, y - ry, rx * 2, ry * 2);
/** Kreis zum laufenden Zug hinzufügen; gefüllt wird alles auf einmal */
export const disc = (g: CanvasRenderingContext2D, x: number, y: number, r: number) => (g.moveTo(x + r, y), g.arc(x, y, r, 0, 2 * Math.PI));

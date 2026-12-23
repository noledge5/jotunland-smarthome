import { CALM, NOW, REST, type Painter } from "./brush";
import { flowPainter } from "./flow";
import { housePainter } from "./house";
import { skyPainter } from "./sky";

/* Die Bühne malt alles, was sich ständig bewegt. Einzeln bewegte Elemente mit Masken und Weichzeichnern kosten je eine
   eigene Ebene – in Safari halbierte das die Bildrate der ganzen Seite. Alle Flächen teilen sich einen Takt: Er ruht,
   wenn nichts zu sehen ist, und tut weniger, wenn das Gerät nicht mitkommt. Was sie wissen muss, bekommt sie als
   Nachricht von `components/Stage`. */

const PAINTERS = { sky: skyPainter, house: housePainter, flow: flowPainter };
export type Kind = keyof typeof PAINTERS;
type Data = { [K in Kind]: Parameters<ReturnType<(typeof PAINTERS)[K]>["set"]>[0] };
export type DataOf<K extends Kind> = Data[K];

/** Lage der Fläche */
export interface Place {
  /** Größe in CSS-Pixeln und Bildpunkte je CSS-Pixel */
  w: number;
  h: number;
  sharp: number;
  /** linke obere Ecke in den Einheiten der Zeichnung, und Einheiten je CSS-Pixel */
  x: number;
  y: number;
  px: number;
}
export interface Look {
  still: boolean;
  inks: Record<string, string>;
}
/** Ohne `id` gilt es für alle Flächen und stößt den Takt neu an */
export interface Message {
  id?: number;
  open?: { kind: Kind; canvas: HTMLCanvasElement | OffscreenCanvas };
  data?: unknown;
  place?: Place;
  look?: Look;
  seen?: boolean;
  end?: true;
  /** Alles ruht, solange ein Blatt das Bild verdeckt */
  pause?: boolean;
}

/* ---------------------------------------------------------------- Takt ---- */

export interface Pace {
  /** 2 = alles, 1 = halbe Bildrate, 0 = nur das Wichtigste */
  level: 0 | 1 | 2;
  late: number;
  good: number;
  /** so viele pünktliche Bilder, dann darf es wieder mehr sein */
  trust: number;
}
/** Millisekunden je Bild. 60 Bilder je Sekunde genügen auch, wo das Display 120 kann. */
const GAP = [1000 / 20, 1000 / 30, 1000 / 60];
export const fullPace = (): Pace => ({ level: 2, late: 0, good: 0, trust: 300 });
const isLate = (p: Pace, step: number, want: number) => step > Math.max(GAP[p.level], want) * 1.6;
/** Kommen die Bilder länger später als gewünscht, tut die Bühne weniger */
export function judge(p: Pace, step: number, want = NOW): Pace {
  if (isLate(p, step, want)) {
    if (p.late < 30 || !p.level) return { ...p, late: Math.min(30, p.late + 1), good: Math.max(0, p.good - 10) };
    return { level: (p.level - 1) as Pace["level"], late: 0, good: 0, trust: p.trust * 2 };
  }
  // Vielleicht hat nur das Laden der Seite gestört: später noch einmal versuchen, nach jedem Fehlschlag seltener
  if (p.good + 1 >= p.trust && p.level < 2) return { ...p, level: (p.level + 1) as Pace["level"], late: 0, good: 0 };
  return { ...p, late: Math.max(0, p.late - 0.34), good: p.good + 1 };
}

/** Wie flüssig es zuletzt lief: Anteil pünktlicher Bilder und Stufe (siehe `Pace`) */
export interface Report {
  share: number;
  level: Pace["level"];
}
let tell: (r: Report) => void = () => undefined;
export const onReport = (f: typeof tell) => void (tell = f);
let pace = fullPace(), share = 1, judged = 0;
const report = () => judged > 60 && tell({ share, level: pace.level });

const runs = new Map<number, Run>();
let frame = 0, asked = 0, timer: ReturnType<typeof setTimeout> | undefined, last = 0, paused = false;

function tick(now: number) {
  frame = 0;
  const awake = [...runs.values()].filter((r) => r.awake);
  if (now - last >= GAP[pace.level] - 6 && awake.some((r) => now >= r.due)) {
    last = now;
    // Wer ohnehin bald dran ist, malt gleich mit: Jedes Bild kostet, egal wie viele Flächen sich darin ändern
    for (const r of awake) if (now >= r.due - (r.want === CALM ? 25 : 0)) r.draw(now);
  }
  plan();
}
function ask() {
  asked = performance.now();
  frame = requestAnimationFrame(tick);
}
/** Bestellt das nächste Bild, wenn es jemand braucht */
function plan() {
  // Manche Handys verschlucken ein bestelltes Bild, wenn die App im Hintergrund war
  if (frame && performance.now() - asked < 1000) return;
  frame = 0;
  clearTimeout(timer);
  let due = REST;
  for (const r of runs.values()) if (r.awake) due = Math.min(due, r.due);
  if (due === REST) return;
  const wait = due - performance.now();
  if (wait < 20) ask();
  else timer = setTimeout(ask, wait - 10);
}

/* -------------------------------------------------------------- Fläche ---- */

/** Mehr Bildpunkte als nötig kosten nur Zeit; ein Handy malt trotzdem in voller Schärfe */
const PIXELS = [0.5e6, 0.9e6, 2.4e6];

class Run {
  due = 0;
  /** so bald wollte der Maler das nächste Bild */
  want = REST;
  private g: CanvasRenderingContext2D;
  private painter: Painter<unknown>;
  private place?: Place;
  private look: Look = { still: false, inks: {} };
  private seen = true;
  private level = pace.level;
  private t = 0;
  private before = 0;
  /** Bildpunkte je Einheit der Zeichnung */
  private k = 1;

  constructor(private c: HTMLCanvasElement | OffscreenCanvas, kind: Kind) {
    this.g = c.getContext("2d") as CanvasRenderingContext2D;
    this.painter = PAINTERS[kind]() as Painter<unknown>;
  }
  get awake() {
    return this.seen && !paused && this.due < REST && !!this.place;
  }
  take({ data, place, look, seen }: Message) {
    if (seen !== undefined) this.seen = seen;
    if (data) this.painter.set(data);
    if (look) this.look = look;
    if (data || look) this.due = 0;
    if (!place) return;
    this.place = place;
    this.fit();
    this.draw(performance.now()); // die neue Größe hat die Fläche geleert
  }
  private fit() {
    const { w, h, sharp, px } = this.place!, { c } = this;
    const ratio = Math.min(sharp, Math.sqrt(PIXELS[pace.level] / (w * h))), wide = Math.round(w * ratio), high = Math.round(h * ratio);
    this.level = pace.level;
    this.k = ratio / px;
    if (c.width !== wide) c.width = wide;
    if (c.height !== high) c.height = high;
  }
  draw(now: number) {
    const step = now - this.before;
    // Pausen im Hintergrund und zwischen seltenen Bildern sagen nichts über das Gerät
    if (this.want < CALM && step < 400) {
      const { level } = pace;
      share += (+!isLate(pace, step, this.want) - share) * 0.02;
      judged++;
      pace = judge(pace, step, this.want);
      if (pace.level !== level) report();
    }
    if (this.level !== pace.level) this.fit();
    const { c, g, k, look } = this, { x, y, px } = this.place!;
    const dt = this.before ? Math.min(0.1, Math.max(0, step / 1000)) : 0;
    this.before = now;
    this.t += dt;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.clearRect(0, 0, c.width, c.height);
    g.setTransform(k, 0, 0, k, -x * k, -y * k);
    const wait = this.painter.paint({ g, dt, t: this.t, px, still: look.still, rich: pace.level > 0, box: [x, y, x + c.width / k, y + c.height / k], ink: (name) => look.inks[name] || "transparent" });
    this.want = look.still ? REST : wait;
    this.due = now + this.want - 6;
  }
}

export function perform(m: Message) {
  if (m.pause !== undefined) paused = m.pause;
  if (m.id === undefined) asked = 0;
  else if (m.end) {
    runs.delete(m.id);
    report();
  } else {
    if (m.open) runs.set(m.id, new Run(m.open.canvas, m.open.kind));
    runs.get(m.id)?.take(m);
  }
  plan();
}

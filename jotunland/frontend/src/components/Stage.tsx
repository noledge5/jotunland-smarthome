import { useEffect, useRef } from "react";
import { createStore } from "../ha/store";
import { load } from "../load";
import { INKS } from "../stage/brush";
import type { DataOf, Kind, Look, Message, Place, Report } from "../stage/engine";
import type { News } from "../stage/worker";
import { still } from "./motion";

/* Verbindung zur Bühne (`stage/`). In Chrome und der Android-App malt ein eigener Thread: So fließt der Strom ruhig
   weiter, während die Seite rechnet, und das Malen hält kein Tippen und Scrollen auf. Überall sonst malt die Seite
   selbst – der Safari-Kern stürzte beim Malen im Thread ab. */
const OWN_THREAD = /Chrome\/\d{3}/.test(navigator.userAgent) && "transferControlToOffscreen" in HTMLCanvasElement.prototype;

/** Wie flüssig es zuletzt lief; undefined, solange noch nichts zu sehen war */
export const reportStore = createStore<Report | undefined>(undefined);

let worker: Worker | undefined;
/** nimmt Nachrichten an, sobald jemand malt */
let send: ((m: Message, move?: Transferable[]) => void) | undefined;
const surfaces = new Set<Surface>();
const root = document.documentElement;

function ready(to: typeof send) {
  send = to;
  send!({ pause: covered() });
  for (const s of surfaces) s.open();
}

let begun = false;
function begin() {
  if (begun) return;
  begun = true;
  let late: number | undefined;
  const onPage = async () => {
    window.clearTimeout(late);
    worker?.terminate();
    worker = send = undefined;
    const { onReport, perform } = await load(() => import("../stage/engine"));
    onReport(reportStore.set);
    ready((m) => {
      try {
        perform(m);
      } catch (err) {
        console.error("Hausbild", err); // ohne Bewegung, aber alles andere läuft weiter
      }
    });
  };
  if (!OWN_THREAD) void onPage();
  else {
    const w = (worker = new Worker(new URL("../stage/worker.ts", import.meta.url), { type: "module" }));
    // Im Hintergrund bekommt auch ein gesunder Thread keine Bilder
    const giveUp = () => (document.hidden ? wait() : void onPage()), wait = () => void (late = window.setTimeout(giveUp, 6000));
    wait();
    w.onerror = () => worker && void onPage();
    w.onmessage = ({ data }: MessageEvent<News>) => {
      if (data !== "ready") return reportStore.set(data);
      window.clearTimeout(late);
      ready((m, move = []) => w.postMessage(m, move));
    };
  }

  // Hell/Dunkel, Bewegung an/aus, Blatt auf/zu
  let hidden = covered();
  new MutationObserver(() => {
    if (hidden !== covered()) send?.({ pause: (hidden = covered()) });
    for (const s of surfaces) s.show();
  }).observe(root, { attributes: true, attributeFilter: ["data-theme", "data-motion", "class"] });
  // Aus dem Hintergrund zurück oder angetippt: Der Takt läuft weiter, auch wenn das Handy ein Bild verschluckt hat
  const nudge = () => send?.({});
  document.addEventListener("visibilitychange", nudge);
  for (const type of ["pageshow", "focus", "pointerdown"]) window.addEventListener(type, nudge, { passive: true });
}
/** Hinter einem offenen Blatt ruht das Bild, damit das Blatt flüssig aufgeht */
const covered = () => root.classList.contains("sheet-open");

let count = 0;
class Surface {
  private id = ++count;
  private canvas?: HTMLCanvasElement;
  private data?: unknown;
  private view = [0, 0, 1];
  private seen = true;
  private place?: Place;
  private look?: string;
  private size = new ResizeObserver(() => this.fit());
  private sight = new IntersectionObserver((list) => {
    // Kommen mehrere Meldungen auf einmal, zählt die jüngste
    this.tell({ seen: (this.seen = list[list.length - 1].isIntersecting) });
  });

  constructor(private host: HTMLElement, private kind: Kind) {
    surfaces.add(this);
    this.size.observe(host);
    this.sight.observe(host);
    begin();
  }
  private tell(m: Message) {
    if (this.canvas) send?.({ ...m, id: this.id });
  }
  /** Neue Fläche für den, der ab jetzt malt */
  open() {
    if (!send || !this.place || !surfaces.has(this)) return;
    this.canvas?.remove();
    const c = (this.canvas = this.host.appendChild(document.createElement("canvas")));
    const canvas = worker ? c.transferControlToOffscreen() : c, look = this.colors();
    this.look = JSON.stringify(look);
    send({ id: this.id, open: { kind: this.kind, canvas }, data: this.data, look, place: this.place, seen: this.seen }, worker && [canvas as OffscreenCanvas]);
  }
  update(data: unknown, view: number[]) {
    const moved = view.some((v, i) => v !== this.view[i]);
    this.data = data;
    this.view = view;
    this.tell({ data });
    if (moved && this.place) this.fit();
  }
  private colors(): Look {
    const style = getComputedStyle(this.host);
    return { still: still(), inks: Object.fromEntries(INKS.map((name) => [name, style.getPropertyValue(name).trim()])) };
  }
  /** Farben und „Bewegung aus“ melden, wenn sie sich geändert haben */
  show() {
    if (!this.canvas) return;
    const look = this.colors(), known = JSON.stringify(look);
    if (known === this.look) return;
    this.look = known;
    this.tell({ look });
  }
  private fit() {
    const box = this.host.getBoundingClientRect(), art = this.host.parentElement!.getBoundingClientRect(), [x, y, width] = this.view;
    if (!art.width || !box.height) return; // noch ohne Größe – der ResizeObserver meldet sich wieder
    const px = width / art.width, first = !this.place;
    this.place = { w: box.width, h: box.height, sharp: window.devicePixelRatio || 1, x: x + (box.left - art.left) * px, y: y + (box.top - art.top) * px, px };
    // Auch das Anlegen kostet Zeit: Erst soll die Seite dastehen, dann kommt Bewegung hinein
    if (first) setTimeout(() => this.canvas || this.open());
    else this.tell({ place: this.place });
  }
  end() {
    this.size.disconnect();
    this.sight.disconnect();
    surfaces.delete(this);
    this.tell({ end: true });
    this.canvas?.remove();
  }
}

/** Zeichenfläche über (oder hinter) einer Zeichnung im selben Kasten. `x`, `y` und `width` sind deren Ausschnitt. */
export function Stage<K extends Kind>({ kind, data, x = 0, y = 0, width, mood, className = "" }: {
  kind: K;
  data: DataOf<K>;
  x?: number;
  y?: number;
  width: number;
  /** wechselt, wenn ringsum andere Farben gelten (nachts im Hausbild) */
  mood?: string;
  className?: string;
}) {
  const host = useRef<HTMLDivElement>(null), surface = useRef<Surface>(undefined);
  useEffect(() => {
    const s = (surface.current = new Surface(host.current!, kind));
    return () => s.end();
  }, [kind]);
  useEffect(() => surface.current?.update(data, [x, y, width]), [kind, data, x, y, width]);
  useEffect(() => surface.current?.show(), [mood]);
  return <div ref={host} className={`stage ${className}`} aria-hidden="true" />;
}

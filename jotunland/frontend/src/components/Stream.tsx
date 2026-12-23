import { useEffect, useMemo, useRef, type CSSProperties } from "react";
import { QUIET_W } from "../energy";
import { still } from "./motion";
import type { Tone } from "./ui";

/* Strom auf einer Leitung. Jeder Punkt ist eine eigene Ebene, die die Grafikkarte verschiebt: Gestrichelte, bewegte
   SVG-Linien müsste der Hauptthread sechzigmal in der Sekunde neu zeichnen – auf dem Handy kostet das Akku. */

interface Track {
  length: number;
  frames: Keyframe[];
}
const tracks = new Map<string, Track>();

/** Stützpunkte entlang einer SVG-Strecke, in Fahrtrichtung gedreht; am Anfang und Ende blendet der Punkt ein und aus */
function trackOf(d: string): Track {
  const known = tracks.get(d);
  if (known) return known;
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", d);
  const length = path.getTotalLength(), n = Math.min(48, Math.max(4, Math.ceil(length / 6)));
  let turn = 0;
  const frames = Array.from({ length: n + 1 }, (_, i) => {
    const at = (i / n) * length, p = path.getPointAtLength(at), a = path.getPointAtLength(Math.max(0, at - 1)), b = path.getPointAtLength(Math.min(length, at + 1));
    const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    turn = i ? turn + ((((angle - turn) % 360) + 540) % 360) - 180 : angle; // immer der kurze Weg, nie einmal herum
    return { offset: i / n, opacity: Math.min(1, at / 7, (length - at) / 5), transform: `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) rotate(${turn.toFixed(1)}deg)` };
  });
  const track = { length, frames };
  if (tracks.size > 60) tracks.clear(); // beim Verschieben der Schilder entsteht laufend eine neue Strecke
  tracks.set(d, track);
  return track;
}

/** Mehr Leistung = schneller und dicker. d in den Einheiten der Zeichnung, deren Maßstab die Ebene darüber setzt. */
export function Stream({ d, w, tone, run, gap = 34, size = 4.5 }: { d: string; w: number; tone: Tone; /** sichtbar */ run: boolean; gap?: number; /** Punkt bei kleiner Leistung */ size?: number }) {
  const on = w >= QUIET_W;
  const ref = useRef<HTMLDivElement>(null), list = useRef<Animation[]>([]);
  const track = useMemo(() => trackOf(d), [d]);
  const count = Math.max(2, Math.round(track.length / gap));
  const ever = useRef(on);
  ever.current ||= on;
  const rate = 0.5 * (1 + Math.log2(1 + w / 400));
  useEffect(() => {
    if (!ever.current) return;
    const duration = track.length * 40;
    list.current = [...ref.current!.children].map((el, i) => {
      const a = el.animate(track.frames, { duration, iterations: Infinity });
      a.pause();
      a.currentTime = ((i + 0.5) / count) * duration;
      return a;
    });
    return () => list.current.forEach((a) => a.cancel());
  }, [track, count, ever.current]);
  useEffect(() => {
    if (on) list.current.forEach((a) => (a.playbackRate = rate)); // ändert das Tempo, ohne dass die Punkte springen
  }, [rate, on, track, count]);
  useEffect(() => {
    if (on && run) {
      if (!still()) list.current.forEach((a) => a.play());
      return;
    }
    const t = window.setTimeout(() => list.current.forEach((a) => a.pause()), run ? 600 : 0); // erst ausblenden
    return () => window.clearTimeout(t);
  }, [on, run, track, count]);
  return (
    <div ref={ref} className="stream" data-tone={tone} data-on={on || undefined} style={{ "--w": `${(size + Math.min(1, w / 5000) * 3).toFixed(1)}px` } as CSSProperties}>
      {ever.current && Array.from({ length: count }, (_, i) => <i key={i} />)}
    </div>
  );
}

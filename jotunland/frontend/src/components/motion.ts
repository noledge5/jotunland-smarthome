import { useEffect, useLayoutEffect, useRef, useState } from "react";

/* Bewegung am React-Baum vorbei: nichts davon zeichnet bei jedem Bild die Oberfläche neu */

/** Ist das Element zu sehen? */
export function useOnScreen<T extends Element>() {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(true);
  useEffect(() => {
    // Kommen mehrere Meldungen auf einmal (die Seite hing kurz), zählt die jüngste
    const o = new IntersectionObserver((list) => setSeen(list[list.length - 1].isIntersecting));
    o.observe(ref.current!);
    return () => o.disconnect();
  }, []);
  return [ref, seen] as const;
}

/** Keine Bewegung: vom Gerät gewünscht oder unter „Mehr“ ausgeschaltet (siehe `theme.ts`) */
export const still = () => document.documentElement.dataset.motion === "aus";

/** Element, dessen Zahl zum neuen Wert hinläuft statt zu springen */
export function useCount<T extends Element>(value: number | undefined, text: (v?: number) => string) {
  const ref = useRef<T>(null), shown = useRef(value);
  useLayoutEffect(() => {
    const el = ref.current!, from = shown.current;
    const show = (v?: number) => {
      shown.current = v;
      el.textContent = text(v);
    };
    if (value === undefined || from === undefined || from === value || document.hidden || still()) return show(value);
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const p = Math.min(1, Math.max(0, now - start) / 700);
      show(p < 1 ? from + (value - from) * (1 - (1 - p) ** 3) : value);
      if (p < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return ref;
}

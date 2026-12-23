import { useEffect, useLayoutEffect, useRef, useState } from "react";

/* Bewegung am React-Baum vorbei: nichts davon zeichnet bei jedem Bild die Oberfläche neu */

/** Ist das Element zu sehen? Bewegung läuft nur dann – das spart Akku. Die Klasse „paused“ hält CSS-Animationen darin an. */
export function useOnScreen<T extends Element>() {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(true);
  useEffect(() => {
    const el = ref.current!;
    const o = new IntersectionObserver(([x]) => {
      el.classList.toggle("paused", !x.isIntersecting);
      setSeen(x.isIntersecting);
    });
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return [ref, seen] as const;
}

/** Maßstab einer Zeichnung: gemessene Breite geteilt durch ihre eigene */
export function useScale<T extends Element>(width: number) {
  const ref = useRef<T>(null);
  const [scale, setScale] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current!, measure = () => setScale(Math.round((el.getBoundingClientRect().width / width) * 1000) / 1000);
    measure();
    const o = new ResizeObserver(measure);
    o.observe(el);
    return () => o.disconnect();
  }, [width]);
  return [ref, scale] as const;
}

export const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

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

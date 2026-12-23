import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { GripVertical } from "lucide-react";
import { haptic } from "./ui";

interface Drag {
  from: number;
  to: number;
  /** Verschiebung der gezogenen Zeile */
  dy: number;
  /** losgelassen: gleitet an ihren Platz */
  settle?: boolean;
}

/** Liste, deren Zeilen sich am Griff verschieben lassen – ziehen oder Pfeiltasten */
export function Sortable<T>({ items, onMove, children }: { items: T[]; onMove: (from: number, to: number) => void; children: (x: T, i: number) => ReactNode }) {
  const list = useRef<HTMLOListElement>(null);
  const grab = useRef<{ id: number; y: number; rows: { top: number; bottom: number }[] } | null>(null);
  const [drag, setDrag] = useState<Drag>();
  const [said, setSaid] = useState("");

  const down = (e: PointerEvent, i: number) => {
    if (e.button > 0 || drag) return;
    grab.current = { id: e.pointerId, y: e.clientY, rows: [...list.current!.children].map((x) => x.getBoundingClientRect()) };
    e.currentTarget.setPointerCapture(e.pointerId);
    haptic();
    setDrag({ from: i, to: i, dy: 0 });
  };
  const move = (e: PointerEvent) => {
    const g = grab.current;
    if (!g || !drag || g.id !== e.pointerId) return;
    const me = g.rows[drag.from], last = g.rows[g.rows.length - 1];
    const dy = Math.max(g.rows[0].top - me.top - 8, Math.min(last.bottom - me.bottom + 8, e.clientY - g.y));
    const mid = (me.top + me.bottom) / 2 + dy;
    let to = drag.from;
    g.rows.forEach((r, j) => {
      const m = (r.top + r.bottom) / 2;
      if (j < drag.from && mid < m) to = Math.min(to, j);
      if (j > drag.from && mid > m) to = Math.max(to, j);
    });
    if (to !== drag.to) haptic();
    setDrag({ ...drag, to, dy });
  };
  const up = (keep: boolean) => {
    const g = grab.current;
    if (!g || !drag) return;
    grab.current = null;
    const { from } = drag, to = keep ? drag.to : from, a = g.rows[from], b = g.rows[to];
    setDrag({ from, to, dy: to > from ? b.bottom - a.bottom : b.top - a.top, settle: true });
    window.setTimeout(() => {
      setDrag(undefined);
      if (to !== from) onMove(from, to);
    }, 160);
  };
  const key = (e: KeyboardEvent, i: number) => {
    const to = e.key === "ArrowUp" ? i - 1 : e.key === "ArrowDown" ? i + 1 : -1;
    if (to < 0 || to >= items.length) return;
    e.preventDefault();
    onMove(i, to);
    setSaid(`Jetzt an Stelle ${to + 1} von ${items.length}`);
    // Die Zeilen bleiben stehen, nur ihr Inhalt wandert – der Fokus geht mit
    list.current!.children[to].querySelector<HTMLElement>(".grip")?.focus();
  };
  const style = (i: number): CSSProperties | undefined => {
    if (!drag) return undefined;
    if (i === drag.from) return { transform: `translateY(${drag.dy}px)` };
    const g = grab.current?.rows ?? rows.current;
    const size = g[drag.from].bottom - g[drag.from].top + (g[1].top - g[0].bottom);
    return { transform: `translateY(${i > drag.from && i <= drag.to ? -size : i < drag.from && i >= drag.to ? size : 0}px)` };
  };
  // Beim Einrasten ist der Griff schon los, die Maße werden aber noch gebraucht
  const rows = useRef<{ top: number; bottom: number }[]>([]);
  if (grab.current) rows.current = grab.current.rows;

  return (
    <>
      <ol ref={list} className={drag ? "sorting" : undefined}>
        {items.map((x, i) => (
          <li key={i} className={drag?.from === i ? (drag.settle ? "dragged settle" : "dragged") : undefined} style={style(i)}>
            {children(x, i)}
            {items.length > 1 && (
              <button
                type="button" className="icon-btn grip" aria-label="Verschieben: ziehen oder Pfeiltasten"
                onPointerDown={(e) => down(e, i)} onPointerMove={move} onPointerUp={() => up(true)} onPointerCancel={() => up(false)} onKeyDown={(e) => key(e, i)}
              ><GripVertical size={18} /></button>
            )}
          </li>
        ))}
      </ol>
      <span className="sr-only" role="status">{said}</span>
    </>
  );
}

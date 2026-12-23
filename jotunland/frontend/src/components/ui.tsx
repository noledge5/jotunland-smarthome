import { Component, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { LucideIcon } from "lucide-react";
import { ChevronLeft, Hand, TriangleAlert, X } from "lucide-react";
import { onBackButton } from "../backButton";
import { createStore } from "../ha/store";
import { still } from "./motion";

export type Tone = "sun" | "heat" | "water" | "car" | "battery" | "grid" | "house";

/** Kurzes Tippgefühl: über die Home-Assistant-App (iPhone/Android), sonst Vibration */
export function haptic(kind: "light" | "success" | "warning" = "light") {
  try {
    const top = window.parent as Window & typeof globalThis;
    top.dispatchEvent(new top.CustomEvent("haptic", { detail: kind }));
  } catch {
    /* nicht in Home Assistant eingebettet */
  }
}

export function Card({ title, icon: Icon, action, children, className = "", tone, sub }: {
  title?: ReactNode;
  sub?: ReactNode;
  icon?: LucideIcon;
  action?: ReactNode;
  children?: ReactNode;
  className?: string;
  tone?: Tone;
}) {
  return (
    <section className={`card ${className}`} data-tone={tone}>
      {(title || action) && (
        <header className="card-head">
          {Icon && <span className="icon-disc"><Icon size={18} /></span>}
          <div className="card-title">
            <h2>{title}</h2>
            {sub && <small>{sub}</small>}
          </div>
          {action && <div className="card-action">{action}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function Toggle({ on, onChange, disabled, label, busy }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string; busy?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      aria-busy={busy || undefined}
      className={`toggle ${on ? "on" : ""} ${busy ? "sending" : ""}`}
      disabled={disabled}
      onClick={(ev) => {
        ev.stopPropagation();
        haptic();
        onChange(!on);
      }}
    >
      <span />
    </button>
  );
}

export function Stat({ label, value, sub, big }: { label: string; value: ReactNode; sub?: ReactNode; big?: boolean }) {
  return (
    <div className={`stat ${big ? "big" : ""}`}>
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

/** merkt sich beim Einsetzen Richtung und Vorgänger – so bewegen sich nur Ziffern, die neu sind */
function RollChar({ ch, dir, old }: { ch: string; dir: number; old?: string }) {
  const [from] = useState({ dir, old });
  if (!from.dir) return <span>{ch}</span>;
  return <span className="roll" style={{ ["--d" as string]: from.dir } as CSSProperties}><span>{ch}</span><i>{from.old}</i></span>;
}
const figure = (t: string) => parseFloat(t.replace(/\./g, "").replace(",", ".")) || 0;

/** Messwert, dessen Ziffern beim Ändern weiterrollen: nach oben, wenn er steigt, sonst nach unten */
export function Roll({ text }: { text: string }) {
  const [s, setS] = useState({ text, dir: 0, old: "" });
  if (s.text !== text) setS({ text, dir: figure(text) >= figure(s.text) ? 1 : -1, old: s.text });
  return (
    <>
      <span className="sr-only">{text}</span>
      <span className="rolls" aria-hidden="true">{[...text].map((ch, i) => <RollChar key={`${text.length - i}${ch}`} ch={ch} dir={s.dir} old={s.old.at(i - text.length)} />)}</span>
    </>
  );
}

const tipStore = createStore<Record<string, boolean>>({});
const tipKey = (id: string) => `jotunland.tipp.${id}`;
/** Der Tipp hat gewirkt und kommt auf diesem Gerät nicht wieder */
export function tipDone(id: string) {
  if (tipStore.get()[id]) return;
  tipStore.set((t) => ({ ...t, [id]: true }));
  try {
    localStorage.setItem(tipKey(id), "1");
  } catch {
    /* egal */
  }
}
/** Kurzer Hinweis auf eine Geste, bis sie einmal benutzt wurde */
export function Tip({ id, children }: { id: string; children: ReactNode }) {
  const gone = tipStore.use()[id];
  const [seen] = useState(() => {
    try {
      return localStorage.getItem(tipKey(id)) === "1";
    } catch {
      return false;
    }
  });
  if (gone || seen) return null;
  return (
    <p className="gesture">
      <Hand size={16} /> <span>{children}</span>
      <button type="button" className="icon-btn" aria-label="Tipp ausblenden" onClick={() => tipDone(id)}><X size={14} /></button>
    </p>
  );
}

/** Legt die helle Fläche unter die Auswahl. Gemessen, weil lange Wörter ihre Spalte breiter machen – und erst alles
    gelesen, dann alles geschrieben, sonst rechnet der Browser die Seite für jede Auswahl einmal neu aus. */
function placeGlides(boxes: Element[]) {
  const at = boxes.map((box) => box.querySelector<HTMLElement>("[aria-checked=true]")).map((el) => el && [el.offsetLeft, el.offsetWidth]);
  (boxes as HTMLElement[]).forEach((box, i) => {
    box.classList.toggle("placed", !!at[i]?.[1]);
    if (!at[i]) return;
    box.style.setProperty("--l", `${at[i][0]}px`);
    box.style.setProperty("--w", `${at[i][1]}px`);
  });
}
// meldet sich auch beim ersten Beobachten, noch bevor das Bild erscheint
let glides: ResizeObserver | undefined;

/** Segmentierte Auswahl. `scroll`: viele Einträge laufen seitlich, statt umzubrechen. */
export function Segments({ options, value, onChange, disabled, label, scroll }: {
  options: { value: string; label: ReactNode }[];
  value?: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  label?: string;
  scroll?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Gewählten Eintrag in den sichtbaren Bereich holen
  useEffect(() => {
    const box = ref.current, el = box?.querySelector<HTMLElement>("[aria-checked=true]");
    if (scroll && box && el) box.scrollTo({ left: el.offsetLeft - (box.clientWidth - el.offsetWidth) / 2, behavior: "smooth" });
  }, [value, scroll]);
  // Die helle Fläche gleitet zur neuen Auswahl, beim Erscheinen der Seite steht sie schon richtig
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box || scroll) return;
    const o = (glides ??= new ResizeObserver((list) => placeGlides(list.map((x) => x.target))));
    o.observe(box);
    const frame = requestAnimationFrame(() => box.classList.add("glides"));
    return () => {
      cancelAnimationFrame(frame);
      o.unobserve(box);
    };
  }, [scroll]);
  const first = useRef(true);
  useLayoutEffect(() => {
    if (!first.current && !scroll) placeGlides([ref.current!]);
    first.current = false;
  }, [value, scroll, options.length]);
  const onKey = (e: KeyboardEvent) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step || disabled) return;
    e.preventDefault();
    const i = options.findIndex((o) => o.value === value);
    const next = options[(i + step + options.length) % options.length];
    onChange(next.value);
    ref.current?.querySelectorAll<HTMLElement>("[role=radio]")[options.indexOf(next)]?.focus();
  };
  // Ohne passende Auswahl (z. B. "unavailable") bleibt die Gruppe trotzdem per Tab erreichbar
  const current = options.some((o) => o.value === value) ? value : options[0]?.value;
  return (
    <div ref={ref} className={`segments ${scroll ? "scroll scroll-x" : ""}`} role="radiogroup" aria-label={label} onKeyDown={onKey} style={{ ["--n" as string]: options.length } as CSSProperties}>
      {!scroll && <i className="segment-glide" aria-hidden="true" />}
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === current ? 0 : -1}
          className="segment"
          disabled={disabled}
          onClick={() => {
            if (o.value === value) return;
            haptic();
            onChange(o.value);
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const clampStep = (v: number, min: number, max: number, step: number) => {
  const decimals = (String(step).split(".")[1] ?? "").length;
  return Math.min(max, Math.max(min, Number((min + Math.round((v - min) / step) * step).toFixed(decimals))));
};

/**
 * Schieberegler, der erst beim Loslassen sendet. Eigener Regler statt <input type=range>:
 * auf dem Handy verstellt sich ein range-Regler schon, wenn man nur über ihn hinweg scrollt.
 * Hier zählt nur eine waagerechte Bewegung oder ein kurzes Antippen.
 */
export function Slider({ value, min, max, step, onCommit, format, disabled, label, tone, marks }: {
  value: number;
  min: number;
  max: number;
  step: number;
  onCommit: (v: number) => void | Promise<unknown>;
  format?: (v: number) => string;
  disabled?: boolean;
  label?: string;
  tone?: Tone | "warm";
  marks?: boolean;
}) {
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; id: number; active: boolean } | null>(null);
  const [local, setLocal] = useState<number>();
  const keyTimer = useRef<number>(undefined);
  const localRef = useRef<number>(undefined);
  localRef.current = local;
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  useEffect(
    () => () => {
      // per Tastatur geändert und Seite sofort verlassen: Wert nicht verlieren
      if (keyTimer.current !== undefined) {
        window.clearTimeout(keyTimer.current);
        if (localRef.current !== undefined) void commitRef.current(localRef.current);
      }
    },
    [],
  );

  const valid = Number.isFinite(value);
  const off = disabled || !valid;
  const shown = local ?? value;
  const p = valid ? Math.max(0, Math.min(1, (shown - min) / (max - min || 1))) : 0;

  const at = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    return clampStep(min + Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * (max - min), min, max, step);
  };
  const commit = (v: number) => {
    setLocal(undefined);
    if (v === value) return;
    haptic();
    void Promise.resolve(onCommit(v)).catch(() => undefined);
  };
  const down = (e: PointerEvent) => {
    if (off || e.button > 0) return;
    drag.current = { x: e.clientX, id: e.pointerId, active: e.pointerType === "mouse" };
    if (drag.current.active) {
      track.current!.setPointerCapture(e.pointerId);
      setLocal(at(e.clientX));
    }
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (!d.active) {
      if (Math.abs(e.clientX - d.x) < 6) return;
      d.active = true;
      track.current!.setPointerCapture(e.pointerId);
    }
    setLocal(at(e.clientX));
  };
  const up = (e: PointerEvent) => {
    if (drag.current?.id !== e.pointerId) return;
    drag.current = null;
    commit(at(e.clientX));
  };
  // Der Browser hat die Geste als Scrollen übernommen → nichts senden
  const cancel = () => {
    drag.current = null;
    setLocal(undefined);
  };
  const key = (e: KeyboardEvent) => {
    if (off) return;
    const big = Math.max(step, (max - min) / 10);
    const d = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step, PageUp: big, PageDown: -big }[e.key];
    const next = e.key === "Home" ? min : e.key === "End" ? max : d === undefined ? undefined : clampStep(shown + d, min, max, step);
    if (next === undefined) return;
    e.preventDefault();
    setLocal(next);
    window.clearTimeout(keyTimer.current);
    keyTimer.current = window.setTimeout(() => {
      keyTimer.current = undefined;
      commit(next);
    }, 500);
  };
  const text = !valid ? "–" : format ? format(shown) : String(shown);
  return (
    <div className={`slider ${off ? "off" : ""} ${local !== undefined ? "active" : ""}`} data-tone={tone}>
      <div
        ref={track}
        className="slider-track"
        role="slider"
        tabIndex={off ? -1 : 0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={valid ? shown : undefined}
        aria-valuetext={text}
        aria-disabled={off || undefined}
        style={{ ["--p" as string]: p } as CSSProperties}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={cancel}
        onKeyDown={key}
      >
        <span className="slider-rail"><span className="slider-fill" /></span>
        {marks && Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => <i key={i} style={{ ["--m" as string]: i / Math.round((max - min) / step) } as CSSProperties} />)}
        <span className="slider-thumb" />
      </div>
      <output className="slider-value">{text}</output>
    </div>
  );
}

export function Bar({ value, max = 100, tone }: { value?: number; max?: number; tone?: string }) {
  const p = value === undefined ? 0 : Math.max(0, Math.min(1, value / max));
  return (
    <div className="bar" data-tone={tone}>
      <span style={{ transform: `scaleX(${p})` }} />
    </div>
  );
}

export function Empty({ children, icon: Icon }: { children: ReactNode; icon?: LucideIcon }) {
  return (
    <div className="empty">
      {Icon && <Icon size={22} />}
      <p>{children}</p>
    </div>
  );
}

export function Badge({ children, tone }: { children: ReactNode; tone?: "ok" | "warn" | "bad" | "info" | "muted" | Tone }) {
  return <span className="badge" data-tone={tone}>{children}</span>;
}

export const Skeleton = ({ h = 120, className = "" }: { h?: number; className?: string }) => <div className={`skeleton ${className}`} style={{ height: h }} aria-hidden="true" />;

/* ------------------------------------------------------------- Dialoge ---- */

/** offene Blätter, das oberste zuletzt */
const openSheets: object[] = [];

/** Blatt von unten (Handy) bzw. Dialog in der Mitte (Desktop). Wischen nach unten, Esc, Zurück oder Hintergrund schließt. */
export function Sheet({ title, sub, icon: Icon, tone, onClose, onBack, page, dir, children, footer, size }: {
  title: ReactNode;
  sub?: ReactNode;
  icon?: LucideIcon;
  tone?: Tone;
  onClose: () => void;
  /** Blatt mit mehreren Schritten: einen Schritt zurück statt schließen */
  onBack?: () => void;
  /** wechselt mit dem Schritt; der neue Inhalt gleitet aus Richtung dir herein */
  page?: string;
  dir?: 1 | -1;
  children: ReactNode;
  footer?: ReactNode;
  /** tall: gleichbleibend hoch, damit bei mehreren Schritten nichts springt */
  size?: "small" | "tall";
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; t: number } | null>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const done = useRef(onClose);
  done.current = onClose;
  const stepBack = useRef(onBack);
  stepBack.current = onBack;
  // Erst hinausgleiten, dann wirklich schließen
  const leaving = useRef(false);
  const close = useRef(() => {
    if (leaving.current) return;
    leaving.current = true;
    if (still()) return done.current();
    box.current!.style.transform = "";
    backdrop.current!.classList.add("leaving");
    window.setTimeout(() => done.current(), 170);
  });

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const app = document.getElementById("root")!;
    openSheets.push(leaving);
    // Am Fenster statt am Blatt: wird das bediente Element gerade gesperrt, verliert es den Fokus
    const esc = (e: globalThis.KeyboardEvent) => e.key === "Escape" && openSheets[openSheets.length - 1] === leaving && close.current();
    window.addEventListener("keydown", esc);
    app.inert = true;
    document.documentElement.classList.add("sheet-open");
    box.current!.focus({ preventScroll: true });
    const offBack = onBackButton(() => {
      if (stepBack.current && !leaving.current) return stepBack.current(), true;
      close.current();
    });
    return () => {
      offBack();
      window.removeEventListener("keydown", esc);
      openSheets.splice(openSheets.indexOf(leaving), 1);
      if (!openSheets.length) {
        app.inert = false;
        document.documentElement.classList.remove("sheet-open");
      }
      before?.focus?.({ preventScroll: true });
    };
  }, []);

  // Neuer Schritt: gleitet herein (der erste nicht, da kommt schon das ganze Blatt). Das bediente Element ist weg,
  // der Fokus bleibt trotzdem im Blatt.
  const turned = useRef({ page, yes: false });
  if (turned.current.page !== page) turned.current = { page, yes: true };
  useEffect(() => {
    if (turned.current.yes && !box.current!.contains(document.activeElement)) box.current!.focus({ preventScroll: true });
  }, [page]);

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Tab") {
      // Fokus bleibt im Dialog
      const list = [...box.current!.querySelectorAll<HTMLElement>("button,a[href],input,select,textarea,[tabindex='0']")].filter((x) => !x.hasAttribute("disabled") && x.tabIndex >= 0);
      const first = list[0], last = list[list.length - 1], active = document.activeElement;
      if (e.shiftKey && (active === first || active === box.current)) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first?.focus();
      }
    }
  };
  const grab = {
    onPointerDown: (e: PointerEvent) => {
      if ((e.target as Element).closest("button") || e.pointerType === "mouse") return;
      drag.current = { y: e.clientY, t: Date.now() };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: PointerEvent) => {
      if (drag.current) box.current!.style.transform = `translateY(${Math.max(0, e.clientY - drag.current.y)}px)`;
    },
    onPointerUp: (e: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      drag.current = null;
      const dy = e.clientY - d.y;
      if (dy > 110 || (dy > 30 && dy / (Date.now() - d.t) > 0.5)) close.current();
      else box.current!.style.transform = "";
    },
    onPointerCancel: () => {
      drag.current = null;
      box.current!.style.transform = "";
    },
  };

  return createPortal(
    <div ref={backdrop} className="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && close.current()} onKeyDown={onKey}>
      <div ref={box} className={`sheet ${size ?? ""}`} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} data-tone={tone}>
        <header className="sheet-head" {...grab}>
          {onBack && <button type="button" className="icon-btn sheet-back" aria-label="Zurück" onClick={onBack}><ChevronLeft size={22} /></button>}
          {Icon && <span className="icon-disc"><Icon size={20} /></span>}
          <div className="sheet-title">
            <h2 id={id}>{title}</h2>
            {sub && <p>{sub}</p>}
          </div>
          <button type="button" className="icon-btn" aria-label="Schließen" onClick={() => close.current()}><X size={20} /></button>
        </header>
        <div key={page} className="sheet-body" data-dir={turned.current.yes ? dir : undefined}>{children}</div>
        {footer && <footer className="sheet-foot">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

interface Ask {
  title: string;
  text: ReactNode;
  action: string;
  /** Beschriftung des anderen Knopfs, sonst „Abbrechen“ */
  cancel?: string;
  danger?: boolean;
  resolve: (ok: boolean) => void;
}
const askStore = createStore<Ask | null>(null);

/** Rückfrage im eigenen Dialog statt window.confirm (in der HA-App teils unterdrückt) */
export const ask = (q: Omit<Ask, "resolve">) =>
  new Promise<boolean>((resolve) => {
    askStore.get()?.resolve(false);
    askStore.set({ ...q, resolve });
  });

export function AskHost() {
  const q = askStore.use();
  if (!q) return null;
  const done = (ok: boolean) => {
    askStore.set(null);
    q.resolve(ok);
  };
  return (
    <Sheet
      title={q.title}
      size="small"
      onClose={() => done(false)}
      footer={
        <>
          <button type="button" className="btn" onClick={() => done(false)}>{q.cancel ?? "Abbrechen"}</button>
          <button type="button" className={`btn ${q.danger ? "danger" : "primary"}`} onClick={() => done(true)}>{q.action}</button>
        </>
      }
    >
      <p className="muted">{q.text}</p>
    </Sheet>
  );
}

/** Ein Fehler in einer Karte legt nicht die ganze Oberfläche lahm */
export class Guard extends Component<{ children: ReactNode; name?: string }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error) {
    console.error(`Jotunland${this.props.name ? ` (${this.props.name})` : ""}:`, error);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="card guard" role="alert">
        <TriangleAlert size={20} />
        <div>
          <strong>{this.props.name ?? "Dieser Bereich"} kann gerade nicht angezeigt werden</strong>
          <p className="hint">{this.state.error.message}</p>
        </div>
        <button type="button" className="btn small" onClick={() => this.setState({ error: undefined })}>Nochmal versuchen</button>
      </div>
    );
  }
}

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { SunDim } from "lucide-react";
import { useHass } from "../ha/HassContext";
import { store, useStates } from "../ha/store";
import { namesOf, type Action, type Model, type Way } from "../automation";
import { isHold, pressStore, releaseOf } from "../buttons";
import { dimAt, dimRun, dimStep, GLIDE_S, lampsOf, levelsNow, TICK_MS, type Dim } from "../dim";
import { fmtNum, unavailable } from "../format";
import { Field } from "./fields";
import { haptic, Segments } from "./ui";

const PACES = [{ value: 5, label: "Langsam" }, { value: 10, label: "Normal" }, { value: 20, label: "Schnell" }];
const STAIRS = [10, 20, 25, 50].map((value) => ({ value, label: `${value} %` }));

/** Richtung und Tempo beim Halten – oder die Stufe, wenn jeder Druck für sich zählt */
export function DimFields({ a, set, model }: { a: Dim; set: (a: Action) => void; model: Model }) {
  const known = pressStore.use();
  const steps = a.hold ? PACES : STAIRS;
  // Im HA-Editor geändert: der eigene Wert bleibt wählbar
  const options = steps.some((x) => x.value === a.step) ? steps : [...steps, { value: a.step, label: `${fmtNum(a.step, a.step % 1 ? 1 : 0)} %` }];
  const keys = model.triggers.filter((t) => t.k === "button");
  const why = !keys.length ? "Jedes Mal, wenn er läuft, eine Stufe."
    : keys.some((t) => isHold(t.press) && !releaseOf(t.press, known[t.device] ?? [])) ? "Der Taster hat noch kein Loslassen gemeldet, deshalb macht jedes Halten eine Stufe. Halte ihn beim Auslöser noch einmal und lass los – meldet er es, geht es stufenlos."
    : keys.some((t) => (known[t.device] ?? []).some((p) => releaseOf(p, known[t.device]))) ? "Jeder Druck macht eine Stufe. Stufenlos geht es, wenn du beim Auslöser „lange halten“ wählst."
    : "Jeder Druck macht eine Stufe.";
  return (
    <>
      <Field label="Richtung" hint={a.dir !== "both" ? undefined : a.hold ? "Hell wird dunkler, dunkel heller – und dann zurück." : "Immer heller, nach ganz hell wieder von dunkel an."}>
        <Segments label="Richtung" value={a.dir} onChange={(dir) => set({ ...a, dir: dir as Way })} options={[{ value: "up", label: "Heller" }, { value: "down", label: "Dunkler" }, { value: "both", label: a.hold ? "Im Wechsel" : "Reihum" }]} />
      </Field>
      <Field label={a.hold ? "Tempo" : "Stufe"} hint={a.hold ? `Von ganz dunkel bis ganz hell in etwa ${fmtNum((100 / a.step) * (TICK_MS / 1000), 0)} Sekunden.` : why}>
        <Segments label={a.hold ? "Tempo" : "Stufe"} value={String(a.step)} onChange={(v) => set({ ...a, step: Number(v) })} options={options.map((x) => ({ ...x, value: String(x.value) }))} />
      </Field>
      <DimPad key={`${a.dir}${a.step}${lampsOf(a)}`} a={a} />
    </>
  );
}

/** So lange liegt der Finger still, bevor es losgeht: Beim Scrollen soll kein Licht angehen */
const HOLD_MS = 180;
const limit = (up: boolean) => (up ? "Heller geht es nicht" : "Dunkler geht es nicht");

/** Ausprobieren: gedrückt halten dimmt die echte Lampe, genau so wie später die Taste */
function DimPad({ a }: { a: Dim }) {
  const { callService } = useHass();
  const lamps = lampsOf(a);
  const live = useStates((s) => levelsNow(a, s)[0]);
  const gone = useStates((s) => lamps.every((id) => !s[id] || unavailable(s[id])));
  // Eigene Vorgabe, bis die Lampe sie bestätigt hat
  const [mine, setMine] = useState<number>();
  const [held, setHeld] = useState(false);
  const [note, setNote] = useState("");
  const box = useRef<HTMLButtonElement>(null);
  const wait = useRef<number>(undefined), timer = useRef<number>(undefined), later = useRef<number>(undefined);
  const level = mine ?? live;

  const send = (now: number[]) => {
    setMine(now[0]);
    window.clearTimeout(later.current);
    later.current = window.setTimeout(() => setMine(undefined), 2500);
    return Promise.all(lamps.flatMap((entity_id, k) => (now[k] > 0 ? [callService("light", "turn_on", { entity_id, brightness_pct: now[k], transition: GLIDE_S })] : [])));
  };
  const stop = () => {
    window.clearTimeout(wait.current);
    window.clearInterval(timer.current);
    wait.current = timer.current = undefined;
    setHeld(false);
  };
  useEffect(() => {
    const el = box.current!;
    const hide = () => document.visibilityState === "hidden" && stop();
    // Solange gedimmt wird, scrollt der Finger nicht mehr
    const keep = (e: TouchEvent) => timer.current !== undefined && e.preventDefault();
    document.addEventListener("visibilitychange", hide);
    el.addEventListener("touchmove", keep, { passive: false });
    return () => {
      document.removeEventListener("visibilitychange", hide);
      el.removeEventListener("touchmove", keep);
      for (const t of [wait, timer, later]) window.clearTimeout(t.current);
    };
  }, []);

  useEffect(() => {
    if (gone) stop();
  }, [gone]);

  const start = () => {
    if (timer.current !== undefined) return;
    const from = levelsNow(a, store.states), dark = a.dir === "down" && !from.some(Boolean);
    haptic();
    if (!a.hold) {
      const to = dimStep(a, from), stuck = to.every((x, k) => x === from[k]);
      setNote(dark ? "Die Lampe ist aus" : stuck ? limit(a.dir !== "down") : "");
      if (!stuck) send(to).catch(() => undefined);
      return;
    }
    const run = dimRun(a, from);
    const atEnd = limit(a.dir === "up" || (a.dir === "both" && !run.up));
    setNote(dark ? "Die Lampe ist aus" : run.end ? "" : atEnd);
    if (!run.end) return;
    setHeld(true);
    let i = 0;
    const tick = () => {
      if (++i > run.end) return (window.clearInterval(timer.current), setNote(atEnd));
      send(dimAt(a, from, i)).catch(stop);
    };
    timer.current = window.setInterval(tick, TICK_MS);
    tick();
  };
  const down = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button > 0 || !a.hold) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (e.pointerType === "mouse") start();
    else wait.current = window.setTimeout(() => ((wait.current = undefined), start()), HOLD_MS);
  };
  const up = () => {
    if (wait.current !== undefined) setNote("Etwas länger halten");
    stop();
  };
  // Mit der Tastatur genauso: Leertaste halten
  const key = (e: KeyboardEvent) => {
    if (!a.hold || (e.key !== " " && e.key !== "Enter")) return;
    e.preventDefault();
    if (e.type === "keyup") stop();
    else if (!e.repeat) start();
  };
  return (
    <button
      ref={box} type="button" className="dim-pad" data-held={held || undefined} disabled={gone}
      onPointerDown={down} onPointerUp={up} onPointerCancel={stop} onLostPointerCapture={stop} onKeyDown={key} onKeyUp={key} onBlur={stop}
      onClick={() => !a.hold && start()} onContextMenu={(e) => e.preventDefault()}
    >
      <i className="dim-fill" style={{ transform: `scaleX(${level / 100})` }} />
      <span className="icon-disc" data-tone="sun"><SunDim size={18} /></span>
      <span>
        <b>{gone ? "Gerade nicht erreichbar" : held ? "Loslassen stoppt" : a.hold ? "Zum Ausprobieren halten" : "Zum Ausprobieren tippen"}</b>
        <small>{note || namesOf(store.states, a, "und", true)}</small>
      </span>
      <strong>{level ? `${level} %` : "Aus"}</strong>
    </button>
  );
}

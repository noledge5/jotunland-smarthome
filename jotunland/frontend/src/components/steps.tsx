import { useEffect, useRef, useState } from "react";
import {
  Bell, CalendarDays, Check, ChevronRight, Clock, DoorOpen, Euro, Gauge, Hourglass, Moon, Palmtree, Play, Pointer, Power, Sparkles, Sun, Sunset, Thermometer, TimerReset, Trash2, Users, type LucideIcon,
} from "lucide-react";
import { useHass } from "../ha/HassContext";
import { store, useEntityById } from "../ha/store";
import {
  AWAY, buildTry, complete, DAY_DE, DAYS, describeTrigger, emptyModel, entitiesOf, HOME, nameOf, previewText, SERVICES, serviceOf, settle, stateWords, SURPLUS, unitOf,
  type Action, type Cond, type Model, type NumberTest, type Op, type Part, type Service, type StateTest, type Step, type Test, type Trigger,
} from "../automation";
import { isHold, isRelease, pressKey, pressLabel, pressStore, releaseOf, useButtons, type Press } from "../buttons";
import type { Cheap } from "../cheap";
import { isDimmable, STAIR, type Dim } from "../dim";
import { fmtNum } from "../format";
import { useHasForecast } from "../price";
import { useSunCost } from "../sun";
import { Band } from "./Band";
import { CheapFields } from "./CheapFields";
import { DimFields } from "./DimFields";
import { Chosen, EntityPicker, hasMore, type Use } from "./EntityPicker";
import { Choices, Duration, Field, MessageInput, NumberInput, Time } from "./fields";
import { Threshold } from "./Threshold";
import { Segments, Sheet, Slider, Toggle } from "./ui";

/* --------------------------------------------------- Felder je Schrittart -- */

function StateFields({ s, set, event }: { s: StateTest; set: (s: StateTest) => void; event: boolean }) {
  const words = stateWords(store.states[s.entity], s.entity);
  const list = Object.entries(words).map(([value, w]) => ({ value, label: w[event ? 0 : 1] }));
  if (s.to && !words[s.to]) list.push({ value: s.to, label: `„${s.to}“` });
  return (
    <>
      <Choices label="Zustand" value={s.to} onChange={(to) => set({ ...s, to })} options={list} />
      {!event && !!s.more?.length && <Segments label="Wie viele" value={s.any ? "any" : "all"} onChange={(v) => set({ ...s, any: v === "any" || undefined })} options={[{ value: "all", label: "Alle müssen" }, { value: "any", label: "Eines genügt" }]} />}
      {event && !!s.more?.length && <p className="hint">Eines davon genügt.</p>}
    </>
  );
}

function NumberFields({ x, set, min, event }: { x: NumberTest; set: (x: NumberTest) => void; min?: number; event: boolean }) {
  if (x.entity === HOME)
    return (
      <Choices
        label="Wer" value={x.op}
        onChange={(op) => set({ ...x, op: op as Op, value: op === "above" ? 0 : 1 })}
        options={event ? [{ value: "below", label: "Der Letzte geht" }, { value: "above", label: "Der Erste kommt nach Hause" }] : [{ value: "above", label: "Jemand ist da" }, { value: "below", label: "Niemand ist da" }]}
      />
    );
  const unit = unitOf(store.states, x.entity);
  return (
    <>
      <Segments label="Richtung" value={x.op} onChange={(op) => set({ ...x, op: op as Op })} options={event ? [{ value: "above", label: "steigt über" }, { value: "below", label: "fällt unter" }] : [{ value: "above", label: "über" }, { value: "below", label: "unter" }]} />
      <Field label="Wert" hint={x.entity === SURPLUS ? "Netz und Batterie sind schon berücksichtigt. Nimm etwas mehr, als das Gerät verbraucht." : undefined}>
        <NumberInput label="Wert" value={x.value} unit={unit} onChange={(value) => set({ ...x, value })} />
      </Field>
      <Threshold x={x} min={min} unit={unit} onChange={(value) => set({ ...x, value })} />
      {!!x.more?.length && <p className="hint">{event ? "Eines davon genügt." : "Es muss für alle gelten."} Das Bild zeigt {nameOf(store.states, x.entity)}.</p>}
    </>
  );
}

/** Dimmen, wie es zu den Tasten des Ablaufs passt: mit Richtung, stufenlos oder in Stufen */
function dimFor(m: Model, [entity, ...more]: string[]): Dim {
  const a = settle({ ...m, actions: [{ k: "dim", entity: "", dir: "both", step: STAIR }] }, pressStore.get(), emptyModel()).actions[0] as Dim;
  return { k: "dim", entity, ...(more.length ? { more } : {}), dir: a.dir, step: a.step, ...(a.hold ? { hold: true } : {}) };
}
const canDim = (ids: string[]) => ids.every((id) => isDimmable(store.states[id]));

const DIM = "Dimmen";
/** Was tun: Dimmen gibt es nur am Taster und nur für Lampen, die es können */
function What({ a, set, model }: { a: Extract<Action, { k: "do" | "dim" }>; set: (a: Action) => void; model: Model }) {
  const list = SERVICES[a.entity.split(".")[0]] ?? [];
  const choose = (x?: Service) => set(!x ? dimFor(model, entitiesOf(a)) : { k: "do", entity: a.entity, ...(a.more ? { more: a.more } : {}), service: x.service, value: x.fixed ? String(Object.values(x.fixed)[0]) : x.field?.optional ? undefined : x.field?.start });
  const options = [...list.map((x) => x.label), ...(a.k === "dim" || (model.triggers.some((t) => t.k === "button") && canDim(entitiesOf(a))) ? [DIM] : [])].map((l) => ({ value: l, label: l }));
  const props = { label: "Was tun", value: a.k === "dim" ? DIM : serviceOf(a)?.label ?? "", onChange: (l: string) => choose(list.find((x) => x.label === l)), options };
  return options.length > 3 ? <Choices {...props} /> : options.length > 1 && <Segments {...props} />;
}

function ActionFields({ a, set }: { a: Extract<Action, { k: "do" }>; set: (a: Action) => void }) {
  const e = useEntityById(a.entity);
  const sv = serviceOf(a), f = sv?.field;
  const num = (k: string, d?: number) => (e?.attributes[k] == null ? d : Number(e.attributes[k]));
  const isTemp = f?.key === "temperature", isValue = f?.key === "value";
  const min = isTemp ? num("min_temp", 5)! : isValue ? num("min", 0)! : f?.min ?? 0;
  const max = isTemp ? num("max_temp", 30)! : isValue ? num("max", 100)! : f?.max ?? 100;
  const step = isTemp ? num("target_temp_step", 0.5)! : isValue ? num("step", 1)! : f?.step ?? 1;
  const unit = f?.unit ?? (isValue ? String(e?.attributes.unit_of_measurement ?? "") : "");
  const current = typeof a.value === "number" ? a.value : isValue ? Number(e?.state) || min : f?.start ?? min;
  const white = a.service === "turn_on" && a.entity.startsWith("light.") && ((e?.attributes.supported_color_modes as string[] | undefined) ?? []).includes("color_temp");
  return (
    <>
      {f?.options && <Choices label={f.label} value={String(a.value ?? "")} onChange={(value) => set({ ...a, value })} options={((e?.attributes.options as string[] | undefined) ?? []).map((o) => ({ value: o, label: o }))} />}
      {f && !f.options && (
        <Field label={f.label}>
          {f.optional && (
            <div className="helper"><span className="muted">Feste {f.label} statt der letzten</span><Toggle label={`Feste ${f.label}`} on={a.value !== undefined} onChange={(on) => set({ ...a, value: on ? f.start : undefined })} /></div>
          )}
          {(!f.optional || a.value !== undefined) && <Slider label={f.label} value={current} min={min} max={max} step={step} format={(v) => `${fmtNum(v, step % 1 ? 1 : 0)} ${unit}`} onCommit={(value) => set({ ...a, value })} />}
        </Field>
      )}
      {white && (
        <Field label="Lichtfarbe">
          <div className="helper"><span className="muted">Feste Lichtfarbe statt der letzten</span><Toggle label="Feste Lichtfarbe" on={a.kelvin !== undefined} onChange={(on) => set({ ...a, kelvin: on ? 2700 : undefined })} /></div>
          {a.kelvin !== undefined && <Slider tone="warm" label="Lichtfarbe" value={a.kelvin} min={num("min_color_temp_kelvin", 2200)!} max={num("max_color_temp_kelvin", 6500)!} step={100} format={(v) => `${v} K`} onCommit={(kelvin) => set({ ...a, kelvin })} />}
        </Field>
      )}
    </>
  );
}

/** Taster: mithören, was gedrückt wird – oder aus den bekannten Tasten wählen. dims: gleich soll damit gedimmt werden */
function ButtonFields({ x, set, dims }: { x: Extract<Trigger, { k: "button" }>; set: (t: Trigger) => void; dims: boolean }) {
  const { devices, areaName } = useHass();
  const { byDevice, searched, heard: raw, error } = useButtons();
  const [heard, setHeard] = useState<typeof raw>();
  const last = useRef<{ device: string; at: number }>(undefined);
  const latest = useRef(set);
  latest.current = set;
  useEffect(() => {
    if (!raw) return;
    // Halten meldet danach noch das Loslassen – gemeint war das Halten
    if (isRelease(raw.press) && last.current?.device === raw.device && Date.now() - last.current.at < 15_000) return;
    last.current = { device: raw.device, at: Date.now() };
    setHeard(raw);
    latest.current({ k: "button", device: raw.device, press: raw.press });
  }, [raw]);

  const d = devices[x.device];
  const title = (id: string) => devices[id]?.name_by_user || devices[id]?.name || "Gerät ohne Namen";
  const known = Object.keys(byDevice).filter((id) => devices[id] && byDevice[id].length).sort((a, b) => title(a).localeCompare(title(b), "de"));
  const all = byDevice[x.device] ?? [];
  // Beim Dimmen gehört das Loslassen von selbst dazu; was sich halten lässt, steht oben
  const presses: Press[] = !dims ? [...all] : all.filter((p) => !isRelease(p)).sort((a, b) => Number(!!releaseOf(b, all)) - Number(!!releaseOf(a, all)));
  if (x.press.type && !presses.some((p) => pressKey(p) === pressKey(x.press))) presses.push(x.press);
  // Zwei Tasten mit gleichem Text wären nicht zu unterscheiden
  const labels = presses.map(pressLabel);
  const options = presses.map((p, i) => ({ value: pressKey(p), label: labels.filter((l) => l === labels[i]).length > 1 ? `${labels[i]} (${p.subtype ?? p.type})` : labels[i] }));
  const chosen = !!x.device && !!x.press.type;
  // Zum Dimmen gehört das Loslassen dazu. Viele Zigbee-Taster melden es erst, wenn es das erste Mal vorkommt
  const lets = dims && chosen && !!releaseOf(x.press, all), pair = dims && chosen && (lets || isHold(x.press));
  const say = !dims
    ? heard ? "Andere Taste? Einfach noch einmal drücken." : "Genau so, wie du sie später benutzt: kurz, doppelt oder lange. Was in Home Assistant schon daran hängt, wird dabei auch ausgelöst."
    : lets ? "Das Licht dimmt, solange du hältst, und stoppt beim Loslassen."
    : pair ? `${heard ? "Lass jetzt los." : "Halten und loslassen, um es zu prüfen."} Meldet der Taster das Loslassen nicht, macht jedes Halten eine Stufe.`
    : chosen ? "Jeder Druck macht dann eine Stufe. Zum stufenlosen Dimmen die Taste lange halten."
    : "Lange halten und wieder loslassen. Was in Home Assistant schon daran hängt, wird dabei auch ausgelöst.";
  return (
    <>
      <div className="listening" role="status">
        <span className="ear" key={`${heard?.n ?? 0}${lets}`} data-heard={!!heard || undefined}>{heard ? <Check size={22} /> : <Pointer size={22} />}</span>
        <div>
          <strong>{heard ? `Erkannt: ${pressLabel(heard.press)}` : chosen ? "Andere Taste? Einfach drücken" : dims ? "Halte jetzt die Taste" : "Drück jetzt die Taste"}</strong>
          <p className="muted">{heard && `${title(heard.device)}. `}{say}</p>
          {pair && <span className="beats"><span data-on><Check size={14} /> Halten</span><span data-on={lets || undefined}>{lets && <Check size={14} />} Loslassen</span></span>}
        </div>
      </div>
      {error && <p className="note bad" role="alert">Taster lassen sich nicht abfragen: {error}</p>}
      {x.device ? (
        <>
          <button type="button" className="chosen" onClick={() => set({ k: "button", device: "", press: {} })}>
            <span className="icon-disc"><Pointer size={18} /></span>
            <span><b>{title(x.device)}</b><small>{d ? areaName(d.area_id) ?? "Ohne Raum" : "gibt es in Home Assistant nicht mehr"}</small></span>
            <span className="muted">Ändern</span>
          </button>
          {options.length > 0 && <Choices label="Taste" value={x.press.type ? pressKey(x.press) : ""} options={options} onChange={(k) => set({ ...x, press: presses.find((p) => pressKey(p) === k)! })} />}
        </>
      ) : (
        known.length > 0 && (
          <div className="picker">
            <section>
              <h3>Oder auswählen</h3>
              <ul>
                {known.map((id) => (
                  <li key={id}>
                    <button type="button" className="pick" onClick={() => set({ k: "button", device: id, press: byDevice[id].length === 1 ? byDevice[id][0] : {} })}>
                      <Pointer size={18} /><span>{title(id)}</span><small>{areaName(devices[id]?.area_id) ?? "Ohne Raum"}</small>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )
      )}
      {searched && !error && !x.device && !known.length && <p className="hint">Noch keine Taste bekannt. Viele Zigbee-Taster meldet Zigbee2MQTT erst nach dem ersten Druck. Einen neuen Taster koppelst du unter <a href="#/geraete/neu">Neues Gerät</a>.</p>}
    </>
  );
}

const DAY_SETS: [string, string[]][] = [["Mo – Fr", DAYS.slice(0, 5)], ["Sa + So", DAYS.slice(5)], ["Alle", DAYS]];

/* ------------------------------------------------- Arten von Schritten -- */

interface Kind {
  icon: LucideIcon;
  title: string;
  text: string;
  /** sun: wie eigener Strom zählt, wenn es eine Sonnenvorhersage gibt */
  make: (sun?: Cheap["sun"]) => Step;
  use?: Use;
  needs?: (states: typeof store.states, model: Model, forecast: boolean) => boolean;
}
const has = (id: string) => (s: typeof store.states) => !!s[id];
const hasPerson = (s: typeof store.states) => !!s[HOME] && Object.keys(s).some((id) => id.startsWith("person."));

const KINDS: Record<Part, Kind[]> = {
  triggers: [
    { icon: Power, title: "Gerät ändert sich", text: "Fenster geht auf, Licht geht an, Bewegung", use: "state", make: () => ({ k: "state", entity: "", to: "", min: 0 }) },
    { icon: Pointer, title: "Taster oder Fernbedienung", text: "Kurz, doppelt oder lange gedrückt", make: () => ({ k: "button", device: "", press: {} }) },
    { icon: Gauge, title: "Messwert", text: "Temperatur unter 18 °C, Feuchte über 65 %", use: "number", make: () => ({ k: "number", entity: "", op: "above", value: NaN, min: 0 }) },
    { icon: Sun, title: "PV-Überschuss", text: "Genug Sonnenstrom übrig", needs: has(SURPLUS), make: () => ({ k: "number", entity: SURPLUS, op: "above", value: 1500, min: 10 }) },
    { icon: Euro, title: "Günstigste Zeit", text: "Wenn der Strom am wenigsten kostet", needs: (_s, _m, forecast) => forecast, make: (sun) => ({ k: "cheap", len: 120, from: "00:00", to: "00:00", ...(sun && { sun }) }) },
    { icon: Clock, title: "Uhrzeit", text: "Jeden Tag zur selben Zeit", make: () => ({ k: "time", at: "22:00" }) },
    { icon: Sunset, title: "Sonnenauf- oder -untergang", text: "Passt sich der Jahreszeit an", make: () => ({ k: "sun", event: "sunset", offset: 0 }) },
    { icon: Users, title: "Kommen und Gehen", text: "Der Letzte geht, der Erste kommt nach Hause", needs: hasPerson, make: () => ({ k: "number", entity: HOME, op: "below", value: 1, min: 5 }) },
    { icon: Palmtree, title: "Abwesend", text: "Der Schalter auf der Startseite", needs: has(AWAY), make: () => ({ k: "state", entity: AWAY, to: "on", min: 0 }) },
  ],
  conditions: [
    { icon: Clock, title: "Zeitfenster", text: "Nur zwischen zwei Uhrzeiten", make: () => ({ k: "time", from: "06:00", to: "22:00" }) },
    { icon: CalendarDays, title: "Wochentage", text: "Zum Beispiel nur am Wochenende", make: () => ({ k: "days", days: ["mon", "tue", "wed", "thu", "fri"] }) },
    { icon: Moon, title: "Dunkel oder hell", text: "Nach Stand der Sonne", make: () => ({ k: "dark", dark: true }) },
    { icon: Power, title: "Gerät", text: "Nur wenn ein Fenster zu oder ein Licht an ist", use: "state", make: () => ({ k: "state", entity: "", to: "" }) },
    { icon: Gauge, title: "Messwert", text: "Nur wenn es kälter als 20 °C ist", use: "number", make: () => ({ k: "number", entity: "", op: "below", value: NaN }) },
    { icon: Users, title: "Jemand zuhause", text: "Nach den Handys der Bewohner", needs: hasPerson, make: () => ({ k: "number", entity: HOME, op: "above", value: 0 }) },
    { icon: Palmtree, title: "Nicht abwesend", text: "„Abwesend“ auf der Startseite ist aus", needs: has(AWAY), make: () => ({ k: "state", entity: AWAY, to: "off" }) },
    { icon: TimerReset, title: "Höchstens alle …", text: "Danach macht er eine Pause, damit er nicht nervt", needs: (_, m) => !m.conditions.some((c) => c.k === "pause"), make: () => ({ k: "pause", min: 60 }) },
  ],
  actions: [
    { icon: Power, title: "Gerät steuern", text: "Licht, Steckdose, Rollladen, Lademodus …", use: "do", make: () => ({ k: "do", entity: "", service: "" }) },
    { icon: Thermometer, title: "Heizung stellen", text: "Solltemperatur oder aus", use: "climate", make: () => ({ k: "do", entity: "", service: "" }) },
    { icon: Bell, title: "Meldung schicken", text: "In Home Assistant und auf jedes Handy mit der App", make: () => ({ k: "notify", title: "", message: "" }) },
    { icon: Sparkles, title: "Szene oder Skript", text: "Fertige Abläufe starten", use: "scene", make: () => ({ k: "do", entity: "", service: "" }) },
    { icon: Hourglass, title: "Warten", text: "Eine feste Zeit, dann geht es weiter", make: () => ({ k: "wait", min: 5 }) },
    { icon: DoorOpen, title: "Warten, bis …", text: "Bis sich nichts mehr bewegt, das Fenster zu ist", use: "test", make: () => ({ k: "until", test: { k: "state", entity: "", to: "" }, min: 0, max: 120 }) },
  ],
};

const isStep = <K extends Step["k"]>(x: Step, ...k: K[]): x is Extract<Step, { k: K }> => (k as string[]).includes(x.k);
/** Das, worin die Geräte stehen – bei „Warten, bis“ die Prüfung darin */
const inner = (x: Step) => (x.k === "until" ? x.test : isStep(x, "state", "number", "do", "dim") ? x : undefined);
const guessUse = (x: Step): Use =>
  x.k === "until" ? "test" : x.k === "dim" ? "dim" : x.k === "do" ? (x.entity.startsWith("climate.") || x.want?.[0] === "climate" ? "climate" : /^(scene|script)\./.test(x.entity) ? "scene" : "do") : x.k === "number" ? "number" : "state";

/** m: Ablauf, zu dem eine Aktion kommt */
function withEntities(x: Step, ids: string[], m?: Model): Step {
  const [entity, ...rest] = ids, more = rest.length ? { more: rest } : {};
  if (x.k === "until") {
    // Raumtemperatur und Messwerte sind Zahlen, alles andere ist ein Zustand
    const isNumber = /^(sensor|climate)\./.test(entity);
    const test: Test = isNumber === (x.test.k === "number") ? x.test : isNumber ? { k: "number", entity: "", op: "above", value: NaN } : { k: "state", entity: "", to: "" };
    return { ...x, min: isNumber ? 0 : x.min, test: withEntities(test, ids) as Test };
  }
  if (x.k === "do") {
    const list = SERVICES[entity.split(".")[0]];
    // Gleiche Art von Gerät oder Vorgabe einer Vorlage: Aktion behalten
    if (list.some((s) => s.service === x.service) && (!x.entity || x.entity.split(".")[0] === entity.split(".")[0])) return { ...drop(x), entity, ...more };
    // Am Taster ist „Umschalten“ fast immer gemeint, beim langen Halten Dimmen
    const byButton = !!m?.triggers.length && m.triggers.every((t) => t.k === "button"), dim = byButton && canDim(ids) && dimFor(m, ids);
    if (dim && dim.hold) return dim;
    const first = (byButton && list.find((s) => s.service === "toggle")) || list[0];
    return { k: "do", entity, ...more, service: first.service, value: first.field?.optional ? undefined : first.field?.start };
  }
  if (x.k === "state") {
    const words = Object.keys(stateWords(store.states[entity], entity));
    return { ...drop(x), entity, ...more, to: words.includes(x.to) ? x.to : words[0], ...(x.k === "state" && x.any && rest.length ? { any: true } : { any: undefined }) };
  }
  if (x.k === "number") return { ...drop(x), entity, ...more };
  if (x.k === "dim") return { ...drop(x), entity, ...more };
  return x;
}
/** want gilt nur bis zur Auswahl, more kommt neu dazu */
const drop = <T extends { more?: string[]; want?: string[] }>({ more: _m, want: _w, ...rest }: T) => rest as Omit<T, "more" | "want">;

const TITLES: Record<Part, [string, string]> = {
  triggers: ["Wenn …", "Was soll den Ablauf starten?"],
  conditions: ["Nur wenn …", "Was muss außerdem gelten?"],
  actions: ["Dann …", "Was soll passieren?"],
};

const PICK_TITLE: Record<Use, string> = { state: "Gerät wählen", number: "Messwert wählen", test: "Worauf warten?", do: "Gerät wählen", dim: "Licht wählen", climate: "Thermostat wählen", scene: "Szene oder Skript wählen" };

type Stage = "kind" | "entity" | "more" | "fields" | "insert";

/** Blatt zum Anlegen oder Ändern eines Schritts: Art → Gerät → Einstellung. Bleibt beim Weiterführen zum nächsten Schritt offen. */
export function StepSheet({ page, part, value, model, next, onDone, onRemove, onClose }: {
  /** wechselt mit dem Schritt */
  page: string;
  part: Part;
  value?: Step;
  /** ganzer Ablauf – für die Vorschau einer Meldung und das, was zu seinen Tasten passt */
  model: Model;
  /** geht es mit diesem Schritt gleich beim nächsten weiter? */
  next: (s: Step) => boolean;
  onDone: (s: Step) => void;
  onRemove?: () => void;
  onClose: () => void;
}) {
  const { callService, notify, infos } = useHass();
  const forecast = useHasForecast(), sun = useSunCost();
  const start = (): { page: string; x?: Step; use: Use; stage: Stage; dir: 1 | -1; picked: string[] } => {
    const x = value, open = x && inner(x);
    return { page, x, use: x ? guessUse(x) : "state", stage: !x ? "kind" : open && !open.entity ? "entity" : "fields", dir: 1, picked: [] };
  };
  const [st, setSt] = useState(start);
  const insert = useRef<(holder: string) => string>(undefined);
  const [trying, setTrying] = useState(false);
  const presses = pressStore.use();
  if (st.page !== page) setSt(start());
  const { use, stage } = st;
  // Ob stufenlos gedimmt wird, sagen die Tasten – auch wenn der Taster das Loslassen erst jetzt meldet
  const x = st.x?.k === "dim" ? (settle({ ...model, actions: [st.x] }, presses).actions[0] as Dim) : st.x;
  const [title, sub] = TITLES[part];
  const go = (to: Stage, dir: 1 | -1, more: Partial<typeof st> = {}) => setSt((o) => ({ ...o, ...more, stage: to, dir }));
  const setX = (y: Step) => setSt((o) => ({ ...o, x: y }));
  const sheet = { page: `${page}/${stage}`, dir: st.dir, size: "tall" as const, title, onClose };

  if (!x || stage === "kind")
    return (
      <Sheet {...sheet} sub={sub}>
        <div className="kinds">
          {KINDS[part].filter((k) => !k.needs || k.needs(store.states, model, forecast)).map((k) => (
            <button key={k.title} type="button" className="more-link" onClick={() => go(k.use ? "entity" : "fields", 1, { x: k.make(sun), use: k.use ?? guessUse(k.make()) })}>
              <span className="icon-disc"><k.icon size={18} /></span>
              <span><b>{k.title}</b><small>{k.text}</small></span>
              <ChevronRight size={18} />
            </button>
          ))}
        </div>
      </Sheet>
    );

  const box = inner(x), kind = x.k === "until" ? x.test.k : use;
  if (stage === "entity" && box)
    return (
      <Sheet {...sheet} sub={PICK_TITLE[use]} onBack={box.entity ? () => go("fields", -1) : value ? undefined : () => go("kind", -1)}>
        <EntityPicker use={use} want={box.want} onPick={(ids) => go("fields", 1, { x: withEntities(x, ids, model) })} />
      </Sheet>
    );
  if (stage === "more" && box)
    return (
      <Sheet
        {...sheet} sub="Weitere Geräte derselben Art" onBack={() => go("fields", -1)}
        footer={<button type="button" className="btn primary" disabled={!st.picked.length} onClick={() => go("fields", -1, { x: withEntities(x, st.picked) })}>{st.picked.length === 1 ? "Ein Gerät" : `${st.picked.length} Geräte`} übernehmen</button>}
      >
        <EntityPicker use={kind} like={box.entity} picked={st.picked} onPick={(picked) => setSt((o) => ({ ...o, picked }))} />
      </Sheet>
    );
  if (stage === "insert" && x.k === "notify")
    return (
      <Sheet {...sheet} sub="Welcher Messwert soll im Text stehen?" onBack={() => go("fields", -1)}>
        <EntityPicker use="number" onPick={([id]) => go("fields", -1, { x: { ...x, message: insert.current!(`[${id}]`) } })} />
      </Sheet>
    );

  const isTrigger = part === "triggers";
  const setTest = (t: StateTest | NumberTest) => setX(x.k === "until" ? { ...x, test: t } : ({ ...x, ...t } as Step));
  const ids = entitiesOf(x);
  // Schalter der Startseite, Anwesenheit und PV-Überschuss gibt es nur einmal
  const single = ids.length === 1 && [AWAY, HOME, SURPLUS].includes(ids[0]);
  const tryIt = async () => {
    const c = buildTry(x as Action, model, store.states) as { action: string; data?: Record<string, unknown>; target?: { entity_id: string | string[] } };
    const [domain, service] = c.action.split(".");
    setTrying(true);
    await callService(domain, service, { ...c.data, ...c.target }).then(() => notify(x.k === "notify" ? "Meldung verschickt" : "Ausgeführt", "ok"), () => undefined);
    setTrying(false);
  };
  const back = onRemove ? undefined : () => (box && use !== "state" && single ? go("kind", -1) : box ? go("entity", -1) : go("kind", -1));
  return (
    <Sheet
      {...sheet}
      onBack={value ? undefined : back}
      footer={
        <>
          {onRemove && <button type="button" className="btn" onClick={onRemove}><Trash2 size={16} /> Entfernen</button>}
          <button type="button" className="btn primary" disabled={!complete(x)} onClick={() => onDone(x)}>{complete(x) && next(x) ? "Weiter" : "Übernehmen"}</button>
        </>
      }
    >
      {box && !single && <Chosen ids={ids} use={kind} onChange={() => go("entity", -1)} onRemove={(id) => setX(withEntities(x, ids.filter((y) => y !== id)))} onMore={use !== "scene" && hasMore(infos, kind, ids) ? () => go("more", 1, { picked: ids }) : undefined} />}
      {box?.k === "state" && <StateFields s={box} event={isTrigger} set={setTest} />}
      {box?.k === "number" && <NumberFields key={box.entity} x={box} min={isTrigger ? (x as Extract<Trigger, { min: number }>).min : undefined} event={isTrigger} set={setTest} />}
      {isTrigger && isStep(x, "state", "number") && <Duration label="Muss so lange gelten" seconds value={(x as Extract<Trigger, { min: number }>).min} options={[0, 1, 5, 10, 30]} onChange={(min) => setX({ ...x, min } as Trigger)} />}
      {x.k === "until" && (
        <>
          {x.test.k === "state" && <Duration label="Muss so lange gelten" value={x.min} options={[0, 1, 3, 5, 10]} onChange={(min) => setX({ ...x, min })} hint={x.min ? "Home Assistant prüft das einmal in der Minute." : undefined} />}
          <Duration label="Höchstens warten" value={x.max} options={[10, 30, 60, 120, 720]} onChange={(max) => setX({ ...x, max })} />
          <Field label="Ist die Zeit um">
            <Segments label="Ist die Zeit um" value={x.stop ? "stop" : "go"} onChange={(v) => setX({ ...x, stop: v === "stop" || undefined })} options={[{ value: "go", label: "trotzdem weiter" }, { value: "stop", label: "aufhören" }]} />
          </Field>
        </>
      )}
      {x.k === "time" && ("at" in x
        ? <Field label="Uhrzeit"><Time label="Uhrzeit" value={x.at} onChange={(at) => setX({ k: "time", at })} /></Field>
        : (
          <Field label="Von – bis" hint={x.from > x.to ? "Geht über Mitternacht." : undefined}>
            <div className="dayplan window"><Band start={x.from} ende={x.to} now labels={{ start: "Von", ende: "Bis" }} onChange={(edge, t) => setX(edge === "start" ? { ...x, from: t } : { ...x, to: t })} /></div>
            <div className="btn-row even"><Time label="Von" value={x.from} onChange={(from) => setX({ ...x, from })} /><Time label="Bis" value={x.to} onChange={(to) => setX({ ...x, to })} /></div>
          </Field>
        ))}
      {x.k === "cheap" && <CheapFields x={x} set={setX} />}
      {x.k === "button" && <ButtonFields x={x} set={setX} dims={model.actions.some((a) => a.k === "dim")} />}
      {x.k === "sun" && (
        <>
          <Segments label="Ereignis" value={x.event} onChange={(event) => setX({ ...x, event: event as "sunset" | "sunrise" })} options={[{ value: "sunset", label: "Untergang" }, { value: "sunrise", label: "Aufgang" }]} />
          <Field label="Verschieben" hint={describeTrigger(x, store.states)}><Slider label="Verschieben" value={x.offset} min={-120} max={120} step={5} format={(v) => (v ? `${v > 0 ? "+" : "−"}${Math.abs(v)} min` : "genau")} onCommit={(offset) => setX({ ...x, offset })} /></Field>
        </>
      )}
      {x.k === "days" && (
        <>
          <div className="days" role="group" aria-label="Wochentage">
            {DAYS.map((d) => {
              const on = x.days.includes(d);
              return <button key={d} type="button" aria-pressed={on} className="day" onClick={() => setX({ k: "days", days: on ? x.days.filter((y) => y !== d) : DAYS.filter((y) => y === d || x.days.includes(y)) })}>{DAY_DE[d]}</button>;
            })}
          </div>
          <div className="chips small">{DAY_SETS.map(([label, days]) => <button key={label} type="button" className="chip" onClick={() => setX({ k: "days", days })}>{label}</button>)}</div>
        </>
      )}
      {x.k === "dark" && <Segments label="Licht" value={x.dark ? "dark" : "light"} onChange={(v) => setX({ k: "dark", dark: v === "dark" } as Cond)} options={[{ value: "dark", label: "Dunkel" }, { value: "light", label: "Hell" }]} />}
      {x.k === "pause" && <Duration label="Höchstens einmal in" value={x.min} options={[10, 30, 60, 360, 1440]} onChange={(min) => setX({ ...x, min })} hint="Gezählt ab dem letzten Mal, das er wirklich gelaufen ist." />}
      {isStep(x, "do", "dim") && <What a={x} set={setX} model={model} />}
      {x.k === "do" && <ActionFields a={x} set={setX} />}
      {x.k === "dim" && <DimFields a={x} set={setX} model={model} />}
      {x.k === "do" && x.entity.startsWith("climate.") && store.states["automation.jotunland_heizzeiten"]?.state === "on" && <p className="hint">Die Heizzeiten stellen dieses Thermostat morgens und abends neu ein.</p>}
      {x.k === "notify" && (
        <>
          <Field label="Überschrift"><input className="input" aria-label="Überschrift" placeholder="Jotunland" value={x.title} onChange={(e) => setX({ ...x, title: e.target.value })} /></Field>
          <Field label="Text">
            <MessageInput
              value={x.message} onChange={(message) => setX({ ...x, message })} nameOf={(id) => nameOf(store.states, id)}
              inserts={[...(!model.triggers.length || model.triggers.some((t) => t.k === "state" || t.k === "number") ? ["[Gerät]"] : []), ...(model.triggers.some((t) => t.k === "number") ? ["[Wert]"] : []), "[Uhrzeit]", ...(model.triggers.some((t) => t.k === "cheap") ? ["[Ende]"] : [])]}
              onMore={(place) => ((insert.current = place), go("insert", 1))}
            />
          </Field>
          {x.message.trim() && (
            <div className="phone-note" aria-label="Vorschau">
              <span className="icon-disc"><Bell size={16} /></span>
              <span><b>{previewText(x.title, model, store.states) || "Jotunland"}</b><small>{previewText(x.message, model, store.states)}</small></span>
              <time>jetzt</time>
            </div>
          )}
        </>
      )}
      {x.k === "wait" && <Duration label="Dauer" seconds value={x.min} options={[0.5, 1, 5, 10, 30, 60]} onChange={(min) => setX({ k: "wait", min })} />}
      {isStep(x, "do", "notify") && complete(x) && <button type="button" className="btn small try" disabled={trying} onClick={tryIt}><Play size={16} /> {x.k === "notify" ? "Testmeldung schicken" : "Jetzt ausprobieren"}</button>}
    </Sheet>
  );
}

import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Bell, CalendarDays, Check, ChevronRight, Clock, Gauge, Hourglass, Moon, Palmtree, Pointer, Power, Search, Sparkles, Sun, Sunset, Thermometer, Trash2, type LucideIcon,
} from "lucide-react";
import { useHass } from "../ha/HassContext";
import { store, useEntityById } from "../ha/store";
import {
  AWAY, complete, DAY_DE, DAYS, SERVICES, serviceOf, stateWords, SURPLUS, type Action, type Cond, type Service, type Step, type Trigger,
} from "../automation";
import { isRelease, pressKey, pressLabel, useButtons, type Press } from "../buttons";
import { INTERNAL_SCRIPT } from "../setup";
import type { EntityInfo } from "../discovery";
import { fmtNum, fmtState, isNumeric, name, norm } from "../format";
import { iconFor } from "./controls";
import { Empty, Segments, Sheet, Slider, Toggle } from "./ui";

export type Part = "triggers" | "conditions" | "actions";

/* --------------------------------------------------------- Geräteauswahl -- */

type Use = "state" | "number" | "do" | "climate" | "scene";
const STATE_DOMAINS = ["binary_sensor", "light", "switch", "input_boolean", "cover", "lock", "person", "climate", "media_player", "fan", "input_select", "select"];
const HELPERS = /^(input_|scene|script|person)/;

function usable(i: EntityInfo, use: Use): boolean {
  if (i.meta?.hidden && !HELPERS.test(i.domain)) return false;
  // Speichermodus und Netzladen der Hausbatterie gehören ihrem Energiemanager
  if (use === "do") return i.domain in SERVICES && !["scene", "script"].includes(i.domain) && i.meta?.platform !== "enphase_envoy";
  if (use === "climate") return i.domain === "climate";
  if (use === "scene") return (i.domain === "scene" && !/^scene\.jotunland_/.test(i.id)) || (i.domain === "script" && !INTERNAL_SCRIPT.test(i.id));
  if (use === "number") return i.domain === "climate" || (i.domain === "sensor" && isNumeric(i.entity) && !!i.unit);
  return STATE_DOMAINS.includes(i.domain);
}

function EntityPicker({ use, onPick }: { use: Use; onPick: (id: string) => void }) {
  const { infos, areaName } = useHass();
  const [q, setQ] = useState("");
  const query = useDeferredValue(q);
  const groups = useMemo(() => {
    const words = norm(query).split(" ").filter(Boolean);
    const by = new Map<string, EntityInfo[]>();
    for (const i of infos) {
      if (!usable(i, use)) continue;
      const area = areaName(i.meta?.area_id) ?? (i.domain.startsWith("input_") ? "Stellschrauben" : "Ohne Raum");
      const text = `${i.own} ${norm(area)}`;
      if (!words.every((w) => text.includes(w))) continue;
      const l = by.get(area);
      if (l) l.push(i);
      else by.set(area, [i]);
    }
    const rank = (a: string) => (a === "Stellschrauben" ? 2 : a === "Ohne Raum" ? 1 : 0);
    return [...by].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b, "de")).map(([t, l]) => [t, l.sort((a, b) => a.name.localeCompare(b.name, "de"))] as const);
  }, [infos, areaName, use, query]);
  return (
    <div className="picker">
      <label className="search">
        <Search size={18} />
        <input type="search" placeholder="Suchen" aria-label="Gerät suchen" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      {groups.length === 0 && <Empty icon={Search}>{q ? `Nichts zu „${q}“ gefunden.` : "Dafür gibt es noch kein passendes Gerät."}</Empty>}
      {groups.map(([title, list]) => (
        <section key={title}>
          <h3>{title}</h3>
          <ul>
            {list.map((i) => {
              const Icon = iconFor(i.entity);
              return (
                <li key={i.id}>
                  <button type="button" className="pick" onClick={() => onPick(i.id)}>
                    <Icon size={18} /><span>{i.name}</span><small>{fmtState(store.states[i.id] ?? i.entity)}</small>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Chosen({ id, onChange }: { id: string; onChange: () => void }) {
  const { areaName, meta } = useHass();
  const e = useEntityById(id);
  const Icon = e ? iconFor(e) : Power;
  return (
    <button type="button" className="chosen" onClick={onChange}>
      <span className="icon-disc"><Icon size={18} /></span>
      <span><b>{id === SURPLUS ? "PV-Überschuss" : name(e, id)}</b><small>{e ? [areaName(meta[id]?.area_id), `jetzt ${fmtState(e)}`].filter(Boolean).join(" · ") : "gibt es in Home Assistant nicht mehr"}</small></span>
      <span className="muted">Ändern</span>
    </button>
  );
}

/* --------------------------------------------------------------- Felder -- */

const Field = ({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) => (
  <div className="field"><span>{label}</span>{children}{hint && <small className="muted">{hint}</small>}</div>
);

/** Zahl mit Komma; leer bleibt leer statt 0 */
function NumberInput({ value, onChange, unit, label }: { value: number | undefined; onChange: (v: number) => void; unit?: string; label: string }) {
  const [text, setText] = useState(value === undefined || Number.isNaN(value) ? "" : String(value).replace(".", ","));
  return (
    <span className="number-input">
      <input
        className="input" inputMode="decimal" aria-label={label} value={text}
        onChange={(e) => {
          const t = e.target.value.trim();
          setText(t);
          onChange(t === "" ? NaN : Number(t.replace(",", ".")));
        }}
      />
      {unit && <span>{unit}</span>}
    </span>
  );
}

const Time = ({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) => (
  <input type="time" className="input time" aria-label={label} value={value} onChange={(e) => onChange(e.target.value.slice(0, 5))} />
);

const DURATIONS = [0, 1, 5, 10, 30];
function Duration({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const list = DURATIONS.includes(value) ? DURATIONS : [...DURATIONS, value].sort((a, b) => a - b);
  return (
    <Field label="Muss so lange gelten">
      <Segments label="Dauer" value={String(value)} onChange={(v) => onChange(Number(v))} options={list.map((m) => ({ value: String(m), label: m ? `${fmtNum(m, m % 1 ? 1 : 0)} min` : "sofort" }))} />
    </Field>
  );
}

/** Auswahl untereinander – die Texte sind für nebeneinander zu lang */
function Choices({ options, value, onChange, label }: { options: { value: string; label: string }[]; value: string; onChange: (v: string) => void; label: string }) {
  return (
    <div className="choices" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} className="choice" onClick={() => onChange(o.value)}>
          <span>{o.label}</span>{o.value === value && <Check size={18} />}
        </button>
      ))}
    </div>
  );
}

function StateFields({ s, set, event }: { s: { entity: string; to: string }; set: (to: string) => void; event: boolean }) {
  const words = stateWords(store.states[s.entity], s.entity);
  const list = Object.entries(words).map(([value, w]) => ({ value, label: w[event ? 0 : 1] }));
  if (s.to && !words[s.to]) list.push({ value: s.to, label: `„${s.to}“` });
  return <Choices label="Zustand" value={s.to} onChange={set} options={list} />;
}

function ActionFields({ a, set }: { a: Extract<Action, { k: "do" }>; set: (a: Action) => void }) {
  const e = useEntityById(a.entity);
  const list = SERVICES[a.entity.split(".")[0]] ?? [];
  const sv = serviceOf(a), f = sv?.field;
  const num = (k: string, d?: number) => (e?.attributes[k] === undefined ? d : Number(e.attributes[k]));
  const choose = (x: Service) => set({ k: "do", entity: a.entity, service: x.service, value: x.fixed ? String(Object.values(x.fixed)[0]) : x.field?.optional ? undefined : x.field?.start });
  const isTemp = f?.key === "temperature", isValue = f?.key === "value";
  const min = isTemp ? num("min_temp", 5)! : isValue ? num("min", 0)! : f?.min ?? 0;
  const max = isTemp ? num("max_temp", 30)! : isValue ? num("max", 100)! : f?.max ?? 100;
  const step = isTemp ? num("target_temp_step", 0.5)! : isValue ? num("step", 1)! : f?.step ?? 1;
  const unit = f?.unit ?? (isValue ? String(e?.attributes.unit_of_measurement ?? "") : "");
  const current = typeof a.value === "number" ? a.value : isValue ? Number(e?.state) || min : f?.start ?? min;
  return (
    <>
      {list.length > 1 && <Segments label="Was tun" value={sv?.label} onChange={(l) => choose(list.find((x) => x.label === l)!)} options={list.map((x) => ({ value: x.label, label: x.label }))} />}
      {f?.options && <Choices label={f.label} value={String(a.value ?? "")} onChange={(value) => set({ ...a, value })} options={((e?.attributes.options as string[] | undefined) ?? []).map((o) => ({ value: o, label: o }))} />}
      {f && !f.options && (
        <Field label={f.label}>
          {f.optional && (
            <div className="helper"><span className="muted">Feste {f.label} statt der letzten</span><Toggle label={`Feste ${f.label}`} on={a.value !== undefined} onChange={(on) => set({ ...a, value: on ? f.start : undefined })} /></div>
          )}
          {(!f.optional || a.value !== undefined) && <Slider label={f.label} value={current} min={min} max={max} step={step} format={(v) => `${fmtNum(v, step % 1 ? 1 : 0)} ${unit}`} onCommit={(value) => set({ ...a, value })} />}
        </Field>
      )}
    </>
  );
}

/** Taster: mithören, was gedrückt wird – oder aus den bekannten Tasten wählen */
function ButtonFields({ x, set }: { x: Extract<Trigger, { k: "button" }>; set: (t: Trigger) => void }) {
  const { devices, areaName } = useHass();
  const { byDevice, heard: raw, error } = useButtons();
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
  const known = Object.keys(byDevice ?? {}).filter((id) => devices[id]).sort((a, b) => title(a).localeCompare(title(b), "de"));
  const presses: Press[] = [...(byDevice?.[x.device] ?? [])];
  if (x.press.type && !presses.some((p) => pressKey(p) === pressKey(x.press))) presses.push(x.press);
  // Zwei Tasten mit gleichem Text wären nicht zu unterscheiden
  const labels = presses.map(pressLabel);
  const options = presses.map((p, i) => ({ value: pressKey(p), label: labels.filter((l) => l === labels[i]).length > 1 ? `${labels[i]} (${p.subtype ?? p.type})` : labels[i] }));
  return (
    <>
      <div className="listening" role="status">
        <span className="ear" key={heard?.n ?? 0} data-heard={!!heard || undefined}>{heard ? <Check size={22} /> : <Pointer size={22} />}</span>
        <div>
          <strong>{heard ? `Erkannt: ${pressLabel(heard.press)}` : x.device && x.press.type ? "Andere Taste? Einfach drücken" : "Drück jetzt die Taste"}</strong>
          <p className="muted">{heard ? `${title(heard.device)}. Andere Taste? Einfach noch einmal drücken.` : "Genau so, wie du sie später benutzt: kurz, doppelt oder lange. Was in Home Assistant schon daran hängt, wird dabei auch ausgelöst."}</p>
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
                    <button type="button" className="pick" onClick={() => set({ k: "button", device: id, press: byDevice![id].length === 1 ? byDevice![id][0] : {} })}>
                      <Pointer size={18} /><span>{title(id)}</span><small>{areaName(devices[id]?.area_id) ?? "Ohne Raum"}</small>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )
      )}
      {byDevice && !error && !x.device && !known.length && <p className="hint">Noch keine Taste bekannt. Viele Zigbee-Taster meldet Zigbee2MQTT erst nach dem ersten Druck. Einen neuen Taster koppelst du unter <a href="#/geraete/neu">Neues Gerät</a>.</p>}
    </>
  );
}

/* ------------------------------------------------- Arten von Schritten -- */

interface Kind {
  icon: LucideIcon;
  title: string;
  text: string;
  make: () => Step;
  use?: Use;
  needs?: string;
}
const KINDS: Record<Part, Kind[]> = {
  triggers: [
    { icon: Power, title: "Gerät ändert sich", text: "Fenster geht auf, Licht geht an, jemand kommt heim", use: "state", make: () => ({ k: "state", entity: "", to: "", min: 0 }) },
    { icon: Pointer, title: "Taster oder Fernbedienung", text: "Kurz, doppelt oder lange gedrückt", make: () => ({ k: "button", device: "", press: {} }) },
    { icon: Gauge, title: "Messwert", text: "Temperatur unter 18 °C, Feuchte über 65 %", use: "number", make: () => ({ k: "number", entity: "", op: "above", value: NaN, min: 0 }) },
    { icon: Sun, title: "PV-Überschuss", text: "Genug Sonnenstrom übrig", needs: SURPLUS, make: () => ({ k: "number", entity: SURPLUS, op: "above", value: 1500, min: 10 }) },
    { icon: Clock, title: "Uhrzeit", text: "Jeden Tag zur selben Zeit", make: () => ({ k: "time", at: "22:00" }) },
    { icon: Sunset, title: "Sonnenauf- oder -untergang", text: "Passt sich der Jahreszeit an", make: () => ({ k: "sun", event: "sunset", offset: 0 }) },
    { icon: Palmtree, title: "Abwesend", text: "Der Schalter auf der Startseite", needs: AWAY, make: () => ({ k: "state", entity: AWAY, to: "on", min: 0 }) },
  ],
  conditions: [
    { icon: Clock, title: "Zeitfenster", text: "Nur zwischen zwei Uhrzeiten", make: () => ({ k: "time", from: "06:00", to: "22:00" }) },
    { icon: CalendarDays, title: "Wochentage", text: "Zum Beispiel nur am Wochenende", make: () => ({ k: "days", days: ["mon", "tue", "wed", "thu", "fri"] }) },
    { icon: Moon, title: "Dunkel oder hell", text: "Nach Stand der Sonne", make: () => ({ k: "dark", dark: true }) },
    { icon: Power, title: "Gerät", text: "Nur wenn ein Fenster zu oder ein Licht an ist", use: "state", make: () => ({ k: "state", entity: "", to: "" }) },
    { icon: Gauge, title: "Messwert", text: "Nur wenn es kälter als 20 °C ist", use: "number", make: () => ({ k: "number", entity: "", op: "below", value: NaN }) },
    { icon: Palmtree, title: "Jemand ist da", text: "„Abwesend“ ist aus", needs: AWAY, make: () => ({ k: "state", entity: AWAY, to: "off" }) },
  ],
  actions: [
    { icon: Power, title: "Gerät steuern", text: "Licht, Steckdose, Rollladen, Lademodus …", use: "do", make: () => ({ k: "do", entity: "", service: "" }) },
    { icon: Thermometer, title: "Heizung stellen", text: "Solltemperatur oder aus", use: "climate", make: () => ({ k: "do", entity: "", service: "" }) },
    { icon: Bell, title: "Meldung schicken", text: "In Home Assistant und auf jedes Handy mit der App", make: () => ({ k: "notify", title: "", message: "" }) },
    { icon: Sparkles, title: "Szene oder Skript", text: "Fertige Abläufe starten", use: "scene", make: () => ({ k: "do", entity: "", service: "" }) },
    { icon: Hourglass, title: "Warten", text: "Danach geht es mit dem nächsten Schritt weiter", make: () => ({ k: "wait", min: 5 }) },
  ],
};

/** Symbol eines Schritts in der Liste */
export function stepIcon(x: Step): LucideIcon {
  if (x.k === "time") return Clock;
  if (x.k === "sun") return Sunset;
  if (x.k === "button") return Pointer;
  if (x.k === "days") return CalendarDays;
  if (x.k === "dark") return Moon;
  if (x.k === "notify") return Bell;
  if (x.k === "wait") return Hourglass;
  if (x.entity === SURPLUS) return Sun;
  const e = store.states[x.entity];
  return e ? iconFor(e) : x.k === "number" ? Gauge : Power;
}

const guessUse = (part: Part, x: Step): Use => (part === "actions" ? (x.k === "do" && x.entity ? (x.entity.startsWith("climate.") ? "climate" : /^(scene|script)\./.test(x.entity) ? "scene" : "do") : "do") : x.k === "number" ? "number" : "state");

/** toggle: am Taster ist „Umschalten“ fast immer gemeint */
function withEntity(x: Step, entity: string, toggle?: boolean): Step {
  if (x.k === "do") {
    const list = SERVICES[entity.split(".")[0]];
    const first = (toggle && list.find((s) => s.service === "toggle")) || list[0];
    return { k: "do", entity, service: first.service, value: first.field?.optional ? undefined : first.field?.start };
  }
  if (x.k === "state") return { ...x, entity, to: Object.keys(stateWords(store.states[entity], entity))[0] };
  if (x.k === "number") return { ...x, entity };
  return x;
}

const TITLES: Record<Part, [string, string]> = {
  triggers: ["Wenn …", "Was soll den Ablauf starten?"],
  conditions: ["Nur wenn …", "Was muss außerdem gelten?"],
  actions: ["Dann …", "Was soll passieren?"],
};

/** Blatt zum Anlegen oder Ändern eines Schritts: Art → Gerät → Einstellung */
export function StepSheet({ part, value, toggle, onDone, onRemove, onClose }: { part: Part; value?: Step; toggle?: boolean; onDone: (s: Step) => void; onRemove?: () => void; onClose: () => void }) {
  const [x, setX] = useState<Step | undefined>(value);
  const [use, setUse] = useState<Use>(() => (value ? guessUse(part, value) : "state"));
  const [picking, setPicking] = useState(false);
  const [title, sub] = TITLES[part];

  if (!x)
    return (
      <Sheet title={title} sub={sub} onClose={onClose}>
        <div className="kinds">
          {KINDS[part].filter((k) => !k.needs || store.states[k.needs]).map((k) => (
            <button key={k.title} type="button" className="more-link" onClick={() => (k.use && setUse(k.use), setX(k.make()))}>
              <span className="icon-disc"><k.icon size={18} /></span>
              <span><b>{k.title}</b><small>{k.text}</small></span>
              <ChevronRight size={18} />
            </button>
          ))}
        </div>
      </Sheet>
    );

  const needsEntity = "entity" in x;
  if (needsEntity && (!x.entity || picking))
    return (
      <Sheet title={title} sub="Gerät wählen" onClose={onClose}>
        <EntityPicker use={use} onPick={(id) => (setX(withEntity(x, id, toggle)), setPicking(false))} />
      </Sheet>
    );

  const unit = x.k === "number" ? (x.entity.startsWith("climate.") ? "°C" : String(store.states[x.entity]?.attributes.unit_of_measurement ?? "")) : "";
  return (
    <Sheet
      title={title}
      onClose={onClose}
      footer={
        <>
          {onRemove && <button type="button" className="btn" onClick={onRemove}><Trash2 size={16} /> Entfernen</button>}
          <button type="button" className="btn primary" disabled={!complete(x)} onClick={() => onDone(x)}>Übernehmen</button>
        </>
      }
    >
      {needsEntity && <Chosen id={x.entity} onChange={() => setPicking(true)} />}
      {x.k === "state" && <StateFields s={x} event={part === "triggers"} set={(to) => setX({ ...x, to })} />}
      {x.k === "number" && (
        <>
          <Segments label="Richtung" value={x.op} onChange={(op) => setX({ ...x, op: op as "above" | "below" })} options={[{ value: "above", label: "steigt über" }, { value: "below", label: "fällt unter" }]} />
          <Field label="Wert" hint={x.entity === SURPLUS ? "Netz und Batterie sind schon berücksichtigt. Nimm etwas mehr, als das Gerät verbraucht." : undefined}>
            <NumberInput label="Wert" value={x.value} unit={unit} onChange={(value) => setX({ ...x, value })} />
          </Field>
        </>
      )}
      {part === "triggers" && (x.k === "state" || x.k === "number") && <Duration value={(x as Extract<Trigger, { min: number }>).min} onChange={(min) => setX({ ...x, min } as Trigger)} />}
      {x.k === "time" && ("at" in x
        ? <Field label="Uhrzeit"><Time label="Uhrzeit" value={x.at} onChange={(at) => setX({ k: "time", at })} /></Field>
        : (
          <Field label="Von – bis" hint={x.from > x.to ? "Geht über Mitternacht." : undefined}>
            <div className="btn-row"><Time label="Von" value={x.from} onChange={(from) => setX({ ...x, from })} /><Time label="Bis" value={x.to} onChange={(to) => setX({ ...x, to })} /></div>
          </Field>
        ))}
      {x.k === "button" && <ButtonFields x={x} set={setX} />}
      {x.k === "sun" && (
        <>
          <Segments label="Ereignis" value={x.event} onChange={(event) => setX({ ...x, event: event as "sunset" | "sunrise" })} options={[{ value: "sunset", label: "Untergang" }, { value: "sunrise", label: "Aufgang" }]} />
          <Field label="Verschieben"><Slider label="Verschieben" value={x.offset} min={-120} max={120} step={5} format={(v) => (v ? `${v > 0 ? "+" : "−"}${Math.abs(v)} min` : "genau")} onCommit={(offset) => setX({ ...x, offset })} /></Field>
        </>
      )}
      {x.k === "days" && (
        <div className="days" role="group" aria-label="Wochentage">
          {DAYS.map((d) => {
            const on = x.days.includes(d);
            return <button key={d} type="button" aria-pressed={on} className="day" onClick={() => setX({ k: "days", days: on ? x.days.filter((y) => y !== d) : [...x.days, d] })}>{DAY_DE[d]}</button>;
          })}
        </div>
      )}
      {x.k === "dark" && <Segments label="Licht" value={x.dark ? "dark" : "light"} onChange={(v) => setX({ k: "dark", dark: v === "dark" } as Cond)} options={[{ value: "dark", label: "Dunkel" }, { value: "light", label: "Hell" }]} />}
      {x.k === "do" && <ActionFields a={x} set={setX} />}
      {x.k === "do" && x.entity.startsWith("climate.") && store.states["automation.jotunland_heizzeiten"]?.state === "on" && <p className="hint">Die Heizzeiten stellen dieses Thermostat morgens und abends neu ein.</p>}
      {x.k === "notify" && (
        <>
          <Field label="Überschrift"><input className="input" aria-label="Überschrift" placeholder="Jotunland" value={x.title} onChange={(e) => setX({ ...x, title: e.target.value })} /></Field>
          <Field label="Text"><textarea className="input" rows={3} aria-label="Text" value={x.message} onChange={(e) => setX({ ...x, message: e.target.value })} /></Field>
        </>
      )}
      {x.k === "wait" && <Field label="Dauer"><Slider label="Dauer" value={x.min} min={1} max={Math.max(120, x.min)} step={1} format={(v) => `${fmtNum(v, 0)} min`} onCommit={(min) => setX({ k: "wait", min })} /></Field>}
    </Sheet>
  );
}

import { useEffect, useRef, useState } from "react";
import {
  ArrowUp, Bell, ChevronLeft, ChevronRight, DoorOpen, ExternalLink, Flame, Lightbulb, LoaderCircle, Moon, PencilLine, Plus, Pointer, Save, Sparkles, Sun, Thermometer, Trash2, TriangleAlert, type LucideIcon,
} from "lucide-react";
import { errorText, useHass } from "../ha/HassContext";
import { openHomeAssistant } from "../ha/connection";
import { automationAppears, automationById, store, useStates } from "../ha/store";
import {
  AWAY, build, complete, counterpart, describeAction, describeCond, describeTrigger, emptyModel, newId, NOT_LOADED, parse, ready, suggestAlias, SURPLUS,
  type Action, type Cond, type Config, type Model, type Step, type Trigger,
} from "../automation";
import { SENSOR_PREFIX } from "../roomSensor";
import { draftStore, startDraft } from "../drafts";
import { StepSheet, stepIcon, type Part } from "../components/steps";
import { ask, Card, Empty, Skeleton } from "../components/ui";

const Back = ({ href, label }: { href: string; label: string }) => <a className="back" href={href}><ChevronLeft size={18} />{label}</a>;

/* -------------------------------------------------------------- Vorlagen -- */

interface Recipe {
  icon: LucideIcon;
  title: string;
  text: string;
  needs?: (id: string, deviceClass: string) => boolean;
  model: Partial<Model>;
}
const pick: Action = { k: "do", entity: "", service: "" };
const RECIPES: Recipe[] = [
  { icon: Sun, title: "Sonnenstrom nutzen", text: "Gerät einschalten, wenn genug PV-Überschuss da ist", needs: (id) => id === SURPLUS, model: { triggers: [{ k: "number", entity: SURPLUS, op: "above", value: 1500, min: 10 }], actions: [pick] } },
  { icon: Lightbulb, title: "Licht am Abend", text: "Bei Sonnenuntergang einschalten", needs: (id) => id.startsWith("light."), model: { triggers: [{ k: "sun", event: "sunset", offset: 0 }], actions: [pick] } },
  { icon: Pointer, title: "Taster belegen", text: "Drücken schaltet ein Licht oder Gerät um", model: { triggers: [{ k: "button", device: "", press: {} }], actions: [pick] } },
  { icon: Moon, title: "Licht bei Bewegung", text: "Nur wenn es dunkel ist", needs: (_, dc) => ["motion", "occupancy", "presence"].includes(dc), model: { triggers: [{ k: "state", entity: "", to: "on", min: 0 }], conditions: [{ k: "dark", dark: true }], actions: [pick] } },
  { icon: DoorOpen, title: "Fenster vergessen", text: "Meldung, wenn ein Fenster zu lange offen steht", needs: (_, dc) => ["window", "door", "opening"].includes(dc), model: { triggers: [{ k: "state", entity: "", to: "on", min: 15 }], actions: [{ k: "notify", title: "Fenster", message: "Ein Fenster steht seit 15 Minuten offen." }] } },
  { icon: Flame, title: "Raum absenken", text: "Einen Raum zu einer festen Zeit kühler stellen", needs: (id) => id.startsWith("climate."), model: { triggers: [{ k: "time", at: "20:00" }], actions: [pick] } },
  { icon: Bell, title: "Erinnerung", text: "Meldung aufs Handy zu einer festen Zeit", model: { triggers: [{ k: "time", at: "19:00" }], actions: [{ k: "notify", title: "Erinnerung", message: "" }] } },
  { icon: Sparkles, title: "Beim Verlassen", text: "Wenn „Abwesend“ eingeschaltet wird", needs: (id) => id === AWAY, model: { triggers: [{ k: "state", entity: AWAY, to: "on", min: 0 }], actions: [pick] } },
];

function Templates() {
  const draft = draftStore.use();
  const shown = useStates((s) => RECIPES.filter((r) => !r.needs || Object.values(s).some((e) => r.needs!(e.entity_id, String(e.attributes.device_class ?? "")))));
  const row = (Icon: LucideIcon, title: string, text: string, onClick: () => void) => (
    <button key={title} type="button" className="more-link" onClick={onClick}>
      <span className="icon-disc"><Icon size={18} /></span>
      <span><b>{title}</b><small>{text}</small></span>
      <ChevronRight size={18} />
    </button>
  );
  return (
    <div className="view narrow">
      <header className="view-head col"><Back href="#/automationen" label="Automationen" /><h1>Neuer Ablauf</h1></header>
      <nav className="card list-card" aria-label="Anfangen">
        {draft && row(PencilLine, "Angefangenen Ablauf fortsetzen", draft.model.alias || "Noch nicht gespeichert", () => (window.location.hash = "#/automationen/neu/entwurf"))}
        {row(Plus, "Leer anfangen", "Wenn → Nur wenn → Dann selbst zusammenstellen", () => startDraft())}
      </nav>
      <section>
        <h2 className="section-title">Vorlagen</h2>
        <nav className="card list-card" aria-label="Vorlagen">
          {shown.map((r) => row(r.icon, r.title, r.text, () => startDraft(r.model)))}
        </nav>
      </section>
      <p className="hint">„Fenster offen → Heizung aus“ richtet der <a href="#/einrichtung">Assistent</a> für jeden Raum mit Fensterkontakt und Thermostat selbst ein.</p>
    </div>
  );
}

/* ---------------------------------------------------------------- Editor -- */

const describe = (part: Part, x: Step) => (part === "triggers" ? describeTrigger(x as Trigger, store.states) : part === "conditions" ? describeCond(x as Cond, store.states) : describeAction(x as Action, store.states));

function StepCard({ part, title, sub, list, add, onEdit, onUp }: { part: Part; title: string; sub?: string; list: Step[]; add: string; onEdit: (i: number) => void; onUp?: (i: number) => void }) {
  return (
    <Card title={title} sub={sub} className="step-card">
      {list.length > 0 && (
        <ol>
          {list.map((x, i) => {
            const Icon = stepIcon(x), ok = complete(x);
            return (
              <li key={i}>
                <button type="button" className={`step-row ${ok ? "" : "todo"}`} onClick={() => onEdit(i)}>
                  <Icon size={18} /><span>{describe(part, x)}</span><ChevronRight size={16} />
                </button>
                {onUp && i > 0 && <button type="button" className="icon-btn" aria-label="Schritt nach oben" onClick={() => onUp(i)}><ArrowUp size={18} /></button>}
              </li>
            );
          })}
        </ol>
      )}
      <button type="button" className="btn add" onClick={() => onEdit(-1)}><Plus size={16} /> {add}</button>
    </Card>
  );
}

function Editor({ initial, existing, raw }: { initial: Model; existing?: string; raw?: Config }) {
  const { automationApi, notify } = useHass();
  const [m, setM] = useState(initial);
  const [open, setOpen] = useState<{ part: Part; i: number }>();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  // Feste ID: ein zweiter Versuch überschreibt den ersten, statt einen Zwilling anzulegen
  const [id] = useState(() => existing ?? newId());
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);

  const update = (next: Model) => {
    setM(next);
    setErr(undefined);
    if (!existing) draftStore.set((d) => ({ n: 0, ...d, model: next }));
  };
  const setPart = (part: Part, list: Step[]) => update({ ...m, [part]: list });
  const suggested = suggestAlias(m, store.states);
  const alias = m.alias.trim() || suggested;
  const changed = !existing || JSON.stringify(m) !== JSON.stringify(initial);

  const save = async () => {
    setBusy(true);
    setErr(undefined);
    const final = { ...m, alias };
    try {
      if (existing && raw) {
        const now = await automationApi<Config>("GET", id);
        if (JSON.stringify(now) !== JSON.stringify(raw) && !(await ask({ title: "Inzwischen geändert", text: "Der Ablauf wurde an anderer Stelle geändert, zum Beispiel im Editor von Home Assistant. Überschreiben?", action: "Überschreiben", danger: true }))) return;
      }
      await automationApi("POST", id, build(final, store.states));
      if (!(await automationAppears(id, 10_000))) {
        setErr(NOT_LOADED);
        return;
      }
      const here = alive.current;
      const back = existing || !here || draftStore.get()?.back ? null : counterpart(final);
      if (!back) notify(existing ? "Änderung gespeichert" : "Gespeichert und aktiv", "ok");
      if (here) window.location.hash = "#/automationen";
      if (!existing) draftStore.set(null);
      if (back && (await ask({ title: "Gespeichert und aktiv", text: `Soll es auch wieder zurückgehen? Dann bereite ich „${describeAction(back.actions[0], store.states)}“ als zweiten Ablauf vor.`, action: "Vorbereiten", cancel: "Nein, danke" }))) startDraft(back, true);
    } catch (e) {
      setErr(`Nicht gespeichert: ${errorText(e)}`);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!existing) {
      if (!(await ask({ title: "Entwurf verwerfen?", text: "Der angefangene Ablauf wird nicht gespeichert.", action: "Verwerfen", danger: true }))) return;
      draftStore.set(null);
      window.location.hash = "#/automationen";
      return;
    }
    if (!(await ask({ title: "Ablauf löschen?", text: `„${alias}“ wird aus Home Assistant entfernt.`, action: "Löschen", danger: true }))) return;
    setBusy(true);
    try {
      await automationApi("DELETE", existing);
      notify("Ablauf gelöscht", "ok");
      window.location.hash = "#/automationen";
    } catch (e) {
      setErr(`Nicht gelöscht: ${errorText(e)}`);
      setBusy(false);
    }
  };

  const steps = open ? m[open.part] as Step[] : [];
  return (
    <div className="view narrow">
      <header className="view-head col"><Back href="#/automationen" label="Automationen" /><h1>{existing ? "Ablauf ändern" : "Neuer Ablauf"}</h1></header>
      <label className="field">
        <span>Name</span>
        <input className="input" value={m.alias} placeholder={suggested || "Wird aus den Schritten vorgeschlagen"} maxLength={120} onChange={(e) => update({ ...m, alias: e.target.value })} />
      </label>
      <StepCard part="triggers" title="Wenn" sub={m.triggers.length > 1 ? "Eines davon genügt" : undefined} list={m.triggers} add={m.triggers.length ? "Oder …" : "Auslöser wählen"} onEdit={(i) => setOpen({ part: "triggers", i })} />
      <StepCard part="conditions" title="Nur wenn" sub={m.conditions.length > 1 ? "Alles muss gelten" : m.conditions.length ? undefined : "Ohne Bedingung läuft er immer"} list={m.conditions} add="Bedingung" onEdit={(i) => setOpen({ part: "conditions", i })} />
      <StepCard
        part="actions" title="Dann" sub={m.actions.length > 1 ? "Der Reihe nach" : undefined} list={m.actions} add={m.actions.length ? "Weiterer Schritt" : "Aktion wählen"} onEdit={(i) => setOpen({ part: "actions", i })}
        onUp={(i) => setPart("actions", m.actions.map((a, j) => (j === i - 1 ? m.actions[i] : j === i ? m.actions[i - 1] : a)))}
      />
      {err && <p className="note bad" role="alert">{err}</p>}
      <div className="save-bar">
        <button type="button" className="btn" disabled={busy} onClick={remove}><Trash2 size={16} /> {existing ? "Löschen" : "Verwerfen"}</button>
        <button type="button" className="btn primary" disabled={busy || !changed || !ready(m)} onClick={save}>{busy ? <LoaderCircle size={16} className="spin" /> : <Save size={16} />} Speichern</button>
      </div>
      {open && (
        <StepSheet
          key={`${open.part}${open.i}`}
          part={open.part}
          value={steps[open.i]}
          toggle={m.triggers.length > 0 && m.triggers.every((t) => t.k === "button")}
          onClose={() => setOpen(undefined)}
          onDone={(x) => (setPart(open.part, open.i < 0 ? [...steps, x] : steps.map((y, i) => (i === open.i ? x : y))), setOpen(undefined))}
          onRemove={open.i < 0 ? undefined : () => (setPart(open.part, steps.filter((_, i) => i !== open.i)), setOpen(undefined))}
        />
      )}
    </div>
  );
}

/* ----------------------------------------------- Vorhandenen Ablauf öffnen -- */

function Existing({ id }: { id: string }) {
  const { automationApi, settings } = useHass();
  const [state, setState] = useState<{ raw: Config; model: Model | null } | { error: string; fixed?: boolean }>();
  useEffect(() => {
    let stopped = false;
    setState(undefined);
    automationApi<Config>("GET", id).then(
      (raw) => !stopped && setState({ raw, model: parse(raw) }),
      (e) => !stopped && setState({ error: errorText(e), fixed: (e as { status?: number }).status === 404 }),
    );
    return () => void (stopped = true);
  }, [automationApi, id]);
  const title = useStates((s) => String(automationById(s, id)?.attributes.friendly_name ?? "Ablauf"));

  if (state && "model" in state && state.model) return <Editor initial={state.model} existing={id} raw={state.raw} />;
  return (
    <div className="view narrow">
      <header className="view-head col"><Back href="#/automationen" label="Automationen" /><h1>{title}</h1></header>
      {!state && <Skeleton h={220} />}
      {state && "error" in state && (
        <Card>
          {state.fixed ? (
            <Empty icon={Sparkles}>Dieser Ablauf ist fest eingebaut und kommt mit dem Jotunland-Paket. Wie er sich verhält, bestimmen die <a href="#/automationen/stellschrauben">Stellschrauben</a>. Abschalten kannst du ihn in der Liste.</Empty>
          ) : (
            <Empty icon={TriangleAlert}>Der Ablauf lässt sich gerade nicht laden: {state.error}</Empty>
          )}
        </Card>
      )}
      {state && "model" in state && id.startsWith(SENSOR_PREFIX) && (
        <Card>
          <Empty icon={Thermometer}>Dieser Ablauf gibt die Raumtemperatur an ein Thermostat weiter. Ein- und ausschalten kannst du ihn beim Raum unter „Nach Raumfühler heizen“ – dann misst das Thermostat danach auch wieder selbst.</Empty>
          <a className="btn primary wide" href="#/heizung">Zur Heizung</a>
        </Card>
      )}
      {state && "model" in state && !id.startsWith(SENSOR_PREFIX) && (
        <Card>
          <Empty icon={ExternalLink}>Dieser Ablauf kann mehr, als der Baukasten darstellt. Damit nichts verloren geht, änderst du ihn im Editor von Home Assistant.</Empty>
          <button type="button" className="btn primary wide" onClick={() => openHomeAssistant(`/config/automation/edit/${encodeURIComponent(id)}`, settings.url)}>In Home Assistant öffnen</button>
        </Card>
      )}
    </div>
  );
}

export function Builder({ sub }: { sub: string[] }) {
  const draft = draftStore.use();
  const key = sub.join("/");
  useEffect(() => void window.scrollTo(0, 0), [key]);
  if (sub[0] === "bearbeiten" && sub[1]) return <Existing key={sub[1]} id={decodeURIComponent(sub[1])} />;
  if (sub[1] === "entwurf") return <Editor key={draft?.n ?? 0} initial={draft?.model ?? emptyModel()} />;
  return <Templates />;
}

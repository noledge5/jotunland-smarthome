import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Check, ChevronLeft, ChevronRight, Copy, ExternalLink, LoaderCircle, PencilLine, Play, Plus, Save, Sparkles, Thermometer, Trash2, TriangleAlert, Undo2, type LucideIcon,
} from "lucide-react";
import { errorText, useHass } from "../ha/HassContext";
import { openHomeAssistant } from "../ha/connection";
import { automationAppears, automationById, NOT_LOADED, store, useStates } from "../ha/store";
import {
  build, complete, counterpart, describeAction, describeCond, describeTrigger, emptyModel, fillSame, isHeld, newId, nextGap, parse, ready, RUN_HELD, settle, suggestAlias, wantOf,
  type Action, type Cond, type Config, type Model, type Part, type Step, type Trigger,
} from "../automation";
import { pressStore, refreshPresses, usePresses } from "../buttons";
import { SENSOR_PREFIX } from "../roomSensor";
import { draftStore, freshStore, readEdit, startDraft, writeEdit } from "../drafts";
import { modelOf, shownRecipes } from "../recipes";
import { useHasForecast } from "../price";
import { useSunCost } from "../sun";
import { liveLines, type Line } from "../live";
import { StepSheet } from "../components/steps";
import { stepIcon } from "../components/stepIcon";
import { Lookback } from "../components/Lookback";
import { Runs } from "../components/Runs";
import { Sortable } from "../components/Sortable";
import { Fb, useConfirm, useMinute, WAIT } from "../components/feedback";
import { ask, Card, Empty, haptic, Segments, Skeleton, Toggle, type Tone } from "../components/ui";
import { nb, quoted, relTime } from "../format";

const Back = ({ href, label }: { href: string; label: string }) => <a className="back" href={href}><ChevronLeft size={18} />{label}</a>;

/* -------------------------------------------------------------- Vorlagen -- */

function Templates() {
  const { infos } = useHass();
  const draft = draftStore.use(), forecast = useHasForecast(), sun = useSunCost();
  const groups = useMemo(() => shownRecipes(infos, forecast), [infos, forecast]);
  const row = (Icon: LucideIcon, title: string, text: string, onClick: () => void, tone?: Tone) => (
    <button key={title} type="button" className="more-link" onClick={onClick}>
      <span className="icon-disc" data-tone={tone}><Icon size={18} /></span>
      <span><b>{title}</b><small>{text}</small></span>
      <ChevronRight size={18} />
    </button>
  );
  return (
    <div className="view narrow wide">
      <header className="view-head col"><Back href="#/automationen" label="Automationen" /><h1>Neuer Ablauf</h1></header>
      <nav className="card list-card" aria-label="Anfangen">
        {draft && row(PencilLine, "Angefangenen Ablauf fortsetzen", draft.model.alias || suggestAlias(draft.model, store.states) || "Noch nicht gespeichert", () => (window.location.hash = "#/automationen/neu/entwurf"))}
        {row(Plus, "Leer anfangen", "Wenn → Nur wenn → Dann selbst zusammenstellen", () => startDraft({}, { lead: true }))}
      </nav>
      <div className="recipes">
        {groups.map((g) => (
          <section key={g.group}>
            <h2 className="section-title">{g.group}</h2>
            <nav className="card list-card" aria-label={g.group}>
              {g.list.map((r) => row(r.icon, r.title, r.text, () => startDraft(modelOf(r, infos, sun), { lead: true }), g.tone))}
            </nav>
          </section>
        ))}
      </div>
      <p className="hint">„Fenster offen → Heizung aus“ richtet der <a href="#/einrichtung">Assistent</a> für jeden Raum mit Fensterkontakt und Thermostat selbst ein.</p>
    </div>
  );
}

/** Drei Vorschläge für die Liste, solange es noch keinen eigenen Ablauf gibt */
export function Ideas() {
  const { infos } = useHass();
  const list = useMemo(() => shownRecipes(infos, false).flatMap((g) => g.list.filter((r) => r.needs).slice(0, 1).map((r) => ({ r, tone: g.tone }))).slice(0, 3), [infos]);
  return (
    <div className="ideas">
      {list.map(({ r, tone }) => (
        <button key={r.title} type="button" className="more-link" onClick={() => startDraft(modelOf(r, infos), { lead: true })}>
          <span className="icon-disc" data-tone={tone}><r.icon size={18} /></span><span><b>{r.title}</b><small>{r.text}</small></span><ChevronRight size={18} />
        </button>
      ))}
    </div>
  );
}

/* --------------------------------------------------- Wenn → Nur wenn → Dann -- */

const describe = (part: Part, x: Step) => (part === "triggers" ? describeTrigger(x as Trigger, store.states) : part === "conditions" ? describeCond(x as Cond, store.states) : describeAction(x as Action, store.states));

/** Ein Schritt in der Liste: was er tut, und darunter, wie es gerade steht */
function StepRow({ part, x, line, onClick }: { part: Part; x: Step; line?: Line; onClick?: () => void }) {
  const Icon = stepIcon(x), ok = complete(x);
  const inner = (
    <>
      <span className="icon-disc" data-tone={line?.holds === undefined ? undefined : line.holds ? "battery" : "muted"}>{line?.holds ? <Check key="ja" size={18} className="pop" /> : <Icon key="nein" size={18} />}</span>
      <span><b>{nb(describe(part, x))}</b>{ok && line?.text && <small data-tone={line.tone}>{line.tone === "warn" && <TriangleAlert size={13} />}{nb(line.text)}</small>}</span>
      {onClick && <ChevronRight size={16} />}
    </>
  );
  return onClick ? <button type="button" className={`step-row ${ok ? "" : "todo"}`} onClick={onClick}>{inner}</button> : <div className="step-row">{inner}</div>;
}

/** Leitung zwischen den Karten: sie läuft, sobald der Ablauf fertig ist */
const Wire = ({ live }: { live: boolean }) => <div className="wire" data-live={live || undefined} aria-hidden="true"><i /></div>;

/** Die drei Karten eines Ablaufs. Ohne onEdit nur zum Ansehen. */
function Flow({ m, lastRun, onEdit, onAny, onMove }: { m: Model; lastRun?: string | null; onEdit?: (part: Part, i: number) => void; onAny?: (any: boolean) => void; onMove?: (from: number, to: number) => void }) {
  useMinute();
  const last = lastRun ? Date.parse(lastRun) : undefined;
  const lines = JSON.parse(useStates((s) => JSON.stringify(liveLines(m, s, Date.now(), last)))) as Record<Part, Line[]>;
  const done = ready(m);
  const row = (part: Part) => (x: Step, i: number) => <StepRow part={part} x={x} line={lines[part][i]} onClick={onEdit && (() => onEdit(part, i))} />;
  const add = (part: Part, text: string) => onEdit && <button type="button" className="btn add" onClick={() => onEdit(part, -1)}><Plus size={16} /> {text}</button>;
  const plain = (part: Part) => m[part].length > 0 && <ol>{(m[part] as Step[]).map((x, i) => <li key={i}>{row(part)(x, i)}</li>)}</ol>;
  const real = m.conditions.filter((c) => c.k !== "pause").length;
  return (
    <div className="flow-cards">
      <Card title="Wenn" sub={m.triggers.length > 1 ? "Eines davon genügt" : undefined} className="step-card">
        {plain("triggers")}
        {add("triggers", m.triggers.length ? "Oder …" : "Auslöser wählen")}
      </Card>
      <Wire live={done} />
      {(onEdit || m.conditions.length > 0) && (
        <>
          <Card title="Nur wenn" sub={!m.conditions.length ? "Ohne Bedingung läuft er immer" : real > 1 && !onAny ? (m.any ? "Eines genügt" : "Alles muss gelten") : undefined} className="step-card">
            {real > 1 && onAny && <Segments label="Bedingungen" value={m.any ? "any" : "all"} onChange={(v) => onAny(v === "any")} options={[{ value: "all", label: "Alles muss gelten" }, { value: "any", label: "Eines genügt" }]} />}
            {plain("conditions")}
            {add("conditions", "Bedingung")}
          </Card>
          <Wire live={done} />
        </>
      )}
      <Card title="Dann" sub={m.actions.length > 1 ? "Der Reihe nach" : undefined} className="step-card">
        {onMove ? <Sortable items={m.actions} onMove={onMove}>{row("actions")}</Sortable> : plain("actions")}
        {add("actions", m.actions.length ? "Weiterer Schritt" : "Aktion wählen")}
      </Card>
    </div>
  );
}

/* ------------------------------------------------ Vorhandener Ablauf: Kopf -- */

/** An/aus, zuletzt gelaufen, jetzt ausführen */
function Status({ id, m, children }: { id: string; m?: Model; children?: ReactNode }) {
  const { callService, notify } = useHass();
  const e = useStates((s) => automationById(s, id));
  const fb = useConfirm<boolean>();
  useMinute();
  if (!e) return null;
  const on = fb.sending ? !!fb.value : e.state === "on";
  const run = async () => {
    if (!(await ask({ title: "Jetzt ausführen?", text: `Er läuft sofort, ohne „Nur wenn“ zu prüfen.${m && isHeld(m) ? ` ${RUN_HELD}` : ""}`, action: "Ausführen" }))) return;
    callService("automation", "trigger", { entity_id: e.entity_id }).then(() => notify("Ablauf gestartet", "ok"), () => undefined);
  };
  return (
    <Card className="flow-status">
      <div className="helper">
        <span className="row-text"><strong>{on ? "Aktiv" : "Ausgeschaltet"}</strong><small>zuletzt gelaufen: {relTime(e.attributes.last_triggered as string | null)} <Fb fb={fb} /></small></span>
        <Toggle on={on} busy={fb.sending} label="Ablauf aktiv" onChange={(v) => fb.send(v, (s) => s[e.entity_id]?.state === (v ? "on" : "off"), WAIT.schalter, "automation", v ? "turn_on" : "turn_off", { entity_id: e.entity_id })} />
      </div>
      <div className="btn-row even"><button type="button" className="btn small" onClick={run}><Play size={16} /> Jetzt ausführen</button>{children}</div>
    </Card>
  );
}

/* ---------------------------------------------------------------- Editor -- */

/** Schritt einsetzen (i < 0: anhängen), alle füllen, die dasselbe Gerät suchen, und das Dimmen auf die Taste einstellen */
function place(m: Model, part: Part, i: number, x: Step): Model {
  const list = m[part] as Step[];
  const next = { ...m, [part]: i < 0 ? [...list, x] : list.map((y, j) => (j === i ? x : y)) } as Model;
  return settle(fillSame(next, wantOf(list[i]), x), pressStore.get(), m);
}
/** Gegenstück oder zweite Taste – außer es gibt den Ablauf schon */
function partner(m: Model): Model | null {
  const back = counterpart(m, store.states, pressStore.get()), title = back && suggestAlias(back, store.states);
  return Object.values(store.states).some((e) => e.entity_id.startsWith("automation.") && e.attributes.friendly_name === title) ? null : back;
}
const insert = (m: Model, part: Part, i: number, x: Step) => ({ ...m, [part]: [...m[part].slice(0, i), x, ...m[part].slice(i)] }) as Model;

function Editor({ initial, saved, existing, raw, lead: led }: {
  initial: Model;
  /** gespeicherter Stand – weicht von initial ab, wenn eine Änderung noch offen war */
  saved?: Model;
  existing?: string;
  raw?: Config;
  lead?: boolean;
}) {
  const { automationApi, callService, notify, ws } = useHass();
  const [m, setM] = useState(initial);
  const latest = useRef(m);
  latest.current = m;
  // Führt durch alles, was noch fehlt; Schließen beendet das
  const [lead, setLead] = useState(!!led);
  const opened = useRef(0);
  const [open, setOpen] = useState<{ part: Part; i: number; n: number } | undefined>(() => {
    const gap = led && nextGap(initial);
    return gap ? { part: gap.part, i: gap.i, n: 0 } : undefined;
  });
  const show = (part: Part, i: number) => setOpen({ part, i, n: ++opened.current });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  // Feste ID: ein zweiter Versuch überschreibt den ersten, statt einen Zwilling anzulegen
  const [id] = useState(() => existing ?? newId());
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    if (!existing) draftStore.set((d) => d && { ...d, lead: false }); // beim Zurückkommen nicht noch einmal führen
    return () => void (alive.current = false);
  }, [existing]);

  const remotes = m.triggers.flatMap((t) => (t.k === "button" && t.device ? [t.device] : []));
  usePresses(remotes);

  const before = saved ?? initial;
  const changed = !existing || JSON.stringify(m) !== JSON.stringify(before);
  const update = (next: Model) => {
    setM(next);
    setErr(undefined);
    if (!existing) draftStore.set((d) => ({ n: 0, ...d, model: next }));
    else if (raw) writeEdit(existing, JSON.stringify(next) === JSON.stringify(before) ? null : { model: next, raw });
  };
  const suggested = suggestAlias(m, store.states);
  const alias = m.alias.trim() || suggested;
  const gap = nextGap(m);
  const last = useStates((s) => (existing ? (automationById(s, existing)?.attributes.last_triggered as string | null | undefined) : undefined));

  const done = (x: Step) => {
    const next = place(m, open!.part, open!.i, x), then = lead ? nextGap(next) : null;
    update(next);
    if (then) return show(then.part, then.i);
    if (lead) haptic("success");
    setLead(false);
    setOpen(undefined);
  };
  const removeStep = () => {
    const { part, i } = open!, x = m[part][i];
    const rest = { ...m, [part]: (m[part] as Step[]).filter((_, j) => j !== i) } as Model;
    if (rest.conditions.filter((c) => c.k !== "pause").length < 2) delete rest.any;
    const next = settle(rest, pressStore.get());
    update(next);
    setOpen(undefined);
    const undo = () => {
      const now = latest.current;
      // Seitdem nichts geändert: genau der Stand von vorher
      update(now === next ? m : settle({ ...insert(now, part, Math.min(i, now[part].length), x), ...(m.any ? { any: true } : {}) }, pressStore.get()));
    };
    notify("Schritt entfernt", "info", { label: "Rückgängig", run: () => alive.current && undo() });
  };

  const save = async () => {
    setBusy(true);
    setErr(undefined);
    try {
      // Erst beim Dimmen zählt, ob der Taster das Loslassen meldet: Vielleicht tut er es seit eben
      if (m.actions.some((a) => a.k === "dim")) await refreshPresses(ws, remotes);
      const now = settle(m, pressStore.get()), final = { ...now, alias: m.alias.trim() || suggestAlias(now, store.states) };
      if (existing && raw) {
        const there = await automationApi<Config>("GET", id);
        if (JSON.stringify(there) !== JSON.stringify(raw) && !(await ask({ title: "Inzwischen geändert", text: "Der Ablauf wurde an anderer Stelle geändert, zum Beispiel im Editor von Home Assistant. Überschreiben?", action: "Überschreiben", danger: true }))) return;
      }
      await automationApi("POST", id, build(final, store.states));
      if (!(await automationAppears(id, 10_000))) {
        setErr(NOT_LOADED);
        return;
      }
      const here = alive.current;
      const back = existing || !here || draftStore.get()?.back ? null : partner(final);
      if (!back) notify(existing ? "Änderung gespeichert" : "Gespeichert und aktiv", "ok");
      haptic("success");
      freshStore.set(id);
      if (existing) writeEdit(id, null);
      if (here) window.location.hash = "#/automationen";
      if (!existing) draftStore.set(null);
      if (back && (await ask({ title: "Gespeichert und aktiv", text: back.triggers[0].k === "button" ? `Dazu passt ${quoted(suggestAlias(back, store.states))}. Soll ich das als zweiten Ablauf vorbereiten?` : `Soll es auch wieder zurückgehen? Dann bereite ich ${quoted(describeAction(back.actions[0], store.states))} als zweiten Ablauf vor.`, action: "Vorbereiten", cancel: "Nein, danke" }))) startDraft(back, { back: true });
    } catch (e) {
      setErr(`Nicht gespeichert: ${errorText(e)}`);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!existing) {
      if ((m.triggers.length || m.actions.length) && !(await ask({ title: "Entwurf verwerfen?", text: "Der angefangene Ablauf wird nicht gespeichert.", action: "Verwerfen", danger: true }))) return;
      draftStore.set(null);
      window.location.hash = "#/automationen";
      return;
    }
    if (!(await ask({ title: "Ablauf löschen?", text: `${quoted(alias)} wird aus Home Assistant entfernt.`, action: "Löschen", danger: true }))) return;
    setBusy(true);
    try {
      const off = automationById(store.states, existing)?.state === "off";
      await automationApi("DELETE", existing);
      writeEdit(existing, null);
      window.location.hash = "#/automationen";
      notify("Ablauf gelöscht", "ok", {
        label: "Rückgängig",
        run: async () => {
          try {
            await automationApi("POST", existing, raw);
            const there = await automationAppears(existing, 10_000);
            const e = automationById(store.states, existing);
            // Er war ausgeschaltet – neu angelegte Abläufe sind immer an
            if (off && e) await callService("automation", "turn_off", { entity_id: e.entity_id });
            freshStore.set(existing);
            notify(there ? "Ablauf ist wieder da" : NOT_LOADED, there ? "ok" : "bad");
          } catch (e) {
            notify(`Nicht wiederhergestellt: ${errorText(e)}`, "bad");
          }
        },
      });
    } catch (e) {
      setErr(`Nicht gelöscht: ${errorText(e)}`);
      setBusy(false);
    }
  };

  return (
    <div className="view narrow wide">
      <header className="view-head col"><Back href="#/automationen" label="Automationen" /><h1>{existing ? alias : "Neuer Ablauf"}</h1></header>
      {saved && changed && (
        <div className="notice"><span>Diese Änderung ist noch nicht gespeichert.</span><button type="button" className="btn small" onClick={() => update(saved)}><Undo2 size={16} /> Zurück zum gespeicherten Stand</button></div>
      )}
      <div className="flow-page">
        {existing && <Status id={existing} m={m}><button type="button" className="btn small" onClick={() => startDraft({ ...m, alias: m.alias ? `${m.alias} (Kopie)` : "" })}><Copy size={16} /> Kopieren</button></Status>}
        <div className="flow-main">
          <Flow
            m={m} lastRun={last} onEdit={show}
            onAny={(any) => update({ ...m, any: any || undefined })}
            onMove={(from, to) => {
              const list = [...m.actions];
              list.splice(to, 0, ...list.splice(from, 1));
              update({ ...m, actions: list });
            }}
          />
          <label className="field">
            <span>Name</span>
            <input className="input" value={m.alias} placeholder={suggested || "Ergibt sich aus den Schritten"} maxLength={120} onChange={(e) => update({ ...m, alias: e.target.value })} />
          </label>
        </div>
        <Lookback m={m} />
        {existing && <Runs id={existing} raw={raw} />}
      </div>
      {err && <p className="note bad" role="alert">{err}</p>}
      <div className="save-bar">
        <button type="button" className="btn" disabled={busy} onClick={remove}><Trash2 size={16} /> {existing ? "Löschen" : "Verwerfen"}</button>
        {gap
          ? <button type="button" className="btn primary" onClick={() => (setLead(true), show(gap.part, gap.i))}><span>{gap.text}</span><ChevronRight size={18} /></button>
          : <button type="button" className="btn primary" disabled={busy || !changed} onClick={save}>{busy ? <LoaderCircle size={16} className="spin" /> : changed ? <Save size={16} /> : <Check size={16} />} {changed ? "Speichern" : "Gespeichert"}</button>}
      </div>
      {open && (
        <StepSheet
          page={String(open.n)}
          part={open.part}
          value={(m[open.part] as Step[])[open.i]}
          model={m}
          next={(x) => lead && !!nextGap(place(m, open.part, open.i, x))}
          onClose={() => (setLead(false), setOpen(undefined))}
          onDone={done}
          onRemove={open.i < 0 || lead ? undefined : removeStep}
        />
      )}
    </div>
  );
}

/* ----------------------------------------------- Vorhandenen Ablauf öffnen -- */

/** Fest eingebauter Ablauf (Paket, Hausregeln): ansehen, an/aus, letzte Läufe */
function BuiltIn({ id }: { id: string }) {
  const { ws } = useHass();
  const entity = useStates((s) => automationById(s, id)?.entity_id);
  const last = useStates((s) => automationById(s, id)?.attributes.last_triggered as string | null | undefined);
  const [raw, setRaw] = useState<Config>();
  useEffect(() => {
    let stopped = false;
    if (entity) ws<{ config: Config | null }>({ type: "automation/config", entity_id: entity }).then((r) => !stopped && r.config && setRaw(r.config), () => undefined);
    return () => void (stopped = true);
  }, [ws, entity]);
  const m = useMemo(() => (raw ? parse(raw) : null), [raw]);
  // „(sensor.jotunland_heizplan)“ hilft nur beim Lesen des Pakets
  const text = typeof raw?.description === "string" ? raw.description.replace(/\s*\([^)]*jotunland_[^)]*\)/g, "").trim() : "";
  return (
    <div className="flow-page">
      <Status id={id} />
      <div className="flow-main">
        <Card title="Fest eingebaut" icon={Sparkles}>
          {text && <p>{text}</p>}
          <p className="hint">Kommt mit dem Jotunland-Paket. Wie er sich verhält, bestimmen die <a href="#/automationen/stellschrauben">Stellschrauben</a>.</p>
        </Card>
        {m && <Flow m={m} lastRun={last} />}
      </div>
      <Runs id={id} raw={raw} />
    </div>
  );
}

function Existing({ id }: { id: string }) {
  const { automationApi, settings } = useHass();
  const [state, setState] = useState<{ raw: Config; model: Model | null; edit?: Model } | { error: string; fixed?: boolean }>();
  useEffect(() => {
    let stopped = false;
    setState(undefined);
    automationApi<Config>("GET", id).then(
      (raw) => {
        if (stopped) return;
        const edit = readEdit(id);
        // Beruht die offene Änderung auf einem älteren Stand, würde sie den neueren überschreiben
        const fits = edit && JSON.stringify(edit.raw) === JSON.stringify(raw);
        if (edit && !fits) writeEdit(id, null);
        setState({ raw, model: parse(raw), edit: fits ? edit.model : undefined });
      },
      (e) => !stopped && setState({ error: errorText(e), fixed: (e as { status?: number }).status === 404 }),
    );
    return () => void (stopped = true);
  }, [automationApi, id]);
  const title = useStates((s) => String(automationById(s, id)?.attributes.friendly_name ?? "Ablauf"));

  if (state && "model" in state && state.model) return <Editor initial={state.edit ?? state.model} saved={state.edit && state.model} existing={id} raw={state.raw} />;
  return (
    <div className="view narrow wide">
      <header className="view-head col"><Back href="#/automationen" label="Automationen" /><h1>{title}</h1></header>
      {!state && <Skeleton h={220} />}
      {state && "error" in state && (state.fixed ? <BuiltIn id={id} /> : <Card><Empty icon={TriangleAlert}>Der Ablauf lässt sich gerade nicht laden: {state.error}</Empty></Card>)}
      {state && "model" in state && id.startsWith(SENSOR_PREFIX) && (
        <div className="flow-page">
          <Card className="flow-main">
            <Empty icon={Thermometer}>Dieser Ablauf gibt die Raumtemperatur an ein Thermostat weiter. Ein- und ausschalten kannst du ihn beim Raum unter „Nach Raumfühler heizen“ – dann misst das Thermostat danach auch wieder selbst.</Empty>
            <a className="btn primary wide" href="#/heizung">Zur Heizung</a>
          </Card>
          <Runs id={id} raw={state.raw} />
        </div>
      )}
      {state && "model" in state && !id.startsWith(SENSOR_PREFIX) && (
        <div className="flow-page">
          <Status id={id} />
          <Card className="flow-main">
            <Empty icon={ExternalLink}>Dieser Ablauf kann mehr, als der Baukasten darstellt. Damit nichts verloren geht, änderst du ihn im Editor von Home Assistant.</Empty>
            <button type="button" className="btn primary wide" onClick={() => openHomeAssistant(`/config/automation/edit/${encodeURIComponent(id)}`, settings.url)}>In Home Assistant öffnen</button>
          </Card>
          <Runs id={id} raw={state.raw} />
        </div>
      )}
    </div>
  );
}

export function Builder({ sub }: { sub: string[] }) {
  const draft = draftStore.use();
  const key = sub.join("/");
  useEffect(() => void window.scrollTo(0, 0), [key]);
  if (sub[0] === "bearbeiten" && sub[1]) return <Existing key={sub[1]} id={decodeURIComponent(sub[1])} />;
  if (sub[1] === "entwurf") return <Editor key={draft?.n ?? 0} initial={draft?.model ?? emptyModel()} lead={draft?.lead} />;
  return <Templates />;
}

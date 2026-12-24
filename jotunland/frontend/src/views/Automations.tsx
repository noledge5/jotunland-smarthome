import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Car, ChevronRight, Droplets, PencilLine, Play, Plus, ScrollText, SlidersHorizontal, Thermometer, TriangleAlert, Workflow, type LucideIcon } from "lucide-react";
import { PAGE, part } from "../components/part";
import { useHass } from "../ha/HassContext";
import { store, useEntityById, useStates } from "../ha/store";
import { complete, entitiesOf, ID_PREFIX, isHeld, parse, RUN_HELD, suggestAlias, type Config, type Model } from "../automation";
import { draftStore, freshStore, readEdit } from "../drafts";
import { nextStart } from "../live";
import { INTERNAL_SCRIPT } from "../setup";
import { ask, Badge, Card, Empty, Segments, Skeleton, Toggle } from "../components/ui";
import { HelperControl } from "../components/controls";
import { stepIcon } from "../components/stepIcon";
import { Fb, useConfirm, useMinute, WAIT } from "../components/feedback";
import { name, nb, quoted, relTime, unavailable } from "../format";
import { HOLIDAYS, HOUSE_WEEKEND } from "../roomPlan";
import type { EntityInfo } from "../discovery";

const Builder = part(() => import("./Builder").then((m) => m.Builder), PAGE);
const Ideas = part(() => import("./Builder").then((m) => m.Ideas), <Skeleton h={200} />);

const HELPER_DOMAINS = ["input_boolean", "input_number", "input_select", "input_datetime"];

/** Eigene Abläufe mitsamt Inhalt: für Symbol, nächsten Start und die Warnung, wenn ein Gerät fehlt */
function useModels(list: EntityInfo[]): Record<string, Model | null> {
  const { ws } = useHass();
  const [out, setOut] = useState<Record<string, Model | null>>({});
  const fresh = freshStore.use();
  const ids = list.map((i) => i.id).join();
  useEffect(() => {
    let stopped = false;
    if (ids) void Promise.all(ids.split(",").map((entity_id) => ws<{ config: Config | null }>({ type: "automation/config", entity_id }).then((r) => [entity_id, r.config && parse(r.config)] as const, () => [entity_id, null] as const))).then((x) => !stopped && setOut(Object.fromEntries(x)));
    return () => void (stopped = true);
  }, [ws, ids, fresh]);
  return out;
}

/** Was in der Zeile unter dem Namen steht: nächster Start, sonst der letzte */
function useWhen(id: string, m?: Model | null): string[] {
  return useStates((s) => {
    const t = m?.triggers.find((x) => complete(x) && (x.k === "sun" || x.k === "time" || x.k === "cheap")), last = s[id]?.attributes.last_triggered as string | null | undefined;
    const next = t && s[id]?.state === "on" ? nextStart(t, s, Date.now()) : undefined;
    return [next ?? "", last ? `zuletzt ${relTime(last)}` : next ? "" : "noch nie gelaufen"].filter(Boolean);
  });
}

function AutomationRow({ id, icon, m }: { id: string; icon?: LucideIcon; m?: Model | null }) {
  const { callService, notify } = useHass();
  const e = useEntityById(id);
  const fb = useConfirm<boolean>();
  const when = useWhen(id, m);
  const gone = useStates((s) => (m ? [...m.triggers, ...m.conditions, ...m.actions].flatMap(entitiesOf).find((x) => !s[x]) : undefined));
  const key = String(e?.attributes.id ?? "");
  const fresh = freshStore.use() === key && !!key;
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!fresh) return;
    row.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    const t = window.setTimeout(() => freshStore.set(null), 2600);
    return () => window.clearTimeout(t);
  }, [fresh]);
  if (!e) return null;
  const on = fb.sending ? !!fb.value : e.state === "on";
  const run = async () => {
    if (!(await ask({ title: "Jetzt ausführen?", text: `${quoted(name(e))} läuft sofort, ohne die eigenen Bedingungen zu prüfen (zum Beispiel Uhrzeit oder Lademodus).${m && isHeld(m) ? ` ${RUN_HELD}` : ""}`, action: "Ausführen" }))) return;
    callService("automation", "trigger", { entity_id: id }).then(() => notify("Ablauf gestartet", "ok"), () => undefined);
  };
  const Icon = m?.triggers[0] ? stepIcon(m.triggers[0]) : icon;
  const open = !!key.startsWith(ID_PREFIX) && !!readEdit(key);
  // „Stehlampe einschalten · Bei Sonnenuntergang“: der Anlass gehört in die zweite Zeile
  const [title, cause] = m ? name(e).split(" · ", 2) : [name(e)];
  const text = (
    <>
      <strong>{title}</strong>
      <small className="parts">{unavailable(e) ? <span>nicht erreichbar – in Home Assistant prüfen</span> : [cause, ...when].filter(Boolean).map((x) => <span key={x}>{nb(x!)}</span>)}<Fb fb={fb} /></small>
      {(gone || open) && <span className="badges">{gone && <Badge tone="warn"><TriangleAlert size={12} />Gerät fehlt</Badge>}{open && <Badge tone="info">Änderung nicht gespeichert</Badge>}</span>}
    </>
  );
  return (
    <li ref={row} className={on ? undefined : "is-off"} data-fresh={fresh || undefined}>
      {Icon && <span className="icon-disc"><Icon size={18} /></span>}
      {key ? <a className="row-text" href={`#/automationen/bearbeiten/${encodeURIComponent(key)}`}>{text}</a> : <div className="row-text">{text}</div>}
      <button type="button" className="icon-btn run" aria-label={`${name(e)} jetzt ausführen`} title="Jetzt ausführen" disabled={unavailable(e)} onClick={run}><Play size={18} /></button>
      <Toggle on={on} busy={fb.sending} disabled={unavailable(e)} label={`${name(e)} aktiv`} onChange={(v) => fb.send(v, (s) => s[id]?.state === (v ? "on" : "off"), WAIT.schalter, "automation", v ? "turn_on" : "turn_off", { entity_id: id })} />
    </li>
  );
}

/** Eigene zuerst, dann die eingebauten nach Thema */
function AutomationList({ list }: { list: EntityInfo[] }) {
  const draft = draftStore.use();
  const keyOf = (i: EntityInfo) => String(i.entity.attributes.id ?? "");
  const own = list.filter((i) => keyOf(i).startsWith(ID_PREFIX));
  const built = list.filter((i) => !own.includes(i) && isOurs(i)), other = list.filter((i) => !own.includes(i) && !isOurs(i));
  const models = useModels(own);
  const group = (title: ReactNode, items: EntityInfo[], icon?: LucideIcon) => items.length > 0 && (
    <section className="helper-group">
      <h2>{title}</h2>
      <ul className="rows">{items.map((a) => <AutomationRow key={a.id} id={a.id} icon={icon} />)}</ul>
    </section>
  );
  return (
    <>
      <Card title="Eigene Abläufe" sub={own.length ? undefined : "Noch keine. Eine Vorlage führt dich in einer Minute durch:"}>
        {draft && (
          <a className="chosen" href="#/automationen/neu/entwurf">
            <span className="icon-disc"><PencilLine size={18} /></span>
            <span><b>{draft.model.alias || suggestAlias(draft.model, store.states) || "Angefangener Ablauf"}</b><small>angefangen, noch nicht gespeichert</small></span><ChevronRight size={18} />
          </a>
        )}
        {own.length > 0 ? <ul className="rows">{own.map((a) => <AutomationRow key={a.id} id={a.id} m={models[a.id]} icon={Workflow} />)}</ul> : <Ideas />}
      </Card>
      {(built.length > 0 || other.length > 0) && (
        <Card>
          {GROUPS.map((t) => <Fragment key={t}>{group(t, built.filter((i) => topicOf(i.id) === t), TOPIC_ICON[t])}</Fragment>)}
          {group("Andere in Home Assistant", other, Workflow)}
        </Card>
      )}
      {!built.length && <p className="hint">Die fertigen Abläufe für Heizung, Wallbox und Warmwasser installiert der <a href="#/einrichtung">Assistent</a>.</p>}
    </>
  );
}

/** Stellschrauben nach Thema statt alphabetisch durcheinander */
const TOPICS: [string, RegExp][] = [
  ["Heizung", /heiz|raumf|thermostat|komfort|eco|absenk|wochenende|feiertag|abwesen|fenster|sommer|pellet/],
  ["Warmwasser", /warmwasser|ac_thor|acthor/],
  ["Wallbox", /wallbox|batterie|laden/],
];
const GROUPS = [...TOPICS.map(([t]) => t), "Weitere"];
const TOPIC_ICON: Record<string, LucideIcon> = { Heizung: Thermometer, Warmwasser: Droplets, Wallbox: Car, Weitere: Workflow };
const topicOf = (id: string) => (/ac_thor|warmwasser/.test(id) ? "Warmwasser" : TOPICS.find(([, re]) => re.test(id))?.[0] ?? "Weitere");

/** Reihenfolge wie beim Einstellen gedacht: Temperaturen, Zeiten, dann Schalter. Unbekanntes folgt alphabetisch. */
const ORDER = ["wallbox_modus", "komfort_temperatur", "eco_temperatur", "heizen_start", "heizen_ende", "wochenende", "wochenende_start", "wochenende_ende", "feiertage", "abwesend", "sommerbetrieb", "warmwasser_minimum", "wallbox_min_ampere", "wallbox_max_ampere", "wallbox_phasen", "batterie_vorrang"];
const rank = (id: string) => (ORDER.indexOf(id.split(".")[1].replace("jotunland_", "")) + 1 || ORDER.length + 1);

function HelperGroups({ list }: { list: EntityInfo[] }) {
  // Was zum Wochenende gehört nur, wenn es auch gilt
  const weekend = useEntityById(HOUSE_WEEKEND.an)?.state === "on";
  list = list.filter((h) => weekend || ![HOUSE_WEEKEND.start, HOUSE_WEEKEND.ende, HOLIDAYS.wahl].includes(h.id)).sort((a, b) => rank(a.id) - rank(b.id));
  const groups = GROUPS.map((t) => ({ t, items: list.filter((h) => topicOf(h.id) === t) })).filter((g) => g.items.length);
  return (
    <>
      {groups.map((g) => (
        <section key={g.t} className="helper-group">
          {groups.length > 1 && <h2>{g.t}</h2>}
          {g.items.map((h) => <HelperControl key={h.id} id={h.id} />)}
        </section>
      ))}
    </>
  );
}

// Automationen heißen in HA nach ihrem Alias – die der Hausregeln erkennt man an der festen ID
const isOurs = (i: EntityInfo) => /^(jotunland|ac_thor)/.test(i.id.split(".")[1]) || /^(jotunland|ac_thor)/.test(String(i.entity.attributes.id ?? ""));

export function Automations({ sub }: { sub: string[] }) {
  return sub[0] === "neu" || sub[0] === "bearbeiten" ? <Builder sub={sub} /> : <Lists start={sub[0] === "stellschrauben" ? "helper" : "automation"} />;
}

function Lists({ start }: { start: string }) {
  const { infos } = useHass();
  const [tab, setTab] = useState(start);
  useEffect(() => setTab(start), [start]);
  // Von hier geht es meist in den Baukasten: schon vorholen
  useEffect(() => void Builder.fetch().catch(() => undefined), []);
  const [scope, setScope] = useState("jotunland");
  useMinute();
  const lists = useMemo(() => {
    const mine = (i: EntityInfo) => scope === "all" || isOurs(i);
    const pick = (test: (i: EntityInfo) => boolean) => infos.filter((i) => test(i) && mine(i)).sort((a, b) => a.name.localeCompare(b.name, "de"));
    return {
      automation: pick((i) => i.domain === "automation"),
      helper: pick((i) => HELPER_DOMAINS.includes(i.domain) && !/ac_thor_auto_sollwert|jotunland_raum_/.test(i.id)),
      script: pick((i) => i.domain === "script" && !INTERNAL_SCRIPT.test(i.id)),
    };
  }, [infos, scope]);

  return (
    <div className="view narrow">
      <header className="view-head">
        <h1>Automationen</h1>
        <a className="btn primary small" href="#/automationen/neu"><Plus size={16} /> Neu</a>
      </header>
      <div className="toolbar">
        <Segments label="Umfang" value={scope} onChange={setScope} options={[{ value: "jotunland", label: "Dieses Haus" }, { value: "all", label: "Alle" }]} />
      <Segments
        label="Bereich"
        value={tab}
        onChange={setTab}
        options={[{ value: "automation", label: "Abläufe" }, { value: "helper", label: "Stellschrauben" }, { value: "script", label: "Skripte" }]}
      />
      </div>
      {tab === "automation" && <AutomationList list={lists.automation} />}
      {tab === "helper" && (
        <Card>
          {lists.helper.length === 0 ? <Empty icon={SlidersHorizontal}>Keine Stellschrauben gefunden.</Empty> : <HelperGroups list={lists.helper} />}
        </Card>
      )}
      {tab === "script" && (
        <Card>
          {lists.script.length === 0 ? <Empty icon={ScrollText}>Keine Skripte gefunden.</Empty> : <div className="helpers">{lists.script.map((s) => <HelperControl key={s.id} id={s.id} />)}</div>}
        </Card>
      )}
    </div>
  );
}

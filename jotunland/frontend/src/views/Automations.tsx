import { lazy, useEffect, useMemo, useState } from "react";
import { Play, Plus, ScrollText, SlidersHorizontal, Workflow } from "lucide-react";
import { load } from "../load";
import { useHass } from "../ha/HassContext";
import { useEntityById } from "../ha/store";
import { INTERNAL_SCRIPT } from "../setup";
import { ask, Card, Empty, Segments, Toggle } from "../components/ui";
import { HelperControl } from "../components/controls";
import { Fb, useConfirm, useMinute, WAIT } from "../components/feedback";
import { name, relTime, unavailable } from "../format";
import { HOUSE_WEEKEND } from "../roomPlan";
import type { EntityInfo } from "../discovery";

const Builder = lazy(() => load(() => import("./Builder")).then((m) => ({ default: m.Builder })));

const HELPER_DOMAINS = ["input_boolean", "input_number", "input_select", "input_datetime"];

function AutomationRow({ id }: { id: string }) {
  const { callService, notify } = useHass();
  const e = useEntityById(id);
  const fb = useConfirm<boolean>();
  if (!e) return null;
  const on = fb.sending ? !!fb.value : e.state === "on";
  const run = async () => {
    if (!(await ask({ title: "Jetzt ausführen?", text: `„${name(e)}“ läuft sofort, ohne die eigenen Bedingungen zu prüfen (zum Beispiel Uhrzeit oder Lademodus).`, action: "Ausführen" }))) return;
    callService("automation", "trigger", { entity_id: id }).then(() => notify("Automation ausgeführt", "ok"), () => undefined);
  };
  const text = (
    <>
      <strong>{name(e)}</strong>
      <small>{unavailable(e) ? "nicht erreichbar – in Home Assistant prüfen" : `zuletzt ausgelöst: ${relTime(e.attributes.last_triggered as string | null)}`} <Fb fb={fb} /></small>
    </>
  );
  return (
    <li>
      {e.attributes.id ? <a className="row-text" href={`#/automationen/bearbeiten/${encodeURIComponent(String(e.attributes.id))}`}>{text}</a> : <div className="row-text">{text}</div>}
      <button type="button" className="icon-btn" aria-label={`${name(e)} jetzt ausführen`} title="Jetzt ausführen" disabled={unavailable(e)} onClick={run}><Play size={18} /></button>
      <Toggle on={on} busy={fb.sending} disabled={unavailable(e)} label={`${name(e)} aktiv`} onChange={(v) => fb.send(v, (s) => s[id]?.state === (v ? "on" : "off"), WAIT.schalter, "automation", v ? "turn_on" : "turn_off", { entity_id: id })} />
    </li>
  );
}

/** Stellschrauben nach Thema statt alphabetisch durcheinander */
const TOPICS: [string, RegExp][] = [
  ["Heizung", /heiz|komfort|eco|absenk|wochenende|abwesend|fenster|sommer|pellet/],
  ["Warmwasser", /warmwasser|ac_thor|acthor/],
  ["Wallbox", /wallbox|batterie|laden/],
];
const topicOf = (id: string) => (/ac_thor|warmwasser/.test(id) ? "Warmwasser" : TOPICS.find(([, re]) => re.test(id))?.[0] ?? "Weitere");

/** Reihenfolge wie beim Einstellen gedacht: Temperaturen, Zeiten, dann Schalter. Unbekanntes folgt alphabetisch. */
const ORDER = ["wallbox_modus", "komfort_temperatur", "eco_temperatur", "heizen_start", "heizen_ende", "wochenende", "wochenende_start", "wochenende_ende", "abwesend", "sommerbetrieb", "warmwasser_minimum", "wallbox_min_ampere", "wallbox_max_ampere", "wallbox_phasen", "batterie_vorrang"];
const rank = (id: string) => (ORDER.indexOf(id.split(".")[1].replace("jotunland_", "")) + 1 || ORDER.length + 1);

function HelperGroups({ list }: { list: EntityInfo[] }) {
  // Zeiten fürs Wochenende nur, wenn sie auch gelten
  const weekend = useEntityById(HOUSE_WEEKEND.an)?.state === "on";
  list = list.filter((h) => weekend || (h.id !== HOUSE_WEEKEND.start && h.id !== HOUSE_WEEKEND.ende)).sort((a, b) => rank(a.id) - rank(b.id));
  const groups = [...TOPICS.map(([t]) => t), "Weitere"].map((t) => ({ t, items: list.filter((h) => topicOf(h.id) === t) })).filter((g) => g.items.length);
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

export function Automations({ sub }: { sub: string[] }) {
  return sub[0] === "neu" || sub[0] === "bearbeiten" ? <Builder sub={sub} /> : <Lists start={sub[0] === "stellschrauben" ? "helper" : "automation"} />;
}

function Lists({ start }: { start: string }) {
  const { infos } = useHass();
  const [tab, setTab] = useState(start);
  useEffect(() => setTab(start), [start]);
  const [scope, setScope] = useState("jotunland");
  useMinute();
  const lists = useMemo(() => {
    // Automationen heißen in HA nach ihrem Alias – die der Hausregeln erkennt man an der festen ID
    const mine = (i: EntityInfo) => scope === "all" || /^(jotunland|ac_thor)/.test(i.id.split(".")[1]) || /^(jotunland|ac_thor)/.test(String(i.entity.attributes.id ?? ""));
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
      {tab === "automation" && (
        <Card>
          {lists.automation.length === 0 ? <Empty icon={Workflow}>Noch keine Automationen. Der <a href="#/einrichtung">Assistent</a> installiert die fertigen, eigene legst du mit „Neu“ an.</Empty> : <ul className="rows">{lists.automation.map((a) => <AutomationRow key={a.id} id={a.id} />)}</ul>}
        </Card>
      )}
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

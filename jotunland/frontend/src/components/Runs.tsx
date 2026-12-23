import { useEffect, useMemo, useState } from "react";
import { ListChecks } from "lucide-react";
import { useHass } from "../ha/HassContext";
import { store, useStates, automationById } from "../ha/store";
import { describeStop, describeTrigger, entitiesOf, nameOf, parse, type Config } from "../automation";
import { fmtClock, fmtDay, translate } from "../history";
import { nb } from "../format";
import { Badge, Card, Skeleton } from "./ui";

/** Kurzfassung aus trace/list – Home Assistant hebt die letzten fünf Läufe auf */
interface Trace {
  run_id: string;
  state: string;
  script_execution?: string | null;
  last_step?: string | null;
  error?: string;
  trigger?: string | null;
  timestamp: { start: string; finish: string | null };
}

type Result = { tone: "ok" | "muted" | "bad" | "info"; text: string; note?: string };
export function resultOf(t: Trace, raw: Config | undefined): Result {
  if (t.error) return { tone: "bad", text: "Fehler", note: t.error };
  if (t.state === "running") return { tone: "info", text: "läuft gerade" };
  switch (t.script_execution) {
    case "finished": return { tone: "ok", text: "gelaufen" };
    case "failed_conditions": {
      const what = raw && describeStop(raw, t.last_step ?? "", store.states);
      return { tone: "muted", text: "aufgehalten", note: what ? `galt nicht: ${what}` : "eine Bedingung galt nicht" };
    }
    case "failed_single": case "failed_max_runs": return { tone: "muted", text: "übersprungen", note: "der vorige Lauf war noch nicht fertig" };
    case "cancelled": return { tone: "muted", text: "abgelöst", note: "ein neuer Anlass hat ihn von vorn begonnen" };
    case "aborted": return { tone: "muted", text: "beendet", note: "das Warten dauerte zu lange" };
    default: return { tone: t.script_execution === "error" ? "bad" : "muted", text: t.script_execution === "error" ? "Fehler" : "beendet" };
  }
}

/** Was in den letzten Läufen passiert ist und woran sie scheiterten */
export function Runs({ id, raw }: { id: string; raw?: Config }) {
  const { ws } = useHass();
  const last = useStates((s) => automationById(s, id)?.attributes.last_triggered as string | null | undefined);
  const [list, setList] = useState<Trace[] | null>();
  useEffect(() => {
    let stopped = false;
    const get = () => ws<Trace[]>({ type: "trace/list", domain: "automation", item_id: id }).then(
      (l) => !stopped && setList([...l].sort((a, b) => b.timestamp.start.localeCompare(a.timestamp.start))),
      () => !stopped && setList(null), // ohne Admin-Rechte nicht lesbar
    );
    void get();
    // Gescheiterte Läufe ändern last_triggered nicht – deshalb auch so regelmäßig nachsehen
    const t = window.setInterval(() => document.visibilityState === "visible" && void get(), 10_000);
    return () => {
      stopped = true;
      window.clearInterval(t);
    };
  }, [ws, id, last]);
  const m = useMemo(() => raw && parse(raw), [raw]);
  /** „state of binary_sensor.fenster_bad“ → „Fenster Bad wird geöffnet“ */
  const cause = (t: Trace) => {
    if (!t.trigger) return "von Hand gestartet";
    const id = /\b[a-z_]+\.[a-z0-9_]+\b/.exec(t.trigger)?.[0];
    const hit = id && m?.triggers.find((x) => entitiesOf(x).includes(id));
    return hit && "entity" in hit ? describeTrigger({ ...hit, entity: id, more: undefined }, store.states) : id ? nameOf(store.states, id) : translate(t.trigger);
  };
  return (
    <Card title="Letzte Läufe" icon={ListChecks} tone="grid">
      {list === undefined ? <Skeleton h={64} /> : !list?.length ? <p className="hint">{last ? "Einzelheiten hebt Home Assistant nur bis zum nächsten Neustart auf." : "Er ist noch nicht gelaufen."}</p> : (
        <ul className="rows compact runs">
          {list.map((t) => {
            const r = resultOf(t, raw), at = Date.parse(t.timestamp.start);
            return (
              <li key={t.run_id}>
                <span>{nb(cause(t))}<small><time>{fmtDay(at)}, {fmtClock(at)}</time>{r.note && ` · ${r.note}`}</small></span>
                <Badge tone={r.tone}>{r.text}</Badge>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

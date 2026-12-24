import { useEffect, useMemo, useState } from "react";
import { ListChecks } from "lucide-react";
import { useHass } from "../ha/HassContext";
import { automationById, deviceNames, store, useStates } from "../ha/store";
import { describeStop, describeTrigger, entitiesOf, isCheapConfig, isHeldConfig, nameOf, parse, type Config } from "../automation";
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
/** null: kein eigener Lauf. Beim Dimmen beendet das Loslassen nur den vorigen, und manche Taster melden das Halten immer wieder.
 *  Nach einem Neustart sieht die günstigste Zeit nach, ob sie schon dran war. */
export function resultOf(t: Trace, raw: Config | undefined): Result | null {
  if (t.error) return { tone: "bad", text: "Fehler", note: t.error };
  if (t.state === "running") return { tone: "info", text: "läuft gerade" };
  const at = t.last_step ?? "", stop = (raw?.actions as Config[] | undefined)?.[Number(/^action\/(\d+)/.exec(at)?.[1])];
  if (raw && isHeldConfig(raw)) {
    if (/^(action\/0\/|condition\/0$)/.test(at)) return null;
    if (t.script_execution === "cancelled" || t.script_execution === "finished") return { tone: "ok", text: "gedimmt" };
    if (t.script_execution === "aborted" && stop?.condition) return { tone: "muted", text: "nichts zu tun", note: "Heller oder dunkler ging es nicht" };
  }
  if (raw && t.script_execution === "failed_conditions" && isCheapConfig(raw) && /^condition\/0(\/|$)/.test(at)) return null;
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
    // „mqtt topic zigbee2mqtt/Taster Flur/action“ nennt das Gerät, aber nicht die Taste
    const keys = /^(mqtt topic|event|device)\b/.test(t.trigger) ? (m?.triggers ?? []).filter((x) => x.k === "button") : [];
    if (keys.length) return keys.length === 1 ? describeTrigger(keys[0], store.states) : [...new Set(keys.map((x) => deviceNames.get(x.device) ?? "Taster"))].join(" oder ");
    // „time change or manual update via template“
    const cheap = / via template$/.test(t.trigger) ? (m?.triggers ?? []).filter((x) => x.k === "cheap") : [];
    if (cheap.length) return describeTrigger(cheap[0], store.states, cheap.length > 1);
    const id = /\b[a-z_]+\.[a-z0-9_]+\b/.exec(t.trigger)?.[0];
    const hit = id && m?.triggers.find((x) => entitiesOf(x).includes(id));
    return hit && "entity" in hit ? describeTrigger({ ...hit, entity: id, more: undefined }, store.states) : id ? nameOf(store.states, id) : translate(t.trigger);
  };
  const runs = list?.flatMap((t) => {
    const r = resultOf(t, raw);
    return r ? [{ t, r }] : [];
  });
  return (
    <Card title="Letzte Läufe" icon={ListChecks} tone="grid">
      {list === undefined ? <Skeleton h={64} /> : !runs?.length ? <p className="hint">{last ? "Einzelheiten dazu hat Home Assistant nicht mehr: Es hebt nur die letzten Läufe auf, und die nur bis zum Neustart." : "Er ist noch nicht gelaufen."}</p> : (
        <ul className="rows compact runs">
          {runs.map(({ t, r }) => {
            const at = Date.parse(t.timestamp.start);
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

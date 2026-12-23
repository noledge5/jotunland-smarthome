import { useMemo, useState } from "react";
import { Rewind } from "lucide-react";
import { complete, describeCond, describeTrigger, entitiesOf, nameOf, unitOf, type Model } from "../automation";
import { store } from "../ha/store";
import { addDays, fmtClock, fmtDay } from "../history";
import { fmtNum } from "../format";
import { PAST_DAYS, usePast } from "../past";
import { neededSeries, seriesOf, simulate, type Past, type Shot } from "../simulate";
import { useMinute } from "./feedback";
import { Card, Skeleton } from "./ui";

const times = (n: number) => (n === 1 ? "einmal" : `${n}-mal`);

/** Warum ein Auslöser in der ganzen Zeit nie anschlug */
function why(m: Model, past: Past): string | undefined {
  const t = m.triggers.find((x) => complete(x) && (x.k === "state" || x.k === "number"));
  if (!t || (t.k !== "state" && t.k !== "number")) return undefined;
  const id = t.entity, list = past[seriesOf(t, id)] ?? [], who = nameOf(store.states, id);
  if (!list.length) return `Zu „${who}“ hat Home Assistant nichts aufgezeichnet.`;
  if (t.k === "state") return list.some((x) => x.s === t.to) && t.min ? `Den Zustand gab es, aber nie so lange.` : entitiesOf(t).length > 1 ? "Keines der Geräte hat sich dahin geändert." : `${who} hat sich nicht dahin geändert.`;
  const v = list.map((x) => (x.s.trim() ? Number(x.s) : NaN)).filter((x) => !Number.isNaN(x));
  if (!v.length) return `${who} hatte keinen Messwert.`;
  const end = v.reduce((a, b) => (t.op === "above" ? Math.max(a, b) : Math.min(a, b)));
  const over = t.op === "above" ? end > t.value : end < t.value;
  const text = `${fmtNum(end, Number.isInteger(end) ? 0 : 1)} ${unitOf(store.states, id)}`.trim();
  return over ? (t.min ? "Der Wert kam darüber hinaus, aber nie lange genug." : `${who} lag die ganze Zeit ${t.op === "above" ? "darüber" : "darunter"}.`) : `${who} kam ${t.op === "above" ? "höchstens auf" : "nicht unter"} ${text}.`;
}

/** „In den letzten 7 Tagen wäre er 12-mal gelaufen“ – aus dem Verlauf gerechnet, bevor er gespeichert ist */
export function Lookback({ m }: { m: Model }) {
  useMinute();
  const known = m.triggers.filter((t) => complete(t) && t.k !== "button");
  const keys = useMemo(() => neededSeries(m), [m]);
  const { past, from, error } = usePast(keys);
  const [day, setDay] = useState<number>();
  const to = useMemo(() => Date.now(), [past, m]); // eslint-disable-line react-hooks/exhaustive-deps
  const shots = useMemo(() => (past ? simulate(m, past, from, to) : undefined), [m, past, from, to]);
  if (!known.length) return null;
  const buttons = m.triggers.some((t) => t.k === "button");
  const ran = shots?.filter((x) => x.stop === undefined) ?? [], held = shots?.filter((x) => x.stop !== undefined) ?? [];
  const blame = (list: Shot[]) => {
    const count = new Map<number, number>();
    for (const x of list) count.set(x.stop!, (count.get(x.stop!) ?? 0) + 1);
    const i = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
    return i === undefined ? "" : describeCond(m.conditions[i], store.states);
  };
  const text = !shots ? "" : ran.length
    ? <>In den letzten {PAST_DAYS} Tagen wäre er <b>{times(ran.length)}</b> gelaufen{held.length > 0 && `, ${times(held.length)} hätte ihn eine Bedingung aufgehalten`}.</>
    : held.length
      ? <>Er wäre {times(held.length)} gestartet, aber {held.length > 1 ? "jedes Mal " : ""}galt nicht: <b>{blame(held)}</b>.</>
      : <>In den letzten {PAST_DAYS} Tagen wäre er <b>nicht</b> gelaufen. {past && why(m, past)}</>;
  const days = Array.from({ length: PAST_DAYS }, (_, i) => addDays(from, i)).reverse();
  const open = day !== undefined && days.includes(day) ? shots?.filter((x) => x.t >= day && x.t < addDays(day, 1)) : undefined;
  return (
    <Card title="Rückblick" sub="So wäre es mit deinen echten Werten gewesen" icon={Rewind} tone="car" className="lookback">
      {error ? <p className="hint">Der Verlauf lässt sich gerade nicht lesen: {error}</p> : !shots ? <Skeleton h={120} /> : (
        <>
          <p className="lookback-text" role="status">{text}</p>
          {ran.length > 60 && <p className="hint">Das ist oft. „Höchstens alle …“ unter „Nur wenn“ oder eine längere Dauer beruhigt ihn.</p>}
          {shots.length > 0 && (
            <div className="look-days">
              {days.map((d) => {
                const list = shots.filter((x) => x.t >= d && x.t < addDays(d, 1)), n = list.filter((x) => x.stop === undefined).length;
                return (
                  <button key={d} type="button" className="look-day" aria-expanded={day === d} disabled={!list.length} onClick={() => setDay(day === d ? undefined : d)}>
                    <span className="strip-label">{fmtDay(d)}</span>
                    <span className="look-track" aria-hidden="true">
                      {list.slice(-120).map((x, i) => <i key={i} data-stop={x.stop !== undefined || undefined} style={{ left: `${((x.t - d) / 86_400_000) * 100}%`, animationDelay: `${Math.min(i, 20) * 18}ms` }} />)}
                    </span>
                    <span className="look-count">{list.length ? `${n}×` : ""}</span>
                  </button>
                );
              })}
              <div className="look-scale" aria-hidden="true"><span className="strip-label" /><span className="look-hours">{[0, 6, 12, 18, 24].map((h) => <i key={h} style={{ left: `${(h / 24) * 100}%` }}>{h}</i>)}</span><span className="look-count" /></div>
            </div>
          )}
          {open && (
            <ul className="look-list">
              {[...open].reverse().slice(0, 12).map((x, i) => (
                <li key={i}>
                  <time>{fmtClock(x.t)}</time>
                  <span>{x.id && m.triggers[x.i].k !== "time" && entitiesOf(m.triggers[x.i]).length > 1 ? nameOf(store.states, x.id) : describeTrigger(m.triggers[x.i], store.states)}{x.stop !== undefined && <small>aufgehalten: {describeCond(m.conditions[x.stop], store.states)}</small>}</span>
                </li>
              ))}
              {open.length > 12 && <li className="muted">und {open.length - 12} weitere</li>}
            </ul>
          )}
          {buttons && <p className="hint">Tastendrücke zeichnet Home Assistant nicht auf, sie fehlen hier.</p>}
        </>
      )}
    </Card>
  );
}

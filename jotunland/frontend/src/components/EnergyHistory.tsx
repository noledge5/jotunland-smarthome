import { useMemo, useState } from "react";
import { ChartColumn, ChevronLeft, ChevronRight } from "lucide-react";
import { byDay, sumUp, useEnergyHistory, type Bucket, type Range } from "../energy";
import { addDays, useToday } from "../history";
import { fmtKwh, fmtNum, fmtPower } from "../format";
import { BarChart, Legend, TimeChart, type Series } from "./charts";
import { Costs } from "./Price";
import { Card, Segments, Skeleton, Stat } from "./ui";

const PV = { key: "pv", label: "Erzeugt", color: "var(--sun)" };
const USE = { key: "use", label: "Verbraucht", color: "var(--house)" };

function title(range: Range, from: number, to: number, today: number): string {
  if (range === "tag") return from === today ? "Heute" : from === addDays(today, -1) ? "Gestern" : new Date(from).toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "short" });
  if (range === "monat") return new Date(from).toLocaleDateString("de-DE", { month: "long", year: "numeric" });
  const f = (ms: number) => new Date(ms).toLocaleDateString("de-DE", { day: "numeric", month: "short" });
  return `${f(from)} – ${f(addDays(to, -1))}`;
}

/** Lücken im Verlauf (HA aus, Envoy weg) nicht mit einer Geraden überbrücken */
function points(buckets: Bucket[], pick: (b: Bucket) => number | undefined): Series["points"] {
  const out: Series["points"] = [];
  let last: Bucket | undefined;
  for (const b of buckets) {
    if (last && b.start - last.end > 3 * (b.end - b.start)) out.push({ t: last.end, v: undefined });
    out.push({ t: (b.start + b.end) / 2, v: pick(b) });
    last = b;
  }
  return out;
}

/** Strom in kWh oder in Euro – bleibt gewählt, bis die App neu lädt */
let lastShow = "strom";

export function EnergyHistory({ onTariff }: { onTariff: () => void }) {
  const today = useToday();
  const [show, setShow] = useState(lastShow);
  const [range, setRange] = useState<Range>("tag");
  const [offset, setOffset] = useState(0);
  const { data, loading, error, from, to, reload, available } = useEnergyHistory(range, offset, today);
  // Beim Blättern bleibt das alte Bild blass stehen, bis die neuen Werte da sind
  const stale = !!data && (data.from !== from || data.range !== range);
  const shownRange = data?.range ?? range;
  const sums = useMemo(() => (data ? sumUp(data.buckets) : undefined), [data]);
  const days = useMemo(() => (data && data.range !== "tag" ? byDay(data.buckets, data.from, data.to) : []), [data]);
  const day = useMemo(() => {
    if (!data || data.range !== "tag") return undefined;
    const power: Series[] = [
      { ...PV, area: true, points: points(data.buckets, (b) => b.pv) },
      { ...USE, points: points(data.buckets, (b) => b.consumption) },
    ];
    const soc: Series[] = [{ key: "soc", label: "Ladestand", color: "var(--battery)", area: true, points: points(data.buckets, (b) => b.soc) }];
    return { power, soc: data.buckets.some((b) => b.soc !== undefined) ? soc : undefined };
  }, [data]);
  if (!available) return null;

  const hours = data?.range === "tag" ? [0, 6, 12, 18, 24].map((h) => ({ t: h === 24 ? data.to : new Date(data.from).setHours(h), label: h === 24 ? "24 Uhr" : String(h) })) : [];
  const rows =
    data?.range === "tag"
      ? Array.from({ length: 24 }, (_, h) => ({ label: `${h}–${h + 1} Uhr`, sums: sumUp(data.buckets.filter((b) => new Date(b.start).getHours() === h)) })).filter((r) => r.sums.pv + r.sums.consumption > 0)
      : days.map((d) => ({ label: new Date(d.day).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" }), sums: d.sums })).filter((r) => r.sums.pv + r.sums.consumption > 0);

  return (
    <Card
      title="Verlauf" icon={ChartColumn} tone="sun"
      action={<Segments label="Was zeigen?" value={show} onChange={(v) => setShow((lastShow = v))} options={[{ value: "strom", label: "Strom" }, { value: "kosten", label: "Kosten" }]} />}
    >
      <div className="range-bar">
        <Segments label="Zeitraum" value={range} onChange={(v) => (setRange(v as Range), setOffset(0))} options={[{ value: "tag", label: "Tag" }, { value: "woche", label: "Woche" }, { value: "monat", label: "Monat" }]} />
        <div className="pager">
          <button type="button" className="icon-btn" aria-label="Zurück" onClick={() => setOffset(offset - 1)}><ChevronLeft size={20} /></button>
          <strong aria-live="polite">{title(range, from, to, today)}</strong>
          <button type="button" className="icon-btn" aria-label="Weiter" disabled={offset >= 0} onClick={() => setOffset(offset + 1)}><ChevronRight size={20} /></button>
        </div>
      </div>
      {error && !data ? (
        <div className="empty">
          <p>Die Statistik von Home Assistant ist nicht lesbar: {error}</p>
          <button type="button" className="btn small" onClick={reload}>Nochmal versuchen</button>
        </div>
      ) : !data ? (
        <><Skeleton h={76} /><Skeleton h={210} /></>
      ) : !data.buckets.some((b) => b.pv !== undefined) && !stale ? (
        <p className="empty">Für diesen Zeitraum hat Home Assistant keine Statistik.</p>
      ) : (
        <div className={`history-body ${stale || loading ? "stale" : ""}`} aria-busy={loading}>
          {error && <p className="hint bad">Nicht aktualisiert: {error}</p>}
          {show === "kosten" ? <Costs data={data} onTariff={onTariff} /> : <>
          <div className="kpis">
            <Stat label="Erzeugt" value={fmtKwh(sums!.pv)} />
            <Stat label="Verbraucht" value={fmtKwh(sums!.consumption)} />
            <Stat label="Autarkie" value={sums!.autarky === undefined ? "–" : `${fmtNum(sums!.autarky, 0)} %`} />
            <Stat label="Eingespeist" value={fmtKwh(sums!.exported)} />
            <Stat label="Aus dem Netz" value={fmtKwh(sums!.imported)} />
          </div>
          {shownRange === "tag" && day ? (
            <>
              <Legend items={[PV, USE]} />
              <TimeChart label="Erzeugung und Verbrauch über den Tag" series={day.power} from={data.from} to={data.to} height={210} zero format={fmtPower} tick={(v) => `${fmtNum(v / 1000, v % 1000 ? 1 : 0)}`} xTicks={hours} unit="kW" />
              {day.soc && (
                <>
                  <p className="chart-title">Ladestand der Batterie</p>
                  <TimeChart label="Ladestand der Batterie" series={day.soc} from={data.from} to={data.to} height={104} zero max={100} ticks={2} format={(v) => `${fmtNum(v, 0)} %`} tick={(v) => String(v)} xTicks={hours} unit="%" />
                </>
              )}
            </>
          ) : (
            <>
              <Legend items={[PV, USE]} />
              <BarChart
                label="Erzeugung und Verbrauch je Tag"
                height={230}
                unit="kWh"
                series={[PV, USE]}
                format={fmtKwh}
                tick={(v) => fmtNum(v, Number.isInteger(v) ? 0 : 1)}
                groups={days.map((d) => ({
                  key: d.day,
                  label: shownRange === "woche" ? new Date(d.day).toLocaleDateString("de-DE", { weekday: "short" }).replace(".", "") : String(new Date(d.day).getDate()),
                  title: new Date(d.day).toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" }),
                  values: d.day > Date.now() ? [undefined, undefined] : [d.sums.pv, d.sums.consumption],
                }))}
              />
            </>
          )}
          {rows.length > 0 && (
            <details className="fine">
              <summary>Als Tabelle <ChevronRight size={16} className="chev" /></summary>
              <div className="table-scroll scroll-x">
                <table>
                  <thead><tr><th>{shownRange === "tag" ? "Stunde" : "Tag"}</th><th>Erzeugt</th><th>Verbraucht</th><th>Eingespeist</th><th>Netz</th></tr></thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.label}><th>{r.label}</th>{[r.sums.pv, r.sums.consumption, r.sums.exported, r.sums.imported].map((v, i) => <td key={i}>{fmtNum(v, 1)}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="hint">Angaben in kWh, aus den Mittelwerten der Home-Assistant-Statistik berechnet. Der Stromzähler kann leicht abweichen, weil der Envoy je Phase zählt.</p>
            </details>
          )}
          </>}
        </div>
      )}
    </Card>
  );
}

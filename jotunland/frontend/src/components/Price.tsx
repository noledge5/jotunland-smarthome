import { useMemo, useState } from "react";
import { ChevronRight, Euro, SlidersHorizontal, TrendingDown, TrendingUp } from "lucide-react";
import { cents, fmtCent, fmtEuro, fmtKwh, fmtNum, fmtTick } from "../format";
import { useEntity, useHass } from "../ha/HassContext";
import { addDays, fmtClock, useToday } from "../history";
import { cheapest, costGroups, costsOf, levelOf, meanPrice, priceOf, sumCosts, tariffAt, totals, usePrices, useTariffs } from "../price";
import type { EnergyHistory } from "../energy";
import { BarChart, Legend, TimeChart } from "./charts";
import { useMinute } from "./feedback";
import { Badge, Card, Segments, Skeleton, Stat } from "./ui";

const HOUR = 3_600_000;

const TariffRow = ({ onOpen }: { onOpen: () => void }) => (
  <button type="button" className="fine-row" onClick={onOpen}><SlidersHorizontal size={16} /> Stromtarif einstellen <ChevronRight size={16} className="chev" /></button>
);

/* --------------------------------------------------------- Strompreis jetzt ---- */

const LENGTHS = [1, 2, 3, 5];
const clock = (t: number) => fmtClock(t).replace(/^0(?=\d)/, "").replace(":00", "");
/** Ende einer Zeit: 22–24 Uhr, nicht 22–0 Uhr */
const until = (t: number) => clock(t).replace(/^0$/, "24");

/** Zeigt die Seite die Karte „Strompreis“? Bei festem Preis gibt es nichts abzuwarten */
export function useHasPrice(): boolean {
  const { mapping } = useHass();
  const { tariffs } = useTariffs();
  return !!mapping["energy.price"] && tariffAt(tariffs, Date.now())?.art !== "fest";
}

/** Was die kWh gerade kostet, wie es heute und morgen weitergeht und wann es am günstigsten ist */
export function PriceCard({ onTariff }: { onTariff: () => void }) {
  const { tariffs, loaded } = useTariffs();
  const spot = cents(useEntity("energy.price"));
  const today = useToday(), tomorrow = addDays(today, 1);
  useMinute();
  const spots = usePrices();
  const [length, setLength] = useState("2");
  const list = useMemo(() => totals(spots, tariffs), [spots, tariffs]);
  const now = Date.now(), tariff = tariffAt(tariffs, now), price = tariff ? priceOf(tariff, spot) : spot;

  const day = list.filter((p) => p.start < tomorrow), two = list.length > day.length, to = two ? addDays(today, 2) : tomorrow;
  const level = price === undefined ? undefined : levelOf(day, price), mean = meanPrice(list, today, tomorrow);
  const hours = Number(length), here = meanPrice(list, now, now + hours * HOUR);
  const best = cheapest(list, hours, now, tomorrow), next = two ? cheapest(list, hours, tomorrow) : undefined;
  const starts = [
    here !== undefined && { name: "Jetzt", time: `bis ${until(now + hours * HOUR)} Uhr`, ct: here },
    best && best.start > now && { name: "Heute", time: `${clock(best.start)}–${until(best.end)} Uhr`, ct: best.ct },
    next && { name: "Morgen", time: `${clock(next.start)}–${until(next.end)} Uhr`, ct: next.ct },
  ].filter((x) => !!x);
  const low = Math.min(...starts.map((x) => x.ct));
  const ticks = (two ? [0, 6, 12, 18, 24, 30, 36, 42] : [0, 6, 12, 18, 24]).map((h) => {
    const d = addDays(today, Math.floor(h / 24)), t = new Date(d).setHours(h % 24);
    return { t, label: h !== 24 ? String(h % 24) : two ? new Date(d).toLocaleDateString("de-DE", { weekday: "short" }).replace(".", "") : "24 Uhr" };
  });
  return (
    <Card
      title={tariff ? "Strompreis" : "Börsenpreis"} icon={Euro} tone="grid"
      action={level && level !== "normal" && <Badge tone={level === "günstig" ? "battery" : "warn"}>{level === "günstig" ? <TrendingDown size={14} /> : <TrendingUp size={14} />} {level}</Badge>}
    >
      <div className="stats">
        <Stat big label="Jetzt" value={<>{fmtNum(price, 1)} <small>ct/kWh</small></>} />
        {mean !== undefined && <Stat label="Heute im Schnitt" value={fmtCent(mean)} />}
      </div>
      {list.length > 0 && (
        <TimeChart
          label={`Strompreis ${two ? "heute und morgen" : "heute"}`} height={170} from={today} to={to} unit="ct" ticks={3} now={now} xTicks={ticks}
          bands={[best && best.start > now ? best : undefined, next].filter((x) => !!x)}
          series={[{ key: "preis", label: "je kWh", color: "var(--grid)", step: true, points: [...list.map((p) => ({ t: p.start, v: p.ct })), { t: list[list.length - 1].end, v: list[list.length - 1].ct }] }]}
          format={fmtCent} tick={fmtTick}
        />
      )}
      {list.some((p) => p.start > now) && (
        <div className="cheap">
          <div className="helper wide">
            <span className="helper-label">Günstigste Zeit für</span>
            <Segments label="Wie lange?" value={length} onChange={setLength} options={LENGTHS.map((h) => ({ value: String(h), label: `${h} Std.` }))} />
          </div>
          <ul>
            {starts.map((x) => (
              <li key={x.name} data-best={x.ct === low || undefined}><span>{x.name}</span><b>{x.time}</b><span>{fmtCent(x.ct)}</span></li>
            ))}
          </ul>
          {!two && <p className="hint">Die Preise für morgen kommen gegen 13 Uhr.</p>}
        </div>
      )}
      {loaded && !tariff ? (
        <div className="note">
          <p>Das ist der reine Börsenpreis, ohne Steuern und Netzentgelt. Mit deinem Aufschlag siehst du, was die Kilowattstunde wirklich kostet.</p>
          <button type="button" className="btn small primary" onClick={onTariff}>Stromtarif eintragen</button>
        </div>
      ) : <TariffRow onOpen={onTariff} />}
    </Card>
  );
}

/* ------------------------------------------------------- Kosten im Verlauf ---- */

const PAID = { key: "paid", label: "bezahlt", color: "var(--grid)" };
const SUN = { key: "sun", label: "spart die Sonne", color: "var(--sun)", stack: true };
const BATTERY = { key: "battery", label: "spart die Batterie", color: "var(--battery)", stack: true };

/** Verlauf in Euro: was der Netzstrom gekostet hat, was Sonne und Batterie gespart haben */
export function Costs({ data, onTariff }: { data: EnergyHistory; onTariff: () => void }) {
  const { mapping } = useHass();
  const { tariffs, loaded } = useTariffs();
  const card = useHasPrice();
  const costs = useMemo(() => costsOf([...data.lead, ...data.buckets], tariffs).filter((c) => c.start >= data.from), [data, tariffs]);
  const hourly = data.range === "tag";
  const groups = useMemo(() => costGroups(costs, data.from, data.to, hourly ? "stunde" : "tag"), [costs, data, hourly]);
  if (!tariffs.length)
    return !loaded ? <Skeleton h={210} /> : (
      <div className="empty">
        <Euro size={26} />
        <p>Sag Jotunland einmal, was du für die Kilowattstunde bezahlst. Dann steht hier, was der Strom aus dem Netz gekostet hat und was Sonne und Batterie gespart haben – auch für die Tage davor.</p>
        <button type="button" className="btn small primary" onClick={onTariff}>Stromtarif eintragen</button>
      </div>
    );

  const s = sumCosts(costs), stored = costs[costs.length - 1]?.stored ?? 0, live = data.to > Date.now();
  const dynamic = groups.some((g) => tariffAt(tariffs, g.start)?.art === "boerse");
  const priced = costs.some((c) => c.price !== undefined);
  const title = (t: number) => (hourly ? `${new Date(t).getHours()}–${new Date(t + HOUR).getHours() || 24} Uhr` : new Date(t).toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" }));
  const rows = groups.filter((g) => g.sums.kwh + g.sums.fed + Math.abs(g.sums.saved) > 0.0005);
  const earns = s.earned > 0;
  return (
    <>
      {!priced ? (
        <p className="empty">{mapping["energy.price"] ? "Für diesen Zeitraum hat Home Assistant keinen Börsenpreis aufgezeichnet." : <span>Dein Tarif richtet sich nach der Börse, aber Home Assistant kennt den Börsenpreis noch nicht: <a href="#/einrichtung/anleitungen/strompreis">so geht’s</a>.</span>}</p>
      ) : (
        <>
          <div className="kpis costs">
            <Stat label="Bezahlt" value={fmtEuro(s.paid)} sub={`${fmtKwh(s.kwh)} aus dem Netz`} />
            <Stat label="Gespart" value={fmtEuro(s.saved)} sub="Sonne und Batterie" />
            {earns && <Stat label="Vergütet" value={fmtEuro(s.earned)} sub={`${fmtKwh(s.fed)} eingespeist`} />}
            {/* Kauft das Haus günstiger ein als der Durchschnitt? Der laufende Tag steht schon auf der Karte „Strompreis“ */}
            {s.avg !== undefined && <Stat label="Preis je kWh" value={fmtCent(s.avg)} sub={dynamic && !(live && hourly) ? `im ${{ tag: "Tages", woche: "Wochen", monat: "Monats" }[data.range]}mittel ${fmtCent(s.mean)}` : "aus dem Netz"} />}
          </div>
          <Legend items={[{ ...PAID, label: "Bezahlt" }, { ...SUN, label: `Sonne spart ${fmtEuro(s.sun)}` }, { ...BATTERY, label: `Batterie spart ${fmtEuro(s.battery)}` }]} />
          <BarChart
            label={`Stromkosten je ${hourly ? "Stunde" : "Tag"}`} height={220} unit="€" series={[PAID, SUN, BATTERY]} format={fmtEuro} tick={fmtTick}
            groups={groups.map(({ start, sums }) => ({
              key: start,
              label: hourly ? String(new Date(start).getHours()) : data.range === "woche" ? new Date(start).toLocaleDateString("de-DE", { weekday: "short" }).replace(".", "") : String(new Date(start).getDate()),
              title: title(start),
              values: start > Date.now() || sums.mean === undefined ? [undefined, undefined, undefined] : [sums.paid, sums.sun, sums.battery],
              note: sums.mean === undefined ? undefined : `Preis ${fmtCent(sums.mean)}`,
            }))}
          />
          {live && stored >= 0.1 && <p className="hint">In der Batterie steckt noch Netzstrom für {fmtEuro(stored)}. Er spart erst, wenn sie entlädt.</p>}
          {s.missing >= 1 && <p className="hint">Für {fmtNum(s.missing, 0)} {s.missing < 1.5 ? "Stunde" : "Stunden"} fehlt der Börsenpreis. Sie sind nicht mitgerechnet.</p>}
        </>
      )}
      <div>
        {priced && rows.length > 0 && (
          <details className="fine">
            <summary>Als Tabelle <ChevronRight size={16} className="chev" /></summary>
            <div className="table-scroll scroll-x">
              <table>
                <thead><tr><th>{hourly ? "Stunde" : "Tag"}</th><th>Bezahlt</th><th>Sonne</th><th>Batterie</th>{earns && <th>Vergütet</th>}<th>ct/kWh</th></tr></thead>
                <tbody>
                  {rows.map((g) => (
                    <tr key={g.start}><th>{hourly ? title(g.start) : new Date(g.start).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" })}</th>{[g.sums.paid, g.sums.sun, g.sums.battery, ...(earns ? [g.sums.earned] : [])].map((v, i) => <td key={i}>{fmtNum(v, 2)}</td>)}<td>{fmtNum(g.sums.mean, 1)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="hint">
              Beträge in Euro, ohne Grundpreis. Gespart ist, was Sonne und Batterie ins Haus geliefert haben, zum Strompreis der jeweiligen Zeit. Was das Laden aus dem Netz gekostet hat, ist abgezogen.
              Warmwasser zählt nicht mit, denn ohne Überschuss heizt der Kessel. {!hourly && "Wochen und Monate rechnen mit Stundenmitteln und können vom einzelnen Tag um ein paar Cent abweichen."}
            </p>
          </details>
        )}
        {!card && <TariffRow onOpen={onTariff} />}
      </div>
    </>
  );
}

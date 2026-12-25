import { useMemo, useState } from "react";
import { ChevronRight, CloudSun, Plug } from "lucide-react";
import { SURPLUS } from "../automation";
import { outlookOf, SUN } from "../cheap";
import { startDraft } from "../drafts";
import { fmtKwh, fmtPower, fmtTick } from "../format";
import { useStates } from "../ha/store";
import { addDays, fmtClock, fmtDay, useToday } from "../history";
import { useHasForecast } from "../price";
import { compareDays, hourly, kwhFrom, spareTime, sunHours, useHours, useMadeToday, useSunCost, useSunStatus, wholeDayKwh, type SunHour } from "../sun";
import { Legend, TimeChart, type Series } from "./charts";
import { useMinute } from "./feedback";
import { dayTicks, spanText, until } from "./PriceChart";
import { Card, Skeleton, Stat } from "./ui";

const HOUR = 3_600_000;
const EXPECTED = { key: "erwartet", label: "erwartet", color: "var(--sun)", dash: true }, MADE = { key: "erzeugt", label: "erzeugt", color: "var(--sun)", real: true, area: true };
const LEFT = { key: "uebrig", label: "davon übrig", color: "var(--battery)", fill: true };

const middle = (list: SunHour[], key: "w" | "left") => list.map((h) => ({ t: h.start + HOUR / 2, v: h[key] }));
/** Die Kurve erst ab einem Zeitpunkt: Was vorhin übrig gewesen wäre, hilft niemandem mehr */
const from = (points: { t: number; v: number }[], t: number) => {
  const i = points.findIndex((p) => p.t > t), [a, b] = [points[i - 1], points[i]];
  return i < 1 ? (i ? [] : points) : [{ t, v: a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t) }, ...points.slice(i)];
};

/** Was die Anlage heute und morgen liefert und wann davon etwas übrig ist */
export function SunCard() {
  const status = useSunStatus();
  if (!status) return null;
  return (
    <Card title="Sonnenvorhersage" icon={CloudSun} tone="sun">
      {status === "da" ? <Outlook />
        : status === "paket" ? (
          <div className="note">
            <p>Jotunland kann vorhersagen, wie viel Strom deine Anlage heute und morgen liefert. Aktualisiere dafür einmal die Automationen.</p>
            <a className="btn small primary" href="#/einrichtung">Zur Einrichtung</a>
          </div>
        ) : <p className="hint">{status === "lernt" ? "Jotunland lernt deine Anlage noch kennen. Dafür braucht es die Leistung von ein paar Tagen aus Home Assistant, dann steht hier die Vorhersage." : "Die Wettervorhersage ist gerade nicht erreichbar."}</p>}
    </Card>
  );
}

function Outlook() {
  useMinute();
  const now = Date.now(), today = useToday(), tomorrow = addDays(today, 1), after = addDays(today, 2);
  const states = useStates((s) => s[SUN]), forecast = useHasForecast(), sun = useSunCost();
  const [first, second] = useMemo(() => [today, tomorrow].map((day) => sunHours(states ? { [SUN]: states } : {}, day)), [states, today, tomorrow]);
  const made = useMadeToday(today);
  const spare = [["Heute", first], ["Morgen", second]].map(([name, list]) => ({ name: name as string, x: spareTime(list as SunHour[], now) }));
  const minute = Math.floor(now / 60_000) * 60_000;
  const series = useMemo((): Series[] => {
    const real = hourly(made ?? []), end = made?.at(-1), at = Math.max(minute, end?.end ?? 0), both = [...first, ...second];
    // Die gemessene Linie reicht bis jetzt und keinen Schritt weiter
    const line = [...real.map((h) => ({ t: (h.start + h.end) / 2, v: h.w as number | undefined })), { t: at, v: end?.pv }, { t: at + 60_000, v: undefined }];
    return [{ ...EXPECTED, points: middle(both, "w") }, { ...LEFT, points: from(middle(both, "left"), minute) }, ...(end ? [{ ...MADE, points: line }] : [])];
  }, [first, second, made, minute]);
  // Kommt die Wettervorhersage länger nicht, wird die Vorhersage alt
  const last = states && outlookOf({ [SUN]: states }).suns.at(-1), old = last && now - last.ab * 1000 > 7 * HOUR ? last.ab * 1000 : undefined;
  const left = spare.filter((s) => s.x), [whole, next] = [wholeDayKwh(first, made ?? [], now), kwhFrom(second, "w")];
  return (
    <>
      <div className="stats">
        <Stat big label="Heute" value={fmtKwh(whole)} sub={`noch ${fmtKwh(kwhFrom(first, "w", now))}`} />
        {second.length > 0 && <Stat big label="Morgen" value={fmtKwh(next)} sub={Math.abs(next - whole) < 0.1 * whole ? "fast wie heute" : `${next > whole ? "mehr" : "weniger"} als heute`} />}
      </div>
      <TimeChart
        label="Erwartete Leistung der Solaranlage heute und morgen" height={150} from={today} to={after} unit="kW" ticks={3} zero now={now} xTicks={dayTicks(today, true)}
        series={series} format={fmtPower} tick={(v) => fmtTick(v / 1000)}
      />
      <Legend line items={[{ label: "Erwartet", color: "var(--sun)", as: "dash" }, ...(made?.length ? [{ label: "Erzeugt", color: "var(--sun)" }] : []), { label: "Davon übrig", color: "var(--battery)", as: "box" }]} />
      {left.length > 0 ? (
        <div className="cheap">
          <p className="helper-label">Voraussichtlich übrig</p>
          <ul className="cheap-rows">
            {spare.map(({ name, x }) => <li key={name} data-off={!x || undefined}><span>{name}</span><b>{!x ? "nichts" : x.start > now ? spanText(x) : `bis ${until(x.end)}`}</b><span>{x && fmtKwh(x.kwh)}</span></li>)}
          </ul>
        </div>
      ) : <p className="hint">Bis morgen Abend bleibt voraussichtlich nichts übrig: Haus und Batterie brauchen allen Sonnenstrom selbst.</p>}
      {old && <p className="hint">Die Wettervorhersage ist gerade nicht erreichbar. Das ist der Stand von {fmtDay(old).toLowerCase()}, {fmtClock(old)} Uhr.</p>}
      {left.length > 0 && (
        <button
          type="button" className="fine-row"
          onClick={() => startDraft({ triggers: [forecast ? { k: "cheap", len: 0, from: "00:00", to: "00:00", ...(sun && { sun }) } : { k: "number", entity: SURPLUS, op: "above", value: 1500, min: 10 }], actions: [{ k: "do", entity: "", service: "" }] }, { lead: true })}
        >
          <Plug size={16} /> Gerät dann einschalten <ChevronRight size={16} className="chev" />
        </button>
      )}
      <Review />
    </>
  );
}

/** Erwartet und wirklich erzeugt, die letzten Tage nebeneinander */
function Review() {
  const [open, setOpen] = useState(false);
  const today = useToday(), vorab = useStates((s) => s[SUN]?.attributes.vorab as Record<string, number> | undefined);
  const hours = useHours(open, addDays(today, -7), ["pv"]);
  const days = useMemo(() => (hours && vorab ? compareDays(vorab, hours, today) : undefined), [hours, vorab, today]);
  // Erst ab dem zweiten Tag gibt es etwas zu vergleichen
  if (!vorab || Object.keys(vorab).length < 2) return null;
  const off = days?.length ? days.reduce((a, d) => a + Math.abs(d.made - d.expected), 0) / days.reduce((a, d) => a + d.made, 0) : NaN;
  return (
    <details className="fine" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Wie gut war die Vorhersage? <ChevronRight size={16} className="chev" /></summary>
      {open && !days && <Skeleton h={120} />}
      {days && (
        <>
          {days.length > 0 && (
            <div className="table-scroll scroll-x">
              <table>
                <thead><tr><th>Tag</th><th>Erwartet</th><th>Erzeugt</th></tr></thead>
                <tbody>{days.map((d) => <tr key={d.day}><th>{fmtDay(d.day)}</th><td>{fmtKwh(d.expected)}</td><td>{fmtKwh(d.made)}</td></tr>)}</tbody>
              </table>
            </div>
          )}
          <p className="hint">{!days.length ? "Für die letzten Tage fehlen die Messwerte." : `„Erwartet“ ist die Vorhersage vom Abend davor. ${isFinite(off) ? `Im Mittel lag sie ${Math.round(off * 100)} % daneben. ` : ""}Tagsüber rechnet Jotunland alle drei Stunden neu, dann wird sie genauer.`}</p>
        </>
      )}
    </details>
  );
}

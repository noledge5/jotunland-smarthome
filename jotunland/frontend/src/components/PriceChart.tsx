import { useMemo } from "react";
import { fmtCent, fmtNum, fmtTick } from "../format";
import { addDays, fmtClock, useToday } from "../history";
import type { Price } from "../price";
import { Legend, TimeChart, type Series } from "./charts";

const clock = (t: number) => fmtClock(t).replace(/^0(?=\d)/, "").replace(":00", "");
/** Ende einer Zeit: 22–24 Uhr, nicht 22–0 Uhr */
export const until = (t: number) => `${clock(t).replace(/^0$/, "24")} Uhr`;
/** „12:15–14 Uhr“ */
export const spanText = (x: { start: number; end: number }) => `${clock(x.start)}–${until(x.end)}`;

/** „70 % Sonne“; ein paar Prozent sind nicht der Rede wert */
export const shareText = (share?: number) => (share !== undefined && share >= 0.05 ? `${Math.round(share * 100)} % Sonne` : "");

/** Was ein Gerät braucht: „300 W“, „1 kW“ */
export const needText = (w: number) => (w < 1000 ? `${w} W` : `${fmtNum(w / 1000, w % 1000 ? 1 : 0)} kW`);

/** Beschriftung der Zeitachse für heute oder heute und morgen */
export function dayTicks(today: number, two: boolean): { t: number; label: string }[] {
  return (two ? [0, 6, 12, 18, 24, 30, 36, 42] : [0, 6, 12, 18, 24]).map((h) => {
    const d = addDays(today, Math.floor(h / 24)), t = new Date(d).setHours(h % 24);
    return { t, label: h !== 24 ? String(h % 24) : two ? new Date(d).toLocaleDateString("de-DE", { weekday: "short" }).replace(".", "") : "24 Uhr" };
  });
}
/** Nur, was auf dem Bild liegt */
export const cutTo = <T extends { start: number; end: number }>(x: T[], from: number, to: number) => x.map((b) => ({ ...b, start: Math.max(from, b.start), end: Math.min(to, b.end) })).filter((b) => b.end > b.start);

const stairs = (list: Price[]): Series["points"] => [...list.map((p) => ({ t: p.start, v: p.ct })), ...list.slice(-1).map((p) => ({ t: p.end, v: p.ct }))];

/** Strompreis von heute und, sobald er feststeht, von morgen. bands: günstige Zeiten, fade: was nicht infrage kommt */
export function PriceChart({ list, sunny, bands, fade, height }: { list: Price[]; /** dieselben Abschnitte mit eigenem Strom gerechnet */ sunny?: Price[]; bands: { id: number; start: number; end: number }[]; fade?: { start: number; end: number }[]; height: number }) {
  const today = useToday(), tomorrow = addDays(today, 1), last = list[list.length - 1];
  const two = !!last && last.start >= tomorrow, to = two ? addDays(today, 2) : tomorrow;
  const series = useMemo((): Series[] => {
    const less = (i: number) => !!sunny?.[i] && !!list[i] && sunny[i].ct < list[i].ct - 0.05, any = list.some((_, i) => less(i));
    return [
      { key: "preis", label: any ? "aus dem Netz" : "je kWh", color: "var(--grid)", step: true, quiet: any, points: stairs(list) },
      // Nur, wo die Sonne etwas ausmacht. Ein Abschnitt davor und danach, damit sich die Linien treffen
      ...(any ? [{ key: "sonne", label: "mit Sonne", color: "var(--sun)", step: true, points: stairs(sunny!).map((p, i) => (less(i - 1) || less(i) || less(i + 1) ? p : { ...p, v: undefined })) }] : []),
    ];
  }, [list, sunny]);
  return (
    <>
      <TimeChart
        label={`Strompreis ${two ? "heute und morgen" : "heute"}`} height={height} from={today} to={to} unit="ct" ticks={3} now={Date.now()} xTicks={dayTicks(today, two)}
        bands={cutTo(bands, today, to)} fade={fade && cutTo(fade, today, to)} series={series} format={fmtCent} tick={fmtTick}
      />
      {series.length > 1 && <Legend line items={[{ label: "Aus dem Netz", color: "var(--grid)" }, { label: "Mit Sonne", color: "var(--sun)" }]} />}
    </>
  );
}

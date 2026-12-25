import { useMemo } from "react";
import { fmtCent, fmtTick } from "../format";
import { addDays, fmtClock, useToday } from "../history";
import type { Price } from "../price";
import { TimeChart } from "./charts";

const clock = (t: number) => fmtClock(t).replace(/^0(?=\d)/, "").replace(":00", "");
/** Ende einer Zeit: 22–24 Uhr, nicht 22–0 Uhr */
export const until = (t: number) => `${clock(t).replace(/^0$/, "24")} Uhr`;
/** „12:15–14 Uhr“ */
export const spanText = (x: { start: number; end: number }) => `${clock(x.start)}–${until(x.end)}`;

/** Strompreis von heute und, sobald er feststeht, von morgen. bands: günstige Zeiten, fade: was nicht infrage kommt */
export function PriceChart({ list, bands, fade, height }: { list: Price[]; bands: { id: number; start: number; end: number }[]; fade?: { start: number; end: number }[]; height: number }) {
  const today = useToday(), tomorrow = addDays(today, 1), last = list[list.length - 1];
  const two = !!last && last.start >= tomorrow, to = two ? addDays(today, 2) : tomorrow;
  const ticks = (two ? [0, 6, 12, 18, 24, 30, 36, 42] : [0, 6, 12, 18, 24]).map((h) => {
    const d = addDays(today, Math.floor(h / 24)), t = new Date(d).setHours(h % 24);
    return { t, label: h !== 24 ? String(h % 24) : two ? new Date(d).toLocaleDateString("de-DE", { weekday: "short" }).replace(".", "") : "24 Uhr" };
  });
  const series = useMemo(
    () => [{ key: "preis", label: "je kWh", color: "var(--grid)", step: true, points: [...list.map((p) => ({ t: p.start, v: p.ct })), ...(last ? [{ t: last.end, v: last.ct }] : [])] }],
    [list, last],
  );
  // Nur, was auf dem Bild liegt: Eine Nacht kann gestern begonnen haben
  const cut = <T extends { start: number; end: number }>(x: T[]) => x.map((b) => ({ ...b, start: Math.max(today, b.start), end: Math.min(to, b.end) })).filter((b) => b.end > b.start);
  return (
    <TimeChart
      label={`Strompreis ${two ? "heute und morgen" : "heute"}`} height={height} from={today} to={to} unit="ct" ticks={3} now={Date.now()} xTicks={ticks}
      bands={cut(bands)} fade={fade && cut(fade)} series={series} format={fmtCent} tick={fmtTick}
    />
  );
}

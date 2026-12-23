import { useEffect, useMemo, useState } from "react";
import { useHass } from "./ha/HassContext";
import { addDays, useSamples, useToday, type Sample } from "./history";
import type { Past } from "./simulate";

/** So viele Kalendertage zeigt der Rückblick, heute eingeschlossen */
export const PAST_DAYS = 7;

/** Raumtemperaturen stehen in den Attributen der Thermostate und kommen nicht mit dem normalen Verlauf */
const climates = new Map<string, { from: number; at: number; samples: Sample[] }>();

/** Verlauf für Rückblick und Schwelle. Schlüssel wie aus seriesOf(): „sensor.x“ oder „climate.x#temp“ */
export function usePast(keys: string[]) {
  const { ws, status } = useHass();
  const from = addDays(useToday(), 1 - PAST_DAYS);
  const plain = keys.filter((k) => !k.includes("#")), temps = keys.filter((k) => k.includes("#")).join();
  const { samples, error } = useSamples(plain, from);
  const [loaded, setLoaded] = useState(0);
  const [failed, setFailed] = useState<string>();
  useEffect(() => {
    if (!temps || status !== "connected") return;
    let stopped = false;
    const due = temps.split(",").filter((k) => {
      const c = climates.get(k);
      return !c || c.from !== from || Date.now() - c.at > 300_000;
    });
    if (!due.length) return;
    type Point = { s: string; lu: number; a?: Record<string, unknown> };
    ws<Record<string, Point[]>>({ type: "history/history_during_period", start_time: new Date(from).toISOString(), end_time: new Date().toISOString(), entity_ids: due.map((k) => k.split("#")[0]), minimal_response: false, no_attributes: false, significant_changes_only: false }).then(
      (res) => {
        for (const k of due) climates.set(k, { from, at: Date.now(), samples: (res[k.split("#")[0]] ?? []).map((p) => ({ t: Math.max(from, p.lu * 1000), s: p.a?.current_temperature == null ? "unavailable" : String(p.a.current_temperature) })) });
        if (!stopped) setLoaded((n) => n + 1), setFailed(undefined);
      },
      (e) => !stopped && setFailed((e as { message?: string })?.message ?? "Verlauf nicht lesbar"),
    );
    return () => void (stopped = true);
  }, [temps, from, status, ws]);
  const past = useMemo<Past | undefined>(() => {
    const extra = temps ? temps.split(",").map((k) => [k, climates.get(k)] as const) : [];
    if ((plain.length && !samples) || extra.some(([, c]) => c?.from !== from)) return undefined;
    return { ...samples, ...Object.fromEntries(extra.map(([k, c]) => [k, c!.samples])) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [samples, temps, loaded, from, plain.join()]);
  return { past, from, error: error ?? failed };
}

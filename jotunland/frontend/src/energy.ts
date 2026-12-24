import { useCallback, useEffect, useRef, useState } from "react";
import type { HassEntities } from "home-assistant-js-websocket";
import type { Mapping } from "./config";
import { useHass } from "./ha/HassContext";
import { store, useStates } from "./ha/store";
import { centFactor, fmtPower, num, QUIET_W, watts } from "./format";
import { addDays } from "./history";

/* ------------------------------------------------------------------ Jetzt ---- */

export interface EnergyNumbers {
  pv?: number;
  /** + Bezug / − Einspeisung */
  grid?: number;
  /** + Entladen / − Laden */
  battery?: number;
  batterySoc?: number;
  /** alles, was im Haus verbraucht wird (inkl. Wallbox und Warmwasser, ohne Batterieladung) */
  consumption?: number;
  wallbox?: number;
  acthor?: number;
  house?: number;
}

/**
 * Energiebilanz: PV + Netz + Batterie = Verbrauch.
 * Sind PV und Netz bekannt, wird der Verbrauch daraus berechnet – der "Verbrauch" mancher
 * Zähler (z. B. Enphase mit Netz-CT) ist selbst nur PV + Netz und zählt das Laden der
 * Batterie als Verbrauch.
 */
export function balance(states: HassEntities, mapping: Mapping): EnergyNumbers {
  const entity = (slot: string) => (mapping[slot] ? states[mapping[slot]!] : undefined);
  const w = (slot: string) => watts(entity(slot));
  const pv = w("energy.pv_power");
  const battery = w("energy.battery_power");
  const batterySoc = num(entity("energy.battery_soc"));
  let grid = w("energy.grid");
  let consumption = w("energy.consumption");
  // Envoy-"Verbrauch" = PV + Netz (ohne Batterie) → Netz = Verbrauch − PV
  if (grid === undefined && pv !== undefined && consumption !== undefined) grid = consumption - pv;
  if (pv !== undefined && grid !== undefined) consumption = Math.max(0, pv + grid + (battery ?? 0));
  const wallbox = w("wallbox.power");
  const acthor = w("acthor.power");
  const house = consumption === undefined ? undefined : Math.max(0, consumption - (wallbox ?? 0) - (acthor ?? 0));
  return { pv, grid, battery, batterySoc, consumption, wallbox, acthor, house };
}

export function useEnergy(): EnergyNumbers {
  const { mapping } = useHass();
  return useStates((s) => balance(s, mapping));
}

/** Wer gerade wen versorgt, in Watt */
export interface Flows {
  pvHouse: number;
  pvBattery: number;
  pvGrid: number;
  batteryHouse: number;
  batteryGrid: number;
  gridHouse: number;
  gridBattery: number;
}

/** Sonnenstrom geht zuerst ins Haus, dann in die Batterie, der Rest ins Netz. Was dem Haus fehlt, kommt erst aus der Batterie, dann aus dem Netz. */
export function flows(n: EnergyNumbers): Flows {
  const plus = (v?: number) => Math.max(0, v ?? 0);
  const pv = plus(n.pv), use = plus(n.consumption), give = plus(n.battery), load = plus(-(n.battery ?? 0)), take = plus(n.grid);
  const pvHouse = Math.min(pv, use), pvBattery = Math.min(pv - pvHouse, load);
  const batteryHouse = Math.min(give, use - pvHouse);
  const gridHouse = Math.min(take, use - pvHouse - batteryHouse);
  return {
    pvHouse, pvBattery, pvGrid: Math.min(pv - pvHouse - pvBattery, plus(-(n.grid ?? 0))),
    batteryHouse, batteryGrid: Math.min(give - batteryHouse, plus(-(n.grid ?? 0))),
    gridHouse, gridBattery: Math.min(take - gridHouse, load - pvBattery),
  };
}

export type Source = "pv" | "battery" | "grid";
/** Woher der Verbrauch gerade kommt, in ganzen Prozent, die zusammen 100 ergeben – leer, wenn kaum etwas läuft */
export function mix(n: EnergyNumbers): { from: Source; share: number }[] {
  const f = flows(n), parts = [["pv", f.pvHouse], ["battery", f.batteryHouse], ["grid", f.gridHouse]] as [Source, number][];
  const all = parts.reduce((a, [, w]) => a + w, 0);
  if (all < QUIET_W) return [];
  const list = parts.map(([from, w]) => ({ from, share: Math.round((w / all) * 100) })).filter((x) => x.share > 0);
  // Rundungsrest beim größten Anteil: 33 + 33 + 33 wären sonst 99
  const top = list.reduce((a, b) => (b.share > a.share ? b : a));
  top.share += 100 - list.reduce((a, x) => a + x.share, 0);
  return list;
}

export interface Headline {
  tone: "sun" | "battery" | "grid";
  label: string;
  value: string;
  sub: string;
}

/** Die eine Aussage zur Energie: Überschuss, Bezug oder Eigenversorgung */
export function headline(n: EnergyNumbers): Headline | null {
  if (n.grid === undefined && n.pv === undefined) return null;
  const grid = n.grid ?? 0, bat = n.battery ?? 0;
  const toBattery = Math.max(0, -bat), toGrid = Math.max(0, -grid);
  if (grid >= QUIET_W) {
    const rest = [toBattery >= QUIET_W && `${fmtPower(toBattery)} davon laden die Batterie`, bat >= QUIET_W && `dazu ${fmtPower(bat)} aus der Batterie`, (n.pv ?? 0) >= QUIET_W && `${fmtPower(n.pv)} kommen vom Dach`].filter(Boolean);
    return { tone: "grid", label: "Netzbezug", value: fmtPower(grid), sub: rest.join(" · ") || "Strom kommt aus dem Netz" };
  }
  if (toBattery + toGrid >= QUIET_W)
    return {
      tone: "sun",
      label: "Überschuss",
      value: fmtPower(toBattery + toGrid),
      sub: [toBattery >= QUIET_W && `${fmtPower(toBattery)} in die Batterie`, toGrid >= QUIET_W && `${fmtPower(toGrid)} ins Netz`].filter(Boolean).join(" · "),
    };
  if (bat >= QUIET_W) return { tone: "battery", label: "Aus der Batterie", value: fmtPower(bat), sub: "Das Haus braucht gerade kein Netz" };
  return { tone: "sun", label: "Selbst versorgt", value: fmtPower(n.consumption), sub: "Der ganze Verbrauch kommt vom Dach" };
}

/* --------------------------------------------------------------- Verlauf ---- */

/** Mittlere Leistung (W) in einem Zeitabschnitt */
export interface Bucket {
  start: number;
  end: number;
  pv?: number;
  grid?: number;
  battery?: number;
  soc?: number;
  consumption?: number;
  /** davon Warmwasser (AC THOR) */
  thor?: number;
  /** Börsenpreis, ct/kWh ohne Mehrwertsteuer */
  price?: number;
}

export interface EnergySums {
  pv: number;
  consumption: number;
  imported: number;
  exported: number;
  /** Anteil des Verbrauchs, der nicht aus dem Netz kam (0–100) */
  autarky?: number;
}

const kwh = (w: number, b: Bucket) => (w * (b.end - b.start)) / 3.6e9;

export function sumUp(buckets: Bucket[]): EnergySums {
  const s = { pv: 0, consumption: 0, imported: 0, exported: 0 };
  for (const b of buckets) {
    s.pv += kwh(Math.max(0, b.pv ?? 0), b);
    s.consumption += kwh(b.consumption ?? 0, b);
    s.imported += kwh(Math.max(0, b.grid ?? 0), b);
    s.exported += kwh(Math.max(0, -(b.grid ?? 0)), b);
  }
  return { ...s, autarky: s.consumption > 0.05 ? Math.max(0, Math.min(100, (1 - s.imported / s.consumption) * 100)) : undefined };
}

/** Abschnitte je Kalendertag zusammenfassen */
export function byDay(buckets: Bucket[], from: number, to: number): { day: number; sums: EnergySums }[] {
  const out: { day: number; sums: EnergySums }[] = [];
  for (let d = from; d < to; d = addDays(d, 1)) {
    const end = addDays(d, 1);
    out.push({ day: d, sums: sumUp(buckets.filter((b) => b.start >= d && b.start < end)) });
  }
  return out;
}

type StatRow = { start: number; end: number; mean?: number | null };
type Slot = "pv" | "grid" | "battery" | "soc" | "consumption" | "thor" | "price";

export function mergeStats(rows: Partial<Record<Slot, StatRow[]>>): Bucket[] {
  const map = new Map<number, Bucket>();
  for (const [slot, list] of Object.entries(rows) as [Slot, StatRow[]][]) {
    for (const r of list) {
      if (r.mean == null) continue;
      let b = map.get(r.start);
      if (!b) map.set(r.start, (b = { start: r.start, end: r.end }));
      b[slot] = r.mean;
    }
  }
  const out = [...map.values()].sort((a, b) => a.start - b.start);
  for (const b of out) {
    if (b.grid === undefined && b.pv !== undefined && b.consumption !== undefined) b.grid = b.consumption - b.pv;
    if (b.pv !== undefined && b.grid !== undefined) b.consumption = Math.max(0, b.pv + b.grid + (b.battery ?? 0));
  }
  return out;
}

export type Range = "tag" | "woche" | "monat";

export function rangeOf(range: Range, offset: number, today: number): { from: number; to: number } {
  if (range === "tag") return { from: addDays(today, offset), to: addDays(today, offset + 1) };
  if (range === "woche") {
    const monday = addDays(today, -((new Date(today).getDay() + 6) % 7) + offset * 7);
    return { from: monday, to: addDays(monday, 7) };
  }
  const d = new Date(today);
  return { from: new Date(d.getFullYear(), d.getMonth() + offset, 1).getTime(), to: new Date(d.getFullYear(), d.getMonth() + offset + 1, 1).getTime() };
}

/** Ein Zeitraum aus der Statistik */
export interface EnergyHistory {
  from: number;
  to: number;
  range: Range;
  buckets: Bucket[];
  /** die Tage davor: Was in der Batterie steckt, hat vielleicht gestern Geld gekostet */
  lead: Bucket[];
}
const LEAD_DAYS = 2;
const SLOTS: [Slot, string][] = [["pv", "energy.pv_power"], ["grid", "energy.grid"], ["battery", "energy.battery_power"], ["soc", "energy.battery_soc"], ["consumption", "energy.consumption"], ["thor", "acthor.power"], ["price", "energy.price"]];

/**
 * Energieverlauf aus der Statistik von Home Assistant (5-Minuten- bzw. Stundenmittel).
 * Das ist viel schneller als der Rohverlauf und reicht beliebig weit zurück.
 */
export function useEnergyHistory(range: Range, offset: number, today: number) {
  const { ws, mapping, status, ready } = useHass();
  const { from, to } = rangeOf(range, offset, today);
  const key = SLOTS.map(([, slot]) => mapping[slot]).join();
  const [data, setData] = useState<EnergyHistory>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const request = useRef(0);

  const load = useCallback(async () => {
    const ids = key.split(",");
    const slots = SLOTS.map(([slot], i) => [slot, ids[i]] as const).filter(([, id]) => id);
    if (status !== "connected" || !ready || !slots.some(([slot]) => slot === "pv")) return;
    const req = ++request.current;
    setLoading(true);
    const fetchPeriod = async (period: "5minute" | "hour", a: number, b: number) => {
      const res = await ws<Record<string, StatRow[]>>({
        type: "recorder/statistics_during_period",
        start_time: new Date(a).toISOString(),
        end_time: new Date(Math.min(b, Date.now())).toISOString(),
        statistic_ids: slots.map(([, id]) => id),
        period,
        types: ["mean"],
        units: { power: "W" },
      });
      return mergeStats(Object.fromEntries(slots.map(([slot, id]) => {
        const rows = res[id] ?? [], factor = slot === "price" ? centFactor(store.known[id]) : 1;
        return [slot, factor === 1 ? rows : rows.map((r) => ({ ...r, mean: r.mean == null ? r.mean : r.mean * factor }))];
      })));
    };
    try {
      let [buckets, lead] = await Promise.all([
        fetchPeriod(range === "tag" ? "5minute" : "hour", from, to),
        slots.some(([slot]) => slot === "battery") ? fetchPeriod("hour", addDays(from, -LEAD_DAYS), from) : [],
      ]);
      // 5-Minuten-Werte hebt HA nur begrenzt auf → was davor fehlt, kommt aus Stundenwerten
      const first = buckets.find((b) => b.pv !== undefined || b.grid !== undefined)?.start ?? to;
      if (range === "tag" && first - from >= 3_600_000) buckets = [...(await fetchPeriod("hour", from, first)).filter((b) => b.end <= first), ...buckets.filter((b) => b.start >= first)];
      if (req !== request.current) return;
      setData({ from, to, range, buckets, lead });
      setError(undefined);
    } catch (err) {
      if (req === request.current) setError((err as { message?: string })?.message ?? "Statistik nicht lesbar");
    } finally {
      if (req === request.current) setLoading(false);
    }
  }, [ws, status, ready, key, from, to, range]);

  useEffect(() => {
    load();
    // laufender Zeitraum: alle 5 Minuten entsteht ein neuer Mittelwert
    const timer = to > Date.now() ? window.setInterval(() => document.visibilityState === "visible" && load(), 300_000) : undefined;
    return () => {
      window.clearInterval(timer);
      request.current++;
    };
  }, [load, to]);

  return { data, loading, error, from, to, reload: load, available: !!mapping["energy.pv_power"] };
}

import { useEffect, useMemo, useState } from "react";
import type { HassEntities } from "home-assistant-js-websocket";
import { leftAt, outlookOf, SUN, type Cheap, type SunPlan } from "./cheap";
import { loadBuckets, slotIds, sumUp, type Bucket } from "./energy";
import { useHass } from "./ha/HassContext";
import { createStore, onReset, useStates } from "./ha/store";
import { addDays, startOfDay } from "./history";
import { ownPrice, useTariffs } from "./price";
import { dayKey } from "./roomPlan";

/* ------------------------------------------------------------------------- *
 * Sonnenvorhersage: was die Anlage heute und morgen voraussichtlich liefert.
 * Sie entsteht im Paket (sensor.jotunland_sonne) aus der Wettervorhersage und
 * dem, was die Anlage zuletzt geliefert hat. Hier wird sie nur gelesen und
 * mit dem verglichen, was wirklich kam.
 * ------------------------------------------------------------------------- */

const HOUR = 3_600_000;

/** da: es gibt eine Vorhersage. paket: Home Assistant braucht erst die neuen Automationen. lernt: zu wenige Messwerte. wetter: die Wettervorhersage kommt nicht */
export type SunStatus = "da" | "paket" | "lernt" | "wetter";
export const sunStatusOf = (s: HassEntities): SunStatus => (!s[SUN] ? "paket" : sunHours(s, startOfDay(Date.now())).length ? "da" : s[SUN].attributes.gelernt ? "wetter" : "lernt");
/** Warum die Sonne in einem Ablauf gerade nicht zählt */
export const SUNLESS: Record<Exclude<SunStatus, "da">, string> = {
  paket: "Home Assistant kennt die Sonnenvorhersage noch nicht. Bis die Automationen aktualisiert sind, zählt nur der Preis.",
  lernt: "Jotunland lernt deine Anlage noch kennen. Bis dahin zählt nur der Preis.",
  wetter: "Gerade gibt es keine Sonnenvorhersage. Bis sie wieder kommt, zählt nur der Preis.",
};
/** undefined: ohne PV-Leistung, Netz und Wettervorhersage mit Stundenwerten geht es nicht */
export function useSunStatus(): SunStatus | undefined {
  const { mapping } = useHass(), status = useStates(sunStatusOf);
  return status !== "paket" || (mapping["energy.pv_power"] && mapping["energy.grid"] && mapping["weather.forecast"]) ? status : undefined;
}

/** So viel braucht ein Gerät, solange niemand etwas anderes sagt */
export const USUAL_W = 1000;
/** Wie eigener Strom in die günstigste Zeit eingeht; undefined, solange es keine Vorhersage gibt */
export function useSunCost(): Cheap["sun"] {
  const { tariffs } = useTariffs(), here = useStates((s) => sunStatusOf(s) === "da"), ct = ownPrice(tariffs, Date.now()).spot;
  return useMemo(() => (here ? { watt: USUAL_W, ct } : undefined), [here, ct]);
}

/* ------------------------------------------------------------- Vorhersage ---- */

export interface SunHour {
  start: number;
  /** erwartete Leistung, W */
  w: number;
  /** davon brauchen Haus und Batterie nicht, W */
  left: number;
}
/** Erwartung je Stunde für den Tag, der bei `day` beginnt; leer, wenn es dafür keine gibt */
export function sunHours(s: HassEntities, day: number): SunHour[] {
  const pv = s[SUN]?.attributes.pv as Record<string, number[]> | undefined, plan = outlookOf(s).suns.at(-1);
  return (pv?.[dayKey(new Date(day))] ?? []).map((w, i) => ({ start: day + i * HOUR, w, left: Math.min(w, leftAt(plan, day + i * HOUR)) }));
}
/** kWh ab einem Zeitpunkt; von der laufenden Stunde zählt nur der Rest */
export const kwhFrom = (list: SunHour[], key: "w" | "left", from = -Infinity): number =>
  list.reduce((sum, h) => sum + (h[key] * Math.max(0, h.start + HOUR - Math.max(h.start, from))) / 3.6e9, 0);

/** Von wann bis wann Strom übrig ist und wie viel; undefined, wenn es nicht der Rede wert ist */
export function spareTime(list: SunHour[], from: number): { start: number; end: number; kwh: number } | undefined {
  const hours = list.filter((h) => h.start + HOUR > from && h.left >= 150), kwh = kwhFrom(hours, "left", from);
  return kwh < 0.25 ? undefined : { start: Math.max(from, hours[0].start), end: hours[hours.length - 1].start + HOUR, kwh };
}

/** Ist bis morgen Abend Strom übrig? */
export const useSpare = (): boolean => useStates((s) => {
  const now = Date.now(), today = startOfDay(now);
  return [today, addDays(today, 1)].some((day) => spareTime(sunHours(s, day), now));
});

/* ------------------------------------------------------- Was wirklich kam ---- */

/** Mittlere PV-Leistung je Stunde aus feineren Werten; die laufende Stunde reicht bis zum letzten */
export function hourly(buckets: Bucket[]): { start: number; end: number; w: number }[] {
  const out: { start: number; end: number; w: number; time: number }[] = [];
  for (const b of buckets) {
    if (b.pv === undefined) continue;
    const start = b.start - (b.start % HOUR), d = b.end - b.start;
    let h = out[out.length - 1];
    if (h?.start !== start) out.push((h = { start, end: start, w: 0, time: 0 }));
    h.w = (h.w * h.time + b.pv * d) / (h.time + d);
    h.time += d;
    h.end = b.end;
  }
  return out;
}

/** kWh des ganzen Tages: was schon da ist und was noch erwartet wird. Fehlt für eine Stunde der Messwert, zählt die Erwartung */
export function wholeDayKwh(list: SunHour[], made: Bucket[], now: number): number {
  const real = new Map(hourly(made).map((h) => [h.start, h.w]));
  return list.reduce((sum, h) => {
    const past = Math.min(HOUR, Math.max(0, now - h.start));
    return sum + ((real.get(h.start) ?? h.w) * past + h.w * (HOUR - past)) / 3.6e9;
  }, 0);
}

type Made = { key: string; list: Bucket[] };
const made = createStore<Made | undefined>(undefined);
onReset.add(() => made.set(undefined));
/** Was die Anlage heute schon geliefert hat, in 5-Minuten-Mitteln. undefined, solange es niemand weiß */
export function useMadeToday(today: number): Bucket[] | undefined {
  const { ws, mapping, status, ready } = useHass();
  const id = mapping["energy.pv_power"], key = `${id}|${today}`, now = made.use();
  useEffect(() => {
    if (status !== "connected" || !ready || !id) return;
    let stopped = false;
    const get = () => document.visibilityState === "visible" && loadBuckets(ws, { pv: id }, "5minute", today, addDays(today, 1)).then((list) => !stopped && made.set({ key, list }), () => undefined);
    void get();
    const timer = window.setInterval(get, 300_000);
    document.addEventListener("visibilitychange", get);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", get);
    };
  }, [ws, status, ready, id, today, key]);
  return now?.key === key ? now.list : undefined;
}

/** Die letzten Tage: was am Abend davor erwartet war und was wirklich kam, in kWh. Der jüngste zuerst */
export function compareDays(vorab: Record<string, number>, buckets: Bucket[], today: number): { day: number; expected: number; made: number }[] {
  return Array.from({ length: 7 }, (_, i) => addDays(today, -1 - i)).flatMap((day) => {
    const expected = vorab[dayKey(new Date(day))], end = addDays(day, 1);
    // Fehlen tagsüber Messwerte, wäre der Vergleich ungerecht
    const list = buckets.filter((b) => b.pv !== undefined && b.start >= day && b.start < end);
    return expected === undefined || list.filter((b) => b.start >= day + 8 * HOUR && b.start < day + 17 * HOUR).length < 8 ? [] : [{ day, expected, made: sumUp(list).pv }];
  });
}

/* -------------------------------------------------------------- Rückblick ---- */

/** Sonnenstrom, den weder Haus noch Batterie brauchten. Auto und Warmwasser nehmen nur, was übrig ist */
export const spareOf = (b: Bucket): number => Math.max(0, Math.min(b.pv ?? 0, (b.wallbox ?? 0) + (b.thor ?? 0) - (b.grid ?? 0) - Math.max(0, b.battery ?? 0)));
/** Für den Rückblick: zu jedem Tag eine Vorhersage, die genau gestimmt hätte. Seit es echte gibt (live), gelten die */
export function pastPlans(buckets: Bucket[], from: number, to: number, live: SunPlan[]): SunPlan[] {
  const spare = new Map(buckets.map((b) => [b.start, Math.round(spareOf(b))])), out: SunPlan[] = [];
  for (let day = from; day < to && !(day / 1000 >= live[0]?.ab); day = addDays(day, 1)) {
    const uebrig = Array.from({ length: 48 }, (_, i) => spare.get(day + i * HOUR) ?? leftAt(live.at(-1), day + i * HOUR));
    out.push({ ab: day / 1000, tag: day / 1000, uebrig });
  }
  return [...out, ...live];
}

/** Stundenwerte der letzten Tage; undefined, solange sie laden, leer, wenn es keine gibt */
export function useHours(on: boolean, from: number, slots: Parameters<typeof slotIds>[1]): Bucket[] | undefined {
  const { ws, mapping, status } = useHass();
  const ids = JSON.stringify(slotIds(mapping, slots));
  const [data, setData] = useState<{ key: string; list: Bucket[] }>();
  const key = `${from}|${ids}`;
  useEffect(() => {
    if (!on || status !== "connected") return;
    let stopped = false;
    loadBuckets(ws, JSON.parse(ids) as ReturnType<typeof slotIds>, "hour", from, Date.now()).then((list) => !stopped && setData({ key, list }), () => !stopped && setData({ key, list: [] }));
    return () => void (stopped = true);
  }, [on, ws, status, from, ids, key]);
  return data?.key === key ? data.list : undefined;
}

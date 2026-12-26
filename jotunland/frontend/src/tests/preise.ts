import type { PriceDays, SunPlan } from "../cheap";

/* Ausgedachte Preise und Vorhersagen. Dieselben hat Home Assistant für die festen Ergebnisse in den Tests bekommen. */

export const T = (text: string) => new Date(text).getTime();
/** Preise eines Tages, eine Zahl je Viertelstunde */
export function preise(day: string): number[] {
  const a = new Date(`${day}T00:00`), n = Math.round((new Date(a.getFullYear(), a.getMonth(), a.getDate() + 1).getTime() - a.getTime()) / 900_000);
  return Array.from({ length: n }, (_, i) => Math.round(900 + 500 * Math.sin(i / 9 + a.getDate()) + 220 * Math.cos(i / 3.3)));
}
/** „2026-12-25 ab 2026-12-24T13:03“: erst ab da bekannt */
export const tage = (...list: string[]): PriceDays =>
  Object.fromEntries(list.map((x) => {
    const [day, seit] = x.split(" ab ");
    return [day, { seit: T(seit ?? `${day}T00:00`) / 1000 - (seit ? 0 : 39_600), preise: preise(day) }];
  }));
/** Sonnenvorhersage: Tag, seit wann es sie gibt, und wie viel mittags übrig ist */
export const plan = ([day, ab, peak]: [string, string, number]): SunPlan => ({
  ab: T(ab) / 1000, tag: T(`${day}T00:00`) / 1000,
  uebrig: Array.from({ length: 48 }, (_, i) => Math.max(0, Math.round(peak * Math.sin((((i % 24) - 8) / 9) * Math.PI)))),
});
export const ALL_DAY = { from: "00:00", to: "00:00" }, NIGHT = { from: "20:00", to: "06:00" };

import type { HassEntities } from "home-assistant-js-websocket";

/**
 * Eigener Heizplan je Heizkörper. Das Paket rechnet in sensor.jotunland_heizplan aus, was für welches
 * Thermostat gilt, und liest dafür Helfer, die es nur gibt, wenn hier jemand vom Haus abweicht.
 * Die Namen der Helfer und die drei Arten stehen wortgleich in homeassistant/packages/jotunland.yaml.
 */
export const PLAN_SENSOR = "sensor.jotunland_heizplan";
export const HOUSE = "Wie das Haus";
export const OWN = "Eigene Werte";
export const MANUAL = "Nur von Hand";
export const MODES = [HOUSE, OWN, MANUAL];

export const HOUSE_IDS = {
  komfort: "input_number.jotunland_komfort_temperatur",
  absenkung: "input_number.jotunland_eco_temperatur",
  start: "input_datetime.jotunland_heizen_start",
  ende: "input_datetime.jotunland_heizen_ende",
};
/** Samstag, Sonntag und Feiertage; gilt nur, wenn „an“ eingeschaltet ist */
export const HOUSE_WEEKEND = {
  an: "input_boolean.jotunland_wochenende",
  start: "input_datetime.jotunland_wochenende_start",
  ende: "input_datetime.jotunland_wochenende_ende",
};
export type WeekendIds = typeof HOUSE_WEEKEND;
/** Welche Feiertage zum Wochenende zählen (fürs ganze Haus), und die Liste, die das Paket daraus rechnet */
export const HOLIDAYS = { wahl: "input_select.jotunland_feiertage", liste: "sensor.jotunland_feiertage" };
/** Name je Tag: { "2026-12-25": "1. Weihnachtstag" } */
export type Holidays = Record<string, string>;
const NO_HOLIDAYS: Holidays = {};
export const holidaysOf = (s: HassEntities): Holidays => (s[HOLIDAYS.liste]?.attributes.tage as Holidays | undefined) ?? NO_HOLIDAYS;
export const hasHolidays = (list: Holidays) => Object.keys(list).length > 0;
const two = (n: number) => String(n).padStart(2, "0");
export const dayKey = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
export type PlanValue = keyof typeof HOUSE_IDS;

export function planIdsOf(climate: string): Record<PlanValue | "modus", string> {
  const o = climate.split(".")[1];
  return {
    modus: `input_select.jotunland_raum_heizplan_${o}`,
    komfort: `input_number.jotunland_raum_komfort_${o}`,
    absenkung: `input_number.jotunland_raum_absenkung_${o}`,
    start: `input_datetime.jotunland_raum_heizen_start_${o}`,
    ende: `input_datetime.jotunland_raum_heizen_ende_${o}`,
  };
}

export function weekendIdsOf(climate: string): WeekendIds {
  const o = climate.split(".")[1];
  return {
    an: `input_boolean.jotunland_raum_wochenende_${o}`,
    start: `input_datetime.jotunland_raum_wochenende_start_${o}`,
    ende: `input_datetime.jotunland_raum_wochenende_ende_${o}`,
  };
}

export const PLAN_LABEL: Record<PlanValue, string> = { komfort: "Komforttemperatur", absenkung: "Absenktemperatur", start: "Heizen ab", ende: "Absenken ab" };

export const modeOf = (s: HassEntities, climate: string): string => {
  const m = s[planIdsOf(climate).modus]?.state;
  return m && MODES.includes(m) ? m : HOUSE;
};

const TIME = { has_date: false, has_time: true };
export interface NewHelper {
  id: string;
  title: string;
  create: Record<string, unknown>;
}

/** Welche Helfer für diese Art noch fehlen, samt Anfrage an Home Assistant. Der Name ergibt dort die ID. */
export function missingHelpers(s: HassEntities, climate: string, label: string, mode: string) {
  const ids = planIdsOf(climate);
  const number = { min: 5, max: 30, step: 0.5, unit_of_measurement: "°C", mode: "slider" };
  const all: NewHelper[] = [
    { id: ids.komfort, title: `${label}: ${PLAN_LABEL.komfort}`, create: { ...number, icon: "mdi:sofa" } },
    { id: ids.absenkung, title: `${label}: ${PLAN_LABEL.absenkung}`, create: { ...number, icon: "mdi:weather-night" } },
    { id: ids.start, title: `${label}: ${PLAN_LABEL.start}`, create: TIME },
    { id: ids.ende, title: `${label}: ${PLAN_LABEL.ende}`, create: TIME },
    { id: ids.modus, title: `${label}: Heizplan`, create: { options: MODES, icon: "mdi:calendar-clock" } },
  ];
  return all.filter((h) => !s[h.id] && (mode === OWN || h.id === ids.modus));
}

/** Helfer für eigene Wochenendzeiten eines Heizkörpers, der Schalter zuletzt */
export function missingWeekend(s: HassEntities, climate: string, label: string): NewHelper[] {
  const ids = weekendIdsOf(climate);
  return [
    { id: ids.start, title: `${label}: ${PLAN_LABEL.start} (Wochenende)`, create: TIME },
    { id: ids.ende, title: `${label}: ${PLAN_LABEL.ende} (Wochenende)`, create: TIME },
    { id: ids.an, title: `${label}: Am Wochenende andere Heizzeiten`, create: { icon: "mdi:calendar-weekend" } },
  ].filter((h) => !s[h.id]);
}

const minute = (t: string) => t.slice(0, 5);
/** „21,5 °C von 06:00 bis 22:00 Uhr, am Wochenende und an Feiertagen 08:00 bis 23:00 Uhr, sonst 18 °C“ */
export function houseText(s: HassEntities, temp: (n: number) => string): string {
  const we = s[HOUSE_WEEKEND.an]?.state === "on" ? [s[HOUSE_WEEKEND.start]?.state, s[HOUSE_WEEKEND.ende]?.state] : [];
  const weekend = we.length && we.every((t) => t?.includes(":")) ? `, am Wochenende ${hasHolidays(holidaysOf(s)) ? "und an Feiertagen " : ""}${minute(we[0])} bis ${minute(we[1])} Uhr` : "";
  return `${temp(Number(houseValue(s, "komfort")))} von ${minute(String(houseValue(s, "start")))} bis ${minute(String(houseValue(s, "ende")))} Uhr${weekend}, sonst ${temp(Number(houseValue(s, "absenkung")))}`;
}

export type Span = [from: string, to: string];
/** Gelten an diesem Tag die Zeiten vom Wochenende? */
export const isFree = (d: Date, list: Holidays = NO_HOLIDAYS) => d.getDay() === 0 || d.getDay() === 6 || dayKey(d) in list;
/** Der nächste Feiertag unter der Woche, heute eingeschlossen – am Wochenende ändert er nichts */
export function nextHoliday(list: Holidays, now: Date): { at: Date; name: string } | undefined {
  const today = dayKey(now);
  for (const k of Object.keys(list).sort()) {
    const [y, m, d] = k.split("-").map(Number), at = new Date(y, m - 1, d);
    if (k >= today && !isFree(at)) return { at, name: list[k] };
  }
}
/** Gilt gerade Komfort, und nach welcher Heizzeit? Rechnet wie sensor.jotunland_heizplan im Paket:
 *  Eine Heizzeit gehört zu dem Tag, an dem sie beginnt – Freitag bis 1 Uhr läuft auch am Samstag bis 1 Uhr.
 *  `fest`: der Feiertag, dessentwegen die Zeiten vom Wochenende gelten. */
export function heatingAt(d: Date, week: Span, weekend?: Span, list: Holidays = NO_HOLIDAYS): { komfort: boolean; span: Span; fest: string } {
  const t = d.toTimeString().slice(0, 8);
  const of = (x: Date) => (weekend && isFree(x, list) ? weekend : week);
  const fest = (x: Date) => (weekend && !isFree(x) && list[dayKey(x)]) || "";
  const eve = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1), today = of(d), before = of(eve);
  if (before[0] > before[1] && t < before[1]) return { komfort: true, span: before, fest: fest(eve) };
  return { komfort: today[0] === today[1] || (today[0] <= t && (t < today[1] || today[0] > today[1])), span: today, fest: fest(d) };
}

/** Nächster Wechsel zwischen Komfort und Absenkung; keiner, wenn es immer gleich bleibt */
export function nextChange(d: Date, week: Span, weekend?: Span, list?: Holidays): { at: Date; komfort: boolean } | undefined {
  const now = heatingAt(d, week, weekend, list).komfort;
  const times = [...new Set(["00:00:00", ...week, ...(weekend ?? [])])].sort();
  for (let day = 0; day <= 7; day++)
    for (const t of times) {
      const [h, m, s] = t.split(":").map(Number);
      const at = new Date(d.getFullYear(), d.getMonth(), d.getDate() + day, h, m, s || 0);
      if (at > d && heatingAt(at, week, weekend, list).komfort !== now) return { at, komfort: !now };
    }
}

/** Was der Heizplan für diesen Heizkörper (ohne Angabe: fürs Haus) als Nächstes tut */
export function comingUp(s: HassEntities, d: Date, climate?: string): { at: Date; komfort: boolean; soll: number } | undefined {
  const mode = climate ? modeOf(s, climate) : HOUSE;
  if (mode === MANUAL || !s[PLAN_SENSOR] || s["input_boolean.jotunland_abwesend"]?.state === "on" || s["input_boolean.jotunland_sommerbetrieb"]?.state === "on") return;
  const own = mode === OWN, ids = own ? planIdsOf(climate!) : HOUSE_IDS, we = own ? weekendIdsOf(climate!) : HOUSE_WEEKEND;
  const span = (x: { start: string; ende: string }): Span | undefined => {
    const v: Span = [s[x.start]?.state ?? "", s[x.ende]?.state ?? ""];
    return v.every((t) => t.includes(":")) ? v : undefined;
  };
  const week = span(ids);
  const next = week && nextChange(d, week, s[we.an]?.state === "on" ? span(we) : undefined, holidaysOf(s));
  const soll = next && Number(s[next.komfort ? ids.komfort : ids.absenkung]?.state);
  return next && Number.isFinite(soll) ? { ...next, soll: soll! } : undefined;
}

/** „um 22:00 Uhr“, „morgen um 06:00 Uhr“, „Samstag um 08:00 Uhr“ */
export function whenText(at: Date, now: Date): string {
  const days = Math.round((new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000);
  const day = days === 0 ? "" : days === 1 ? "morgen " : `${at.toLocaleDateString("de-DE", { weekday: "long" })} `;
  return `${day}um ${two(at.getHours())}:${two(at.getMinutes())} Uhr`;
}

export const BOOST = "script.jotunland_heizung_boost";
/** Bis wann „Heizung Boost 1 h“ noch läuft */
export function boostUntil(s: HassEntities): Date | undefined {
  const b = s[BOOST], t = Date.parse(String(b?.attributes.last_triggered));
  return b?.state === "on" && t ? new Date(t + 3_600_000) : undefined;
}

/** Startwerte: was bisher fürs Haus galt */
export function houseValue(s: HassEntities, v: PlanValue): number | string {
  const e = s[HOUSE_IDS[v]];
  const fallback = { komfort: 21, absenkung: 18, start: "06:00:00", ende: "22:00:00" }[v];
  if (!e || e.state === "unavailable" || e.state === "unknown") return fallback;
  return typeof fallback === "number" ? Number(e.state) : e.state;
}

export interface PlanEntry {
  soll: number;
  komfort: boolean;
  eigen: boolean;
  zeit: string;
  /** Feiertag, dessentwegen die Zeiten vom Wochenende gelten; ab Paket 12 */
  fest?: string;
  warm: number;
  seit: number;
}
export const planOf = (s: HassEntities, climate: string) => (s[PLAN_SENSOR]?.attributes.plan as Record<string, PlanEntry> | undefined)?.[climate];

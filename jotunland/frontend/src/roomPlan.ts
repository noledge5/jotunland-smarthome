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

export const PLAN_LABEL: Record<PlanValue, string> = { komfort: "Komforttemperatur", absenkung: "Absenktemperatur", start: "Heizen ab", ende: "Absenken ab" };

export const modeOf = (s: HassEntities, climate: string): string => {
  const m = s[planIdsOf(climate).modus]?.state;
  return m && MODES.includes(m) ? m : HOUSE;
};

/** Welche Helfer für diese Art noch fehlen, samt Anfrage an Home Assistant. Der Name ergibt dort die ID. */
export function missingHelpers(s: HassEntities, climate: string, label: string, mode: string) {
  const ids = planIdsOf(climate);
  const number = { min: 5, max: 30, step: 0.5, unit_of_measurement: "°C", mode: "slider" };
  const time = { has_date: false, has_time: true };
  const all: { id: string; title: string; create: Record<string, unknown> }[] = [
    { id: ids.komfort, title: `${label}: ${PLAN_LABEL.komfort}`, create: { ...number, icon: "mdi:sofa" } },
    { id: ids.absenkung, title: `${label}: ${PLAN_LABEL.absenkung}`, create: { ...number, icon: "mdi:weather-night" } },
    { id: ids.start, title: `${label}: ${PLAN_LABEL.start}`, create: time },
    { id: ids.ende, title: `${label}: ${PLAN_LABEL.ende}`, create: time },
    { id: ids.modus, title: `${label}: Heizplan`, create: { options: MODES, icon: "mdi:calendar-clock" } },
  ];
  return all.filter((h) => !s[h.id] && (mode === OWN || h.id === ids.modus));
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
  warm: number;
  seit: number;
}
export const planOf = (s: HassEntities, climate: string) => (s[PLAN_SENSOR]?.attributes.plan as Record<string, PlanEntry> | undefined)?.[climate];

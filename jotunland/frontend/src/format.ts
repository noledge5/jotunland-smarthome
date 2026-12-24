import type { HassEntity } from "home-assistant-js-websocket";

// Intl.NumberFormat ist teuer anzulegen – je Nachkommastellen genau einmal
const formats = new Map<number, { format: (v: number) => string }>();
const nf = (digits: number) => {
  let f = formats.get(digits);
  if (!f) {
    const intl = new Intl.NumberFormat("de-DE", { maximumFractionDigits: digits, minimumFractionDigits: digits });
    // −0,04 gerundet ist 0,0 und nicht „-0,0“ (signDisplay "negative" kennen ältere iPhones nicht)
    formats.set(digits, (f = { format: (v) => intl.format(v).replace(/^-(0(,0+)?)$/, "$1") }));
  }
  return f;
};

export const isNumeric = (e?: HassEntity) => !!e && e.state !== "" && !isNaN(Number(e.state));
export const unavailable = (e?: HassEntity) => !e || e.state === "unavailable" || e.state === "unknown";

export function num(e?: HassEntity): number | undefined {
  return isNumeric(e) ? Number(e!.state) : undefined;
}

/** Leistung in Watt, unabhängig davon ob der Sensor W, kW oder MW meldet. */
export function watts(e?: HassEntity): number | undefined {
  const v = num(e);
  if (v === undefined) return undefined;
  const u = String(e!.attributes.unit_of_measurement ?? "W");
  return u === "kW" ? v * 1000 : u === "MW" ? v * 1e6 : v;
}

/** Faktor auf ct/kWh: Börsenpreise kommen je nach Integration in EUR/kWh, ct/kWh oder EUR/MWh */
export function centFactor(e?: HassEntity): number {
  const u = String(e?.attributes.unit_of_measurement ?? "");
  return /^c/i.test(u) ? 1 : /MWh$/.test(u) ? 0.1 : 100;
}
/** Preis in ct/kWh */
export function cents(e?: HassEntity): number | undefined {
  const v = num(e);
  return v === undefined ? undefined : v * centFactor(e);
}

/** unter dieser Leistung gilt ein Weg als ruhig (Messrauschen) */
export const QUIET_W = 50;

export function fmtPower(w?: number): string {
  if (w === undefined) return "–";
  // ab 999,5 W würde sonst "1.000 W" neben "1,0 kW" stehen
  return Math.abs(w) >= 999.5 ? `${nf(1).format(w / 1000)} kW` : `${nf(0).format(w)} W`;
}

export function fmtNum(v: number | undefined, digits = 1): string {
  return v === undefined ? "–" : nf(digits).format(v);
}

/** Beschriftung einer Achse: so viele Nachkommastellen, wie der Strich hat */
export const fmtTick = (v: number) => fmtNum(v, (String(Number(v.toFixed(6))).split(".")[1] ?? "").length);

/** Preis in Euro je kWh: Da zählt der Zehntelcent */
export const isEuroPrice = (unit: unknown) => /^(EUR|€)\/kWh$/.test(String(unit));
/** Messwert mit Einheit: ganze Zahlen glatt, sonst eine Nachkommastelle */
export const fmtUnit = (v: number, unit?: unknown) => `${fmtNum(v, Number.isInteger(v) ? 0 : isEuroPrice(unit) ? 3 : 1)}${unit ? ` ${unit}` : ""}`;

/** Zahl und Einheit bleiben in einer Zeile: „72 %“, „10 min“ */
export const nb = (text: string) => text.replace(/(\d) (?=[^\s\d–·])/g, "$1\u00a0");

/** „In Anführungszeichen“; die darin werden einfache: „Licht · ‚Heller‘ drücken“ */
export const quoted = (text: string) => `„${text.replace(/„/g, "‚").replace(/“/g, "‘")}“`;

export const fmtKwh = (v: number | undefined): string => (v === undefined ? "–" : `${nf(Math.abs(v) >= 100 ? 0 : 1).format(v)} kWh`);

export const fmtEuro = (v: number | undefined): string => (v === undefined ? "–" : `${nf(Math.abs(v) >= 1000 ? 0 : 2).format(v)} €`);
export const fmtCent = (v: number | undefined): string => (v === undefined ? "–" : `${nf(1).format(v)} ct`);

export function fmtTemp(v: number | undefined): string {
  return v === undefined ? "–" : `${nf(1).format(v)} °C`;
}

export function name(e?: HassEntity, fallback = ""): string {
  return (e?.attributes.friendly_name as string | undefined) ?? e?.entity_id ?? fallback;
}

const STATE_DE: Record<string, string> = {
  on: "An", off: "Aus", open: "Offen", closed: "Geschlossen", opening: "Öffnet", closing: "Schließt",
  unavailable: "Nicht erreichbar", unknown: "Unbekannt", heat: "Heizen", auto: "Automatik", cool: "Kühlen",
  heating: "heizt", idle: "hält", locked: "Verriegelt", unlocked: "Offen", playing: "Spielt", paused: "Pausiert", home: "Zuhause", not_home: "Abwesend",
  // Wetter (weather.*)
  fog: "Nebel", sunny: "Sonnig", "clear-night": "Klar", cloudy: "Bewölkt", partlycloudy: "Teils bewölkt", rainy: "Regen",
  pouring: "Starkregen", snowy: "Schnee", "snowy-rainy": "Schneeregen", windy: "Windig", "windy-variant": "Windig",
  lightning: "Gewitter", "lightning-rainy": "Gewitter", hail: "Hagel", exceptional: "Unwetter",
};

export function fmtState(e?: HassEntity): string {
  if (!e) return "–";
  if (isNumeric(e)) return fmtUnit(Number(e.state), e.attributes.unit_of_measurement);
  if (e.entity_id.startsWith("binary_sensor.") && !unavailable(e)) {
    const dc = e.attributes.device_class;
    if (dc === "window" || dc === "door" || dc === "opening") return e.state === "on" ? "Offen" : "Geschlossen";
    if (dc === "problem") return e.state === "on" ? "Störung" : "OK";
    if (dc === "moisture") return e.state === "on" ? "Wasser!" : "Trocken";
    if (dc === "smoke") return e.state === "on" ? "Rauch!" : "OK";
    if (dc === "connectivity") return e.state === "on" ? "Verbunden" : "Getrennt";
    if (dc === "motion" || dc === "occupancy") return e.state === "on" ? "Erkannt" : "Frei";
  }
  return STATE_DE[e.state] ?? e.state;
}

export function relTime(iso?: string | null): string {
  if (!iso) return "nie";
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return "gerade eben";
  if (diff < 3600) return `vor ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `vor ${Math.floor(diff / 3600)} h`;
  return new Date(iso).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export { norm } from "./discovery";

/** Kurz für Kacheln: „21,5°“, „23°“ */
export function fmtTargetShort(a: Record<string, unknown>): string {
  const v = Number(a.temperature);
  return a.temperature == null || !isFinite(v) ? fmtTarget(a).replace(" °C", "°") : `${fmtNum(v, Number.isInteger(v) ? 0 : 1)}°`;
}

/** Solltemperatur eines Thermostats: Einzelwert oder Bereich (Heizen/Kühlen) */
export function fmtTarget(a: Record<string, unknown>): string {
  const n = (v: unknown) => (v === null || v === undefined || v === "" || isNaN(Number(v)) ? undefined : Number(v));
  const t = n(a.temperature);
  if (t !== undefined) return fmtTemp(t);
  const lo = n(a.target_temp_low);
  const hi = n(a.target_temp_high);
  return lo !== undefined && hi !== undefined ? `${fmtNum(lo, 0)}–${fmtNum(hi, 0)} °C` : "–";
}

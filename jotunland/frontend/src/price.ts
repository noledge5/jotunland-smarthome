import { useEffect, useMemo } from "react";
import { cheapIn, leftAt, mixed, outlookOf, PRICES, sunShare, type Cheap, type Outlook, type PriceDays, type SunPlan } from "./cheap";
import { flows, type Bucket } from "./energy";
import { centFactor } from "./format";
import { useHass } from "./ha/HassContext";
import { createStore, onReset, store, useStates } from "./ha/store";
import { addDays, startOfDay, useToday } from "./history";
import { dayKey } from "./roomPlan";
import { createUserData } from "./userData";

/* ------------------------------------------------------------------------- *
 * Was der Strom kostet: Tarif, Preis zu jeder Zeit, bezahlt und gespart.
 * Preise in ct/kWh mit Mehrwertsteuer – nur der Börsenpreis kommt ohne.
 * ------------------------------------------------------------------------- */

const HOUR = 3_600_000;
/** Die Börse handelt ohne Mehrwertsteuer, auf der Rechnung steht sie mit drauf */
export const VAT = 1.19;

/* ------------------------------------------------------------------ Tarif ---- */

export interface Tariff {
  /** erster Tag (JJJJ-MM-TT), leer = schon immer */
  ab: string;
  /** boerse: Börsenpreis + Mehrwertsteuer + Aufschlag, fest: immer derselbe Preis */
  art: "boerse" | "fest";
  /** Aufschlag bzw. fester Preis */
  ct: number;
  /** Vergütung für eingespeisten Strom */
  einspeisung?: number;
}

/** Gespeicherte Tarife, der älteste zuerst und „schon immer“. Zwei für denselben Tag: der letzte gilt */
export function parseTariffs(x: unknown): Tariff[] {
  if (!Array.isArray(x)) return [];
  const list = (x as Partial<Record<keyof Tariff, unknown>>[]).flatMap((t): Tariff[] => {
    const { ab, art, ct, einspeisung } = t ?? {};
    if ((art !== "boerse" && art !== "fest") || typeof ct !== "number" || !Number.isFinite(ct)) return [];
    return [{ ab: typeof ab === "string" && /^\d{4}-\d\d-\d\d$/.test(ab) ? ab : "", art, ct, ...(typeof einspeisung === "number" && einspeisung > 0 ? { einspeisung } : {}) }];
  });
  return list
    .sort((a, b) => a.ab.localeCompare(b.ab))
    .filter((t, i) => list[i + 1]?.ab !== t.ab)
    .map((t, i) => (i ? t : { ...t, ab: "" }));
}

/** Beginn des Tages JJJJ-MM-TT hier vor Ort */
export const dayOf = (key: string) => (key ? new Date(`${key}T00:00:00`).getTime() : -Infinity);

export function tariffAt(list: Tariff[], t: number): Tariff | undefined {
  let hit = list[0];
  for (const x of list) if (dayOf(x.ab) <= t) hit = x;
  return hit;
}

/** Was eine kWh wirklich kostet. Ohne Börsenpreis weiß das nur ein fester Tarif */
export const priceOf = (t: Tariff | undefined, spot?: number): number | undefined =>
  !t ? undefined : t.art === "fest" ? t.ct : spot === undefined ? undefined : spot * VAT + t.ct;
/** Was die kWh jetzt kostet, wenn sich der Preis über den Tag ändert. Ein fester Preis ist keine Nachricht */
export function livePrice(tariffs: Tariff[], spot?: number): number | undefined {
  const t = tariffAt(tariffs, Date.now());
  return t?.art === "boerse" ? priceOf(t, spot) : undefined;
}
/** Übliche Werte, solange der Tarif nicht eingetragen ist: Aufschlag und Vergütung */
const USUAL = { ct: 17, einspeisung: 8 };
/** Was eine kWh vom eigenen Dach kostet, nämlich die entgangene Vergütung. known: steht so im Tarif */
export function ownPrice(tariffs: Tariff[], t: number): { ct: number; known: boolean; /** umgerechnet in einen Börsenpreis */ spot: number } {
  const tariff = tariffAt(tariffs, t), ct = tariff?.einspeisung ?? USUAL.einspeisung;
  return { ct, known: tariff?.einspeisung !== undefined, spot: Math.round(((ct - (tariff?.art === "boerse" ? tariff.ct : USUAL.ct)) / VAT) * 100) / 100 };
}
/** Der Aufschlag, wenn bei diesem Börsenpreis die kWh insgesamt `total` kostet */
export const surchargeOf = (total: number, spot: number) => Math.round((total - spot * VAT) * 100) / 100;

const useList = createUserData<Tariff[]>({ key: "jotunland_stromtarif", local: "jotunland.stromtarif", parse: parseTariffs, what: "Stromtarif" });
export function useTariffs() {
  const { value: tariffs, loaded, change } = useList();
  return { tariffs, loaded, change };
}

/* ----------------------------------------------------------------- Kosten ---- */

/** Alle Beträge in Euro */
export interface Cost {
  start: number;
  end: number;
  /** ct/kWh; fehlt, wenn es für diese Zeit keinen Preis gibt */
  price?: number;
  /** für Strom aus dem Netz, auch für den, der in die Batterie geht */
  paid: number;
  /** hat die Sonne direkt im Haus gespart */
  sun: number;
  /** hat die Batterie gespart – abzüglich dessen, was ihre Ladung gekostet hat */
  battery: number;
  /** Vergütung */
  earned: number;
  /** aus dem Netz, kWh */
  kwh: number;
  /** eingespeist, kWh */
  fed: number;
  /** bezahlter Strom, der danach noch in der Batterie steckt */
  stored: number;
}

/** So lange gilt der letzte bekannte Börsenpreis weiter, wenn einer fehlt (Home Assistant startet neu) */
const CARRY = 3 * HOUR;

/**
 * Rechnet jeden Abschnitt mit seinem eigenen Preis. Gespart ist, was Sonne und Batterie ins Haus geliefert haben.
 * Netzstrom in der Batterie zählt erst beim Entladen, sonst stünde morgens nach dem günstigen Laden ein Verlust da.
 * Warmwasser vom AC THOR spart keinen Strom: Ohne Überschuss heizt der Kessel.
 */
export function costsOf(buckets: Bucket[], tariffs: Tariff[]): Cost[] {
  const starts = tariffs.map((t) => dayOf(t.ab));
  let stored = 0, soc: number | undefined, spot: { ct: number; until: number } | undefined, k = 0;
  return buckets.map((b) => {
    while (k + 1 < tariffs.length && starts[k + 1] <= b.start) k++;
    const t = tariffs[k];
    if (b.price !== undefined) spot = { ct: b.price, until: b.end + CARRY };
    const price = priceOf(t, spot && b.start < spot.until ? spot.ct : undefined);
    const kwh = (w: number) => (Math.max(0, w) * (b.end - b.start)) / 3.6e9;
    const euro = (w: number) => (kwh(w) * (price ?? 0)) / 100;
    const f = flows({ ...b, consumption: Math.max(0, (b.consumption ?? 0) - Math.max(0, b.thor ?? 0)) });
    // Anteil des Inhalts, der die Batterie seit dem letzten Abschnitt verlassen hat. Meldet sie nie einen Ladestand: alles
    const left = soc === undefined ? (b.soc === undefined ? 1 : 0) : soc && b.soc !== undefined ? Math.max(0, 1 - b.soc / soc) : 0;
    const out = stored * left;
    soc = b.soc ?? soc;
    stored += euro(f.gridBattery) - out;
    return {
      start: b.start, end: b.end, price, stored,
      paid: euro(b.grid ?? 0), sun: euro(f.pvHouse), battery: euro(f.batteryHouse) - out,
      earned: (kwh(-(b.grid ?? 0)) * (t?.einspeisung ?? 0)) / 100,
      kwh: price === undefined ? 0 : kwh(b.grid ?? 0), fed: kwh(-(b.grid ?? 0)),
    };
  });
}

export interface CostSums {
  paid: number;
  sun: number;
  battery: number;
  /** Sonne und Batterie zusammen */
  saved: number;
  earned: number;
  kwh: number;
  fed: number;
  /** bezahlter Durchschnittspreis, ct/kWh */
  avg?: number;
  /** Durchschnittspreis der Zeit, egal ob Strom floss */
  mean?: number;
  /** Stunden ohne Preis */
  missing: number;
}

export function sumCosts(list: Cost[]): CostSums {
  const s = { paid: 0, sun: 0, battery: 0, earned: 0, kwh: 0, fed: 0 };
  let ct = 0, time = 0, missing = 0;
  for (const c of list) {
    for (const key of Object.keys(s) as (keyof typeof s)[]) s[key] += c[key];
    const d = c.end - c.start;
    if (c.price === undefined) missing += d;
    else (ct += c.price * d), (time += d);
  }
  return { ...s, saved: s.sun + s.battery, avg: s.kwh > 0.05 ? (s.paid / s.kwh) * 100 : undefined, mean: time ? ct / time : undefined, missing: missing / HOUR };
}

/** Kosten je Stunde oder je Kalendertag */
export function costGroups(list: Cost[], from: number, to: number, step: "stunde" | "tag"): { start: number; sums: CostSums }[] {
  const out: { start: number; sums: CostSums }[] = [];
  for (let t = from; t < to; ) {
    const end = step === "tag" ? addDays(t, 1) : t + HOUR;
    out.push({ start: t, sums: sumCosts(list.filter((c) => c.start >= t && c.start < end)) });
    t = end;
  }
  return out;
}

/* ------------------------------------------------- Preise von heute und morgen ---- */

/** Preis in einem Zeitabschnitt, ct/kWh */
export interface Price {
  start: number;
  end: number;
  ct: number;
}

/** Börsenpreise → was die kWh wirklich kostet. Ohne Tarif bleibt es beim Börsenpreis */
export const totals = (list: Price[], tariffs: Tariff[]): Price[] =>
  tariffs.length ? list.map((p) => ({ ...p, ct: priceOf(tariffAt(tariffs, p.start), p.ct)! })) : list;

/** Durchschnitt von a bis b; undefined, wenn für einen Teil kein Preis bekannt ist */
export function meanPrice(list: Price[], a: number, b: number): number | undefined {
  let ct = 0, time = 0;
  for (const p of list) {
    const d = Math.min(b, p.end) - Math.max(a, p.start);
    if (d > 0) (ct += p.ct * d), (time += d);
  }
  return b > a && time >= (b - a) * 0.999 ? ct / time : undefined;
}

export interface Slot extends Price {
  name: "Jetzt" | "Heute" | "Morgen";
  /** Anteil Sonne, 0 bis 1 */
  sun?: number;
}
/** Börsenpreise, gemischt mit dem eigenen Strom, der voraussichtlich übrig ist. planAt: welche Vorhersage zu dieser Zeit gilt */
export const sunny = (list: Price[], sun: NonNullable<Cheap["sun"]>, planAt: (t: number) => SunPlan | undefined): Price[] =>
  list.map((p) => ({ ...p, ct: mixed(Math.round(p.ct * 100), leftAt(planAt(p.start), p.start), sun) / 100 }));
/**
 * Wann `len` Minuten am Stück am wenigsten kosten: jetzt, heute noch und morgen. „Heute“ nur, wenn Warten etwas bringt.
 * Ausgesucht nach denselben Regeln wie im Ablauf „Zur günstigsten Zeit“, bezahlt wird nach dem Tarif.
 */
export function slotsOf(len: number, o: Outlook, tariffs: Tariff[], now: number, sun?: Cheap["sun"]): Slot[] {
  const z: Cheap = { len, from: "00:00", to: "00:00", ...(sun ? { sun } : {}) }, today = startOfDay(now), l = len * 60_000, plan = sun && o.suns.at(-1);
  const total = (ct: number, t: number) => priceOf(tariffAt(tariffs, t), ct) ?? ct;
  const spots = [today, addDays(today, 1)].flatMap((d) => pricesOf(o.days, d)), here = meanPrice(sun ? sunny(spots, sun, () => plan) : spots, now, now + l);
  const slot = (name: Slot["name"], day: number, after?: number): Slot[] => {
    const { start, end, ct, sun: share } = cheapIn(z, o, day, after);
    return ct === undefined || (after !== undefined && here !== undefined && ct >= here - 0.1) ? [] : [{ name, start, end, ct: total(ct, start), sun: share }];
  };
  return [
    ...(here === undefined ? [] : [{ name: "Jetzt" as const, start: now, end: now + l, ct: total(here, now), sun: plan && sunShare(plan, sun.watt, now, now + l) }]),
    ...slot("Heute", today, now), ...slot("Morgen", addDays(today, 1)),
  ];
}

export type Level = "günstig" | "normal" | "teuer";
/** Wie der Preis zum Rest des Tages steht. Schwankt er kaum, ist jede Zeit gleich gut */
export function levelOf(list: Price[], ct: number): Level | undefined {
  const all = list.reduce((a, p) => a + p.end - p.start, 0), cts = list.map((p) => p.ct);
  if (!all || Math.max(...cts) - Math.min(...cts) < 2) return undefined;
  const below = list.reduce((a, p) => a + (p.ct < ct - 0.05 ? p.end - p.start : 0), 0) / all;
  return below <= 0.25 ? "günstig" : below >= 0.75 ? "teuer" : "normal";
}

type Ws = <T>(msg: Record<string, unknown>) => Promise<T>;
type Rows = { start: string; end: string; price: number }[];

/** Alle Preise eines Tages von der Integration „Nord Pool“; leer, solange die Börse sie noch nicht veröffentlicht hat */
async function askNordPool(ws: Ws, sensor: string, day: number): Promise<Price[]> {
  const [entry] = await ws<{ entry_id: string }[]>({ type: "config_entries/get", domain: "nordpool" });
  if (!entry) throw new Error("Nord Pool ist nicht eingerichtet");
  const { response } = await ws<{ response: Record<string, Rows> }>({
    type: "call_service", domain: "nordpool", service: "get_prices_for_date", return_response: true,
    service_data: { config_entry: entry.entry_id, date: dayKey(new Date(day)) },
  });
  // Mehrere Gebiete eingerichtet: das des zugeordneten Sensors (sensor.nord_pool_ger_…)
  const rows = (Object.entries(response).find(([area]) => sensor.includes(`_${area.toLowerCase()}_`)) ?? Object.entries(response)[0])?.[1] ?? [];
  // Euro je MWh → ct je kWh
  return rows.map((r) => ({ start: Date.parse(r.start), end: Date.parse(r.end), ct: r.price / 10 })).sort((a, b) => a.start - b.start);
}

/** Ohne Vorschau: wenigstens, was der Sensor heute schon gemeldet hat */
async function askPast(ws: Ws, sensor: string, day: number): Promise<Price[]> {
  const res = await ws<Record<string, { start: number; end: number; mean?: number | null }[]>>({
    type: "recorder/statistics_during_period", start_time: new Date(day).toISOString(), end_time: new Date().toISOString(), statistic_ids: [sensor], period: "5minute", types: ["mean"],
  });
  const factor = centFactor(store.known[sensor]);
  return (res[sensor] ?? []).flatMap((r) => (r.mean == null ? [] : [{ start: r.start, end: r.end, ct: r.mean * factor }]));
}

/** Je Tag, was bekannt ist. full: der ganze Tag steht fest */
type Days = Record<number, { list: Price[]; full: boolean }>;
const known = createStore<Days>({});
/** Sensor, zu dem `known` gehört */
let owner: string | undefined;
const asked = new Set<number>();
onReset.add(() => (known.set({}), asked.clear(), (owner = undefined)));

/* Veröffentlichte Preise ändern sich nicht mehr: Der Browser merkt sie sich, dann stehen sie beim Öffnen sofort da */
const CACHE = "jotunland.preise";
function recall(sensor: string): Days {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE) ?? "null") as { sensor: string; days: Days } | null;
    return (c?.sensor === sensor && c.days) || {};
  } catch {
    return {};
  }
}
function remember(sensor: string, today: number) {
  try {
    localStorage.setItem(CACHE, JSON.stringify({ sensor, days: Object.fromEntries(Object.entries(known.get()).filter(([day, d]) => d.full && Number(day) >= today)) }));
  } catch {
    /* dann eben jedes Mal fragen */
  }
}

async function want(ws: Ws, sensor: string, day: number, past: boolean) {
  if (known.get()[day]?.full || asked.has(day)) return;
  asked.add(day);
  const put = (list: Price[], full: boolean) => known.set((k) => (!list.length || k[day]?.full ? k : { ...k, [day]: { list, full } }));
  const soFar = async () => past && put(await askPast(ws, sensor, day), false);
  // Antwortet die Börse nicht, gibt Home Assistant erst nach gut 20 Sekunden auf. So lange muss die Karte nicht leer bleiben
  const slow = window.setTimeout(() => soFar().catch(() => {}), 2500);
  try {
    const list = await askNordPool(ws, sensor, day).catch(() => [] as Price[]);
    if (list.length) put(list, true);
    else await soFar();
  } catch {
    /* beim nächsten Mal */
  } finally {
    window.clearTimeout(slow);
    asked.delete(day);
  }
}

const QUARTER = HOUR / 4;
/** Ein Tag aus dem Sensor des Pakets als Liste */
export const pricesOf = (days: PriceDays, day: number): Price[] =>
  days[dayKey(new Date(day))]?.preise.map((v, i) => ({ start: day + i * QUARTER, end: day + (i + 1) * QUARTER, ct: v / 100 })) ?? [];

/** Was der Sensor des Pakets nicht weiß, fragt die Oberfläche selbst */
function useKnown(): { days: Days; own: PriceDays } {
  const { ws, status, ready, mapping, isDemo } = useHass();
  const sensor = mapping["energy.price"];
  const today = useToday(), days = known.use();
  const own = useStates((s) => s[PRICES]?.attributes.tage as PriceDays | undefined) ?? NONE;
  const has = [today, addDays(today, 1)].map((d) => !!own[dayKey(new Date(d))]).join();
  useEffect(() => {
    if (status !== "connected" || !ready || !sensor) return;
    if (owner !== sensor) {
      owner = sensor;
      known.set(isDemo ? {} : recall(sensor));
    }
    const get = async () => {
      if (document.visibilityState !== "visible") return;
      const [now, next] = has.split(",").map((x) => x === "true");
      await Promise.all([!now && want(ws, sensor, today, true), !next && Date.now() > today + 12.5 * HOUR && want(ws, sensor, addDays(today, 1), false)]);
      if (!isDemo) remember(sensor, today);
    };
    void get();
    const timer = window.setInterval(get, 600_000);
    document.addEventListener("visibilitychange", get);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", get);
    };
  }, [ws, status, ready, sensor, today, isDemo, has]);
  return { days, own };
}
const NONE: PriceDays = {};

/** Börsenpreise von heute und – sobald sie feststehen, gegen 13 Uhr – von morgen */
export function usePrices(): Price[] {
  const { days, own } = useKnown(), today = useToday();
  return useMemo(() => [today, addDays(today, 1)].flatMap((d) => (own[dayKey(new Date(d))] ? pricesOf(own, d) : days[d]?.list ?? [])), [days, own, today]);
}

/** Dieselben Preise für die Suche nach der günstigsten Zeit, nur ganze Tage, und die Sonnenvorhersage. Das Paket kennt auch gestern */
export function useOutlook(): Outlook {
  const { days, own } = useKnown(), suns = useStates((s) => outlookOf(s).suns, (a, b) => a === b || (!a.length && !b.length));
  return useMemo(() => {
    const asked = Object.entries(days).filter(([, d]) => d.full).map(([t, d]) => {
      const day = Number(t), preise = Array.from({ length: Math.round((addDays(day, 1) - day) / QUARTER) }, (_, i) => Math.round((meanPrice(d.list, day + i * QUARTER, day + (i + 1) * QUARTER) ?? NaN) * 100));
      return [dayKey(new Date(day)), { seit: (day - 11 * HOUR) / 1000, preise }] as const;
    });
    return { days: { ...Object.fromEntries(asked.filter(([, d]) => !d.preise.some(Number.isNaN))), ...own }, suns };
  }, [days, own, suns]);
}

/** Ändert sich der Preis im Lauf des Tages? Bei festem Preis gibt es nichts abzuwarten */
export function useHasPrice(): boolean {
  const { mapping } = useHass();
  const { tariffs } = useTariffs();
  return !!mapping["energy.price"] && tariffAt(tariffs, Date.now())?.art !== "fest";
}
/** Kennt auch Home Assistant die Preise im Voraus? Das Paket fragt dafür die Integration Nord Pool */
export function useHasForecast(): boolean {
  const { mapping, infos } = useHass(), id = mapping["energy.price"];
  const own = useMemo(() => /nord_?pool/.test(infos.find((i) => i.id === id)?.meta?.platform ?? id ?? ""), [infos, id]);
  return useHasPrice() && own;
}

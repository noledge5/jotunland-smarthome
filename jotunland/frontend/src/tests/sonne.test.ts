import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HassEntities, HassEntity } from "home-assistant-js-websocket";
import { build, counterpart, describeTrigger, missing, parse, suggestAlias, type Model, type Trigger } from "../automation";
import { cheapGuard, cheapIn, cheapTrigger, mixed, periodAt, PRICES, SUN, sunShare, type Cheap, type Outlook } from "../cheap";
import { buildInfos, candidatesFor } from "../discovery";
import type { Bucket } from "../energy";
import { renderPackage } from "../haPackage";
import { nextStart } from "../live";
import { ownPrice, priceOf, slotsOf, sunny, totals, type Tariff } from "../price";
import { modelOf, RECIPES } from "../recipes";
import { hints, simulate } from "../simulate";
import { compareDays, hourly, kwhFrom, pastPlans, spareOf, spareTime, SUNLESS, sunHours, sunStatusOf, wholeDayKwh, type SunStatus } from "../sun";
import { ALL_DAY, NIGHT, plan, T, tage } from "./preise";

const H = 3_600_000;
const mit = (watt = 1000, ct = -7.56) => ({ sun: { watt, ct } });
const VORABEND = "2026-12-23T23:50";

/** Moment, Auslöser, bekannte Tage, Vorhersagen → Beginn, Ende und Anteil Sonne, ausgerechnet von Home Assistant 2026.2 mit der Vorlage aus cheapTrigger() */
const ERGEBNISSE: [string, Cheap, string[], [string, string, number][], string, string, number?][] = [
  // Ohne Vorhersage zählt nur der Preis
  ["2026-12-24T09:00", { len: 120, ...ALL_DAY, ...mit() }, ["2026-12-24"], [], "2026-12-24T12:00+01:00", "2026-12-24T14:00+01:00"],
  ["2026-12-24T09:00", { len: 120, ...ALL_DAY, ...mit() }, ["2026-12-24"], [["2026-12-23", VORABEND, 3000]], "2026-12-24T11:45+01:00", "2026-12-24T13:45+01:00", 0.744],
  // Für das Auto reicht so viel Sonne nicht weit, für den Spüler lange
  ["2026-12-24T09:00", { len: 120, ...ALL_DAY, ...mit(11000) }, ["2026-12-24"], [["2026-12-23", VORABEND, 3000]], "2026-12-24T12:00+01:00", "2026-12-24T14:00+01:00", 0.212],
  ["2026-12-24T09:00", { len: 300, ...ALL_DAY, ...mit(300) }, ["2026-12-24"], [["2026-12-23", VORABEND, 3000]], "2026-12-24T10:00+01:00", "2026-12-24T15:00+01:00", 0.895],
  // Was erst nach dem Beginn des Zeitraums vorhergesagt wird, verschiebt ihn nicht mehr
  ["2026-12-24T09:00", { len: 120, ...ALL_DAY, ...mit() }, ["2026-12-24"], [["2026-12-23", VORABEND, 0], ["2026-12-24", "2026-12-24T05:50", 9000]], "2026-12-24T12:00+01:00", "2026-12-24T14:00+01:00", 0],
  // Allein nach dem Preis liefe er um 7 Uhr
  ["2026-12-26T22:10", { len: 120, ...ALL_DAY, ...mit() }, ["2026-12-26"], [["2026-12-25", "2026-12-25T23:50", 6000]], "2026-12-26T11:00+01:00", "2026-12-26T13:00+01:00", 0.847],
  // Über zwei Tage, und am Ende der Stunden
  ["2026-12-25T10:00", { len: 180, from: "14:00", to: "14:00", ...mit() }, ["2026-12-24", "2026-12-25"], [["2026-12-24", "2026-12-24T11:50", 5000], ["2026-12-24", "2026-12-24T14:50", 0]], "2026-12-25T11:00+01:00", "2026-12-25T14:00+01:00", 0.825],
  ["2026-12-25T00:30", { len: 90, ...ALL_DAY, end: true, ...mit() }, ["2026-12-24", "2026-12-25"], [["2026-12-23", VORABEND, 6000], ["2026-12-24", "2026-12-24T23:50", 0]], "2026-12-24T12:15+01:00", "2026-12-24T13:45+01:00", 0.855],
  // Zeitumstellung: Tage mit 23 und 25 Stunden
  ["2027-03-28T12:00", { len: 180, ...ALL_DAY, ...mit() }, ["2027-03-28"], [["2027-03-27", "2027-03-27T23:50", 6000]], "2027-03-28T13:00+02:00", "2027-03-28T16:00+02:00", 0.85],
  ["2027-10-31T12:00", { len: 180, ...ALL_DAY, ...mit(500, 2.35) }, ["2027-10-31"], [["2027-10-30", "2027-10-30T23:50", 2500]], "2027-10-31T10:00+01:00", "2027-10-31T13:00+01:00", 0.825],
];

describe("Günstigste Stunden mit Sonne", () => {
  it("sind dieselben wie in Home Assistant", () => {
    for (const [now, z, days, plans, start, end, share] of ERGEBNISSE) {
      const x = cheapIn(z, { days: tage(...days), suns: plans.map(plan) }, periodAt(z, T(now) - (z.end ? Math.min(z.len, 60) * 60_000 : 0)));
      expect({ now, start: x.start, end: x.end, sun: x.sun && Math.round(x.sun * 1000) / 1000 }).toEqual({ now, start: T(start), end: T(end), sun: share });
    }
  });
  it("rechnen den eigenen Strom zum Preis der Vergütung", () => {
    const sun = { watt: 1000, ct: -8 };
    // Nichts übrig: Börsenpreis. So viel übrig, wie das Gerät braucht: halb und halb
    expect([mixed(2000, 0, sun), mixed(2000, 1000, sun), mixed(2000, 3000, sun)]).toEqual([2000, 600, -100]);
    // Zahlt die Börse drauf, ist Netzstrom billiger als eigener
    expect(mixed(-500, 1000, { watt: 1000, ct: 2.35 })).toBe(-132);
  });
  it("nennen den Anteil Sonne, auch über halbe Stunden", () => {
    const p = { ab: 0, tag: T("2026-12-24T00:00") / 1000, uebrig: [...Array(10).fill(0), 1000, 3000] }, share = (a: string, b: string) => sunShare(p, 1000, T(`2026-12-24T${a}`), T(`2026-12-24T${b}`));
    expect([share("10:00", "11:00"), share("10:30", "11:30"), share("09:30", "10:30"), share("12:00", "14:00")]).toEqual([0.5, 0.625, 0.25, 0]);
    expect(sunShare(p, 1000, T("2026-12-20T10:00"), T("2026-12-20T11:00"))).toBe(0);
  });
});

const e = (id: string, state: string, attributes: Record<string, unknown> = {}) => ({ entity_id: id, state, attributes }) as unknown as HassEntity;
const s: HassEntities = { "switch.spueler": e("switch.spueler", "off", { friendly_name: "Spülmaschine" }) };
const cheap = (z: Partial<Cheap> = {}): Trigger => ({ k: "cheap", len: 120, ...ALL_DAY, ...mit(), ...z });
const model = (m: Partial<Model> = {}): Model => ({ alias: "x", triggers: [cheap()], conditions: [], actions: [{ k: "do", entity: "switch.spueler", service: "turn_on" }], ...m });
/** FNV-1a, nur um lange Texte zu vergleichen */
const print = (x: unknown) => [...JSON.stringify(x)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0, 0x811c9dc5);

describe("Ablauf zur günstigsten Zeit mit Sonne", () => {
  it("liest zurück, was er gespeichert hat", () => {
    const list = [model(), model({ triggers: [cheap({ len: 95, ...NIGHT, end: true, ...mit(300, 2.35) }), cheap({ sun: undefined })].map((t) => JSON.parse(JSON.stringify(t)) as Trigger) }), model({ triggers: [cheap(mit(11000, 0))] })];
    for (const m of list) expect(parse(JSON.parse(JSON.stringify(build(m, s))))).toEqual(m);
  });
  it("öffnet nichts, was jemand geändert hat", () => {
    const c = build(model(), s) as { triggers: { value_template: string; variables: { guenstig: string } }[] }, t = c.triggers[0];
    const mitText = (from: string, to: string, both = false) => ({ ...c, triggers: [{ ...t, value_template: t.value_template.replace(from, to), ...(both && { variables: { guenstig: t.variables.guenstig.replace(from, to) } }) }] });
    expect(parse(mitText("watt, eigen = 1000, -756", "watt, eigen = 2000, -756"))).toBeNull();
    expect(parse(mitText("watt, eigen = 1000, -756", "watt, eigen = 2000, -756", true))).toMatchObject({ triggers: [{ sun: { watt: 2000, ct: -7.56 } }] });
    expect(parse(mitText("(u + watt)", "watt", true))).toBeNull();
    expect(parse(mitText("sensor.jotunland_sonne", "sensor.meine_sonne", true))).toBeNull();
  });
  it("kennt die Abläufe, die schon gespeichert sind", () => {
    // Die Texte stehen Zeichen für Zeichen in der automations.yaml. Schlägt das hier fehl, muss readCheap() die alten weiter kennen
    const a: Cheap = { len: 120, ...ALL_DAY }, b: Cheap = { len: 95, ...NIGHT, end: true };
    expect([a, b, { ...a, ...mit() }, { ...b, ...mit() }].map((z) => print(cheapTrigger(z)))).toEqual([3015188811, 1770674447, 2174588627, 2232899999]);
    expect(print(cheapGuard(0))).toBe(877926028);
  });
  it("beschreibt sich verständlich", () => {
    expect(describeTrigger(cheap(), s)).toBe("Zur günstigsten Zeit mit Sonne (2 Std.)");
    expect(describeTrigger(cheap({ ...NIGHT, end: true }), s)).toBe("Nach der günstigsten Zeit mit Sonne (2 Std. zwischen 20:00 und 06:00 Uhr)");
    expect(suggestAlias(model(), s)).toBe("Spülmaschine einschalten · Zur günstigsten Zeit");
    expect([cheap(mit(0)), cheap(mit(NaN)), cheap({ len: 0 }), cheap()].map(missing)).toEqual(["Verbrauch eingeben", "Verbrauch eingeben", "Dauer wählen", ""]);
  });
  it("schaltet mit derselben Rechnung wieder aus", () => {
    const back = counterpart(model({ alias: "" }), s)!;
    expect(back.triggers).toEqual([cheap({ end: true })]);
    expect(counterpart(back, s)?.triggers).toEqual([cheap()]);
  });
  it("nennt den Start, solange er sich noch verschieben kann, voraussichtlich", () => {
    const x = { ...s, [PRICES]: e(PRICES, "", { tage: tage("2026-12-26", "2026-12-27") }), [SUN]: e(SUN, "", { fassungen: [plan(["2026-12-25", "2026-12-25T23:50", 6000]), plan(["2026-12-26", "2026-12-26T11:50", 6000])] }) };
    expect(nextStart(cheap(), x, T("2026-12-26T09:00"))).toBe("heute um 11:00 Uhr");
    expect(nextStart(cheap({ sun: undefined }), x, T("2026-12-26T06:00"))).toBe("heute um 07:00 Uhr");
    expect(nextStart(cheap(), x, T("2026-12-26T13:30"))).toMatch(/^voraussichtlich morgen um 1\d:\d\d Uhr$/);
    expect(nextStart(cheap({ sun: undefined }), x, T("2026-12-26T13:30"))).toMatch(/^morgen um \d\d:\d\d Uhr$/);
  });
});

/** Ein Tag mit Vorhersage: von 8 bis 16 Uhr Sonne, ab 10 Uhr bleibt etwas übrig */
const PV = [0, 0, 0, 0, 0, 0, 0, 0, 500, 1500, 2500, 3000, 3000, 2500, 1500, 500, 0, 0, 0, 0, 0, 0, 0, 0], LEFT = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1000, 2600, 2600, 2100, 1100, 100, 0, 0, 0, 0, 0, 0, 0, 0];
const day = T("2026-12-24T00:00");
const sonne = (more: Record<string, unknown> = {}): HassEntities => ({
  ...s, [SUN]: e(SUN, "15", { pv: { "2026-12-24": PV }, gelernt: { am: "2026-12-24" }, fassungen: [{ ab: day / 1000 - 90_000, tag: day / 1000 - 86_400, uebrig: Array(48).fill(9000) }, { ab: day / 1000 - 600, tag: day / 1000 - 86_400, uebrig: [...Array(24).fill(0), ...LEFT] }], ...more }),
});

describe("Sonnenvorhersage", () => {
  beforeEach(() => void vi.useFakeTimers({ now: T("2026-12-24T12:30") }));
  afterEach(() => void vi.useRealTimers());
  it("weiß, warum es keine gibt", () => {
    const states: [HassEntities, SunStatus][] = [[s, "paket"], [sonne({ pv: {}, fassungen: [], gelernt: null }), "lernt"], [sonne({ pv: {} }), "wetter"], [sonne({ pv: { "2026-12-23": PV } }), "wetter"], [sonne(), "da"]];
    expect(states.map(([x]) => sunStatusOf(x))).toEqual(states.map(([, y]) => y));
    // … und sagt es im Baukasten
    const known = (x: HassEntities) => ({ ...x, [PRICES]: e(PRICES, "", { tage: tage("2026-12-24") }) });
    for (const [x, y] of states) expect(hints(model(), known(x)).map((h) => h.text)).toEqual(y === "da" ? [] : [SUNLESS[y]]);
    expect(hints(model({ triggers: [cheap({ sun: undefined })] }), known(s))).toEqual([]);
  });
  it("sagt je Stunde, was kommt und was übrig bleibt", () => {
    const list = sunHours(sonne(), day);
    expect(list.map((h) => h.w)).toEqual(PV);
    // Es gilt die neueste Fassung, auch wenn sie von gestern ist
    expect(list.map((h) => h.left)).toEqual(LEFT);
    expect(sunHours(sonne(), day + 24 * H)).toEqual([]);
    expect(kwhFrom(list, "w")).toBeCloseTo(15);
    // Von der laufenden Stunde zählt der Rest
    expect(kwhFrom(list, "w", day + 12.5 * H)).toBeCloseTo(1.5 + 2.5 + 1.5 + 0.5);
    expect(kwhFrom(list, "left", day + 12.5 * H)).toBeCloseTo(1.3 + 2.1 + 1.1 + 0.1);
  });
  it("nennt die Zeit, in der Strom übrig ist", () => {
    const list = sunHours(sonne(), day), at = (h: number) => spareTime(list, day + h * H);
    // 100 W um 15 Uhr sind nicht der Rede wert
    expect(at(8)).toMatchObject({ start: day + 10 * H, end: day + 15 * H });
    expect(at(8)?.kwh).toBeCloseTo(9.4);
    expect(at(12.5)).toMatchObject({ start: day + 12.5 * H, end: day + 15 * H });
    expect([at(14.9), at(18), spareTime([], day)]).toEqual([undefined, undefined, undefined]);
  });
});

const row = (start: number, x: Partial<Bucket>, d = H): Bucket => ({ start, end: start + d, ...x });

describe("Was wirklich kam", () => {
  it("fasst feinere Werte zu Stunden zusammen", () => {
    const m5 = 300_000, list = [row(day, { pv: 0 }, m5), row(day + m5, { pv: 600 }, m5), row(day + 2 * m5, {}, m5), row(day + H, { pv: 900 }, m5)];
    expect(hourly(list)).toMatchObject([{ start: day, end: day + 2 * m5, w: 300 }, { start: day + H, end: day + H + m5, w: 900 }]);
    expect(hourly([])).toEqual([]);
  });
  it("ergänzt den Rest des Tages mit der Erwartung", () => {
    const list = sunHours(sonne(), day), made = PV.slice(0, 13).map((w, i) => row(day + i * H, { pv: w * 2 }));
    expect(wholeDayKwh(list, [], day)).toBeCloseTo(15);
    // Bis 12 Uhr kam doppelt so viel, von 12 bis 12:30 Uhr auch
    expect(wholeDayKwh(list, made, day + 12.5 * H)).toBeCloseTo(2 * (0.5 + 1.5 + 2.5 + 3 + 1.5) + 1.5 + 2.5 + 1.5 + 0.5);
    // Fehlt ein Messwert, zählt für die Stunde, was erwartet war
    expect(wholeDayKwh(list, made.slice(0, 11), day + 12 * H)).toBeCloseTo(2 * (0.5 + 1.5 + 2.5) + 3 + 3 + 2.5 + 1.5 + 0.5);
  });
  it("vergleicht die letzten Tage mit dem, was am Abend davor erwartet war", () => {
    const of = (d: string, f = 1, skip = 0) => PV.map((w, i) => row(T(`${d}T00:00`) + i * H, { pv: i >= 9 && i < 9 + skip ? undefined : w * f }));
    const list = [...of("2026-12-20"), ...of("2026-12-21", 0.5), ...of("2026-12-22", 1, 2), ...of("2026-12-23", 2), ...of("2026-12-24")];
    expect(compareDays({ "2026-12-21": 12, "2026-12-22": 12, "2026-12-23": 20, "2026-12-24": 15 }, list, day)).toEqual([
      { day: T("2026-12-23T00:00"), expected: 20, made: 30 },
      // Am 22. fehlen zwei Stunden, für den 20. gab es noch keine Vorhersage
      { day: T("2026-12-21T00:00"), expected: 12, made: 7.5 },
    ]);
    // Der Tag der Zeitumstellung hat 23 Stunden
    const summer = Array.from({ length: 23 }, (_, i) => row(T("2027-03-28T00:00") + i * H, { pv: 1000 }));
    expect(compareDays({ "2027-03-28": 20 }, summer, T("2027-03-29T00:00"))).toEqual([{ day: T("2027-03-28T00:00"), expected: 20, made: 23 }]);
  });
  it("erkennt Sonnenstrom, den Haus und Batterie nicht brauchten", () => {
    const w = (x: Partial<Bucket>) => spareOf(row(day, x));
    // Einspeisung; geladen wird die Batterie zuerst
    expect([w({ pv: 3000, grid: -2000 }), w({ pv: 5000, battery: -3000, grid: -1000 }), w({ pv: 3000, battery: -2000, grid: 0 })]).toEqual([2000, 1000, 0]);
    // Auto und Warmwasser nehmen nur, was übrig ist
    expect([w({ pv: 4000, wallbox: 2500, grid: 0 }), w({ pv: 4000, thor: 1500, grid: -500 }), w({ pv: 4000, wallbox: 11000, grid: 8000 })]).toEqual([2500, 2000, 3000]);
    // Aus Netz oder Batterie ist nichts übrig
    expect([w({ pv: 0, wallbox: 11000, grid: 11500 }), w({ pv: 0, wallbox: 3000, battery: 3400, grid: 0 }), w({ pv: 1000, battery: 2000, grid: -2500 }), w({})]).toEqual([0, 0, 500, 0]);
  });
});

describe("Rückblick mit Sonne", () => {
  const from = T("2026-12-21T00:00"), to = T("2026-12-24T12:30");
  const hours = Array.from({ length: 84 }, (_, i) => row(from + i * H, { pv: 9000, grid: i < 24 ? 1000 : -LEFT[i % 24] }));
  const live = [{ ab: T("2026-12-23T20:50") / 1000, tag: T("2026-12-23T00:00") / 1000, uebrig: Array(48).fill(7) }, { ab: T("2026-12-24T11:50") / 1000, tag: day / 1000, uebrig: Array(48).fill(9) }];
  it("nimmt für jeden Tag, was damals übrig war, und seit es Vorhersagen gibt, die", () => {
    const plans = pastPlans(hours, from, to, live);
    expect(plans.map((p) => p.ab)).toEqual([from, from + 24 * H, from + 48 * H].map((t) => t / 1000).concat(live.map((p) => p.ab)));
    expect(plans[0].uebrig).toEqual([...Array(24).fill(0), ...LEFT]);
    // Was heute noch kommt, weiß die neueste Vorhersage
    expect(plans[2].uebrig).toEqual([...LEFT, ...LEFT.map((w, i) => (i < 12 ? w : 9))]);
    // Ohne echte Vorhersage gibt es für den Rest von heute nichts
    const alone = pastPlans(hours, from, to, []);
    expect(alone).toHaveLength(4);
    expect(alone[3].uebrig.slice(0, 24)).toEqual(LEFT.map((w, i) => (i < 12 ? w : 0)));
  });
  it("legt die Läufe in die Sonne", () => {
    const o: Outlook = { days: tage("2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"), suns: pastPlans(hours, from, to, []) }, at = (t: Trigger) => simulate(model({ triggers: [t] }), {}, from, to, o).map((x) => new Date(x.t).getHours());
    expect(at(cheap(mit(100)))[0]).toBe(at(cheap({ sun: undefined }))[0]);
    expect(at(cheap(mit(100))).slice(1, 3)).toEqual([11, 11]);
    expect(at(cheap({ sun: undefined })).slice(1, 3)).not.toEqual([11, 11]);
  });
});

describe("Strompreis mit Sonne", () => {
  const tariffs: Tariff[] = [{ ab: "", art: "boerse", ct: 17, einspeisung: 8 }];
  it("setzt für eigenen Strom die Vergütung an", () => {
    expect(ownPrice(tariffs, day)).toEqual({ ct: 8, known: true, spot: -7.56 });
    // Mit Mehrwertsteuer und Aufschlag kommt genau sie wieder heraus
    expect(priceOf(tariffs[0], ownPrice(tariffs, day).spot)).toBeCloseTo(8, 1);
    // Fehlt sie im Tarif oder der ganze Tarif, zählen übliche Werte
    expect(ownPrice([{ ab: "", art: "boerse", ct: 20 }], day)).toEqual({ ct: 8, known: false, spot: -10.08 });
    expect(ownPrice([], day)).toEqual({ ct: 8, known: false, spot: -7.56 });
    expect(ownPrice([{ ab: "", art: "fest", ct: 30, einspeisung: 12 }], day)).toEqual({ ct: 12, known: true, spot: -4.2 });
  });
  it("zeigt, was die Zeit mit eigenem Strom kostet", () => {
    const list = [{ start: day, end: day + H, ct: 10 }, { start: day + H, end: day + 2 * H, ct: 10 }], p = { ab: 0, tag: day / 1000, uebrig: [0, 1e12] };
    expect(totals(sunny(list, mit().sun, () => p), tariffs).map((x) => Math.round(x.ct * 10) / 10)).toEqual([28.9, 8]);
    expect(sunny(list, mit().sun, () => undefined)).toEqual(list);
  });
  it("vergleicht jetzt, heute und morgen", () => {
    const o: Outlook = { days: tage("2026-12-26", "2026-12-27"), suns: [plan(["2026-12-26", "2026-12-26T05:50", 6000])] }, now = T("2026-12-26T06:30");
    const [jetzt, heute, morgen] = slotsOf(120, o, tariffs, now, mit().sun);
    expect(jetzt).toMatchObject({ name: "Jetzt", start: now, sun: 0 });
    // Allein nach dem Preis wäre 7 Uhr die beste Zeit
    expect(new Date(slotsOf(120, { ...o, suns: [] }, tariffs, now)[1].start).getHours()).toBe(7);
    expect([heute, morgen].map((x) => x.name)).toEqual(["Heute", "Morgen"]);
    expect(heute.start).toBe(T("2026-12-26T11:00"));
    expect(heute.sun).toBeGreaterThan(0.8);
    expect(heute.ct).toBeLessThan(jetzt.ct);
    expect(morgen.sun).toBeGreaterThan(0.8);
    // Für jetzt gilt die neueste Vorhersage, für den laufenden Zeitraum die von seinem Beginn
    const [here] = slotsOf(120, { ...o, suns: [plan(["2026-12-25", "2026-12-25T23:50", 0]), ...o.suns] }, tariffs, T("2026-12-26T12:00"), mit().sun);
    expect(here.sun).toBeGreaterThan(0.8);
  });
});

describe("Einrichtung der Sonnenvorhersage", () => {
  const states = Object.fromEntries([
    e("weather.dwd", "sunny", { friendly_name: "Nur Tage", supported_features: 1 }), e("weather.alt", "sunny", { friendly_name: "Ohne Vorhersage" }),
    e("weather.balkon", "sunny", { friendly_name: "Balkon", supported_features: 7 }), e("weather.forecast_home", "sunny", { friendly_name: "Forecast Home", supported_features: 3 }),
    e("switch.spueler", "off", { friendly_name: "Spülmaschine" }),
  ].map((x) => [x.entity_id, x]));
  const infos = buildInfos(states, Object.fromEntries(Object.keys(states).map((id) => [id, { entity_id: id, platform: "mqtt" }])) as unknown as Parameters<typeof buildInfos>[1], {});
  it("nimmt nur einen Wetterdienst mit Stundenwerten", () => {
    expect(candidatesFor("weather.forecast", infos).map((c) => c.id)).toEqual(["weather.forecast_home", "weather.balkon"]);
  });
  it("steht nur im Paket, wenn alles dafür da ist", () => {
    const all = { "energy.pv_power": "sensor.pv", "energy.grid": "sensor.netz", "weather.forecast": "weather.forecast_home" };
    const { yaml } = renderPackage(all);
    expect(yaml).toContain("name: Jotunland Sonne");
    expect(yaml).toContain("wetter: weather.forecast_home");
    expect(yaml).not.toContain("wetter: weather.anpassen_wetter");
    for (const slot of Object.keys(all)) expect(renderPackage({ ...all, [slot]: undefined }).yaml).not.toContain("jotunland_sonne");
  });
  it("rechnet in den Vorlagen mit, wenn es eine Vorhersage gibt", () => {
    const list = RECIPES.flatMap((g) => g.list).filter((r) => r.model.triggers?.some((t) => t.k === "cheap"));
    const suns = (sun?: Cheap["sun"]) => list.map((r) => modelOf(r, infos, sun).triggers.map((t) => t.k === "cheap" && t.sun)[0]);
    expect(suns()).toEqual(list.map(() => undefined));
    // Das Auto lädt mit Sonne über den Lademodus „PV-Überschuss“
    expect(Object.fromEntries(list.map((r, i) => [r.title, suns(mit().sun)[i]]))).toEqual({ "Zur günstigsten Zeit einschalten": mit().sun, "Strom ist günstig": mit().sun, "Auto günstig laden": undefined });
  });
});

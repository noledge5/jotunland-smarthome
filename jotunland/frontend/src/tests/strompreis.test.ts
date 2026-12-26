import { describe, expect, it } from "vitest";
import type { HassEntity } from "home-assistant-js-websocket";
import type { Bucket } from "../energy";
import { resolveMapping, EMPTY_CONFIG } from "../config";
import { buildInfos } from "../discovery";
import { cents, fmtCent, fmtEuro, fmtTick, fmtUnit } from "../format";
import { cheapIn, type PriceDays } from "../cheap";
import { costGroups, costsOf, levelOf, meanPrice, parseTariffs, priceOf, pricesOf, slotsOf, sumCosts, surchargeOf, tariffAt, totals, type Price, type Tariff } from "../price";

const H = 3_600_000;
const T0 = new Date(2026, 11, 24).getTime();
const boerse = (ct: number, more: Partial<Tariff> = {}): Tariff => ({ ab: "", art: "boerse", ct, ...more });
/** Eine Stunde; Netz ergibt sich aus Haus − PV − Batterie */
const hour = (i: number, x: { pv?: number; house?: number; battery?: number; thor?: number; soc?: number; price?: number }): Bucket => {
  const { pv = 0, house = 0, battery = 0, thor = 0, ...rest } = x;
  return { start: T0 + i * H, end: T0 + (i + 1) * H, pv, battery, thor, consumption: house + thor, grid: house + thor - pv - battery, ...rest };
};

describe("Stromtarif", () => {
  it("rechnet Mehrwertsteuer und Aufschlag auf den Börsenpreis", () => {
    expect(priceOf(boerse(15), 10)).toBeCloseTo(26.9);
    expect(priceOf(boerse(15), -5)).toBeCloseTo(9.05); // zu viel Sonne: die Börse zahlt drauf
    expect(priceOf(boerse(15))).toBeUndefined();
    expect(priceOf({ ab: "", art: "fest", ct: 32 })).toBe(32);
    expect(priceOf(undefined, 10)).toBeUndefined();
  });
  it("findet den Aufschlag aus dem Gesamtpreis, den die App des Anbieters zeigt", () => {
    expect(surchargeOf(26.9, 10)).toBe(15);
    expect(priceOf(boerse(surchargeOf(31.4, 8.123)), 8.123)).toBeCloseTo(31.4, 1);
  });
  it("nimmt den Tarif, der an dem Tag galt", () => {
    const list = parseTariffs([{ ab: "2027-01-01", art: "boerse", ct: 13 }, { ab: "", art: "boerse", ct: 15 }]);
    expect(tariffAt(list, T0)?.ct).toBe(15);
    expect(tariffAt(list, new Date(2026, 11, 31, 23, 59).getTime())?.ct).toBe(15);
    expect(tariffAt(list, new Date(2027, 0, 1).getTime())?.ct).toBe(13);
    expect(tariffAt([], T0)).toBeUndefined();
  });
  it("liest nur Gültiges und lässt den ältesten schon immer gelten", () => {
    expect(parseTariffs(null)).toEqual([]);
    expect(parseTariffs([null, { art: "boerse" }, { art: "x", ct: 3 }, { art: "fest", ct: NaN }])).toEqual([]);
    expect(parseTariffs([{ ab: "2026-05-01", art: "fest", ct: 30, einspeisung: 0 }])).toEqual([{ ab: "", art: "fest", ct: 30 }]);
    // zweimal derselbe Tag: der letzte Eintrag gilt
    expect(parseTariffs([{ ab: "", art: "fest", ct: 30 }, { ab: "2027-01-01", art: "fest", ct: 31 }, { ab: "2027-01-01", art: "fest", ct: 29, einspeisung: 8 }])).toEqual([{ ab: "", art: "fest", ct: 30 }, { ab: "2027-01-01", art: "fest", ct: 29, einspeisung: 8 }]);
  });
});

describe("Stromkosten", () => {
  it("bezahlt Netzstrom zum Preis der Stunde", () => {
    const s = sumCosts(costsOf([hour(0, { house: 1000, price: 10 }), hour(1, { house: 2000, price: 20 })], [boerse(15)]));
    expect(s.paid).toBeCloseTo(0.269 + 2 * 0.388);
    expect(s.kwh).toBeCloseTo(3);
    expect(s.avg).toBeCloseTo((0.269 + 0.776) / 0.03);
    expect(s.mean).toBeCloseTo((26.9 + 38.8) / 2);
    expect(s).toMatchObject({ saved: 0, earned: 0, missing: 0 });
  });
  it("zählt Sonne im Haus als gespart und Eingespeistes als Vergütung", () => {
    const s = sumCosts(costsOf([hour(0, { pv: 3000, house: 1000, price: 10 })], [boerse(15, { einspeisung: 8 })]));
    expect(s.sun).toBeCloseTo(0.269);
    expect(s.earned).toBeCloseTo(0.16);
    expect(s.fed).toBeCloseTo(2);
    expect(s.paid).toBe(0);
  });
  it("zeigt nach dem günstigen Laden keinen Verlust: Der Strom steckt noch in der Batterie", () => {
    // nachts 8 kWh aus dem Netz geladen, abends 7 kWh gebraucht
    const night = [0, 1, 2, 3].map((i) => hour(i, { house: 500, battery: -2000, soc: 10 + 20 * (i + 1), price: 5 }));
    const morning = costsOf([hour(-1, { house: 500, soc: 10, price: 5 }), ...night], [boerse(15)]);
    const cheap = 5 * 1.19 + 15, dear = 20 * 1.19 + 15;
    expect(morning.at(-1)!.stored).toBeCloseTo((8 * cheap) / 100);
    expect(sumCosts(morning)).toMatchObject({ saved: 0 });
    expect(sumCosts(morning).paid).toBeCloseTo((10.5 * cheap) / 100);
    const evening = [0, 1, 2, 3].map((i) => hour(17 + i, { house: 1750, battery: 1750, soc: 90 - 20 * (i + 1), price: 20 }));
    const all = costsOf([hour(-1, { house: 500, soc: 10, price: 5 }), ...night, ...evening], [boerse(15)]);
    // von 90 auf 10 %: acht Neuntel der Ladung sind verbraucht, der Rest bleibt liegen
    expect(all.at(-1)!.stored).toBeCloseTo((8 * cheap) / 100 / 9);
    expect(sumCosts(all).battery).toBeCloseTo((7 * dear) / 100 - ((8 * cheap) / 100) * (8 / 9));
  });
  it("geht auf: gespart = was derselbe Strom aus dem Netz gekostet hätte − bezahlt + was noch in der Batterie steckt", () => {
    let soc = 50, x = 7;
    const rnd = () => (x = (x * 16807) % 2147483647) / 2147483647;
    const list = Array.from({ length: 400 }, (_, i) => {
      const battery = soc < 15 ? -3000 * rnd() : soc > 95 ? 3000 * rnd() : 6000 * rnd() - 3000;
      soc = Math.max(5, Math.min(100, soc - battery / 100));
      return hour(i, { pv: Math.max(0, 9000 * rnd() - 4000), house: 200 + 3000 * rnd(), battery, soc, price: 25 * rnd() - 3 });
    });
    const costs = costsOf(list, [boerse(14)]);
    const instead = list.reduce((a, b, i) => a + ((b.consumption! / 1000) * costs[i].price!) / 100, 0);
    const s = sumCosts(costs);
    expect(s.saved).toBeCloseTo(instead - s.paid + costs.at(-1)!.stored, 6);
    expect(s.saved).toBeGreaterThan(10);
  });
  it("rechnet Warmwasser vom AC THOR nicht als Ersparnis – sonst heizt der Kessel", () => {
    const s = sumCosts(costsOf([hour(0, { pv: 4000, house: 1000, thor: 3000, price: 10 })], [boerse(15)]));
    expect(s.sun).toBeCloseTo(0.269);
    // von Hand mit Netzstrom geheizt: bezahlt, aber nichts gespart
    expect(sumCosts(costsOf([hour(0, { house: 500, thor: 3000, price: 10 })], [boerse(15)]))).toMatchObject({ saved: 0, kwh: 3.5 });
  });
  it("überbrückt kurze Lücken im Börsenpreis und erfindet für lange keinen", () => {
    const list = [hour(0, { house: 1000, price: 10 }), ...[1, 2, 3, 4, 5].map((i) => hour(i, { house: 1000 }))];
    const s = sumCosts(costsOf(list, [boerse(15)]));
    expect(s.missing).toBe(2);
    expect(s.kwh).toBeCloseTo(4);
    expect(s.paid).toBeCloseTo(4 * 0.269);
    // Ein fester Preis braucht keinen Börsenpreis
    expect(sumCosts(costsOf(list, [{ ab: "", art: "fest", ct: 30 }]))).toMatchObject({ missing: 0, kwh: 6 });
  });
  it("wechselt den Tarif um Mitternacht", () => {
    const list = [hour(23, { house: 1000, price: 10 }), hour(24, { house: 1000, price: 10 })];
    expect(costsOf(list, parseTariffs([boerse(15), boerse(12, { ab: "2026-12-25" })])).map((c) => Math.round(c.price! * 10) / 10)).toEqual([26.9, 23.9]);
  });
  it("kommt ohne Ladestand aus: geladener Netzstrom zählt dann sofort", () => {
    const s = sumCosts(costsOf([hour(0, { house: 500, battery: -2000, price: 5 }), hour(1, { house: 500, price: 5 })], [boerse(15)]));
    expect(s.battery).toBeCloseTo((-2 * 20.95) / 100);
  });
  it("teilt den Tag in Stunden, auch bei der Zeitumstellung", () => {
    const day = (m: number, d: number) => costGroups([], new Date(2026, m, d).getTime(), new Date(2026, m, d + 1).getTime(), "stunde").length;
    expect([day(2, 29), day(9, 25), day(11, 24)]).toEqual([23, 25, 24]);
    const week = costGroups(costsOf([hour(5, { house: 1000, price: 10 }), hour(30, { house: 1000, price: 10 })], [boerse(15)]), T0, T0 + 48 * H, "tag");
    expect(week.map((g) => Math.round(g.sums.paid * 1000))).toEqual([269, 269]);
  });
});

describe("Preise von heute und morgen", () => {
  /** Viertelstunden mit dem Preis je Stunde */
  const day = (cts: number[]): Price[] => cts.flatMap((ct, h) => [0, 1, 2, 3].map((q) => ({ start: T0 + (h + q / 4) * H, end: T0 + (h + (q + 1) / 4) * H, ct })));
  const list = day([30, 28, 22, 20, 21, 29, 35, 40, 38, 30, 27, 24]);
  /** Dieselben als ganze Tage, wie das Paket sie kennt */
  const known = (...cts: number[][]): PriceDays => Object.fromEntries(cts.map((c, i) => [`2026-12-${24 + i}`, { seit: 0, preise: Array.from({ length: 96 }, (_, q) => (c[Math.floor(q / 4)] ?? c[c.length - 1]) * 100) }]));
  const HEUTE = [30, 28, 22, 20, 21, 29, 35, 40, 38, 30, 27, 24, 26, 30, 32, 34, 38, 41, 40, 36, 33, 31, 30, 29], MORGEN = [25, 18, 17, 24, 30];
  const say = (len: number, at: number, days = known(HEUTE), tariffs: Tariff[] = []) => slotsOf(len, { days, suns: [] }, tariffs, T0 + at * H).map((x) => [x.name, (x.start - T0) / H, (x.end - T0) / H, x.ct]);
  it("findet die günstigsten Stunden am Stück: jetzt, heute noch und morgen", () => {
    expect(say(120, 0)).toEqual([["Jetzt", 0, 2, 29], ["Heute", 3, 5, 20.5]]);
    // vorbei ist vorbei
    expect(say(120, 6)).toEqual([["Jetzt", 6, 8, 37.5], ["Heute", 11, 13, 25]]);
    expect(say(120, 20, known(HEUTE, MORGEN))).toEqual([["Jetzt", 20, 22, 32], ["Heute", 22, 24, 29.5], ["Morgen", 25, 27, 17.5]]);
    // Heute reicht es nicht mehr, jetzt anfangen geht über Mitternacht
    expect(say(120, 23, known(HEUTE, MORGEN))).toEqual([["Jetzt", 23, 25, 27], ["Morgen", 25, 27, 17.5]]);
  });
  it("schickt niemanden warten, wenn es nichts bringt", () => {
    expect(say(60, 3)).toEqual([["Jetzt", 3, 4, 20]]);
    expect(say(180, 5, known([30]))).toEqual([["Jetzt", 5, 8, 30]]);
    // Ein halber Zehntelcent zählt nicht
    expect(say(60, 5, known([30, 30, 30, 30, 30, 30, 29.95]))).toEqual([["Jetzt", 5, 6, 30]]);
  });
  it("rechnet nicht über das Ende der bekannten Preise hinaus", () => {
    expect(say(180, 22)).toEqual([]);
    expect(say(60, 12, {})).toEqual([]);
    expect(meanPrice(list, T0 + 11 * H, T0 + 12.5 * H)).toBeUndefined();
    expect(meanPrice(list, T0 + 0.5 * H, T0 + 1.5 * H)).toBeCloseTo(29);
  });
  it("zeigt dieselben Stunden, die der Ablauf nimmt, und den Preis nach Tarif", () => {
    const [, heute, morgen] = slotsOf(120, { days: known(HEUTE, MORGEN), suns: [] }, [boerse(15)], T0), z = { len: 120, from: "00:00", to: "00:00" };
    expect(heute.start).toBe(cheapIn(z, { days: known(HEUTE), suns: [] }, T0).start);
    expect(morgen.start).toBe(cheapIn(z, { days: known(HEUTE, MORGEN), suns: [] }, T0 + 24 * H).start);
    expect(heute.ct).toBeCloseTo(20.5 * 1.19 + 15);
  });
  it("liest einen Tag aus dem Paket, auch wenn er 23 Stunden hat", () => {
    const t = new Date(2027, 2, 28).getTime(), short = pricesOf({ "2027-03-28": { seit: 0, preise: Array(92).fill(1234) } }, t);
    expect(short).toHaveLength(92);
    expect(short[0]).toEqual({ start: t, end: t + H / 4, ct: 12.34 });
    expect(short[91].end).toBe(new Date(2027, 2, 29).getTime());
    expect(pricesOf({}, t)).toEqual([]);
  });
  it("ordnet den Preis in den Tag ein", () => {
    expect([20, 30, 40].map((ct) => levelOf(list, ct))).toEqual(["günstig", "normal", "teuer"]);
    expect(levelOf(day(Array(24).fill(30)), 30)).toBeUndefined();
    expect(levelOf([], 30)).toBeUndefined();
  });
  it("macht aus Börsenpreisen, was die kWh wirklich kostet", () => {
    expect(totals([{ start: T0, end: T0 + H, ct: 10 }], [boerse(15)])[0].ct).toBeCloseTo(26.9);
    expect(totals(list, [])).toBe(list);
  });
});

describe("Preissensor", () => {
  const e = (id: string, name: string, unit = "EUR/kWh", state = "0.0843") => ({ entity_id: `sensor.${id}`, state, attributes: { friendly_name: name, unit_of_measurement: unit } }) as unknown as HassEntity;
  const find = (...list: HassEntity[]) => resolveMapping(EMPTY_CONFIG, {}, buildInfos(Object.fromEntries(list.map((x) => [x.entity_id, x])), {}, {})).mapping["energy.price"];
  it("nimmt unter den Sensoren von Nord Pool den aktuellen Preis", () => {
    const all = [
      e("nord_pool_ger_hochster_preis", "Nord Pool GER Höchster Preis"), e("nord_pool_ger_nachster_preis", "Nord Pool GER Nächster Preis"), e("nord_pool_ger_niedrigster_preis", "Nord Pool GER Niedrigster Preis"),
      e("nord_pool_ger_vorheriger_preis", "Nord Pool GER Vorheriger Preis"), e("nord_pool_ger_tagesdurchschnitt", "Nord Pool GER Tagesdurchschnitt"), e("nord_pool_ger_aktueller_preis", "Nord Pool GER Aktueller Preis"),
    ];
    expect(find(...all)).toBe("sensor.nord_pool_ger_aktueller_preis");
    expect(find(...all.slice(0, 5))).toBeUndefined();
    expect(find(e("nord_pool_ger_current_price", "Nord Pool GER Current price"), e("nord_pool_ger_next_price", "Nord Pool GER Next price"))).toBe("sensor.nord_pool_ger_current_price");
  });
  it("lässt sich nicht von der Einspeisevergütung täuschen", () => {
    expect(find(e("einspeiseverguetung", "Preis Einspeisevergütung", "ct/kWh"))).toBeUndefined();
  });
  it("versteht jede Einheit", () => {
    expect(cents(e("a", "a"))).toBeCloseTo(8.43);
    expect(cents(e("a", "a", "ct/kWh", "8.43"))).toBeCloseTo(8.43);
    expect(cents(e("a", "a", "EUR/MWh", "84.3"))).toBeCloseTo(8.43);
    expect(cents(e("a", "a", "EUR/kWh", "unavailable"))).toBeUndefined();
    expect([fmtEuro(2.984), fmtEuro(-0.004), fmtEuro(1234.5), fmtEuro(undefined), fmtCent(24.06)]).toEqual(["2,98 €", "0,00 €", "1.235 €", "–", "24,1 ct"]);
  });
  it("zeigt Preise in Euro genau genug, alles andere wie bisher", () => {
    expect([fmtUnit(0.1163, "EUR/kWh"), fmtUnit(11.63, "ct/kWh"), fmtUnit(21.46, "°C"), fmtUnit(5, "%"), fmtUnit(3)]).toEqual(["0,116 EUR/kWh", "11,6 ct/kWh", "21,5 °C", "5 %", "3"]);
  });
  it("beschriftet Achsen so genau wie nötig", () => {
    expect([0, 20, 2.5, 0.25, 0.1 + 0.2, 0.025].map(fmtTick)).toEqual(["0", "20", "2,5", "0,25", "0,3", "0,025"]);
  });
});

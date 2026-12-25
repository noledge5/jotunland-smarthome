import { describe, expect, it } from "vitest";
import type { HassEntities, HassEntity } from "home-assistant-js-websocket";
import { build, CHARGE_MODE, counterpart, describeStop, describeTrigger, missing, parse, previewText, suggestAlias, type Model, type Trigger } from "../automation";
import { cheapGuard, cheapIn, isCheapGuard, nextCheap, pastDays, periodAt, PRICES, spanOf, type Cheap, type PriceDays } from "../cheap";
import { resultOf } from "../components/Runs";
import { liveLines, nextStart } from "../live";
import { hints, simulate } from "../simulate";

const T = (text: string) => new Date(text).getTime();
/** Ausgedachte Preise eines Tages. Dieselben hat Home Assistant für ERGEBNISSE bekommen. */
function preise(day: string): number[] {
  const a = new Date(`${day}T00:00`), n = Math.round((new Date(a.getFullYear(), a.getMonth(), a.getDate() + 1).getTime() - a.getTime()) / 900_000);
  return Array.from({ length: n }, (_, i) => Math.round(900 + 500 * Math.sin(i / 9 + a.getDate()) + 220 * Math.cos(i / 3.3)));
}
/** „2026-12-25 ab 2026-12-24T13:03“: erst ab da bekannt */
const tage = (...list: string[]): PriceDays =>
  Object.fromEntries(list.map((x) => {
    const [day, seit] = x.split(" ab ");
    return [day, { seit: T(seit ?? `${day}T00:00`) / 1000 - (seit ? 0 : 39_600), preise: preise(day) }];
  }));
const ALL_DAY = { from: "00:00", to: "00:00" }, NIGHT = { from: "20:00", to: "06:00" };

/** Moment, Auslöser, bekannte Tage → Beginn und Ende, ausgerechnet von Home Assistant 2026.2 mit der Vorlage aus cheapTrigger() */
const ERGEBNISSE: [string, Cheap, string[], string, string][] = [
  ["2026-12-24T09:00", { len: 120, ...ALL_DAY }, ["2026-12-24"], "2026-12-24T12:00+01:00", "2026-12-24T14:00+01:00"],
  // Über Mitternacht: abends, nachts und nachmittags zählt derselbe Zeitraum
  ["2026-12-24T22:10", { len: 180, ...NIGHT }, ["2026-12-24", "2026-12-25"], "2026-12-24T22:15+01:00", "2026-12-25T01:15+01:00"],
  ["2026-12-25T03:00", { len: 180, ...NIGHT }, ["2026-12-24", "2026-12-25"], "2026-12-24T22:15+01:00", "2026-12-25T01:15+01:00"],
  ["2026-12-25T14:00", { len: 60, ...NIGHT }, ["2026-12-24", "2026-12-25"], "2026-12-24T23:00+01:00", "2026-12-25T00:00+01:00"],
  ["2026-12-24T07:00", { len: 50, from: "06:20", to: "09:10" }, ["2026-12-24"], "2026-12-24T08:00+01:00", "2026-12-24T08:50+01:00"],
  // Morgen steht noch nicht fest: so spät wie möglich. Danach zählt, was noch vor ihm liegt
  ["2026-12-24T11:00", { len: 240, from: "10:00", to: "08:00" }, ["2026-12-24"], "2026-12-25T04:00+01:00", "2026-12-25T08:00+01:00"],
  ["2026-12-24T18:00", { len: 240, from: "10:00", to: "08:00" }, ["2026-12-24", "2026-12-25 ab 2026-12-24T13:03"], "2026-12-24T13:15+01:00", "2026-12-24T17:15+01:00"],
  ["2026-12-24T20:00", { len: 120, ...ALL_DAY }, ["2026-12-24 ab 2026-12-24T15:07"], "2026-12-24T15:15+01:00", "2026-12-24T17:15+01:00"],
  // Das Ende fällt auf den Beginn des nächsten Zeitraums
  ["2026-12-25T00:00", { len: 360, from: "18:00", to: "00:00", end: true }, ["2026-12-24", "2026-12-25"], "2026-12-24T18:00+01:00", "2026-12-25T00:00+01:00"],
  ["2026-12-25T00:30", { len: 90, ...ALL_DAY, end: true }, ["2026-12-24", "2026-12-25"], "2026-12-24T12:15+01:00", "2026-12-24T13:45+01:00"],
  // Zeitumstellung: Tage mit 23 und 25 Stunden
  ["2027-03-28T12:00", { len: 180, ...ALL_DAY }, ["2027-03-28"], "2027-03-28T17:45+02:00", "2027-03-28T20:45+02:00"],
  ["2027-03-28T05:00", { len: 60, from: "02:30", to: "07:00" }, ["2027-03-28"], "2027-03-28T03:30+02:00", "2027-03-28T04:30+02:00"],
  ["2027-10-31T12:00", { len: 180, ...ALL_DAY }, ["2027-10-31"], "2027-10-31T10:00+01:00", "2027-10-31T13:00+01:00"],
  ["2027-10-31T04:00", { len: 45, from: "22:00", to: "05:00" }, ["2027-10-30", "2027-10-31"], "2027-10-30T23:15+02:00", "2027-10-31T00:00+02:00"],
];

describe("Günstigste Stunden", () => {
  it("sind dieselben wie in Home Assistant", () => {
    for (const [now, z, days, start, end] of ERGEBNISSE) {
      const x = cheapIn(z, tage(...days), periodAt(z, T(now) - (z.end ? Math.min(z.len, 60) * 60_000 : 0)));
      expect({ now, start: x.start, end: x.end }).toEqual({ now, start: T(start), end: T(end) });
    }
  });
  it("fangen früher an, wenn Warten fast nichts bringt", () => {
    const flat = (cts: number[]): PriceDays => ({ "2026-12-24": { seit: 0, preise: Array.from({ length: 96 }, (_, i) => cts[Math.floor(i / 32)]) } });
    const at = (cts: number[]) => new Date(cheapIn({ len: 60, ...ALL_DAY }, flat(cts), T("2026-12-24T00:00")).start).getHours();
    expect([at([900, 900, 900]), at([900, 891, 890]), at([900, 889, 885]), at([900, 895, 700])]).toEqual([0, 0, 8, 16]);
  });
  it("kommen je Zeitraum einmal: danach erst wieder im nächsten", () => {
    const days = tage("2026-12-24", "2026-12-25"), z: Cheap = { len: 120, ...ALL_DAY };
    const next = (now: string, x = z) => new Date(nextCheap(x, days, T(now)).start).toISOString();
    const today = next("2026-12-24T09:00"), tomorrow = next("2026-12-24T12:00");
    expect(today).toBe("2026-12-24T11:00:00.000Z");
    expect(tomorrow > today).toBe(true);
    // Beim Ende zählt es erst, wenn sie vorbei sind
    expect(next("2026-12-24T13:00", { ...z, end: true })).toBe(today);
    expect(next("2026-12-24T14:00", { ...z, end: true })).toBe(tomorrow);
    // Ohne Preise bleibt ct weg
    expect(nextCheap(z, tage("2026-12-24"), T("2026-12-24T20:00"))).toMatchObject({ from: T("2026-12-25T00:00"), start: T("2026-12-25T22:00") });
    expect(nextCheap(z, tage("2026-12-24"), T("2026-12-24T20:00")).ct).toBeUndefined();
  });
  it("misst den Zeitraum über Mitternacht", () => {
    expect([spanOf(NIGHT), spanOf(ALL_DAY), spanOf({ from: "06:00", to: "06:00" }), spanOf({ from: "08:00", to: "09:30" })]).toEqual([600, 1440, 1440, 90]);
  });
});

const e = (id: string, state: string, attributes: Record<string, unknown> = {}) => ({ entity_id: id, state, attributes }) as unknown as HassEntity;
const s: HassEntities = Object.fromEntries([e("switch.spueler", "off", { friendly_name: "Spülmaschine" }), e("binary_sensor.tuer", "off", { friendly_name: "Tür", device_class: "door" })].map((x) => [x.entity_id, x]));
const mit = (attributes: Record<string, unknown>): HassEntities => ({ ...s, [PRICES]: e(PRICES, "2026-12-24", attributes) });
const cheap = (z: Partial<Cheap> = {}): Trigger => ({ k: "cheap", len: 120, ...ALL_DAY, ...z });
const model = (m: Partial<Model> = {}): Model => ({ alias: "", triggers: [cheap()], conditions: [], actions: [{ k: "do", entity: "switch.spueler", service: "turn_on" }], ...m });

describe("Ablauf zur günstigsten Zeit", () => {
  it("liest zurück, was er gespeichert hat", () => {
    const rich = model({
      alias: "Spülen",
      triggers: [cheap({ len: 90, ...NIGHT }), { k: "state", entity: "binary_sensor.tuer", to: "off", min: 0 }, cheap({ end: true })],
      conditions: [{ k: "days", days: ["mon"] }, { k: "state", entity: "binary_sensor.tuer", to: "off" }, { k: "pause", min: 30 }],
      any: true,
      actions: [{ k: "do", entity: "switch.spueler", service: "turn_on" }, { k: "notify", title: "[Ende]", message: "[Gerät] [Wert] bis [Ende]" }],
    });
    for (const m of [rich, model({ alias: "x" }), model({ alias: "x", conditions: [{ k: "days", days: ["sat"] }] })]) expect(parse(JSON.parse(JSON.stringify(build(m, s))))).toEqual(m);
  });
  it("öffnet nichts, was jemand geändert hat", () => {
    const c = build(model({ alias: "x" }), s) as { triggers: Record<string, unknown>[]; conditions: unknown[] };
    const t = c.triggers[0];
    expect(parse({ ...c, triggers: [{ ...t, value_template: String(t.value_template).replace("600", "900") }] })).toBeNull();
    expect(parse({ ...c, triggers: [{ ...t, variables: { guenstig: "{{ [0, 0, 0] }}" } }] })).toBeNull();
    expect(parse({ ...c, triggers: [{ ...t, for: "00:01:00" }] })).toBeNull();
    // Ohne die eigene Bedingung liefe er nach einem Neustart doppelt, ohne den Auslöser hätte sie keinen Sinn
    expect(parse({ ...c, conditions: [] })).toBeNull();
    expect(parse({ ...c, triggers: [{ trigger: "time", at: "12:00:00" }] })).toBeNull();
  });
  it("liest Meldungen von früher und lässt neue zur günstigsten Zeit nicht scheitern", () => {
    const old = {
      alias: "x", description: "", conditions: [], mode: "single", triggers: [{ trigger: "state", entity_id: "binary_sensor.tuer", to: "on" }],
      actions: [{ action: "script.jotunland_melden", data: { titel: "Jotunland", nachricht: "{{ trigger.to_state.name if trigger.to_state is defined else 'Ein Gerät' }}: {{ ((state_attr(trigger.entity_id, 'current_temperature') ~ ' °C') if trigger.entity_id.startswith('climate.') else states(trigger.entity_id, rounded=True, with_unit=True)) | replace('.', ',') if trigger.entity_id is defined else '' }}" } }],
    };
    expect(parse(old)?.actions).toEqual([{ k: "notify", title: "Jotunland", message: "[Gerät]: [Wert]" }]);
    const text = JSON.stringify(build(model({ actions: [{ k: "notify", title: "", message: "[Gerät] [Wert]" }] }), s));
    expect(text.match(/guenstig is not defined else/g)).toHaveLength(2);
  });
  it("beschreibt sich verständlich", () => {
    expect(describeTrigger(cheap(), s)).toBe("Zur günstigsten Zeit (2 Std.)");
    expect(describeTrigger(cheap({ len: 0 }), s)).toBe("Zur günstigsten Zeit: Dauer wählen");
    expect(describeTrigger(cheap({ len: 90, ...NIGHT, end: true }), s)).toBe("Nach der günstigsten Zeit (90 min zwischen 20:00 und 06:00 Uhr)");
    expect(suggestAlias(model({ triggers: [cheap(NIGHT)] }), s)).toBe("Spülmaschine einschalten · Zur günstigsten Zeit");
    expect([cheap({ len: 0 }), cheap({ len: NaN }), cheap({ from: "" }), cheap({ len: 90, from: "20:00", to: "21:00" }), cheap({ len: 60, from: "20:00", to: "21:00" }), cheap({ len: 1500 })].map(missing)).toEqual(["Dauer wählen", "Dauer wählen", "Uhrzeiten eingeben", "Zeitraum länger wählen", "", "Kürzere Dauer wählen"]);
  });
  it("schlägt vor, danach wieder auszuschalten – und umgekehrt", () => {
    const back = counterpart(model({ triggers: [cheap(NIGHT)] }), s)!;
    expect(back).toMatchObject({ triggers: [cheap({ ...NIGHT, end: true })], actions: [{ service: "turn_off" }] });
    expect(counterpart(back, s)?.triggers).toEqual([cheap(NIGHT)]);
    const car = model({ triggers: [cheap(NIGHT)], actions: [{ k: "do", entity: CHARGE_MODE, service: "select_option", value: "Sofort" }] });
    // Zurück auf Sonne nur, wenn niemand inzwischen „Aus“ gewählt hat
    expect(counterpart(car, s)).toMatchObject({ triggers: [cheap({ ...NIGHT, end: true })], conditions: [{ k: "state", entity: CHARGE_MODE, to: "Sofort" }], actions: [{ entity: CHARGE_MODE, service: "select_option", value: "PV-Überschuss" }] });
    expect(counterpart({ ...car, actions: [{ k: "do", entity: CHARGE_MODE, service: "select_option", value: "Aus" }] }, s)).toBeNull();
  });
  it("versteckt Läufe, die nur nachgesehen haben, und nennt sonst den Grund", () => {
    const raw = build(model({ conditions: [{ k: "days", days: ["mon"] }] }), s);
    const run = (last_step: string) => resultOf({ run_id: "1", state: "stopped", script_execution: "failed_conditions", last_step, timestamp: { start: "", finish: "" } }, raw);
    expect(run("condition/0")).toBeNull();
    expect(run("condition/1")?.note).toBe("galt nicht: Am Mo");
    expect(describeStop(raw, "condition/0", s)).toBe("");
  });
  it("holt nur nach, was seit dem Speichern dran war", () => {
    const [first] = build(model(), s).conditions as { value_template: string }[], saved = Number(/\d{10}/.exec(first.value_template)?.[0]);
    expect(Math.abs(Date.now() / 1000 - saved)).toBeLessThan(60);
    // Wann gespeichert wurde, ist beim Zurücklesen egal – von Hand geändert ist sie nicht mehr dieselbe
    expect(isCheapGuard(cheapGuard(0))).toBe(true);
    expect(isCheapGuard({ condition: "template", value_template: cheapGuard(0).value_template.replace("<", "<=") })).toBe(false);
    expect(isCheapGuard({ ...cheapGuard(0), alias: "Meine" })).toBe(false);
    expect(isCheapGuard(undefined)).toBe(false);
  });
});

describe("Günstigste Zeit im Baukasten", () => {
  const now = T("2026-12-24T09:00"), known = mit({ tage: tage("2026-12-24") }), both = mit({ tage: tage("2026-12-24", "2026-12-25") });
  it("nennt den nächsten Start", () => {
    expect(nextStart(cheap(), known, now)).toBe("heute um 12:00 Uhr");
    expect(nextStart(cheap({ end: true }), known, now)).toBe("heute um 14:00 Uhr");
    expect(nextStart(cheap(), known, T("2026-12-24T12:00"))).toBe("morgen, sobald die Preise feststehen");
    // Der Zeitraum fängt heute noch an, die Preise dafür kommen erst
    expect(nextStart(cheap(NIGHT), known, now)).toBe("frühestens heute um 20:00 Uhr");
    expect(nextStart(cheap(), both, T("2026-12-24T13:30"))).toMatch(/^morgen um \d\d:\d\d Uhr$/);
    expect(nextStart(cheap({ len: 60, ...NIGHT }), both, T("2026-12-24T13:30"))).toBe("heute um 23:00 Uhr");
    expect(nextStart(cheap({ from: "08:00", to: "07:00" }), known, now)).toBe("sobald die Preise feststehen, spätestens morgen um 05:00 Uhr");
    expect(liveLines(model(), known, now).triggers[0].text).toMatch(/fehlen gerade|heute um/);
  });
  it("sagt, was nicht passt", () => {
    const day = new Date(), key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
    const ok = mit({ tage: { [key]: { seit: 0, preise: preise(key) } } });
    const say = (m: Partial<Model>, x = ok) => hints(model(m), x).map((h) => `${h.part} ${h.i} ${h.text.split(/[.:]/)[0]}`);
    expect(say({})).toEqual([]);
    expect(say({}, s)).toEqual(["triggers 0 Home Assistant kennt die Preise noch nicht"]);
    expect(say({}, mit({ tage: {} }))).toEqual(["triggers 0 Die Börsenpreise von heute fehlen gerade"]);
    expect(say({ conditions: [{ k: "time", from: "08:00", to: "18:00" }] })[0]).toMatch(/^triggers 0 Läuft nur, wenn/);
    expect(say({ conditions: [{ k: "pause", min: 720 }] })[0]).toMatch(/^conditions 0 Lass sie weg/);
    expect(say({ conditions: [{ k: "pause", min: 60 }] })).toEqual([]);
    expect(say({ triggers: [{ k: "time", at: "12:00" }], actions: [{ k: "notify", title: "", message: "bis [Ende]" }] })).toEqual(["actions 0 [Ende] braucht „Günstigste Zeit“ als Auslöser"]);
  });
  it("zeigt in der Vorschau einer Meldung, wann die Zeit vorbei ist", () => {
    expect(previewText("bis [Ende] Uhr", { triggers: [cheap()] }, s)).toMatch(/^bis \d\d:\d\d Uhr$/);
    expect(previewText("bis [Ende] Uhr", { triggers: [] }, s)).toBe("bis  Uhr");
  });
  it("rechnet im Rückblick mit den Preisen von damals", () => {
    // Alle 15 Minuten ein Preis in EUR/kWh, wie der Sensor von Nord Pool ihn meldet
    const from = T("2026-12-21T00:00"), to = T("2026-12-24T13:00");
    const list = ["2026-12-21", "2026-12-22", "2026-12-23"].flatMap((d) => preise(d).map((p, i) => ({ t: T(`${d}T00:00`) + i * 900_000 + 400, s: String(p / 10_000) })));
    const days = pastDays(list, 100, from, to, tage("2026-12-24", "2026-12-25"));
    expect(Object.keys(days)).toEqual(["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"]);
    expect(days["2026-12-22"].preise).toEqual(preise("2026-12-22"));
    const shots = simulate(model(), {}, from, to, days).map((x) => x.t);
    expect(shots).toHaveLength(4);
    expect(shots[3]).toBe(T("2026-12-24T12:00"));
    // Endet erst um 14 Uhr
    expect(simulate(model({ triggers: [cheap({ end: true })] }), {}, from, to, days)).toHaveLength(3);
    // Kurz weg überbrückt, einen halben Tag nicht: Dann fehlt der Tag
    const gap = (a: string, b: string) => pastDays(list.flatMap((x) => (x.t < T(a) || x.t >= T(b) ? [x] : x.t < T(a) + 900_000 ? [{ t: x.t, s: "unavailable" }] : [])), 100, from, to, {});
    expect(Object.keys(gap("2026-12-22T10:00", "2026-12-22T11:00"))).toEqual(["2026-12-21", "2026-12-22", "2026-12-23"]);
    expect(Object.keys(gap("2026-12-22T10:00", "2026-12-22T18:00"))).toEqual(["2026-12-21", "2026-12-23"]);
    expect(simulate(model(), {}, from, to, {})).toEqual([]);
  });
});

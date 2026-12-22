import type { HassEntities } from "home-assistant-js-websocket";
import { describe, expect, it } from "vitest";
import packageYaml from "../../../homeassistant/packages/jotunland.yaml?raw";
import { boostUntil, BOOST, comingUp, heatingAt, nextChange, whenText, HOUSE, HOUSE_IDS, HOUSE_WEEKEND, houseText, houseValue, missingWeekend, weekendIdsOf, type Span, MANUAL, missingHelpers, modeOf, OWN, planIdsOf } from "../roomPlan";

const states = (x: Record<string, string>) => Object.fromEntries(Object.entries(x).map(([entity_id, state]) => [entity_id, { entity_id, state, attributes: {} }])) as unknown as HassEntities;
const ids = planIdsOf("climate.bad");

describe("Eigener Heizplan", () => {
  it("nennt die Helfer genau so, wie das Paket sie liest", () => {
    for (const id of Object.values(ids)) expect(packageYaml).toContain(`'${id.replace(/bad$/, "")}' ~ o`);
    for (const id of Object.values(HOUSE_IDS)) expect(packageYaml).toContain(`states('${id}')`);
    for (const id of Object.values(weekendIdsOf("climate.bad"))) expect(packageYaml).toContain(`'${id.replace(/bad$/, "")}' ~ o`);
    expect(packageYaml).toContain(`is_state('${HOUSE_WEEKEND.an}', 'on')`);
    for (const id of [HOUSE_WEEKEND.start, HOUSE_WEEKEND.ende]) expect(packageYaml).toContain(`states('${id}')`);
    expect(packageYaml).toContain(`art != '${MANUAL}'`);
    expect(packageYaml).toContain(`art == '${OWN}'`);
  });
  it("gilt ohne Helfer wie das Haus", () => {
    expect(modeOf({}, "climate.bad")).toBe(HOUSE);
    expect(modeOf(states({ [ids.modus]: "unavailable" }), "climate.bad")).toBe(HOUSE);
    expect(modeOf(states({ [ids.modus]: OWN }), "climate.bad")).toBe(OWN);
  });
  it("legt nur an, was fehlt, die Auswahl zuletzt", () => {
    expect(missingHelpers({}, "climate.bad", "Bad", MANUAL).map((h) => h.id)).toEqual([ids.modus]);
    expect(missingHelpers({}, "climate.bad", "Bad", OWN).map((h) => h.id)).toEqual([ids.komfort, ids.absenkung, ids.start, ids.ende, ids.modus]);
    expect(missingHelpers(states({ [ids.modus]: HOUSE, [ids.komfort]: "23" }), "climate.bad", "Bad", OWN).map((h) => h.id)).toEqual([ids.absenkung, ids.start, ids.ende]);
  });
  it("übernimmt als Startwert, was fürs Haus gilt", () => {
    const s = states({ [HOUSE_IDS.komfort]: "21.5", [HOUSE_IDS.start]: "05:30:00", [HOUSE_IDS.absenkung]: "unavailable" });
    expect([houseValue(s, "komfort"), houseValue(s, "absenkung"), houseValue(s, "start"), houseValue(s, "ende")]).toEqual([21.5, 18, "05:30:00", "22:00:00"]);
  });
});

describe("Heizzeiten am Wochenende", () => {
  // 25.12.2026 ist ein Freitag
  const at = (day: number, time: string, week: Span, weekend?: Span) => heatingAt(new Date(2026, 11, day, Number(time.slice(0, 2)), Number(time.slice(3))), week, weekend);
  const week: Span = ["06:00:00", "22:00:00"], late: Span = ["17:00:00", "01:00:00"], weekend: Span = ["08:00:00", "23:00:00"];
  it("nimmt samstags und sonntags die anderen Zeiten", () => {
    expect([25, 26, 27, 28].map((d) => at(d, "07:00", week, weekend).komfort)).toEqual([true, false, false, true]);
    expect([25, 26, 27, 28].map((d) => at(d, "22:30", week, weekend).komfort)).toEqual([false, true, true, false]);
    expect(at(26, "07:00", week).komfort).toBe(true);
  });
  it("lässt eine Heizzeit über Mitternacht zu Ende laufen", () => {
    expect(at(26, "00:30", late, weekend)).toEqual({ komfort: true, span: late });
    expect(at(26, "01:00", late, weekend)).toEqual({ komfort: false, span: weekend });
    expect(at(28, "00:30", week, late).komfort).toBe(true);
    expect(at(26, "00:30", week, late).komfort).toBe(false);
  });
  it("heizt bei gleichen Zeiten den ganzen Tag, aber nur an diesen Tagen", () => {
    const all: Span = ["08:00:00", "08:00:00"];
    expect([at(25, "23:59", week, all), at(26, "00:00", week, all), at(27, "23:59", week, all), at(28, "00:00", week, all)].map((x) => x.komfort)).toEqual([false, true, true, false]);
  });
  it("legt die Helfer eines Heizkörpers an, den Schalter zuletzt", () => {
    const w = weekendIdsOf("climate.bad");
    expect(missingWeekend({}, "climate.bad", "Bad").map((h) => h.id)).toEqual([w.start, w.ende, w.an]);
    expect(missingWeekend(states({ [w.start]: "08:00:00" }), "climate.bad", "Bad").map((h) => h.id)).toEqual([w.ende, w.an]);
  });
  it("beschreibt das Programm fürs Haus", () => {
    const s = { [HOUSE_IDS.komfort]: "21", [HOUSE_WEEKEND.an]: "on", [HOUSE_WEEKEND.start]: "08:00:00", [HOUSE_WEEKEND.ende]: "23:00:00" };
    const t = (n: number) => `${n} °C`;
    expect(houseText(states(s), t)).toBe("21 °C von 06:00 bis 22:00 Uhr, am Wochenende 08:00 bis 23:00 Uhr, sonst 18 °C");
    expect(houseText(states({ ...s, [HOUSE_WEEKEND.an]: "off" }), t)).toBe("21 °C von 06:00 bis 22:00 Uhr, sonst 18 °C");
  });
});

describe("Nächster Wechsel", () => {
  it("stimmt mit dem Nachsehen Minute für Minute überein", () => {
    const spans: Span[] = [["06:00:00", "22:00:00"], ["17:00:00", "01:00:00"], ["08:00:00", "08:00:00"], ["00:00:00", "23:59:00"]];
    for (const week of spans)
      for (const weekend of [undefined, ...spans])
        for (let h = 0; h < 7 * 24; h += 5) {
          const d = new Date(2026, 11, 21, h, 30);
          const now = heatingAt(d, week, weekend).komfort;
          let brute: Date | undefined;
          for (let m = 1; m <= 7 * 1440 && !brute; m++) {
            const x = new Date(2026, 11, 21, h, 30 + m);
            if (heatingAt(x, week, weekend).komfort !== now) brute = x;
          }
          expect(nextChange(d, week, weekend)?.at).toEqual(brute);
        }
  });
  it("sagt nichts voraus, wenn der Plan nicht gilt", () => {
    const base = { "sensor.jotunland_heizplan": "aktiv", [HOUSE_IDS.start]: "06:00:00", [HOUSE_IDS.ende]: "22:00:00", [HOUSE_IDS.komfort]: "21", [HOUSE_IDS.absenkung]: "18" };
    const d = new Date(2026, 11, 23, 12);
    expect(comingUp(states(base), d)).toEqual({ at: new Date(2026, 11, 23, 22), komfort: false, soll: 18 });
    expect(comingUp(states({ ...base, "input_boolean.jotunland_abwesend": "on" }), d)).toBeUndefined();
    expect(comingUp(states({ ...base, "input_boolean.jotunland_sommerbetrieb": "on" }), d)).toBeUndefined();
    expect(comingUp(states({ ...base, [HOUSE_IDS.ende]: "unavailable" }), d)).toBeUndefined();
    expect(comingUp(states({ ...base, [planIdsOf("climate.bad").modus]: MANUAL }), d, "climate.bad")).toBeUndefined();
  });
  it("nennt den Tag, wenn es nicht heute ist", () => {
    const d = new Date(2026, 11, 25, 23);
    expect([new Date(2026, 11, 25, 23, 30), new Date(2026, 11, 26, 8), new Date(2026, 11, 28, 6)].map((x) => whenText(x, d))).toEqual(["um 23:30 Uhr", "morgen um 08:00 Uhr", "Montag um 06:00 Uhr"]);
  });
  it("kennt das Ende des Boosts nur, solange er läuft", () => {
    const b = (state: string) => ({ [BOOST]: { state, attributes: { last_triggered: "2026-12-23T10:00:00+00:00" } } }) as never;
    expect(boostUntil(b("on"))?.toISOString()).toBe("2026-12-23T11:00:00.000Z");
    expect(boostUntil(b("off"))).toBeUndefined();
  });
});

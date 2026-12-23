import type { HassEntities } from "home-assistant-js-websocket";
import { describe, expect, it } from "vitest";
import packageYaml from "../../../homeassistant/packages/jotunland.yaml?raw";
import { HOLIDAY_OPTIONS, holidays } from "../holidays";
import { boostUntil, BOOST, comingUp, heatingAt, HOLIDAYS, nextChange, nextHoliday, whenText, HOUSE, HOUSE_IDS, HOUSE_WEEKEND, houseText, houseValue, missingWeekend, weekendIdsOf, type Span, MANUAL, missingHelpers, modeOf, OWN, planIdsOf } from "../roomPlan";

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
    expect(at(26, "00:30", late, weekend)).toEqual({ komfort: true, span: late, fest: "" });
    expect(at(26, "01:00", late, weekend)).toEqual({ komfort: false, span: weekend, fest: "" });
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

describe("Feiertage", () => {
  const list = holidays("Bundesweite", 2026);
  const year = (choice: string, y: number) => Object.entries(holidays(choice, y)).filter(([k]) => k.startsWith(String(y))).map(([k, name]) => `${k.slice(8)}.${k.slice(5, 7)}. ${name}`);
  it("heißen im Paket wie hier", () => {
    expect(packageYaml).toContain(`states('${HOLIDAYS.wahl}')`);
    expect(packageYaml).toContain(`state_attr('${HOLIDAYS.liste}', 'tage')`);
    expect(packageYaml).toContain("not in ['Keine', ");
    expect(HOLIDAY_OPTIONS.slice(0, 2)).toEqual(["Bundesweite", "Keine"]);
    expect(new Set(HOLIDAY_OPTIONS.slice(2).map((o) => o.split(" (")[0])).size).toBe(16);
  });
  it("sind für 2027 die amtlichen", () => {
    const bund = ["01.01. Neujahr", "26.03. Karfreitag", "29.03. Ostermontag", "01.05. Tag der Arbeit", "06.05. Christi Himmelfahrt", "17.05. Pfingstmontag", "03.10. Tag der Deutschen Einheit", "25.12. 1. Weihnachtstag", "26.12. 2. Weihnachtstag"];
    expect(year("Bundesweite", 2027).sort()).toEqual([...bund].sort());
    const extra = (choice: string) => year(choice, 2027).filter((x) => !bund.includes(x)).map((x) => x.slice(7));
    expect(extra("Keine")).toEqual([]);
    expect(extra("Baden-Württemberg")).toEqual(["Heilige Drei Könige", "Fronleichnam", "Allerheiligen"]);
    expect(extra("Bayern (katholische Gemeinde)")).toEqual(["Heilige Drei Könige", "Fronleichnam", "Mariä Himmelfahrt", "Allerheiligen"]);
    expect(extra("Berlin")).toEqual(["Internationaler Frauentag"]);
    expect(extra("Sachsen")).toEqual(["Reformationstag", "Buß- und Bettag"]);
    expect(extra("Sachsen-Anhalt")).toEqual(["Heilige Drei Könige", "Reformationstag"]);
    expect(extra("Thüringen")).toEqual(["Weltkindertag", "Reformationstag"]);
    expect(year("Sachsen", 2027)).toContain("17.11. Buß- und Bettag");
    expect(year("Hessen", 2027)).toContain("27.05. Fronleichnam");
  });
  it("kennen Ostern auch in den Sonderfällen", () => {
    const monday = (y: number) => year("Bundesweite", y).find((x) => x.endsWith("Ostermontag"));
    expect([2026, 2038, 2049, 2076, 2099].map(monday)).toEqual(["06.04. Ostermontag", "26.04. Ostermontag", "19.04. Ostermontag", "20.04. Ostermontag", "13.04. Ostermontag"]);
  });
  it("bekommen die Zeiten vom Wochenende", () => {
    const week: Span = ["06:00:00", "22:00:00"], weekend: Span = ["08:00:00", "23:00:00"];
    const at = (d: Date, w: Span | undefined = weekend) => heatingAt(d, week, w, list);
    expect(at(new Date(2026, 11, 25, 7))).toEqual({ komfort: false, span: weekend, fest: "1. Weihnachtstag" });
    expect(at(new Date(2026, 11, 24, 7))).toEqual({ komfort: true, span: week, fest: "" });
    expect(at(new Date(2026, 11, 26, 7)).fest).toBe(""); // Samstag, dafür braucht es keinen Feiertag
    expect(heatingAt(new Date(2026, 11, 25, 7), week, undefined, list)).toEqual({ komfort: true, span: week, fest: "" });
    // Die Heizzeit vom Feiertag läuft nach Mitternacht aus und gehört noch zu ihm
    expect(heatingAt(new Date(2027, 2, 30, 0, 30), week, ["17:00:00", "01:00:00"], holidays("Bundesweite", 2027))).toMatchObject({ komfort: true, fest: "Ostermontag" });
    expect(nextChange(new Date(2026, 11, 24, 23), week, weekend, list)?.at).toEqual(new Date(2026, 11, 25, 8));
  });
  it("nennen den nächsten unter der Woche", () => {
    expect(nextHoliday(list, new Date(2026, 11, 25, 12))).toEqual({ at: new Date(2026, 11, 25), name: "1. Weihnachtstag" });
    // 3. Oktober 2026 ist ein Samstag
    expect(nextHoliday(list, new Date(2026, 8, 20))?.name).toBe("1. Weihnachtstag");
    expect(nextHoliday({}, new Date())).toBeUndefined();
  });
  it("stehen in der Beschreibung fürs Haus", () => {
    const s = { ...states({ [HOUSE_IDS.komfort]: "21", [HOUSE_WEEKEND.an]: "on", [HOUSE_WEEKEND.start]: "08:00:00", [HOUSE_WEEKEND.ende]: "23:00:00" }), [HOLIDAYS.liste]: { attributes: { tage: list } } } as unknown as HassEntities;
    expect(houseText(s, (n) => `${n} °C`)).toBe("21 °C von 06:00 bis 22:00 Uhr, am Wochenende und an Feiertagen 08:00 bis 23:00 Uhr, sonst 18 °C");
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

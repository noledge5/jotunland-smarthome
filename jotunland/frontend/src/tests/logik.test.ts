import { describe, expect, it, vi } from "vitest";
import type { HassEntities, HassEntity } from "home-assistant-js-websocket";
import { balance, byDay, flows, headline, mergeStats, mix, rangeOf, sumUp, type Bucket, type EnergyNumbers } from "../energy";
import { addDays, computeRuns, mergeSamples, toRows, translate, type LogbookEntry } from "../history";
import { shallowEqual, StateStore } from "../ha/store";
import { downsample, holdValues } from "../components/EntitySheet";
import { niceTicks } from "../components/charts";
import { acThorRoles } from "../components/systems";
import { findAlerts, watchList } from "../alerts";
import { buildInfos } from "../discovery";
import { fmtNum, fmtPower, fmtTargetShort } from "../format";

const H = 3_600_000;
const e = (id: string, state: string | number, attributes: Record<string, unknown> = {}) => ({ entity_id: id, state: String(state), attributes }) as unknown as HassEntity;
const states = (...list: HassEntity[]): HassEntities => Object.fromEntries(list.map((x) => [x.entity_id, x]));

describe("Wer wen versorgt", () => {
  const n = (pv: number, grid: number, battery: number): EnergyNumbers => ({ pv, grid, battery, consumption: Math.max(0, pv + grid + battery) });
  it("gibt Sonnenstrom erst dem Haus, dann der Batterie, dann dem Netz", () => {
    expect(flows(n(9200, -2100, -2400))).toEqual({ pvHouse: 4700, pvBattery: 2400, pvGrid: 2100, batteryHouse: 0, batteryGrid: 0, gridHouse: 0, gridBattery: 0 });
  });
  it("erkennt, wenn der Heartbeat die Batterie aus dem Netz lädt", () => {
    expect(flows(n(0, 3900, -3300))).toMatchObject({ gridHouse: 600, gridBattery: 3300, pvBattery: 0 });
    expect(mix(n(0, 3900, -3300))).toEqual([{ from: "grid", share: 100 }]);
  });
  it("lässt nichts verschwinden: was hineingeht, kommt auch an", () => {
    for (const [pv, grid, bat] of [[320, 180, 1450], [0, -800, 1500], [6400, 5200, 900], [2500, 3000, -3300], [0, 0, 0], [500, -500, 0]]) {
      const x = n(pv, grid, bat), f = flows(x);
      expect(f.pvHouse + f.pvBattery + f.pvGrid).toBeCloseTo(pv);
      expect(f.batteryHouse + f.batteryGrid).toBeCloseTo(Math.max(0, bat));
      expect(f.gridHouse + f.gridBattery).toBeCloseTo(Math.max(0, grid));
      expect(f.pvHouse + f.batteryHouse + f.gridHouse).toBeCloseTo(x.consumption!);
      expect(Object.values(f).every((w) => w >= 0)).toBe(true);
    }
  });
  it("nennt Anteile, die zusammen 100 ergeben, und schweigt bei Messrauschen", () => {
    expect(mix(n(1000, 1000, 1000)).map((x) => x.share).reduce((a, b) => a + b)).toBe(100);
    expect(mix(n(320, 180, 1450)).map((x) => [x.from, x.share])).toEqual([["pv", 16], ["battery", 75], ["grid", 9]]);
    expect(mix(n(0, 12, 0))).toEqual([]);
    expect(mix({})).toEqual([]);
  });
});

describe("Energiebilanz", () => {
  const map = { "energy.pv_power": "sensor.pv", "energy.grid": "sensor.netz", "energy.battery_power": "sensor.bat", "energy.consumption": "sensor.verbrauch", "wallbox.power": "sensor.wb" };
  it("rechnet Verbrauch aus PV, Netz und Batterie", () => {
    const n = balance(states(e("sensor.pv", 5, { unit_of_measurement: "kW" }), e("sensor.netz", -1000, { unit_of_measurement: "W" }), e("sensor.bat", -2000, { unit_of_measurement: "W" }), e("sensor.wb", 1500, { unit_of_measurement: "W" })), map);
    expect(n.consumption).toBe(2000);
    expect(n.house).toBe(500);
  });
  it("leitet das Netz aus dem Envoy-Verbrauch ab", () => {
    expect(balance(states(e("sensor.pv", 1000, { unit_of_measurement: "W" }), e("sensor.verbrauch", 1500, { unit_of_measurement: "W" })), map).grid).toBe(500);
  });
  it("erfindet nichts, wenn Werte fehlen", () => {
    expect(headline(balance(states(e("sensor.pv", "unavailable")), map))).toBeNull();
  });
  it("nennt die Lage beim Namen", () => {
    expect(headline({ pv: 5000, grid: -1000, battery: -2000, consumption: 2000 })?.label).toBe("Überschuss");
    expect(headline({ pv: 0, grid: 800, battery: 0 })?.label).toBe("Netzbezug");
    expect(headline({ pv: 0, grid: 10, battery: 600 })?.label).toBe("Aus der Batterie");
  });
});

describe("Energieverlauf", () => {
  const b = (start: number, x: Partial<Bucket>): Bucket => ({ start, end: start + H, ...x });
  it("summiert Leistung zu kWh und trennt Bezug und Einspeisung", () => {
    const s = sumUp([b(0, { pv: 2000, grid: -1000, consumption: 1000 }), b(H, { pv: 0, grid: 1000, consumption: 1000 })]);
    expect(s).toMatchObject({ pv: 2, imported: 1, exported: 1, consumption: 2, autarky: 50 });
  });
  it("führt die Reihen zusammen und berechnet den Verbrauch neu", () => {
    const r = (mean: number) => [{ start: 0, end: H, mean }];
    expect(mergeStats({ pv: r(3000), grid: r(-500), battery: r(-1500), consumption: r(2500) })[0].consumption).toBe(1000);
  });
  it("kommt mit Tagen der Zeitumstellung zurecht", () => {
    const march = new Date(2026, 2, 29).getTime(), october = new Date(2026, 9, 25).getTime();
    expect((addDays(march, 1) - march) / H).toBe(23);
    expect((addDays(october, 1) - october) / H).toBe(25);
    const { from, to } = rangeOf("woche", 0, march);
    const hours = Array.from({ length: (to - from) / H }, (_, i) => b(from + i * H, { pv: 1000 }));
    const days = byDay(hours, from, to);
    expect(days).toHaveLength(7);
    expect(Math.round(days[6].sums.pv)).toBe(23);
  });
  it("grenzt Woche und Monat richtig ab", () => {
    const day = new Date(2026, 11, 22).getTime(); // Dienstag
    expect(new Date(rangeOf("woche", 0, day).from).getDay()).toBe(1);
    expect(new Date(rangeOf("monat", 1, day).from).getMonth()).toBe(0);
  });
});

describe("Läufe und Messreihen", () => {
  it("fasst kurze Pausen zusammen und trennt lange", () => {
    const m = 60_000;
    const runs = computeRuns([{ t: 0, w: 1000 }, { t: 30 * m, w: 0 }, { t: 31 * m, w: 1000 }, { t: 60 * m, w: 0 }, { t: 90 * m, w: 2000 }], 120 * m);
    expect(runs).toHaveLength(2);
    expect(runs[0].kwh).toBeCloseTo(0.983, 2);
    expect(runs[1]).toMatchObject({ ongoing: true, maxW: 2000 });
  });
  it("hängt neue Werte an, ohne den Anfangswert doppelt zu zählen", () => {
    expect(mergeSamples([{ t: 0, s: "1" }, { t: 10, s: "2" }], [{ t: 20, s: "2" }, { t: 30, s: "3" }], 20)).toEqual([{ t: 0, s: "1" }, { t: 10, s: "2" }, { t: 30, s: "3" }]);
  });
  it("hält den alten Wert über lange Pausen", () => {
    expect(holdValues([{ t: 0, v: 0 }, { t: 10 * H, v: 500 }])[1]).toEqual({ t: 10 * H - 1000, v: 0 });
  });
  it("verdichtet Messwerte und lässt Lücken stehen", () => {
    const many = Array.from({ length: 5000 }, (_, i) => ({ t: i, v: i === 2500 ? undefined : 10 }));
    const out = downsample(many, 100);
    expect(out.length).toBeLessThan(110);
    expect(out.filter((p) => p.v === undefined)).toHaveLength(1);
    expect(out.every((p) => p.v === undefined || p.v === 10)).toBe(true);
  });
});

describe("Zustandsspeicher", () => {
  it("weckt nur, wen es angeht", () => {
    const s = new StateStore();
    const a = vi.fn(), b = vi.fn(), shape = vi.fn();
    const x = e("sensor.a", 1), y = e("sensor.b", 1);
    s.set(states(x, y));
    s.subscribeId("sensor.a", a);
    s.subscribeId("sensor.b", b);
    s.subscribeShape(shape);
    s.set({ ...s.states, "sensor.a": e("sensor.a", 2) });
    expect([a, b, shape].map((f) => f.mock.calls.length)).toEqual([1, 0, 0]);
  });
  it("behält die Zuordnung, wenn ein Sensor kurz offline ist", () => {
    const s = new StateStore();
    s.set(states(e("sensor.a", 5, { unit_of_measurement: "W" })));
    const before = s.shape;
    s.set(states(e("sensor.a", "unavailable")));
    expect(s.shape).toBe(before);
    expect(s.known["sensor.a"].state).toBe("5");
    expect(s.states["sensor.a"].state).toBe("unavailable");
  });
  it("vergleicht flach", () => {
    expect(shallowEqual(["a"], ["a"])).toBe(true);
    expect(shallowEqual({ a: 1 }, { a: 2 })).toBe(false);
  });
});

describe("Darstellung", () => {
  it("schreibt Zahlen deutsch und ohne minus null", () => {
    expect(fmtNum(-0.04, 1)).toBe("0,0");
    expect(fmtNum(-0.06, 1)).toBe("-0,1");
    expect(fmtPower(undefined)).toBe("–");
    expect(fmtTargetShort({ temperature: 21.5 })).toBe("21,5°");
    expect(fmtTargetShort({ temperature: 23 })).toBe("23°");
  });
  it("wählt runde Achsenwerte", () => {
    const t = niceTicks(0, 7300);
    expect(t[0]).toBe(0);
    expect(t[t.length - 1]).toBeGreaterThanOrEqual(7300);
  });
});

describe("Logbuch", () => {
  // Einträge wie aus Home Assistant 2026.2: ein eigener Ablauf dimmt, solange die Taste gehalten wird
  const topic = "mqtt topic zigbee2mqtt/Taster Flur/action";
  const raw = (when: number, id = "automation.dimmen", name = "Dimmen", by = topic): LogbookEntry => ({ when, name, message: `triggered by ${by}`, source: by, entity_id: id, domain: "automation" });
  const decision = (when: number): LogbookEntry => ({ when, name: "Jotunland Automation", message: "Stehlampe heller – Taster Flur: lange halten", entity_id: "light.lampe", domain: "light", context_event_type: "automation_triggered", context_name: "Dimmen", context_entity_id: "automation.dimmen" });
  const rows = (l: LogbookEntry[]) => toRows(l, (id) => id, { u1: "Alex" }).map((r) => [r.title, r.text, r.count, r.cause].filter((x) => x !== undefined));
  it("nennt einen eigenen Ablauf nur einmal, mit Grund", () => {
    expect(rows([raw(10), decision(10.1), raw(12), raw(60), decision(60.1), raw(61)])).toEqual([["Jotunland Automation", "Stehlampe heller – Taster Flur: lange halten", 2]]);
  });
  it("lässt fremde Abläufe und das Starten von Hand stehen", () => {
    expect(rows([{ ...decision(5), name: "Lampe", message: undefined, state: "on" }])).toEqual([["Lampe", "→ an", 1, "durch Automation „Dimmen“"]]);
    const list = rows([decision(10), { ...raw(20), message: "triggered", context_user_id: "u1" }, raw(30, "automation.fremd", "Fremd"), raw(40, "automation.fenster", "Fenster", "state of binary_sensor.fenster")]);
    expect(list).toEqual([
      ["Fenster", "ausgelöst durch Zustand von binary_sensor.fenster", 1],
      ["Fremd", "ausgelöst durch Tastendruck an „Taster Flur“", 1],
      ["Dimmen", "gestartet", 1, "von Hand (Alex)"],
      ["Jotunland Automation", "Stehlampe heller – Taster Flur: lange halten", 1],
    ]);
    // Speichern lädt neu – ausgeschaltet hat ihn danach wirklich jemand
    const state = (when: number, s: string): LogbookEntry => ({ when, state: s, entity_id: "automation.dimmen" });
    expect(rows([state(10, "unavailable"), state(10.1, "on"), state(50, "off")])).toEqual([["automation.dimmen", "→ aus", 1]]);
    expect([translate("triggered by mqtt topic haus/tuer"), translate("triggered by time")]).toEqual(["ausgelöst durch MQTT-Nachricht haus/tuer", "ausgelöst durch Uhrzeit"]);
  });
});

describe("Dieses Haus", () => {
  // Namen und IDs wie in jotunland/haus/ac_thor.yaml
  const thor = states(
    e("input_boolean.ac_thor_manual_override", "off", { friendly_name: "AC Thor Handbetrieb" }),
    e("input_boolean.ac_thor_surplus_enabled", "on", { friendly_name: "AC Thor PV-Überschuss automatisch" }),
    e("input_number.ac_thor_manual_setpoint_w", 3000, { friendly_name: "AC Thor Handbetrieb Leistung", unit_of_measurement: "W" }),
    e("input_number.ac_thor_auto_sollwert_w", 0, { friendly_name: "AC Thor Sollwert (automatisch)", unit_of_measurement: "W" }),
    e("input_number.ac_thor_max_temp_messwert", 60, { friendly_name: "AC Thor Abschalten ab (Messwert)", unit_of_measurement: "°C" }),
    e("binary_sensor.ac_thor_speicher_voll", "off", { friendly_name: "AC Thor Speicher voll" }),
  );
  it("findet Hand, Automatik, Leistung und Grenze der eigenen AC-THOR-Regelung", () => {
    const r = acThorRoles(buildInfos(thor, {}, {}));
    expect([r.hand?.id, r.auto?.id, r.handPower?.id, r.limit?.id, r.full?.id]).toEqual([
      "input_boolean.ac_thor_manual_override", "input_boolean.ac_thor_surplus_enabled", "input_number.ac_thor_manual_setpoint_w", "input_number.ac_thor_max_temp_messwert", "binary_sensor.ac_thor_speicher_voll",
    ]);
  });
  it("meldet Wichtiges zuerst und schweigt, wenn nichts ist", () => {
    const s = states(
      e("binary_sensor.fenster_bad", "on", { device_class: "window", friendly_name: "Fenster Bad" }),
      e("binary_sensor.keller", "on", { device_class: "moisture", friendly_name: "Keller" }),
      e("sensor.trv_batterie", 7, { device_class: "battery", unit_of_measurement: "%", friendly_name: "Thermostat Bad Batterie" }),
      e("sensor.envoy_batterie", 5, { device_class: "battery", unit_of_measurement: "%", friendly_name: "Envoy Batterie" }),
    );
    const find = (x: HassEntities) => findAlerts(x, watchList(buildInfos(s, {}, {}), {}), {}, [], (id) => String(s[id].attributes.friendly_name));
    expect(find(s).map((a) => [a.tone, a.text])).toEqual([["bad", "Keller"], ["info", "Bad"], ["warn", "Thermostat Bad (7 %)"]]);
    expect(find({})).toEqual([]);
  });
});

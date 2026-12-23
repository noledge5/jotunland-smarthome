import { describe, expect, it } from "vitest";
import type { HassEntities, HassEntity } from "home-assistant-js-websocket";
import type { EntityInfo } from "../discovery";
import { awake, boilerRuns, carAt, festive, moonPhase, PANES, planPanes, sceneOf, seasonOf, skyAt, weatherOf } from "../scene";

const e = (id: string, state: string | number, attributes: Record<string, unknown> = {}) => ({ entity_id: id, state: String(state), attributes }) as unknown as HassEntity;
const states = (...list: HassEntity[]): HassEntities => Object.fromEntries(list.map((x) => [x.entity_id, x]));
const info = (id: string, area?: string, more: Partial<EntityInfo> = {}) => ({ id, domain: id.split(".")[0], name: id, deviceClass: "", meta: { area_id: area }, ...more }) as unknown as EntityInfo;
const at = (h: number, m = 0) => new Date(2026, 11, 23, h, m).getTime();

describe("Himmel", () => {
  // kürzester Tag: Aufgang 8:20, Untergang 16:15 – sun.sun nennt nachmittags schon den Aufgang von morgen
  const sun = e("sun.sun", "above_horizon", { next_rising: new Date(2026, 11, 24, 8, 20).toISOString(), next_setting: new Date(2026, 11, 23, 16, 15).toISOString() });
  it("folgt der echten Sonne durch den Tag", () => {
    expect([at(3), at(8), at(9), at(12, 17), at(15, 40), at(16, 30), at(17), at(23, 59)].map((t) => skyAt(t, sun).phase)).toEqual(["night", "dawn", "dawn", "day", "dusk", "dusk", "night", "night"]);
    expect(skyAt(at(12, 17), sun).p).toBeCloseTo(0.5, 1);
  });
  it("lässt den Mond nachts von Untergang bis Aufgang ziehen, auch über Mitternacht", () => {
    const p = [17, 21, 0, 3, 7].map((h) => skyAt(at(h), sun).p);
    expect(p).toEqual([...p].sort((a, b) => a - b));
    expect(p[0]).toBeLessThan(0.1);
    expect(p[4]).toBeGreaterThan(0.85);
  });
  it("stellt die Wintersonne tiefer als die Sommersonne", () => {
    const summer = e("sun.sun", "above_horizon", { next_rising: new Date(2026, 5, 22, 5, 10).toISOString(), next_setting: new Date(2026, 5, 21, 21, 40).toISOString() });
    expect(skyAt(at(12), sun).high).toBeLessThan(0.6);
    expect(skyAt(new Date(2026, 5, 21, 12).getTime(), summer).high).toBeGreaterThan(0.95);
  });
  it("kommt ohne sun.sun aus", () => expect(skyAt(at(13)).phase).toBe("day"));
  it("kennt Mondphase, Jahreszeit und Lichterkette", () => {
    expect(moonPhase(Date.UTC(2026, 11, 24, 1, 28))).toBeCloseTo(0.5, 1); // Vollmond am 24. Dezember 2026
    const dark = moonPhase(Date.UTC(2026, 11, 9, 0, 52)); // Neumond am 9. Dezember 2026: 0 und 1 sind dasselbe
    expect(Math.min(dark, 1 - dark)).toBeLessThan(0.03);
    expect([0, 3, 6, 9].map((m) => seasonOf(new Date(2026, m, 10).getTime()))).toEqual(["winter", "spring", "summer", "autumn"]);
    expect([[11, 1], [0, 6], [0, 7], [10, 30]].map(([m, d]) => festive(new Date(2026, m, d).getTime()))).toEqual([true, true, false, false]);
  });
});

describe("Wetter", () => {
  it("übersetzt die Zustände von Home Assistant", () => {
    expect(weatherOf(e("weather.x", "sunny"))).toMatchObject({ clouds: 0, rain: 0, snow: 0 });
    expect(weatherOf(e("weather.x", "lightning-rainy"))).toMatchObject({ clouds: 4, rain: 2, storm: true });
    expect(weatherOf(e("weather.x", "snowy"))).toMatchObject({ snow: 2, rain: 0 });
    expect(weatherOf(e("weather.x", "unavailable")).clouds).toBe(0);
    expect(weatherOf(undefined).wind).toBe(8);
  });
  it("rechnet Wind in km/h um und kennt seine Richtung", () => {
    expect(weatherOf(e("weather.x", "cloudy", { wind_speed: 10, wind_speed_unit: "m/s", wind_bearing: 90 }))).toMatchObject({ wind: 35, back: true });
    expect(weatherOf(e("weather.x", "cloudy", { wind_speed: 21, wind_speed_unit: "km/h", wind_bearing: 250 }))).toMatchObject({ wind: 20, back: false });
  });
});

describe("Fenster am Haus", () => {
  const rooms = [{ name: "Bad", climate: "climate.bad", window: "binary_sensor.bad" }, { name: "Büro", climate: "climate.buero" }];
  const infos = [
    info("climate.bad", "bad"), info("binary_sensor.bad", "bad", { deviceClass: "window" }), info("climate.buero", "buero"), info("light.buero", "buero"),
    info("light.kueche", "kueche"), info("binary_sensor.haustuer", "flur", { deviceClass: "door", name: "Haustür" }), info("binary_sensor.bewegung", "flur", { deviceClass: "motion" }),
  ];
  it("gibt jedem Raum sein Fenster und erkennt die Haustür", () => {
    expect(planPanes(rooms, infos)).toEqual({
      door: "binary_sensor.haustuer",
      panes: [
        { climates: ["climate.bad"], contacts: ["binary_sensor.bad"], lights: [] },
        { climates: ["climate.buero"], contacts: [], lights: ["light.buero"] },
        { climates: [], contacts: [], lights: ["light.kueche"] },
      ],
    });
  });
  it("ordnet nach dem Namen zu, was in Home Assistant keinen Raum hat, und zeigt nichts doppelt", () => {
    const list = [
      info("climate.trv"), info("binary_sensor.trv", undefined, { deviceClass: "window", name: "Kontakt 7" }), info("light.schlafen", undefined, { name: "Licht Schlafzimmer" }),
      info("light.irgendwo", undefined, { name: "Lampe" }), info("binary_sensor.keller", undefined, { deviceClass: "window", name: "Kellerfenster" }),
    ];
    expect(planPanes([{ name: "Schlafzimmer", climate: "climate.trv", window: "binary_sensor.trv" }], list).panes).toEqual([
      { climates: ["climate.trv"], contacts: ["binary_sensor.trv"], lights: ["light.schlafen"] },
      { climates: [], contacts: ["binary_sensor.keller"], lights: ["light.irgendwo"] },
    ]);
  });
  it("lässt bei vielen Räumen keinen weg", () => {
    const many = Array.from({ length: 10 }, (_, i) => info(`light.l${i}`, `raum${i}`));
    const plan = planPanes([], many);
    expect(plan.panes).toHaveLength(PANES);
    expect(plan.panes.flatMap((p) => p.lights).sort()).toEqual(many.map((i) => i.id).sort());
  });
  it("zeigt Heizen, offenes Fenster und Licht im richtigen Raum", () => {
    const s = states(e("climate.bad", "heat", { hvac_action: "heating" }), e("binary_sensor.bad", "off"), e("climate.buero", "heat", { hvac_action: "idle" }), e("light.buero", "on"), e("light.kueche", "unavailable"), e("binary_sensor.haustuer", "on"));
    const scene = sceneOf(s, {}, planPanes(rooms, infos));
    expect(scene.panes).toEqual([{ heat: true, open: false, light: false }, { heat: false, open: false, light: true }, { heat: false, open: false, light: false }]);
    expect(scene).toMatchObject({ door: true, cosy: false });
  });
});

describe("Szene", () => {
  const map = { "energy.pv_power": "sensor.pv", "energy.battery_soc": "sensor.soc", "acthor.temperature": "sensor.t", "wallbox.status": "sensor.wb", "pellet.state": "sensor.kessel" };
  const none = planPanes([], []);
  it("behauptet nichts, was niemand gemessen hat", () => {
    expect(sceneOf({}, {}, none)).toMatchObject({ pv: 0, soc: undefined, warm: undefined, plugged: undefined, boiler: false, panes: [] });
    expect(sceneOf(states(e("sensor.wb", "unavailable"), e("sensor.kessel", "unknown")), map, none)).toMatchObject({ plugged: undefined, boiler: false });
  });
  it("füllt Batterie und Speicher nach dem Messwert", () => {
    const s = states(e("sensor.soc", 63.6), e("sensor.t", 37.5), e("input_number.ac_thor_max_temp_messwert", 60));
    expect(sceneOf(s, map, none)).toMatchObject({ soc: 64, warm: 0.5 });
    expect(sceneOf(states(e("sensor.t", 80)), map, none).warm).toBe(1);
  });
  it("rundet, damit Messrauschen das Bild nicht neu zeichnet", () => {
    const w = (v: number) => sceneOf(states(e("sensor.pv", v, { unit_of_measurement: "W" })), map, none);
    expect(w(1201)).toEqual(w(1204));
  });
  it("macht abends Licht, wenn Home Assistant keine Leuchten kennt und jemand da ist", () => {
    expect([18, 22, 23, 3, 6].map((h) => awake(at(h)))).toEqual([true, true, false, false, true]);
    expect(sceneOf({}, {}, none).cosy).toBe(true);
    expect(sceneOf(states(e("person.a", "not_home"), e("person.b", "home")), {}, none).cosy).toBe(true);
    expect(sceneOf(states(e("person.a", "unknown")), {}, none).cosy).toBe(true); // kein Handy zugeordnet
    expect(sceneOf(states(e("person.a", "not_home")), {}, none).cosy).toBe(false);
    expect(sceneOf(states(e("input_boolean.jotunland_abwesend", "on")), {}, none).cosy).toBe(false);
  });
  it("weiß, ob das Auto da ist", () => {
    for (const x of ["Charging", "SuspendedEV", "SuspendedEVSE", "Preparing", "Finishing", "Lädt", "angesteckt", "Verbunden"]) expect(carAt(x), x).toBe(true);
    for (const x of ["Available", "Bereit", "nicht verbunden", "Disconnected", "Idle", "nicht angesteckt"]) expect(carAt(x), x).toBe(false);
    for (const x of [undefined, "Faulted", "Unavailable", "Reserved"]) expect(carAt(x), x).toBeUndefined();
  });
  it("raucht nur, wenn der Kessel brennt", () => {
    for (const x of ["Heizen", "Anheizen", "Zünden", "Vorwärmen", "Feuererhaltung", "heating", "Volllast"]) expect(boilerRuns(x), x).toBe(true);
    for (const x of [undefined, "Betriebsbereit", "Feuer Aus", "Kessel Aus", "Störung", "off", "Standby", "Heizbetrieb"]) expect(boilerRuns(x), x).toBe(false);
  });
});

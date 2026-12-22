import { describe, expect, it } from "vitest";
import type { HassEntities, HassEntity } from "home-assistant-js-websocket";
import { parse } from "../automation";
import { findAlerts, watchList, type Feed } from "../alerts";
import { buildInfos } from "../discovery";
import type { DeviceInfo, EntityMeta } from "../ha/types";
import { buildSensorAutomation, roomSensors, sensorOf, trvOf } from "../roomSensor";

const e = (id: string, state: string, attributes: Record<string, unknown> = {}) => ({ entity_id: id, state, attributes }) as unknown as HassEntity;
const list = [
  e("climate.schlafzimmer", "heat"),
  e("number.schlafzimmer_external_temperature_input", "0"),
  e("select.schlafzimmer_temperature_sensor_select", "local_temperature"),
  e("climate.bad", "heat"),
  e("sensor.schlafzimmer_temperatur", "19.5", { device_class: "temperature", unit_of_measurement: "°C", friendly_name: "A" }),
  e("sensor.schlafzimmer_feuchte", "50", { device_class: "humidity", unit_of_measurement: "%" }),
  e("sensor.steckdose_temperatur", "31", { device_class: "temperature", unit_of_measurement: "°C", friendly_name: "0" }),
  e("sensor.trv_temperatur", "24", { device_class: "temperature", unit_of_measurement: "°C" }),
  e("sensor.kueche_temperatur", "21", { device_class: "temperature", unit_of_measurement: "°C" }),
];
const s: HassEntities = Object.fromEntries(list.map((x) => [x.entity_id, x]));
const m = (device_id: string, area_id?: string): EntityMeta => ({ device_id, area_id });
const meta: Record<string, EntityMeta> = {
  "climate.schlafzimmer": m("trv", "schlaf"), "number.schlafzimmer_external_temperature_input": m("trv", "schlaf"), "select.schlafzimmer_temperature_sensor_select": m("trv", "schlaf"),
  "climate.bad": m("trv2", "bad"), "sensor.schlafzimmer_temperatur": m("t1", "schlaf"), "sensor.schlafzimmer_feuchte": m("t1", "schlaf"),
  "sensor.steckdose_temperatur": m("dose", "schlaf"), "sensor.trv_temperatur": m("trv", "schlaf"), "sensor.kueche_temperatur": m("t2", "kueche"),
};
const infos = buildInfos(s, meta, {} as Record<string, DeviceInfo>);

describe("Raumfühler", () => {
  const trv = trvOf("climate.schlafzimmer", meta, s)!;
  it("erkennt nur Thermostate, die einen externen Fühler annehmen", () => {
    expect(trv.automationId).toBe("jotunland_raumfuehler_trv");
    expect(trvOf("climate.bad", meta, s)).toBeUndefined();
    expect(trvOf("climate.unbekannt", meta, s)).toBeUndefined();
  });
  it("bietet Fühler aus demselben Raum an, echte Raumthermometer zuerst", () => {
    expect(roomSensors(trv, meta, infos).map((i) => i.id)).toEqual(["sensor.schlafzimmer_temperatur", "sensor.steckdose_temperatur"]);
  });
  it("sendet bei Änderung und im Takt, und der Baukasten lässt die Automation in Ruhe", () => {
    const a = buildSensorAutomation(trv, "sensor.schlafzimmer_temperatur", "Schlaf {{ x }}");
    expect(sensorOf(JSON.parse(JSON.stringify(a)))).toBe("sensor.schlafzimmer_temperatur");
    expect(a.alias).toBe("Raumfühler: Schlaf  x ");
    expect((a.triggers as { id: string }[]).map((t) => t.id)).toEqual(["wert", "takt", "ausfall"]);
    expect(parse(a)).toBeNull();
    // HA gibt sehr kleine Zahlen (2.7e-07) als Text weiter – ohne Runden bräche der Vergleich ab
    expect(JSON.stringify(a)).toMatch(/3600\) \| round\(3\)/);
  });
  it("weist auf fehlende und angehaltene Übertragung hin", () => {
    const feed: Feed = { climate: trv.climate, room: "Schlafzimmer", select: trv.select, automation: "automation.r" };
    const titles = (sel: string, auto: string) =>
      findAlerts({ ...s, [trv.select]: e(trv.select, sel), "automation.r": e("automation.r", auto) }, watchList([], {}), {}, [], (i) => i, [feed]).map((x) => x.title);
    expect(titles("remote_temperature", "on")).toEqual([]);
    expect(titles("external", "off")).toEqual(["Raumfühler angehalten"]);
    expect(titles("remote_source_offline", "on")).toEqual(["Raumfühler fehlt"]);
    expect(titles("unavailable", "on")).toEqual([]);
    expect(titles("local_temperature", "off")).toEqual([]);
  });
});

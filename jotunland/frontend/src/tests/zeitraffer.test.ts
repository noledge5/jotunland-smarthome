import { describe, expect, it } from "vitest";
import type { HassEntities, HassEntity } from "home-assistant-js-websocket";
import { LAPSE_STEP, LAPSE_STEPS, lapseStart, loadPast, readIds, statesAt } from "../lapse";
import { planPanes, sceneOf } from "../scene";

const e = (id: string, state: string | number, attributes: Record<string, unknown> = {}) => ({ entity_id: id, state: String(state), attributes }) as unknown as HassEntity;
const states = (...list: HassEntity[]): HassEntities => Object.fromEntries(list.map((x) => [x.entity_id, x]));

describe("Zeitraffer", () => {
  it("umfasst 24 Stunden in vollen zehn Minuten und endet nicht vor jetzt", () => {
    const now = new Date(2026, 11, 23, 14, 23, 11).getTime(), from = lapseStart(now);
    expect(new Date(from).toTimeString().slice(0, 5)).toBe("14:30");
    expect(from + (LAPSE_STEPS - 1) * LAPSE_STEP).toBeLessThanOrEqual(now);
    expect(from + LAPSE_STEPS * LAPSE_STEP).toBeGreaterThanOrEqual(now);
  });

  it("merkt sich genau die Entitäten, die das Bild liest", () => {
    const s = states(e("sensor.pv", 1000), e("sensor.soc", 50), e("person.a", "home"), e("sensor.egal", 1));
    const plan = planPanes([], []);
    expect(readIds(s, (x) => sceneOf(x, { "energy.pv_power": "sensor.pv", "energy.battery_soc": "sensor.soc", "energy.grid": "sensor.fehlt" }, plan)).sort()).toEqual(["person.a", "sensor.pv", "sensor.soc"]);
  });

  const now = states(e("sensor.pv", 3, { unit_of_measurement: "kW" }), e("climate.bad", "heat", { hvac_action: "idle" }), e("light.flur", "on"));
  const past = {
    "sensor.pv": [{ t: 100, s: "0" }, { t: 200, s: "1.5" }, { t: 300, s: "2" }],
    "climate.bad": [{ t: 100, s: "heat", a: { hvac_action: "heating" } }, { t: 250, s: "off", a: { hvac_action: "off" } }],
    "sensor.geloescht": [{ t: 100, s: "1" }],
  };
  it("zeigt jeden Wert so, wie er damals galt", () => {
    expect([100, 199, 200, 260, 999].map((t) => statesAt(now, past, t)["sensor.pv"].state)).toEqual(["0", "0", "1.5", "1.5", "2"]);
    expect(statesAt(now, past, 200)["sensor.pv"].attributes.unit_of_measurement).toBe("kW");
    expect(statesAt(now, past, 200)["climate.bad"].attributes.hvac_action).toBe("heating");
    expect(statesAt(now, past, 250)["climate.bad"]).toMatchObject({ state: "off", attributes: { hvac_action: "off" } });
  });
  it("gibt nie einen heutigen Wert als damaligen aus", () => {
    const s = statesAt(now, { ...past, "light.flur": [] }, 50);
    expect(s["sensor.pv"].state).toBe("unavailable"); // vor der ersten Aufzeichnung
    expect(s["light.flur"].state).toBe("unavailable"); // gar nicht aufgezeichnet
    expect(statesAt(now, past, 200)["light.flur"]).toBeUndefined(); // nicht geladen
    expect(s["sensor.geloescht"]).toBeUndefined();
  });

  it("holt Thermostate und Wetter mit Attributen, alles andere sparsam ohne", async () => {
    const calls: Record<string, unknown>[] = [];
    const ws = async <T,>(m: Record<string, unknown>) => {
      calls.push(m);
      return Object.fromEntries((m.entity_ids as string[]).map((id) => [id, [{ s: "x", lu: 1000, a: { temperature: 5 } }]])) as T;
    };
    const p = await loadPast(ws, ["sensor.zeitraffer", "weather.zuhause", "climate.bad"], 1_000_000);
    expect(calls.map((c) => [(c.entity_ids as string[]).join(), c.no_attributes])).toEqual([["sensor.zeitraffer", true], ["weather.zuhause,climate.bad", false]]);
    expect(p["weather.zuhause"]).toEqual([{ t: 1_000_000, s: "x", a: { temperature: 5 } }]);
    expect(p["sensor.zeitraffer"][0].s).toBe("x");
  });
});

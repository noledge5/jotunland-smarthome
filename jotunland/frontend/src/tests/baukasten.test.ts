import { describe, expect, it } from "vitest";
import type { HassEntities, HassEntity } from "home-assistant-js-websocket";
import { AWAY, build, complete, counterpart, describeAction, describeTrigger, LOG_NAME, MELDEN, parse, ready, suggestAlias, SURPLUS, type Model } from "../automation";
import { isRelease, pressesOf, pressLabel } from "../buttons";
import { deviceNames } from "../ha/store";
import { ieeeOf, planIds, reduceJoined, slugify, type Joined } from "../zigbee";
import { classify, type EntityInfo } from "../discovery";
import { proposeName } from "../views/NewDevice";

const e = (id: string, state: string, attributes: Record<string, unknown> = {}) => ({ entity_id: id, state, attributes }) as unknown as HassEntity;
const s: HassEntities = Object.fromEntries(
  [
    e("light.lampe", "off", { friendly_name: "Stehlampe" }),
    e("switch.pumpe", "off", { friendly_name: "Pumpe" }),
    e("climate.bad", "heat", { friendly_name: "Bad", hvac_modes: ["heat", "off"] }),
    e("binary_sensor.fenster", "off", { friendly_name: "Fenster Bad", device_class: "window" }),
    e("sensor.feuchte", "60", { friendly_name: "Feuchte Bad", unit_of_measurement: "%" }),
    e("input_select.modus", "Aus", { friendly_name: "Lademodus", options: ["Aus", "Sofort"] }),
    e(SURPLUS, "0", { unit_of_measurement: "W" }),
    e(MELDEN, "off"),
  ].map((x) => [x.entity_id, x]),
);

const full: Model = {
  alias: "Alles",
  triggers: [
    { k: "state", entity: "binary_sensor.fenster", to: "on", min: 15 },
    { k: "number", entity: "climate.bad", op: "below", value: 18.5, min: 0 },
    { k: "time", at: "06:30" },
    { k: "sun", event: "sunset", offset: -45 },
    { k: "state", entity: AWAY, to: "off", min: 0 },
    { k: "button", device: "abc123", press: { domain: "mqtt", type: "action", subtype: "double" } },
  ],
  conditions: [
    { k: "time", from: "22:00", to: "06:00" },
    { k: "days", days: ["mon", "sun"] },
    { k: "dark", dark: true },
    { k: "state", entity: "light.lampe", to: "off" },
    { k: "number", entity: "sensor.feuchte", op: "above", value: 65 },
  ],
  actions: [
    { k: "do", entity: "light.lampe", service: "turn_on", value: 40 },
    { k: "do", entity: "climate.bad", service: "set_temperature", value: 21.5 },
    { k: "do", entity: "climate.bad", service: "set_hvac_mode", value: "off" },
    { k: "do", entity: "input_select.modus", service: "select_option", value: "Sofort" },
    { k: "wait", min: 90 },
    { k: "notify", title: "Bad", message: "Hallo" },
  ],
};

describe("Baukasten", () => {
  it("liest zurück, was er gespeichert hat", () => {
    expect(parse(build(full, s))).toEqual(full);
    expect(parse(JSON.parse(JSON.stringify(build(full, {}))))).toEqual(full); // ohne Melde-Skript
  });
  it("schreibt die Entscheidung mit Grund ins Logbuch, ohne Vorlagen-Klammern", () => {
    const c = build({ alias: "Test {{ x }}", triggers: [{ k: "time", at: "22:00" }], conditions: [], actions: [{ k: "do", entity: "light.lampe", service: "turn_off" }] }, s);
    expect((c.actions as unknown[])[0]).toEqual({ action: "logbook.log", data: { name: LOG_NAME, message: "Test  x : Stehlampe ausschalten – Um 22:00 Uhr", entity_id: "light.lampe" } });
  });
  it("wiederholt einen vorgeschlagenen Namen im Logbuch nicht", () => {
    const m: Model = { alias: "", triggers: [{ k: "time", at: "22:00" }], conditions: [], actions: [{ k: "do", entity: "light.lampe", service: "turn_off" }] };
    const c = build({ ...m, alias: suggestAlias(m, s) }, s) as unknown as { actions: { data: { message: string } }[] };
    expect(c.actions[0].data.message).toBe("Stehlampe ausschalten – Um 22:00 Uhr");
  });
  it("versteht die Schreibweise des HA-Editors", () => {
    const m = parse({
      id: "1", alias: "A", description: "", mode: "single",
      triggers: [{ trigger: "state", entity_id: ["binary_sensor.a", "binary_sensor.b"], to: ["on"], for: { hours: 0, minutes: 5, seconds: 0 } }],
      conditions: [{ condition: "time", after: "08:00:00", before: "20:00:00", weekday: ["mon"] }],
      actions: [{ action: "light.turn_on", metadata: {}, data: {}, target: { entity_id: ["light.a", "light.b"] } }],
    });
    expect(m?.triggers).toHaveLength(2);
    expect(m?.triggers[0]).toEqual({ k: "state", entity: "binary_sensor.a", to: "on", min: 5 });
    expect(m?.conditions).toEqual([{ k: "time", from: "08:00", to: "20:00" }, { k: "days", days: ["mon"] }]);
    expect(m?.actions).toHaveLength(2);
  });
  it("lässt die Finger von allem, was er nicht ganz darstellen kann", () => {
    const base = { alias: "x", triggers: [{ trigger: "time", at: "08:00:00" }], conditions: [], actions: [{ action: "light.turn_on", target: { entity_id: "light.a" } }] };
    expect(parse(base)).not.toBeNull();
    const bad: Record<string, unknown>[] = [
      { use_blueprint: { path: "x" } },
      { variables: { a: 1 } },
      { triggers: [{ trigger: "time", at: "08:00:00", id: "morgens" }] },
      { triggers: [{ trigger: "time", at: "input_datetime.wecker" }] },
      { triggers: [{ trigger: "state", entity_id: "light.a" }] },
      { triggers: [{ trigger: "state", entity_id: "light.a", from: "off", to: "on" }] },
      { triggers: [{ trigger: "numeric_state", entity_id: "sensor.a", above: 1, below: 5 }] },
      { triggers: [{ trigger: "numeric_state", entity_id: "sensor.a", above: "input_number.x" }] },
      { triggers: [{ trigger: "mqtt", topic: "x" }] },
      { triggers: [{ trigger: "device", device_id: "a", domain: "light", type: "turned_on", entity_id: "light.a" }] },
      { triggers: [{ trigger: "device", device_id: "a", domain: "mqtt", type: "action", subtype: "single", for: "00:00:05" }] },
      { triggers: [{ trigger: "device", device_id: "a", domain: "mqtt" }] },
      { conditions: [{ condition: "or", conditions: [] }] },
      { conditions: [{ condition: "state", entity_id: "light.a", state: ["on", "off"] }] },
      { conditions: ["{{ true }}"] },
      { actions: [{ action: "light.turn_on", target: { area_id: "bad" } }] },
      { actions: [{ action: "light.turn_on", target: { entity_id: "light.a" }, data: { brightness_pct: 5, transition: 2 } }] },
      { actions: [{ action: "climate.set_temperature", target: { entity_id: "climate.a" }, data: { temperature: "{{ 20 }}" } }] },
      { actions: [{ action: "climate.set_temperature", target: { entity_id: "climate.a" } }] },
      { actions: [{ action: "homeassistant.turn_on", target: { entity_id: "light.a" } }] },
      { actions: [{ choose: [] }] },
      { actions: [{ action: "light.turn_on", target: { entity_id: "light.a" }, enabled: false }] },
    ];
    for (const b of bad) expect(parse({ ...base, ...b }), JSON.stringify(b)).toBeNull();
  });
  it("behält Beschreibung und Modus", () => {
    const m = parse({ alias: "x", description: "Notiz", mode: "queued", triggers: [], conditions: [], actions: [] })!;
    expect(build(m, s)).toMatchObject({ description: "Notiz", mode: "queued" });
  });
  it("beschreibt Schritte in ganzen Sätzen", () => {
    expect(describeTrigger(full.triggers[0], s)).toBe("Fenster Bad ist offen – seit 15 min");
    expect(describeTrigger({ k: "state", entity: "binary_sensor.fenster", to: "off", min: 0 }, s)).toBe("Fenster Bad wird geschlossen");
    expect(describeTrigger(full.triggers[1], s)).toBe("Bad unter 18,5 °C");
    expect(describeTrigger(full.triggers[3], s)).toBe("45 min vor Sonnenuntergang");
    expect(describeAction(full.actions[1], s)).toBe("Bad auf 21,5 °C");
    expect(describeAction(full.actions[2], s)).toBe("Bad ausschalten");
    expect(describeAction(full.actions[3], s)).toBe("Lademodus auf „Sofort“");
    expect(describeAction(full.actions[4], s)).toBe("90 min warten");
    expect(suggestAlias({ alias: "", triggers: [{ k: "sun", event: "sunset", offset: 0 }], conditions: [], actions: [{ k: "do", entity: "light.lampe", service: "turn_on" }] }, s)).toBe("Stehlampe einschalten · Bei Sonnenuntergang");
  });
  it("speichert nur Vollständiges", () => {
    expect(ready({ ...full, triggers: [] })).toBe(false);
    expect(ready({ ...full, actions: [{ k: "wait", min: 5 }] })).toBe(false);
    expect(complete({ k: "number", entity: "sensor.a", op: "above", value: NaN, min: 0 })).toBe(false);
    expect(complete({ k: "do", entity: "input_select.modus", service: "select_option" })).toBe(false);
    expect(ready(full)).toBe(true);
  });
  it("schlägt das Gegenstück vor", () => {
    const m: Model = { alias: "", triggers: [{ k: "number", entity: SURPLUS, op: "above", value: 1500, min: 10 }], conditions: [], actions: [{ k: "do", entity: "switch.pumpe", service: "turn_on" }] };
    expect(counterpart(m)).toMatchObject({ triggers: [{ op: "below", value: 100, min: 10 }], actions: [{ service: "turn_off" }] });
    expect(counterpart({ ...m, actions: [{ k: "notify", title: "", message: "x" }] })).toBeNull();
  });
});

describe("Taster", () => {
  const press = (subtype: string, type = "action") => ({ domain: "mqtt", type, subtype });
  it("benennt Tasten verständlich", () => {
    const words: [string, string, string?][] = [
      ["single", "Kurz drücken"], ["double", "Doppelt drücken"], ["long", "Lange halten"], ["hold", "Lange halten"], ["release", "Loslassen"],
      ["on", "„Ein“ drücken"], ["off", "„Aus“ drücken"], ["toggle", "„Umschalten“ drücken"],
      ["brightness_move_up", "„Heller“ lange halten"], ["brightness_up_click", "„Heller“ kurz drücken"], ["brightness_stop", "Dimmen: loslassen"],
      ["arrow_left_click", "Pfeil links kurz drücken"], ["arrow_right_hold", "Pfeil rechts lange halten"],
      ["1_single", "Taste 1 kurz drücken"], ["button_2_double", "Taste 2 doppelt drücken"], ["single_left", "Links kurz drücken"],
      ["on_press_release", "„Ein“ kurz drücken und loslassen"], ["off_hold_release", "„Aus“ nach langem Halten loslassen"],
      ["turn_on", "„Ein“ kurz drücken", "remote_button_short_press"], ["button_1", "Taste 1 lange halten", "remote_button_long_press"], ["button", "Doppelt drücken", "double"],
      ["flip90", "„flip90“"], ["rotate_left", "„rotate left“"],
    ];
    for (const [sub, text, type] of words) expect(pressLabel(press(sub, type)), sub).toBe(text);
    expect(pressLabel({ domain: "hue", type: "initial_press", subtype: 3 })).toBe("Taste 3 drücken");
  });
  it("trennt Tasten von Auslösern anderer Geräte", () => {
    const l = pressesOf([
      { platform: "device", domain: "mqtt", device_id: "a", type: "action", subtype: "single", discovery_id: "0x1 action_single", metadata: {} },
      { platform: "device", domain: "mqtt", device_id: "a", type: "action", subtype: "single" },
      { platform: "device", domain: "sensor", device_id: "a", type: "battery_level", entity_id: "123", metadata: { secondary: true } },
    ]);
    expect(l).toEqual([press("single")]);
    expect([press("release"), press("brightness_stop"), press("hold")].map(isRelease)).toEqual([true, true, false]);
  });
  it("beschreibt und speichert „Drücken schaltet um“", () => {
    deviceNames.set("abc123", "Taster Flur");
    const m: Model = { alias: "", triggers: [{ k: "button", device: "abc123", press: press("double") }], conditions: [], actions: [{ k: "do", entity: "light.lampe", service: "toggle" }] };
    expect(suggestAlias(m, s)).toBe("Stehlampe umschalten · Taster Flur: doppelt drücken");
    expect(build(m, s).triggers).toEqual([{ trigger: "device", device_id: "abc123", ...press("double") }]);
    expect(counterpart(m)).toBeNull();
    expect(ready({ ...m, triggers: [{ k: "button", device: "abc123", press: {} }] })).toBe(false);
    expect(describeTrigger({ k: "button", device: "weg", press: press("on") }, s)).toBe("Unbekannter Taster: „Ein“ drücken");
  });
});

describe("Anlernen", () => {
  const ieee = "0x00124b002a1b3c4d";
  it("verfolgt ein Gerät bis es bereit ist", () => {
    const ev = (type: string, data: Record<string, unknown> = {}) => ({ type, data: { ieee_address: ieee, friendly_name: ieee, ...data } });
    let l: Joined[] = [];
    for (const [x, stage] of [
      [ev("device_joined"), "joined"], [ev("device_interview", { status: "started" }), "interview"], [ev("device_interview", { status: "failed" }), "failed"],
      [ev("device_interview", { status: "started" }), "interview"], [ev("device_interview", { status: "successful", supported: true, definition: { vendor: "SONOFF", model: "SNZB-04P" } }), "ready"], [ev("device_joined"), "ready"], [ev("device_announce"), "ready"],
    ] as const) {
      l = reduceJoined(l, x);
      expect(l).toHaveLength(1);
      expect(l[0].stage).toBe(stage);
    }
    expect(l[0].model).toBe("SNZB-04P");
    expect(reduceJoined(l, ev("device_leave"))).toHaveLength(0);
  });
  it("macht IDs wie Home Assistant", () => {
    expect(slugify("Fenster Büro Süd ß")).toBe("fenster_buro_sud_ss");
    expect(ieeeOf({ id: "a", identifiers: [["mqtt", `zigbee2mqtt_${ieee}`]] })).toBe(ieee);
  });
  it("ersetzt nur den technischen Anfang und weicht vergebenen IDs aus", () => {
    const list = [`binary_sensor.${ieee}_contact`, `sensor.${ieee}_battery`, "sensor.eigener_name"];
    expect(planIds(list, [ieee], "Fenster Büro", (id) => id === "sensor.fenster_buro_battery")).toEqual({
      [list[0]]: "binary_sensor.fenster_buro_contact",
      [list[1]]: "sensor.fenster_buro_battery_2",
    });
    expect(planIds(["light.fenster_buro"], ["Fenster Büro"], "Fenster Büro", () => false)).toEqual({});
  });
  it("erkennt Steckdosen ohne Strommessung und Kontakte für Fenster und Tür", () => {
    const battery = [{ id: "sensor.x_battery", domain: "sensor", deviceClass: "battery" }] as unknown as EntityInfo[];
    expect(classify(battery, "sonoff wireless button mqtt")).toBe("remote");
    expect(classify(battery, "aqara wireless mini switch mqtt")).toBe("remote");
    const i = (id: string, deviceClass = "") => ({ id, domain: id.split(".")[0], deviceClass }) as unknown as EntityInfo;
    expect(classify([i("switch.a")], "sonoff zigbee smart plug s26r2zb")).toBe("plug");
    expect(classify([i("switch.a")], "aqara wall switch")).toBe("switch");
    expect(classify([i("binary_sensor.a", "door")], "aqara door and window sensor")).toBe("window");
    expect(classify([i("binary_sensor.a", "door")], "haustuer")).toBe("door");
  });
  it("nummeriert doppelte Namen", () => {
    expect(proposeName("Fenster", "Büro", ["fenster büro", "Fenster Büro 2"])).toBe("Fenster Büro 3");
  });
});

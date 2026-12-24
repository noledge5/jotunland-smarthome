import { describe, expect, it } from "vitest";
import type { HassEntities, HassEntity } from "home-assistant-js-websocket";
import { AWAY, build, complete, counterpart, describeAction, describeCond, describeTrigger, HOME, LOG_NAME, MELDEN, minutes, nextGap, parse, previewText, ready, suggestAlias, SURPLUS, type Cond, type Model } from "../automation";
import { blockedBy, hints, holds, liveRead, neededSeries, simulate, type Past } from "../simulate";
import { isRelease, pressesOf, pressLabel } from "../buttons";
import { deviceNames } from "../ha/store";
import { ieeeOf, planIds, reduceJoined, slugify, type Joined } from "../zigbee";
import { classify, type EntityInfo } from "../discovery";
import { proposeName } from "../views/NewDevice";

const e = (id: string, state: string, attributes: Record<string, unknown> = {}) => ({ entity_id: id, state, attributes }) as unknown as HassEntity;
const s: HassEntities = Object.fromEntries(
  [
    e("light.lampe", "off", { friendly_name: "Stehlampe" }),
    e("light.decke", "on", { friendly_name: "Deckenlicht" }),
    e("binary_sensor.flur", "off", { friendly_name: "Bewegung Flur", device_class: "motion" }),
    e("binary_sensor.kueche", "off", { friendly_name: "Fenster Küche", device_class: "window" }),
    e("binary_sensor.buero", "off", { friendly_name: "Fenster Büro", device_class: "window" }),
    e("binary_sensor.flurfenster", "off", { friendly_name: "Fenster Flur", device_class: "window" }),
    e(HOME, "2"),
    e("sun.sun", "below_horizon"),
    e("switch.pumpe", "off", { friendly_name: "Pumpe" }),
    e("climate.bad", "heat", { friendly_name: "Bad", hvac_modes: ["heat", "off"], current_temperature: 20.5 }),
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
    { k: "state", entity: "binary_sensor.fenster", more: ["binary_sensor.kueche"], to: "on", min: 0.5 },
  ],
  conditions: [
    { k: "time", from: "22:00", to: "06:00" },
    { k: "days", days: ["mon", "sun"] },
    { k: "dark", dark: true },
    { k: "state", entity: "light.lampe", to: "off" },
    { k: "state", entity: "binary_sensor.fenster", more: ["binary_sensor.kueche"], to: "off" },
    { k: "state", entity: "binary_sensor.fenster", more: ["binary_sensor.kueche"], any: true, to: "on" },
    { k: "number", entity: "sensor.feuchte", op: "above", value: 65 },
    { k: "pause", min: 120 },
  ],
  actions: [
    { k: "do", entity: "light.lampe", more: ["light.decke"], service: "turn_on", value: 40, kelvin: 2700 },
    { k: "until", test: { k: "state", entity: "binary_sensor.flur", to: "off" }, min: 3, max: 120 },
    { k: "until", test: { k: "state", entity: "input_select.modus", more: ["input_select.b"], to: 'Min "+" PV' }, min: 0, max: 30, stop: true },
    { k: "until", test: { k: "number", entity: "climate.bad", op: "above", value: 21.5 }, min: 0, max: 60 },
    { k: "until", test: { k: "number", entity: "sensor.feuchte", op: "below", value: -5 }, min: 0, max: 60 },
    { k: "do", entity: "climate.bad", service: "set_temperature", value: 21.5 },
    { k: "do", entity: "climate.bad", service: "set_hvac_mode", value: "off" },
    { k: "do", entity: "input_select.modus", service: "select_option", value: "Sofort" },
    { k: "wait", min: 90 },
    { k: "notify", title: "Bad", message: "[Gerät]: [Wert] um [Uhrzeit], Feuchte [sensor.feuchte], Bad [climate.bad], [keiner] {{ eigene }}" },
  ],
};

describe("Baukasten", () => {
  it("liest zurück, was er gespeichert hat", () => {
    expect(parse(build(full, s))).toEqual(full);
    expect(parse(JSON.parse(JSON.stringify(build(full, {}))))).toEqual(full); // ohne Melde-Skript
    // „Eines genügt“ steht als „or“ darin, die Pause gilt trotzdem immer
    const either: Model = { ...full, any: true };
    expect(parse(build(either, s))).toEqual(either);
    expect((build(either, s).conditions as { condition: string }[]).map((c) => c.condition)).toEqual(["or", "template"]);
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
    expect(m?.triggers).toEqual([{ k: "state", entity: "binary_sensor.a", more: ["binary_sensor.b"], to: "on", min: 5 }]);
    expect(m?.conditions).toEqual([{ k: "time", from: "08:00", to: "20:00" }, { k: "days", days: ["mon"] }]);
    expect(m?.actions).toEqual([{ k: "do", entity: "light.a", more: ["light.b"], service: "turn_on" }]);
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
      { conditions: [{ condition: "or", conditions: [{ condition: "time", after: "08:00:00", before: "20:00:00", weekday: ["mon"] }, { condition: "state", entity_id: "light.a", state: "on" }] }] },
      { conditions: [{ condition: "or", conditions: [{ condition: "state", entity_id: "light.a", state: "on" }, { condition: "state", entity_id: "light.b", state: "on" }] }, { condition: "state", entity_id: "light.c", state: "on" }] },
      { conditions: [{ condition: "template", value_template: "{{ is_state('light.a', 'on') }}" }] },
      { conditions: [{ condition: "numeric_state", entity_id: "climate.a", above: 5 }] },
      { conditions: [{ condition: "numeric_state", entity_id: "sensor.a", attribute: "x", above: 5 }] },
      { actions: [{ wait_template: "{{ is_state('light.a', 'on') }}", timeout: "00:05:00" }] },
      { actions: [{ wait_template: '{{ is_state("light.a", "on") or is_state("light.b", "on") }}', timeout: "00:05:00" }] },
      { actions: [{ wait_template: '{{ is_state("light.a", "on") }}' }] },
      { actions: [{ action: "light.turn_on", target: { entity_id: "light.a" }, data: { brightness_pct: 5, color_temp_kelvin: "{{ 2700 }}" } }] },
      { actions: [{ action: "switch.turn_on", target: { entity_id: "switch.a" }, data: { color_temp_kelvin: 2700 } }] },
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
    expect(full.actions.map((a) => describeAction(a, s))).toEqual([
      "Stehlampe und Deckenlicht einschalten (40 %, warmweiß)",
      "Warten, bis Bewegung Flur keine Bewegung erkennt – seit 3 min",
      "Warten, bis Lademodus und input_select.b „Min \"+\" PV“ sind",
      "Warten, bis Bad über 21,5 °C liegt",
      "Warten, bis Feuchte Bad unter -5 % liegt",
      "Bad auf 21,5 °C",
      "Bad ausschalten",
      "Lademodus auf „Sofort“",
      "90 min warten",
      "Meldung: „[Gerät]: [Wert] um [Uhrzeit], Feuchte [Feuchte Bad], Bad [Bad], [keiner] {{ eigene }}“",
    ]);
    expect(full.conditions.map((c) => describeCond(c, s))).toEqual([
      "Zwischen 22:00 und 06:00 Uhr", "Am Mo, So", "Es ist dunkel", "Stehlampe ist aus", "Fenster Bad und Fenster Küche sind zu", "Fenster Bad oder Fenster Küche ist offen", "Feuchte Bad über 65 %", "Höchstens einmal in 2 Std.",
    ]);
    const windows = ["binary_sensor.kueche", "binary_sensor.buero", "binary_sensor.flurfenster"];
    expect(describeTrigger({ k: "state", entity: "binary_sensor.fenster", more: windows, to: "on", min: 0 }, s)).toBe("Fenster Bad, Fenster Küche oder 2 weitere wird geöffnet");
    const gone = { k: "number", entity: HOME, op: "below", value: 1 } as const, there = { ...gone, op: "above", value: 0 } as const;
    expect([describeTrigger({ ...gone, min: 0 }, s), describeTrigger({ ...gone, min: 10 }, s), describeTrigger({ ...there, min: 0 }, s), describeCond(gone, s), describeCond(there, s)]).toEqual(["Der Letzte geht", "Niemand ist mehr da – seit 10 min", "Der Erste kommt nach Hause", "Niemand ist da", "Jemand ist da"]);
    expect([0.5, 1, 1.5, 60, 90, 120, 150, 1440].map(minutes)).toEqual(["30 s", "1 min", "1,5 min", "1 Std.", "90 min", "2 Std.", "2 Std. 30 min", "24 Std."]);
    expect(suggestAlias({ alias: "", triggers: [{ k: "sun", event: "sunset", offset: 0 }], conditions: [], actions: [{ k: "do", entity: "light.lampe", service: "turn_on" }] }, s)).toBe("Stehlampe einschalten · Bei Sonnenuntergang");
  });
  it("speichert nur Vollständiges", () => {
    expect(ready({ ...full, triggers: [] })).toBe(false);
    expect(ready({ ...full, actions: [{ k: "wait", min: 5 }] })).toBe(false);
    expect(complete({ k: "number", entity: "sensor.a", op: "above", value: NaN, min: 0 })).toBe(false);
    expect(complete({ k: "do", entity: "input_select.modus", service: "select_option" })).toBe(false);
    expect(ready(full)).toBe(true);
  });
  it("führt zum nächsten offenen Schritt", () => {
    expect(nextGap({ alias: "", triggers: [], conditions: [], actions: [] })).toMatchObject({ part: "triggers", i: -1 });
    expect(nextGap({ ...full, conditions: [...full.conditions, { k: "days", days: [] }] })).toEqual({ part: "conditions", i: full.conditions.length, text: "Tage wählen" });
    expect(nextGap({ ...full, actions: [{ k: "do", entity: "", service: "" }] })).toEqual({ part: "actions", i: 0, text: "Gerät wählen" });
    expect(nextGap({ ...full, actions: [{ k: "wait", min: 5 }] })).toMatchObject({ part: "actions", i: -1 });
  });
  it("zeigt, wie die Meldung ankäme", () => {
    const text = previewText("[Gerät] steht offen. Bad [climate.bad], Feuchte [sensor.feuchte] [x]", full, s);
    expect(text).toBe("Fenster Bad steht offen. Bad 20,5 °C, Feuchte 60 % [x]");
  });
  it("hält vorgeschlagene Namen kurz, auch bei vielen Geräten", () => {
    const windows = ["binary_sensor.kueche", "binary_sensor.buero"];
    const m: Model = { alias: "", triggers: [{ k: "state", entity: "binary_sensor.fenster", more: windows, to: "on", min: 5 }], conditions: [], actions: [{ k: "do", entity: "light.lampe", more: ["light.decke"], service: "turn_on" }] };
    expect(suggestAlias(m, s)).toBe("Stehlampe und Deckenlicht einschalten · Fenster Bad +2 ist offen");
    expect(describeTrigger(m.triggers[0], s)).toBe("Fenster Bad, Fenster Küche oder Fenster Büro ist offen – seit 5 min");
  });
  it("schlägt das Gegenstück vor", () => {
    const m: Model = { alias: "", triggers: [{ k: "number", entity: SURPLUS, op: "above", value: 1500, min: 10 }], conditions: [], actions: [{ k: "do", entity: "switch.pumpe", service: "turn_on" }] };
    expect(counterpart(m)).toMatchObject({ triggers: [{ op: "below", value: 100, min: 10 }], actions: [{ service: "turn_off" }] });
    expect(counterpart({ ...m, actions: [{ k: "notify", title: "", message: "x" }] })).toBeNull();
    expect(counterpart({ ...m, triggers: [{ k: "number", entity: HOME, op: "below", value: 1, min: 10 }], actions: [{ k: "do", entity: AWAY, service: "turn_on" }] })).toMatchObject({ triggers: [{ op: "above", value: 0, min: 0 }], actions: [{ service: "turn_off" }] });
    // Bei mehreren Auslösern ist nicht klar, was das Gegenteil wäre
    expect(counterpart({ ...m, triggers: [{ k: "state", entity: "binary_sensor.fenster", more: ["binary_sensor.kueche"], to: "on", min: 0 }] })).toBeNull();
  });
});

describe("Rückblick und Hinweise", () => {
  // Montag, 14.12.2026, Ortszeit
  const at = (day: number, h: number, min = 0, sec = 0) => new Date(2026, 11, 14 + day, h, min, sec).getTime();
  const from = at(0, 0), to = at(6, 23, 59);
  const run = (m: Partial<Model>, past: Past) => simulate({ triggers: [], conditions: [], ...m }, past, from, to);
  const times = (l: ReturnType<typeof run>, all = false) => l.filter((x) => all || x.stop === undefined).map((x) => (x.t - from) / 60_000);

  it("zählt Zustände nur beim Wechsel und erst nach der Dauer", () => {
    const past: Past = { "binary_sensor.fenster": [
      { t: from, s: "on" }, // stand schon offen
      { t: at(0, 1), s: "off" }, { t: at(0, 2), s: "on" }, { t: at(0, 2, 5), s: "off" }, // zu kurz
      { t: at(0, 3), s: "on" }, { t: at(0, 3, 30), s: "off" },
      { t: at(0, 4), s: "unavailable" }, { t: at(0, 4, 1), s: "on" }, // Funkloch ist kein Öffnen
      { t: at(0, 5), s: "off" },
    ] };
    const t = { k: "state", entity: "binary_sensor.fenster", to: "on" } as const;
    expect(times(run({ triggers: [{ ...t, min: 15 }] }, past))).toEqual([195]);
    expect(times(run({ triggers: [{ ...t, min: 0 }] }, past))).toEqual([120, 180]);
  });
  it("startet bei Messwerten nur beim Überschreiten", () => {
    const past: Past = { "sensor.feuchte": [{ t: from, s: "70" }, { t: at(0, 1), s: "72" }, { t: at(0, 2), s: "60" }, { t: at(0, 3), s: "unavailable" }, { t: at(0, 4), s: "66" }, { t: at(0, 4, 5), s: "80" }, { t: at(0, 5), s: "65" }, { t: at(0, 6), s: "66" }, { t: at(0, 6, 5), s: "unavailable" }, { t: at(0, 7), s: "67" }] };
    const t = { k: "number", entity: "sensor.feuchte", op: "above", value: 65 } as const;
    expect(times(run({ triggers: [{ ...t, min: 0 }] }, past))).toEqual([240, 360]);
    // um 6 Uhr bricht das Funkloch die 10 Minuten ab, danach fehlt der neue Anlauf
    expect(times(run({ triggers: [{ ...t, min: 10 }] }, past))).toEqual([250]);
  });
  it("nimmt bei Thermostaten die Raumtemperatur", () => {
    const m = { triggers: [{ k: "number", entity: "climate.bad", op: "below", value: 18, min: 0 }], conditions: [{ k: "state", entity: "climate.bad", to: "heat" }] } as const;
    expect(neededSeries(m as unknown as Model)).toEqual(["climate.bad#temp", "climate.bad"]);
    expect(times(run(m as unknown as Model, { "climate.bad#temp": [{ t: from, s: "19" }, { t: at(1, 0), s: "17.5" }], "climate.bad": [{ t: from, s: "heat" }] }))).toEqual([1440]);
  });
  it("prüft Bedingungen zum Zeitpunkt des Auslösers", () => {
    const daily: Model["triggers"] = [{ k: "time", at: "18:00" }];
    const sun: Past = { "sun.sun": Array.from({ length: 7 }, (_, d) => [{ t: at(d, 8), s: "above_horizon" }, { t: at(d, d < 3 ? 17 : 19), s: "below_horizon" }]).flat() };
    const day = (l: ReturnType<typeof run>) => times(l).map((x) => Math.floor(x / 1440));
    expect(day(run({ triggers: daily }, {}))).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(day(run({ triggers: daily, conditions: [{ k: "dark", dark: true }] }, sun))).toEqual([0, 1, 2]);
    expect(day(run({ triggers: daily, conditions: [{ k: "days", days: ["mon", "sun"] }] }, {}))).toEqual([0, 6]);
    const both: Cond[] = [{ k: "dark", dark: true }, { k: "days", days: ["sun"] }];
    expect(day(run({ triggers: daily, conditions: both }, sun))).toEqual([]);
    expect(run({ triggers: daily, conditions: both }, sun).map((x) => x.stop)).toEqual([1, 1, 1, 0, 0, 0, 0]);
    expect(day(run({ triggers: daily, conditions: both, any: true }, sun))).toEqual([0, 1, 2, 6]);
    expect(day(run({ triggers: daily, conditions: [{ k: "pause", min: 2880 }] }, {}))).toEqual([0, 2, 4, 6]);
    expect(day(run({ triggers: daily, conditions: [...both, { k: "pause", min: 2880 }], any: true }, sun))).toEqual([0, 2, 6]);
    expect(day(run({ triggers: [{ k: "sun", event: "sunset", offset: -30 }] }, sun))).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(times(run({ triggers: [{ k: "sun", event: "sunset", offset: -30 }] }, sun))[0]).toBe(16.5 * 60);
  });
  it("rechnet Zeitfenster wie Home Assistant", () => {
    const night: Cond = { k: "time", from: "22:00", to: "06:00" }, none = () => undefined;
    expect([21, 22, 3, 6].map((h) => holds(night, none, at(0, h)))).toEqual([false, true, true, false]);
    expect([5, 6, 21, 22].map((h) => holds({ ...night, from: "06:00", to: "22:00" }, none, at(0, h)))).toEqual([false, true, true, false]);
  });
  it("sagt, was gerade gilt", () => {
    const m = { conditions: [{ k: "dark", dark: true }, { k: "state", entity: "light.lampe", more: ["light.decke"], to: "off" }] } as Pick<Model, "conditions">;
    expect(blockedBy(m, liveRead(s), Date.now())).toBe(1);
    expect(blockedBy({ conditions: [m.conditions[0], { ...m.conditions[1], any: true } as Cond] }, liveRead(s), Date.now())).toBe(-1);
    expect(blockedBy({ ...m, any: true }, liveRead(s), Date.now())).toBe(-1);
    expect(holds({ k: "number", entity: "climate.bad", op: "above", value: 20 }, liveRead(s), 0)).toBe(true);
  });
  it("findet Denkfehler", () => {
    const say = (m: Partial<Model>) => hints({ alias: "", triggers: [], conditions: [], actions: [], ...m }, s).map((h) => `${h.part}${h.i} ${h.tone}: ${h.text}`);
    expect(say({ triggers: [{ k: "time", at: "23:00" }, { k: "time", at: "12:00" }], conditions: [{ k: "time", from: "08:00", to: "20:00" }] })).toEqual(["triggers0 warn: Liegt außerhalb von 08:00–20:00 Uhr – so startet er nie."]);
    expect(say({ triggers: [{ k: "time", at: "23:00" }], conditions: [{ k: "time", from: "08:00", to: "20:00" }, { k: "dark", dark: true }], any: true })).toEqual([]);
    expect(say({ triggers: [{ k: "sun", event: "sunset", offset: -30 }], conditions: [{ k: "dark", dark: true }] })[0]).toContain("noch hell");
    expect(say({ triggers: [{ k: "sun", event: "sunset", offset: 30 }], conditions: [{ k: "dark", dark: true }] })).toEqual([]);
    expect(say({ triggers: [{ k: "sun", event: "sunrise", offset: 0 }], conditions: [{ k: "dark", dark: false }] })[0]).toContain("wechselt");
    expect(say({ triggers: [{ k: "number", entity: "sensor.feuchte", op: "above", value: 50, min: 0 }] })[0]).toContain("schon darüber");
    expect(say({ conditions: [{ k: "state", entity: "light.lampe", to: "on" }, { k: "state", entity: "light.lampe", to: "off" }] })).toEqual(["conditions1 warn: Widerspricht einer Bedingung darüber – so läuft er nie."]);
    expect(say({ conditions: [{ k: "number", entity: "sensor.feuchte", op: "above", value: 60 }, { k: "number", entity: "sensor.feuchte", op: "below", value: 50 }] })).toHaveLength(1);
    expect(say({ conditions: [{ k: "number", entity: "sensor.feuchte", op: "above", value: 40 }, { k: "number", entity: "sensor.feuchte", op: "below", value: 50 }] })).toHaveLength(0);
    expect(say({ actions: [{ k: "do", entity: "light.weg", service: "turn_on" }, { k: "wait", min: 5 }] })).toEqual(["actions0 warn: light.weg gibt es in Home Assistant nicht mehr.", "actions1 info: Danach kommt kein Schritt mehr. Was soll nach dem Warten passieren?"]);
    expect(say({ triggers: [{ k: "state", entity: "light.lampe", to: "on", min: 0 }], actions: [{ k: "do", entity: "light.lampe", service: "toggle" }] })[0]).toContain("endlos");
    expect(say({ conditions: [{ k: "time", from: "22:00", to: "06:00" }, { k: "days", days: ["fri"] }] })).toEqual(["conditions1 info: Nach Mitternacht zählt schon der nächste Tag."]);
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
      // Wandschalter und Fernbedienungen mit mehreren Kanälen
      ["hold_top", "Oben lange halten"], ["double_center_right", "Mitte und rechts doppelt drücken"], ["single_all", "Alle Tasten kurz drücken"], ["brightness_move_up_l2", "Taste 2 „Heller“ lange halten"],
      ["press_1_and_3", "Taste 1 und 3 drücken"], ["input_2_hold", "Eingang 2 lange halten"], ["scene_3", "Szene 3 drücken"], ["recall_1", "Szene 1 drücken"], ["dots_2_long_press", "Punkte-Taste 2 lange halten"],
      ["color_temperature_move_up", "„Lichtfarbe +“ lange halten"], ["color_temperature_move_stop", "Lichtfarbe: loslassen"], ["rotate_left", "Nach links drehen"], ["arm_all_zones", "„Alarm scharf“ drücken"],
      ["flip90", "„flip90“"], ["color_loop_set", "„color loop set“"],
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

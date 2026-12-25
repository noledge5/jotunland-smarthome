import { afterEach, describe, expect, it, vi } from "vitest";
import type { HassEntities, HassEntity } from "home-assistant-js-websocket";
import { AWAY, build, describeStop, entitiesOf, fillSame, HOME, nextGap, parse, ready, SURPLUS, wantOf, type Model, type Step } from "../automation";
import { buildInfos, type EntityInfo } from "../discovery";
import { modelOf, RECIPES, recipesFor, recipesForButton, shownRecipes } from "../recipes";
import { liveLines } from "../live";
import { envelope, stepFor } from "../components/Threshold";
import { resultOf } from "../components/Runs";
import { store } from "../ha/store";

const e = (id: string, state: string, attributes: Record<string, unknown> = {}) => ({ entity_id: id, state, attributes }) as unknown as HassEntity;
const s: HassEntities = Object.fromEntries(
  [
    e("light.lampe", "off", { friendly_name: "Stehlampe" }),
    e("light.decke", "on", { friendly_name: "Deckenlicht" }),
    e("switch.wasch", "on", { friendly_name: "Waschmaschine" }),
    e("sensor.wasch", "3", { friendly_name: "Waschmaschine Leistung", device_class: "power", unit_of_measurement: "W" }),
    e("binary_sensor.flur", "off", { friendly_name: "Bewegung Flur", device_class: "motion" }),
    e("binary_sensor.kueche", "on", { friendly_name: "Fenster Küche", device_class: "window" }),
    e("binary_sensor.bad", "off", { friendly_name: "Fenster Bad", device_class: "window" }),
    e("binary_sensor.keller", "off", { friendly_name: "Wassermelder", device_class: "moisture" }),
    e("binary_sensor.rauch", "off", { friendly_name: "Rauchmelder", device_class: "smoke" }),
    e("sensor.batterie_bad", "80", { friendly_name: "Fenster Bad Batterie", device_class: "battery", unit_of_measurement: "%" }),
    e("sensor.batterie_kueche", "12", { friendly_name: "Fenster Küche Batterie", device_class: "battery", unit_of_measurement: "%" }),
    e("sensor.encharge", "55", { friendly_name: "Encharge", device_class: "battery", unit_of_measurement: "%" }),
    e("sensor.feuchte", "60", { friendly_name: "Feuchte Bad", device_class: "humidity", unit_of_measurement: "%" }),
    e("climate.bad", "heat", { friendly_name: "Bad", hvac_modes: ["heat", "off"], current_temperature: 20.5 }),
    e("cover.wohnen", "open", { friendly_name: "Rollladen", supported_features: 15 }),
    e("person.alex", "home", { friendly_name: "Alex" }),
    e("sun.sun", "above_horizon", { next_setting: "2026-06-01T19:30:00.000Z", next_rising: "2026-06-02T03:10:00.000Z" }),
    e(HOME, "1"),
    e(AWAY, "off", { friendly_name: "Abwesend" }),
    e(SURPLUS, "200", { friendly_name: "PV-Überschuss", unit_of_measurement: "W", device_class: "power" }),
  ].map((x) => [x.entity_id, x]),
);
const meta = Object.fromEntries(Object.keys(s).map((id) => [id, { entity_id: id, device_id: /wasch/.test(id) ? "wm" : id, platform: id === "sensor.encharge" ? "enphase_envoy" : "mqtt", hidden: /batterie|encharge/.test(id) }])) as unknown as Parameters<typeof buildInfos>[1];
const infos = buildInfos(s, meta, {});
const info = (id: string) => infos.find((i) => i.id === id)!;
/** Füllt jede Lücke so, wie es jemand vor dem Bildschirm täte */
function fill(m: Model): Model {
  for (let n = 0; n < 9; n++) {
    const gap = nextGap(m);
    if (!gap) return m;
    const x = m[gap.part][gap.i] as Step, want = wantOf(x);
    const next = (y: Step): Step => {
      if (y.k === "until") return { ...y, test: next(y.test) as typeof y.test };
      if (y.k === "button") return { ...y, device: "d1", press: { domain: "mqtt", type: "action", subtype: "single" } };
      if (y.k === "notify") return { ...y, message: "Hallo" };
      if (y.k === "cheap") return { ...y, len: 120 };
      if (y.k === "do") return { ...y, entity: want ? infos.find((i) => want.includes(i.domain))!.id : "switch.wasch", service: y.service || "turn_on" };
      return { ...y, entity: infos.find((i) => want!.includes(i.deviceClass) || want!.includes(i.domain))!.id } as Step;
    };
    const { want: _w, ...full } = next(x) as Step & { want?: string[] };
    m = fillSame({ ...m, [gap.part]: (m[gap.part] as Step[]).map((y, i) => (i === gap.i ? full : y)) } as Model, want, full as Step);
  }
  return m;
}

afterEach(() => vi.useRealTimers());

describe("Vorlagen", () => {
  it("lassen sich alle ausfüllen, speichern und wieder öffnen", () => {
    store.states = s;
    for (const r of RECIPES.flatMap((g) => g.list)) {
      const m = { ...fill(modelOf(r, infos)), alias: r.title };
      expect(ready(m), r.title).toBe(true);
      expect(parse(build(m, s)), r.title).toEqual(m);
    }
  });
  it("wählen gleich alle passenden Geräte aus, die Hausbatterie aber nicht", () => {
    store.states = s;
    const get = (title: string) => modelOf(RECIPES.flatMap((g) => g.list).find((r) => r.title === title)!, infos);
    expect(entitiesOf(get("Fenster vergessen").triggers[0])).toEqual(["binary_sensor.bad", "binary_sensor.kueche"]);
    expect(entitiesOf(get("Batterie schwach").triggers[0])).toEqual(["sensor.batterie_bad", "sensor.batterie_kueche"]);
    expect(entitiesOf(get("Alles aus am Abend").actions[0])).toEqual(["light.decke", "light.lampe"]);
    expect(ready(get("Fenster vergessen"))).toBe(true);
  });
  it("zeigen sich nur, wenn es die Geräte gibt", () => {
    const titles = (list: EntityInfo[], forecast = false) => shownRecipes(list, forecast).flatMap((g) => g.list.map((r) => r.title));
    expect(titles([])).toEqual(["Taster belegen", "Erinnerung"]);
    expect(titles([info("light.lampe")])).not.toContain("Licht bei Bewegung");
    expect(titles([info("light.lampe"), info("binary_sensor.flur")])).toContain("Licht bei Bewegung");
    // Eine Leistung allein ist noch keine Steckdose
    expect(titles([info("sensor.wasch")])).not.toContain("Waschmaschine fertig");
    expect(titles([info("sensor.wasch"), info("switch.wasch")])).toContain("Waschmaschine fertig");
    // Ohne Preise im Voraus gibt es keine günstigste Zeit, und das Auto braucht eine Wallbox
    expect(titles(infos)).not.toContain("Strom ist günstig");
    expect(titles([], true)).toEqual(["Taster belegen", "Erinnerung", "Zur günstigsten Zeit einschalten", "Strom ist günstig"]);
    const box = buildInfos({ "automation.jotunland_wallbox_pv_ueberschuss": e("automation.jotunland_wallbox_pv_ueberschuss", "on") }, {} as Parameters<typeof buildInfos>[1], {});
    expect(titles(box, true)).toContain("Auto günstig laden");
  });
  it("schlagen zum neuen Gerät Passendes vor, schon mit ihm gefüllt", () => {
    store.states = s;
    const get = (...ids: string[]) => recipesFor(ids.map(info), infos, false);
    const motion = get("binary_sensor.flur");
    expect(motion.map((r) => r.title)).toEqual(["Licht bei Bewegung"]);
    expect(motion[0].model.triggers[0]).toEqual({ k: "state", entity: "binary_sensor.flur", to: "on", min: 0 });
    // Dasselbe Gerät steckt auch im „Warten, bis“
    expect(entitiesOf(motion[0].model.actions[1])).toEqual(["binary_sensor.flur"]);
    expect(nextGap(motion[0].model)?.part).toBe("actions");
    expect(entitiesOf(get("binary_sensor.kueche", "sensor.batterie_kueche")[0].model.triggers[0])).toEqual(["binary_sensor.bad", "binary_sensor.kueche"]);
    expect(get("binary_sensor.kueche", "sensor.batterie_kueche")).toHaveLength(1);
    expect(get("switch.wasch", "sensor.wasch").map((r) => [r.title, ready(r.model)])).toEqual([["Waschmaschine fertig", true], ["Beim Verlassen", true], ["Sonnenstrom nutzen", true]]);
    const cheap = recipesFor([info("switch.wasch")], infos, true).at(-1)!;
    expect([cheap.title, nextGap(cheap.model)?.text, cheap.model.actions]).toEqual(["Zur günstigsten Zeit einschalten", "Dauer wählen", [{ k: "do", entity: "switch.wasch", service: "turn_on" }]]);
  });
  it("bieten Dimmen nur an, wo es dimmbare Lampen gibt", () => {
    const dimm = e("light.dimm", "off", { friendly_name: "Leselampe", supported_color_modes: ["brightness"] });
    const all = buildInfos({ ...s, "light.dimm": dimm }, {} as Parameters<typeof buildInfos>[1], {}), titles = (l: { title: string }[]) => l.map((r) => r.title);
    expect(titles(recipesForButton("fern", infos))).toEqual(["Taster belegen"]);
    const [, dim] = recipesForButton("fern", all);
    expect(dim).toMatchObject({ title: "Dimmen mit dem Taster", tone: "sun", model: { triggers: [{ k: "button", device: "fern", press: {} }], actions: [{ k: "dim", entity: "" }] } });
    expect(nextGap(dim.model)).toEqual({ part: "triggers", i: 0, text: "Taste wählen" });
    const lamp = (id: string) => recipesFor([all.find((i) => i.id === id)!], all, false).find((r) => r.title === "Dimmen mit dem Taster");
    expect(lamp("light.lampe")).toBeUndefined();
    expect(lamp("light.dimm")?.model.actions[0]).toEqual({ k: "dim", entity: "light.dimm", dir: "both", step: 20 });
  });
  it("fragen jedes Gerät nur einmal", () => {
    const want = ["motion"], m: Model = { alias: "", triggers: [{ k: "state", entity: "", to: "on", min: 0, want }], conditions: [], actions: [{ k: "do", entity: "", service: "turn_on", want: ["light"] }, { k: "until", test: { k: "state", entity: "", to: "off", want }, min: 1, max: 10 }] };
    const next = fillSame(m, want, { k: "state", entity: "binary_sensor.flur", more: ["binary_sensor.b"], to: "on" });
    expect(entitiesOf(next.triggers[0])).toEqual(["binary_sensor.flur", "binary_sensor.b"]);
    expect(next.actions[0]).toBe(m.actions[0]);
    expect(next.actions[1]).toEqual({ k: "until", test: { k: "state", entity: "binary_sensor.flur", more: ["binary_sensor.b"], to: "off" }, min: 1, max: 10 });
  });
});

describe("Zweite Zeile der Schritte", () => {
  const at = new Date(2026, 5, 1, 12, 0).getTime();
  const m: Model = {
    alias: "", triggers: [{ k: "time", at: "06:30" }, { k: "time", at: "18:00" }, { k: "state", entity: "binary_sensor.kueche", more: ["binary_sensor.bad"], to: "on", min: 5 }],
    conditions: [{ k: "time", from: "06:00", to: "20:00" }, { k: "number", entity: "sensor.feuchte", op: "above", value: 65 }, { k: "pause", min: 60 }],
    actions: [{ k: "do", entity: "light.decke", service: "turn_off" }],
  };
  it("nennt nächsten Start, Stand und was gerade gilt", () => {
    const l = liveLines(m, s, at);
    expect(l.triggers.map((x) => x.text)).toEqual(["wieder morgen", "wieder heute", "jetzt 1 von 2"]);
    expect(l.conditions).toMatchObject([{ text: "gilt gerade", holds: true }, { text: "gilt gerade nicht · 60 %", holds: false }, { holds: true }]);
    expect(l.actions[0].text).toBe("jetzt An");
  });
  it("rechnet die Sonne mit Verschiebung auf heute oder morgen", () => {
    const sun = (offset: number, t = Date.parse("2026-06-01T10:00:00Z")) => liveLines({ ...m, triggers: [{ k: "sun", event: "sunset", offset }] }, s, t).triggers[0].text;
    expect(sun(0)).toMatch(/^heute um/);
    // Untergang war schon, „30 min danach“ kommt noch: next_setting zeigt dann bereits auf morgen
    const later = { ...s, "sun.sun": e("sun.sun", "below_horizon", { next_setting: "2026-06-02T19:31:00.000Z" }) };
    const line = liveLines({ ...m, triggers: [{ k: "sun", event: "sunset", offset: 30 }] }, later, Date.parse("2026-06-01T19:40:00Z")).triggers[0].text;
    expect(line).toMatch(/^heute um/);
  });
  it("lässt einem Denkfehler den Vortritt", () => {
    const l = liveLines({ ...m, conditions: [{ k: "time", from: "10:00", to: "14:00" }] }, s, at);
    expect(l.triggers[0]).toMatchObject({ tone: "warn", text: "Liegt außerhalb von 10:00–14:00 Uhr – so startet er nie." });
    expect(l.triggers[2].text).toBe("jetzt 1 von 2");
  });
  it("sagt, dass eine Pause auch bei „Eines genügt“ zählt", () => {
    expect(liveLines({ ...m, any: true }, s, at, at - 10 * 60_000).conditions[2]).toMatchObject({ text: "gilt gerade nicht · zählt immer", holds: false });
  });
});

describe("Schwelle", () => {
  it("verdichtet, ohne Spitzen zu verlieren", () => {
    const list = Array.from({ length: 5000 }, (_, i) => ({ t: i, v: i === 1234 ? 99 : i === 4000 ? -5 : 20 + (i % 7) }));
    const out = envelope(list, 0, 5000, 100);
    expect(out.length).toBeLessThanOrEqual(200);
    expect(Math.max(...out.map((p) => p.v))).toBe(99);
    expect(Math.min(...out.map((p) => p.v))).toBe(-5);
    expect(out.map((p) => p.t)).toEqual([...out.map((p) => p.t)].sort((a, b) => a - b));
    expect(envelope(list.slice(0, 5), 0, 5, 100)).toHaveLength(5);
  });
  it("rastet in Stufen ein, die zur Einheit passen", () => {
    expect([stepFor(4, "°C"), stepFor(30, "%"), stepFor(300, "W"), stepFor(9000, "W"), stepFor(1, "bar")]).toEqual([0.5, 1, 10, 500, 0.1]);
    // Börsenpreis: 0,02 bis 0,20 EUR – mit Zehnteln wäre da nichts einzustellen
    expect(stepFor(0.18, "EUR/kWh")).toBe(0.005);
  });
});

describe("Letzte Läufe", () => {
  const raw = { id: "x", alias: "x", triggers: [], conditions: [{ condition: "state", entity_id: "climate.bad", state: "heat" }, { condition: "time", after: "22:00:00" }], actions: [] };
  const t = (x: object) => ({ run_id: "1", state: "stopped", timestamp: { start: "", finish: "" }, ...x });
  it("sagt, was war und woran es lag", () => {
    store.states = s;
    expect(resultOf(t({ script_execution: "finished" }), raw)).toEqual({ tone: "ok", text: "gelaufen" });
    expect(resultOf(t({ script_execution: "failed_conditions", last_step: "condition/0/entity_id/0" }), raw)?.note).toBe("galt nicht: Bad steht auf Heizen");
    expect(resultOf(t({ script_execution: "failed_conditions", last_step: "condition/7" }), raw)?.note).toBe("eine Bedingung galt nicht");
    expect(resultOf(t({ script_execution: "error", error: "Dienst unbekannt" }), raw)).toEqual({ tone: "bad", text: "Fehler", note: "Dienst unbekannt" });
    expect(resultOf(t({ state: "running" }), raw)?.text).toBe("läuft gerade");
    expect(resultOf(t({ script_execution: "aborted" }), raw)?.text).toBe("beendet");
  });
  it("zeigt beim Dimmen jedes Halten nur einmal", () => {
    const m: Model = {
      alias: "x", conditions: [{ k: "state", entity: "climate.bad", to: "heat" }], actions: [{ k: "dim", entity: "light.lampe", dir: "up", step: 10, hold: true }],
      triggers: [{ k: "button", device: "d", press: { domain: "mqtt", type: "action", subtype: "hold" }, release: { domain: "mqtt", type: "action", subtype: "release" } }],
    };
    const dim = build(m, s), say = (script_execution: string, last_step: string) => resultOf(t({ script_execution, last_step }), dim);
    // so sehen die Läufe in Home Assistant 2026.2 aus
    expect([say("finished", "action/4/repeat/until/0"), say("cancelled", "action/4/repeat/sequence/2")]).toEqual([{ tone: "ok", text: "gedimmt" }, { tone: "ok", text: "gedimmt" }]);
    expect([say("aborted", "action/0/conditions/0"), say("failed_conditions", "condition/0")]).toEqual([null, null]);
    expect(say("aborted", "action/2")).toEqual({ tone: "muted", text: "nichts zu tun", note: "Heller oder dunkler ging es nicht" });
    expect(say("failed_conditions", "condition/1/conditions/1/conditions/0/entity_id/0")?.note).toBe("galt nicht: Bad steht auf Heizen");
    expect(resultOf(t({ script_execution: "cancelled", last_step: "action/1" }), raw)?.text).toBe("abgelöst");
  });
  it("bleibt stumm, wenn die Bedingung nicht darstellbar ist", () => {
    expect(describeStop({ ...raw, conditions: [{ condition: "zone", entity_id: "a", zone: "b" }] }, "condition/0", s)).toBe("");
  });
});

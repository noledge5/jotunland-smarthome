import { describe, expect, it } from "vitest";
import type { HassEntities, HassEntity } from "home-assistant-js-websocket";
import { build, buildTry, counterpart, describeAction, describeStop, isHeld, isHeldConfig, LOG_NAME, nextGap, parse, ready, settle, suggestAlias, type Config, type Model } from "../automation";
import { isHold, oppositeOf, pressLabel, releaseOf, wayOf, type Press } from "../buttons";
import { dimAt, dimRun, dimStep, isDimmable, levelsNow, type Dim } from "../dim";
import { hints } from "../simulate";
import { deviceNames } from "../ha/store";

const lamp = (id: string, name: string, brightness?: number, modes = ["brightness"]) => ({ entity_id: id, state: brightness ? "on" : "off", attributes: { friendly_name: name, brightness: brightness ?? null, supported_color_modes: modes } }) as unknown as HassEntity;
const s: HassEntities = Object.fromEntries([lamp("light.lampe", "Stehlampe", 128), lamp("light.decke", "Deckenlicht"), lamp("light.regal", "Regal", 255), lamp("light.keller", "Keller", undefined, ["onoff"])].map((x) => [x.entity_id, x]));
const press = (subtype: string, type = "action", domain = "mqtt"): Press => ({ domain, type, subtype });
const all = (...l: string[]) => l.map((x) => press(x));
deviceNames.set("fern", "Fernbedienung");
deviceNames.set("taster", "Taster Flur");

const STYRBAR = all("on", "off", "brightness_move_up", "brightness_move_down", "brightness_stop", "arrow_left_click", "arrow_left_hold", "arrow_left_release");
const heller: Model = {
  alias: "",
  triggers: [{ k: "button", device: "fern", press: press("brightness_move_up"), release: press("brightness_stop") }],
  conditions: [],
  actions: [{ k: "dim", entity: "light.lampe", dir: "up", step: 10, hold: true }],
};
const stufe: Model = { alias: "", triggers: [{ k: "button", device: "taster", press: press("single") }], conditions: [], actions: [{ k: "dim", entity: "light.lampe", more: ["light.decke"], dir: "both", step: 25 }] };

describe("Halten und Loslassen", () => {
  it("findet zu jedem Halten das passende Loslassen", () => {
    const hue = all("on_press", "on_press_release", "on_hold", "on_hold_release", "up_press", "up_press_release", "up_hold", "up_hold_release");
    const cases: [string, Press[], string?][] = [
      ["hold", all("single", "hold", "release"), "release"],
      ["1_hold", all("1_hold", "1_release", "2_release"), "1_release"],
      ["1_long_press", all("1_short_release", "1_long_release", "2_long_release"), "1_long_release"],
      ["brightness_move_up", STYRBAR, "brightness_stop"], ["brightness_move_down", STYRBAR, "brightness_stop"], ["arrow_left_hold", STYRBAR, "arrow_left_release"],
      ["brightness_up_hold", all("brightness_up_release", "brightness_down_release", "arrow_left_release"), "brightness_up_release"],
      ["button_1_hold", all("button_1_release", "button_2_release"), "button_1_release"],
      ["up_hold", hue, "up_hold_release"], ["on_hold", hue, "on_hold_release"],
      // kurzes Drücken hat auch ein Ende, das beim Dimmen aber zu früh käme
      ["up_press", hue], ["up_press", all("up_press", "up_press_release")], ["single", all("single", "hold", "release")], ["on", STYRBAR],
      // kleine Funktaster melden das Loslassen gar nicht
      ["long", all("single", "double", "long")], ["1_hold", all("1_hold", "2_release", "release")], ["release", all("release")],
      // Schalter ohne Batterie: nur drücken und loslassen
      ["press_1", all("press_1", "release_1", "press_2", "release_2"), "release_1"],
      ["press_1", all("press_1", "press_2", "release"), "release"],
      // … gibt es daneben ein Halten, war das nur ein kurzer Druck; das Ende vom Halten gehört nicht dazu
      ["press_on", all("press_on", "hold_high", "hold_low", "release")], ["hold_high", all("press_on", "hold_high", "hold_low", "release"), "release"], ["up_press", all("up_press", "up_hold_release")],
    ];
    for (const [hold, list, release] of cases) expect(releaseOf(press(hold), list)?.subtype, hold).toBe(release);
  });
  it("versteht auch ZHA, Hue, Shelly und Lutron", () => {
    const l = (...x: [string, string | number][]) => x.map(([type, subtype]) => ({ domain: "x", type, subtype }) as Press);
    const zha = l(["remote_button_short_press", "turn_on"], ["remote_button_long_press", "dim_up"], ["remote_button_long_release", "dim_up"], ["remote_button_short_release", "dim_up"], ["remote_button_long_release", "dim_down"]);
    expect(releaseOf(zha[1], zha)).toBe(zha[2]);
    expect(releaseOf(zha[0], zha)).toBeUndefined();
    const hue = l(["initial_press", 1], ["repeat", 1], ["short_release", 1], ["long_release", 1], ["long_press", 1], ["long_release", 2]);
    expect([hue[4], hue[1], hue[0]].map((p) => releaseOf(p, hue))).toEqual([hue[3], hue[3], undefined]);
    const shelly = l(["btn_down", "button1"], ["btn_up", "button1"], ["long_push", "button1"], ["single_push", "button1"], ["btn_up", "button2"]);
    expect(shelly.map((p) => releaseOf(p, shelly))).toEqual([undefined, undefined, shelly[1], undefined, undefined]);
    expect(shelly.slice(0, 4).map(pressLabel)).toEqual(["Taste 1 drücken", "Taste 1 loslassen", "Taste 1 lange halten", "Taste 1 kurz drücken"]);
    const pico = l(["press", "raise"], ["release", "raise"], ["press", "on"], ["release", "on"]);
    expect(releaseOf(pico[0], pico)).toBe(pico[1]);
    expect(wayOf(shelly[1])).toBeUndefined(); // „btn_up“ heißt losgelassen, nicht hoch
  });
  it("erkennt Richtung und Gegentaste", () => {
    expect(["brightness_move_up", "on", "off", "down_hold", "1_hold"].map((x) => wayOf(press(x)))).toEqual(["up", "up", "down", "down", undefined]);
    expect(oppositeOf(press("brightness_move_up"), STYRBAR)).toEqual(press("brightness_move_down"));
    expect(oppositeOf(press("on"), [])).toEqual(press("off")); // Zigbee2MQTT kennt die Taste erst nach dem ersten Druck
    expect(oppositeOf(press("dim_up", "remote_button_long_press", "zha"), [])).toBeUndefined();
    expect(oppositeOf(press("dim_up", "remote_button_long_press", "zha"), [press("dim_down", "remote_button_long_press", "zha")])?.subtype).toBe("dim_down");
    expect(oppositeOf(press("1_hold"), all("1_hold", "2_hold"))).toBeUndefined();
    expect(["hold_low", "hold_plus"].map((x) => [wayOf(press(x)), oppositeOf(press(x), [])?.subtype])).toEqual([["down", "hold_high"], ["up", "hold_minus"]]);
    expect([press("brightness_move_to_level"), press("remote_moved"), press("repeat")].map(isHold)).toEqual([false, false, true]);
  });
});

describe("Dimmen: der Ablauf", () => {
  const full: Model = {
    ...heller,
    alias: "Alles",
    triggers: [heller.triggers[0], { k: "button", device: "fern", press: press("brightness_move_down"), release: press("brightness_stop") }, { k: "button", device: "taster", press: press("1_hold"), release: press("1_release") }],
    conditions: [{ k: "dark", dark: true }, { k: "time", from: "18:00", to: "23:00" }, { k: "pause", min: 5 }],
    actions: [{ k: "notify", title: "Licht", message: "Hallo" }, { k: "dim", entity: "light.lampe", more: ["light.decke", "light.regal"], dir: "both", step: 5, hold: true }],
  };
  it("liest zurück, was er gespeichert hat", () => {
    const either: Model = { ...full, any: true };
    const steps: Model = { ...full, triggers: [{ k: "time", at: "22:00" }, ...stufe.triggers], actions: [...stufe.actions, { k: "wait", min: 1 }, { k: "dim", entity: "light.lampe", dir: "down", step: 10 }] };
    for (const m of [heller, full, either, stufe, steps, { ...heller, conditions: full.conditions }]) expect(parse(JSON.parse(JSON.stringify(build(m, s))))).toEqual(m);
  });
  it("hört beim Loslassen sofort auf", () => {
    const c = build(full, s) as { mode: string; triggers: Config[]; conditions: Config[]; actions: Config[] };
    expect(c.mode).toBe("restart");
    // zwei Tasten teilen sich ein Loslassen: nur einmal melden
    expect(c.triggers.map((t) => `${t.id} ${t.subtype}`)).toEqual(["halten brightness_move_up", "loslassen brightness_stop", "halten brightness_move_down", "halten 1_hold", "loslassen 1_release"]);
    // Bedingungen gelten nur fürs Halten, sonst liefe die Lampe nach dem Loslassen weiter
    expect(c.conditions).toHaveLength(2);
    expect(c.conditions[1]).toMatchObject({ condition: "or", conditions: [{ condition: "trigger", id: "loslassen" }, { condition: "and" }] });
    expect(c.actions[0]).toEqual({ condition: "not", conditions: [{ condition: "trigger", id: "loslassen" }] });
  });
  it("zählt in Stufen jeden Druck, auch wenn der vorige Befehl noch unterwegs ist", () => {
    expect(build(stufe, s).mode).toBe("queued");
    expect(build({ ...stufe, actions: [...stufe.actions, { k: "wait", min: 1 }] }, s).mode).toBe("restart");
    // im Editor von Home Assistant umgestellt: bleibt so
    const c = { ...build(stufe, s), mode: "single" };
    expect(build(parse(c)!, s).mode).toBe("single");
  });
  it("schreibt nichts ins Logbuch, wenn es nichts zu dimmen gibt", () => {
    const names = (m: Model) => (build(m, s).actions as Config[]).map((a) => (a.action as string) ?? Object.keys(a)[0]);
    expect(names(heller)).toEqual(["condition", "variables", "condition", "logbook.log", "repeat"]);
    expect(names(stufe)).toEqual(["logbook.log", "variables", "light.turn_on", "light.turn_on"]);
    expect((build(heller, s).actions as { data?: Config }[])[3].data).toEqual({ name: LOG_NAME, message: "Stehlampe heller – Fernbedienung: „Heller“ lange halten", entity_id: "light.lampe" });
  });
  it("lässt die Finger von allem, was jemand daran geändert hat", () => {
    const change = (m: Model, how: (c: Record<string, never>) => void) => {
      const c = JSON.parse(JSON.stringify(build(m, s))) as Record<string, never>;
      how(c);
      return parse(c);
    };
    type Any = Record<string, never>;
    const bad: [Model, (c: Any) => void][] = [
      [heller, (c) => Object.assign(c, { mode: "single" })],
      [heller, (c) => (c.triggers as Any[]).pop()],
      [heller, (c) => (c.conditions as Any[]).pop()],
      [heller, (c) => (c.conditions as unknown[]).push({ condition: "state", entity_id: "light.a", state: "on" })],
      [heller, (c) => (c.actions as Any[]).shift()],
      [heller, (c) => Object.assign((c.actions as Any[])[1].variables, { weg: "{{ 5 }}" })],
      [heller, (c) => Object.assign(((c.actions as Any[])[1].variables as Any).dimmen, { stufe: 0 })],
      [heller, (c) => Object.assign(((c.actions as Any[])[1].variables as Any).dimmen, { richtung: "bunt" })],
      [heller, (c) => Object.assign(((c.actions as Any[])[1].variables as Any).dimmen, { lampen: ["light.andere"] })],
      [heller, (c) => (((c.actions as Any[])[4].repeat as Any).sequence as unknown[]).push({ delay: 1 })],
      [stufe, (c) => (c.actions as Any[]).pop()],
      [stufe, (c) => Object.assign((c.actions as Any[])[2].data, { transition: 3 })],
      [stufe, (c) => (c.actions as unknown[]).push({ variables: { x: 1 } })],
      [stufe, (c) => (c.triggers as unknown[]).push({ trigger: "time", at: "08:00:00", id: "halten" })],
    ];
    bad.forEach(([m, how], i) => expect(change(m, how), String(i)).toBeNull());
    // Tempo und Lampen stehen als Werte darin: im HA-Editor geändert, versteht es auch der Baukasten
    expect(change(heller, (c) => Object.assign(((c.actions as Any[])[1].variables as Any).dimmen, { stufe: 7 }))?.actions[0]).toMatchObject({ step: 7 });
  });
  it("nennt die Bedingung, an der das Halten scheiterte", () => {
    const c = build({ ...heller, conditions: full.conditions }, s);
    expect(describeStop(c, "condition/1/conditions/1/conditions/0/entity_id/0", s)).toBe("Es ist dunkel");
    expect(describeStop(c, "condition/1/conditions/1/conditions/2", s)).toBe("Höchstens einmal in 5 min");
    expect(describeStop(c, "condition/0", s)).toBe("");
    expect([isHeldConfig(c), isHeldConfig(build(stufe, s)), isHeld(heller), isHeld(stufe)]).toEqual([true, false, true, false]);
  });
  it("sagt in Worten, was passiert", () => {
    const say = (a: Partial<Dim>, brief = false) => describeAction({ k: "dim", entity: "light.lampe", dir: "up", step: 20, ...a }, s, brief);
    expect([say({ hold: true }), say({ hold: true, dir: "both" }), say({ dir: "down" }), say({ dir: "both", more: ["light.decke"] })]).toEqual([
      "Stehlampe heller, bis du loslässt", "Stehlampe heller oder dunkler, bis du loslässt", "Stehlampe eine Stufe dunkler (20 %)", "Stehlampe und Deckenlicht eine Stufe weiter (20 %)",
    ]);
    expect(suggestAlias(heller, s)).toBe("Stehlampe heller · Fernbedienung: „Heller“ lange halten");
    expect(suggestAlias({ ...heller, actions: [{ ...(heller.actions[0] as Dim), dir: "both" }] }, s)).toBe("Stehlampe dimmen · Fernbedienung: „Heller“ lange halten");
    expect(suggestAlias(stufe, s)).toBe("Stehlampe und Deckenlicht eine Stufe weiter · Taster Flur: kurz drücken");
  });
});

describe("Dimmen: Halten oder Stufen", () => {
  const known = { fern: STYRBAR, taster: all("single", "hold", "release") };
  const blank: Model = { alias: "", triggers: [{ k: "button", device: "", press: {} }], conditions: [], actions: [{ k: "dim", entity: "", dir: "both", step: 20, want: ["light"] }] };
  const by = (device: string, sub: string, m = blank): Model => ({ ...m, triggers: [{ k: "button", device, press: press(sub) }] });
  it("richtet sich nach der Taste, auch in der Richtung", () => {
    expect(nextGap(blank)).toEqual({ part: "triggers", i: 0, text: "Taster wählen" });
    expect(nextGap(settle(by("fern", "brightness_move_down"), known, blank))).toEqual({ part: "actions", i: 0, text: "Licht wählen" });
    expect(settle(by("fern", "brightness_move_down"), known, blank)).toMatchObject({ triggers: [{ release: press("brightness_stop") }], actions: [{ dir: "down", step: 10, hold: true }] });
    expect(settle(by("taster", "hold"), known, blank).actions[0]).toMatchObject({ dir: "both", hold: true });
    // Neue Taste, neue Richtung – aber nur, wenn sie eine hat, und nie bei zwei Tasten
    const dirs = (m: Model, before?: Model) => (settle(m, known, before).actions[0] as Dim).dir;
    expect([dirs(by("fern", "brightness_move_down", heller), heller), dirs(by("taster", "hold", heller), heller), dirs(by("fern", "brightness_move_down", heller))]).toEqual(["down", "up", "up"]);
    const down: Model = { ...heller, actions: [{ ...(heller.actions[0] as Dim), dir: "down" }] };
    expect([dirs(down, heller), dirs({ ...heller, triggers: [...heller.triggers, ...by("fern", "brightness_move_down").triggers] }, heller)]).toEqual(["down", "up"]);
    // Dieser Taster hat das Loslassen noch nie gemeldet
    expect(settle(by("taster", "hold"), {}).actions[0]).toEqual({ k: "dim", entity: "", dir: "both", step: 20, want: ["light"] });
    expect(ready(settle({ ...heller, alias: "x" }, known))).toBe(true);
  });
  it("wechselt mit, wenn sich die Taste ändert, und behält sonst alles", () => {
    expect(settle(heller, {})).toEqual(heller); // Liste nicht geladen: das bekannte Loslassen bleibt
    const mine: Model = { ...heller, actions: [{ ...(heller.actions[0] as Dim), step: 5, dir: "down" }] };
    expect(settle(mine, known)).toEqual(mine);
    const short = settle(by("fern", "arrow_left_click", mine), known, mine);
    expect(short.actions[0]).toEqual({ k: "dim", entity: "light.lampe", dir: "down", step: 20 });
    expect(short.triggers[0]).not.toHaveProperty("release");
    // Ein zweiter Auslöser ohne Loslassen: dann geht es nur in Stufen
    const two = settle({ ...heller, triggers: [...heller.triggers, { k: "time", at: "22:00" }] }, known);
    expect([isHeld(two), two.triggers[0], two.actions[0]]).toEqual([false, { k: "button", device: "fern", press: press("brightness_move_up") }, { k: "dim", entity: "light.lampe", dir: "up", step: 20 }]);
    // Ohne Dimmen gehört das Loslassen nicht in den Ablauf
    expect(settle({ ...heller, actions: [{ k: "do", entity: "light.lampe", service: "toggle" }] }, known).triggers[0]).not.toHaveProperty("release");
  });
  it("schlägt vor, was noch dazu passt", () => {
    const back = counterpart(heller, s, known)!;
    expect(suggestAlias(back, s)).toBe("Stehlampe dunkler · Fernbedienung: „Dunkler“ lange halten");
    expect(back.triggers[0]).toMatchObject({ release: press("brightness_stop") });
    expect(parse(build({ ...back, alias: "x" }, s))).toEqual({ ...back, alias: "x" });
    const both = settle({ ...by("taster", "hold"), actions: [{ k: "dim", entity: "light.lampe", dir: "both", step: 10 }] }, known);
    expect(suggestAlias(counterpart(both, s, known)!, s)).toBe("Stehlampe umschalten · Taster Flur: kurz drücken");
    const toggle: Model = { ...both, triggers: [{ k: "button", device: "taster", press: press("single") }], actions: [{ k: "do", entity: "light.lampe", service: "toggle" }] };
    expect(suggestAlias(counterpart(toggle, s, known)!, s)).toBe("Stehlampe dimmen · Taster Flur: lange halten");
    expect(counterpart({ ...toggle, actions: [{ k: "do", entity: "light.keller", service: "toggle" }] }, s, known)).toBeNull();
    expect(counterpart(toggle, s, {})).toBeNull();
    const on = { ...toggle, triggers: [{ k: "button" as const, device: "fern", press: press("on") }], actions: [{ k: "do" as const, entity: "light.lampe", service: "turn_on" }] };
    expect(suggestAlias(counterpart(on, s, known)!, s)).toBe("Stehlampe ausschalten · Fernbedienung: „Aus“ drücken");
  });
  it("warnt vor Schritten, die nie drankommen, und vor Lampen, die nicht dimmen", () => {
    const say = (m: Model) => hints(m, s).map((h) => `${h.part}${h.i} ${h.tone}: ${h.text}`);
    expect(say({ ...heller, actions: [...heller.actions, { k: "do", entity: "light.regal", service: "turn_off" }] })).toEqual(["actions1 warn: Kommt nicht mehr dran: Beim Loslassen endet der Ablauf."]);
    expect(say({ ...stufe, actions: [{ k: "dim", entity: "light.keller", dir: "up", step: 20 }] })).toEqual(["actions0 warn: Keller lässt sich nur ein- und ausschalten, nicht dimmen."]);
    expect(say({ ...stufe, triggers: [{ k: "button", device: "taster", press: press("long") }] })).toEqual(["triggers0 info: Der Taster meldet kein Loslassen: Jedes Halten macht eine Stufe."]);
    expect([say(heller), say(stufe)]).toEqual([[], []]);
  });
});

describe("Dimmen: die Helligkeit", () => {
  const curve = (dir: Dim["dir"], step: number, start: number[]) => {
    const a: Dim = { k: "dim", entity: "light.lampe", dir, step, hold: true };
    return Array.from({ length: dimRun(a, start).end }, (_, i) => dimAt(a, start, i + 1));
  };
  const line = (...x: Parameters<typeof curve>) => curve(...x).map((l) => l[0]).join(" ");
  it("wird gleichmäßig heller oder dunkler und bleibt am Ende stehen", () => {
    expect(line("up", 20, [35])).toBe("55 75 95 100");
    expect(line("up", 20, [0])).toBe("20 40 60 80 100"); // aus: geht an
    expect(line("up", 20, [100])).toBe("");
    expect(line("down", 20, [70])).toBe("50 30 10 1"); // nie ganz aus: 0 % schaltet die Lampe ab
    expect([line("down", 20, [0]), line("down", 20, [1])]).toEqual(["", ""]);
  });
  it("kehrt im Wechsel am Ende einmal um", () => {
    expect(line("both", 25, [40])).toBe("65 90 100 100 100 75 50 25 1");
    expect(line("both", 25, [60])).toBe("35 10 1 1 1 26 51 76 100");
  });
  it("behält den Abstand zwischen mehreren Lampen und macht keine aus Versehen an", () => {
    expect(curve("down", 30, [80, 40, 0])).toEqual([[50, 10, 0], [20, 1, 0], [1, 1, 0]]);
    expect(curve("up", 30, [80, 40, 0])).toEqual([[100, 70, 30], [100, 100, 60], [100, 100, 90], [100, 100, 100]]);
  });
  it("macht je Druck eine Stufe und fängt reihum wieder unten an", () => {
    const step = (dir: Dim["dir"], n: number, start: number[]) => dimStep({ k: "dim", entity: "light.lampe", dir, step: n }, start);
    expect([step("up", 20, [50, 0]), step("up", 20, [95]), step("down", 20, [50, 0]), step("down", 20, [15])]).toEqual([[70, 20], [100], [30, 0], [1]]);
    let l = [0];
    const round: number[] = [];
    for (let i = 0; i < 6; i++) round.push((l = step("both", 25, l))[0]);
    expect(round).toEqual([25, 50, 75, 100, 25, 50]);
    expect([step("both", 25, [60, 10]), step("both", 20, [33])]).toEqual([[75, 75], [60]]);
  });
  it("liest die Helligkeit in Prozent, aus ist 0", () => {
    expect(levelsNow({ k: "dim", entity: "light.lampe", more: ["light.decke", "light.regal", "light.weg"], dir: "up", step: 10 }, s)).toEqual([50, 0, 100, 0]);
    expect(["light.lampe", "light.keller", "light.weg"].map((id) => isDimmable(s[id]))).toEqual([true, false, false]);
    expect(buildTry({ k: "do", entity: "light.lampe", service: "toggle" }, heller, s)).toMatchObject({ action: "light.toggle" });
  });
});

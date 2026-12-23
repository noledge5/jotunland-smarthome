import { describe, expect, it } from "vitest";
import { EntityFeed, type EntityEvent } from "../ha/entities";

const start: EntityEvent = {
  a: {
    "sensor.pv": { s: "1200", a: { unit_of_measurement: "W", friendly_name: "PV" }, c: "01A", lc: 1_780_000_000.5 },
    "light.flur": { s: "on", a: { brightness: 120 }, c: { id: "01B", parent_id: null, user_id: "u" }, lc: 1_780_000_000, lu: 1_780_000_060 },
  },
};

describe("Zustände von Home Assistant", () => {
  it("liest den vollen Stand", () => {
    const feed = new EntityFeed();
    feed.add(start);
    expect(feed.take()).toEqual({
      "sensor.pv": { entity_id: "sensor.pv", state: "1200", attributes: { unit_of_measurement: "W", friendly_name: "PV" }, context: { id: "01A", parent_id: null, user_id: null }, last_changed: "2026-05-28T20:26:40.500Z", last_updated: "2026-05-28T20:26:40.500Z" },
      "light.flur": { entity_id: "light.flur", state: "on", attributes: { brightness: 120 }, context: { id: "01B", parent_id: null, user_id: "u" }, last_changed: "2026-05-28T20:26:40.000Z", last_updated: "2026-05-28T20:27:40.000Z" },
    });
  });
  it("übernimmt nur, was sich ändert, und lässt den abgeholten Stand in Ruhe", () => {
    const feed = new EntityFeed();
    feed.add(start);
    const before = feed.take(), copy = structuredClone(before);
    feed.add({ c: { "sensor.pv": { "+": { s: "1300", lc: 1_780_000_100, c: "01C" } } } });
    feed.add({ c: { "light.flur": { "+": { a: { color_mode: "onoff" }, lu: 1_780_000_200 }, "-": { a: ["brightness"] } } } });
    const after = feed.take();
    expect(before).toEqual(copy);
    expect(after["sensor.pv"]).toMatchObject({ state: "1300", context: { id: "01C" }, last_changed: "2026-05-28T20:28:20.000Z", last_updated: "2026-05-28T20:28:20.000Z" });
    expect(after["sensor.pv"].attributes).toBe(before["sensor.pv"].attributes); // unverändert = dasselbe Objekt, also zeichnet nichts neu
    expect(after["light.flur"]).toMatchObject({ state: "on", attributes: { color_mode: "onoff" }, last_changed: "2026-05-28T20:26:40.000Z", last_updated: "2026-05-28T20:30:00.000Z" });
    expect(after["light.flur"].attributes).not.toHaveProperty("brightness");
  });
  it("kopiert erst, wenn der Stand abgeholt wurde", () => {
    const feed = new EntityFeed();
    feed.add(start);
    const first = feed.take();
    feed.add({ c: { "sensor.pv": { "+": { s: "1" } } } });
    feed.add({ c: { "sensor.pv": { "+": { s: "2" } } } });
    const second = feed.take();
    expect(second).not.toBe(first);
    expect(second["sensor.pv"].state).toBe("2");
    expect(feed.take()).toBe(second);
  });
  it("vergisst gelöschte Entitäten und überliest unbekannte", () => {
    const feed = new EntityFeed();
    feed.add(start);
    feed.add({ r: ["light.flur"], c: { "sensor.fremd": { "+": { s: "1" } } } });
    expect(Object.keys(feed.take())).toEqual(["sensor.pv"]);
  });
  it("ersetzt nach einer Unterbrechung alles, aber erst mit dem neuen Stand", () => {
    const feed = new EntityFeed();
    feed.add(start);
    feed.restart();
    expect(Object.keys(feed.take())).toHaveLength(2);
    feed.add({ a: { "sensor.pv": start.a!["sensor.pv"] } });
    expect(Object.keys(feed.take())).toEqual(["sensor.pv"]); // die Lampe wurde inzwischen gelöscht
    feed.add({ a: { "light.neu": start.a!["light.flur"] } });
    expect(Object.keys(feed.take())).toEqual(["sensor.pv", "light.neu"]);
  });
});

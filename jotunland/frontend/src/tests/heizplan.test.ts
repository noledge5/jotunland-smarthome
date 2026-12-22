import type { HassEntities } from "home-assistant-js-websocket";
import { describe, expect, it } from "vitest";
import packageYaml from "../../../homeassistant/packages/jotunland.yaml?raw";
import { HOUSE, HOUSE_IDS, houseValue, MANUAL, missingHelpers, modeOf, OWN, planIdsOf } from "../roomPlan";

const states = (x: Record<string, string>) => Object.fromEntries(Object.entries(x).map(([entity_id, state]) => [entity_id, { entity_id, state, attributes: {} }])) as unknown as HassEntities;
const ids = planIdsOf("climate.bad");

describe("Eigener Heizplan", () => {
  it("nennt die Helfer genau so, wie das Paket sie liest", () => {
    for (const id of Object.values(ids)) expect(packageYaml).toContain(`'${id.replace(/bad$/, "")}' ~ o`);
    for (const id of Object.values(HOUSE_IDS)) expect(packageYaml).toContain(`states('${id}')`);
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

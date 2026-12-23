import { describe, expect, it } from "vitest";
import { moveUp, pin, unpin } from "../favorites";

describe("Favoriten", () => {
  it("heftet an, ohne doppelt zu führen", () => {
    expect(pin("light.a")(["light.b"])).toEqual(["light.b", "light.a"]);
    expect(pin("light.b")(["light.b"])).toEqual(["light.b"]);
    expect(unpin("light.b")(["light.b", "light.a"])).toEqual(["light.a"]);
  });
  it("rückt nach vorn und lässt den Ersten und Unbekannte stehen", () => {
    expect(moveUp("c")(["a", "b", "c", "d"])).toEqual(["a", "c", "b", "d"]);
    expect(moveUp("a")(["a", "b"])).toEqual(["a", "b"]);
    expect(moveUp("x")(["a", "b"])).toEqual(["a", "b"]);
  });
});

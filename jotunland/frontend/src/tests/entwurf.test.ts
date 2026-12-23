import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Config, Model } from "../automation";

/* Angefangene Abläufe müssen Neuladen und ein Update des Add-ons überstehen */

const disk = new Map<string, string>();
const load = async () => {
  vi.resetModules();
  return import("../drafts");
};
const model: Model = { alias: "Test", triggers: [{ k: "time", at: "22:00" }], conditions: [], actions: [] };

beforeEach(() => {
  disk.clear();
  vi.stubGlobal("localStorage", { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v), removeItem: (k: string) => void disk.delete(k) });
  vi.stubGlobal("window", { location: { hash: "" } });
});

describe("Entwürfe", () => {
  it("sind nach dem Neuladen wieder da und verschwinden nach dem Speichern", async () => {
    const a = await load();
    a.startDraft(model, { lead: true });
    expect(window.location.hash).toBe("#/automationen/neu/entwurf");
    const b = await load();
    // Beim Zurückkommen führt er nicht noch einmal durch alles
    expect(b.draftStore.get()).toEqual({ n: 0, model, back: undefined });
    b.draftStore.set(null);
    expect((await load()).draftStore.get()).toBeNull();
    expect(disk.size).toBe(0);
  });
  it("merken sich offene Änderungen je Ablauf", async () => {
    const a = await load(), raw = { id: "1", alias: "Test" } as unknown as Config;
    a.writeEdit("1", { model, raw });
    expect(a.readEdit("1")).toMatchObject({ model, raw });
    expect(a.readEdit("2")).toBeNull();
    a.writeEdit("1", null);
    expect(a.readEdit("1")).toBeNull();
  });
  it("stolpern nicht über Fremdes oder einen gesperrten Speicher", async () => {
    disk.set("jotunland.entwurf", "{kaputt");
    expect((await load()).draftStore.get()).toBeNull();
    disk.set("jotunland.entwurf", JSON.stringify({ v: 0, model }));
    expect((await load()).draftStore.get()).toBeNull();
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("gesperrt"); }, setItem: () => { throw new Error("voll"); }, removeItem: () => undefined });
    const a = await load();
    expect(() => a.startDraft(model)).not.toThrow();
    expect(a.draftStore.get()?.model.alias).toBe("Test");
  });
});

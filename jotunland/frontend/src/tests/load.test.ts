import { afterEach, describe, expect, it, vi } from "vitest";

// Die Tests laufen ohne Browser: load.ts sucht beim Laden nach der Startdatei
vi.stubGlobal("document", { querySelector: () => null });
const { load, serverVersion } = await import("../load");

const fails = (n: number) => {
  let i = 0;
  return vi.fn(async () => {
    if (i++ < n) throw new Error("Datei fehlt");
    return "da";
  });
};

describe("Teile nachladen", () => {
  it("wartet, solange der Server weg ist, und lädt nicht neu", async () => {
    const reload = vi.fn(() => true), part = fails(5);
    expect(await load(part, async () => "weg", reload, 0)).toBe("da");
    expect(part).toHaveBeenCalledTimes(6);
    expect(reload).not.toHaveBeenCalled();
  });
  it("lädt neu, wenn der Server eine neue Version hat", async () => {
    const reload = vi.fn(() => true);
    void load(fails(9), async () => "neu", reload, 0);
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });
  it("gibt nach dem Neuladen auf, statt sich im Kreis zu drehen", async () => {
    const part = fails(9);
    await expect(load(part, async () => "gleich", () => false, 0)).rejects.toThrow("Datei fehlt");
    expect(part).toHaveBeenCalledTimes(3);
  });
});

describe("Version am Server", () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = (html: string, ok = true) => vi.stubGlobal("fetch", async () => ({ ok, text: async () => html }));
  it("erkennt gleich, neu und weg", async () => {
    answer('<div id="root"></div><script src="./assets/index-abc.js">');
    expect(await serverVersion("index-abc.js")).toBe("gleich");
    expect(await serverVersion("index-alt.js")).toBe("neu");
    answer("<h1>Anmelden</h1>");
    expect(await serverVersion("index-abc.js")).toBe("weg");
    answer("", false);
    expect(await serverVersion("index-abc.js")).toBe("weg");
    vi.stubGlobal("fetch", async () => Promise.reject(new Error("Netz weg")));
    expect(await serverVersion("index-abc.js")).toBe("weg");
  });
});

// @ts-expect-error Die Tests laufen in Node, seine Typen sind aber nicht eingebunden
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { INKS, NOW, paced, REST, SLOW } from "../stage/brush";
import { fullPace, judge, type Pace } from "../stage/engine";
import { PANE_AT, PANE_POINTS, PARTS, WIRES } from "../stage/shape";
import { moonPath } from "../stage/sky";
import { along, measure, tempo } from "../stage/streams";

const sources = Object.entries(import.meta.glob<string>("../stage/*.ts", { query: "?raw", import: "default", eager: true })).map(([path, text]) => ({ name: path.split("/").pop()!, text }));

describe("Leitungen", () => {
  it("misst gerade Stücke genau und Bögen auf weniger als ein Promille", () => {
    expect(measure("M10 20H40V60L10 100")).toMatchObject({ length: 30 + 40 + 50 });
    // Viertelparabel: Länge mit feinen Schritten nachgerechnet
    let way = 0;
    for (let i = 0, x = 0, y = 0; i <= 100_000; i++) {
      const q = i / 100_000, nx = 2 * q * (1 - q) * 100 + q * q * 100, ny = q * q * 100;
      if (i) way += Math.hypot(nx - x, ny - y);
      x = nx;
      y = ny;
    }
    expect(Math.abs(measure("M0,0 Q100,0 100,100").length / way - 1)).toBeLessThan(0.001);
  });
  it("führt vom Anfang bis genau ans Ende und dazwischen in gleichen Schritten", () => {
    for (const d of [...Object.values(WIRES), `M${PARTS.pv}L10,20`, "M100 100H350Q400 100 400 150V300"]) {
      const track = measure(d), ends = d.match(/-?[\d.]+/g)!.map(Number);
      expect(along(track, 0).map((v) => +v.toFixed(1))).toEqual(ends.slice(0, 2));
      if (!d.endsWith("V300")) expect(along(track, track.length).map((v) => +v.toFixed(1))).toEqual(ends.slice(-2));
      const step = track.length / 40, ways = Array.from({ length: 40 }, (_, i) => Math.hypot(...(along(track, i * step).map((v, k) => v - along(track, (i + 1) * step)[k]) as [number, number])));
      // an Ecken ist die Luftlinie kürzer als der Weg, länger nie
      expect(Math.max(...ways)).toBeLessThan(step * 1.02);
      expect(ways.filter((w) => w > step * 0.97).length).toBeGreaterThan(34);
    }
    expect(along(measure("M0 0H10"), -5)).toEqual([0, 0]);
    expect(along(measure("M0 0H10"), 50)).toEqual([10, 0]);
  });
  it("wird mit der Leistung schneller, aber nicht hektisch", () => {
    expect(tempo(400)).toBeCloseTo(1);
    expect(tempo(50)).toBeGreaterThan(0.6);
    expect(tempo(5000)).toBeGreaterThan(2 * tempo(400));
    expect(tempo(11_000)).toBeLessThan(3);
  });
  it("braucht nur bei schnellem Strom jedes Bild", () => {
    expect([paced(0), paced(20), paced(100)]).toEqual([REST, SLOW, NOW]);
  });
});

describe("Takt", () => {
  const run = (p: Pace, step: number, n: number, want?: number) => {
    for (let i = 0; i < n; i++) p = judge(p, step, want);
    return p;
  };
  it("bleibt voll, solange die Bilder pünktlich kommen", () => {
    expect(run(fullPace(), 16.7, 1000).level).toBe(2);
    expect(run(fullPace(), 33.3, 1000, SLOW).level).toBe(2); // so bestellt, nicht verspätet
    let p = fullPace();
    for (let i = 0; i < 1000; i++) p = judge(p, i % 10 ? 16.7 : 60); // ab und zu ein Hänger
    expect(p.level).toBe(2);
  });
  it("tut weniger, wenn das Gerät dauerhaft nicht mitkommt", () => {
    expect(run(fullPace(), 40, 31).level).toBe(1);
    expect(run(fullPace(), 90, 100).level).toBe(0);
  });
  it("versucht es später wieder, nach jedem Fehlschlag seltener", () => {
    let p = run(fullPace(), 40, 31);
    expect([p.level, p.trust]).toEqual([1, 600]);
    p = run(p, 33.3, 600);
    expect(p.level).toBe(2);
    p = run(p, 40, 31);
    expect(run(p, 33.3, 600).level).toBe(1);
    expect(run(p, 33.3, 1200).level).toBe(2);
  });
});

describe("Zeichnung", () => {
  it("kennt jede Farbe, mit der gemalt wird, und styles.css hat sie auch", () => {
    const used = new Set(sources.filter((f) => f.name !== "brush.ts").flatMap((f) => f.text.match(/--[a-z][a-z-]*[a-z]/g) ?? []));
    const css: string = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
    expect(sources.length).toBeGreaterThan(6);
    expect(used.size).toBeGreaterThan(10);
    for (const name of used) expect(INKS).toContain(name);
    for (const name of INKS) expect(css).toContain(`${name}:`);
  });
  it("kommt ohne React und ohne Seite aus, sonst liefe sie nicht im eigenen Thread", () => {
    for (const { name, text } of sources) {
      const imports = [...text.matchAll(/^import (?!type)[^;]* from "([^"]+)"/gm)].map((m) => m[1]);
      expect(imports.filter((x) => !x.startsWith("./") && x !== "../format"), name).toEqual([]);
    }
  });
  it("hat zu jedem Fenster einen Platz für kalte Luft", () => {
    expect(PANE_AT).toHaveLength(PANE_POINTS.length);
  });
  it("zeichnet den Mond zunehmend von rechts und abnehmend von links", () => {
    expect(moonPath(0.25, 24)).toBe("M0 -24A24 24 0 0 1 0 24A0.00 24 0 0 0 0 -24Z");
    expect(moonPath(0.75, 24)).toBe("M0 -24A24 24 0 0 0 0 24A0.00 24 0 0 0 0 -24Z");
    // voll: beide Bögen zusammen ein Kreis, neu: beide auf derselben Seite
    expect(moonPath(0.4999, 24)).toMatch(/0 0 1 0 24A24\.00 24 0 0 1 0 -24Z$/);
    expect(moonPath(0.0001, 24)).toMatch(/0 0 1 0 24A24\.00 24 0 0 0 0 -24Z$/);
  });
});

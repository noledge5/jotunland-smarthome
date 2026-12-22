import { describe, expect, it } from "vitest";
import { clock, minutesOf, pieces } from "../components/DayBand";

describe("Tagesband", () => {
  it("rechnet Uhrzeiten hin und zurück, 24 Uhr ist 0 Uhr", () => {
    expect(minutesOf("06:30:00")).toBe(390);
    expect(clock(390)).toBe("06:30");
    expect(clock(1440)).toBe("00:00");
  });
  it("zeigt Komfort über Mitternacht in zwei Stücken, gleiche Zeiten als ganzen Tag", () => {
    expect(pieces(360, 1320)).toEqual([[360, 1320]]);
    expect(pieces(1200, 420)).toEqual([[0, 420], [1200, 1440]]);
    expect(pieces(360, 360).reduce((n, [a, b]) => n + b - a, 0)).toBe(1440);
    expect(pieces(0, 1440)).toEqual([[0, 1440]]);
  });
});

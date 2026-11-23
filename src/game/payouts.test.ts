import { describe, expect, it } from "vitest";
import { wsopBands, wsopPayouts, wsopPrizes } from "./payouts";

/** Real 2025 WSOP $5,000 8-max: 735 entries, $3,381,000 pool, 111 paid (Card Player results). */
const REAL_735: Record<number, number> = {
  1: 606849, 2: 404532, 3: 283554, 4: 201811, 5: 145875, 6: 107115, 7: 79921, 8: 60608, 9: 46727,
  10: 36636, 12: 29218, 16: 23711, 24: 19585, 32: 16471, 64: 9932, 111: 9932,
};

describe("WSOP payouts", () => {
  it("matches a real WSOP prize list: top 9 within 2%, bands within 4% down to 39th, min cash twice the buy-in", () => {
    const p = wsopPrizes(3_381_000, 111, 10_000, 8);
    expect(p).toHaveLength(111);
    expect(p.reduce((a, b) => a + b, 0)).toBe(3_381_000);
    for (const [place, real] of Object.entries(REAL_735)) {
      const got = p[Number(place) - 1]!;
      const tolerance = Number(place) <= 9 ? 0.02 : Number(place) <= 39 ? 0.04 : 0.01;
      expect(Math.abs(got / real - 1)).toBeLessThan(tolerance);
    }
  });

  it("gives McCade's event #2 (2026: 570 entries, $2,622,000) a 1st place within 2% of the real $502,985", () => {
    const p = wsopPayouts(570, 5000, 2_622_000 / (570 * 5000), 8, 86 / 570);
    expect(p).toHaveLength(86);
    expect(Math.abs(p[0]! / 502_985 - 1)).toBeLessThan(0.02);
    expect(p[85]).toBe(10_000);
  });

  it("pays bands by table size: 8-handed 10-11, 12-15, then eights; 9-handed 10-11, 12-13, 14-17, then nines", () => {
    expect(wsopBands(60, 8).slice(0, 4)).toEqual([[10, 11], [12, 15], [16, 23], [24, 31]]);
    expect(wsopBands(60, 9).slice(0, 5)).toEqual([[10, 11], [12, 13], [14, 17], [18, 26], [27, 35]]);
  });

  it("never pays a lower place more, and always adds up to the pool", () => {
    for (const entries of [30, 75, 200, 570, 1493, 6000, 10_000]) {
      const p = wsopPayouts(entries, 1500, 0.9, 9);
      for (let i = 1; i < p.length; i++) expect(p[i]).toBeLessThanOrEqual(p[i - 1]!);
      expect(p.reduce((a, b) => a + b, 0)).toBeCloseTo(entries * 1500 * 0.9, 0);
    }
  });
});

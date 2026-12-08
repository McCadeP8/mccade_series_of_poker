import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { estimatedCashLevel, shareLeft } from "./cashing";
import { readLibrary } from "./library";

const library = readLibrary(readFileSync("data/events/events.csv", "utf8"), readFileSync("data/events/structures.csv", "utf8"));
const event = (n: number) => library.events.find((e) => e.number === n)!;
const day1 = (n: number) => event(n).days[0]!.levels!;

describe("estimated cashing", () => {
  it("leaves fewer in as the blinds rise", () => {
    expect(shareLeft(250, false)).toBeGreaterThan(1);
    expect(shareLeft(20, false)).toBeLessThan(shareLeft(40, false));
    expect(shareLeft(20, true)).toBeGreaterThan(shareLeft(20, false));
  });

  it("puts the money on Day 1 where the real Day 1 bagged fewer than were paid, and on Day 2 where it bagged more", () => {
    // Real Day 1s: #13 kept 7.3% and #10 5% (15% paid); #5 kept 17%, #16 17.7% and #34 19.1% (15% and under paid).
    for (const n of [10, 13]) expect(estimatedCashLevel(event(n))!).toBeLessThanOrEqual(day1(n));
    for (const n of [5, 16, 34]) expect(estimatedCashLevel(event(n))!).toBeGreaterThan(day1(n));
  });

  it("has no guess for a heads-up bracket", () => {
    expect(estimatedCashLevel(event(7))).toBeNull();
  });
});

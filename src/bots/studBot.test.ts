import { describe, expect, it } from "vitest";
import { simulateTable } from "./skillStats";
import type { Skills } from "./botInput";
import { SKILL_NAMES } from "./botInput";

const flat = (v: number): Skills => Object.fromEntries(SKILL_NAMES.map((n) => [n, v])) as unknown as Skills;
const skilled = (accuracy: number, style: Partial<Skills>): Skills => ({ ...flat(50), accuracy, ...style });

describe("the Stud bot", () => {
  it("plays every Stud game legally to the end, chips kept", () => {
    for (const game of ["stud", "stud8", "razz"] as const) {
      const stats = simulateTable(new Array(6).fill(flat(50)), { hands: 40, seed: 3, stackBb: 60, equityTrials: 8, game });
      expect(stats.reduce((s, x) => s + x.net, 0)).toBe(0);
      // Plays some hands on third street, not all.
      const vpip = stats.reduce((s, x) => s + x.vpip.taken, 0) / stats.reduce((s, x) => s + x.vpip.chances, 0);
      expect(vpip).toBeGreaterThan(0.1);
      expect(vpip).toBeLessThan(0.7);
    }
  });

  it("rewards skill: sharp, sound players beat loose, passive calling stations", () => {
    const good = skilled(90, { handsPlayed: 45, aggression: 85, raiseVsCall: 70, foldToBets: 55, showdown: 45 });
    const bad = skilled(10, { handsPlayed: 95, aggression: 5, raiseVsCall: 5, foldToBets: 3, showdown: 97 });
    let goodNet = 0;
    for (let seed = 1; seed <= 3; seed++) {
      // Rotated so both kinds sit in every seat.
      const seats = [good, bad, good, bad, good, bad];
      const stats = simulateTable(seed % 2 ? seats : seats.slice().reverse(), { hands: 120, seed, stackBb: 80, equityTrials: 8, game: "stud" });
      const seatsNow = seed % 2 ? seats : seats.slice().reverse();
      stats.forEach((s, i) => (goodNet += seatsNow[i] === good ? s.net : 0));
    }
    expect(goodNet).toBeGreaterThan(0);
  }, 60_000);
});

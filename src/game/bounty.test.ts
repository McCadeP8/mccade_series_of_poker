import { describe, expect, it } from "vitest";
import { createRng } from "../engine/rng";
import { chooseRandomAction } from "../bots/randomBot";
import { EIGHTEEN_PLAYER, newTournament, playOut, type Decider } from "./tournament";
import { drawEnvelope, knockedOutBy, mysteryEnvelopes, splitBounty } from "./bounty";

const names = Array.from({ length: 40 }, (_, i) => `P${i}`);
const random = (seed: number): Decider => {
  const rng = createRng(seed);
  return (_t, _table, legal) => ({ action: chooseRandomAction(legal, rng), ms: 4000 });
};

describe("bounties", () => {
  it("mystery envelopes add up to the pool, one big top prize, the rest small", () => {
    for (const [pool, n] of [
      [1_500_000, 80],
      [6_843_300, 2850],
      [9000, 3],
    ] as const) {
      const env = mysteryEnvelopes(pool, n);
      expect(env).toHaveLength(n);
      expect(env.reduce((a, b) => a + b, 0)).toBe(pool);
      expect(env.every((v) => v > 0)).toBe(true);
      if (n >= 80) {
        expect(env[0]! / pool).toBeGreaterThan(0.1);
        expect(env[0]! / pool).toBeLessThan(0.2);
        expect(env[n - 1]!).toBeLessThan(pool / n);
      }
    }
  });

  it("draws, splits and finds who knocked a player out", () => {
    const { amount, left } = drawEnvelope([5, 3, 1], 42);
    expect([5, 3, 1]).toContain(amount);
    expect(left.reduce((a, b) => a + b, 0) + amount).toBe(9);
    expect(splitBounty(501, 2)).toEqual([251, 250]);
    // Seat 2 was all in for the main pot only: whoever won that pot knocked them out.
    expect(knockedOutBy([{ eligible: [0, 1, 2], winners: [1] }, { eligible: [0, 1], winners: [0] }], 2)).toEqual([1]);
  });

  it("knockout bounties: every entry's bounty is paid exactly once (the winner keeps their own)", () => {
    const t = playOut(newTournament({ ...EIGHTEEN_PLAYER, seed: 11, names, heroId: null, bounty: { kind: "knockout", amount: 500 } }), random(11));
    const won = Object.values(t.bounties!.won).reduce((a, b) => a + b, 0);
    expect(won).toBe(500 * t.players.length);
    const winner = t.players.find((p) => p.stack > 0)!;
    expect(t.bounties!.won[winner.id]).toBeGreaterThanOrEqual(500);
    expect(t.events.filter((e) => e.type === "bounty").length).toBeGreaterThanOrEqual(t.players.length - 1);
  });

  it("mystery bounties: the whole pool is paid out once they start", () => {
    const t = playOut(newTournament({ ...EIGHTEEN_PLAYER, seed: 12, names, heroId: null, bounty: { kind: "mystery", amount: 300, fromDay: 1 } }), random(12));
    const won = Object.values(t.bounties!.won).reduce((a, b) => a + b, 0);
    expect(won).toBe(300 * t.players.length);
    expect(t.bounties!.envelopes).toEqual([]);
  });
});

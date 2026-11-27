import { describe, expect, it } from "vitest";
import { bankAfter, FINAL_TABLE_BANK_MS, finalTableBanks, formatBank, refillBanks, TIME_BANK_MS, turnClock } from "./clock";
import { thinkTime, tempoFor } from "../bots/thinkTime";
import { createRng } from "../engine/rng";

describe("player clock", () => {
  it("the first 30 seconds of a turn are free", () => {
    expect(bankAfter(TIME_BANK_MS, 29_000)).toBe(TIME_BANK_MS);
    expect(bankAfter(TIME_BANK_MS, 45_000)).toBe(TIME_BANK_MS - 15_000);
  });
  it("times out only when the shot clock and bank are both gone", () => {
    expect(turnClock(5_000, 34_000).timedOut).toBe(false);
    expect(turnClock(5_000, 35_000).timedOut).toBe(true);
    expect(turnClock(5_000, 35_000).bankLeft).toBe(0);
  });
  it("banks refill each day and grow at the final table", () => {
    const banks = [10_000, 0, TIME_BANK_MS];
    refillBanks(banks);
    expect(banks).toEqual([TIME_BANK_MS, TIME_BANK_MS, TIME_BANK_MS]);
    finalTableBanks(banks, [1]);
    expect(banks[1]).toBe(TIME_BANK_MS + FINAL_TABLE_BANK_MS);
  });
  it("formats the bank", () => {
    expect(formatBank(TIME_BANK_MS)).toBe("2:00");
    expect(formatBank(6_500)).toBe("0:07");
  });
  it("tempo is steady per player and in range", () => {
    expect(tempoFor(42)).toBe(tempoFor(42));
    for (let id = 0; id < 200; id++) expect(tempoFor(id)).toBeGreaterThanOrEqual(0.7);
  });
});

describe("bot think time", () => {
  const betting = {
    street: "preflop",
    players: [{ stack: 1000, committed: 0, totalCommitted: 0 }, { stack: 0, committed: 1000, totalCommitted: 1000 }],
  } as never;
  it("never runs a bot out of time", () => {
    const rng = createRng(1);
    for (let i = 0; i < 500; i++) {
      const ms = thinkTime({ betting, legal: { seat: 0, callAmount: 1000 } as never, action: { type: "call" }, tempo: 1.4, bankLeft: 3_000, delay: 10_000, rng });
      expect(ms).toBeLessThan(13_000);
    }
  });
  it("a call for your stack takes longer than an easy fold", () => {
    const rng = createRng(2);
    const avg = (f: () => number) => Array.from({ length: 300 }, f).reduce((a, b) => a + b) / 300;
    const easy = { street: "preflop", players: [{ stack: 1000, committed: 0, totalCommitted: 0 }, { stack: 980, committed: 20, totalCommitted: 20 }] } as never;
    const fold = avg(() => thinkTime({ betting: easy, legal: { seat: 0, callAmount: 20 } as never, action: { type: "fold" }, tempo: 1, bankLeft: TIME_BANK_MS, delay: 10_000, rng }));
    const call = avg(() => thinkTime({ betting, legal: { seat: 0, callAmount: 1000 } as never, action: { type: "call" }, tempo: 1, bankLeft: TIME_BANK_MS, delay: 10_000, rng }));
    expect(call).toBeGreaterThan(fold * 2);
  });
});

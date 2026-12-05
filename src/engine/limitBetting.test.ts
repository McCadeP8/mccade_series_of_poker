import { describe, expect, it } from "vitest";
import { applyAction, LIMIT_CAP, legalActions, potTotal, startHand, type BettingState } from "./betting";
import { actInHand, dealHand, finishHand, isHandOver } from "./hand";
import { buildHandLog, replayHand } from "./handLog";
import { createRng } from "./rng";

/** 20/40 blinds: small bet 40 (preflop, flop), big bet 80 (turn, river). */
const limitHand = (stacks: number[], button = 0) => startHand({ stacks, button, smallBlind: 20, bigBlind: 40, limit: true });
const raise = (s: BettingState) => applyAction(s, { type: "raise", to: legalActions(s)!.minRaiseTo });
const call = (s: BettingState) => applyAction(s, { type: "call" });
const check = (s: BettingState) => applyAction(s, { type: "check" });

describe("Limit betting", () => {
  it("raises one small bet at a time before the flop: a bet and three raises, then capped", () => {
    let s = limitHand([5000, 5000, 5000, 5000]);
    // Seat 3 is under the gun (button 0, blinds 1 and 2).
    expect(legalActions(s)).toMatchObject({ seat: 3, callAmount: 40, canRaise: true, minRaiseTo: 80, maxRaiseTo: 80 });
    s = raise(s); // 80 (2 bets)
    expect(legalActions(s)).toMatchObject({ minRaiseTo: 120, maxRaiseTo: 120 });
    s = raise(s); // 120 (3)
    s = raise(s); // 160 (4, the cap)
    expect(legalActions(s)).toMatchObject({ seat: 2, callAmount: 120, canRaise: false });
    expect(() => applyAction(s, { type: "raise", to: 200 })).toThrow();
  });

  it("only takes the exact bet size", () => {
    const s = limitHand([5000, 5000, 5000]);
    expect(() => applyAction(s, { type: "raise", to: 120 })).toThrow();
    expect(() => applyAction(s, { type: "raise", to: 60 })).toThrow();
  });

  it("bets the small bet on the flop and the big bet on the turn and river", () => {
    let s = limitHand([5000, 5000, 5000]);
    s = call(s); // button calls
    s = call(s); // small blind completes
    s = check(s); // big blind checks: flop
    expect(s.street).toBe("flop");
    expect(legalActions(s)).toMatchObject({ canCheck: true, minRaiseTo: 40, maxRaiseTo: 40 });
    s = check(check(check(s)));
    expect(s.street).toBe("turn");
    expect(legalActions(s)).toMatchObject({ minRaiseTo: 80, maxRaiseTo: 80 });
    s = applyAction(s, { type: "bet", to: 80 });
    expect(legalActions(s)).toMatchObject({ callAmount: 80, minRaiseTo: 160 });
  });

  it("lifts the cap when only two players are left in the hand", () => {
    let s = limitHand([5000, 5000]);
    for (let i = 0; i < 6; i++) s = raise(s);
    expect(legalActions(s)!.canRaise).toBe(true);
    expect(s.players.map((p) => p.committed).sort((a, b) => a - b)).toEqual([240, 280]);
  });

  it("goes all-in for less than a bet; half a bet or more counts as a raise, less is completed", () => {
    // Turn, big bet 80. Seat 1 has 50 left (over half): a full raise, and the next raise is 80 over it.
    let s = limitHand([5000, 90, 5000]);
    s = check(call(call(s))); // button calls, small blind (seat 1) completes, big blind checks; flop
    s = check(check(check(s)));
    s = applyAction(s, { type: "bet", to: 50 }); // seat 1 all-in for 50 (bet 80): half or more
    expect(s.players[1]!.allIn).toBe(true);
    expect(legalActions(s)).toMatchObject({ seat: 2, callAmount: 50, minRaiseTo: 130 });
    // Under half: 30 all-in, the next player completes to 80.
    let t = limitHand([5000, 70, 5000]);
    t = check(call(call(t)));
    t = check(check(check(t)));
    t = applyAction(t, { type: "bet", to: 30 });
    expect(legalActions(t)).toMatchObject({ seat: 2, callAmount: 30, minRaiseTo: 80 });
  });

  it("doesn't reopen the betting for a player who already acted after a short all-in", () => {
    // Flop, small bet 40: seat 1 bets 40, seat 2 has 50 and goes all-in (a raise of 10: short), seat 0 calls, seat 1 may only call.
    let s = limitHand([5000, 5000, 90]);
    s = check(call(call(s)));
    s = applyAction(s, { type: "bet", to: 40 });
    s = applyAction(s, { type: "raise", to: 50 });
    expect(legalActions(s)).toMatchObject({ seat: 0, callAmount: 50, canRaise: true, minRaiseTo: 80 });
    s = call(s);
    expect(legalActions(s)).toMatchObject({ seat: 1, callAmount: 10, canRaise: false });
  });

  it("leaves No-Limit as it was", () => {
    const s = startHand({ stacks: [5000, 5000, 5000], button: 0, smallBlind: 20, bigBlind: 40 });
    expect(s.limit).toBeUndefined();
    expect(legalActions(s)).toMatchObject({ minRaiseTo: 80, maxRaiseTo: 5000 });
  });

  it("random play never loses chips, never stalls, and never passes the cap with three or more in", () => {
    const rng = createRng(42);
    for (let h = 0; h < 3000; h++) {
      const n = 2 + Math.floor(rng() * 6);
      const stacks = Array.from({ length: n }, () => 1 + Math.floor(rng() * 1000));
      let s = startHand({ stacks, button: h % n, smallBlind: 10, bigBlind: 20, limit: true });
      const total = stacks.reduce((a, b) => a + b, 0);
      for (let guard = 0; s.status === "betting"; guard++) {
        expect(guard).toBeLessThan(200);
        const legal = legalActions(s)!;
        const r = rng();
        if (legal.canRaise && r < 0.4) s = applyAction(s, { type: legal.callAmount === 0 && s.currentBet === 0 ? "bet" : "raise", to: legal.minRaiseTo });
        else if (legal.callAmount > 0 && r < 0.85) s = applyAction(s, { type: "call" });
        else if (legal.canCheck) s = applyAction(s, { type: "check" });
        else s = applyAction(s, { type: "fold" });
        if (s.players.filter((p) => !p.folded).length > 2) expect(s.bets ?? 0).toBeLessThanOrEqual(LIMIT_CAP);
        expect(s.players.reduce((a, p) => a + p.stack, 0) + potTotal(s)).toBe(total);
      }
    }
  });

  it("logs a Limit hand as LHE and replays it from the log", () => {
    let hand = dealHand({ stacks: [3000, 85, 3000, 3000], button: 0, smallBlind: 20, bigBlind: 40, limit: true, seed: 3 });
    const rng = createRng(4);
    while (!isHandOver(hand)) {
      const legal = legalActions(hand.betting)!;
      hand = actInHand(hand, legal.canRaise && rng() < 0.5 ? { type: "raise", to: legal.minRaiseTo } : legal.callAmount ? { type: "call" } : { type: "check" });
    }
    const log = buildHandLog(hand, finishHand(hand), { handId: "l1" });
    expect(log.hand.variant).toBe("LHE");
    expect(replayHand(log).hand.betting).toEqual(hand.betting);
  });
});

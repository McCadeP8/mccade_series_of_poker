import { describe, expect, it } from "vitest";
import { applyAction, legalActions, potTotal, startHand, type Action } from "./betting";
import { cardFromString, type Card } from "./cards";
import { actInHand, dealHand, finishHand, isHandOver } from "./hand";
import { buildHandLog, replayHand } from "./handLog";
import { resolveHand } from "./pots";

const cards = (text: string): Card[] => text.split(" ").map(cardFromString);
const check: Action = { type: "check" };

describe("bomb pot", () => {
  const start = () => startHand({ stacks: [1000, 1000, 1000, 1000], button: 0, smallBlind: 0, bigBlind: 20, ante: 20, anteType: "each", bombPot: true, potLimit: true });

  it("takes the ante from everyone, posts no blinds and starts on the flop left of the button", () => {
    const s = start();
    expect(s.street).toBe("flop");
    expect(s.smallBlindSeat).toBe(-1);
    expect(s.bigBlindSeat).toBe(-1);
    expect(potTotal(s)).toBe(80);
    expect(s.players.map((p) => p.stack)).toEqual([980, 980, 980, 980]);
    expect(s.toAct).toBe(1);
    expect(s.bombPot).toBe(true);
  });

  it("makes the ante the smallest bet and the pot the biggest", () => {
    const legal = legalActions(start())!;
    expect(legal.canCheck).toBe(true);
    expect(legal.minRaiseTo).toBe(20);
    expect(legal.maxRaiseTo).toBe(80);
  });

  it("moves to the turn when everyone checks the flop", () => {
    const s = [check, check, check, check].reduce(applyAction, start());
    expect(s.street).toBe("turn");
  });

  it("lets a short stack ante all-in", () => {
    const s = startHand({ stacks: [1000, 10, 1000], button: 0, smallBlind: 0, bigBlind: 20, ante: 20, anteType: "each", bombPot: true, potLimit: true });
    expect(s.players[1]!.allIn).toBe(true);
    expect(potTotal(s)).toBe(50);
  });
});

describe("two boards", () => {
  it("deals both boards card for card and splits each pot between them", () => {
    let hand = dealHand({ stacks: [1000, 1000, 1000], button: 0, smallBlind: 0, bigBlind: 20, ante: 20, anteType: "each", bombPot: true, potLimit: true, game: "omaha", boards: 2, seed: 7 });
    expect(hand.board).toHaveLength(3);
    expect(hand.board2).toHaveLength(3);
    while (!isHandOver(hand)) hand = actInHand(hand, check);
    expect(hand.board).toHaveLength(5);
    expect(hand.board2).toHaveLength(5);
    const all = [...hand.board, ...hand.board2!, ...hand.holeCards.flat()].map((c) => c.rank + c.suit);
    expect(new Set(all).size).toBe(all.length);
    const result = finishHand(hand);
    expect(result.ranks2).toBeDefined();
    expect(result.finalStacks.reduce((a, b) => a + b, 0)).toBe(3000);
  });

  it("gives each board's half to its best hand, the odd chip to the first board", () => {
    const state = startHand({ stacks: [1000, 1000, 1000], button: 0, smallBlind: 0, bigBlind: 1, ante: 1, anteType: "each", bombPot: true, potLimit: true });
    const done = [check, check, check, check, check, check, check, check, check].reduce(applyAction, state);
    expect(done.status).toBe("showdown");
    // Seat 1 has the aces (best on board 1); seat 2 makes a flush on board 2.
    const holes = [cards("2c 3d 5h 7s"), cards("Ac Ad Kh Qs"), cards("8h 9h 2s 3s")];
    const board1 = cards("As Kd 7c 5d 2h");
    const board2 = cards("Th Jh 4h 4d 6s");
    const result = resolveHand(done, holes, board1, "omaha", board2);
    expect(result.pots[0]!.winners).toEqual([1]);
    expect(result.pots[0]!.winners2).toEqual([2]);
    // A pot of 3: 2 to board 1, 1 to board 2.
    expect(result.winnings).toEqual([0, 2, 1]);
  });

  it("lets one hand scoop both boards", () => {
    const state = startHand({ stacks: [1000, 1000], button: 0, smallBlind: 0, bigBlind: 10, ante: 10, anteType: "each", bombPot: true, potLimit: true });
    const done = [check, check, check, check, check, check].reduce(applyAction, state);
    const holes = [cards("Ac Ad Ah 2s"), cards("3h 3s 8h 9s")];
    const result = resolveHand(done, holes, cards("As Kd 7c 5d 2h"), "omaha", cards("Ks Qd Jc 6d 2c"));
    expect(result.winnings).toEqual([20, 0]);
  });

  it("logs each player's hand on both boards and which board's half they won", () => {
    for (let seed = 1; seed <= 20; seed++) {
      let hand = dealHand({ stacks: [1000, 1000, 1000], button: 0, smallBlind: 0, bigBlind: 20, ante: 20, anteType: "each", bombPot: true, potLimit: true, game: "omaha", boards: 2, seed });
      while (!isHandOver(hand)) hand = actInHand(hand, legalActions(hand.betting)!.canCheck ? check : { type: "call" });
      const result = finishHand(hand);
      const log = buildHandLog(hand, result, { handId: `bomb-${seed}` });
      for (const p of log.players) {
        expect(p.boardDescriptions).toHaveLength(2);
        expect(p.boardDescriptions![0]).toBe(p.handDescription);
        expect(p.wonAPot).toBe(p.wonBoards![0] || p.wonBoards![1]);
        expect(p.won > 0).toBe(p.wonAPot);
      }
      // The log plays back to the same hand: a bomb pot, on two boards.
      const again = replayHand(log);
      expect(again.result.finalStacks).toEqual(result.finalStacks);
      expect(again.hand.board2).toEqual(hand.board2);
      // Someone wins each board.
      expect(log.players.some((p) => p.wonBoards![0])).toBe(true);
      expect(log.players.some((p) => p.wonBoards![1])).toBe(true);
    }
  });
});

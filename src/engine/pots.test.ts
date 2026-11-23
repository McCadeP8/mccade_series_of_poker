import { describe, expect, it } from "vitest";
import {
  applyAction,
  legalActions,
  potTotal,
  startHand,
  type Action,
  type BettingState,
  type HandSetup,
} from "./betting";
import { cardFromString, createDeck, deal, shuffle, type Card } from "./cards";
import { awardPots, buildPots, resolveHand } from "./pots";
import { createRng } from "./rng";

const blinds = { smallBlind: 50, bigBlind: 100 };
const start = (stacks: number[], extra: Partial<HandSetup> = {}) =>
  startHand({ stacks, button: 0, ...blinds, ...extra });

const fold: Action = { type: "fold" };
const check: Action = { type: "check" };
const call: Action = { type: "call" };
const raise = (to: number): Action => ({ type: "raise", to });
const play = (state: BettingState, ...actions: Action[]) => actions.reduce(applyAction, state);

const cards = (text: string): Card[] => text.split(" ").map(cardFromString);
const holes = (...hands: string[]) => hands.map(cards);

/** A board with no straight or flush possible, so pocket pairs and high cards decide. */
const dryBoard = cards("2c 7d 9h Js 3c");

describe("three-way all-in with different stacks", () => {
  // Seat 0 shoves 1000; seat 1 calls all-in for 300; seat 2 calls all-in for 600.
  const allIn = () => play(start([1000, 300, 600]), raise(1000), call, call);

  it("builds a main pot, a side pot, and refunds the uncalled chips", () => {
    const state = allIn();
    expect(state.status).toBe("showdown");
    expect(buildPots(state)).toEqual({
      pots: [
        { amount: 900, eligible: [0, 1, 2] },
        { amount: 600, eligible: [0, 2] },
      ],
      refunds: [400, 0, 0],
    });
  });

  it("the short stack wins only the main pot", () => {
    const result = resolveHand(allIn(), holes("Qh Qd", "Ah Ad", "Kh Kd"), dryBoard);
    expect(result.pots.map((p) => p.winners)).toEqual([[1], [2]]);
    expect(result.winnings).toEqual([0, 900, 600]);
    expect(result.finalStacks).toEqual([400, 900, 600]);
  });

  it("the big stack wins everything when it has the best hand", () => {
    const result = resolveHand(allIn(), holes("Ah Ad", "Kh Kd", "Qh Qd"), dryBoard);
    expect(result.finalStacks).toEqual([1900, 0, 0]);
  });

  it("the middle stack wins both pots but not the refund", () => {
    const result = resolveHand(allIn(), holes("Qh Qd", "Kh Kd", "Ah Ad"), dryBoard);
    expect(result.finalStacks).toEqual([400, 0, 1500]);
  });

  it("a tie for the main pot is split while the side pot goes to one player", () => {
    const result = resolveHand(allIn(), holes("Qh Td", "Ah Kd", "As Kc"), dryBoard);
    expect(result.pots.map((p) => p.winners)).toEqual([[1, 2], [2]]);
    expect(result.finalStacks).toEqual([400, 450, 1050]);
  });

  it("reports each showdown hand", () => {
    const result = resolveHand(allIn(), holes("Qh Qd", "Ah Ad", "Kh Kd"), dryBoard);
    expect(result.ranks.map((r) => r?.name)).toEqual(["Pair", "Pair", "Pair"]);
    expect(result.ranks[1]!.tiebreak[0]).toBe(14);
  });
});

describe("folded players", () => {
  it("leave their chips in the pot and cannot win it", () => {
    let state = play(start([1000, 1000, 1000]), raise(300), call, fold);
    state = play(state, check, raise(200), call); // flop
    state = play(state, check, check, check, check); // turn and river
    expect(state.status).toBe("showdown");
    expect(buildPots(state).pots).toEqual([{ amount: 1100, eligible: [0, 1] }]);

    // Seat 2 folded the best hand; seat 1 beats seat 0.
    const result = resolveHand(state, holes("Qh Qd", "Kh Kd", "Ah Ad"), dryBoard);
    expect(result.ranks[2]).toBeNull();
    expect(result.finalStacks).toEqual([500, 1600, 900]);
  });
});

describe("uncontested hands", () => {
  it("give the pot to the last player and return the uncalled raise, with no cards needed", () => {
    const state = play(start([1000, 1000, 1000]), raise(300), fold, fold);
    expect(state.status).toBe("uncontested");
    const result = resolveHand(state, [], []);
    expect(result.pots).toEqual([{ amount: 250, eligible: [0], winners: [0] }]);
    expect(result.refunds).toEqual([200, 0, 0]);
    expect(result.finalStacks).toEqual([1150, 950, 900]);
  });

  it("give a walk to the big blind", () => {
    const result = resolveHand(play(start([1000, 1000, 1000]), fold, fold), [], []);
    expect(result.finalStacks).toEqual([1000, 950, 1050]);
  });
});

describe("antes", () => {
  it("a big blind ante goes into the main pot", () => {
    let state = play(start([1000, 1000, 1000], { ante: 100 }), call, call, check);
    state = play(state, ...new Array<Action>(9).fill(check));
    expect(buildPots(state).pots).toEqual([{ amount: 400, eligible: [0, 1, 2] }]);
    const result = resolveHand(state, holes("Ah Ad", "Kh Kd", "Qh Qd"), dryBoard);
    expect(result.finalStacks).toEqual([1300, 900, 800]);
  });

  it("a big blind all-in on the ante alone can win only the ante", () => {
    let state = play(start([1000, 1000, 80], { ante: 100, anteFirst: true }), call, call);
    state = play(state, ...new Array<Action>(6).fill(check));
    expect(state.status).toBe("showdown");
    expect(buildPots(state).pots).toEqual([
      { amount: 80, eligible: [0, 1, 2] },
      { amount: 200, eligible: [0, 1] },
    ]);
    const result = resolveHand(state, holes("Kh Kd", "Qh Qd", "Ah Ad"), dryBoard);
    expect(result.finalStacks).toEqual([1100, 900, 80]);
  });

  it("a short ante from every player makes its own layer", () => {
    // Seat 2 has 5 chips and the ante is 10: all-in on the ante.
    const state = play(start([1000, 1000, 1000, 5], { ante: 10, anteType: "each", button: 3 }), fold, call, check);
    const { pots, refunds } = buildPots(state);
    expect(pots[0]).toEqual({ amount: 20, eligible: [0, 1, 3] });
    expect(refunds.reduce((a, b) => a + b, 0) + pots.reduce((a, p) => a + p.amount, 0)).toBe(potTotal(state));
  });
});

describe("uncalled chips", () => {
  it("are returned when the big blind is all-in for less than a full blind", () => {
    const state = play(start([1000, 1000, 60]), fold, call);
    expect(state.status).toBe("showdown");
    expect(buildPots(state)).toEqual({
      pots: [{ amount: 120, eligible: [1, 2] }],
      refunds: [0, 40, 0],
    });
    const result = resolveHand(state, holes("2h 3d", "Kh Kd", "Ah Ad"), dryBoard);
    expect(result.finalStacks).toEqual([1000, 940, 120]);
  });
});

describe("a fold against a short all-in", () => {
  it("returns the chips the all-in player could not have won", () => {
    // The big blind is all-in for 30. Everyone folds, including the small blind who posted 50.
    const state = play(start([1000, 1000, 30]), fold, fold);
    expect(state.status).toBe("uncontested");
    expect(buildPots(state)).toEqual({
      pots: [{ amount: 60, eligible: [2] }],
      refunds: [0, 20, 0],
    });
    expect(resolveHand(state, [], []).finalStacks).toEqual([1000, 970, 60]);
  });
});

describe("awardPots", () => {
  const pot = (amount: number, eligible: number[]) => [{ amount, eligible }];

  it("gives the odd chip to the winner closest to the left of the button", () => {
    expect(awardPots(pot(101, [0, 1, 2]), [5, 5, 1], 0).winnings).toEqual([50, 51, 0]);
    expect(awardPots(pot(101, [0, 1, 2]), [5, 5, 1], 1).winnings).toEqual([51, 50, 0]);
    expect(awardPots(pot(101, [0, 1, 2]), [5, 1, 5], 0).winnings).toEqual([50, 0, 51]);
  });

  it("splits three ways with the leftover chips handed out one at a time", () => {
    expect(awardPots(pot(100, [0, 1, 2]), [7, 7, 7], 2).winnings).toEqual([34, 33, 33]);
    expect(awardPots(pot(101, [0, 1, 2]), [7, 7, 7], 2).winnings).toEqual([34, 34, 33]);
  });

  it("ignores a better hand that is not eligible for the pot", () => {
    expect(awardPots(pot(300, [0, 1]), [3, 5, 9], 0).winnings).toEqual([0, 300, 0]);
  });
});

describe("resolveHand input", () => {
  it("refuses a hand still in betting or a showdown without a full board", () => {
    expect(() => resolveHand(start([1000, 1000]), [], [])).toThrow();
    const state = play(start([1000, 1000]), raise(1000), call);
    expect(() => resolveHand(state, holes("Ah Ad", "Kh Kd"), dryBoard.slice(0, 3))).toThrow();
    expect(() => resolveHand(state, [cards("Ah Ad")], dryBoard)).toThrow();
  });
});

describe("random hands", () => {
  it("always pay out exactly the chips that went in", () => {
    const rng = createRng(2718);
    const pick = (max: number) => Math.floor(rng() * max);

    for (let hand = 0; hand < 5000; hand++) {
      const playerCount = 2 + pick(8);
      const setup: HandSetup = {
        stacks: Array.from({ length: playerCount }, () => 1 + pick(3000)),
        button: pick(playerCount),
        ...blinds,
        ante: [0, 100, 10][pick(3)]!,
        anteType: (["none", "bigBlind", "each"] as const)[pick(3)]!,
        anteFirst: pick(2) === 0,
      };
      const totalChips = setup.stacks.reduce((a, b) => a + b, 0);

      let state = startHand(setup);
      while (state.status === "betting") {
        const legal = legalActions(state)!;
        const options: Action[] = [fold];
        if (legal.canCheck) options.push(check, check, check);
        if (legal.callAmount > 0) options.push(call, call, call);
        if (legal.canRaise) {
          const span = legal.maxRaiseTo - legal.minRaiseTo;
          options.push(raise(legal.minRaiseTo + pick(span + 1)), raise(legal.maxRaiseTo));
        }
        state = applyAction(state, options[pick(options.length)]!);
      }

      const deck = shuffle(createDeck(), rng);
      const holeCards = state.players.map(() => deal(deck, 2));
      const board = deal(deck, 5);
      const { pots, refunds } = buildPots(state);
      const result = resolveHand(state, holeCards, board);

      // Every chip in the middle is in exactly one pot or refund.
      const inPots = pots.reduce((sum, p) => sum + p.amount, 0);
      const refunded = refunds.reduce((a, b) => a + b, 0);
      expect(inPots + refunded).toBe(potTotal(state));

      // No chips are created or lost by the payout.
      expect(result.finalStacks.reduce((a, b) => a + b, 0)).toBe(totalChips);

      for (const player of state.players) {
        const won = result.winnings[player.seat]!;
        expect(won).toBeGreaterThanOrEqual(0);
        if (player.folded) expect(won).toBe(0);
        // A player can take from each opponent no more than they put in themselves.
        const most = state.players.reduce(
          (sum, other) => sum + Math.min(other.totalCommitted, player.totalCommitted),
          state.deadMoney,
        );
        expect(won).toBeLessThanOrEqual(most);
      }
      for (const pot of result.pots) {
        expect(pot.winners.length).toBeGreaterThan(0);
        expect(pot.winners.every((seat) => pot.eligible.includes(seat))).toBe(true);
      }
    }
  }, 60_000);
});

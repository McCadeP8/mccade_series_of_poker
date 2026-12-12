import { describe, expect, it } from "vitest";
import {
  applyAction,
  legalActions,
  potTotal,
  startHand,
  type Action,
  type BettingState,
  type HandSetup,
  passiveAction,
} from "./betting";
import { createRng } from "./rng";

const blinds = { smallBlind: 50, bigBlind: 100 };
const start = (stacks: number[], extra: Partial<HandSetup> = {}) =>
  startHand({ stacks, button: 0, ...blinds, ...extra });

const fold: Action = { type: "fold" };
const check: Action = { type: "check" };
const call: Action = { type: "call" };
const raise = (to: number): Action => ({ type: "raise", to });

/** Plays a list of actions in order. */
const play = (state: BettingState, ...actions: Action[]) =>
  actions.reduce(applyAction, state);
const stacks = (state: BettingState) => state.players.map((p) => p.stack);

describe("startHand", () => {
  it("posts blinds left of the button and starts with the next player", () => {
    const state = start([1000, 1000, 1000]);
    expect(state.smallBlindSeat).toBe(1);
    expect(state.bigBlindSeat).toBe(2);
    expect(stacks(state)).toEqual([1000, 950, 900]);
    expect(potTotal(state)).toBe(150);
    expect(state.toAct).toBe(0);
    expect(legalActions(state)).toMatchObject({
      canCheck: false,
      callAmount: 100,
      canRaise: true,
      minRaiseTo: 200,
      maxRaiseTo: 1000,
    });
  });

  it("heads-up: the button is the small blind and acts first preflop, last after", () => {
    let state = start([1000, 1000]);
    expect(state.smallBlindSeat).toBe(0);
    expect(state.bigBlindSeat).toBe(1);
    expect(state.toAct).toBe(0);
    state = play(state, call);
    expect(legalActions(state)).toMatchObject({ seat: 1, canCheck: true, canRaise: true, minRaiseTo: 200 });
    state = play(state, check);
    expect(state.street).toBe("flop");
    expect(state.toAct).toBe(1);
  });

  it("posts a big blind ante as dead money", () => {
    const state = start([1000, 1000, 1000], { ante: 100, anteType: "bigBlind" });
    expect(stacks(state)).toEqual([1000, 950, 800]);
    expect(state.deadMoney).toBe(100);
    expect(potTotal(state)).toBe(250);
    expect(state.currentBet).toBe(100);
  });

  it("a short big blind posts the blind first by default, or the ante first when set", () => {
    const blindFirst = start([1000, 1000, 120], { ante: 100, anteType: "bigBlind" });
    expect(blindFirst.players[2]).toMatchObject({ stack: 0, committed: 100, allIn: true });
    expect(blindFirst.deadMoney).toBe(20);

    const anteFirst = start([1000, 1000, 120], { ante: 100, anteType: "bigBlind", anteFirst: true });
    expect(anteFirst.players[2]).toMatchObject({ stack: 0, committed: 20, allIn: true });
    expect(anteFirst.deadMoney).toBe(100);
    expect(anteFirst.currentBet).toBe(100);
  });

  it("posts an ante from every player when set", () => {
    const state = start([1000, 1000, 1000], { ante: 10, anteType: "each" });
    expect(stacks(state)).toEqual([990, 940, 890]);
    expect(potTotal(state)).toBe(180);
    expect(state.players.map((p) => p.committed)).toEqual([0, 50, 100]);
    expect(legalActions(state)!.callAmount).toBe(100);
  });

  it("a short big blind still leaves a full big blind to call", () => {
    let state = start([1000, 1000, 60]);
    expect(state.players[2]).toMatchObject({ stack: 0, committed: 60, allIn: true });
    expect(legalActions(state)).toMatchObject({ seat: 0, callAmount: 100, minRaiseTo: 200 });
    state = play(state, call, call);
    expect(state.street).toBe("flop");
    expect(state.toAct).toBe(1);
  });

  it("goes straight to showdown when the blinds put a player all-in heads-up", () => {
    const state = start([30, 1000]);
    expect(state.status).toBe("showdown");
    expect(state.toAct).toBeNull();
    expect(stacks(state)).toEqual([0, 900]);
  });

  it("rejects bad setups", () => {
    expect(() => start([1000])).toThrow();
    expect(() => start([1000, 0])).toThrow();
    expect(() => start([1000, 1000], { button: 2 })).toThrow();
    expect(() => start([1000, 1000], { smallBlind: 200 })).toThrow();
  });
});

describe("preflop action", () => {
  it("gives the big blind an option after limps, and a raise reopens the betting", () => {
    let state = play(start([5000, 5000, 5000, 5000]), call, call, call);
    expect(state.street).toBe("preflop");
    expect(legalActions(state)).toMatchObject({ seat: 2, canCheck: true, canRaise: true });
    state = play(state, raise(400));
    expect(legalActions(state)).toMatchObject({ seat: 3, callAmount: 300, canRaise: true, minRaiseTo: 700 });
  });

  it("moves to the flop when the big blind checks the option", () => {
    const state = play(start([5000, 5000, 5000, 5000]), call, call, call, check);
    expect(state.street).toBe("flop");
    expect(state.toAct).toBe(1);
    expect(potTotal(state)).toBe(400);
    expect(state.currentBet).toBe(0);
  });

  it("ends the hand uncontested when everyone folds to the big blind", () => {
    const state = play(start([5000, 5000, 5000, 5000]), fold, fold, fold);
    expect(state.status).toBe("uncontested");
    expect(state.toAct).toBeNull();
    expect(potTotal(state)).toBe(150);
    expect(state.players.filter((p) => !p.folded).map((p) => p.seat)).toEqual([2]);
  });
});

describe("minimum raise", () => {
  it("must be at least the size of the last raise", () => {
    let state = start([10000, 10000, 10000, 10000]);
    expect(() => applyAction(state, raise(150))).toThrow();
    state = play(state, raise(300)); // a raise of 200
    expect(legalActions(state)).toMatchObject({ seat: 0, minRaiseTo: 500 });
    expect(() => applyAction(state, raise(499))).toThrow();
    state = play(state, raise(500)); // another raise of 200
    expect(legalActions(state)).toMatchObject({ seat: 1, minRaiseTo: 700 });
    state = play(state, raise(1500)); // a raise of 1000
    expect(legalActions(state)).toMatchObject({ seat: 2, minRaiseTo: 2500 });
  });

  it("the minimum bet after the flop is one big blind", () => {
    const state = play(start([5000, 5000, 5000]), call, call, check);
    expect(legalActions(state)).toMatchObject({ canCheck: true, callAmount: 0, minRaiseTo: 100 });
    expect(() => applyAction(state, raise(99))).toThrow();
    expect(applyAction(state, { type: "bet", to: 100 }).log.at(-1)).toMatchObject({ type: "bet", amount: 100 });
  });
});

describe("all-ins", () => {
  it("a short all-in does not reopen the betting for players who already acted", () => {
    // Seat 3 has 250: 100 goes in preflop, leaving 150 on the flop.
    let state = play(start([5000, 5000, 5000, 250]), call, call, call, check);
    state = play(state, raise(100), call, raise(150)); // seat 1 bets, seat 2 calls, seat 3 all-in for 50 more
    expect(state.players[3]!.allIn).toBe(true);
    state = play(state, call); // seat 0 had not acted and just calls
    expect(legalActions(state)).toMatchObject({ seat: 1, callAmount: 50, canRaise: false });
    expect(() => applyAction(state, raise(500))).toThrow();
    state = play(state, call);
    expect(legalActions(state)).toMatchObject({ seat: 2, callAmount: 50, canRaise: false });
    state = play(state, call);
    expect(state.street).toBe("turn");
    expect(potTotal(state)).toBe(400 + 4 * 150);
  });

  it("two short all-ins that add up to a full raise do reopen the betting", () => {
    let state = play(start([5000, 5000, 250, 310]), call, call, call, check);
    state = play(state, raise(100), raise(150), raise(210), call);
    expect(state.currentBet).toBe(210);
    expect(legalActions(state)).toMatchObject({ seat: 1, callAmount: 110, canRaise: true, minRaiseTo: 310 });
  });

  it("allows an all-in for less than the minimum raise, but nothing in between", () => {
    const state = play(start([5000, 5000, 5000, 250]), call, call, call, check, raise(100), call);
    expect(legalActions(state)).toMatchObject({ seat: 3, minRaiseTo: 150, maxRaiseTo: 150 });
    expect(() => applyAction(state, raise(140))).toThrow();
    expect(() => applyAction(state, raise(151))).toThrow();
  });

  it("goes to showdown once everyone is all-in", () => {
    const state = play(start([1000, 1000, 1000]), raise(1000), call, call);
    expect(state.status).toBe("showdown");
    expect(state.street).toBe("preflop");
    expect(stacks(state)).toEqual([0, 0, 0]);
    expect(potTotal(state)).toBe(3000);
  });

  it("keeps betting between the players who still have chips", () => {
    let state = play(start([500, 1000, 1000]), raise(500), call, call);
    expect(state.street).toBe("flop");
    expect(state.toAct).toBe(1);
    state = play(state, raise(500));
    expect(legalActions(state)).toMatchObject({ seat: 2, callAmount: 500, canRaise: false });
    state = play(state, call);
    expect(state.status).toBe("showdown");
    expect(potTotal(state)).toBe(2500);
  });

  it("stops betting when only one player with chips is left against an all-in", () => {
    let state = play(start([500, 1000, 1000]), raise(500), call, call);
    state = play(state, check, check); // both live players check the flop
    state = play(state, raise(200), fold); // turn: seat 1 bets, seat 2 folds
    expect(state.status).toBe("showdown"); // seat 1 against the all-in seat 0
    expect(state.players.filter((p) => !p.folded).map((p) => p.seat)).toEqual([0, 1]);
  });

  it("does not let a player raise when every opponent is all-in", () => {
    const state = play(start([300, 5000]), raise(300));
    expect(legalActions(state)).toMatchObject({ seat: 1, callAmount: 200, canRaise: false });
    expect(play(state, call).status).toBe("showdown");
  });
});

describe("a full scripted hand", () => {
  it("reaches the expected pot and stacks on every street", () => {
    let state = start([1000, 1000, 1000]);
    state = play(state, raise(300), fold, call);
    expect(state.street).toBe("flop");
    expect(potTotal(state)).toBe(650);
    expect(stacks(state)).toEqual([700, 950, 700]);
    expect(state.toAct).toBe(2);

    state = play(state, check, raise(200), call);
    expect(state.street).toBe("turn");
    expect(potTotal(state)).toBe(1050);
    expect(stacks(state)).toEqual([500, 950, 500]);

    state = play(state, check, check);
    expect(state.street).toBe("river");

    state = play(state, raise(250), raise(500), call);
    expect(state.status).toBe("showdown");
    expect(potTotal(state)).toBe(2050);
    expect(stacks(state)).toEqual([0, 950, 0]);
    expect(state.log).toHaveLength(11);
    expect(state.log.at(-1)).toMatchObject({ seat: 2, street: "river", type: "call", amount: 250, allIn: true });
  });
});

describe("illegal actions", () => {
  it("are rejected and leave the state untouched", () => {
    const state = start([1000, 1000, 1000]);
    const before = JSON.stringify(state);
    expect(() => applyAction(state, check)).toThrow();
    expect(() => applyAction(state, raise(1001))).toThrow();
    expect(() => applyAction(state, raise(250.5))).toThrow();
    expect(JSON.stringify(state)).toBe(before);

    const flop = play(start([1000, 1000, 1000]), call, call, check);
    expect(() => applyAction(flop, call)).toThrow();
  });

  it("no action is accepted once the hand is over", () => {
    const done = play(start([1000, 1000, 1000]), fold, fold);
    expect(legalActions(done)).toBeNull();
    expect(() => applyAction(done, check)).toThrow();
  });
});

describe("random play", () => {
  it("never loses chips, never stalls, and never asks a finished player to act", () => {
    const rng = createRng(314);
    const pick = (max: number) => Math.floor(rng() * max);

    for (let hand = 0; hand < 5000; hand++) {
      const playerCount = 2 + pick(8);
      const setup: HandSetup = {
        stacks: Array.from({ length: playerCount }, () => 1 + pick(5000)),
        button: pick(playerCount),
        ...blinds,
        ante: [0, 100, 10][pick(3)]!,
        anteType: (["none", "bigBlind", "each"] as const)[pick(3)]!,
        anteFirst: pick(2) === 0,
      };
      const totalChips = setup.stacks.reduce((a, b) => a + b, 0);
      let state = startHand(setup);

      for (let actions = 0; state.status === "betting"; actions++) {
        expect(actions).toBeLessThan(500);
        const legal = legalActions(state)!;
        const player = state.players[legal.seat]!;
        expect(player.folded || player.allIn).toBe(false);

        const options: Action[] = [fold];
        if (legal.canCheck) options.push(check, check);
        if (legal.callAmount > 0) options.push(call, call);
        if (legal.canRaise) {
          const span = legal.maxRaiseTo - legal.minRaiseTo;
          options.push(raise(legal.minRaiseTo + pick(span + 1)), raise(legal.maxRaiseTo));
        }
        state = applyAction(state, options[pick(options.length)]!);

        const inStacks = state.players.reduce((sum, p) => sum + p.stack, 0);
        expect(inStacks + potTotal(state)).toBe(totalChips);
        expect(state.players.every((p) => p.stack >= 0)).toBe(true);
      }

      expect(state.toAct).toBeNull();
      const stillIn = state.players.filter((p) => !p.folded).length;
      if (state.status === "uncontested") expect(stillIn).toBe(1);
      else expect(stillIn).toBeGreaterThan(1);
    }
  }, 60_000);
});

describe("dead small blind", () => {
  it("posts no small blind and puts the big blind next to the button", () => {
    const state = startHand({ stacks: [100, 100, 100, 100], button: 0, smallBlind: 1, bigBlind: 2, deadSmallBlind: true });
    expect(state.smallBlindSeat).toBe(-1);
    expect(state.bigBlindSeat).toBe(1);
    expect(state.players.map((p) => p.committed)).toEqual([0, 0, 2, 0].map((_, i) => (i === 1 ? 2 : 0)));
    expect(state.toAct).toBe(2);
  });
  it("is ignored heads-up", () => {
    const state = startHand({ stacks: [100, 100], button: 0, smallBlind: 1, bigBlind: 2, deadSmallBlind: true });
    expect(state.smallBlindSeat).toBe(0);
  });
});

describe("passiveAction (out of time, sitting out)", () => {
  it("checks when it can, posts Stud's bring-in (which can't fold), and otherwise folds", () => {
    expect(passiveAction({ canCheck: true })).toEqual({ type: "check" });
    expect(passiveAction({ canCheck: false, mustBringIn: true })).toEqual({ type: "call" });
    expect(passiveAction({ canCheck: false })).toEqual({ type: "fold" });
  });
});

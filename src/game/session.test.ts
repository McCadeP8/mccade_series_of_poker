import { describe, expect, it } from "vitest";
import { chooseRandomAction } from "../bots/randomBot";
import { legalActions } from "../engine/betting";
import { replayHand } from "../engine/handLog";
import { createRng } from "../engine/rng";
import {
  DEFAULT_LEVELS,
  DEFAULT_OPTIONS,
  actInSession,
  currentLevel,
  dealNextHand,
  handsLeftAtLevel,
  levelTimeLeft,
  isSessionOver,
  newSession,
  nextLevel,
  placeOf,
  seatsWithChips,
  tableSizeFor,
  tableSeatToAct,
  type Session,
  type SessionOptions,
} from "./session";

const start = (seed = 1, extra: Partial<SessionOptions> = {}) =>
  newSession({ ...DEFAULT_OPTIONS, levelMs: undefined, seed, ...extra });
const totalChips = (session: Session) => session.players.reduce((sum, p) => sum + p.stack, 0);

/** Lets random bots play every seat until the current hand is paid out. */
function finishWithBots(session: Session, rng: () => number): Session {
  while (!session.result) {
    session = actInSession(session, chooseRandomAction(legalActions(session.hand!.betting)!, rng));
  }
  return session;
}

/** Plays whole hands with bots until the tournament ends or `hands` have been played. */
function playHands(session: Session, rng: () => number, hands = Infinity): Session {
  for (let played = 0; played < hands && !isSessionOver(session); played++) {
    session = finishWithBots(dealNextHand(session), rng);
  }
  return session;
}

describe("newSession", () => {
  it("seats the human at seat 0 with equal stacks and no hand dealt", () => {
    const session = start();
    expect(session.players.map((p) => p.name)).toEqual(["You", "Bot 1", "Bot 2", "Bot 3", "Bot 4", "Bot 5", "Bot 6", "Bot 7", "Bot 8"]);
    expect(session.players.every((p) => p.stack === 1000)).toBe(true);
    expect(session.players[0]!.isHero).toBe(true);
    expect(session.hand).toBeNull();
  });

  it("rejects a structure with no levels or no hands per level", () => {
    expect(() => start(1, { levels: [] })).toThrow();
    expect(() => start(1, { handsPerLevel: 0 })).toThrow();
  });
});

describe("dealNextHand", () => {
  it("deals everyone in and reports whose turn it is", () => {
    const session = dealNextHand(start());
    expect(session.handNumber).toBe(1);
    expect(session.seats.slice().sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(session.hand!.holeCards).toHaveLength(9);
    expect(tableSeatToAct(session)).not.toBeNull();
  });

  it("moves the button one chair clockwise each hand while nobody busts", () => {
    let checked = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const rng = createRng(seed);
      let session = dealNextHand(start(seed));
      const first = session.button;
      session = finishWithBots(session, rng);
      if (seatsWithChips(session).length < 9) continue; // a bust-out redraws the table
      session = dealNextHand(session);
      expect(session.button).toBe(session.seats[(session.seats.indexOf(first) + 1) % 9]);
      checked++;
    }
    expect(checked).toBeGreaterThan(5);
  });

  it("redraws seats onto a smaller table after bust-outs", () => {
    const rng = createRng(9);
    let session = start(9);
    const sizes = new Set<number>();
    while (!isSessionOver(session)) {
      session = finishWithBots(dealNextHand(session), rng);
      sizes.add(session.tableSize);
    }
    expect([...sizes].sort((a, b) => a - b)).toEqual([2, 4, 6, 9]);
  });

  it("deals in clockwise chair order", () => {
    const session = dealNextHand(start(4));
    const chairsInOrder = session.seats.map((seat) => session.chairs[seat]!);
    expect(chairsInOrder).toEqual(chairsInOrder.slice().sort((a, b) => a - b));
  });

  it("refuses to deal over a hand that is still being played", () => {
    expect(() => dealNextHand(dealNextHand(start()))).toThrow();
  });
});

describe("blind levels", () => {
  // Deep stacks so nobody busts while the levels are being counted.
  const deep = { startingStack: 10_000_000, handsPerLevel: 3 };

  it("start at the first level and count down the hands left", () => {
    const session = dealNextHand(start(4, deep));
    expect(currentLevel(session)).toEqual({ smallBlind: 5, bigBlind: 10, ante: 10 });
    expect(nextLevel(session)).toEqual({ smallBlind: 10, bigBlind: 20, ante: 20 });
    expect(handsLeftAtLevel(session)).toBe(3);
    expect(session.hand!.betting.bigBlind).toBe(10);
  });

  it("rise after the set number of hands", () => {
    const rng = createRng(5);
    let session = playHands(start(4, deep), rng, 3);
    expect(session.levelIndex).toBe(0);
    expect(handsLeftAtLevel(session)).toBe(1);

    session = dealNextHand(session); // hand 4 is the first of level 2
    expect(session.levelIndex).toBe(1);
    expect(session.hand!.betting.bigBlind).toBe(20);
    expect(session.hand!.betting.deadMoney).toBe(20);
    expect(handsLeftAtLevel(session)).toBe(3);
  });

  it("stay on the last level once the structure runs out", () => {
    const rng = createRng(6);
    const levels = DEFAULT_LEVELS.slice(0, 2);
    const session = playHands(start(4, { ...deep, levels }), rng, 10);
    expect(session.levelIndex).toBe(1);
    expect(nextLevel(session)).toBeNull();
    expect(handsLeftAtLevel(session)).toBeNull();
  });
});

describe("clock-driven levels", () => {
  const timed = { startingStack: 10_000_000, levelMs: 60_000, handOverheadMs: 10_000, overheadPerPlayerMs: 0 };
  it("rise once the tournament clock passes the level length, at the next deal", () => {
    let session = dealNextHand(start(4, timed));
    expect(levelTimeLeft(session)).toBe(60_000);
    expect(handsLeftAtLevel(session)).toBeNull();
    // Everyone folds to the big blind, each taking 10 seconds.
    while (!session.result) session = actInSession(session, { type: "fold" }, 10_000);
    expect(session.clockMs).toBe(80_000);
    expect(session.turnMs.every((t) => t === 10_000)).toBe(true);
    expect(session.levelIndex).toBe(0);
    expect(levelTimeLeft(session)).toBe(0);
    session = dealNextHand(session);
    expect(session.clockMs).toBe(90_000);
    expect(session.levelIndex).toBe(1);
    expect(session.turnMs).toEqual([]);
  });
});

describe("a whole tournament", () => {
  it("plays down to one winner with no chips lost and every place awarded", () => {
    for (const seed of [21, 22, 23, 24, 25]) {
      const rng = createRng(seed * 31);
      let session = start(seed);
      const chips = totalChips(session);

      let hands = 0;
      while (!isSessionOver(session)) {
        expect(hands++).toBeLessThan(5000);
        const before = seatsWithChips(session);
        session = dealNextHand(session);
        expect(session.seats.slice().sort()).toEqual(before);
        // The table fits the field: 9 seats for 7-9, 6 for 5-6, 4 for 3-4, 2 heads-up.
        expect(session.tableSize).toBe(tableSizeFor(before.length));
        const chairs = session.seats.map((seat) => session.chairs[seat]!);
        expect(new Set(chairs).size).toBe(chairs.length);
        expect(chairs.every((c) => c >= 0 && c < session.tableSize)).toBe(true);
        expect(session.seats).toContain(session.button);
        expect(placeOf(session, session.seats[0]!)).toBeNull();

        session = finishWithBots(session, rng);
        expect(totalChips(session)).toBe(chips);
        expect(tableSeatToAct(session)).toBeNull();
      }

      const winner = seatsWithChips(session);
      expect(winner).toHaveLength(1);
      expect(session.players[winner[0]!]!.stack).toBe(chips);
      expect(() => dealNextHand(session)).toThrow();

      // Places 1 to 9, each given exactly once, with the winner first.
      const places = session.players.map((_, seat) => placeOf(session, seat));
      expect(places.slice().sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
      expect(places[winner[0]!]).toBe(1);
      expect(session.bustOrder).toHaveLength(8);
    }
  }, 60_000);

  it("logs every hand, and each logged hand replays to the same stacks", () => {
    const session = playHands(start(77), createRng(78));
    expect(session.history).toHaveLength(session.handNumber);
    expect(session.history.map((log) => log.hand.handNumber)).toEqual(
      session.history.map((_, index) => index + 1),
    );

    for (const log of session.history) {
      const replayed = replayHand(log);
      expect(replayed.result.finalStacks).toEqual(log.players.map((p) => p.finalStack));
      expect(log.hand.gameId).toBe("77");
      expect(log.hand.playersLeft).toBe(log.players.length);
    }

    // Each hand starts with the stacks the one before it ended with.
    const stackAfter = new Map<number, number>();
    for (const log of session.history) {
      for (const player of log.players) {
        const previous = stackAfter.get(player.tableSeat);
        if (previous !== undefined) expect(player.startingStack).toBe(previous);
        stackAfter.set(player.tableSeat, player.finalStack);
      }
    }

    // The places written to the log match the session's final places.
    const logged = session.history.flatMap((log) => log.players).filter((p) => p.place !== null);
    expect(logged).toHaveLength(8);
    for (const player of logged) {
      expect(player.place).toBe(placeOf(session, player.tableSeat));
      expect(player.finalStack).toBe(0);
    }
    expect(session.history.some((log) => log.hand.level > 1)).toBe(true);
  }, 60_000);

  it("gives the lower place to the smaller stack when two players bust in one hand", () => {
    // Search seeds for a hand that knocks out two players at once.
    for (let seed = 1; seed < 400; seed++) {
      const rng = createRng(seed);
      let session = start(seed, { startingStack: 150 });
      while (!isSessionOver(session)) {
        const bustedBefore = session.bustOrder.length;
        session = finishWithBots(dealNextHand(session), rng);
        const justBusted = session.bustOrder.slice(bustedBefore);
        if (justBusted.length >= 2) {
          const stacks = justBusted.map((seat) => session.startStacks[seat]!);
          expect(stacks).toEqual(stacks.slice().sort((a, b) => a - b));
          const places = justBusted.map((seat) => placeOf(session, seat)!);
          expect(places[0]!).toBeGreaterThan(places[1]!);
          return;
        }
      }
    }
    throw new Error("No double knockout found in 400 tournaments");
  }, 60_000);
});

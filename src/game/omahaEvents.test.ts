import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chooseRandomAction } from "../bots/randomBot";
import { createRng } from "../engine/rng";
import { eventOptions, readLibrary } from "../events/library";
import { newTournament, playOut, type Decider } from "./tournament";

const lib = readLibrary(readFileSync("data/events/events.csv", "utf8"), readFileSync("data/events/structures.csv", "utf8"));
const OMAHA = [4, 5, 9, 15, 21, 33, 35, 47, 55, 57, 70, 76, 87, 96];

describe("Omaha events", () => {
  it("reads every four-card Omaha event as playable, with its structure and game", () => {
    for (const n of OMAHA) {
      const e = lib.events.find((x) => x.number === n)!;
      expect(lib.problems.filter((p) => p.startsWith(`Event ${n}:`))).toEqual([]);
      expect(e.levels.length).toBeGreaterThan(30);
      const o = eventOptions(e);
      expect(o.game).toBe(e.game === "PLO" ? "omaha" : "omaha8");
      expect(o.potLimit ?? false).toBe(e.game !== "O8");
      expect(o.limit ?? false).toBe(e.game === "O8");
    }
    // #5: 100-200 blinds with a 200 big blind ante (10:1), 40-minute levels on Day 1.
    expect(lib.events.find((x) => x.number === 5)!.levels[0]).toMatchObject({ smallBlind: 10, bigBlind: 20, ante: 20, ms: 40 * 60_000 });
  });

  for (const n of [5, 21, 4]) {
    it(`plays #${n} to a winner with four cards each and no chips lost`, () => {
      const e = lib.events.find((x) => x.number === n)!;
      const rng = createRng(n);
      const decide: Decider = (t, tableId, legal) => {
        expect(t.tables[tableId]!.hand!.holeCards[legal.seat]).toHaveLength(4);
        return { action: chooseRandomAction(legal, rng), ms: 3000 };
      };
      const options = { ...eventOptions(e), lateRegistration: undefined, reEntry: undefined, playerCount: 20, seed: n, names: Array.from({ length: 20 }, (_, i) => `P${i}`), heroId: null };
      const t = playOut(newTournament(options), decide);
      expect(t.players.reduce((s, p) => s + p.stack, 0)).toBe(20 * e.startingStack);
      expect(t.players.filter((p) => p.stack > 0)).toHaveLength(1);
    });
  }

  it("reads Big O (#22, #42) and 5-card PLO (#53) and plays them with five cards each", () => {
    for (const [n, game] of [[22, "bigO"], [42, "bigO"], [53, "omaha5"]] as const) {
      const e = lib.events.find((x) => x.number === n)!;
      expect(lib.problems.filter((p) => p.startsWith(`Event ${n}:`))).toEqual([]);
      expect(eventOptions(e)).toMatchObject({ game, potLimit: true });
    }
    for (const n of [22, 53]) {
      const e = lib.events.find((x) => x.number === n)!;
      const rng = createRng(n);
      const decide: Decider = (t, tableId, legal) => {
        expect(t.tables[tableId]!.hand!.holeCards[legal.seat]).toHaveLength(5);
        return { action: chooseRandomAction(legal, rng), ms: 3000 };
      };
      const options = { ...eventOptions(e), lateRegistration: undefined, reEntry: undefined, flights: 1, dayLevels: undefined, days: undefined, playerCount: 16, seed: n, names: Array.from({ length: 16 }, (_, i) => `P${i}`), heroId: null };
      const t = playOut(newTournament(options), decide);
      expect(t.players.reduce((s, p) => s + p.stack, 0)).toBe(16 * e.startingStack);
      expect(t.players.filter((p) => p.stack > 0)).toHaveLength(1);
    }
  });

  it("plays #87 Mystery Bounty PLO to a winner, paying out the whole bounty pool", () => {
    const e = lib.events.find((x) => x.number === 87)!;
    const o = eventOptions(e);
    expect(o).toMatchObject({ game: "omaha", potLimit: true });
    expect(o.bounty?.kind).toBe("mystery");
    const rng = createRng(87);
    const decide: Decider = (_t, _id, legal) => ({ action: chooseRandomAction(legal, rng), ms: 3000 });
    const options = { ...o, lateRegistration: undefined, reEntry: undefined, flights: 1, flightOffsetMs: undefined, flightLevelMs: undefined, dayLevels: undefined, days: undefined, bounty: { ...o.bounty!, fromDay: 1 }, playerCount: 18, seed: 87, names: Array.from({ length: 18 }, (_, i) => `P${i}`), heroId: null };
    const t = playOut(newTournament(options), decide);
    expect(t.players.filter((p) => p.stack > 0)).toHaveLength(1);
    const won = Object.values(t.bounties!.won).reduce((a, b) => a + b, 0);
    expect(won).toBe(o.bounty!.amount * t.players.length);
  });
});

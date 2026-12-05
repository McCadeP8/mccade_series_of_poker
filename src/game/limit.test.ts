import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chooseRandomAction } from "../bots/randomBot";
import { createRng } from "../engine/rng";
import { eventOptions, readLibrary } from "../events/library";
import { newTournament, playOut, type Decider } from "./tournament";

const lib = readLibrary(readFileSync("data/events/events.csv", "utf8"), readFileSync("data/events/structures.csv", "utf8"));

describe("Limit Hold'em events", () => {
  it("reads #30 and #38 as playable Limit Hold'em with their WSOP structures", () => {
    for (const n of [30, 38]) {
      const e = lib.events.find((x) => x.number === n)!;
      expect(e.game).toBe("LHE");
      expect(e.levels.filter((l) => !l.estimated)).toHaveLength(34); // the printed sheet; the ladder continues past it
      expect(eventOptions(e).limit).toBe(true);
      expect(eventOptions(e).seatsPerTable).toBe(7);
      expect(lib.problems.filter((p) => p.startsWith(`Event ${n}`))).toEqual([]);
    }
    const e30 = lib.events.find((x) => x.number === 30)!;
    // 200-300 blinds (limits 300-600) at the game's 10:1 scale, 40-minute levels on Day 1, 60 after.
    expect(e30.levels[0]).toMatchObject({ smallBlind: 20, bigBlind: 30, ante: 0, ms: 40 * 60_000 });
    expect(e30.levels[15]!.ms).toBe(60 * 60_000);
    expect(eventOptions(lib.events.find((x) => x.number === 2)!).limit).toBeUndefined();
  });

  it("plays a field to a winner with every bet a fixed size and no chips lost", () => {
    const e = lib.events.find((x) => x.number === 30)!;
    const rng = createRng(5);
    let raises = 0;
    const decide: Decider = (_t, _table, legal) => {
      // Every raise on offer is the one fixed size (or what's left, all-in).
      if (legal.canRaise) {
        expect(legal.minRaiseTo).toBe(legal.maxRaiseTo);
        raises++;
      }
      return { action: chooseRandomAction(legal, rng), ms: 3000 };
    };
    const options = { ...eventOptions(e), lateRegistration: undefined, reEntry: undefined, playerCount: 30, seed: 9, names: Array.from({ length: 30 }, (_, i) => `P${i}`), heroId: null };
    const t = playOut(newTournament(options), decide);
    expect(t.players.reduce((s, p) => s + p.stack, 0)).toBe(30 * e.startingStack);
    expect(t.players.filter((p) => p.stack > 0)).toHaveLength(1);
    expect(raises).toBeGreaterThan(100);
  });
});

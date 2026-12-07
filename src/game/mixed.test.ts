/**
 * Mixed games: the thirteen rotating events (#14 Mixed Omaha ... #97 $25K
 * H.O.R.S.E.) and Mixed Triple Draw (#77). Each deals its games in the sheet's
 * order for its number of hands, each with its own betting and its own row of
 * the level's amounts; stud games leave the button where the next flop game
 * will use it.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chooseRandomAction as anyAction } from "../bots/randomBot";
import type { Action, LegalActions } from "../engine/betting";
import { createRng, type Rng } from "../engine/rng";
import { isStud } from "../engine/stud";
import { eventOptions, extendLevels, MIXED_EVENTS, readLibrary } from "../events/library";
import { blindsFor, handsPerGame, kindOf, rotationGameAt, rotationNext, rotationText, rotationView, type RotationGame } from "./mixed";
import type { BlindLevel } from "./session";
import { newTournament, playOut, rotationIndex, type Decider, type TournamentOptions } from "./tournament";

const lib = readLibrary(readFileSync("data/events/events.csv", "utf8"), readFileSync("data/events/structures.csv", "utf8"));
const MIXED = [14, 28, 37, 45, 52, 54, 60, 64, 71, 74, 77, 80, 92, 97];
/** A random legal action; a limit raise (or stud's choice of bring-in or completion) is one size, the smaller here. */
function chooseRandomAction(legal: LegalActions, rng: Rng): Action {
  const a = anyAction(legal, rng);
  return a.type === "raise" && a.to !== legal.maxRaiseTo ? { type: "raise", to: legal.minRaiseTo } : a;
}

const event = (n: number) => lib.events.find((x) => x.number === n)!;

const level: BlindLevel = {
  smallBlind: 10,
  bigBlind: 20,
  ante: 0,
  ms: 60_000,
  mixed: { limit: { smallBlind: 10, bigBlind: 20, ante: 0 }, stud: { smallBlind: 5, bigBlind: 20, ante: 3 }, pl: { smallBlind: 5, bigBlind: 10, ante: 10 }, nl: { smallBlind: 5, bigBlind: 10, ante: 15 } },
};

describe("a mixed level's amounts", () => {
  it("knows each game's kind of betting", () => {
    expect(kindOf({ game: "stud8" })).toBe("stud");
    expect(kindOf({ game: "holdem", limit: true })).toBe("limit");
    expect(kindOf({ game: "triple27", limit: true })).toBe("limit");
    expect(kindOf({ game: "draw27" })).toBe("draw");
    expect(kindOf({ game: "omaha", potLimit: true })).toBe("pl");
    expect(kindOf({ game: "holdem" })).toBe("nl");
  });
  it("gives each kind its own row; a big-bet draw game with no row of its own falls back to pot-limit or no-limit", () => {
    expect(blindsFor(level, "stud")).toEqual({ smallBlind: 5, bigBlind: 20, ante: 3 });
    expect(blindsFor(level, "nl")).toEqual({ smallBlind: 5, bigBlind: 10, ante: 15 });
    expect(blindsFor(level, "draw", true)).toEqual({ smallBlind: 5, bigBlind: 10, ante: 10 });
    expect(blindsFor(level, "draw", false)).toEqual({ smallBlind: 5, bigBlind: 10, ante: 15 });
    // A single-game level has only its own amounts.
    expect(blindsFor({ smallBlind: 1, bigBlind: 2, ante: 2, ms: 1 }, "stud")).toEqual({ smallBlind: 1, bigBlind: 2, ante: 2 });
  });
  it("keeps each row when the structure is extended past the sheet", () => {
    const longer = extendLevels([level], 5);
    expect(longer).toHaveLength(5);
    for (const l of longer.slice(1)) {
      expect(Object.keys(l.mixed ?? {}).sort()).toEqual(["limit", "nl", "pl", "stud"]);
      expect(l.mixed!.stud!.bigBlind).toBeGreaterThanOrEqual(level.mixed!.stud!.bigBlind);
    }
  });
});

describe("the rotation", () => {
  const horse = eventOptions(event(37));
  it("deals H.O.R.S.E. in order, a round (eight hands) of each", () => {
    expect(handsPerGame(horse)).toBe(8);
    const codes = Array.from({ length: 48 }, (_, i) => rotationGameAt(horse, i)!.code);
    expect(codes.filter((_, i) => i % 8 === 0)).toEqual(["LHE", "O8", "RAZZ", "STUD", "STUD8", "LHE"]);
    expect(new Set(codes.slice(8, 16))).toEqual(new Set(["O8"]));
    expect(rotationNext(horse, 13)).toMatchObject({ left: 2, next: { code: "RAZZ" } });
    expect(rotationNext(horse, 15)).toMatchObject({ left: 0, next: { code: "RAZZ" } });
    expect(rotationText(horse)).toBe("Limit Hold'em, Omaha Hi-Lo, Razz, Seven Card Stud, Stud Hi-Lo · 8 hands each");
    // The Structure screen: hand 19 (index 18) is Razz's third hand; hand 41 starts the order again.
    expect(rotationView(horse, 18)).toEqual({ games: ["Limit Hold'em", "Omaha Hi-Lo", "Razz", "Seven Card Stud", "Stud Hi-Lo"], current: 2, hand: 3, per: 8, kind: "stud", potLimit: false });
    expect(rotationView(horse, 40)).toMatchObject({ current: 0, hand: 1 });
    expect(rotationView(horse, -1)).toMatchObject({ current: 0, hand: 1 });
  });
  it("changes games every 6, 7 or 8 hands where the sheet says", () => {
    expect(handsPerGame(eventOptions(event(74)))).toBe(6);
    expect(handsPerGame(eventOptions(event(80)))).toBe(6);
    expect(handsPerGame(eventOptions(event(52)))).toBe(7);
    expect(handsPerGame(eventOptions(event(60)))).toBe(7);
    expect(handsPerGame(eventOptions(event(71)))).toBe(6);
    expect(handsPerGame(eventOptions(event(14)))).toBe(8);
    expect(handsPerGame(eventOptions(event(28)))).toBe(8);
  });
  it("reads every mixed event as playable, with its games, betting and a row of amounts for each kind of game it deals", () => {
    for (const n of MIXED) {
      const e = event(n);
      expect(lib.problems.filter((p) => p.startsWith(`Event ${n}:`))).toEqual([]);
      const o = eventOptions(e);
      const games = o.rotation!.map((r) => (typeof r === "string" ? r : r.code));
      expect(games).toEqual(MIXED_EVENTS[e.game]!.games);
      if (n === 77) continue; // all limit: one row
      const kinds = new Set((o.rotation as RotationGame[]).map(kindOf));
      for (const l of e.levels.slice(0, 20)) for (const k of kinds) if (k !== "draw") expect(l.mixed?.[k], `#${n} ${k}`).toBeDefined();
    }
    const ppc = eventOptions(event(60)).rotation as RotationGame[];
    expect(ppc.map((g) => [g.code, kindOf(g)])).toEqual([
      ["NLH", "nl"], ["STUD", "stud"], ["O8", "limit"], ["RAZZ", "stud"], ["PLO", "pl"], ["LHE", "limit"], ["27NL", "draw"], ["STUD8", "stud"], ["27TD", "limit"],
    ]);
    // #71 Mixed Big Bet: Five-Card Double Draw and 2-7 Triple Draw are pot-limit; 2-7 Single Draw no-limit.
    const bigBet = eventOptions(event(71)).rotation as RotationGame[];
    expect(bigBet.find((g) => g.code === "5CD")).toMatchObject({ game: "draw5", potLimit: true });
    expect(bigBet.find((g) => g.code === "PL27TD")).toMatchObject({ game: "triple27", potLimit: true });
    expect(bigBet.find((g) => g.code === "27NL")!.potLimit).toBeFalsy();
  });
});

/** A short event: twenty players, no late entries or days. */
function short(n: number, players = 20): TournamentOptions {
  const o = eventOptions(event(n));
  return { ...o, lateRegistration: undefined, reEntry: undefined, flights: 1, flightOffsetMs: undefined, flightLevelMs: undefined, dayLevels: undefined, days: undefined, playerCount: players, seed: n, names: Array.from({ length: players }, (_, i) => `P${i}`), heroId: null };
}

describe("playing a mixed event", () => {
  it("deals each hand the rotation's game, with its betting and its row of the level's amounts", () => {
    const options = short(60, 14);
    const rng = createRng(60);
    const seen = new Set<string>();
    let checked = 0;
    const decide: Decider = (t, tableId, legal) => {
      const table = t.tables[tableId]!;
      const hand = table.hand!;
      const game = rotationGameAt(options, rotationIndex(table) - 1)!;
      const amounts = blindsFor(t.options.levels[table.levelIndex]!, kindOf(game), game.potLimit);
      expect(hand.config.game ?? "holdem").toBe(game.game);
      expect(!!hand.config.limit).toBe(!!game.limit);
      expect(!!hand.config.potLimit).toBe(!!game.potLimit);
      expect(hand.config.bigBlind).toBe(amounts.bigBlind);
      expect(hand.config.ante ?? 0).toBe(amounts.ante);
      seen.add(game.code);
      checked++;
      return { action: chooseRandomAction(legal, rng), ms: 3000 };
    };
    const t = playOut(newTournament(options), decide);
    expect(checked).toBeGreaterThan(100);
    expect(seen.size).toBe(9);
    expect(t.players.reduce((s, p) => s + p.stack, 0)).toBe(14 * event(60).startingStack);
  });

  it("leaves the button where the next flop game will use it through the stud games", () => {
    const options = short(37, 8);
    const buttons: { index: number; code: string; button: number }[] = [];
    const rng = createRng(37);
    const decide: Decider = (t, tableId, legal) => {
      const table = t.tables[tableId]!;
      const index = rotationIndex(table) - 1;
      if (tableId === 0 && buttons.at(-1)?.index !== index && table.seats.length === 8) buttons.push({ index, code: rotationGameAt(options, index)!.code, button: table.buttonChair });
      // Fold to keep the eight players seated: only the blinds and bring-ins change hands.
      return { action: legal.canCheck ? { type: "check" } : legal.mustBringIn ? { type: "call" } : { type: "fold" }, ms: 1000 };
    };
    let t = newTournament(options);
    t = playOut(t, (tt, id, legal) => (tt.tables[id]!.tableHands > 56 ? { action: chooseRandomAction(legal, rng), ms: 1000 } : decide(tt, id, legal)));
    const flop = buttons.filter((b) => !isStud(rotationGameAt(options, b.index)!.game));
    // Hands 0-15 (Limit Hold'em, Omaha Hi-Lo) move the button every hand; razz, stud and stud hi-lo (16-39) leave it be.
    const stud = buttons.filter((b) => b.index >= 16 && b.index < 40);
    expect(stud.length).toBeGreaterThan(10);
    expect(new Set(stud.map((b) => b.button)).size).toBe(1);
    // The first Limit Hold'em hand after the stud games deals from the next chair, as the first stud hand would have.
    const lastFlop = flop.find((b) => b.index === 15);
    const back = flop.find((b) => b.index === 40);
    if (lastFlop && back) expect(back.button).toBe((lastFlop.button + 1) % 8);
    expect(t.players.filter((p) => p.stack > 0)).toHaveLength(1);
  });

  for (const n of MIXED) {
    it(`plays #${n} to a winner with no chips lost`, () => {
      const rng = createRng(n);
      const decide: Decider = (_t, _id, legal) => ({ action: chooseRandomAction(legal, rng), ms: 3000 });
      const t = playOut(newTournament(short(n, 16)), decide);
      expect(t.players.reduce((s, p) => s + p.stack, 0)).toBe(16 * event(n).startingStack);
      expect(t.players.filter((p) => p.stack > 0)).toHaveLength(1);
    });
  }
});

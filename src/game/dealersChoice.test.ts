/**
 * Dealer's Choice (#20, #27) and Pick Your PLO (#91): who calls which game,
 * and the tables that deal them.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chooseRandomAction as anyAction } from "../bots/randomBot";
import type { Action, LegalActions } from "../engine/betting";
import { createRng, type Rng } from "../engine/rng";
import { eventOptions, PLAYABLE_GAMES, readLibrary } from "../events/library";
import { createPlayer, type Player } from "../players/createPlayer";
import { expertiseOf, specialtyOf } from "../players/expertise";
import { chooseGame, gameAffinities, recordAffinities, RECORD_PULL_MAX, stepsOf, withChoicePrefs, type ChoiceSpot } from "./dealersChoice";
import { blindsFor, kindOf, normalizeRotation, type RotationGame } from "./mixed";
import { newTournament, nextChooser, playOut, type Decider, type Tournament, type TournamentOptions } from "./tournament";

const lib = readLibrary(readFileSync("data/events/events.csv", "utf8"), readFileSync("data/events/structures.csv", "utf8"), readFileSync("data/events/heads_up.csv", "utf8"));
const event = (n: number) => lib.events.find((x) => x.number === n)!;
const gamesOf = (n: number) => normalizeRotation(eventOptions(event(n)).rotation!, eventOptions(event(n)));

const rng = createRng(2026);
const PEOPLE: Player[] = Array.from({ length: 4000 }, (_, i) => createPlayer(i + 1, rng));

const spot = (over: Partial<ChoiceSpot> = {}): ChoiceSpot => ({ stackBb: 50, othersAvgBb: 50, othersMaxBb: 70, players: 7, bubble: false, ...over });

function chooseRandomAction(legal: LegalActions, r: Rng): Action {
  const a = anyAction(legal, r);
  return a.type === "raise" && a.to !== legal.maxRaiseTo ? { type: "raise", to: legal.minRaiseTo } : a;
}

describe("the three events", () => {
  it("are all playable now: every one of the 100 events loads with no problems", () => {
    expect(lib.events).toHaveLength(100);
    expect(lib.problems).toEqual([]);
    expect(lib.events.filter((e) => !PLAYABLE_GAMES.has(e.game))).toEqual([]);
  });

  it("deal the WSOP's 20 Dealer's Choice games and Pick Your PLO's four, with the right betting", () => {
    const dc = gamesOf(20);
    expect(dc).toHaveLength(20);
    expect(gamesOf(27).map((g) => g.code)).toEqual(dc.map((g) => g.code));
    expect(dc.find((g) => g.code === "LO")).toMatchObject({ game: "omaha", limit: true });
    expect(dc.find((g) => g.code === "PL27TD")).toMatchObject({ game: "triple27", potLimit: true });
    expect(gamesOf(91).map((g) => [g.code, kindOf(g)])).toEqual([["PLO", "pl"], ["PLO5", "pl"], ["PLO DB", "pl"], ["PLO5 DB", "pl"], ["PLO8", "pl"], ["BIG O", "pl"]]);
    expect(gamesOf(91).filter((g) => g.doubleBoard).map((g) => g.game)).toEqual(["omaha", "omaha5"]);
    for (const n of [20, 27, 91]) expect(eventOptions(event(n)).dealersChoice).toBeDefined();
  });

  it("use the sheets of the same-sized mixed events: the $10K's level 21 is 10,000/20,000 big-bet, 40,000/80,000 limit (PokerNews, 2026, chips ÷ 10)", () => {
    const l21 = event(27).levels[20]!;
    expect(blindsFor(l21, "nl")).toMatchObject({ smallBlind: 1000, bigBlind: 2000 });
    expect(blindsFor(l21, "limit").bigBlind).toBe(4000);
    expect(event(20).levels.slice(0, 33)).toEqual(event(74).levels.slice(0, 33));
    expect(event(91).levels.slice(0, 31)).toEqual(event(21).levels.slice(0, 31));
  });
});

describe("calling a game", () => {
  const dc = gamesOf(20);

  it("an expert calls a game of their own specialty, almost always", () => {
    const experts = PEOPLE.filter((p) => {
      const e = expertiseOf(p);
      return [e.stud, e.studHiLo, e.razz, e.lowball, e.badugi, e.omaha, e.omahaHiLo].filter(Boolean).length === 1 && !e.holdem;
    });
    expect(experts.length).toBeGreaterThan(20);
    const own = experts.filter((p) => {
      const g = dc[chooseGame(dc, gameAffinities(p, dc), [], spot())]!;
      return expertiseOf(p)[specialtyOf(g.game)];
    });
    expect(own.length / experts.length).toBeGreaterThan(0.9);
  });

  it("calls the same game every time in the same spot, and while the stack stays within its step", () => {
    for (const p of PEOPLE.slice(0, 200)) {
      const mine = gameAffinities(p, dc);
      const first = chooseGame(dc, mine, [], spot());
      expect(chooseGame(dc, mine, [], spot())).toBe(first);
      expect(chooseGame(dc, mine, [], spot({ stackBb: 62, othersAvgBb: 55 }))).toBe(first);
    }
    // Everyone has a favourite, and not everyone the same one.
    const favourites = new Set(PEOPLE.slice(0, 500).map((p) => chooseGame(dc, gameAffinities(p, dc), [], spot())));
    expect(favourites.size).toBeGreaterThan(8);
  });

  it("goes to the no-limit games when short: a shove has fold equity", () => {
    const share = (s: ChoiceSpot) => PEOPLE.slice(0, 1500).filter((p) => kindOf(dc[chooseGame(dc, gameAffinities(p, dc), [], s)]!) === "nl" || dc[chooseGame(dc, gameAffinities(p, dc), [], s)]!.code === "27NL").length;
    expect(share(spot({ stackBb: 9, othersAvgBb: 30 }))).toBeGreaterThan(share(spot()) * 2);
  });

  it("a middling stack near the bubble calls more limit and split-pot games; the big stack more big-bet ones", () => {
    const people = PEOPLE.slice(0, 1500);
    const count = (s: ChoiceSpot, f: (g: RotationGame) => boolean) => people.filter((p) => f(dc[chooseGame(dc, gameAffinities(p, dc), [], s)]!)).length;
    const fixed = (g: RotationGame) => kindOf(g) === "limit" || kindOf(g) === "stud";
    const bigBet = (g: RotationGame) => !fixed(g);
    expect(count(spot({ stackBb: 30, othersAvgBb: 30, othersMaxBb: 45, bubble: true }), fixed)).toBeGreaterThan(count(spot({ stackBb: 30, othersAvgBb: 30, othersMaxBb: 45 }), fixed));
    expect(count(spot({ stackBb: 90, othersAvgBb: 35 }), bigBet)).toBeGreaterThan(count(spot({ stackBb: 35, othersAvgBb: 35 }), bigBet));
  });

  it("near the bubble the short stack calls slower games, the big stack quicker ones", () => {
    const people = PEOPLE.slice(0, 1500);
    const slow = (g: RotationGame) => g.game === "stud8" || g.game === "studHL" || g.game === "badeucy" || g.game === "badacey" || g.game === "triple27" || g.game === "tripleA5" || g.game === "badugi" || g.game === "stud" || g.game === "razz";
    const count = (s: ChoiceSpot) => people.filter((p) => slow(dc[chooseGame(dc, gameAffinities(p, dc), [], s)]!)).length;
    expect(count(spot({ stackBb: 12, othersAvgBb: 40, othersMaxBb: 70, bubble: true }))).toBeGreaterThan(count(spot({ stackBb: 12, othersAvgBb: 40, othersMaxBb: 70 })));
    expect(count(spot({ stackBb: 120, othersAvgBb: 40, bubble: true }))).toBeLessThan(count(spot({ stackBb: 120, othersAvgBb: 40 })));
  });

  it("heads-up moves players off Stud and the split games", () => {
    const people = PEOPLE.slice(0, 1500);
    const stud = (s: ChoiceSpot) => people.filter((p) => kindOf(dc[chooseGame(dc, gameAffinities(p, dc), [], s)]!) === "stud").length;
    expect(stud(spot({ players: 2 }))).toBeLessThan(stud(spot({ players: 7 })));
  });

  it("weighs the table: a game the others are weak at is worth more", () => {
    const p = PEOPLE.find((x) => !Object.values(expertiseOf(x)).some((v) => v === true))!;
    const mine = gameAffinities(p, dc);
    const pick = chooseGame(dc, mine, [], spot());
    // Opponents who are all far better than you in your favourite.
    const strong = mine.map((v, i) => (i === pick ? v + 3 : v));
    expect(chooseGame(dc, mine, [strong, strong, strong], spot())).not.toBe(pick);
  });

  it("puts the situation in steps", () => {
    expect(stepsOf(spot({ stackBb: 10 }))).toMatchObject({ depth: "short", size: "full" });
    expect(stepsOf(spot({ stackBb: 200, othersAvgBb: 50 }))).toMatchObject({ depth: "deep", role: "big" });
    expect(stepsOf(spot({ players: 2 })).size).toBe("headsUp");
  });
});

/** A short event: a handful of players, no late entries or days, each with a profile. */
function short(n: number, players: number, heroPick?: number): { options: TournamentOptions; people: Player[] } {
  const o = eventOptions(event(n));
  const people = PEOPLE.slice(100, 100 + players);
  const options: TournamentOptions = withChoicePrefs(
    { ...o, lateRegistration: undefined, reEntry: undefined, flights: 1, flightOffsetMs: undefined, flightLevelMs: undefined, dayLevels: undefined, days: undefined, playerCount: players, seed: n, names: people.map((p) => p.firstName), heroId: heroPick === undefined ? null : 0 },
    heroPick === undefined ? people : [null, ...people.slice(1)],
  );
  return { options, people };
}

describe("playing Dealer's Choice", () => {
  for (const n of [20, 27, 91]) {
    it(`#${n}: each orbit deals the called game, a hand a player; the call passes a seat at a time; no chips lost`, () => {
      const { options } = short(n, 7);
      const games = normalizeRotation(options.rotation!, options);
      const r = createRng(n);
      const orbits: { chooser: number; chair: number; game: number; hands: number }[] = [];
      let lastHand = 0;
      let seenTwoBoards = 0;
      const decide: Decider = (t, tableId, legal) => {
        const table = t.tables[tableId]!;
        const pick = table.pick!;
        const hand = table.hand!;
        const g = games[pick.game]!;
        expect(hand.config.game ?? "holdem").toBe(g.game);
        // Double-board games: two boards, the usual blinds (no bomb pot).
        expect(hand.config.boards === 2).toBe(!!g.doubleBoard);
        expect(hand.config.bombPot).toBeFalsy();
        if (g.doubleBoard) seenTwoBoards++;
        expect(!!hand.config.limit).toBe(!!g.limit);
        expect(hand.config.bigBlind).toBe(blindsFor(t.options.levels[table.levelIndex]!, kindOf(g), g.potLimit).bigBlind);
        if (table.handNumber !== lastHand) {
          lastHand = table.handNumber;
          if (pick.left === pick.hands - 1) orbits.push({ chooser: pick.chooser, chair: pick.chooserChair, game: pick.game, hands: pick.hands });
        }
        return { action: chooseRandomAction(legal, r), ms: 2000 };
      };
      const t = playOut(newTournament(options), decide);
      expect(orbits.length).toBeGreaterThan(3);
      // The call moves on one occupied chair each orbit (the same table: seven players, one table).
      for (let i = 1; i < Math.min(orbits.length, 6); i++) expect(orbits[i]!.chair).not.toBe(orbits[i - 1]!.chair);
      expect(t.players.reduce((s, p) => s + p.stack, 0)).toBe(7 * event(n).startingStack);
      expect(t.players.filter((p) => p.stack > 0)).toHaveLength(1);
    });
  }

  it("a player calls the same game on their turns until their spot changes", () => {
    const { options } = short(20, 7);
    const r = createRng(5);
    const calls = new Map<number, number[]>();
    let lastHand = 0;
    const decide: Decider = (t, tableId, legal) => {
      const table = t.tables[tableId]!;
      const pick = table.pick!;
      if (table.handNumber !== lastHand) {
        lastHand = table.handNumber;
        if (pick.left === pick.hands - 1) calls.set(pick.chooser, [...(calls.get(pick.chooser) ?? []), pick.game]);
      }
      // Mostly folding keeps stacks (and so spots) steady.
      return { action: legal.canCheck ? { type: "check" } : legal.mustBringIn ? { type: "call" } : r() < 0.9 ? { type: "fold" } : chooseRandomAction(legal, r), ms: 1000 };
    };
    playOut(newTournament(options), (t, id, legal) => (t.tables[id]!.tableHands > 120 ? { action: chooseRandomAction(legal, r), ms: 1000 } : decide(t, id, legal)));
    const repeat = [...calls.values()].filter((c) => c.length >= 2);
    expect(repeat.length).toBeGreaterThan(2);
    // Most second calls repeat the first.
    expect(repeat.filter((c) => c[1] === c[0]).length / repeat.length).toBeGreaterThan(0.6);
  });

  it("Pick Your PLO deals double-board hands (the usual blinds, two boards run card for card to the river), with no chips lost", () => {
    const games = normalizeRotation(short(91, 6).options.rotation!, short(91, 6).options);
    for (const code of ["PLO DB", "PLO5 DB"]) {
      const pick = games.findIndex((g) => g.code === code);
      const { options } = short(91, 6, pick);
      const r = createRng(pick);
      let twoBoardShowdowns = 0;
      let t: Tournament = { ...newTournament(options), heroPick: pick };
      t = playOut(t, (tt, id, legal) => {
        const table = tt.tables[id]!;
        const hand = table.hand!;
        if (hand.config.boards === 2) {
          expect(hand.board2).toBeDefined();
          expect(hand.board2!.length).toBe(hand.board.length);
          expect(hand.config.bombPot).toBeFalsy();
          if (hand.board2!.length === 5) twoBoardShowdowns++;
        }
        // Mostly calls, so hands reach the river on both boards.
        return { action: legal.canCheck ? { type: "check" } : r() < 0.7 ? { type: "call" } : chooseRandomAction(legal, r), ms: 1000 };
      });
      expect(twoBoardShowdowns).toBeGreaterThan(0);
      expect(t.players.reduce((sum, p) => sum + p.stack, 0)).toBe(6 * event(91).startingStack);
    }
  });

  it("deals your call when it's your turn", () => {
    const games = normalizeRotation(short(20, 6).options.rotation!, short(20, 6).options);
    const razz = games.findIndex((g) => g.code === "RAZZ");
    const { options } = short(20, 6, razz);
    const r = createRng(9);
    let yours = 0;
    let t: Tournament = { ...newTournament(options), heroPick: razz };
    t = playOut(t, (tt, id, legal) => {
      const table = tt.tables[id]!;
      if (tt.players[table.pick!.chooser]!.isHero) {
        expect(table.pick!.game).toBe(razz);
        yours++;
      }
      expect(nextChooser(table)).not.toBeNull();
      return { action: chooseRandomAction(legal, r), ms: 1000 };
    });
    expect(yours).toBeGreaterThan(0);
  });
});

describe("your own results", () => {
  const games: RotationGame[] = [
    { code: "NLH", game: "holdem" },
    { code: "RAZZ", game: "razz", limit: true },
  ];
  const keyOf = (g: RotationGame) => g.code;
  it("a game you win in moves up; a few hands barely count", () => {
    const base = recordAffinities(games, new Map(), keyOf);
    const good = recordAffinities(games, new Map([["RAZZ", { hands: 2000, bbWon: 400 }]]), keyOf);
    const few = recordAffinities(games, new Map([["RAZZ", { hands: 20, bbWon: 4 }]]), keyOf);
    expect(good[1]! - base[1]!).toBeGreaterThan(1);
    expect(few[1]! - base[1]!).toBeLessThan(0.15);
    expect(good[0]).toBe(base[0]);
  });
  it("never moves a game more than the cap", () => {
    const huge = recordAffinities(games, new Map([["NLH", { hands: 100000, bbWon: -1e6 }]]), keyOf);
    expect(recordAffinities(games, new Map(), keyOf)[0]! - huge[0]!).toBeLessThanOrEqual(RECORD_PULL_MAX + 0.01);
  });
});

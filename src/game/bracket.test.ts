import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chooseRandomAction } from "../bots/randomBot";
import { createRng } from "../engine/rng";
import { eventOptions, readLibrary } from "../events/library";
import {
  activeTables,
  bracketStages,
  canDeal,
  canRegister,
  canReEnter,
  dealAt,
  isTournamentOver,
  latestEntry,
  newTournament,
  placeIn,
  playOut,
  readyTable,
  reEnter,
  registerLate,
  stepTable,
  tableLevels,
  tableOf,
  tableView,
  totalEntries,
  type Decider,
  type Tournament,
  type TournamentOptions,
} from "./tournament";
import { levelIndexAt, levelTimeLeft } from "./session";
import { runJob } from "./offscreen";
import { TIME_BANK_MS } from "./clock";
import { createPlayer } from "../players/createPlayer";

const library = readLibrary(readFileSync("data/events/events.csv", "utf8"), readFileSync("data/events/structures.csv", "utf8"), readFileSync("data/events/heads_up.csv", "utf8"));
const e7 = library.events.find((e) => e.number === 7)!;
const names = Array.from({ length: 129 }, (_, i) => `P${i}`);
const make = (seed: number, extra: Partial<TournamentOptions> = {}) => newTournament({ ...eventOptions(e7), seed, names, heroId: null, ...extra });
const random = (seed: number): Decider => {
  const rng = createRng(seed);
  return (_t, _table, legal) => ({ action: chooseRandomAction(legal, rng), ms: 4000 });
};
/** Plays a step at a time (whole hands), calling `look` after every step. */
function playWatching(t: Tournament, decide: Decider, look: (before: Tournament, after: Tournament) => void): Tournament {
  let next = t;
  for (let guard = 0; guard < 200_000 && !isTournamentOver(next); guard++) {
    let moved = false;
    for (const x of [...activeTables(next)].sort((a, b) => a.clockMs - b.clockMs)) {
      const stepped = stepTable(next, x.id, decide, true);
      if (stepped) {
        look(next, stepped);
        next = stepped;
        moved = true;
        break;
      }
    }
    if (!moved) break;
  }
  return next;
}

describe("heads-up bracket: the sheet", () => {
  it("reads Event #7's seven rounds from heads_up.csv: stacks doubling to the final, 20-minute levels from level 1, no ante", () => {
    expect(library.problems.filter((p) => p.startsWith("Event 7:") || p.includes("heads_up"))).toEqual([]);
    const rounds = e7.rounds!;
    expect(rounds.map((r) => r.players)).toEqual([128, 64, 32, 16, 8, 4, 2]);
    expect(rounds.map((r) => r.startingStack)).toEqual([15_000, 30_000, 60_000, 120_000, 240_000, 480_000, 960_000]);
    expect(rounds.map((r) => r.day)).toEqual([1, 1, 1, 2, 2, 3, 3]);
    for (const r of rounds) {
      expect(r.levels.length).toBe(12);
      expect(r.levels.every((l) => l.ms === 20 * 60_000 && l.ante === 0)).toBe(true);
    }
    expect(rounds[0]!.levels[0]).toEqual({ smallBlind: 30, bigBlind: 60, ante: 0, ms: 20 * 60_000 });
    expect(rounds[6]!.levels[0]).toEqual({ smallBlind: 2000, bigBlind: 4000, ante: 0, ms: 20 * 60_000 });
  });

  it("pays 16 places from the real $3,008,000 pool, the same to everyone out in the same round", () => {
    const o = eventOptions(e7);
    const p = o.payouts!;
    expect(p.length).toBe(16);
    expect(p.reduce((a, b) => a + b, 0)).toBe(3_008_000);
    expect(new Set(p.slice(2, 4)).size).toBe(1);
    expect(new Set(p.slice(4, 8)).size).toBe(1);
    expect(new Set(p.slice(8, 16)).size).toBe(1);
    for (let i = 1; i < 16; i++) expect(p[i]!).toBeLessThanOrEqual(p[i - 1]!);
    // You and enough others to fill both flights if nobody re-enters.
    expect(totalEntries({ ...o, seed: 1 })).toBe(129);
  });

  it("lays out the days: 1A and 1B in 8 sections of 8, Day 2 in 4 sections of 4, Day 3 one section of 4", () => {
    const stages = bracketStages(eventOptions(e7));
    expect(stages.map((s) => [s.label, s.entrants, s.sections, s.sectionSize, s.rounds.map((r) => r.round)])).toEqual([
      ["Day 1A", 64, 8, 8, [1, 2, 3]],
      ["Day 1B", 64, 8, 8, [1, 2, 3]],
      ["Day 2", 16, 4, 4, [4, 5]],
      ["Day 3", 4, 1, 4, [6, 7]],
    ]);
  });
});

describe("heads-up bracket: play", () => {
  it("draws Day 1A at the start: 64 players, 32 two-chair matches on round 1's stack and blinds", () => {
    const t = make(1);
    expect(t.players.length).toBe(64);
    expect(t.bracket!.draws[0]!.length).toBe(64);
    expect(t.bracket!.draws.slice(1)).toEqual([null, null, null]);
    const live = activeTables(t);
    expect(live.length).toBe(32);
    expect(live.every((x) => x.chairs.length === 2 && x.chairs.every((c) => c !== null) && canDeal(t, x.id))).toBe(true);
    expect(t.players.every((p) => p.stack === 15_000)).toBe(true);
    const dealt = dealAt(t, live[0]!.id);
    expect(dealt.tables[live[0]!.id]!.hand!.betting.bigBlind).toBe(60);
  });

  it("128 players, 127 matches: every section ends with one of its own, the champion wins the final, places by round", () => {
    for (const seed of [2, 3]) {
      const done = playOut(make(seed), random(seed));
      expect(isTournamentOver(done)).toBe(true);
      const b = done.bracket!;
      expect(done.players.length).toBe(128);
      expect(b.matches.length).toBe(127);
      expect(b.matches.every((m) => m.winner !== null && m.players.includes(m.winner))).toBe(true);
      // Sections: each section's last match is won by someone drawn into that section.
      const stages = bracketStages(done.options);
      for (const s of stages) {
        const draw = b.draws[s.index]!;
        expect(draw.length).toBe(s.entrants);
        for (let sec = 0; sec < s.sections; sec++) {
          const mine = draw.slice(sec * s.sectionSize, (sec + 1) * s.sectionSize);
          const last = b.matches.find((m) => m.stage === s.index && m.section === sec && m.round === s.rounds[s.rounds.length - 1]!.round)!;
          expect(mine).toContain(last.winner);
          // Every match in the section is between its own players.
          for (const m of b.matches.filter((x) => x.stage === s.index && x.section === sec)) for (const p of m.players) expect(mine).toContain(p);
        }
      }
      // Day 2's draw is the 16 section winners of 1A and 1B; Day 3's the 4 of Day 2.
      const winnersOf = (stage: number) => b.matches.filter((m) => m.stage === stage && m.round === stages[stage]!.rounds[stages[stage]!.rounds.length - 1]!.round).map((m) => m.winner);
      expect([...b.draws[2]!].sort()).toEqual([...winnersOf(0), ...winnersOf(1)].sort());
      expect([...b.draws[3]!].sort()).toEqual([...winnersOf(2)].sort());
      // Places: 1st to 128th once each, everyone out in an earlier round below everyone out in a later one.
      const places = done.players.map((p) => placeIn(done, p.id));
      expect([...places].sort((x, y) => x! - y!)).toEqual(Array.from({ length: 128 }, (_, i) => i + 1));
      const champion = b.matches[b.matches.length - 1]!.winner!;
      expect(placeIn(done, champion)).toBe(1);
      const roundOut = (id: number) => b.bustRound[id] ?? 8;
      for (const p of done.players) for (const q of done.players) if (roundOut(p.id) < roundOut(q.id)) expect(placeIn(done, p.id)!).toBeGreaterThan(placeIn(done, q.id)!);
      expect(done.players.filter((p) => b.bustRound[p.id] === 1).length).toBe(64);
      expect(done.players.filter((p) => b.bustRound[p.id] === 6).map((p) => placeIn(done, p.id)).sort()).toEqual([3, 4]);
    }
  });

  it("starts every match fresh on its round's stack, with the blinds back at the round's level 1 on its own clock", () => {
    let checked = 0;
    const done = playWatching(make(4), random(4), (before, after) => {
      for (const ev of after.events.slice(before.events.length)) {
        if (ev.type !== "match") continue;
        const m = after.bracket!.matches[ev.match]!;
        const round = after.options.bracket!.rounds[m.round - 1]!;
        for (const p of m.players) expect(after.players[p!]!.stack).toBe(round.startingStack);
        const lc = tableLevels(after, ev.table);
        expect(lc.startMs).toBe(m.startMs);
        expect(levelIndexAt(lc, m.startMs!)).toBe(0);
        expect(levelIndexAt(lc, m.startMs! + 20 * 60_000)).toBe(1);
        checked++;
      }
      // The first hand of each match: both on the round's stack, at its level 1 blinds.
      for (const x of activeTables(after)) {
        const was = before.tables[x.id];
        // A new hand, and the first of its match (dealt while the table was between matches).
        if (!x.hand || x.match === undefined || was?.hand === x.hand || was?.match === x.match) continue;
        // (Not the last hand of the match before, played and finished in the same step.)
        if (was?.match !== undefined && before.bracket!.matches[was.match]!.winner === null) continue;
        const round = after.options.bracket!.rounds[after.bracket!.matches[x.match]!.round - 1]!;
        expect(x.startStacks).toEqual([round.startingStack, round.startingStack]);
        expect(x.hand.betting.bigBlind).toBe(round.levels[0]!.bigBlind);
      }
    });
    expect(isTournamentOver(done)).toBe(true);
    // Every match but Day 1A's first 32, seated before play began.
    expect(checked).toBe(127 - 32);
  });

  it("draws Day 2 only when Day 2 starts: nobody knows their opponent until both flights are done", () => {
    let sawDay2Draw = false;
    playWatching(make(5), random(5), (_before, after) => {
      const b = after.bracket!;
      if (b.stage < 2) {
        expect(b.draws[2]).toBeNull();
        expect(b.matches.some((m) => m.stage === 2)).toBe(false);
      } else if (!sawDay2Draw) {
        sawDay2Draw = true;
        // At the draw every match of Day 1B is over.
        expect(b.matches.filter((m) => m.stage <= 1).every((m) => m.winner !== null)).toBe(true);
        expect(after.day).toBe(3);
        expect(b.draws[2]!.length).toBe(16);
      }
    });
    expect(sawDay2Draw).toBe(true);
  });

  it("Day 1A's losers may re-enter Day 1B (once): drawn into it as #2 entries, newcomers making up the 64", () => {
    const chance = Array.from({ length: 129 }, () => 1);
    const t = make(6, { reEntry: { maxReEntries: 1, chance, delayMs: [60_000, 300_000] } });
    let at1B: Tournament | null = null;
    const done = playWatching(t, random(6), (_b, after) => {
      if (!at1B && after.bracket!.stage === 1) at1B = after;
    });
    const t1 = at1B as unknown as Tournament;
    const day1B = t1.bracket!.draws[1]!.map((id) => t1.players[id]!);
    expect(day1B.length).toBe(64);
    const reEntries = day1B.filter((p) => p.entry === 2);
    // Every 1A loser wanted back in: all 56 are in 1B, as #2.
    expect(reEntries.length).toBe(56);
    expect(reEntries.every((p) => p.name.endsWith(" #2") && p.flight === 1)).toBe(true);
    const firstFlight = new Set(t1.players.filter((p) => p.flight === 0).map((p) => p.person));
    expect(reEntries.every((p) => firstFlight.has(p.person))).toBe(true);
    expect(day1B.filter((p) => p.entry === 1).every((p) => !firstFlight.has(p.person))).toBe(true);
    // Nobody re-enters twice: out of 1B, they're out.
    expect(done.players.length).toBe(128);
    expect(Math.max(...done.players.map((p) => p.entry))).toBe(2);
  });

  it("you: win a match and go on to round 2 on the doubled stack; lose in 1A and you may re-enter 1B", () => {
    const decide = random(7);
    let t = make(7, { heroId: 0 });
    const hero = latestEntry(t, 0);
    let at = tableOf(t, hero)!;
    t = dealAt(t, at);
    for (let guard = 0; guard < 100_000; guard++) {
      const x = t.tables[at]!;
      if (x.hand && !x.result) {
        t = stepTable(t, at, decide, true)!;
        continue;
      }
      if (t.players[hero]!.stack === 0) break;
      const won = t.bracket!.matches.find((m) => m.round === 1 && m.players.includes(hero))!.winner === hero;
      t = readyTable(t, at, decide);
      at = tableOf(t, hero) ?? at;
      if (won && canDeal(t, at)) {
        const m = t.bracket!.matches[t.tables[at]!.match!]!;
        if (m.round === 2) {
          expect(t.players[hero]!.stack).toBe(30_000);
          const view = tableView(t, at, names);
          expect(view.options.levels[0]!.bigBlind).toBe(120);
          expect(levelTimeLeft({ ...view, levelIndex: 0 })).toBe(m.startMs! + 20 * 60_000 - view.clockMs);
          return;
        }
      }
      if (!canDeal(t, at)) break;
      t = dealAt(t, at);
    }
    // Out in round 1: the offer is a re-entry into Day 1B, booked for its draw.
    expect(t.players[hero]!.stack).toBe(0);
    expect(canReEnter(t, 0)).toBe(true);
    const booked = reEnter(t, 0);
    expect(booked.arrivals.some((a) => a.person === 0 && a.flight === 1 && a.entry === 2)).toBe(true);
  });

  it("registering after a flight is drawn takes the place of a newcomer who hasn't played a hand", () => {
    const t = make(8, { heroId: 0, heroAbsent: true });
    expect(t.players.some((p) => p.person === 0)).toBe(false);
    expect(canRegister(t, 0, 0)).toBe(true);
    const seated = registerLate(t, 0, 0, 0);
    expect(seated.players.length).toBe(64);
    const me = latestEntry(seated, 0);
    expect(seated.players[me]!.isHero).toBe(true);
    expect(tableOf(seated, me)).not.toBeNull();
    // Day 1B before its draw: booked for it.
    const later = registerLate(t, 0, 0, 1);
    expect(later.arrivals).toEqual([expect.objectContaining({ person: 0, flight: 1, entry: 1 })]);
  });
});

describe("heads-up bracket: the game screen's jobs", () => {
  const init = (() => {
    const rng = createRng(5);
    return { heroId: 0, field: [null, ...Array.from({ length: 128 }, (_, i) => ({ skills: createPlayer(i + 1, rng).skills, tempoId: i + 1 }))] };
  })();
  const banks = () => Array.from({ length: 129 }, () => TIME_BANK_MS);

  /** Plays your match as the game does: your hands at your table, a "between" job after each. */
  function playYourMatch(seed: number): { t: Tournament; won: boolean } {
    const decide = random(seed);
    let t = make(seed, { heroId: 0, names });
    let at = tableOf(t, 0)!;
    t = dealAt(t, at);
    for (let guard = 0; guard < 5000; guard++) {
      if (t.tables[at]!.hand && !t.tables[at]!.result) {
        t = stepTable(t, at, decide, true)!;
        continue;
      }
      if (t.players[0]!.stack === 0) return { t, won: false };
      const wasRound1 = t.bracket!.matches[t.tables[at]!.match!]!.round === 1 && t.bracket!.matches[t.tables[at]!.match!]!.winner === 0;
      t = runJob(init, { kind: "between", tour: t, tableId: at, banks: banks() }, createRng(seed)).tour;
      at = tableOf(t, 0) ?? at;
      if (wasRound1) return { t, won: true };
      t = dealAt(t, at);
    }
    throw new Error("Your match didn't end");
  }

  it("win your match: the next job has you seated in round 2 on 30,000, ready to deal, at round 2's level 1", () => {
    let checked = false;
    for (const seed of [11, 12, 13, 14, 15, 16]) {
      const { t, won } = playYourMatch(seed);
      if (!won) continue;
      const at = tableOf(t, 0)!;
      const m = t.bracket!.matches[t.tables[at]!.match!]!;
      expect(m.round).toBe(2);
      expect(canDeal(t, at)).toBe(true);
      expect(t.players[0]!.stack).toBe(30_000);
      const dealt = dealAt(t, at);
      expect(dealt.tables[at]!.hand!.betting.bigBlind).toBe(120);
      checked = true;
      break;
    }
    expect(checked).toBe(true);
  });

  it("lose in Day 1A and re-enter: the wait job plays on until Day 1B is drawn with you in it", () => {
    for (const seed of [11, 12, 13, 14, 15, 16]) {
      const { t, won } = playYourMatch(seed);
      if (won) continue;
      expect(canReEnter(t, 0)).toBe(true);
      const booked = reEnter(t, 0);
      const { tour } = runJob(init, { kind: "wait", tour: booked, banks: banks() }, createRng(seed));
      const me = latestEntry(tour, 0);
      expect(tour.players[me]!.entry).toBe(2);
      expect(tour.players[me]!.flight).toBe(1);
      expect(tour.bracket!.stage).toBe(1);
      expect(canDeal(tour, tableOf(tour, me)!)).toBe(true);
      return;
    }
    throw new Error("You won every match: try other seeds");
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chooseRandomAction } from "../bots/randomBot";
import { createRng } from "../engine/rng";
import { readLibrary } from "../events/library";
import { clockAt, seriesTimeOf, timesOf } from "../series/world";
import { levelStartMs } from "./session";
import {
  activeTables,
  advanceTables,
  flightClock,
  isTournamentOver,
  laneCount,
  laneName,
  LATE_REG_EVENT,
  newTournament,
  organise,
  playOut,
  stepTable,
  type Decider,
  type Tournament,
  type TournamentOptions,
} from "./tournament";

const people = Array.from({ length: 400 }, (_, i) => `P${i}`);
const random = (seed: number): Decider => {
  const rng = createRng(seed);
  return (_t, _table, legal) => ({ action: chooseRandomAction(legal, rng), ms: 4000 });
};
const totalChips = (t: Tournament) => t.players.reduce((s, p) => s + p.stack, 0);
/** Day 2ABC and Day 2D, like the Main Event; registration runs two levels into Day 2. */
const GROUPS = [0, 0, 0, 1];
const event = (seed: number, extra: Partial<TournamentOptions> = {}) => {
  const base = { ...LATE_REG_EVENT, seed, names: people, heroId: null, playerCount: 20, flights: 4, dayLevels: [3, 3], payouts: undefined, day2Groups: GROUPS };
  const closeMs = levelStartMs(base, 5);
  return newTournament({ ...base, lateRegistration: { ...LATE_REG_EVENT.lateRegistration!, closeMs, rushFromMs: closeMs - 600_000 }, ...extra });
};

/** One move at a time (a hand under way first, else the table furthest behind) until `stop`. */
function run(t: Tournament, decide: Decider, stop: (t: Tournament) => boolean): Tournament {
  for (let guard = 0; guard < 500_000 && !isTournamentOver(t) && !stop(t); guard++) {
    const tables = activeTables(t);
    const busy = tables.find((x) => x.hand && !x.result);
    let next: Tournament | null = null;
    for (const table of busy ? [busy] : [...tables].sort((a, b) => a.clockMs - b.clockMs)) {
      next = stepTable(t, table.id, decide);
      if (next) break;
    }
    if (!next) break;
    t = next;
  }
  return t;
}

/** Every table holds only its own lane's players: on Day 2, each table's `flight` is its group. */
function lanesApart(t: Tournament) {
  for (const table of activeTables(t)) for (const c of table.chairs) if (c !== null) expect(GROUPS[t.players[c]!.flight]).toBe(table.flight);
}

describe("Day 2 in groups of flights (Day 2ABC, Day 2D)", () => {
  it("bags each group apart at the end of Day 1, keeps the groups apart all Day 2, seats Day 2 entrants in their group, and combines everyone for Day 3", () => {
    const decide = random(7);
    let t = event(7);
    t = run(t, decide, (x) => x.day > 1);
    expect(t.day).toBe(2);
    expect(laneCount(t)).toBe(2);
    expect([laneName(t, 0), laneName(t, 1)]).toEqual(["ABC", "D"]);
    // Each group redrawn over as few tables as hold it.
    for (const lane of [0, 1]) {
      const left = activeTables(t).filter((x) => x.flight === lane).reduce((n, x) => n + x.chairs.filter((c) => c !== null).length, 0);
      expect(activeTables(t).filter((x) => x.flight === lane).length).toBe(Math.ceil(left / 9));
    }
    lanesApart(t);
    const entriesAtDay2 = t.players.length;
    // Day 2: the groups never mix, late entrants included.
    let lastCheck = t.handsDealt;
    t = run(t, decide, (x) => {
      if (x.day === 2 && x.handsDealt !== lastCheck) {
        lastCheck = x.handsDealt;
        lanesApart(x);
      }
      return x.day > 2;
    });
    expect(t.day).toBe(3);
    expect(t.players.length).toBeGreaterThan(entriesAtDay2); // some registered on Day 2
    // Day 3: one field again, the groups mixed.
    expect(activeTables(t).every((x) => x.flight === 0)).toBe(true);
    expect(laneCount(t)).toBe(1);
    t = playOut(t, decide);
    expect(isTournamentOver(t)).toBe(true);
    expect(totalChips(t)).toBe(t.players.length * LATE_REG_EVENT.startingStack);
  });

  it("runs each group on its own clock: Day 2ABC can play while Day 2D waits", () => {
    const decide = random(8);
    let t = run(event(8), decide, (x) => x.day > 1);
    const start = t.dayStartMs;
    t = organise(advanceTables(t, decide, [start + 30 * 60_000, start], null, true));
    expect(flightClock(t, 0)).toBeGreaterThan(start);
    expect(flightClock(t, 1)).toBe(start);
  });

  it("puts each group on its own date in the series", () => {
    let t = run(event(9), random(9), (x) => x.day > 1);
    const day = 86_400_000;
    const times = { dayStarts: [0, 4 * day, 5 * day, 6 * day], flightStarts: [0, day, 2 * day, 3 * day], day2Starts: [4 * day, 5 * day], from: 0, to: 7 * day };
    // Partway through Day 2ABC (4 hours in), Day 2D hasn't started.
    const at = 4 * day + 4 * 3_600_000;
    const clocks = clockAt(t, times, at, true) as number[];
    expect(clocks[0]).toBe(t.dayStartMs + 4 * 3_600_000);
    expect(clocks[1]).toBe(t.dayStartMs);
    t = organise(advanceTables(t, random(9), clocks, null, true));
    // The event is as far as its furthest-behind lane still to play: Day 2D, at its start.
    expect(seriesTimeOf(t, times)).toBe(5 * day);
  });
});

describe("the sheet's day2_groups", () => {
  const lib = readLibrary(readFileSync("data/events/events.csv", "utf8"), readFileSync("data/events/structures.csv", "utf8"));

  it("reads the Main Event's Day 2ABC (6 July) and Day 2D (7 July)", () => {
    const e = lib.events.find((x) => x.number === 82)!;
    expect(e.day2Groups).toEqual([
      { flights: [0, 1, 2], date: "6-Jul", time: "11:00" },
      { flights: [3], date: "7-Jul", time: "11:00" },
    ]);
    const times = timesOf(e, 0)!;
    expect(times.day2Starts!.map((x) => new Date(x).toISOString().slice(0, 16))).toEqual(["2026-07-06T11:00", "2026-07-07T11:00"]);
    expect(new Date(times.dayStarts[1]!).toISOString().slice(0, 10)).toBe("2026-07-06");
    expect(new Date(times.dayStarts[2]!).toISOString().slice(0, 10)).toBe("2026-07-08");
    expect(lib.problems.filter((p) => p.startsWith("Event 82"))).toEqual([]);
  });

  it("lists problems for groups that miss a flight, or start before the last flight's Day 1", () => {
    const head = "event,name,game,buy_in,table_max,starting_stack,prizes,expected_entries,places_paid,rebuys,days,late_reg_close_level,flights,day_start,flight_starts,day2_groups\n";
    const row = (groups: string) => `5,X,NLH,100,9,1000,1,10,1,0,"(2,2,Winner)",1,2,1-Jun,1-Jun 11:00; 2-Jun 11:00,${groups}\n`;
    const levels = "event,level,minutes,small_blind,big_blind,ante\n5,1,60,10,20,20\n5,2,60,20,40,40\n";
    const missing = readLibrary(head + row("A 3-Jun 11:00"), levels);
    expect(missing.problems.some((p) => p.includes("exactly one group"))).toBe(true);
    const early = readLibrary(head + row("A 2-Jun 11:00; B 3-Jun 11:00"), levels);
    expect(early.problems.some((p) => p.includes("before the last flight"))).toBe(true);
    expect(early.events[0]!.day2Groups).toBeUndefined();
    const fine = readLibrary(head + row("A 3-Jun 11:00; B 4-Jun 11:00"), levels);
    expect(fine.events[0]!.day2Groups).toHaveLength(2);
  });
});

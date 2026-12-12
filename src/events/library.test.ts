import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { levelStartMs } from "../game/session";
import { entryPlan, newTournament, totalEntries } from "../game/tournament";
import { eventOptions, extendLevels, LATE_NEXT_DAY_RATE, MIN_LEVELS, NEXT_DAY_RATE, parseCsv, readLibrary, START_SHARE } from "./library";

const library = readLibrary(readFileSync("data/events/events.csv", "utf8"), readFileSync("data/events/structures.csv", "utf8"));

describe("event library", () => {
  it("reads CSV with quoted cells, commas inside quotes and Windows line ends", () => {
    expect(parseCsv('a,b,c\r\n1,"x, y",3\r\n,,\r\n4,"say ""hi""",6')).toEqual([
      { a: "1", b: "x, y", c: "3" },
      { a: "4", b: 'say "hi"', c: "6" },
    ]);
  });

  it("loads event #2 from McCade's sheets: structure, days and money", () => {
    const e = library.events.find((x) => x.number === 2)!;
    expect(e).toBeDefined();
    expect(e.name.toUpperCase()).toContain("$5,000 8-HANDED NO-LIMIT HOLD’EM");
    expect(e.tableMax).toBe(8);
    expect(e.levels.length).toBeGreaterThanOrEqual(6);
    expect(e.levels[0]).toEqual({ smallBlind: 10, bigBlind: 20, ante: 20, ms: 60 * 60_000 });
    expect(e.days).toEqual([{ levels: 10 }, { levels: 10 }, { playersLeft: 5 }]);
    expect(library.problems.filter((p) => p.startsWith("Event 2:"))).toEqual([]);
  });

  it("continues every sheet past its last printed level along the usual ladder, so no event repeats its last level forever", () => {
    // #72's sheet prints 36 levels; the real event ended in level 48.
    const e = library.events.find((x) => x.number === 72)!;
    expect(e.levels.length).toBe(MIN_LEVELS);
    const printed = e.levels.filter((l) => !l.estimated);
    expect(printed.length).toBe(36);
    const next = e.levels[36]!;
    expect(next.estimated).toBe(true);
    expect(next.bigBlind).toBeGreaterThan(printed[35]!.bigBlind);
    expect(next.ms).toBe(printed[35]!.ms);
    for (let i = 37; i < e.levels.length; i++) expect(e.levels[i]!.bigBlind).toBeGreaterThan(e.levels[i - 1]!.bigBlind);
  });

  it("extends a ladder in round numbers, keeping the game's own proportions of small blind (or bring-in) and ante", () => {
    const nl = extendLevels([{ smallBlind: 30000, bigBlind: 60000, ante: 60000, ms: 1 }], 5);
    expect(nl.map((l) => l.bigBlind)).toEqual([60000, 80000, 100000, 120000, 150000]);
    expect(nl[1]).toEqual({ smallBlind: 40000, bigBlind: 80000, ante: 80000, ms: 1, estimated: true });
    // Stud: ante and bring-in a fixed share of the small bet.
    const stud = extendLevels([{ smallBlind: 3000, bigBlind: 10000, ante: 1500 }], 3);
    expect(stud[1]).toEqual({ smallBlind: 3600, bigBlind: 12000, ante: 1800, estimated: true });
    expect(stud[2]!.bigBlind).toBe(15000);
  });

  it("turns an event into a tournament: late registration runs through its level, the real prize share and places paid", () => {
    const e = library.events.find((x) => x.number === 2)!;
    const o = eventOptions(e);
    // Open through the listed level: it closes when that level ends.
    expect(o.lateRegistration!.closeMs).toBe(levelStartMs({ levels: e.levels }, e.lateRegCloseLevel));
    expect(o.prizeShare).toBeCloseTo(e.prizes / (e.expectedEntries * e.buyIn));
    expect(o.paidShare).toBeCloseTo(e.placesPaid / e.expectedEntries);
    const t = newTournament({ ...o, seed: 1, names: [], heroId: null });
    expect(t.tables.every((x) => x.chairs.length === 8)).toBe(true);
    // Unique players planned: fewer than the real entries, which include re-entries.
    expect(totalEntries({ ...o, seed: 1 })).toBeLessThan(e.expectedEntries);
  });

  it("sizes the unique field from an event's own re-entry share (`re_entry_share`) where it has one", () => {
    const planned = (n: number) => {
      const e = library.events.find((x) => x.number === n)!;
      return { e, unique: eventOptions(e).playerCount! / START_SHARE };
    };
    // #17 re-enters less than usual ($10,000 a bullet): 38% of entries, not the usual 47%, so more unique players.
    const nl27 = planned(17);
    expect(nl27.e.reEntryShare).toBe(0.38);
    expect(nl27.unique / nl27.e.expectedEntries).toBeCloseTo(0.62, 1);
    // Without the column, the usual share for the re-entries allowed and the window.
    expect(library.events.find((x) => x.number === 12)!.reEntryShare).toBeUndefined();
  });

  it("gives slow and quick fields their own pace (`think_scale`)", () => {
    const pace = (n: number) => eventOptions(library.events.find((x) => x.number === n)!).thinkScale;
    expect(pace(82)).toBe(1.35); // the Main Event
    expect(pace(61)).toBe(1.35); // #61, a big recreational field
    expect(pace(9)).toBe(0.7); // $10,000 Omaha Hi-Lo: pros
    expect(pace(2)).toBeUndefined(); // the usual pace
  });

  it("thins Day 2 arrivals in a flighted event whose registration runs into Day 2 (the Main Event took 12% on Day 2)", () => {
    const main = eventOptions(library.events.find((x) => x.number === 82)!);
    const late = main.lateRegistration!;
    expect(late.nextDayFromMs).toBe(levelStartMs({ levels: main.levels }, 5)); // Day 1 is five levels
    expect(late.nextDayRate).toBe(NEXT_DAY_RATE);
    const share = (l: typeof late) => {
      const times = [1, 2, 3, 4].flatMap((seed) => entryPlan({ seed, lateRegistration: { ...l, joinChance: 2000 / l.poolSize } }));
      return times.filter((t) => t >= late.nextDayFromMs!).length / times.length;
    };
    expect(share({ ...late, nextDayRate: 1 })).toBeGreaterThan(0.4);
    expect(share(late)).toBeGreaterThan(0.15);
    expect(share(late)).toBeLessThan(0.33);
    // Other events (one Day 1, or a small flighted field such as a high roller): Day 2 takes more, as pros skip Day 1.
    const two = eventOptions(library.events.find((x) => x.number === 2)!).lateRegistration!;
    expect(two.nextDayRate).toBe(LATE_NEXT_DAY_RATE);
    expect(eventOptions(library.events.find((x) => x.number === 11)!).lateRegistration!.nextDayRate).toBe(LATE_NEXT_DAY_RATE);
    const day2Share = (l: typeof two) => {
      const times = [1, 2, 3, 4].flatMap((seed) => entryPlan({ seed, lateRegistration: { ...l, joinChance: 2000 / l.poolSize } }));
      return times.filter((t) => t >= two.nextDayFromMs!).length / times.length;
    };
    expect(day2Share(two)).toBeGreaterThan(day2Share({ ...two, nextDayRate: 1 }) + 0.15);
  });

  it("sizes each flight from its real entries (the Main Event's 1D was six times 1A), late entries too", () => {
    const o = eventOptions(library.events.find((x) => x.number === 82)!);
    const [a, b, c, d] = o.flightStarters!;
    expect(d! / a!).toBeCloseTo(4694 / 772, 1);
    expect(b! / a!).toBeCloseTo(1038 / 772, 1);
    expect(c! / a!).toBeCloseTo(1573 / 772, 1);
    const t = newTournament({ ...o, seed: 5, heroId: 0, heroFlight: 3, names: [] });
    const inFlight = (f: number) => t.players.filter((p) => p.flight === f).length;
    expect([0, 1, 2, 3].map(inFlight)).toEqual([a, b, c, d]);
    expect(t.players.find((p) => p.isHero)!.flight).toBe(3);
    const late = (f: number) => t.arrivals.filter((x) => x.flight === f).length;
    expect(late(3) / late(0)).toBeGreaterThan(4);
    expect(totalEntries({ ...o, seed: 5 })).toBe(t.players.length + t.arrivals.length);
    // A wrong count is listed, not guessed.
    const csv = readFileSync("data/events/events.csv", "utf8").replace("772;1038;1573;4694", "772;1038");
    expect(readLibrary(csv, readFileSync("data/events/structures.csv", "utf8")).problems.some((p) => p.includes("flight_entries"))).toBe(true);
  });

  it("lists problems instead of guessing", () => {
    const bad = readLibrary("event,name,game,buy_in,table_max,starting_stack,prizes,expected_entries,places_paid,rebuys,days,late_reg_close_level\n7,Bad,SHORT DECK,x,9,5000,1,1,1,1,10,9\n", "event,level,minutes,small_blind,big_blind,ante\n");
    expect(bad.problems.some((p) => p.includes("buy_in"))).toBe(true);
    expect(bad.problems.some((p) => p.includes("days"))).toBe(true);
    expect(bad.problems.some((p) => p.includes("no structure"))).toBe(true);
    expect(bad.problems.some((p) => p.includes("coming soon"))).toBe(true);
  });
});

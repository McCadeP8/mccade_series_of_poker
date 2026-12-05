import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { levelStartMs } from "../game/session";
import { newTournament, totalEntries } from "../game/tournament";
import { eventOptions, parseCsv, readLibrary } from "./library";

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

  it("lists problems instead of guessing", () => {
    const bad = readLibrary("event,name,game,buy_in,table_max,starting_stack,prizes,expected_entries,places_paid,rebuys,days,late_reg_close_level\n7,Bad,HORSE,x,9,5000,1,1,1,1,10,9\n", "event,level,minutes,small_blind,big_blind,ante\n");
    expect(bad.problems.some((p) => p.includes("buy_in"))).toBe(true);
    expect(bad.problems.some((p) => p.includes("days"))).toBe(true);
    expect(bad.problems.some((p) => p.includes("no structure"))).toBe(true);
    expect(bad.problems.some((p) => p.includes("coming soon"))).toBe(true);
  });
});

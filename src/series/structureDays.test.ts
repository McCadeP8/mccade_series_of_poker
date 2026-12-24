import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { eventOptions, readLibrary } from "../events/library";
import { dayEndsPlan } from "../game/tournament";
import { startEvent, timesOf } from "./world";
import { structureDays } from "./structureDays";

const library = readLibrary(readFileSync("data/events/events.csv", "utf8"), readFileSync("data/events/structures.csv", "utf8"), readFileSync("data/events/heads_up.csv", "utf8"));
const event = (n: number) => library.events.find((e) => e.number === n)!;
const daysOf = (n: number) => {
  const e = event(n);
  const t = startEvent(e, 5, "You", [], true);
  return structureDays(eventOptions(e), t.bracket ? [] : dayEndsPlan(t), timesOf(e, 0), { tour: t, yours: 1 });
};

describe("the days of an event with several Day 1s", () => {
  it("says nothing for an event with one Day 1", () => {
    expect(daysOf(2)).toBeUndefined();
  });

  it("lists each Day 1 with its date, levels and level length, then the days after", () => {
    const d = daysOf(1)!;
    expect(d.dayOnes).toBe("1A to 1F");
    expect(d.starts.map((r) => r.name)).toEqual(["Day 1A", "Day 1B", "Day 1C", "Day 1D", "Day 1E", "Day 1F"]);
    expect(d.starts[0]).toMatchObject({ when: "Tue, May 26 · 12:00 PM", plays: "Levels 1 to 22 · 30-minute levels", state: "now", yours: false });
    expect(d.starts[5]).toMatchObject({ when: "Sat, May 30 · 6:00 PM", plays: "Levels 1 to 22 · 20-minute levels", state: "next" });
    expect(d.starts.filter((r) => r.yours).map((r) => r.name)).toEqual(["Day 1B"]);
    expect(d.later.map((r) => `${r.name}: ${r.plays}`)).toEqual(["Day 2: Levels 23 to 37, or until 5 are left", "Day 3: To a winner"]);
  });

  it("keeps the Main Event's Day 2 groups apart", () => {
    const d = daysOf(82)!;
    expect(d.dayTwos).toBe("2ABC and 2D");
    expect(d.later[0]).toMatchObject({ name: "Day 2ABC", plays: "Levels 6 to 10 · survivors of Day 1A, 1B and 1C", yours: true });
    expect(d.later[1]).toMatchObject({ name: "Day 2D", yours: false });
    expect(d.later[2]!.name).toBe("Day 3");
  });

  it("counts a Day 1 that ends on players left over every Day 1, and gives a bracket's days in rounds", () => {
    expect(daysOf(22)!.starts[0]!.plays).toBe("Until 294 are left across every Day 1".replace("Until", "Level 1 on, until"));
    const hu = daysOf(7)!;
    expect(hu.starts.map((r) => r.name)).toEqual(["Day 1A", "Day 1B"]);
    expect(hu.starts[0]!.plays).toMatch(/^Rounds 1 to \d · \d+ players$/);
  });
});

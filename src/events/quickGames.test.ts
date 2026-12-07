import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readLibrary } from "./library";
import { quickGames } from "./quickGames";

const library = readLibrary(readFileSync("data/events/events.csv", "utf8"), readFileSync("data/events/structures.csv", "utf8"));

describe("Quick Game's games", () => {
  const games = quickGames(library.events);
  it("offers single games only: no mixed game rotation", () => {
    expect(games.map((g) => g.code)).not.toContain("TRIPLE DRAW MIX");
  });
  it("deals Limit A-5 Triple Draw on its own, at the Triple Draw Mix's first level", () => {
    const a5 = games.find((g) => g.code === "A5TD")!;
    expect(a5.family).toBe("Draw");
    expect(a5.maxSeats).toBe(6);
    expect(a5.level.bigBlind).toBe(library.events.find((e) => e.game === "TRIPLE DRAW MIX")!.levels[0]!.bigBlind);
  });
  it("has 23 games", () => {
    expect(games).toHaveLength(23);
  });
});

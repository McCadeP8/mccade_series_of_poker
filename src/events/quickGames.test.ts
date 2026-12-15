import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readLibrary } from "./library";
import { quickGameOptions, quickGames } from "./quickGames";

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
  it("has 32 games: 25 from the series and 7 Fun ones", () => {
    expect(games).toHaveLength(32);
    expect(games.filter((g) => g.family === "Fun")).toHaveLength(7);
  });
  it("deals double-board PLO, 4- and 5-card: PLO's blinds and betting, two boards, no bomb pot", () => {
    for (const [code, from, game] of [["PLO DB", "PLO", "omaha"], ["PLO5 DB", "PLO5", "omaha5"]] as const) {
      const g = games.find((x) => x.code === code)!;
      expect(g.family).toBe("Omaha");
      expect(g.level).toEqual(games.find((x) => x.code === from)!.level);
      const o = quickGameOptions(g, { code, seats: g.seats, tableColor: null, antes: true, bigBlinds: 100 });
      expect(o).toMatchObject({ game, potLimit: true, doubleBoard: true });
      expect(o.bombPot).toBeUndefined();
    }
  });
});

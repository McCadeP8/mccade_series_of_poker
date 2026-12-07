import { describe, expect, it } from "vitest";
import { legalActions } from "../engine/betting";
import { actInHand, dealHand, finishHand, isHandOver, type HandConfig } from "../engine/hand";
import { buildHandLog } from "../engine/handLog";
import { handRow, statGame, type HandRow } from "../career/handRows";
import { groupsOf } from "../career/studStarts";
import { heroStatsByGame, scoutingGames } from "./GameAnalytics";
import { emptyStats } from "../bots/skillStats";

const players = [0, 1, 2].map((s) => ({ name: `P${s}`, isHero: s === 1, tableSeat: s }));

/** One hand of a game, played by calling and checking, as your record (you in seat 1). */
function row(config: Omit<HandConfig, "stacks" | "button" | "seed">, seed: number): HandRow {
  let hand = dealHand({ stacks: [1000, 1000, 1000], button: 0, seed, ...config });
  while (!isHandOver(hand)) hand = actInHand(hand, legalActions(hand.betting)!.canCheck ? { type: "check" } : { type: "call" });
  const result = finishHand(hand);
  const log = buildHandLog(hand, result, { handId: `h${seed}`, players: players as never });
  return handRow(hand, result, 1, 1000, result.finalStacks[1]!, { label: "1", clockMs: 0, level: 1, day: 1, entry: 1, playersLeft: 3, averageStack: 1000, icm: null, names: ["P0", "P1", "P2"], log });
}

describe("analytics game by game", () => {
  const rows = [
    ...[1, 2, 3].map((s) => row({ smallBlind: 5, bigBlind: 10 }, s)),
    ...[4, 5].map((s) => row({ smallBlind: 5, bigBlind: 10, game: "omaha", potLimit: true }, s)),
    ...[6, 7].map((s) => row({ smallBlind: 0, bigBlind: 10, ante: 10, anteType: "each", bombPot: true, game: "omaha", potLimit: true, boards: 2 }, s)),
    ...[8].map((s) => row({ smallBlind: 3, bigBlind: 10, ante: 3, bringIn: 3, anteType: "each", limit: true, game: "stud" }, s)),
  ];

  it("keeps every game apart, a bomb pot apart from PLO", () => {
    expect(rows.map(statGame)).toEqual(["holdem", "holdem", "holdem", "omaha", "omaha", "omahaBomb", "omahaBomb", "stud"]);
  });

  it("files each starting hand in its own game's groups: no Omaha hand on the Hold'em grid", () => {
    for (const r of rows) {
      const groups = groupsOf(statGame(r) === "omahaBomb" ? "omaha" : (statGame(r) as never));
      if (groups) expect(groups).toContain(r.cls);
      else expect(r.cls).toMatch(/^[AKQJT2-9]{2}[so]?$/);
    }
  });

  it("counts your stats in each game from your hands, and the scouting report reads them game by game", () => {
    const byGame = heroStatsByGame(rows);
    expect(Object.fromEntries([...byGame].map(([g, s]) => [g, s.hands]))).toEqual({ holdem: 3, omaha: 2, omahaBomb: 2, stud: 1 });
    expect(scoutingGames(byGame, null, emptyStats()).map((g) => g.game).sort()).toEqual(["holdem", "omaha", "omahaBomb", "stud"]);
    expect(scoutingGames(byGame, "omaha", emptyStats()).map((g) => g.game)).toEqual(["omaha"]);
  });
});

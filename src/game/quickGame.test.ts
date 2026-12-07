import { describe, expect, it } from "vitest";
import { chooseRandomAction } from "../bots/randomBot";
import { createRng } from "../engine/rng";
import type { HandLog } from "../engine/handLog";
import { isSessionOver } from "./session";
import { activeTables, handLogSink, isTournamentOver, newTournament, playersLeft, stepTable, tableView, type Decider, type Tournament } from "./tournament";

// A Quick Game: one six-handed table, blinds 50/100 for ever, everyone back to 100 big blinds every hand.
const quick = (seed: number) =>
  newTournament({
    seed,
    playerCount: 6,
    seatsPerTable: 6,
    startingStack: 10_000,
    levels: [{ smallBlind: 50, bigBlind: 100, ante: 0 }],
    levelMs: 60 * 60_000,
    handOverheadMs: 40_000,
    overheadPerPlayerMs: 500,
    buyIn: 0,
    names: ["A", "B", "C", "D", "E", "F"],
    heroId: null,
    cashGame: { bigBlinds: 100 },
  });

const random = (seed: number): Decider => {
  const rng = createRng(seed);
  // Shove-happy random play, so stacks swing hard and players lose everything often.
  return (_t, _table, legal) => ({ action: chooseRandomAction(legal, rng), ms: 3000 });
};

function play(t: Tournament, decide: Decider, hands: number): Tournament {
  for (let guard = 0; guard < 200_000 && t.handsDealt < hands; guard++) {
    const table = activeTables(t)[0]!;
    const next = stepTable(t, table.id, decide);
    if (!next) break;
    t = next;
  }
  return t;
}

// Heads-up: one player losing everything leaves one player with chips, which ends a tournament but not a Quick Game.
const headsUp = (seed: number) => newTournament({ ...quick(seed).options, playerCount: 2, seatsPerTable: 2, names: ["A", "B"] });

describe("Quick Game", () => {
  it("goes on heads-up after a player loses their whole stack", () => {
    const logs: HandLog[] = [];
    handLogSink.current = (log) => logs.push(log);
    let t: Tournament;
    try {
      t = play(headsUp(11), random(11), 200);
    } finally {
      handLogSink.current = null;
    }
    expect(logs.some((log) => log.players.some((p) => p.finalStack === 0))).toBe(true);
    expect(t.handsDealt).toBeGreaterThanOrEqual(200);
    expect(isTournamentOver(t)).toBe(false);
    const view = tableView(t, 0, ["A", "B"]);
    expect(isSessionOver(view)).toBe(false);
  });

  it("never ends: nobody busts, and every hand starts with everyone on 100 big blinds", () => {
    const logs: HandLog[] = [];
    handLogSink.current = (log) => logs.push(log);
    let t: Tournament;
    try {
      t = play(quick(7), random(7), 300);
    } finally {
      handLogSink.current = null;
    }
    expect(t.handsDealt).toBeGreaterThanOrEqual(300);
    expect(isTournamentOver(t)).toBe(false);
    expect(t.bustOrder).toHaveLength(0);
    expect(activeTables(t)[0]!.chairs.filter((c) => c !== null)).toHaveLength(6);
    // Every hand dealt everyone in, each on exactly 10,000.
    expect(logs.length).toBeGreaterThanOrEqual(299);
    for (const log of logs) {
      expect(log.players).toHaveLength(6);
      for (const p of log.players) expect(p.startingStack).toBe(10_000);
    }
    // Somebody lost a whole stack along the way and was still dealt the next hand.
    expect(logs.some((log) => log.players.some((p) => p.finalStack === 0))).toBe(true);
    expect(playersLeft(t)).toBeGreaterThanOrEqual(5);
  });

  it("moves the button round as usual", () => {
    const logs: HandLog[] = [];
    handLogSink.current = (log) => logs.push(log);
    try {
      play(quick(3), random(3), 12);
    } finally {
      handLogSink.current = null;
    }
    const buttons = logs.map((l) => l.players.find((p) => p.position.startsWith("BTN"))!.tableSeat);
    expect(new Set(buttons).size).toBeGreaterThanOrEqual(5);
  });
});

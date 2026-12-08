import { describe, expect, it } from "vitest";
import { createRng } from "../engine/rng";
import { createPlayer } from "../players/createPlayer";
import { TIME_BANK_MS } from "./clock";
import { runJob, type FieldInit } from "./offscreen";
import { chooseRandomAction } from "../bots/randomBot";
import { advanceTables, canDeal, dayEndFor, dealAt, EIGHTEEN_PLAYER, isTournamentOver, newTournament, placeIn, playerToAct, tableOf, type Decider } from "./tournament";

const field = (n: number): FieldInit => {
  const rng = createRng(5);
  return { heroId: 0, field: [null, ...Array.from({ length: n - 1 }, (_, i) => ({ skills: createPlayer(i + 1, rng).skills, tempoId: i + 1 }))] };
};
const names = Array.from({ length: 60 }, (_, i) => `P${i}`);

describe("background jobs", () => {
  it("between your hands: the other tables catch up to your clock and their hands come back as logs", () => {
    const init = field(27);
    let t = newTournament({ ...EIGHTEEN_PLAYER, playerCount: 27, seed: 3, names, heroId: 0 });
    const mine = tableOf(t, 0)!;
    t = dealAt(t, mine);
    // Pretend your hand took ten minutes, then ended: catch the others up to it.
    const yours = { ...t.tables[mine]!, clockMs: 10 * 60_000 };
    t = { ...t, tables: t.tables.map((x) => (x.id === mine ? yours : x)) };
    const banks = Array.from({ length: 27 }, () => TIME_BANK_MS);
    const { tour, logs, banks: after } = runJob(init, { kind: "between", tour: t, tableId: mine, banks }, createRng(1));
    for (const table of tour.tables) if (table.id !== mine && !table.broken) expect(table.clockMs).toBeGreaterThanOrEqual(10 * 60_000);
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.every((log) => !log.players.some((p) => p.tableSeat === 0))).toBe(true);
    expect(after.some((b, i) => b !== banks[i])).toBe(true);
    // The input is left alone (it is the page's state).
    expect(banks.every((b) => b === TIME_BANK_MS)).toBe(true);
  });

  it("flights on their own dates: once your flight's day is over, the others play theirs (with progress), then Day 2 starts", () => {
    // A real hang: #11's Day 1A ended and the game sat still, as Day 1B starts a day later on the calendar.
    const init = field(40);
    let t = newTournament({ ...EIGHTEEN_PLAYER, seed: 12, names, heroId: 0, flights: 2, dayLevels: [2, 2], flightOffsetMs: [0, 24 * 3_600_000] });
    const rng = createRng(12);
    // Day 1A to its end, you folding or checking; Day 1B hasn't started.
    const decide: Decider = (x, tableId, legal) => {
      const you = playerToAct(x, tableId) === 0;
      return { action: you ? (legal.canCheck ? { type: "check" } : { type: "fold" }) : chooseRandomAction(legal, rng), ms: 3000 };
    };
    t = advanceTables(t, decide, [dayEndFor(t, { flight: 0 }), 0], null, true);
    const mine = tableOf(t, 0)!;
    expect(t.players[0]!.stack).toBeGreaterThan(0);
    expect(t.day).toBe(1);
    expect(canDeal(t, mine)).toBe(false);
    const seen: string[] = [];
    const { tour } = runJob(init, { kind: "between", tour: t, tableId: mine, banks: Array.from({ length: 36 }, () => TIME_BANK_MS) }, createRng(13), (p) => p.flights && seen.push(p.flights.names));
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[0]).toBe("Day 1B");
    expect(tour.day).toBe(2);
    expect(tableOf(tour, 0)).not.toBeNull();
  });

  it("once you're out: plays everyone else to a winner, reporting progress", () => {
    const init = field(18);
    let t = newTournament({ ...EIGHTEEN_PLAYER, seed: 4, names, heroId: 0 });
    // You bust at once: your chips go to the player next to you.
    const players = t.players.map((p) => (p.id === 0 ? { ...p, stack: 0 } : p.id === 1 ? { ...p, stack: p.stack * 2 } : p));
    const tables = t.tables.map((x) => ({ ...x, chairs: x.chairs.map((c) => (c === 0 ? null : c)) }));
    t = { ...t, players, tables, bustOrder: [0] };
    const seen: number[] = [];
    const { tour, logs } = runJob(init, { kind: "playOut", tour: t, banks: Array.from({ length: 18 }, () => TIME_BANK_MS) }, createRng(2), (p) => seen.push(p.playersLeft));
    expect(isTournamentOver(tour)).toBe(true);
    expect(placeIn(tour, 0)).toBe(18);
    expect(tour.players.reduce((a, p) => a + p.stack, 0)).toBe(18 * EIGHTEEN_PLAYER.startingStack);
    expect(logs.length).toBe(tour.handsDealt);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[0]).toBe(17);
  });

  it("out of time: you sit out (check or fold) to the end of the day, then the next day starts with a full bank", () => {
    const init = field(18);
    // Two-level days, so Day 1 ends quickly.
    const t = dealAt(newTournament({ ...EIGHTEEN_PLAYER, seed: 6, names, heroId: 0, dayLevels: [2, 2] }), 0);
    const banks = Array.from({ length: 18 }, (_, i) => (i === 0 ? 0 : TIME_BANK_MS));
    const { tour, banks: after } = runJob(init, { kind: "sitOut", tour: t, banks }, createRng(3));
    const you = tour.players[0]!;
    // Either the day ended with you still in (and your bank refilled), or the blinds took you out first.
    if (you.stack > 0) {
      expect(tour.day).toBe(2);
      expect(after[0]).toBe(TIME_BANK_MS);
    } else {
      expect(tour.day).toBe(1);
    }
    expect(isTournamentOver(tour)).toBe(false);
  });
});

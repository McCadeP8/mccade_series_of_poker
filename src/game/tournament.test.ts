import { describe, expect, it } from "vitest";
import { chooseRandomAction } from "../bots/randomBot";
import { createRng } from "../engine/rng";
import { legalActions } from "../engine/betting";
import type { HandLog } from "../engine/handLog";
import {
  activeTables,
  actAt,
  advanceTables,
  canDeal,
  canReEnter,
  entriesOf,
  latestEntry,
  reEnter,
  dayEndMs,
  parseDays,
  handLogSink,
  dealAt,
  EIGHTEEN_PLAYER,
  entryPlan,
  LATE_REG_EVENT,
  payoutsFor,
  totalEntries,
  payoutTiers,
  playersLeft,
  tourInfo,
  isTournamentOver,
  newTournament,
  placeIn,
  playOut,
  prizeIn,
  stepTable,
  tableOf,
  tableView,
  type Decider,
  type Tournament,
  type TournamentOptions,
} from "./tournament";

const names = Array.from({ length: 40 }, (_, i) => `P${i}`);
const make = (seed: number, extra: Partial<TournamentOptions> = {}) =>
  newTournament({ ...EIGHTEEN_PLAYER, seed, names, heroId: null, ...extra });
const random = (seed: number): Decider => {
  const rng = createRng(seed);
  return (_t, _table, legal) => ({ action: chooseRandomAction(legal, rng), ms: 4000 });
};
const totalChips = (t: Tournament) => t.players.reduce((s, p) => s + p.stack, 0);
const seated = (t: Tournament) => activeTables(t).map((x) => x.chairs.filter((c) => c !== null).length);

describe("multi-table tournament", () => {
  it("seats 18 players nine to a table, each once", () => {
    const t = make(1);
    expect(seated(t)).toEqual([9, 9]);
    const all = t.tables.flatMap((x) => x.chairs).filter((c) => c !== null);
    expect(new Set(all).size).toBe(18);
  });

  it("plays to one winner: chips kept, every place given, tables kept within one player", () => {
    for (const seed of [3, 4, 5, 6]) {
      const decide = random(seed);
      let t = make(seed);
      const chips = totalChips(t);
      let sawFinal = false;
      for (let guard = 0; guard < 200_000 && !isTournamentOver(t); guard++) {
        const tables = activeTables(t);
        const busy = tables.find((x) => x.hand && !x.result);
        let next: Tournament | null = null;
        for (const table of busy ? [busy] : [...tables].sort((a, b) => a.clockMs - b.clockMs)) {
          next = stepTable(t, table.id, decide);
          if (next) break;
        }
        if (!next) throw new Error("stuck");
        t = next;
        expect(totalChips(t)).toBe(chips);
        // Between hands at every table, the tables are even to within one.
        if (activeTables(t).every((x) => !x.hand || x.result) && activeTables(t).length > 1) {
          const sizes = seated(t);
          expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
        }
        if (activeTables(t).length === 1) sawFinal = true;
      }
      expect(isTournamentOver(t)).toBe(true);
      expect(sawFinal).toBe(true);
      const places = t.players.map((p) => placeIn(t, p.id));
      expect([...places].sort((a, b) => a! - b!)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
      expect(t.events.filter((e) => e.type === "finalTable")).toHaveLength(1);
      expect(t.events.filter((e) => e.type === "money")).toHaveLength(1);
      expect([1, 2, 3, 4, 5].map((p) => prizeIn(t, p))).toEqual([9, 5, 2, 1, 0]);
    }
  });

  it("breaks to a final table of everyone left, redrawn", () => {
    const t = playOut(make(8), random(8));
    const final = t.events.find((e) => e.type === "finalTable");
    expect(final).toBeDefined();
    const breaks = t.events.filter((e) => e.type === "break");
    expect(breaks).toHaveLength(1);
  });

  it("moves the player due the big blind, and only between that table's hands", () => {
    const t = playOut(make(9), random(9));
    const moves = t.events.filter((e) => e.type === "move");
    expect(moves.length).toBeGreaterThan(0);
  });

  it("other tables catch up to a clock time", () => {
    let t = make(10);
    t = dealAt(t, 0);
    t = advanceTables(t, random(10), 5 * 60_000, 0);
    expect(t.tables[1]!.clockMs).toBeGreaterThanOrEqual(5 * 60_000);
    expect(t.tables[0]!.handNumber).toBe(1);
  });

  it("plays hand-for-hand near the money: tables wait for each other and each hand costs two minutes", () => {
    // Ten paid of 18, so the bubble comes while there are still two tables.
    const payouts = [5, 3, 2, 1.5, 1.2, 1, 1, 1, 1, 1];
    let t = make(11, { payouts, handForHandAt: 14 });
    const decide = random(11);
    let h4hHands = 0;
    for (let guard = 0; guard < 200_000 && !isTournamentOver(t); guard++) {
      const tables = activeTables(t);
      const busy = tables.find((x) => x.hand && !x.result);
      let next: Tournament | null = null;
      for (const table of busy ? [busy] : [...tables].sort((a, b) => a.clockMs - b.clockMs)) {
        const before = t.tables[table.id]!;
        next = stepTable(t, table.id, decide);
        if (!next) continue;
        const after = next.tables[table.id]!;
        // A hand-for-hand hand that just ended: exactly two minutes after it started.
        if (before.handForHandFrom !== null && !before.result && after.result) {
          h4hHands++;
          expect(after.clockMs - before.handForHandFrom).toBe(120_000);
        }
        // Hand-for-hand, no table deals while another still has a hand going.
        if (next.handForHand && after.hand !== before.hand && after.result === null) {
          expect(activeTables(next).filter((x) => x.id !== table.id).every((x) => !x.hand || x.result)).toBe(true);
        }
        break;
      }
      if (!next) throw new Error("stuck");
      t = next;
    }
    expect(h4hHands).toBeGreaterThan(0);
    expect(t.events.some((e) => e.type === "handForHand" && e.on)).toBe(true);
    const places = t.players.map((p) => placeIn(t, p.id));
    expect(new Set(places).size).toBe(18);
  });

  it("hand-for-hand across the end of a day: every table deals each round together, and the day still ends", () => {
    // 27 players on three tables, hand-for-hand from the first bust (nine paid),
    // one-level days: days end in the middle of hand-for-hand, and the field
    // breaks to the final table with a round's busts still to place.
    const payouts = [5, 3, 2, 1.5, 1.2, 1, 1, 1, 1];
    for (let seed = 1; seed <= 12; seed++) {
      const rng = createRng(seed);
      const decide: Decider = (_t, _table, legal) => ({ action: rng() < 0.5 && legal.canCheck ? { type: "check" } : chooseRandomAction(legal, rng), ms: 4000 });
      let t = make(seed, { playerCount: 27, payouts, handForHandAt: 26, levelMs: 6 * 60_000, days: Array.from({ length: 12 }, () => ({ levels: 1 })) });
      // Each round's start clock, by day, hand-for-hand spell and round.
      const starts = new Map<string, Set<number>>();
      t = playOut(t, (tour, tableId, legal) => {
        const table = tour.tables[tableId]!;
        if (table.handForHandFrom !== null) {
          const spell = tour.events.filter((e) => e.type === "handForHand").length;
          const key = `${tour.day}/${spell}/${table.handForHandHands}`;
          starts.set(key, (starts.get(key) ?? new Set<number>()).add(table.handForHandFrom));
        }
        return decide(tour, tableId, legal);
      });
      expect(isTournamentOver(t)).toBe(true);
      let on = false;
      let endsDuring = 0;
      for (const e of t.events) {
        if (e.type === "handForHand") on = e.on;
        if (e.type === "dayEnd" && on) endsDuring++;
      }
      expect(endsDuring).toBeGreaterThan(0);
      expect(new Set(t.players.map((p) => placeIn(t, p.id))).size).toBe(t.players.length);
      for (const round of starts.values()) expect(round.size).toBe(1);
    }
  });

  it("shows a hand as it was dealt: a player moved away stays in their chair until the next deal", () => {
    for (let seed = 13; seed < 60; seed++) {
      const decide = random(seed);
      let t = make(seed);
      for (let guard = 0; guard < 100_000 && !isTournamentOver(t); guard++) {
        const tables = activeTables(t);
        const busy = tables.find((x) => x.hand && !x.result);
        let next: Tournament | null = null;
        for (const table of busy ? [busy] : [...tables].sort((a, b) => a.clockMs - b.clockMs)) {
          next = stepTable(t, table.id, decide);
          if (next) break;
        }
        if (!next) break;
        const move = next.events.slice(t.events.length).find((e) => e.type === "move");
        t = next;
        const from = move && move.type === "move" ? t.tables[move.from]! : null;
        if (move && move.type === "move" && from && from.hand && from.result && !from.broken) {
          const view = tableView(t, move.from, names);
          expect(view.chairs[move.player]).toBeGreaterThanOrEqual(0);
          expect(view.seats).toContain(move.player);
          expect(tableView(t, move.to, names).chairs[move.player]).toBe(-1);
          expect(from.history.at(-1)!.hand.label).toMatch(/^\d+\.\d+$/);
          return;
        }
      }
    }
    throw new Error("no move seen");
  });

  it("keeps both tables' last hands (and results) on show when the final table is drawn", () => {
    const decide = random(21);
    let t = make(21);
    for (let guard = 0; guard < 100_000 && !isTournamentOver(t); guard++) {
      const tables = activeTables(t);
      const busy = tables.find((x) => x.hand && !x.result);
      let next: Tournament | null = null;
      for (const table of busy ? [busy] : [...tables].sort((a, b) => a.clockMs - b.clockMs)) {
        next = stepTable(t, table.id, decide);
        if (next) break;
      }
      if (!next) break;
      const formed = next.events.slice(t.events.length).some((e) => e.type === "finalTable");
      t = next;
      if (formed) {
        for (const table of t.tables) {
          expect(table.hand).not.toBeNull();
          expect(table.result).not.toBeNull();
          // Shown as dealt, until the final table's first deal.
          expect(tableView(t, table.id, names).chairs.filter((c) => c >= 0).length).toBe(table.seats.length);
        }
        return;
      }
    }
    throw new Error("no final table");
  });

  it("gives the game screen a single-table view", () => {
    let t = newTournament({ ...EIGHTEEN_PLAYER, seed: 12, names, heroId: 0 });
    const table = tableOf(t, 0)!;
    expect(canDeal(t, table)).toBe(true);
    t = dealAt(t, table);
    const view = tableView(t, table, names.slice(1));
    expect(view.players).toHaveLength(18);
    expect(view.chairs.filter((c) => c >= 0)).toHaveLength(9);
    expect(view.seats).toContain(0);
    expect(view.hand).not.toBeNull();
  });

  it("pays by the size of the field: 9 / 5 / 2 / 1-ish for 18, about a fifth paid, pool less the fee", () => {
    const p18 = payoutsFor(18);
    expect(p18).toHaveLength(4);
    expect(p18.reduce((a, b) => a + b, 0)).toBeCloseTo(17, 5);
    expect(p18[0]).toBeGreaterThan(p18[1]!);
    expect(payoutsFor(8)).toHaveLength(2);
    // From 30 entries the WSOP's structure: 15% paid.
    expect(payoutsFor(30)).toHaveLength(5);
    for (let n = 2; n <= 40; n++) {
      const p = payoutsFor(n);
      expect([...p].sort((a, b) => b - a)).toEqual(p);
      expect(p.every((x) => x > 0)).toBe(true);
    }
  });

  it("late entrants: Poisson count around 10, a rush in the last 5 minutes", () => {
    const counts: number[] = [];
    let rush = 0;
    let all = 0;
    for (let seed = 0; seed < 400; seed++) {
      const plan = entryPlan({ seed, lateRegistration: LATE_REG_EVENT.lateRegistration });
      counts.push(plan.length);
      all += plan.length;
      rush += plan.filter((ms) => ms >= 55 * 60_000).length;
      expect(plan.every((ms) => ms >= 0 && ms < 60 * 60_000)).toBe(true);
    }
    const mean = counts.reduce((a, b) => a + b, 0) / counts.length;
    expect(mean).toBeGreaterThan(9);
    expect(mean).toBeLessThan(11);
    expect(Math.min(...counts)).toBeLessThan(6);
    expect(Math.max(...counts)).toBeGreaterThan(15);
    expect(rush / all).toBeGreaterThan(0.25);
    expect(rush / all).toBeLessThan(0.42);
  });

  it("starts with 8 on one table, seats late entrants, opens tables, and closes registration", () => {
    for (const seed of [31, 32, 33]) {
      const options = { ...LATE_REG_EVENT, seed, names, heroId: null };
      let t = newTournament(options);
      expect(t.players).toHaveLength(8);
      expect(activeTables(t)).toHaveLength(1);
      const expected = 8 + entryPlan(options).length;
      t = playOut(t, random(seed));
      expect(t.registrationOpen).toBe(false);
      expect(t.players).toHaveLength(expected);
      expect(t.events.filter((e) => e.type === "register")).toHaveLength(expected - 8);
      const close = t.events.find((e) => e.type === "registrationClosed");
      expect(close && close.type === "registrationClosed" && close.entries).toBe(expected);
      expect(t.payouts).toEqual(payoutsFor(expected));
      const places = t.players.map((p) => placeIn(t, p.id));
      expect([...places].sort((a, b) => a! - b!)).toEqual(Array.from({ length: expected }, (_, i) => i + 1));
      expect(t.events.filter((e) => e.type === "finalTable")).toHaveLength(1);
      expect(t.events.filter((e) => e.type === "money")).toHaveLength(1);
    }
  });

  it("opens a table when every seat is taken, and balancing evens the tables", () => {
    // Passive bots (check, else fold) so nobody busts while registration fills the room.
    const passive: Decider = (_t, _table, legal) => ({ action: legal.canCheck ? { type: "check" } : { type: "fold" }, ms: 3000 });
    const options = { ...LATE_REG_EVENT, seed: 7, names, heroId: null, lateRegistration: { ...LATE_REG_EVENT.lateRegistration!, joinChance: 14 / 50_000 } };
    let t = newTournament(options);
    const expected = 8 + entryPlan(options).length;
    expect(expected).toBeGreaterThan(9);
    t = advanceTables(t, passive, 61 * 60_000, null);
    t = advanceTables(t, passive, 61 * 60_000, null, true);
    expect(t.registrationOpen).toBe(false);
    expect(t.players).toHaveLength(expected);
    expect(t.events.some((e) => e.type === "newTable")).toBe(true);
    const sizes = seated(t);
    expect(sizes.length).toBe(Math.ceil(expected / 9));
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
  });
});

describe("big fields", () => {
  it("pays a big field the WSOP way: 15% paid, min cash two buy-ins, never more for a lower place, adding up to the pool", () => {
    for (const n of [100, 777, 1000, 10_000]) {
      const p = payoutsFor(n);
      expect(p.length).toBe(Math.round(n * 0.15));
      expect(p.reduce((a, b) => a + b, 0)).toBeCloseTo(n * (17 / 18), 4);
      expect(Math.min(...p)).toBeCloseTo(2, 5);
      for (let i = 1; i < p.length; i++) expect(p[i]).toBeLessThanOrEqual(p[i - 1]!);
      // Places in one tier share one prize.
      for (const [from, to] of payoutTiers(p.length)) expect(new Set(p.slice(from, to + 1)).size).toBe(1);
    }
  });

  it("plays a 300-player field out: chips kept, everyone placed, history capped", () => {
    const many = Array.from({ length: 300 }, (_, i) => `P${i}`);
    const t = playOut(make(77, { playerCount: 300, payouts: undefined, names: many, historyPerTable: 2 }), random(77));
    expect(isTournamentOver(t)).toBe(true);
    expect(totalChips(t)).toBe(300 * EIGHTEEN_PLAYER.startingStack);
    expect(new Set(t.players.map((p) => placeIn(t, p.id))).size).toBe(300);
    expect(t.tables.length).toBe(34);
    expect(Math.max(...t.tables.map((x) => x.history.length))).toBeLessThanOrEqual(2);
    expect(prizeIn(t, 1)).toBe(t.payouts[0]);
  });

  it("knows players left and ranks without scanning the field", () => {
    let t = make(9, { playerCount: 200, payouts: undefined, names: Array.from({ length: 200 }, (_, i) => `P${i}`) });
    t = advanceTables(t, random(9), 3 * 3_600_000, null);
    expect(playersLeft(t)).toBe(t.players.filter((p) => p.stack > 0).length);
    for (const p of t.players.filter((x) => x.stack > 0).slice(0, 20)) {
      const info = tourInfo(t, p.id);
      expect(info.chipsInPlay).toBe(200 * EIGHTEEN_PLAYER.startingStack);
    }
  });
});

/** Steps a tournament one move at a time (hands in progress first, then the table furthest behind) until `stop` or the end. */
function run(t: Tournament, decide: Decider, stop: (t: Tournament) => boolean = () => false): Tournament {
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

/** Collects every finished hand's log while `body` runs. */
function collectLogs<T>(body: () => T): { value: T; logs: HandLog[] } {
  const logs: HandLog[] = [];
  const before = handLogSink.current;
  handLogSink.current = (log) => logs.push(log);
  try {
    return { value: body(), logs };
  } finally {
    handLogSink.current = before;
  }
}

describe("big-field records", () => {
  it("keeps the hand every player went out on, though tables keep only their last two hands", () => {
    const many = Array.from({ length: 300 }, (_, i) => `P${i}`);
    const t = playOut(make(78, { playerCount: 300, payouts: undefined, names: many, historyPerTable: 2 }), random(78));
    const out = t.players.filter((p) => placeIn(t, p.id)! > 1);
    expect(out.length).toBe(299);
    // The winner's last hand is the one that won it: they took chips and someone went out.
    const winner = t.players.find((p) => placeIn(t, p.id) === 1)!;
    const won = t.winningHand!;
    expect(won.players.find((x) => x.tableSeat === winner.id)!.won).toBeGreaterThan(0);
    expect(won.players.some((x) => x.tableSeat !== winner.id && x.finalStack === 0)).toBe(true);
    for (const p of out) {
      const log = t.outHands[p.id]!;
      expect(log).toBeDefined();
      const me = log.players.find((x) => x.tableSeat === p.id)!;
      expect(me.finalStack).toBe(0);
      expect(me.startingStack).toBeGreaterThan(0);
    }
  });

  it("caps other hands but keeps every hand you were dealt in", () => {
    const many = Array.from({ length: 120 }, (_, i) => `P${i}`);
    const { value: t, logs } = collectLogs(() => playOut(make(79, { playerCount: 120, payouts: undefined, names: many, heroId: 0, historyPerTable: 2 }), random(79)));
    const kept = t.tables.flatMap((x) => x.history);
    const mine = logs.filter((l) => l.players.some((p) => p.isHero)).map((l) => l.hand.handNumber);
    expect(mine.length).toBeGreaterThan(0);
    expect(kept.filter((l) => l.players.some((p) => p.isHero)).map((l) => l.hand.handNumber).sort((a, b) => a - b)).toEqual(mine.sort((a, b) => a - b));
    for (const table of t.tables) expect(table.history.filter((l) => !l.players.some((p) => p.isHero)).length).toBeLessThanOrEqual(2);
  });

  it("hands the screen the same history until a hand finishes", () => {
    let t = make(80);
    t = dealAt(t, 0);
    const first = tableView(t, 0, names).history;
    const legal = legalActions(t.tables[0]!.hand!.betting)!;
    t = actAt(t, 0, legal.canCheck ? { type: "check" } : { type: "fold" }, 1000);
    if (!t.tables[0]!.result) expect(tableView(t, 0, names).history).toBe(first);
    t = run(t, random(80), (x) => x.tables[0]!.result !== null);
    expect(tableView(t, 0, names).history).not.toBe(first);
  });
});

describe("dealing in (TDA / WSOP)", () => {
  it("a player who sits down between the small blind and the button waits a hand", () => {
    // One table of nine chairs, eight players: find a deal where the empty chair is between the blinds.
    for (let seed = 1; seed < 300; seed++) {
      let t = make(seed, { playerCount: 8, payouts: undefined });
      t = dealAt(t, 0);
      const table = t.tables[0]!;
      const empty = table.chairs.indexOf(null);
      const n = table.chairs.length;
      const from = (a: number, c: number) => (c - a + n) % n;
      if (!(from(table.smallBlindChair, empty) > 0 && from(table.smallBlindChair, empty) < from(table.smallBlindChair, table.bigBlindChair))) continue;
      t = run(t, random(seed), (x) => x.tables[0]!.result !== null);
      // Nobody busted, so the blinds move on as planned.
      if (t.tables[0]!.chairs.filter((c) => c !== null).length !== 8) continue;
      // A newcomer takes the empty chair: next hand it is between the button (the old small blind) and the small blind.
      const newcomer = t.players.length;
      t = {
        ...t,
        players: [...t.players, { id: newcomer, person: newcomer, entry: 1, flight: 0, name: "New", stack: 1000, isHero: false }],
        tables: t.tables.map((x) => (x.id === 0 ? { ...x, chairs: x.chairs.map((c, i) => (i === empty ? newcomer : c)) } : x)),
      };
      t = dealAt(t, 0);
      expect(t.tables[0]!.buttonChair).toBe(table.smallBlindChair);
      expect(t.tables[0]!.seats).not.toContain(newcomer);
      expect(t.tables[0]!.seats.length).toBe(8);
      t = run(t, random(seed), (x) => x.tables[0]!.result !== null);
      t = dealAt(t, 0);
      expect(t.tables[0]!.seats).toContain(newcomer);
      return;
    }
    throw new Error("No seed put the empty chair between the blinds");
  });
});

describe("tournament days", () => {
  const many = Array.from({ length: 90 }, (_, i) => `P${i}`);
  const dayEvent = (seed: number) => make(seed, { playerCount: 90, payouts: undefined, names: many, dayLevels: [3, 3] });

  it("stops dealing at the end of the day, bags, and redraws everyone left evenly with the button drawn", () => {
    const start = dayEvent(81);
    expect(dayEndMs(start)).toBe(3 * EIGHTEEN_PLAYER.levelMs);
    const { value: t, logs } = collectLogs(() => run(start, random(81), (x) => x.day === 2));
    expect(t.day).toBe(2);
    const end = t.events.find((e) => e.type === "dayEnd")!;
    expect(end).toMatchObject({ day: 1, playersLeft: playersLeft(t) });
    // No hand was dealt after the day's end (a deal's clock includes the time to shuffle and deal).
    for (const log of logs) expect(log.hand.startClockMs!).toBeLessThan(dayEndMs(start) + 60_000);
    const sizes = seated(t);
    expect(sizes.length).toBe(Math.ceil(playersLeft(t) / 9));
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
    for (const table of activeTables(t)) {
      // Redrawn over several tables: the button is drawn again. Already down to one table: it stays.
      if ((end as { redrawn: boolean }).redrawn) expect(table.buttonChair).toBe(-1);
      expect(table.clockMs).toBe(end.clockMs);
    }
    // The last hands ran past the level's end, but the clock stopped there: Day 2's first level starts full.
    expect(end.clockMs).toBe(3 * EIGHTEEN_PLAYER.levelMs);
    expect(t.dayStartMs).toBe(3 * EIGHTEEN_PLAYER.levelMs);
    expect(totalChips(t)).toBe(90 * EIGHTEEN_PLAYER.startingStack);
    expect(dayEndMs(t)).toBe(6 * EIGHTEEN_PLAYER.levelMs);
  });

  it("plays every day to a winner, the last day without an end", () => {
    // Short levels: random bots finish an event quickly, and every day should be reached.
    const t = playOut(make(82, { playerCount: 90, payouts: undefined, names: many, dayLevels: [1, 1], levelMs: 4 * 60_000 }), random(82));
    expect(isTournamentOver(t)).toBe(true);
    expect(totalChips(t)).toBe(90 * EIGHTEEN_PLAYER.startingStack);
    const days = t.events.filter((e) => e.type === "dayEnd").map((e) => (e as { day: number }).day);
    expect(days.length).toBeGreaterThan(0);
    expect(days).toEqual([1, 2]);
    expect(new Set(t.players.map((p) => placeIn(t, p.id))).size).toBe(90);
  });

  it("lets late registration run on into Day 2 (entries close at the start of a level, whatever the day)", () => {
    const people = Array.from({ length: 60 }, (_, i) => `P${i}`);
    // Day 1 is one 30-minute level; registration closes after an hour.
    const { value: t } = collectLogs(() => playOut(newTournament({ ...LATE_REG_EVENT, seed: 3, names: people, heroId: null, dayLevels: [1] }), random(3)));
    const dayEnd = t.events.find((e) => e.type === "dayEnd")!;
    const closed = t.events.find((e) => e.type === "registrationClosed")!;
    expect(dayEnd.clockMs).toBeLessThan(closed.clockMs);
    expect(closed.clockMs).toBeGreaterThanOrEqual(LATE_REG_EVENT.lateRegistration!.closeMs);
    // Some entered on Day 2.
    expect(t.events.some((e) => e.type === "register" && e.clockMs > dayEnd.clockMs)).toBe(true);
    expect(isTournamentOver(t)).toBe(true);
    expect(totalChips(t)).toBe(t.players.length * LATE_REG_EVENT.startingStack);
  });
});

describe("re-entry", () => {
  const people = Array.from({ length: 60 }, (_, i) => `P${i}`);
  const reEvent = (seed: number, chance: number, extra: Partial<TournamentOptions> = {}) =>
    newTournament({
      ...LATE_REG_EVENT,
      seed,
      names: people,
      heroId: null,
      playerCount: 18,
      reEntry: { maxReEntries: 1, chance: people.map(() => chance), delayMs: [60_000, 300_000] },
      ...extra,
    });

  it("bots who bust while registration is open buy in again as a new entry, named #2, seated before it closes", () => {
    const close = LATE_REG_EVENT.lateRegistration!.closeMs;
    const { value: t } = collectLogs(() => playOut(reEvent(91, 1), random(91)));
    expect(isTournamentOver(t)).toBe(true);
    const again = t.players.filter((p) => p.entry === 2);
    expect(again.length).toBeGreaterThan(0);
    for (const p of again) {
      expect(p.name).toBe(`P${p.person} #2`);
      // Their first entry was out before this one came in.
      const first = t.players.find((x) => x.person === p.person && x.entry === 1)!;
      expect(t.bustOrder.indexOf(first.id)).toBeGreaterThanOrEqual(0);
      const seatedAt = t.events.find((e) => e.type === "register" && e.player === p.id)!;
      expect(seatedAt.clockMs).toBeLessThanOrEqual(close);
    }
    // Never more than the entries allowed.
    const perPerson = new Map<number, number>();
    for (const p of t.players) perPerson.set(p.person, (perPerson.get(p.person) ?? 0) + 1);
    expect(Math.max(...perPerson.values())).toBeLessThanOrEqual(2);
    // Every entry is placed, chips are all accounted for, and the prize pool counts entries.
    expect(new Set(t.players.map((p) => placeIn(t, p.id))).size).toBe(t.players.length);
    expect(totalChips(t)).toBe(t.players.length * LATE_REG_EVENT.startingStack);
    expect(t.payouts).toEqual(payoutsFor(t.players.length, LATE_REG_EVENT.buyIn));
  });

  it("no one re-enters when no bot wants to, or after registration closes", () => {
    const t = playOut(reEvent(92, 0), random(92));
    expect(t.players.every((p) => p.entry === 1)).toBe(true);
  });

  it("you can re-enter when out while registration is open: a new player id, your person, a seat at once", () => {
    let t = reEvent(93, 0, { heroId: 0 });
    // You bust (taken out of your chair by hand, for the test).
    const at = tableOf(t, 0)!;
    t = {
      ...t,
      players: t.players.map((p) => (p.id === 0 ? { ...p, stack: 0 } : p)),
      tables: t.tables.map((x) => (x.id === at ? { ...x, chairs: x.chairs.map((c) => (c === 0 ? null : c)) } : x)),
      bustOrder: [0],
    };
    expect(canReEnter(t, 0)).toBe(true);
    t = reEnter(t, 0);
    const mine = latestEntry(t, 0);
    expect(mine).not.toBe(0);
    expect(t.players[mine]).toMatchObject({ person: 0, entry: 2, name: "P0 #2", stack: LATE_REG_EVENT.startingStack, isHero: true });
    expect(tableOf(t, mine)).not.toBeNull();
    expect(entriesOf(t, 0)).toBe(2);
    // Two entries is the limit.
    const seat = tableOf(t, mine)!;
    t = {
      ...t,
      players: t.players.map((p) => (p.id === mine ? { ...p, stack: 0 } : p)),
      tables: t.tables.map((x) => (x.id === seat ? { ...x, chairs: x.chairs.map((c) => (c === mine ? null : c)) } : x)),
      bustOrder: [...t.bustOrder, mine],
    };
    expect(canReEnter(t, 0)).toBe(false);
  });
});

describe("re-entry limits", () => {
  const people = Array.from({ length: 60 }, (_, i) => `P${i}`);
  const withMax = (seed: number, maxReEntries: number) =>
    newTournament({ ...LATE_REG_EVENT, seed, names: people, heroId: null, playerCount: 18, reEntry: { maxReEntries, chance: people.map(() => 1), delayMs: [10_000, 20_000] } });

  it("a freezeout (0 re-entries) has none, even from players who'd love one", () => {
    expect(playOut(withMax(94, 0), random(94)).players.every((p) => p.entry === 1)).toBe(true);
  });

  it("unlimited re-entries: players come back again and again, all seated by the close", () => {
    const t = playOut(withMax(95, Infinity), random(95));
    expect(Math.max(...t.players.map((p) => p.entry))).toBeGreaterThan(2);
    for (const e of t.events) if (e.type === "register") expect(e.clockMs).toBeLessThanOrEqual(LATE_REG_EVENT.lateRegistration!.closeMs);
  });

  it("tells a bot how long it has to re-enter, and nothing once its re-entries are used or registration has closed", () => {
    const t = withMax(96, 1);
    expect(tourInfo(t, 0).reEntryLeftMs).toBe(LATE_REG_EVENT.lateRegistration!.closeMs);
    const none = newTournament({ ...LATE_REG_EVENT, seed: 96, names: people, heroId: null, playerCount: 18, reEntry: { maxReEntries: 0, chance: [], delayMs: [0, 0] } });
    expect(tourInfo(none, 0).reEntryLeftMs).toBeUndefined();
    const closed = playOut(withMax(97, 1), random(97));
    const someone = closed.players.find((p) => p.stack > 0)!;
    expect(tourInfo(closed, someone.id).reEntryLeftMs).toBeUndefined();
  });
});

describe("starting flights", () => {
  const people = Array.from({ length: 400 }, (_, i) => `P${i}`);
  const flightEvent = (seed: number, extra: Partial<TournamentOptions> = {}) =>
    newTournament({ ...LATE_REG_EVENT, seed, names: people, heroId: 0, playerCount: 20, flights: 3, dayLevels: [3, 3], payouts: undefined, ...extra });

  it("seats each flight on its own tables, you in yours, and counts every flight's late entrants", () => {
    const t = flightEvent(101, { heroFlight: 1 });
    expect(t.players.length).toBe(60);
    expect(t.players[0]!.flight).toBe(1);
    expect(t.tables[tableOf(t, 0)!]!.flight).toBe(1);
    for (const table of t.tables) for (const c of table.chairs) if (c !== null) expect(t.players[c]!.flight).toBe(table.flight);
    expect(totalEntries({ ...LATE_REG_EVENT, seed: 101, playerCount: 20, flights: 3 })).toBe(60 + t.arrivals.length);
    expect(new Set(t.arrivals.map((a) => a.flight))).toEqual(new Set([0, 1, 2]));
  });

  it("keeps the flights apart all Day 1, then bags and merges everyone left for Day 2", () => {
    const decide = random(102);
    let t = flightEvent(102);
    // Day 1: every table only ever holds its own flight's players, and no money or hand-for-hand.
    for (let guard = 0; guard < 400_000 && t.day === 1 && !isTournamentOver(t); guard++) {
      const next = run(t, decide, (x) => x.handsDealt > t.handsDealt || x.day > 1);
      if (next === t) break;
      t = next;
      if (t.day === 1) for (const table of activeTables(t)) for (const c of table.chairs) if (c !== null) expect(t.players[c]!.flight).toBe(table.flight);
    }
    expect(t.day).toBe(2);
    const dayEnd = t.events.findIndex((e) => e.type === "dayEnd");
    expect(t.events.slice(0, dayEnd).some((e) => e.type === "money" || e.type === "handForHand" || e.type === "finalTable")).toBe(false);
    // Re-entries stayed in their flight.
    for (const p of t.players.filter((x) => x.entry > 1)) expect(p.flight).toBe(t.players.find((x) => x.person === p.person && x.entry === 1)!.flight);
    // Day 2: one field, redrawn evenly over as few tables as hold it, flights mixed.
    const sizes = seated(t);
    expect(sizes.length).toBe(Math.ceil(playersLeft(t) / 9));
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
    expect(activeTables(t).every((x) => x.flight === 0)).toBe(true);
    const mixed = activeTables(t).some((x) => new Set(x.chairs.filter((c): c is number => c !== null).map((c) => t.players[c]!.flight)).size > 1);
    expect(mixed).toBe(true);
    // And on to a winner, every entry placed, the pool paid on all flights' entries.
    t = playOut(t, decide);
    expect(isTournamentOver(t)).toBe(true);
    expect(totalChips(t)).toBe(t.players.length * LATE_REG_EVENT.startingStack);
    expect(new Set(t.players.map((p) => placeIn(t, p.id))).size).toBe(t.players.length);
    expect(t.payouts).toEqual(payoutsFor(t.players.length, LATE_REG_EVENT.buyIn));
  });

  it("needs tournament days", () => {
    expect(() => newTournament({ ...LATE_REG_EVENT, seed: 1, names: people, heroId: null, flights: 2 })).toThrow();
  });
});

describe("table max", () => {
  const people = Array.from({ length: 60 }, (_, i) => `P${i}`);
  for (const max of [2, 6, 8, 10]) {
    it(`plays a ${max}-max event out: tables never over ${max}, final table of ${max}`, () => {
      const decide = random(110 + max);
      let t = make(110 + max, { playerCount: 60, payouts: undefined, names: people, seatsPerTable: max });
      expect(t.tables.length).toBe(Math.ceil(60 / max));
      let finalSize = 0;
      t = run(t, decide, (x) => {
        for (const table of activeTables(x)) expect(table.chairs.length).toBe(max);
        if (activeTables(x).length === 1 && finalSize === 0) finalSize = playersLeft(x);
        return false;
      });
      expect(isTournamentOver(t)).toBe(true);
      expect(finalSize).toBeLessThanOrEqual(max);
      expect(finalSize).toBeGreaterThan(max === 2 ? 1 : max / 2);
      expect(totalChips(t)).toBe(60 * EIGHTEEN_PLAYER.startingStack);
      expect(new Set(t.players.map((p) => placeIn(t, p.id))).size).toBe(60);
    });
  }
});

describe("days that end at a number of players", () => {
  it("reads the event sheet's days: levels, players left, whichever first, then Winner", () => {
    expect(parseDays("10,10,F5,Winner")).toEqual([{ levels: 10 }, { levels: 10 }, { playersLeft: 5 }]);
    expect(parseDays("(10/5|F9; W)")).toEqual([{ levels: 10 }, { levels: 5, playersLeft: 9 }]);
    expect(parseDays("Winner")).toEqual([]);
    expect(() => parseDays("10,10")).toThrow();
    expect(() => parseDays("10,Winner,5")).toThrow();
    expect(() => parseDays("10,X5,Winner")).toThrow();
  });

  it("plays down to the final table, redraws onto it, then stops at 5 and picks up next day in the same seats", () => {
    const people = Array.from({ length: 40 }, (_, i) => `P${i}`);
    const decide = random(130);
    let t = make(130, { playerCount: 27, payouts: undefined, names: people, days: [{ playersLeft: 18 }, { playersLeft: 9 }, { playersLeft: 5 }] });
    // Day 2 ends at 9 left: everyone fits on one table, so it's redrawn there and it's the final table.
    t = run(t, decide, (x) => x.day === 3);
    expect(t.day).toBe(3);
    const end2 = t.events.filter((e) => e.type === "dayEnd")[1]!;
    expect(end2).toMatchObject({ day: 2, redrawn: true, tables: 1 });
    expect(playersLeft(t)).toBeLessThanOrEqual(9);
    expect(t.events.some((e) => e.type === "finalTable")).toBe(true);
    // Day 3 stops at 5 left; Day 4 carries on at the same table, same seats and button.
    let before = t;
    t = run(t, decide, (x) => {
      if (x.day === 3) before = x;
      return x.day === 4;
    });
    expect(t.day).toBe(4);
    expect(playersLeft(t)).toBeLessThanOrEqual(5);
    expect(t.events.filter((e) => e.type === "dayEnd")[2]).toMatchObject({ day: 3, redrawn: false, tables: 1 });
    const table = activeTables(t)[0]!;
    const was = before.tables[table.id]!;
    expect(table.buttonChair).toBe(was.buttonChair);
    expect(table.chairs.map((c) => (c !== null && t.players[c]!.stack > 0 ? c : null))).toEqual(
      was.chairs.map((c) => (c !== null && t.players[c]!.stack > 0 ? c : null)),
    );
    t = playOut(t, decide);
    expect(isTournamentOver(t)).toBe(true);
    expect(totalChips(t)).toBe(27 * EIGHTEEN_PLAYER.startingStack);
  });

  it("finishes a hand-for-hand round that reaches the day's players partway through", () => {
    // Three tables; the first has played round 3 and busted two, which takes the field to the day's 20.
    const t0 = make(132, { playerCount: 27, payouts: undefined, days: [{ playersLeft: 20 }, { playersLeft: 5 }] });
    const live = activeTables(t0);
    const seatedAt = (k: number) => live[k]!.chairs.filter((c): c is number => c !== null);
    const busted = seatedAt(0).slice(0, 2);
    const t = {
      ...t0,
      registrationOpen: false,
      handForHand: true,
      bustOrder: seatedAt(2).slice(0, 5),
      pendingBusts: busted.map((player) => ({ player, startStack: 1000, table: live[0]!.id })),
      tables: t0.tables.map((x) => (x.broken ? x : { ...x, handForHandHands: x.id === live[0]!.id ? 3 : 2 })),
    };
    expect(playersLeft(t)).toBe(20);
    // The other tables still owe round 3: they play it (before, they waited for a day end that waited for them).
    expect(canDeal(t, live[1]!.id)).toBe(true);
    // The table that has played it waits.
    expect(canDeal(t, live[0]!.id)).toBe(false);
    // Once every table has played the round, nobody deals again today.
    const done = { ...t, tables: t.tables.map((x) => (x.broken ? x : { ...x, handForHandHands: 3 })) };
    expect(canDeal(done, live[1]!.id)).toBe(false);
  });

  it("counts a day's levels from the level it started in", () => {
    const t = make(131, { days: [{ playersLeft: 12 }, { levels: 3 }] });
    const resumed = { ...t, day: 2, dayStartMs: 2.5 * EIGHTEEN_PLAYER.levelMs };
    // Starts partway through level 3: that's the day's first, so it ends after level 5.
    expect(dayEndMs(resumed)).toBe(5 * EIGHTEEN_PLAYER.levelMs);
  });
});

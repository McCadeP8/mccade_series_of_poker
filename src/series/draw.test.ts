import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { readLibrary } from "../events/library";
import { createRng } from "../engine/rng";
import { createPlayers } from "../players/createPlayer";
import { decodePool, encodePool } from "../players/pool";
import { advanceEvent, seriesTimeOf, timesOf } from "./world";
import { newWorld } from "./store";
import { isFree } from "./draw";
import { planStretch, finishStretch } from "./drive";
import { addCounts, countsFromLogs } from "../bots/skillStats";
import { handLogSink } from "../game/tournament";
import type { HandLog } from "../engine/handLog";

const library = readLibrary(readFileSync("data/events/events.csv", "utf8"), readFileSync("data/events/structures.csv", "utf8"));
const pool = decodePool(JSON.parse(JSON.stringify(encodePool(createPlayers(6000, createRng(42))))));
const ctx = { pool, byId: new Map(pool.map((p) => [p.id, p])) };
const two = library.events.find((e) => e.number === 2)!;
const four = library.events.find((e) => e.number === 4)!;
const HOUR = 3_600_000;

describe("drawing players as they come free", () => {
  const w0 = newWorld([two, four], pool, 0, 99, (n) => n);
  const t2 = timesOf(two, 0)!;
  const first = planStretch(w0, two, t2.from + HOUR, HOUR, ctx)!;

  it("draws each starting player when their event starts, once, and books them into it", () => {
    const field = first.world.fields[2]!;
    const ids = field.filter((id) => id > 0);
    expect(ids.length).toBeGreaterThan(100);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(first.world.busy?.[id]).toBe(2);
    // Their names are on their entries.
    for (const p of first.tour.players) if (!p.isHero && field[p.person - 1]) expect(first.tour.options.names[p.person]).toBeTruthy();
  });

  it("frees a player when they're out for good, from the time they busted", () => {
    // Six hours of Day 1, an hour at a time, as the series plays it.
    let s = first;
    let tour = advanceEvent(s.tour, s.times, s.goal, s.init, s.banks, createRng(s.seed));
    let w1 = finishStretch(s.world, two, tour, s.banks);
    for (let h = 2; h <= 6; h++) {
      s = planStretch(w1, two, t2.from + h * HOUR, HOUR, ctx)!;
      tour = advanceEvent(s.tour, s.times, s.goal, s.init, s.banks, createRng(s.seed));
      w1 = finishStretch(s.world, two, tour, s.banks);
    }
    const field = w1.fields[2]!;
    const booked = new Set(tour.arrivals.map((a) => a.person));
    let freed = 0;
    for (const p of tour.players) {
      const id = field[p.person - 1];
      if (!id || p.isHero) continue;
      const alive = tour.players.some((q) => q.person === p.person && q.stack > 0);
      if (alive || booked.has(p.person)) expect(w1.busy?.[id]).toBe(2);
      else {
        expect(w1.busy?.[id]).toBeUndefined();
        expect(w1.freeAt?.[id]).toBeLessThanOrEqual(seriesTimeOf(tour, s.times));
        freed++;
      }
    }
    expect(freed).toBeGreaterThan(0);
    // Everyone out has the hand they went out on, though a background event keeps only your hand logs.
    expect(tour.bustOrder.length).toBeGreaterThan(0);
    for (const id of tour.bustOrder) expect(tour.outAt?.[id]?.label).toMatch(/^\d+\.\d+$/);

    // Nobody still in #2 (or booked into it) can be drawn for an event running at the same time.
    const t4 = timesOf(four, 0)!;
    const next = planStretch({ ...w1, clock: t4.from + HOUR }, four, t4.from + HOUR, HOUR, ctx)!;
    const in4 = next.world.fields[4]!.filter((id) => id > 0);
    expect(in4.length).toBeGreaterThan(0);
    for (const id of in4) {
      expect(w1.busy?.[id]).toBeUndefined();
      expect(next.world.busy?.[id]).toBe(4);
    }
  });

  it("counts hands, VPIP and PFR from hands that keep no log, small enough to keep", () => {
    const logs: HandLog[] = [];
    handLogSink.current = (log) => logs.push(log);
    let tour;
    const began = performance.now();
    try {
      tour = advanceEvent(first.tour, first.times, first.goal, first.init, first.banks.slice(), createRng(first.seed));
    } finally {
      handLogSink.current = null;
    }
    const played = performance.now() - began;
    const t0 = performance.now();
    const counts = countsFromLogs(logs, (id) => tour.players[id]?.person ?? id);
    const counting = performance.now() - t0;
    // Counting is a small part of playing the hands.
    expect(counting).toBeLessThan(played * 0.25);
    const dealt = logs.reduce((n, l) => n + l.players.length, 0);
    const rows = Object.values(counts);
    expect(rows.reduce((n, c) => n + c[0]!, 0)).toBe(dealt);
    for (const [hands, vc, vt, pc, pt] of rows) {
      expect(vt).toBeLessThanOrEqual(vc!);
      expect(pt).toBeLessThanOrEqual(pc!);
      expect(vc).toBeLessThanOrEqual(hands!);
    }
    // Added up across stretches.
    const twice = addCounts(counts, counts);
    const [someone] = Object.keys(counts);
    expect(twice[Number(someone)]).toEqual(counts[Number(someone)]!.map((x) => x * 2));
  });

  it("only counts a player free once they're out of every event and their time has come", () => {
    const w = { busy: { 7: 2 }, freeAt: { 8: 1000 } };
    expect(isFree(w, 7, 5000)).toBe(false);
    expect(isFree(w, 8, 999)).toBe(false);
    expect(isFree(w, 8, 1000)).toBe(true);
    expect(isFree(w, 9, 0)).toBe(true);
  });
});

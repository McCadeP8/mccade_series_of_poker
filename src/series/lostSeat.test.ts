import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { readLibrary } from "../events/library";
import { createRng } from "../engine/rng";
import { createPlayers } from "../players/createPlayer";
import { isTournamentOver, latestEntry, registerLate } from "../game/tournament";
import { releaseLostSeats, type World } from "./store";
import { advanceEvent, eventSeed, fieldInit, HERO, planFields, startEvent, timesOf } from "./world";

const library = readLibrary(readFileSync("data/events/events.csv", "utf8"), readFileSync("data/events/structures.csv", "utf8"));
const pool = createPlayers(6000, createRng(42));
const byId = new Map(pool.map((p) => [p.id, p]));
const small = library.events.find((e) => e.number === 41)!;

describe("a seat with no table to go back to", () => {
  it("goes back to the background, except the event you really are in", () => {
    const w: World = {
      version: 1,
      season: 0,
      clock: 0,
      fields: {},
      events: { 1: { number: 1, seed: 1, heroAlive: true }, 2: { number: 2, seed: 1, heroAlive: true }, 3: { number: 3, seed: 1 } },
    };
    const out = releaseLostSeats(w, 2);
    expect(out.events[1]).toMatchObject({ heroAlive: false, hero: {} });
    expect(out.events[2]!.heroAlive).toBe(true);
    expect(out.events[3]).toBe(w.events[3]);
    expect(releaseLostSeats(out, 2)).toBe(out);
  });

  it("folds until it's out, and the event never waits on it (over the night's fresh time banks too)", () => {
    // The smallest field (56 entries), so the days play quickly.
    const field = planFields([small], pool, 0, 99).get(small.number)!;
    const times = timesOf(small, 0)!;
    const HOUR = 3_600_000;
    const init = fieldInit(field, byId);
    const banks: number[] = [];
    let t = startEvent(small, eventSeed(99, 0, small.number), "You", field.map((id) => byId.get(id)!));
    // Sit down late on Day 1, so the seat is still there overnight.
    t = advanceEvent(t, times, times.from + 5 * HOUR, init, banks, createRng(1));
    t = registerLate(t, HERO);
    t = advanceEvent(t, times, times.dayStarts[1]! - HOUR, init, banks, createRng(2));
    const me = latestEntry(t, HERO);
    expect(t.day).toBe(2);
    expect(t.players[me]!.stack).toBeGreaterThan(0);
    expect(t.players[me]!.stack).toBeLessThan(small.startingStack);
    t = advanceEvent(t, times, times.to, init, banks, createRng(3));
    expect(t.players[me]!.stack).toBe(0);
    expect(t.bustOrder).toContain(me);
    expect(isTournamentOver(t)).toBe(true);
  }, 120_000);
});

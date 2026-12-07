import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { readLibrary } from "../events/library";
import { createRng } from "../engine/rng";
import { createPlayers } from "../players/createPlayer";
import { canRegister, registerLate, tableOf, latestEntry } from "../game/tournament";
import { decodePool, encodePool } from "../players/pool";
import { advanceEvent, eventSeed, fieldInit, HERO, planFields, startEvent, timesOf } from "./world";

const library = readLibrary(readFileSync("data/events/events.csv", "utf8"), readFileSync("data/events/structures.csv", "utf8"), readFileSync("data/events/heads_up.csv", "utf8"));
const pool = decodePool(JSON.parse(JSON.stringify(encodePool(createPlayers(6000, createRng(42))))));
const byId = new Map(pool.map((p) => [p.id, p]));
const e7 = library.events.find((e) => e.number === 7)!;

describe("#7 heads-up: getting in a little late", () => {
  it("holds one seat in each flight through level 1; taking it starts that match when you sit down", () => {
    const fields = planFields([e7], pool, 0, 99);
    const times = timesOf(e7, 0)!;
    const start = times.flightStarts![0]!;
    const t0 = startEvent(e7, eventSeed(99, 0, 7), "You", fields.get(7)!.map((id) => byId.get(id)!));
    const init = fieldInit(fields.get(7)!, byId);
    // Ten minutes into Day 1A: every other match is under way, but the late seat is still open.
    const t = advanceEvent(t0, times, start + 10 * 60_000, init, [], createRng(1));
    expect(canRegister(t, HERO, 0)).toBe(true);
    const seated = registerLate(t, HERO, 10 * 60_000, 0);
    const table = seated.tables[tableOf(seated, latestEntry(seated, HERO))!]!;
    expect(table.tableHands).toBe(0);
    expect(table.clockMs).toBe(10 * 60_000);
    expect(seated.bracket!.matches[table.match!]!.startMs).toBe(10 * 60_000);
    // Past level 1 nobody came: the seat's match has started and Day 1A is closed (1B still takes entries).
    const later = advanceEvent(t0, times, start + 25 * 60_000, init, [], createRng(1));
    expect(canRegister(later, HERO, 0)).toBe(false);
    expect(canRegister(later, HERO, 1)).toBe(true);
  });
});

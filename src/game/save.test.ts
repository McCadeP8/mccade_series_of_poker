import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createRng } from "../engine/rng";
import { createPlayer } from "../players/createPlayer";
import { eventOptions, readLibrary } from "../events/library";
import { StatTracker, trackFromLog } from "../bots/skillStats";
import { TIME_BANK_MS } from "./clock";
import { runJob, type FieldInit } from "./offscreen";
import { replayHand } from "../engine/handLog";
import { decode, encode, readSave, writeSave, clearSave, type SaveStore } from "./save";
import { newTournament, tableOf, totalEntries, tournamentClock, type Tournament } from "./tournament";

const library = readLibrary(readFileSync("data/events/events.csv", "utf8"), readFileSync("data/events/structures.csv", "utf8"));

function memoryStore(): SaveStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}

describe("save and resume", () => {
  it("tags what JSON can't hold: Infinity, -0, NaN, undefined in arrays, Maps, Sets, typed arrays", () => {
    const value = { a: Infinity, b: -Infinity, c: -0, d: NaN, e: [1, undefined, 3], m: new Map<number | string, unknown>([[1, { x: 2 }], ["k", new Set([4, 5])]]), i: Int32Array.from([7, -1]) };
    const back = decode<typeof value>(encode(value));
    expect(back).toEqual(value);
    expect(Object.is(back.c, -0)).toBe(true);
    expect(back.m).toBeInstanceOf(Map);
    expect((back.m.get("k") as Set<number>).has(5)).toBe(true);
    expect(back.i).toBeInstanceOf(Int32Array);
  });

  it("an Omaha Hi-Lo event saves and reloads mid-way, plays on the same, and its hand logs replay", async () => {
    const event = library.events.find((e) => e.number === 21)!;
    const count = 30;
    const rng = createRng(4);
    const skills = Array.from({ length: count - 1 }, (_, i) => createPlayer(i + 1, rng).skills);
    const options = { ...eventOptions(event), lateRegistration: undefined, reEntry: undefined, playerCount: count, seed: 21, heroId: 0, names: Array.from({ length: count }, (_, i) => `P${i}`) };
    const init: FieldInit = { heroId: 0, field: [null, ...skills.map((s, i) => ({ skills: s, tempoId: i + 1 }))] };
    // Your table 45 minutes on: every other table plays up to it.
    const start = newTournament(options);
    const myTable = tableOf(start, 0)!;
    const ahead = { ...start, tables: start.tables.map((x) => (x.id === myTable ? { ...x, clockMs: 45 * 60_000 } : x)) };
    const before = runJob(init, { kind: "between", tour: ahead, tableId: myTable, banks: Array.from({ length: count }, () => TIME_BANK_MS) }, createRng(3));
    expect(before.logs.length).toBeGreaterThan(20);
    // Every hand logged as PLO8 and replayed from its log to the same result.
    for (const log of before.logs) {
      expect(log.hand.variant).toBe("PLO8");
      expect(log.players.every((p) => p.holeCards.split(" ").length === 4)).toBe(true);
      expect(replayHand(log).result.finalStacks).toEqual(log.players.slice().sort((a, b) => a.seat - b.seat).map((p) => p.finalStack));
    }
    const stats = new StatTracker();
    for (const log of before.logs) trackFromLog(stats, log, (id) => id);

    const store = memoryStore();
    const saved = { tour: before.tour, banks: before.banks };
    expect(await writeSave(saved, store)).toBe(true);
    const back = (await readSave<typeof saved>(store))!;
    expect(encode(back)).toBe(encode(saved));
    expect(back.tour.options.game).toBe("omaha8");
    const mine = tableOf(before.tour, 0)!;
    const later = (t: Tournament) => ({ ...t, tables: t.tables.map((x) => (x.id === mine ? { ...x, clockMs: x.clockMs + 20 * 60_000 } : x)) });
    const a = runJob(init, { kind: "between", tour: later(before.tour), tableId: mine, banks: before.banks }, createRng(5));
    const b = runJob(init, { kind: "between", tour: later(back.tour), tableId: mine, banks: back.banks }, createRng(5));
    expect(a.logs.length).toBeGreaterThan(5);
    expect(encode(b.tour)).toBe(encode(a.tour));
  });

  it("an event saved mid-way reloads identical, and plays on exactly as the original would", async () => {
    const event = library.events.find((e) => e.number === 2)!;
    const base = { ...eventOptions(event), seed: 77, heroId: 0 };
    const count = totalEntries(base);
    const names = Array.from({ length: count + 200 }, (_, i) => `P${i}`);
    const rng = createRng(9);
    const skills = Array.from({ length: count - 1 }, (_, i) => createPlayer(i + 1, rng).skills);
    const options = { ...base, heroEntryMs: 90 * 60_000, names, reEntry: base.reEntry ? { ...base.reEntry, skills: [null, ...skills] } : undefined };
    const init: FieldInit = { heroId: 0, field: [null, ...skills.map((s, i) => ({ skills: s, tempoId: i + 1 }))] };
    const banks = Array.from({ length: count }, () => TIME_BANK_MS);

    // Play an hour and a half in the background: late entrants, re-entries, busts, moves.
    const before = runJob(init, { kind: "wait", tour: newTournament(options), banks }, createRng(3));
    const tour: Tournament = before.tour;
    expect(tournamentClock(tour)).toBeGreaterThan(60 * 60_000);
    expect(tour.players.length).toBeGreaterThan(event.startingStack > 0 ? 100 : 0);
    expect(tour.options.reEntry?.maxReEntries).toBe(1);

    const stats = new StatTracker();
    for (const log of before.logs) trackFromLog(stats, log, (id) => tour.players[id]?.person ?? id);

    const store = memoryStore();
    const saved = { tour, banks: before.banks, stats: stats.stats, counted: new Set(before.logs.map((l) => l.hand.handNumber)), feed: [{ hand: 1, lines: [{ key: "h1", text: "Hand 1" }] }] };
    expect(await writeSave(saved, store)).toBe(true);
    const stored = store.data.values().next().value!;
    expect(stored.startsWith("gz:")).toBe(true);
    const back = (await readSave<typeof saved>(store))!;

    // Identical state.
    expect(back).toEqual(saved);
    expect(encode(back)).toBe(encode(saved));
    expect(back.stats).toBeInstanceOf(Map);

    // And it plays on the same: say your hand took 30 minutes; every other table catches up, from each copy.
    const mine = tableOf(tour, 0)!;
    const later = (t: Tournament) => ({ ...t, tables: t.tables.map((x) => (x.id === mine ? { ...x, clockMs: x.clockMs + 30 * 60_000 } : x)) });
    const a = runJob(init, { kind: "between", tour: later(tour), tableId: mine, banks: before.banks }, createRng(5));
    const b = runJob(init, { kind: "between", tour: later(back.tour), tableId: mine, banks: back.banks }, createRng(5));
    expect(a.logs.length).toBeGreaterThan(100);
    expect(encode(b.tour)).toBe(encode(a.tour));
    expect(b.banks).toEqual(a.banks);

    // Small enough for the browser's storage (about 5 MB).
    expect(stored.length).toBeLessThan(encode(saved).length / 4);
    clearSave(store);
    expect(await readSave(store)).toBeNull();
  }, 60_000);
});

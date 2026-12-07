import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { readLibrary } from "../events/library";
import { createRng } from "../engine/rng";
import { createPlayers } from "../players/createPlayer";
import { canRegister, entriesOf, isTournamentOver, latestEntry, registerLate, tournamentClock } from "../game/tournament";
import { bankrollIn, worldBankrolls, type World } from "./store";
import { decodePool, encodePool } from "../players/pool";
import { advanceEvent, eventSeed, fieldInit, finalSummary, HERO, liveSummary, planFields, seriesTimeOf, startEvent, timesOf } from "./world";

const library = readLibrary(readFileSync("data/events/events.csv", "utf8"), readFileSync("data/events/structures.csv", "utf8"));
// Through the pool's loader, as the game does: that's where starting bankrolls come from.
const pool = decodePool(JSON.parse(JSON.stringify(encodePool(createPlayers(6000, createRng(42))))));
const byId = new Map(pool.map((p) => [p.id, p]));
const two = library.events.find((e) => e.number === 2)!;
const three = library.events.find((e) => e.number === 3)!;
const at = (iso: string) => Date.parse(`${iso}Z`);

describe("the series world", () => {
  const fields = planFields([two, three], pool, 0, 99);

  it("draws each event's field so nobody plays two overlapping events", () => {
    const a = new Set(fields.get(2)!);
    const b = fields.get(3)!;
    // People, not entries: re-entries come on top.
    expect(a.size).toBeGreaterThan(300);
    expect(b.length).toBeGreaterThan(500);
    expect(b.some((id) => a.has(id))).toBe(false);
  });

  it("runs an event day by day on the series clock, then reports its winner and the winning hand", () => {
    const times = timesOf(three, 0)!;
    const seed = eventSeed(99, 0, 3);
    const opponents = fields.get(3)!.map((id) => byId.get(id)!);
    let t = startEvent(three, seed, "You", opponents);
    const init = fieldInit(fields.get(3)!, byId);
    const banks: number[] = [];
    // Before the start, nothing happens.
    t = advanceEvent(t, times, at("2026-05-27T10:00:00"), init, banks, createRng(1));
    expect(tournamentClock(t)).toBe(0);
    // Four hours into Day 1: under way, registration open (it runs through level 9 of 40 minutes).
    t = advanceEvent(t, times, at("2026-05-27T15:00:00"), init, banks, createRng(2));
    const live = liveSummary(t, at("2026-05-27T15:00:00"), times);
    expect(live.day).toBe(1);
    expect(live.level).toBeGreaterThanOrEqual(6);
    expect(Math.abs(seriesTimeOf(t, times) - at("2026-05-27T15:00:00"))).toBeLessThan(30 * 60_000);
    // You could register late, from the schedule (on a copy: here nobody would act for you).
    expect(canRegister(t, HERO)).toBe(true);
    const registered = registerLate(t, HERO);
    expect(canRegister(registered, HERO)).toBe(false);
    expect(entriesOf(registered, HERO)).toBe(1);
    // Day 1 ends overnight after its 15 levels; Day 2 starts May 28 at 11:00 and plays to a winner.
    t = advanceEvent(t, times, at("2026-05-28T10:00:00"), init, banks, createRng(4));
    expect(t.day).toBe(2);
    const overnight = tournamentClock(t);
    t = advanceEvent(t, times, at("2026-05-28T10:59:00"), init, banks, createRng(5));
    expect(tournamentClock(t)).toBe(overnight);
    t = advanceEvent(t, times, at("2026-05-30T06:00:00"), init, banks, createRng(6));
    expect(isTournamentOver(t)).toBe(true);
    const f = finalSummary(t);
    expect(f.entries).toBeGreaterThan(500);
    expect(f.winner).not.toBe("");
    expect(f.winningHand?.cards).toMatch(/\w\w \w\w/);
    expect(f.yours).toHaveLength(0);
    expect(latestEntry(t, HERO)).toBe(-1);
    // The money: every person's payout less their buy-ins. Together they're down the rake; the winner is up the most.
    const money = f.money!;
    const paid = t.payouts.reduce((a, b) => a + b, 0);
    const net = Object.values(money).reduce((a, b) => a + b, 0);
    expect(Math.abs(net - (paid - f.entries * t.options.buyInDollars!))).toBeLessThan(Object.keys(money).length);
    expect(Math.max(...Object.values(money))).toBeGreaterThan(t.payouts[1]!);
    expect(Math.min(...Object.values(money))).toBeGreaterThanOrEqual(-t.options.buyInDollars! * 10);
    // In this world, each person's bankroll moves by their result.
    const world: World = { version: 1, season: 0, clock: 0, fields: { 3: fields.get(3)! }, events: { 3: { number: 3, seed, final: f } } };
    const rolls = worldBankrolls(world, byId);
    const [person, won] = Object.entries(money)[0]!;
    const id = fields.get(3)![Number(person) - 1]!;
    expect(rolls.get(id)).toBe(byId.get(id)!.bankroll! + won);
    expect(bankrollIn(world, byId.get(id)!)).toBe(rolls.get(id));
    const sitOut = pool.find((p) => !fields.get(3)!.includes(p.id))!;
    expect(bankrollIn(world, sitOut)).toBe(sitOut.bankroll);
  }, 300_000);
});

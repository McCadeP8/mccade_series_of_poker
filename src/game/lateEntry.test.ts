import { describe, expect, it } from "vitest";
import { createRng } from "../engine/rng";
import { runJob, type FieldInit } from "./offscreen";
import { latestEntry, LATE_REG_EVENT, newTournament, pendingEntryMs, tableOf, totalEntries, tournamentClock } from "./tournament";
import { createPlayer } from "../players/createPlayer";

const base = { ...LATE_REG_EVENT, seed: 11, heroId: 0 };
const names = Array.from({ length: totalEntries(base) + 5 }, (_, i) => `P${i}`);

describe("registering late", () => {
  it("leaves you out of the starting field and books your arrival", () => {
    const t = newTournament({ ...base, names, heroEntryMs: 20 * 60_000 });
    expect(latestEntry(t, 0)).toBe(-1);
    expect(t.players.length).toBe(LATE_REG_EVENT.playerCount - 1);
    expect(t.players.every((p, i) => p.id === i && p.name === names[p.person])).toBe(true);
    expect(pendingEntryMs(t, 0)).toBe(20 * 60_000);
  });

  it("plays on until you arrive, then seats you with a starting stack", () => {
    const t = newTournament({ ...base, names, heroEntryMs: 20 * 60_000 });
    const rng = createRng(3);
    const field: FieldInit = { heroId: 0, field: names.map((_, i) => (i === 0 ? null : { skills: createPlayer(i, rng).skills, tempoId: i })) };
    const { tour } = runJob(field, { kind: "wait", tour: t, banks: [] }, createRng(5));
    const hero = latestEntry(tour, 0);
    expect(hero).toBeGreaterThanOrEqual(0);
    expect(tour.players[hero]!.isHero).toBe(true);
    expect(tour.players[hero]!.stack).toBe(LATE_REG_EVENT.startingStack);
    expect(tableOf(tour, hero)).not.toBeNull();
    expect(tournamentClock(tour)).toBeGreaterThanOrEqual(20 * 60_000);
    expect(tour.handsDealt).toBeGreaterThan(0);
  });
});

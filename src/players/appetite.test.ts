import { describe, expect, it } from "vitest";
import { createPlayers } from "./createPlayer";
import { createRng } from "../engine/rng";
import { reEntryChance } from "../bots/skilledBot";
import { appetites, chaseAppeal, chaserReEntrySkills, lateRegPull, TIERS, volumeWeight } from "./appetite";

const pool = createPlayers(6000, createRng(42));
const app = appetites(pool);

describe("appetite", () => {
  it("gives the top 100 the chaser's appetite, and the tiers in order", () => {
    const byTier = (t: string) => pool.filter((p) => app.get(p.id)!.tier === t);
    expect(byTier("chaser")).toHaveLength(100);
    expect(byTier("tourPro")).toHaveLength(900);
    expect(byTier("grinder")).toHaveLength(4000);
    expect(byTier("regular")).toHaveLength(1000);
    for (const p of pool) {
      const a = app.get(p.id)!;
      const t = TIERS.find((x) => x.tier === a.tier)!;
      expect(a.events).toBeGreaterThanOrEqual(t.low);
      expect(a.events).toBeLessThanOrEqual(t.high);
    }
  });
  it("picks chasers who are strong and can afford the buy-ins", () => {
    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const chasers = pool.filter((p) => app.get(p.id)!.tier === "chaser");
    expect(avg(chasers.map((p) => p.overall))).toBeGreaterThan(avg(pool.map((p) => p.overall)) + 15);
    expect(avg(chasers.map((p) => p.skills.bankrollShare))).toBeLessThan(avg(pool.map((p) => p.skills.bankrollShare)));
  });
  it("is the same every time for the same pool", () => {
    expect(appetites(pool)).toBe(app);
    expect(appetites([...pool]).get(pool[0]!.id)).toEqual(app.get(pool[0]!.id));
  });
});

describe("the pull of what's left", () => {
  it("falls as a player plays, and never quite to nothing", () => {
    expect(volumeWeight(55, 0)).toBeGreaterThan(volumeWeight(55, 30));
    expect(volumeWeight(55, 30)).toBeGreaterThan(volumeWeight(2, 0));
    expect(volumeWeight(2, 9)).toBeGreaterThan(0);
  });
});

describe("what a pro wants to play", () => {
  const event = (buyInDollars: number, extra: Partial<Parameters<typeof chaseAppeal>[1]> = {}) => ({ buyInDollars, mixedOrNonHoldem: false, championship: false, entries: 1000, ...extra });
  it("leaves casual players and regulars taking events as they come", () => {
    expect(chaseAppeal("casual", event(300, { entries: 9000 }))).toBe(1);
    expect(chaseAppeal("regular", event(50_000, { championship: true }))).toBe(1);
  });
  it("sends chasers to the championships and mixed games, away from the mega-fields", () => {
    const champ = chaseAppeal("chaser", event(10_000, { championship: true, mixedOrNonHoldem: true, entries: 200 }));
    const mega = chaseAppeal("chaser", event(300, { entries: 9000 }));
    const plain = chaseAppeal("chaser", event(1500));
    expect(champ).toBeGreaterThan(plain);
    expect(plain).toBeGreaterThan(mega * 20);
  });
  it("feels it more the higher the tier", () => {
    const mega = event(500, { entries: 12_000 });
    expect(chaseAppeal("chaser", mega)).toBeLessThan(chaseAppeal("tourPro", mega));
    expect(chaseAppeal("tourPro", mega)).toBeLessThan(chaseAppeal("grinder", mega));
  });
});

describe("chasers' habits", () => {
  it("fire again whatever the buy-in", () => {
    const p = pool.find((x) => app.get(x.id)!.tier === "chaser")!;
    expect(reEntryChance(chaserReEntrySkills(p.skills), { buyInDollars: 10_000, freshBigBlinds: 40, entriesUsed: 1 })).toBeGreaterThan(0.85);
  });
  it("lean to late registration; nobody else cares", () => {
    expect(lateRegPull("chaser", 1)).toBeGreaterThan(2 * lateRegPull("chaser", 0));
    expect(lateRegPull("grinder", 0)).toBe(1);
    expect(lateRegPull("casual", 1)).toBe(1);
  });
});

describe("what a season costs", () => {
  it("keeps a strong player who can't afford the pace out of the busy tiers", () => {
    const rich = pool.map((p) => ({ ...p, bankroll: 10_000_000 }));
    const best = [...rich].sort((a, b) => b.overall - a.overall)[0]!;
    const broke = rich.map((p) => (p.id === best.id ? { ...p, bankroll: 20_000 } : p));
    expect(appetites(rich).get(best.id)!.tier).toBe("chaser");
    expect(appetites(broke).get(best.id)!.tier).toBe("regular");
    // Every tier still fills.
    expect([...appetites(broke).values()].filter((a) => a.tier === "chaser")).toHaveLength(100);
  });
});

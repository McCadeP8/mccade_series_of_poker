import { describe, expect, it } from "vitest";
import { SKILL_NAMES, type Skills } from "../bots/botInput";
import { emptyStats, mergeStats, simulateTable } from "../bots/skillStats";
import { effectiveSkills } from "../bots/skilledBot";
import { createRng } from "../engine/rng";
import { createPlayers } from "../players/createPlayer";
import { animalOf, clarity, curveOf, nearestStyle, poolScale, scout, scoutGames, statToSkill, tierOf } from "./scouting";

const pool = createPlayers(3000, createRng(11));
const scale = poolScale(pool);

describe("scouting report", () => {
  it("reads a bot's style skills back from its stats, each range holding the truth most of the time", () => {
    const rng = createRng(4);
    const bots = Array.from({ length: 8 }, () => Object.fromEntries(SKILL_NAMES.map((n) => [n, 10 + Math.round(rng() * 80)])) as unknown as Skills);
    const stats = simulateTable(bots, { hands: 3000, seed: 77 });
    let inside = 0;
    let measured = 0;
    let closeEnough = 0;
    bots.forEach((b, i) => {
      const truth = effectiveSkills(b);
      const r = scout(stats[i]!, pool, scale, 300);
      for (const name of SKILL_NAMES) {
        const e = r.skills[name];
        if (!e.measured) continue;
        measured++;
        // A little slack: the curves are typical values, and bots differ around them.
        if (truth[name] >= e.low - 8 && truth[name] <= e.high + 8) inside++;
        if (Math.abs(truth[name] - e.value) <= 20) closeEnough++;
      }
    });
    expect(measured).toBeGreaterThan(8 * 12);
    expect(inside / measured).toBeGreaterThan(0.6);
    expect(closeEnough / measured).toBeGreaterThan(0.6);
  }, 120_000);

  it("with no hands, nothing is measured and the Overall's range is wide", () => {
    const r = scout({ ...emptyStats(), hands: 1 }, pool, scale, 300);
    expect(Object.values(r.skills).every((e) => !e.measured)).toBe(true);
    expect(r.overall.high - r.overall.low).toBeGreaterThan(20);
  });

  it("names levels and animals", () => {
    expect(tierOf(30)).toBe("Rookie");
    expect(tierOf(70)).toBe("Pro");
    expect(tierOf(95)).toBe("Hall of Famer");
    expect(animalOf("tight-aggressive", 80).name).toBe("Shark");
    expect(animalOf("calling station", 30).name).toBe("Fish");
    expect(nearestStyle({ handsPlayed: 72, raiseVsCall: 22, foldToBets: 18, showdown: 78 })).toBe("calling station");
  });

  it("reads curves both ways: a higher stat is a higher skill", () => {
    const low = statToSkill("handsPlayed", 0.12)!;
    const high = statToSkill("handsPlayed", 0.45)!;
    expect(high).toBeGreaterThan(low);
  });

});

describe("scouting report across games", () => {
  it("with only Hold'em, reads exactly as before", () => {
    const rng = createRng(5);
    const bots = Array.from({ length: 6 }, () => Object.fromEntries(SKILL_NAMES.map((n) => [n, 10 + Math.round(rng() * 80)])) as unknown as Skills);
    const stats = simulateTable(bots, { hands: 300, seed: 9 })[0]!;
    expect(scoutGames([{ game: "holdem", stats }], pool, scale, 200)).toEqual(scout(stats, pool, scale, 200));
  }, 60_000);

  it("reads each game's stats through that game's own curve", () => {
    // Stud Hi-Lo players play far more hands than Hold'em players of the same skill.
    expect(statToSkill("handsPlayed", 0.5, "stud8")!).toBeLessThan(statToSkill("handsPlayed", 0.5)! - 10);
    // In Triple Draw almost nobody folds to a bet: folding 10% there is a heavy folder.
    expect(statToSkill("foldToBets", 0.1, "triple27")!).toBeGreaterThan(statToSkill("foldToBets", 0.1)! + 20);
    // Stud has no blinds, steals or continuation bets: those skills say nothing there.
    expect(curveOf("stud", "steal")).toBeUndefined();
    expect(clarity("stud", "cBet")).toBe(0);
    expect(clarity("holdem", "cBet")).toBe(1);
    // A bomb pot has no preflop: only what happens after the flop counts.
    expect(curveOf("omahaBomb", "handsPlayed")).toBeUndefined();
    expect(curveOf("omahaBomb", "aggression")).toBeDefined();
  });

  it("reads a bot's skills back from Triple Draw and Omaha hands, not only Hold'em's", () => {
    const rng = createRng(8);
    const bots = Array.from({ length: 6 }, () => Object.fromEntries(SKILL_NAMES.map((n) => [n, 10 + Math.round(rng() * 80)])) as unknown as Skills);
    const triple = simulateTable(bots, { hands: 1500, seed: 21, game: "triple27", limit: true });
    const omaha = simulateTable(bots, { hands: 1000, seed: 22, game: "omaha" });
    let own = 0;
    let asHoldem = 0;
    let n = 0;
    bots.forEach((b, i) => {
      const truth = effectiveSkills(b);
      const mine = scoutGames([{ game: "triple27", stats: triple[i]! }, { game: "omaha", stats: omaha[i]! }], pool, scale, 200);
      // The old way: every game's stats read as if they were Hold'em's.
      const old = scout(mergeStats([triple[i]!, omaha[i]!]), pool, scale, 200);
      for (const name of SKILL_NAMES) {
        if (!mine.skills[name].measured || !old.skills[name].measured || !curveOf("holdem", name)) continue;
        own += Math.abs(mine.skills[name].value - truth[name]);
        asHoldem += Math.abs(old.skills[name].value - truth[name]);
        n++;
      }
    });
    expect(n).toBeGreaterThan(6 * 8);
    expect(own / n).toBeLessThan(18);
    expect(own).toBeLessThan(asHoldem);
  }, 180_000);

  it("leans on Hold'em: the same chances count twice as much there", () => {
    const rng = createRng(12);
    const bots = Array.from({ length: 6 }, () => Object.fromEntries(SKILL_NAMES.map((n) => [n, 10 + Math.round(rng() * 80)])) as unknown as Skills);
    const hold = simulateTable(bots, { hands: 600, seed: 31 })[0]!;
    const plo = simulateTable(bots, { hands: 600, seed: 32, game: "omaha" })[0]!;
    const both = scoutGames([{ game: "holdem", stats: hold }, { game: "omaha", stats: plo }], pool, scale, 200).skills.handsPlayed.value;
    const h = scout(hold, pool, scale, 200).skills.handsPlayed.value;
    const o = scoutGames([{ game: "omaha", stats: plo }], pool, scale, 200).skills.handsPlayed.value;
    // Between the two readings, nearer Hold'em's.
    expect(Math.abs(both - h)).toBeLessThanOrEqual(Math.abs(both - o) + 1);
  }, 120_000);
});

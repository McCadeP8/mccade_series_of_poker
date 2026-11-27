import { describe, expect, it } from "vitest";
import { SKILL_NAMES, type Skills } from "../bots/botInput";
import { emptyStats, simulateTable } from "../bots/skillStats";
import { effectiveSkills } from "../bots/skilledBot";
import { createRng } from "../engine/rng";
import { createPlayers } from "../players/createPlayer";
import { animalOf, nearestStyle, poolScale, scout, statToSkill, tierOf } from "./scouting";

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

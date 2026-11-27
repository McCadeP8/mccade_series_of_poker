import { describe, expect, it } from "vitest";
import { SKILL_NAMES, type Skills } from "../bots/botInput";
import { simulateTable } from "../bots/skillStats";
import { AVERAGE_SKILLS } from "../bots/skilledBot";
import { buildHandLog } from "../engine/handLog";
import { createRng } from "../engine/rng";
import { createPlayers } from "../players/createPlayer";
import { equityVsKnown, measureHands, measureValue, moneyPressure, type Observation } from "./handMeasures";
import { cardFromString } from "../engine/cards";
import { bankrollShareFor, poolScale, scout } from "./scouting";

/** Hands from a short simulation, from each bot's seat. */
function play(bots: Skills[], hands: number, stackBb: number, tilt = false): Observation[][] {
  const obs: Observation[][] = bots.map(() => []);
  simulateTable(bots, {
    hands,
    seed: 9,
    stackBb,
    tilt,
    equityTrials: 20,
    onHand: (hand, result, h) => {
      const log = buildHandLog(hand, result, { handId: `h${h}`, players: bots.map((_, seat) => ({ name: `b${seat}`, tableSeat: seat, isHero: false })) });
      bots.forEach((_, seat) => obs[seat]!.push({ log, seat, pressure: 0 }));
    },
  });
  return obs;
}

describe("hand-history measures", () => {
  it("equity against the cards actually held: aces over 7-2, and an exact river", () => {
    const c = (s: string) => s.split(" ").map(cardFromString);
    const aa = equityVsKnown(c("Ah As"), [c("7d 2c")], [], 2000, createRng(1));
    expect(aa).toBeGreaterThan(0.84);
    expect(aa).toBeLessThan(0.92);
    expect(equityVsKnown(c("Ah As"), [c("Kd Kc")], c("Kh 9s 4d 2c 3h"), 50, createRng(1))).toBe(0);
    expect(equityVsKnown(c("Ah Kd"), [c("Ac Kc")], c("Qs Jd 2h 3c 8s"), 50, createRng(1))).toBe(0.5);
  });


  it("counts every measure from hand logs", () => {
    const bots = Array.from({ length: 6 }, () => ({ ...AVERAGE_SKILLS }));
    const m = measureHands(play(bots, 300, 40, true)[0]!);
    expect(m.accuracy.chances).toBeGreaterThan(10);
    expect(m.tiltBase.chances).toBeGreaterThan(200);
    expect(m.accuracy.taken).toBeLessThanOrEqual(m.accuracy.chances);
    expect(Number.isFinite(measureValue("accuracy", m))).toBe(true);
  }, 60_000);

  it("shove point: a high Shove point shoves short stacks far more often", () => {
    const shover = { ...AVERAGE_SKILLS, shovePoint: 95 } as Skills;
    const raiser = { ...AVERAGE_SKILLS, shovePoint: 5 } as Skills;
    const obs = play([shover, raiser, AVERAGE_SKILLS, AVERAGE_SKILLS, AVERAGE_SKILLS, AVERAGE_SKILLS], 400, 15);
    const hi = measureValue("shovePoint", measureHands(obs[0]!));
    const lo = measureValue("shovePoint", measureHands(obs[1]!));
    expect(hi).toBeGreaterThan(lo + 0.3);
  }, 60_000);

  it("money pressure as the bots feel it", () => {
    expect(moneyPressure(500, 86)).toBe(0);
    expect(moneyPressure(87, 86)).toBeGreaterThan(0.9);
    expect(moneyPressure(80, 86)).toBe(0.3);
  });
});

describe("hidden skills from your career", () => {
  const pool = createPlayers(2000, createRng(3));
  const scale = poolScale(pool);
  const stats = simulateTable(Array.from({ length: 6 }, () => ({ ...AVERAGE_SKILLS })), { hands: 200, seed: 2, equityTrials: 10 })[0]!;

  it("Buy-in vs bankroll: a bigger bankroll makes a buy-in hurt less (lower share)", () => {
    expect(bankrollShareFor(15_000)).toBeCloseTo(44, 0);
    expect(bankrollShareFor(250_000)).toBeLessThan(bankrollShareFor(10_000));
    const r = scout(stats, pool, scale, 200, 1, { buyIns: [{ buyIn: 5000, bankrollBefore: 25_000 }] });
    expect(r.skills.bankrollShare.measured).toBe(true);
  });

  it("Rebuy: always re-entering reads high, never re-entering reads low", () => {
    const offer = { buyIn: 5000, freshBb: 100, entriesUsed: 1 };
    const always = scout(stats, pool, scale, 200, 1, { reEntries: Array.from({ length: 6 }, () => ({ ...offer, took: true })) });
    const never = scout(stats, pool, scale, 200, 1, { reEntries: Array.from({ length: 6 }, () => ({ ...offer, took: false })) });
    expect(always.skills.rebuy.measured).toBe(true);
    expect(always.skills.rebuy.value).toBeGreaterThan(never.skills.rebuy.value + 20);
  });

  it("keeps every skill name", () => {
    const r = scout(stats, pool, scale, 50, 1, {});
    expect(Object.keys(r.skills).sort()).toEqual([...SKILL_NAMES].sort());
  });
});

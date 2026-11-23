import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { drawField, fieldToughness, toughnessForBuyIn } from "./field";
import { decodePool } from "./pool";

const pool = decodePool(JSON.parse(readFileSync("public/players.json", "utf8")));
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const avgOverall = (t: number) => mean(drawField(pool, 2000, 7, t).map((p) => p.overall));
const avgAccuracy = (t: number) => mean(drawField(pool, 2000, 7, t).map((p) => p.skills.accuracy));
const share = (t: number, test: (overall: number) => boolean) => drawField(pool, 2000, 7, t).filter((p) => test(p.overall)).length / 2000;

describe("field quality", () => {
  it("sets an event's character from its buy-in: bigger buy-ins are tougher", () => {
    expect(toughnessForBuyIn(1500)).toBeCloseTo(0);
    expect(toughnessForBuyIn(600)).toBeLessThan(-0.4);
    expect(toughnessForBuyIn(10_000)).toBeGreaterThan(0.9);
    expect(toughnessForBuyIn(250_000)).toBe(1.25);
    expect(toughnessForBuyIn(1)).toBe(-1);
    expect(toughnessForBuyIn(3000)).toBeGreaterThan(toughnessForBuyIn(2000));
  });

  it("shifts the character by the quality setting, within ±2", () => {
    expect(fieldToughness(0.5, "standard")).toBe(0.5);
    expect(fieldToughness(0.5, "soft")).toBe(0);
    expect(fieldToughness(0.5, "very tough")).toBe(1.5);
    expect(fieldToughness(1.25, "very tough")).toBe(2);
    expect(fieldToughness(-1.5, "very soft")).toBe(-2);
  });

  it("draws different players, the same ones for the same seed", () => {
    const field = drawField(pool, 1000, 3, 1);
    expect(new Set(field.map((p) => p.id)).size).toBe(1000);
    expect(drawField(pool, 1000, 3, 1).map((p) => p.id)).toEqual(field.map((p) => p.id));
    expect(drawField(pool, 1000, 4, 1).map((p) => p.id)).not.toEqual(field.map((p) => p.id));
  });

  it("at toughness 0 the field looks like the pool", () => {
    expect(Math.abs(avgOverall(0) - mean(pool.map((p) => p.overall)))).toBeLessThan(1.5);
  });

  it("tougher fields have better players: higher overall and Accuracy, fewer weak players, more strong ones", () => {
    const steps = [-2, -1, 0, 1, 2];
    const overall = steps.map(avgOverall);
    const accuracy = steps.map(avgAccuracy);
    for (let i = 1; i < steps.length; i++) {
      expect(overall[i]).toBeGreaterThan(overall[i - 1]! + 3);
      expect(accuracy[i]).toBeGreaterThan(accuracy[i - 1]!);
    }
    expect(share(1, (o) => o <= 35)).toBeLessThan(share(-1, (o) => o <= 35) / 2);
    expect(share(1, (o) => o >= 65)).toBeGreaterThan(share(-1, (o) => o >= 65) * 2);
  });
});

describe("who can afford the buy-in", () => {
  const avgBankroll = (buyIn?: number) => mean(drawField(pool, 2000, 7, 0, buyIn).map((p) => p.skills.bankrollShare));
  it("pricier events draw players for whom the buy-in is smaller money", () => {
    expect(avgBankroll(400)).toBeGreaterThan(avgBankroll(1500));
    expect(avgBankroll(1500)).toBeGreaterThan(avgBankroll(10_000));
    expect(avgBankroll(10_000)).toBeGreaterThan(avgBankroll(100_000) + 5);
    // Cheap events are open to most: within a few points of the field by skill alone (the most money-tight players still rarely enter).
    expect(Math.abs(avgBankroll(400) - avgBankroll())).toBeLessThan(12);
  });
});

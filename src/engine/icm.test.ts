import { describe, expect, it } from "vitest";
import { icmCallNeed, icmEquities } from "./icm";

const PAYS = [5.5, 2, 1];
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe("icmEquities", () => {
  it("shares out the whole prize pool", () => {
    expect(sum(icmEquities([1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000], PAYS))).toBeCloseTo(8.5);
    expect(sum(icmEquities([5000, 2000, 1500, 500], PAYS))).toBeCloseTo(8.5);
  });

  it("gives equal stacks equal shares", () => {
    for (const e of icmEquities([1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000], PAYS)) expect(e).toBeCloseTo(8.5 / 9);
  });

  it("matches a hand-worked three-player case", () => {
    // Stacks 50/30/20, paying 5.5/2/1. Player 0: 1st 0.5; 2nd 0.3*(50/70) + 0.2*(50/80) = 0.33929; 3rd the rest.
    const [a] = icmEquities([50, 30, 20], PAYS);
    const first = 0.5, second = 0.3 * (50 / 70) + 0.2 * (50 / 80), third = 1 - first - second;
    expect(a).toBeCloseTo(first * 5.5 + second * 2 + third * 1);
  });

  it("gives busted players nothing and the last player standing first prize", () => {
    expect(icmEquities([0, 3000, 0], PAYS)).toEqual([0, 5.5, 0]);
  });

  it("values chips less than proportionally: doubling up is worth less than double", () => {
    const even = icmEquities([1000, 1000, 1000, 1000], PAYS)[0]!;
    const doubled = icmEquities([2000, 0, 1000, 1000], PAYS)[0]!;
    expect(doubled).toBeLessThan(even * 2);
  });
});

describe("icmCallNeed", () => {
  it("needs more than chip odds on the bubble", () => {
    // Four left, three paid: a medium stack faces a bigger stack's 2,000 shove, with a tiny stack still in.
    // Chips behind after the shove; the pot holds the shove plus 300 of blinds.
    const need = icmCallNeed([2000, 1000, 3700, 300], 2300, 0, 1, 2000, PAYS);
    expect(need.icm).toBeGreaterThan(need.chips + 0.1);
  });

  it("is close to chip odds heads-up for first", () => {
    // Heads-up the only prize left is 1st (2nd is locked in), so chips and money line up.
    const need = icmCallNeed([4000, 0], 4000, 0, 1, 4000, [5.5, 2]);
    expect(need.chips).toBeCloseTo(0.5);
    expect(need.icm).toBeCloseTo(0.5);
  });
});

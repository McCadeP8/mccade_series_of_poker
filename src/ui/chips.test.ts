import { describe, expect, it } from "vitest";
import { chipsFor, chipsForStack, chipsInBb, money } from "./chips";

const summary = (amount: number) => chipsFor(amount).map((pile) => `${pile.count} ${pile.color}`);

describe("chipsFor", () => {
  it("uses the fewest chips, largest first", () => {
    expect(summary(1)).toEqual(["1 white"]);
    expect(summary(5)).toEqual(["1 red"]);
    expect(summary(10)).toEqual(["1 blue"]);
    expect(summary(25)).toEqual(["1 green"]);
    expect(summary(100)).toEqual(["1 black"]);
    expect(summary(1000)).toEqual(["1 yellow"]);
    expect(summary(5000)).toEqual(["1 orange"]);
    expect(summary(25_000)).toEqual(["1 darkgreen"]);
    expect(summary(100_000)).toEqual(["1 gray"]);
    expect(summary(15)).toEqual(["1 blue", "1 red"]);
    expect(summary(49)).toEqual(["1 green", "2 blue", "4 white"]);
    expect(summary(6000)).toEqual(["1 orange", "1 yellow"]);
    expect(summary(131_946)).toEqual([
      "1 gray", "1 darkgreen", "1 orange", "1 yellow", "9 black", "1 green", "2 blue", "1 white",
    ]);
  });

  it("always adds back up to the amount", () => {
    for (let amount = 0; amount <= 3000; amount++) {
      const total = chipsFor(amount).reduce((sum, pile) => sum + pile.count * pile.value, 0);
      expect(total).toBe(amount);
    }
  });

  it("gives no chips for zero or less", () => {
    expect(chipsFor(0)).toEqual([]);
    expect(chipsFor(-20)).toEqual([]);
  });
});

describe("chipsForStack", () => {
  const stack = (amount: number) => chipsForStack(amount).map((pile) => `${pile.count} ${pile.color}`);

  it("keeps a stack in working chips until there are five of a bigger one", () => {
    expect(stack(1000)).toEqual(["10 black"]);
    expect(stack(990)).toEqual(["9 black", "3 green", "1 blue", "1 red"]);
    expect(stack(4999)).toEqual(["49 black", "3 green", "2 blue", "4 white"]);
    expect(stack(5000)).toEqual(["5 yellow"]);
    expect(stack(6350)).toEqual(["6 yellow", "3 black", "2 green"]);
    expect(stack(30_000)).toEqual(["6 orange"]);
    expect(stack(60)).toEqual(["6 blue"]);
    expect(stack(45)).toEqual(["9 red"]);
    expect(stack(3)).toEqual(["3 white"]);
  });

  it("always adds back up to the amount", () => {
    for (let amount = 0; amount <= 12_000; amount += 7) {
      const total = chipsForStack(amount).reduce((sum, pile) => sum + pile.count * pile.value, 0);
      expect(total).toBe(amount);
    }
    expect(chipsForStack(0)).toEqual([]);
  });
});

describe("money", () => {
  it("adds a dollar sign and thousands separators", () => {
    expect(money(0)).toBe("$0");
    expect(money(10)).toBe("$10");
    expect(money(1500)).toBe("$1,500");
    expect(money(1_000_000)).toBe("$1,000,000");
  });
});

describe("chipsInBb", () => {
  const show = (piles: { color: string; count: number }[]) => piles.map((p) => `${p.count} ${p.color}`).join(", ");
  it("counts chips in big blinds, not dollars", () => {
    expect(show(chipsInBb(100, true))).toBe("10 blue"); // a 100 BB stack, not ten blacks
    expect(show(chipsInBb(100))).toBe("1 black"); // a 100 BB bet: one 100 BB chip
    expect(show(chipsInBb(2))).toBe("2 white");
    expect(show(chipsInBb(12.5))).toBe("1 blue, 2 white, 5 pink");
    expect(show(chipsInBb(0.5))).toBe("5 pink");
  });
});

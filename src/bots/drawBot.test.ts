import { describe, expect, it } from "vitest";
import { cardFromString, type Card } from "../engine/cards";
import { keepPolicy } from "./drawBot";

const cards = (text: string): Card[] => text.split(" ").map(cardFromString);

describe("A-5 Triple Draw discards", () => {
  it("keeps an ace as the lowest card and throws the high ones", () => {
    expect(keepPolicy("tripleA5", cards("As 3d Kc 5h Qs"), 3)).toEqual([2, 4]);
  });
  it("stands pat on a wheel, straight and flush included (they don't count in A-5)", () => {
    expect(keepPolicy("tripleA5", cards("5s 4s 3s 2s As"), 3)).toEqual([]);
  });
  it("breaks a pair, keeping one of each rank", () => {
    expect(keepPolicy("tripleA5", cards("2s 2d 4c 6h 7s"), 3)).toEqual([1]);
  });
  it("in 2-7 the same ace is a high card and goes", () => {
    expect(keepPolicy("triple27", cards("As 3d Kc 5h Qs"), 3)).toEqual([0, 2, 4]);
  });
});

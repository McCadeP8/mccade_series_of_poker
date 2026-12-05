import { describe, expect, it } from "vitest";
import { cardFromString } from "../engine/cards";
import { gridHoleCards, sortHoleCards } from "./sortCards";

const cards = (text: string) => (text ? text.split(" ").map(cardFromString) : []);
const layout = (hole: string, board = "") => sortHoleCards(cards(hole), cards(board));

describe("Sort Cards", () => {
  it("puts the higher card first before the flop, and leaves a pair as dealt", () => {
    expect(layout("5d Qs")).toEqual({ order: [1, 0], idle: [false, false] });
    expect(layout("As 2c")).toEqual({ order: [0, 1], idle: [false, false] });
    expect(layout("9h 9c")).toEqual({ order: [0, 1], idle: [false, false] });
  });

  it("keeps the higher card first on the flop, where both always play", () => {
    expect(layout("5d Qs", "3c 4h 6s")).toEqual({ order: [1, 0], idle: [false, false] });
  });

  it("puts the one card that plays first once the turn comes, the other lower (McCade's 5-Q and the straight)", () => {
    expect(layout("5d Qs", "3c 4h 6s 7d")).toEqual({ order: [0, 1], idle: [false, true] });
    // Back to high first when both play again (Q-high, 5 in the five).
    expect(layout("5d Qs", "2c 3h 6s 7d")).toEqual({ order: [1, 0], idle: [false, false] });
  });

  it("doesn't count a card that only matches the board", () => {
    // Q-Q-Q... the board's two queens and one of yours; the 4 is idle.
    expect(layout("4c Qh", "Qs Qd 9c 8h")).toEqual({ order: [1, 0], idle: [true, false] });
  });

  it("lowers both when the board plays", () => {
    expect(layout("2c 3d", "Ts Js Qs Ks As")).toEqual({ order: [1, 0], idle: [true, true] });
  });

  it("counts a kicker that plays", () => {
    // Pair of eights on board with A, K, 9: your ace plays as the top kicker; the 2 doesn't.
    expect(layout("2d Ah", "8s 8c Kd 9h 4c")).toEqual({ order: [1, 0], idle: [true, false] });
  });
});

describe("Sort Cards in Omaha", () => {
  it("puts the two highest cards in front before the flop", () => {
    // McCade's K-8-5-2: K and 8 in front, whatever the suits.
    expect(gridHoleCards(cards("5h Kd 2h 8h"), [])).toEqual({ front: [1, 3], back: [0, 2] });
    // A pair goes in front: K-T-T-2 shows T-T, with K-2 behind.
    expect(gridHoleCards(cards("Kd Tc Th 2s"), [])).toEqual({ front: [1, 2], back: [0, 3] });
    // Aces in front; the 7 and 2 behind.
    expect(gridHoleCards(cards("7c Ad 2h As"), [])).toEqual({ front: [1, 3], back: [0, 2] });
  });
  it("puts the two cards the best hand uses in front after the flop", () => {
    // Board 9-T-J: the Q-K make the straight; the aces go behind.
    expect(gridHoleCards(cards("Ad As Qh Kc"), cards("9s Td Jc"))).toEqual({ front: [3, 2], back: [0, 1] });
  });

  it("sorts five cards (Big O, 5-card PLO) as the two in use in front and three behind", () => {
    expect(gridHoleCards(cards("3c Ad 9h As 7d"), [])).toEqual({ front: [1, 3], back: [2, 4, 0] });
    // Board 9-T-J: the Q-K make the straight.
    expect(gridHoleCards(cards("Ad As Qh Kc 2d"), cards("9s Td Jc"))).toEqual({ front: [3, 2], back: [0, 1, 4] });
  });
});

import { describe, expect, it } from "vitest";
import { cardFromString } from "../engine/cards";
import { gridHoleCards, sortDrawCards, sortHoleCards, sortStudCards } from "./sortCards";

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

/** The row left to right, as the player sees it, with idle cards marked "_". */
const row = (hand: string, l: { place: readonly number[]; idle: readonly boolean[] }) => {
  const dealt = hand.split(" ");
  const out: string[] = [];
  dealt.forEach((c, i) => (out[l.place[i]!] = l.idle[i] ? `_${c}` : c));
  return out.join(" ");
};

describe("Sort Cards in draw games", () => {
  const draw = (game: Parameters<typeof sortDrawCards>[0], hand: string) => row(hand, sortDrawCards(game, cards(hand)));

  it("reads a 2-7 hand high to low, aces high", () => {
    expect(draw("triple27", "3c 7d 2h As 5s")).toBe("As 7d 5s 3c 2h");
    expect(draw("draw27", "2c 4d 7h 3s 5d")).toBe("7h 5d 4d 3s 2c");
  });

  it("sets the second card of a pair aside, at the right and lower", () => {
    expect(draw("triple27", "8c 3d 8h 2s 6d")).toBe("8c 6d 3d 2s _8h");
    expect(draw("tripleA5", "4c 4d 4h 2s Ad")).toBe("4c 2s Ad _4d _4h");
  });

  it("puts the ace last in A-5, where it's the lowest card", () => {
    expect(draw("tripleA5", "Ad 5c 3h 2s 4d")).toBe("5c 4d 3h 2s Ad");
  });

  it("puts a Badugi's hand first and the cards that repeat a rank or a suit at the right", () => {
    expect(draw("badugi", "8c 3d Ah 5s")).toBe("8c 5s 3d Ah");
    // Two spades: the 9 spoils the hand, the 2 plays.
    expect(draw("badugi", "9s 4d 2s Kc")).toBe("Kc 4d 2s _9s");
    // A pair of fours and two hearts: a two-card hand, 4-A.
    expect(draw("badugi", "4h 4d Ah 7h")).toBe("4d Ah _7h _4h");
  });
});

describe("Sort Cards in stud", () => {
  const stud = (game: Parameters<typeof sortStudCards>[0], hand: string) => row(hand, sortStudCards(game, cards(hand)));

  it("sorts the down cards high first and leaves the up cards where they were dealt", () => {
    expect(stud("stud", "4c Kd 9h")).toBe("Kd 4c 9h");
    expect(stud("stud8", "4c Kd 9h 2s 7d Jc As")).toBe("As Kd 9h 2s 7d Jc 4c");
  });

  it("sorts them low first in Razz, aces low", () => {
    expect(stud("razz", "8c Ad 3h")).toBe("Ad 8c 3h");
    expect(stud("razz", "8c 5d 3h 2s 7d Jc As")).toBe("As 5d 3h 2s 7d Jc 8c");
  });
});

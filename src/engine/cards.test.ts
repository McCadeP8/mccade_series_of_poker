import { describe, expect, it } from "vitest";
import { cardFromString, cardToString, createDeck, deal, shuffle } from "./cards";
import { createRng } from "./rng";

describe("createDeck", () => {
  it("has 52 unique cards", () => {
    const deck = createDeck();
    expect(deck).toHaveLength(52);
    expect(new Set(deck.map(cardToString)).size).toBe(52);
  });

  it("has 13 cards of each suit and 4 of each rank", () => {
    const deck = createDeck();
    for (const suit of ["c", "d", "h", "s"]) {
      expect(deck.filter((c) => c.suit === suit)).toHaveLength(13);
    }
    for (let rank = 2; rank <= 14; rank++) {
      expect(deck.filter((c) => c.rank === rank)).toHaveLength(4);
    }
  });
});

describe("card text", () => {
  it("round-trips every card", () => {
    for (const card of createDeck()) {
      expect(cardFromString(cardToString(card))).toEqual(card);
    }
  });

  it("rejects text that is not a card", () => {
    for (const bad of ["", "A", "1s", "Ax", "Asd"]) {
      expect(() => cardFromString(bad)).toThrow();
    }
  });
});

describe("shuffle", () => {
  it("keeps the same 52 cards and leaves the input alone", () => {
    const deck = createDeck();
    const before = deck.map(cardToString);
    const shuffled = shuffle(deck, createRng(1));
    expect(deck.map(cardToString)).toEqual(before);
    expect(shuffled.map(cardToString).sort()).toEqual(before.slice().sort());
    expect(shuffled.map(cardToString)).not.toEqual(before);
  });

  it("gives the same order for the same seed and a different order for another", () => {
    const a = shuffle(createDeck(), createRng(42)).map(cardToString);
    const b = shuffle(createDeck(), createRng(42)).map(cardToString);
    const c = shuffle(createDeck(), createRng(43)).map(cardToString);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it("puts every card in every position about equally often", () => {
    const runs = 52_000;
    const expected = runs / 52;
    const counts = new Map<string, number[]>();
    for (const card of createDeck()) {
      counts.set(cardToString(card), new Array<number>(52).fill(0));
    }
    const rng = createRng(2026);
    for (let run = 0; run < runs; run++) {
      shuffle(createDeck(), rng).forEach((card, position) => {
        counts.get(cardToString(card))![position]!++;
      });
    }
    // Chi-square over all 2,704 card/position cells. With 51 * 51 = 2,601 degrees
    // of freedom the statistic should sit near 2,601; a biased shuffle lands far above.
    let chiSquare = 0;
    for (const positions of counts.values()) {
      for (const count of positions) {
        chiSquare += (count - expected) ** 2 / expected;
      }
    }
    expect(chiSquare).toBeGreaterThan(2300);
    expect(chiSquare).toBeLessThan(2900);
  });
});

describe("deal", () => {
  it("takes cards off the top and shortens the deck", () => {
    const deck = shuffle(createDeck(), createRng(7));
    const top = deck.slice(0, 2).map(cardToString);
    const hand = deal(deck, 2);
    expect(hand.map(cardToString)).toEqual(top);
    expect(deck).toHaveLength(50);
  });

  it("never deals the same card twice across a full table", () => {
    const deck = shuffle(createDeck(), createRng(9));
    const dealt = [];
    for (let seat = 0; seat < 9; seat++) dealt.push(...deal(deck, 2));
    dealt.push(...deal(deck, 5));
    expect(new Set(dealt.map(cardToString)).size).toBe(23);
    expect(deck).toHaveLength(29);
  });

  it("refuses to deal more cards than remain, or a bad count", () => {
    const deck = createDeck();
    expect(() => deal(deck, 53)).toThrow();
    expect(() => deal(deck, -1)).toThrow();
    expect(() => deal(deck, 1.5)).toThrow();
    expect(deck).toHaveLength(52);
  });
});

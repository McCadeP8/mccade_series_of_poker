import { describe, expect, it } from "vitest";
import { cardFromString, type Card } from "../engine/cards";
import { bookMove, deal, decideInsurance, handValue, legalMoves, netOf, newShoe, play, shoeAfter, type BjRound, type Shoe } from "./blackjack";

const cards = (s: string) => s.split(" ").map(cardFromString);
/** A shoe stacked from the top: the deal goes to each player in turn, then the dealer, twice round. */
const stacked = (s: string): Shoe => ({ deck: cards(s), discards: cards("2c 2d 2h 2s 3c 3d 3h 3s 4c 4d 4h 4s 5c 5d 5h 5s 6c 6d 6h 6s"), rngState: 1 });
const one = (top: string, bet = 100): BjRound => deal(stacked(top + " " + "9c 9d 9h 9s 8c 8d 8h 8s 7c 7d 7h 7s 6c 6d 6h 6s 5c 5d 5h 5s"), [bet, null, null, null, null, null, null], [1000, 0, 0, 0, 0, 0, 0], 0);

describe("hand values", () => {
  it("counts aces soft and hard", () => {
    expect(handValue(cards("As 6d"))).toEqual({ total: 17, soft: true });
    expect(handValue(cards("As 6d Kc"))).toEqual({ total: 17, soft: false });
    expect(handValue(cards("As Ad 9c"))).toEqual({ total: 21, soft: true });
  });
});

describe("a round", () => {
  it("doubles a blackjack as an 11", () => {
    // A K against 9 7; doubled, the 9 makes 20 (the ace counts 1); the dealer busts and it pays 1 to 1 on twice the bet.
    let r = one("As 9d Kc 7h 9c Th");
    r = play(r, "double");
    const h = r.seats[0]!.hands[0]!;
    expect(h.cards).toHaveLength(3);
    expect(handValue(h.cards).total).toBe(20);
    expect(h.outcome).toBe("win");
    expect(netOf(r, 0)).toBe(200);
  });

  it("pays a blackjack 3 to 2", () => {
    // Player A K, dealer 9 7: the blackjack may be doubled, so it waits for the player.
    let r = one("As 9d Kc 7h");
    expect(legalMoves(r)).toEqual(["stand", "double"]);
    r = play(r, "stand");
    expect(r.phase).toBe("done");
    expect(r.seats[0]!.hands[0]!.outcome).toBe("blackjack");
    expect(netOf(r, 0)).toBe(150);
    expect(r.chips[0]).toBe(1150);
  });

  it("dealer stands on soft 17", () => {
    // Player 10 8 stands; dealer A 6 stands.
    let r = one("Td Ah 8c 6s");
    r = decideInsurance(r, false);
    r = play(r, "stand");
    expect(r.dealer).toHaveLength(2);
    expect(r.seats[0]!.hands[0]!.outcome).toBe("win");
  });

  it("peeks under a ten: a dealer blackjack takes only the original bet, before anyone plays", () => {
    const r = one("9d Kh 7c As");
    expect(r.phase).toBe("done");
    expect(r.seats[0]!.hands[0]!.outcome).toBe("lose");
    expect(netOf(r, 0)).toBe(-100);
  });

  it("insurance under an ace pays 2 to 1; with a blackjack it's even money", () => {
    let r = one("As Ad Kc Kh");
    expect(r.phase).toBe("insurance");
    r = decideInsurance(r, true);
    expect(r.phase).toBe("done");
    expect(netOf(r, 0)).toBe(100);
  });

  it("doubles on any two cards, one card only", () => {
    let r = one("5d 9h 4c 7s 2h");
    expect(legalMoves(r)).toContain("double");
    r = play(r, "double");
    expect(r.seats[0]!.hands[0]!.cards).toHaveLength(3);
    expect(r.seats[0]!.hands[0]!.bet).toBe(200);
  });

  it("splits as often as you like, and doubles after a split", () => {
    // 8 8, dealer 6 up; each new card another 8 to re-split.
    let r = one("8d 6h 8c Ts 8h 8s 3c 2d 9c 9d");
    r = play(r, "split");
    expect(r.seats[0]!.hands).toHaveLength(2);
    r = play(r, "split");
    expect(r.seats[0]!.hands).toHaveLength(3);
    expect(legalMoves(r)).toContain("double");
    expect(legalMoves(r)).not.toContain("surrender");
  });

  it("a split's second hand gets its second card only when its turn comes", () => {
    // 8 8 against a 6; the split brings a 3 to the first hand, the second waits on its 8.
    let r = one("8s 6d 8d Tc 3h 5c 9h");
    r = play(r, "split");
    expect(r.seats[0]!.hands.map((h) => h.cards.length)).toEqual([2, 1]);
    r = play(r, "hit"); // 8 3 + 5
    expect(r.seats[0]!.hands[1]!.cards).toHaveLength(1);
    r = play(r, "stand");
    // Now the second hand: its second card is dealt.
    expect(r.turn).toEqual({ seat: 0, hand: 1 });
    expect(r.seats[0]!.hands[1]!.cards.map((c) => c.rank)).toEqual([8, 9]);
  });

  it("splits aces again and hits them", () => {
    let r = one("As 6h Ac Ts Ad 5c");
    r = play(r, "split");
    expect(legalMoves(r)).toEqual(expect.arrayContaining(["hit", "split"]));
  });

  it("surrender gives back half", () => {
    let r = one("Td 9h 6c 8s");
    r = play(r, "surrender");
    expect(r.seats[0]!.hands[0]!.outcome).toBe("surrender");
    expect(netOf(r, 0)).toBe(-50);
  });

  it("five cards without busting is a Charlie, and wins", () => {
    let r = one("2d Th 3c Ts 2h 4s 5c");
    for (let i = 0; i < 3; i++) r = play(r, "hit");
    expect(r.seats[0]!.hands[0]!.outcome).toBe("charlie");
    expect(netOf(r, 0)).toBe(100);
  });
});

describe("the book", () => {
  const up = cardFromString;
  const all = ["hit", "stand", "double", "split", "surrender"] as const;
  it("plays the usual basic strategy", () => {
    expect(bookMove(cards("8s 8d"), up("Tc"), all)).toBe("split");
    expect(bookMove(cards("Ts 6d"), up("Tc"), all)).toBe("surrender");
    expect(bookMove(cards("6s 5d"), up("Tc"), all)).toBe("double");
    expect(bookMove(cards("Ts 2d"), up("4c"), all)).toBe("stand");
    expect(bookMove(cards("As 7d"), up("9c"), all)).toBe("hit");
    expect(bookMove(cards("Ts 7d"), up("Ac"), all)).toBe("stand");
  });
});

describe("thousands of rounds by the book", () => {
  it("never loses or makes a chip, and always ends", () => {
    let shoe = newShoe(42);
    let chips = [5000, 5000, 5000, 5000, 5000, 5000, 5000];
    let house = 0;
    for (let n = 0; n < 3000; n++) {
      const bets = chips.map((c, i) => (i % 3 === n % 3 ? null : Math.min(c, 10 + ((n * 7 + i * 13) % 50) * 10)));
      let r = deal(shoe, bets.map((b) => (b && b >= 10 ? b : null)), chips, n % 7);
      let steps = 0;
      while (r.phase !== "done") {
        if (++steps > 100) throw new Error("round never ended");
        if (r.phase === "insurance") r = decideInsurance(r, n % 5 === 0);
        else {
          const h = r.seats[r.turn!.seat]!.hands[r.turn!.hand]!;
          r = play(r, bookMove(h.cards, r.dealer[0]!, legalMoves(r)));
        }
      }
      const before = chips.reduce((a, b) => a + b, 0);
      const nets = r.order.reduce((a, i) => a + netOf(r, i), 0);
      expect(r.chips.reduce((a, b) => a + b, 0)).toBe(before + nets);
      house -= nets;
      chips = r.chips.map((c) => (c < 1000 ? 5000 : c));
      shoe = shoeAfter(r);
      const all: Card[] = [...shoe.deck, ...shoe.discards];
      expect(new Set(all.map((c) => c.rank + c.suit)).size).toBe(52);
    }
    expect(Number.isFinite(house)).toBe(true);
  });
});

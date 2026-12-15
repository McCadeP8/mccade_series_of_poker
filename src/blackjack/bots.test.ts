import { describe, expect, it } from "vitest";
import { cardFromString } from "../engine/cards";
import { createRng } from "../engine/rng";
import { botInsurance, botMove, bookMove, deal, decideInsurance, isCloseCall, legalMoves, netOf, newShoe, play, shoeAfter, situationOf, type BjAction } from "./blackjack";
import { recordOf, startingClass } from "./stats";

const cards = (s: string) => s.split(" ").map(cardFromString);
const ALL: BjAction[] = ["hit", "stand", "double", "split", "surrender"];

describe("computer players", () => {
  it("play the book when they never slip", () => {
    const rng = createRng(1);
    for (const [h, u] of [["Ts 6d", "Tc"], ["As 7d", "9c"], ["8s 8d", "6c"], ["5s 6d", "4c"]] as const)
      expect(botMove(cards(h), cardFromString(u), ALL, 0, rng)).toBe(bookMove(cards(h), cardFromString(u), ALL));
  });

  it("slip far more on close calls than on clear ones", () => {
    const rng = createRng(7);
    const rate = (h: string, u: string) => {
      const book = bookMove(cards(h), cardFromString(u), ALL);
      let off = 0;
      for (let i = 0; i < 4000; i++) if (botMove(cards(h), cardFromString(u), ALL, 0.3, rng) !== book) off++;
      return off / 4000;
    };
    expect(isCloseCall(cards("Ts 2d"), cardFromString("3c"), bookMove(cards("Ts 2d"), cardFromString("3c"), ALL))).toBe(true);
    expect(rate("Ts 2d", "3c")).toBeGreaterThan(0.2); // 12 v 3: close
    expect(rate("Ts 9d", "6c")).toBe(0); // 19 v 6: stands, and a slip on 19 still stands
    expect(rate("5s 6d", "6c")).toBeLessThan(0.06); // 11 v 6: clear double
  });

  it("take even money more often than insurance", () => {
    const rng = createRng(3);
    let even = 0;
    let ins = 0;
    for (let i = 0; i < 4000; i++) {
      if (botInsurance(cards("As Kd"), 0.3, rng)) even++;
      if (botInsurance(cards("Ts 7d"), 0.3, rng)) ins++;
    }
    expect(even).toBeGreaterThan(ins * 2);
  });

  it("name situations for the stats", () => {
    expect(situationOf(cards("Ts 6d"), cardFromString("Tc"))).toBe("Hard 16 v 10");
    expect(situationOf(cards("As 7d"), cardFromString("Ac"))).toBe("Soft 18 v A");
    expect(situationOf(cards("8s 8d"), cardFromString("6c"))).toBe("8s v 6");
    expect(startingClass(cards("Ks Qd"))).toBe("P10");
    expect(startingClass(cards("As Jd"))).toBe("BJ");
    expect(startingClass(cards("9s 7d"))).toBe("H16");
  });
});

describe("the stats record", () => {
  it("adds up to each round's net, over thousands of rounds of computer play", () => {
    const rng = createRng(11);
    let shoe = newShoe(5);
    for (let n = 0; n < 2000; n++) {
      let r = deal(shoe, [10, 10, 10], [1000, 1000, 1000], n % 3);
      const offered = r.dealer[0]!.rank === 14;
      for (let guard = 0; r.phase !== "done" && guard < 200; guard++) {
        if (r.phase === "insurance") r = decideInsurance(r, botInsurance(r.seats[r.turn!.seat]!.hands[0]!.cards, 0.3, rng));
        else {
          const h = r.seats[r.turn!.seat]!.hands[r.turn!.hand]!;
          r = play(r, botMove(h.cards, r.dealer[0]!, legalMoves(r), 0.3, rng));
        }
      }
      expect(r.phase).toBe("done");
      const rec = recordOf(r, 1, 10, [], offered);
      const handsNet = rec.hands.reduce((a, h) => a + h.n, 0) + (rec.ins ?? 0);
      expect(handsNet).toBeCloseTo(rec.net, 9);
      expect(rec.net).toBeCloseTo(netOf(r, 1) / 10, 9);
      shoe = shoeAfter(r);
    }
  });
});

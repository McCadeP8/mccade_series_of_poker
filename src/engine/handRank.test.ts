import { describe, expect, it } from "vitest";
import { cardFromString, cardToString, createDeck, shuffle, type Card } from "./cards";
import { bestFive, compareHands, describeHand, findWinners, rankHand } from "./handRank";
import { createRng } from "./rng";

const hand = (text: string): Card[] => text.split(" ").map(cardFromString);
const rank = (text: string) => rankHand(hand(text));

describe("rankHand categories", () => {
  // One example per category, weakest first. Each must beat the one before it.
  const ladder: [string, string][] = [
    ["High card", "Ah Kd 9c 7s 3h"],
    ["Pair", "2h 2d 5c 4s 3h"],
    ["Two pair", "3h 3d 2c 2s 4h"],
    ["Three of a kind", "2h 2d 2c 4s 3h"],
    ["Straight", "Ah 2d 3c 4s 5h"],
    ["Flush", "2h 3h 4h 5h 7h"],
    ["Full house", "2h 2d 2c 3s 3h"],
    ["Four of a kind", "2h 2d 2c 2s 3h"],
    ["Straight flush", "Ah 2h 3h 4h 5h"],
  ];

  it("names each category", () => {
    for (const [name, cards] of ladder) {
      expect(rank(cards).name).toBe(name);
    }
  });

  it("ranks the weakest hand of each category above the best of the one below", () => {
    const bestOfEach = [
      "Ah Kd Qc Js 9h", // best high card
      "Ah Ad Kc Qs Jh", // best pair
      "Ah Ad Kc Ks Qh", // best two pair
      "Ah Ad Ac Ks Qh", // best three of a kind
      "Ah Kd Qc Js Th", // best straight
      "Ah Kh Qh Jh 9h", // best flush
      "Ah Ad Ac Ks Kh", // best full house
      "Ah Ad Ac As Kh", // best four of a kind
    ];
    for (let i = 0; i < bestOfEach.length; i++) {
      const weakestAbove = rank(ladder[i + 1]![1]);
      expect(compareHands(weakestAbove, rank(bestOfEach[i]!))).toBeGreaterThan(0);
    }
  });
});

describe("rankHand within a category", () => {
  const beats = (winner: string, loser: string) =>
    expect(compareHands(rank(winner), rank(loser))).toBeGreaterThan(0);

  it("breaks ties with kickers", () => {
    beats("Ah Kd 9c 7s 3h", "Ah Kd 9c 7s 2h"); // high card, last kicker
    beats("Kh Kd Ac 7s 3h", "Kh Kd Qc Js Th"); // pair, first kicker
    beats("Kh Kd 7c 7s Ah", "Kh Kd 7c 7s Qh"); // two pair, kicker
    beats("Ah Ad 2c 2s 3h", "Kh Kd Qc Qs Ah"); // two pair, top pair decides
    beats("7h 7d 7c As 2h", "7h 7d 7c Ks Qh"); // trips, kicker
    beats("3h 3d 3c 2s 2h", "2h 2d 2c As Ah"); // full house, trips decide
    beats("3h 3d 3c 3s 2h", "2h 2d 2c 2s Ah"); // quads
    beats("Ah Jh 9h 5h 3h", "Kh Qh Jh Th 8h"); // flush, top card decides
  });

  it("treats the ace as low only in the wheel", () => {
    beats("2h 3d 4c 5s 6h", "Ah 2d 3c 4s 5h"); // six-high beats five-high
    beats("Ah Kd Qc Js Th", "Kh Qd Jc Ts 9h");
    expect(rank("Ah 2d 3c 4s 5h").tiebreak).toEqual([5]);
    expect(rank("Qh Kd Ac 2s 3h").name).toBe("High card"); // no wrap-around
  });

  it("scores identical ranks in different suits as a tie", () => {
    expect(compareHands(rank("Ah Kd 9c 7s 3h"), rank("As Kc 9d 7h 3d"))).toBe(0);
    expect(compareHands(rank("Th Jd Qc Ks As"), rank("Td Jc Qs Kh Ad"))).toBe(0);
  });
});

describe("rankHand with seven cards", () => {
  it("picks the best five", () => {
    expect(rank("Ah Kh Qh Jh Th 2c 2d").name).toBe("Straight flush");
    expect(rank("Ah 2h 3h 4h 5h Kh Kd").tiebreak).toEqual([5]); // steel wheel, not a king-high flush
    expect(rank("9h 9d 9c 9s Ah Ad Ac").tiebreak).toEqual([9, 14]);
    expect(rank("5h 6d 7c 8s 9h Th Jd").tiebreak).toEqual([11]); // highest of a long straight
    expect(rank("Ah Kh 9h 7h 3h 2h 5c").tiebreak).toEqual([14, 13, 9, 7, 3]); // six suited
  });

  it("makes a full house from two sets of trips", () => {
    const result = rank("Kh Kd Kc 7s 7h 7d 2c");
    expect(result.name).toBe("Full house");
    expect(result.tiebreak).toEqual([13, 7]);
  });

  it("uses the higher pair for a full house with trips and two pairs", () => {
    expect(rank("Kh Kd Kc 7s 7h Ad Ac").tiebreak).toEqual([13, 14]);
  });

  it("keeps the top two of three pairs and the best kicker", () => {
    expect(rank("Ah Ad Kc Ks Qh Qd 2c").tiebreak).toEqual([14, 13, 12]);
    expect(rank("Ah Ad Kc Ks 3h 3d Qc").tiebreak).toEqual([14, 13, 12]);
  });

  it("prefers a flush to a straight and a straight to trips", () => {
    expect(rank("5h 6h 7h 8h 9c Kh 2d").name).toBe("Flush");
    expect(rank("5h 6d 7c 8s 9h 9d 9c").name).toBe("Straight");
  });

  it("does not count a straight flush when the straight and flush use different cards", () => {
    expect(rank("5h 6h 7h 8h 9c Ah 2d").name).toBe("Flush");
  });
});

describe("findWinners", () => {
  it("finds a single winner", () => {
    const board = "Kh 7d 7c 2s 9h";
    const hands = ["Ah Ad", "Kd Kc", "Qh Jh"].map((hole) => rank(`${hole} ${board}`));
    expect(findWinners(hands)).toEqual([1]); // kings full
  });

  it("returns every tied player when the board plays", () => {
    const board = "Ah Kd Qc Js Th";
    const hands = ["2h 2d", "3c 4s", "9h 9d"].map((hole) => rank(`${hole} ${board}`));
    expect(findWinners(hands)).toEqual([0, 1, 2]);
  });

  it("splits between two of three players", () => {
    const board = "Ah Kd 8c 5s 2h";
    const hands = ["Ad 9c", "As 9h", "Kh Qh"].map((hole) => rank(`${hole} ${board}`));
    expect(findWinners(hands)).toEqual([0, 1]);
  });
});

describe("rankHand against known totals", () => {
  it("counts every five-card hand into the right category", () => {
    const deck = createDeck();
    const counts = new Array<number>(9).fill(0);
    for (let a = 0; a < 48; a++)
      for (let b = a + 1; b < 49; b++)
        for (let c = b + 1; c < 50; c++)
          for (let d = c + 1; d < 51; d++)
            for (let e = d + 1; e < 52; e++) {
              const result = rankHand([deck[a]!, deck[b]!, deck[c]!, deck[d]!, deck[e]!]);
              counts[result.category]!++;
            }
    // The published counts for all 2,598,960 five-card hands.
    expect(counts).toEqual([1302540, 1098240, 123552, 54912, 10200, 5108, 3744, 624, 40]);
  }, 60_000);

  it("matches the best of all 21 five-card picks for random seven-card hands", () => {
    const rng = createRng(77);
    for (let run = 0; run < 20_000; run++) {
      const seven = shuffle(createDeck(), rng).slice(0, 7);
      let best = 0;
      for (let skipA = 0; skipA < 6; skipA++) {
        for (let skipB = skipA + 1; skipB < 7; skipB++) {
          const five = seven.filter((_, i) => i !== skipA && i !== skipB);
          best = Math.max(best, rankHand(five).score);
        }
      }
      expect(rankHand(seven).score).toBe(best);
    }
  }, 60_000);
});

describe("describeHand", () => {
  it("puts each kind of hand into words", () => {
    const words = (text: string) => describeHand(rank(text));
    expect(words("Ah Kd 9c 7s 3h")).toBe("Ace high");
    expect(words("5h 5d Ac 7s 3h")).toBe("Pair of fives");
    expect(words("Kh Kd 6c 6s 3h")).toBe("Two pair, kings and sixes");
    expect(words("7h 7d 7c As 2h")).toBe("Three of a kind, sevens");
    expect(words("Ah 2d 3c 4s 5h")).toBe("Straight, five high");
    expect(words("Ah Jh 9h 5h 3h")).toBe("Flush, ace high");
    expect(words("Kh Kd Kc 7s 7h")).toBe("Full house, kings full of sevens");
    expect(words("9h 9d 9c 9s 2h")).toBe("Four of a kind, nines");
    expect(words("5h 6h 7h 8h 9h")).toBe("Straight flush, nine high");
    expect(words("Th Jh Qh Kh Ah")).toBe("Royal flush");
  });
});

describe("rankHand input", () => {
  it("rejects fewer than five or more than seven cards", () => {
    expect(() => rank("Ah Kd Qc Js")).toThrow();
    expect(() => rank("Ah Kd Qc Js Th 9h 8h 7h")).toThrow();
  });
});

describe("bestFive", () => {
  const show = (text: string) => bestFive(text.split(" ").map(cardFromString)).map(cardToString).join(" ");
  it("picks the five cards that make the hand, pairs first then kickers", () => {
    expect(show("Ad Ac 3c Ah Tc Td Jc")).toBe("Ad Ac Ah Tc Td"); // aces full of tens
    expect(show("9c 8s 3c Ah Tc Td Jc")).toBe("Tc Td Ah Jc 9c"); // pair of tens, A J 9 kickers
    expect(show("Ah 2c 3d 4s 5h Kc Kd")).toBe("5h 4s 3d 2c Ah"); // the wheel reads five high
  });
});

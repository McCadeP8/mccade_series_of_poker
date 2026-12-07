import { describe, expect, it } from "vitest";
import { cardFromString } from "../engine/cards";
import { dealHand, finishHand, actInHand, isHandOver } from "../engine/hand";
import { legalActions } from "../engine/betting";
import { handRow, upgradeRow, type HandRow } from "./handRows";
import { holdemGrid, recordHand, type HandGrid } from "./analytics";
import { groupsOf, OMAHA_GROUPS, omahaGroup, startingClass } from "./studStarts";

const cards = (t: string) => t.split(" ").map(cardFromString);
const ctx = { label: "1.1", clockMs: 0, level: 1, day: 1, entry: 1, playersLeft: 100, averageStack: 1000, icm: null, names: ["You", "Ann", "Bob"] };

describe("Omaha starting-hand groups", () => {
  it("names PLO hands the way Omaha players do", () => {
    expect(omahaGroup("omaha", cards("As Ad 7c 2h"))).toBe("Aces");
    expect(omahaGroup("omaha", cards("Ks Kd 7s 2d"))).toBe("Big pair, double-suited");
    expect(omahaGroup("omaha", cards("9s 8d 7s 6d"))).toBe("Rundown, double-suited");
    expect(omahaGroup("omaha", cards("Qs Qd 7c 2h"))).toBe("Big pair (K–J)");
    expect(omahaGroup("omaha", cards("Js Td 9c 8h"))).toBe("Rundown");
    expect(omahaGroup("omaha", cards("As 9s 6c 2h"))).toBe("Suited ace");
    expect(omahaGroup("omaha", cards("Ks 9s 6c 2c"))).toBe("Double-suited");
    expect(omahaGroup("omaha", cards("8s 8d Kc 2h"))).toBe("Small pair (10 or lower)");
    expect(omahaGroup("omaha", cards("Ks 9d 6c 2h"))).toBe("Other");
    // An ace plays low in a rundown: A-2-3-4.
    expect(omahaGroup("omaha", cards("Ac 2d 3h 4s"))).toBe("Rundown");
  });
  it("names hi-lo hands by their low cards, A-2 first", () => {
    expect(omahaGroup("omaha8", cards("As 2d 5c Kh"))).toBe("A-2 and another low card");
    expect(omahaGroup("omaha8", cards("As 2d Qc Kh"))).toBe("A-2");
    expect(omahaGroup("omaha8", cards("As 3d 4c Kh"))).toBe("A-3 and another low card");
    expect(omahaGroup("omaha8", cards("As Ad Qc Kh"))).toBe("Aces");
    expect(omahaGroup("omaha8", cards("2s 4d 6c Kh"))).toBe("Three low cards");
    expect(omahaGroup("omaha8", cards("As 7d Qc Kh"))).toBe("Ace and a low card");
    expect(omahaGroup("omaha8", cards("Ts Jd Qc Kh"))).toBe("Big cards (10 and up)");
    expect(omahaGroup("bigO", cards("As 2d 5c Kh 9s"))).toBe("A-2 and another low card");
  });
  it("puts every hand in one of its game's groups", () => {
    for (let seed = 1; seed <= 200; seed++) {
      for (const game of ["omaha", "omaha5", "omaha8", "bigO"] as const) {
        const hand = dealHand({ stacks: [1000, 1000], button: 0, smallBlind: 5, bigBlind: 10, game, potLimit: true, seed });
        expect(groupsOf(game)).toContain(startingClass(game, hand.holeCards[0]!));
      }
    }
    expect(groupsOf("omaha")).toBe(OMAHA_GROUPS.high);
    expect(groupsOf("holdem")).toBeNull();
  });
});

describe("Omaha hands in the records", () => {
  const omahaHand = () => {
    let hand = dealHand({ stacks: [1000, 1000, 1000], button: 0, smallBlind: 5, bigBlind: 10, game: "omaha", potLimit: true, seed: 9 });
    while (!isHandOver(hand)) hand = actInHand(hand, legalActions(hand.betting)!.canCheck ? { type: "check" } : { type: "call" });
    return hand;
  };
  it("are grouped as Omaha hands, never as Hold'em classes", () => {
    const hand = omahaHand();
    const row = handRow(hand, finishHand(hand), 0, 1000, 1000, ctx);
    expect(OMAHA_GROUPS.high).toContain(row.cls);
    const grid: HandGrid = {};
    recordHand(grid, hand, 0, 1000, 1000);
    expect(Object.keys(holdemGrid(grid))).toEqual([]);
    expect(Object.keys(grid)[0]).toMatch(/^omaha:/);
  });
  it("saved before Omaha had groups (a Hold'em class from the first two cards) are grouped again on loading", () => {
    const old = { game: "omaha", cls: "AKo", cards: "As Kd Ah 2c" } as unknown as HandRow;
    expect(upgradeRow(old).cls).toBe("Aces");
    const holdem = { cls: "AKo", cards: "As Kd" } as unknown as HandRow;
    expect(upgradeRow(holdem)).toBe(holdem);
  });
});

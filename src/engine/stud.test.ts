import { describe, expect, it } from "vitest";
import { legalActions, potTotal } from "./betting";
import { cardFromString, type Card } from "./cards";
import { actInHand, dealHand, finishHand, type Hand, type HandConfig } from "./hand";
import { buildHandLog, replayHand } from "./handLog";
import { createRng } from "./rng";
import { bringInSeat, hasOpenPair, isUpCard, openerSeat, rankRazz, showingHighScore, upCards } from "./stud";
import type { GameKind } from "./games";

const cards = (text: string): Card[] => text.split(" ").map(cardFromString);
const config = (game: GameKind, seed: number, players = 8): HandConfig => ({
  game,
  seed,
  stacks: new Array(players).fill(2000),
  button: 0,
  smallBlind: 0,
  bigBlind: 40,
  ante: 10,
  bringIn: 10,
  limit: true,
});

/** Plays a hand out: everyone calls (or checks), the bring-in brings it in. */
function callDown(hand: Hand): Hand {
  for (let guard = 0; guard < 200 && hand.betting.status === "betting"; guard++) {
    const legal = legalActions(hand.betting)!;
    hand = actInHand(hand, legal.canCheck ? { type: "check" } : { type: "call" });
  }
  return hand;
}

describe("Stud cards", () => {
  it("knows which cards are up: the third to the sixth", () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(isUpCard)).toEqual([false, false, true, true, true, true, false]);
    expect(upCards(cards("As Kd 2c 3h 4s 5d 6c"))).toEqual(cards("2c 3h 4s 5d"));
  });

  it("brings it in with the lowest up card in Stud (clubs lowest on a tie), the highest in Razz (spades highest)", () => {
    expect(bringInSeat("stud", cards("9h 2d Ks 2c"))).toBe(3);
    expect(bringInSeat("stud8", cards("9h 3d Ks As"))).toBe(1);
    // An ace is high in Stud: it never brings in over a deuce.
    expect(bringInSeat("stud", cards("Ac 2s"))).toBe(1);
    // Razz: the highest card, the ace low; kings tie on suit, spades highest.
    expect(bringInSeat("razz", cards("Kd 5c Ks Ac"))).toBe(2);
    expect(bringInSeat("razz", cards("Ac 2c"))).toBe(1);
    // Only players who can pay.
    expect(bringInSeat("stud", cards("2c 9h"), (s) => s !== 0)).toBe(1);
  });

  it("opens later streets at the best hand showing (the lowest in Razz), ties to the dealer's left", () => {
    const hands = [[], cards("2c 3c 9d 9h"), cards("4c 4d Ah Kh"), cards("5c 5d As Qs")];
    // Seat 1 shows a pair of nines; seat 2 ace-king; seat 3 ace-queen.
    expect(openerSeat("stud", hands, 0, (s) => s > 0)).toBe(1);
    expect(showingHighScore(cards("9d 9h"))).toBeGreaterThan(showingHighScore(cards("Ah Kh")));
    // Razz: king-ace showing is worse than queen-ace... and a pair of nines is worst.
    expect(openerSeat("razz", hands, 0, (s) => s > 0)).toBe(3);
    // A tie goes to the first seat clockwise from the dealer's left.
    const tied = [[], cards("2c 3c Kd Qh"), cards("4c 4d Kh Qs")];
    expect(openerSeat("stud", tied, 0, (s) => s > 0)).toBe(1);
    expect(openerSeat("stud", tied, 1, (s) => s > 0)).toBe(2);
  });

  it("spots an open pair on fourth street", () => {
    expect(hasOpenPair([cards("2c 3c 9d 9h"), cards("2d 3d Kd Qh")], () => true)).toBe(true);
    expect(hasOpenPair([cards("9c 3c 9d 8h")], () => true)).toBe(false);
  });

  it("ranks Razz lows: the wheel best, pairs count against", () => {
    expect(rankRazz(cards("Ac 2d 3h 4s 5c Kd Kh")).ranks).toEqual([5, 4, 3, 2, 1]);
    const eightLow = rankRazz(cards("8c 6d 4h 2s Ac Kd Qh"));
    // Only four ranks in seven cards: the best low has to pair.
    const paired = rankRazz(cards("Ac Ad 2h 2s 3c 3d 4h"));
    expect(paired.ranks).toEqual([1, 1, 4, 3, 2]);
    expect(eightLow.ranks).toEqual([8, 6, 4, 2, 1]);
    // A pair is worse than any five different cards, even K-Q-J-T-9.
    expect(rankRazz(cards("Kc Qd Jh Ts 9c 9d 9h")).score).toBeLessThan(paired.score);
  });
});

describe("a Stud hand", () => {
  it("deals two down and one up, takes the antes, and has the low card bring it in or complete; it can't fold", () => {
    const hand = dealHand(config("stud", 1));
    expect(hand.holeCards.every((h) => h.length === 3)).toBe(true);
    expect(hand.betting.street).toBe("third");
    expect(potTotal(hand.betting)).toBe(80);
    const seat = bringInSeat("stud", hand.holeCards.map((h) => h[2]!));
    expect(hand.betting.toAct).toBe(seat);
    const legal = legalActions(hand.betting)!;
    expect(legal.mustBringIn).toBe(true);
    expect(legal.callAmount).toBe(10);
    expect(legal.minRaiseTo).toBe(40);
    expect(() => actInHand(hand, { type: "fold" })).toThrow();
    const brought = actInHand(hand, { type: "call" });
    expect(brought.betting.log.at(-1)!.type).toBe("bringIn");
    // Next player: call the bring-in for 10, or complete to the small bet.
    const next = legalActions(brought.betting)!;
    expect(next.seat).toBe((seat + 1) % 8);
    expect(next.callAmount).toBe(10);
    expect(next.minRaiseTo).toBe(40);
    // Completing is the street's bet; the bring-in can then raise.
    const completed = actInHand(brought, { type: "raise", to: 40 });
    expect(completed.betting.log.at(-1)!.type).toBe("bet");
  });

  it("bets the small bet on third and fourth street and the big bet from fifth; deals each street to the players still in", () => {
    let hand = dealHand(config("stud", 2, 4));
    hand = actInHand(hand, { type: "call" });
    // Two fold, one calls: heads-up from fourth street.
    for (let i = 0; i < 2; i++) hand = actInHand(hand, { type: "fold" });
    hand = actInHand(hand, { type: "call" });
    expect(hand.betting.street).toBe("fourth");
    const live = hand.betting.players.filter((p) => !p.folded).map((p) => p.seat);
    expect(live.map((s) => hand.holeCards[s]!.length)).toEqual([4, 4]);
    expect(hand.betting.players.filter((p) => p.folded).every((p) => hand.holeCards[p.seat]!.length === 3)).toBe(true);
    // The best hand showing acts first.
    expect(hand.betting.toAct).toBe(openerSeat("stud", hand.holeCards, 0, (s) => live.includes(s)));
    const fourth = legalActions(hand.betting)!;
    expect(fourth.minRaiseTo).toBe(40);
    hand = actInHand(hand, { type: "check" });
    hand = actInHand(hand, { type: "check" });
    expect(hand.betting.street).toBe("fifth");
    expect(legalActions(hand.betting)!.minRaiseTo).toBe(80);
  });

  it("lets the first bet on fourth street be the big bet when a pair shows (Stud High only)", () => {
    for (const game of ["stud", "stud8"] as const) {
      for (let seed = 1; seed < 400; seed++) {
        let hand = dealHand(config(game, seed, 2));
        hand = actInHand(hand, { type: "call" });
        hand = actInHand(hand, { type: "call" });
        if (hand.betting.street !== "fourth" || !hasOpenPair(hand.holeCards, () => true)) continue;
        const legal = legalActions(hand.betting)!;
        expect(legal.minRaiseTo).toBe(40);
        expect(legal.maxRaiseTo).toBe(game === "stud" ? 80 : 40);
        if (game === "stud") {
          // A big bet makes the street's raises big too.
          hand = actInHand(hand, { type: "bet", to: 80 });
          expect(legalActions(hand.betting)!.minRaiseTo).toBe(160);
        }
        break;
      }
    }
  });

  it("plays to seventh street: seven cards each, the last one down, chips kept, the best hand paid", () => {
    for (const game of ["stud", "stud8", "razz"] as const) {
      for (let seed = 1; seed <= 20; seed++) {
        const hand = callDown(dealHand(config(game, seed, 5)));
        expect(hand.betting.status).toBe("showdown");
        expect(hand.holeCards.every((h) => h.length === 7)).toBe(true);
        const result = finishHand(hand);
        expect(result.finalStacks.reduce((a, b) => a + b, 0)).toBe(5 * 2000);
        if (game === "razz") {
          const best = Math.min(...hand.holeCards.map((h) => rankRazz(h).score));
          for (const w of result.pots[0]!.winners) expect(rankRazz(hand.holeCards[w]!).score).toBe(best);
        }
      }
    }
  });

  it("deals one community card on seventh street when eight players stay in and the deck runs short", () => {
    const hand = callDown(dealHand(config("stud", 3, 8)));
    expect(hand.board.length).toBe(1);
    expect(hand.holeCards.every((h) => h.length === 6)).toBe(true);
    const result = finishHand(hand);
    expect(result.finalStacks.reduce((a, b) => a + b, 0)).toBe(8 * 2000);
  });

  it("logs and replays a Stud hand exactly", () => {
    const rng = createRng(9);
    for (const game of ["stud", "stud8", "razz"] as const) {
      let hand = dealHand(config(game, 40, 6));
      for (let guard = 0; guard < 300 && hand.betting.status === "betting"; guard++) {
        const legal = legalActions(hand.betting)!;
        const r = rng();
        const action =
          legal.canRaise && r < 0.25 ? { type: "raise" as const, to: legal.minRaiseTo }
          : !legal.mustBringIn && !legal.canCheck && r < 0.45 ? { type: "fold" as const }
          : legal.canCheck ? { type: "check" as const } : { type: "call" as const };
        hand = actInHand(hand, action);
      }
      const result = finishHand(hand);
      const log = buildHandLog(hand, result, { handId: "t" });
      expect(log.hand.variant).toBe(game.toUpperCase());
      expect(log.hand.bringIn).toBe(10);
      const again = replayHand(log);
      expect(again.result.finalStacks).toEqual(result.finalStacks);
      expect(again.hand.holeCards).toEqual(hand.holeCards);
    }
  });
});

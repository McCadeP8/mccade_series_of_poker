/**
 * The games the engine deals: Hold'em, and Omaha (four hole cards, of which a
 * hand uses exactly two with exactly three from the board), high only or
 * high-low split with an eight-or-better low; and Seven Card Stud (`stud.ts`):
 * high, high-low 8 or better, and Razz.
 */
import type { Card } from "./cards";
import { bestFive, rankHand, rankShortDeck, scoreFive, type HandRank } from "./handRank";

/**
 * holdem: two hole cards. omaha: four, high hand only. omaha8: four, the pot
 * split high and low (8 or better). omaha5: five, high only (5-card PLO).
 * bigO: five, high and low (Big O). Every Omaha hand uses exactly two hole cards.
 * stud: Seven Card Stud, the best five of a player's seven cards. stud8: the pot
 * split high and low (8 or better). studHL: Stud Hi-Lo Regular, split high
 * and low with no qualifier (the best ace-to-five low of any five cards takes
 * half). razz: the best ace-to-five low wins. razz27: 2-7 Razz, the best
 * deuce-to-seven low wins (aces high; straights and flushes count against it).
 * The draw games are in `draw.ts`.
 */
export type GameKind =
  | "holdem" | "omaha" | "omaha8" | "omaha5" | "bigO"
  | "stud" | "stud8" | "studHL" | "razz" | "razz27"
  | "draw27" | "triple27" | "tripleA5" | "badugi" | "draw5" | "badeucy" | "badacey"
  | "shortDeck" | "pineapple" | "fusion" | "swap" | "watermelon";

/**
 * Quick Game's Hold'em variants:
 * - shortDeck: Short Deck Hold'em. The 2s to 5s are out (36 cards); everyone
 *   antes and only the button posts a blind; a flush beats a full house, and
 *   A-6-7-8-9 is the lowest straight.
 * - pineapple: Crazy Pineapple. Three hole cards; everyone still in throws one
 *   away after the flop's betting.
 * - fusion: Pot-Limit Fusion. Two hole cards, a third after the flop's betting
 *   and a fourth after the turn's: by the river it's Omaha (exactly two).
 * - watermelon: Fusion backwards. Four hole cards; everyone still in throws
 *   one away after the flop's betting and another after the turn's, so the
 *   river is Hold'em (any of the two, or none).
 * - swap: Swap Hold'em. On your turn, on any street, you may throw away your
 *   left card, your right card or both for new ones: each place once a hand.
 */
export const isHoldemVariant = (game: GameKind = "holdem") => game === "shortDeck" || game === "pineapple" || game === "fusion" || game === "swap" || game === "watermelon";

/** The draw games (`draw.ts`): no board, cards swapped between betting rounds. */
export const isDrawGame = (game: GameKind = "holdem") =>
  game === "draw27" || game === "triple27" || game === "tripleA5" || game === "badugi" || game === "draw5" || game === "badeucy" || game === "badacey";

/** The Stud games: seven cards, two down, four up, one down. */
export const isStudGame = (game: GameKind = "holdem") => game === "stud" || game === "stud8" || game === "studHL" || game === "razz" || game === "razz27";

/** Cards a player holds at the end: two in Hold'em, four or five in Omaha, seven in Stud, five in the draw games but Badugi's four. */
export const holeCardCount = (game: GameKind = "holdem") =>
  game === "holdem" || game === "shortDeck" || game === "pineapple" || game === "swap" || game === "watermelon" ? 2
  : game === "fusion" ? 4
  : game === "omaha5" || game === "bigO" || (isDrawGame(game) && game !== "badugi") ? 5
  : isStudGame(game) ? 7
  : 4;
/** Cards each player is dealt before the first betting round (Crazy Pineapple deals three; Fusion two, the rest later). */
export const dealtCardCount = (game: GameKind = "holdem") => (game === "pineapple" ? 3 : game === "watermelon" ? 4 : game === "fusion" ? 2 : holeCardCount(game));
/** Fusion: hole cards each player holds on a street (two to the flop, three on the turn, four on the river). */
export const fusionCards = (street: string) => (street === "river" ? 4 : street === "turn" ? 3 : 2);

/** Split high and low: the Omaha and Stud hi-lo games (the draw games that split, Badeucy and Badacey, are `isSplitDraw` in `draw.ts`). */
export const isHiLo = (game: GameKind = "holdem") => game === "omaha8" || game === "bigO" || game === "stud8" || game === "studHL";
/** The Omaha games (exactly two hole cards in every hand). */
export const isOmaha = (game: GameKind = "holdem") => game === "omaha" || game === "omaha8" || game === "omaha5" || game === "bigO";

/** Exactly two hole cards in the hand: the Omaha games, and Fusion once a third card is in. */
const usesTwo = (game: GameKind, hole: readonly Card[]) => isOmaha(game) || (game === "fusion" && hole.length > 2);

function pairs<T>(xs: readonly T[], k: number): T[][] {
  if (k === 0) return [[]];
  const out: T[][] = [];
  xs.forEach((x, i) => {
    for (const rest of pairs(xs.slice(i + 1), k - 1)) out.push([x, ...rest]);
  });
  return out;
}

/** Every five-card hand Omaha allows: two of the hole cards with three of the board. */
export function omahaFives(hole: readonly Card[], board: readonly Card[]): Card[][] {
  const out: Card[][] = [];
  for (const h of pairs(hole, 2)) for (const b of pairs(board, 3)) out.push([...h, ...b]);
  return out;
}

/** The best high hand: from all the cards in Hold'em, from two hole and three board cards in Omaha. */
export function rankHigh(game: GameKind, hole: readonly Card[], board: readonly Card[]): HandRank {
  if (game === "shortDeck") return rankShortDeck([...hole, ...board]);
  if (!usesTwo(game, hole) || board.length < 3) return rankHand([...hole, ...board]);
  // Every two hole cards with every three board cards, in one reused array (this runs a lot in bots' estimates).
  let best: HandRank | null = null;
  const five: Card[] = new Array(5);
  const h = hole.length;
  const b = board.length;
  for (let i = 0; i < h; i++)
    for (let j = i + 1; j < h; j++) {
      five[0] = hole[i]!;
      five[1] = hole[j]!;
      for (let x = 0; x < b; x++)
        for (let y = x + 1; y < b; y++)
          for (let z = y + 1; z < b; z++) {
            five[2] = board[x]!;
            five[3] = board[y]!;
            five[4] = board[z]!;
            const r = rankHand(five);
            if (!best || r.score > best.score) best = r;
          }
    }
  return best!;
}

/** The five cards of the best high hand, laid out as a dealer reads them. */
export function bestHighFive(game: GameKind, hole: readonly Card[], board: readonly Card[]): Card[] {
  if (game === "shortDeck") {
    const all = [...hole, ...board];
    const best = rankShortDeck(all);
    return bestFive(all.length > 5 ? anyFives(all).find((f) => rankShortDeck(f).score === best.score)! : all);
  }
  if (!usesTwo(game, hole)) return bestFive([...hole, ...board]);
  const best = rankHigh(game, hole, board);
  const five = omahaFives(hole, board).find((f) => rankHand(f).score === best.score)!;
  return bestFive(five);
}

export interface LowHand {
  /** The five ranks, highest first, the ace as 1 (8-6-4-2-A is [8, 6, 4, 2, 1]). */
  readonly ranks: readonly number[];
  /** Lower wins; equal scores tie. */
  readonly score: number;
  /** The five cards. */
  readonly cards: readonly Card[];
}

const lowRank = (c: Card) => (c.rank === 14 ? 1 : c.rank);

/** A five-card low: five different ranks, eight or lower, the ace low. Null if there's none. */
function lowOfFive(five: readonly Card[]): LowHand | null {
  const ranks = five.map(lowRank).sort((a, b) => b - a);
  if (ranks[0]! > 8 || new Set(ranks).size !== 5) return null;
  return { ranks, score: ranks.reduce((s, r) => s * 16 + r, 0), cards: five };
}

/** The best eight-or-better low Omaha allows (two hole, three board), or null. Straights and flushes don't count against a low. */
export function rankLow(game: GameKind, hole: readonly Card[], board: readonly Card[]): LowHand | null {
  if (!isHiLo(game)) return null;
  // Stud Hi-Lo Regular: no qualifier, so the best ace-to-five low of any five cards (pairs and all) is always a low.
  if (game === "studHL") {
    const all = [...hole, ...board];
    return all.length >= 5 ? rankAceToFive(all) : null;
  }
  // Stud Hi-Lo: any five of the player's cards (and a community seventh card, if one was dealt).
  const all = game === "stud8" ? [...hole, ...board] : null;
  if (!all && board.length < 3) return null;
  if (all && all.length < 5) return null;
  let best: LowHand | null = null;
  for (const five of all ? anyFives(all) : omahaFives(hole, board)) {
    const low = lowOfFive(five);
    if (low && (!best || low.score < best.score)) best = low;
  }
  return best;
}

/**
 * The best ace-to-five low of five to seven cards, Razz's way (aces low,
 * straights and flushes don't count, pairs count against it): always a hand.
 */
function rankAceToFive(cards: readonly Card[]): LowHand {
  let best: LowHand | null = null;
  for (const five of anyFives(cards)) {
    const counts = new Map<number, number>();
    for (const c of five) counts.set(lowRank(c), (counts.get(lowRank(c)) ?? 0) + 1);
    const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
    const shape = groups[0]![1] === 1 ? 0 : groups[0]![1] === 2 ? (groups[1]?.[1] === 2 ? 2 : 1) : groups[0]![1] === 3 ? (groups[1]?.[1] === 2 ? 4 : 3) : 5;
    let score = shape;
    for (let i = 0; i < 5; i++) score = score * 16 + (groups[i]?.[0] ?? 0);
    if (!best || score < best.score) best = { ranks: groups.flatMap(([r, n]) => new Array<number>(n).fill(r)), score, cards: five };
  }
  return best!;
}

/** Every five cards of five to seven. */
function anyFives(cards: readonly Card[]): Card[][] {
  return pairs(cards, 5);
}

/** "8-6-4-2-A". */
const LOW_LABEL: Record<number, string> = { 1: "A", 11: "J", 12: "Q", 13: "K" };
export const describeLow = (low: LowHand) => low.ranks.map((r) => LOW_LABEL[r] ?? String(r)).join("-");

/**
 * The high hand from a player's hole cards and the board, whatever the game:
 * Omaha's two-and-three rule when there are four hole cards. For bots and
 * reviews that only see the cards.
 */
export function rankHole(hole: readonly Card[], board: readonly Card[]): HandRank {
  return rankHigh(hole.length > 2 ? "omaha" : "holdem", hole, board);
}

/** Just the high hand's score (higher wins) from hole cards and a full board: fast, for bots' estimates. */
export function scoreHole(hole: readonly Card[], board: readonly Card[]): number {
  if (hole.length <= 2) return rankHand([...hole, ...board]).score;
  let best = -1;
  const h = hole.length;
  const b = board.length;
  for (let i = 0; i < h; i++)
    for (let j = i + 1; j < h; j++)
      for (let x = 0; x < b; x++)
        for (let y = x + 1; y < b; y++)
          for (let z = y + 1; z < b; z++) {
            const s = scoreFive(hole[i]!, hole[j]!, board[x]!, board[y]!, board[z]!);
            if (s > best) best = s;
          }
  return best;
}

/**
 * How a game slows a table down compared with No-Limit Hold'em.
 *
 * - `handOverheadMs` and `overheadPerPlayerMs`: the dealer's part of a hand
 *   (shuffle, pitch, push the pot). Every extra hole card is another pass round
 *   the table; pot-limit has the dealer count the pot when someone asks; a
 *   split pot means reading every low, chopping and sometimes quartering.
 * - `think`: how much longer players take to act, before and after the flop.
 *   Four or five cards make more hands to read on every board (wraps, the nuts,
 *   redraws), and in hi-lo both halves of the pot.
 *
 * Tuned so a full table plays about 30 hands an hour of No-Limit Hold'em,
 * 32 of Limit Hold'em, 26 of Pot-Limit Omaha, 24 of Omaha Hi-Lo and 5-card
 * PLO, and 22 of Big O, near what live WSOP tables manage.
 */
export interface GamePace {
  readonly handOverheadMs: number;
  readonly overheadPerPlayerMs: number;
  readonly think: { readonly preflop: number; readonly postflop: number };
}

export function paceOf(game: GameKind = "holdem", limit = false, doubleBoard = false): GamePace {
  // Stud: up to five rounds of cards pitched one at a time, the bring-in and the
  // opener to find each street, but fixed-limit bets: about 30 to 35 hands an hour.
  if (isStudGame(game)) {
    const hiLo = game === "stud8" || game === "studHL";
    return {
      handOverheadMs: 45_000 + (hiLo ? 4_000 : 0),
      overheadPerPlayerMs: 900,
      think: { preflop: 0.8, postflop: 0.6 + (hiLo ? 0.05 : 0) },
    };
  }
  // Draw: no board to read, but every draw is a pass round the table, cards counted
  // out and pitched (three in the triple draws), and players stop to decide what
  // to keep. Single draw plays two betting rounds and often ends before the draw.
  if (isDrawGame(game)) {
    // Five-Card Double Draw: two draws, nearer the triple draws than single draw.
    const triple = game !== "draw27";
    return {
      handOverheadMs: triple ? 50_000 : 45_000,
      overheadPerPlayerMs: triple ? 1_200 : 700,
      think: { preflop: triple ? 0.85 : 1, postflop: triple ? 0.6 : 1 },
    };
  }
  const extraCards = holeCardCount(game) - 2;
  const hiLo = isHiLo(game);
  return {
    // Counting the pot for pot-limit bets; reading lows, chopping and quartering in hi-lo.
    // Limit is quicker for the dealer (no bets to count or verify).
    // A second board: five more cards dealt, and each pot read and split twice.
    handOverheadMs: 55_000 + (limit ? -4_000 : 0) + (game !== "holdem" && !limit ? 2_000 : 0) + (hiLo ? 4_000 : 0) + (doubleBoard ? 5_000 : 0),
    // Each extra hole card is another card pitched to every player.
    overheadPerPlayerMs: 500 + extraCards * 250,
    think:
      game === "holdem" ? { preflop: 1, postflop: limit ? 0.9 : 1 }
      : { preflop: (limit ? 0.92 : 1) + extraCards * 0.01, postflop: 1.03 + (extraCards > 2 ? 0.07 : 0) + (hiLo ? 0.08 : 0) - (limit ? 0.3 : 0) },
  };
}

/** The ranks in a mask of low ranks (bits 1 to 8), highest first, as `rankLow` scores them. */
function lowMaskScore(mask: number): number {
  let score = 0;
  for (let r = 8; r >= 1; r--) if (mask & (1 << r)) score = score * 16 + r;
  return score;
}

/**
 * Just the best eight-or-better low's score (lower wins, the same numbers as
 * `rankLow`), or Infinity when there is none: fast, for bots' estimates.
 */
export function lowScoreHole(hole: readonly Card[], board: readonly Card[]): number {
  if (board.length < 3) return Infinity;
  const bits: number[] = [];
  for (const c of board) {
    const r = lowRank(c);
    if (r <= 8) bits.push(1 << r);
  }
  if (bits.length < 3) return Infinity;
  let best = Infinity;
  const h = hole.length;
  const b = bits.length;
  for (let i = 0; i < h; i++) {
    const ri = lowRank(hole[i]!);
    if (ri > 8) continue;
    for (let j = i + 1; j < h; j++) {
      const rj = lowRank(hole[j]!);
      if (rj > 8 || rj === ri) continue;
      const two = (1 << ri) | (1 << rj);
      for (let x = 0; x < b; x++)
        for (let y = x + 1; y < b; y++)
          for (let z = y + 1; z < b; z++) {
            const mask = two | bits[x]! | bits[y]! | bits[z]!;
            // Five different ranks, or it's no low.
            let n = 0;
            for (let m = mask; m; m &= m - 1) n++;
            if (n !== 5) continue;
            const s = lowMaskScore(mask);
            if (s < best) best = s;
          }
    }
  }
  return best;
}

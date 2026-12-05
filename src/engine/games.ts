/**
 * The games the engine deals: Hold'em, and Omaha (four hole cards, of which a
 * hand uses exactly two with exactly three from the board), high only or
 * high-low split with an eight-or-better low.
 */
import type { Card } from "./cards";
import { bestFive, rankHand, type HandRank } from "./handRank";

/**
 * holdem: two hole cards. omaha: four, high hand only. omaha8: four, the pot
 * split high and low (8 or better). omaha5: five, high only (5-card PLO).
 * bigO: five, high and low (Big O). Every Omaha hand uses exactly two hole cards.
 */
export type GameKind = "holdem" | "omaha" | "omaha8" | "omaha5" | "bigO";

export const holeCardCount = (game: GameKind = "holdem") => (game === "holdem" ? 2 : game === "omaha5" || game === "bigO" ? 5 : 4);
export const isHiLo = (game: GameKind = "holdem") => game === "omaha8" || game === "bigO";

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
  if (game === "holdem" || board.length < 3) return rankHand([...hole, ...board]);
  let best: HandRank | null = null;
  for (const five of omahaFives(hole, board)) {
    const r = rankHand(five);
    if (!best || r.score > best.score) best = r;
  }
  return best!;
}

/** The five cards of the best high hand, laid out as a dealer reads them. */
export function bestHighFive(game: GameKind, hole: readonly Card[], board: readonly Card[]): Card[] {
  if (game === "holdem") return bestFive([...hole, ...board]);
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
  if (!isHiLo(game) || board.length < 3) return null;
  let best: LowHand | null = null;
  for (const five of omahaFives(hole, board)) {
    const low = lowOfFive(five);
    if (low && (!best || low.score < best.score)) best = low;
  }
  return best;
}

/** "8-6-4-2-A". */
export const describeLow = (low: LowHand) => low.ranks.map((r) => (r === 1 ? "A" : String(r))).join("-");

/**
 * The high hand from a player's hole cards and the board, whatever the game:
 * Omaha's two-and-three rule when there are four hole cards. For bots and
 * reviews that only see the cards.
 */
export function rankHole(hole: readonly Card[], board: readonly Card[]): HandRank {
  return rankHigh(hole.length > 2 ? "omaha" : "holdem", hole, board);
}

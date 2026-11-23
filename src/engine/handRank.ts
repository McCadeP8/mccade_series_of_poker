import type { Card, Suit } from "./cards";

/** High-hand categories, weakest to strongest. */
export const HAND_CATEGORIES = [
  "High card",
  "Pair",
  "Two pair",
  "Three of a kind",
  "Straight",
  "Flush",
  "Full house",
  "Four of a kind",
  "Straight flush",
] as const;
export type HandCategory = (typeof HAND_CATEGORIES)[number];

export interface HandRank {
  /** Index into HAND_CATEGORIES: 0 = high card, 8 = straight flush. */
  readonly category: number;
  readonly name: HandCategory;
  /**
   * The ranks that decide ties within the category, most important first.
   * For example a full house of kings over sevens is [13, 7].
   */
  readonly tiebreak: readonly number[];
  /** One number for the whole hand. A higher score wins; equal scores tie. */
  readonly score: number;
}

const SUIT_INDEX: Record<Suit, number> = { c: 0, d: 1, h: 2, s: 3 };

/** Highest card of the best straight in a bitmask of ranks (bit r = rank r), or 0. */
function straightHigh(mask: number): number {
  for (let high = 14; high >= 6; high--) {
    const run = 0b11111 << (high - 4);
    if ((mask & run) === run) return high;
  }
  // The wheel: A-2-3-4-5, where the ace plays low and the five is the high card.
  const wheel = (1 << 14) | (1 << 5) | (1 << 4) | (1 << 3) | (1 << 2);
  return (mask & wheel) === wheel ? 5 : 0;
}

/** The `count` highest ranks in a bitmask, highest first. */
function topRanks(mask: number, count: number): number[] {
  const ranks: number[] = [];
  for (let rank = 14; rank >= 2 && ranks.length < count; rank--) {
    if (mask & (1 << rank)) ranks.push(rank);
  }
  return ranks;
}

function makeRank(category: number, tiebreak: number[]): HandRank {
  let score = category;
  for (let i = 0; i < 5; i++) {
    score = score * 15 + (tiebreak[i] ?? 0);
  }
  return { category, name: HAND_CATEGORIES[category]!, tiebreak, score };
}

/**
 * Ranks the best five-card high hand that can be made from five to seven cards.
 * For Hold'em, pass the two hole cards and the board together.
 */
export function rankHand(cards: readonly Card[]): HandRank {
  if (cards.length < 5 || cards.length > 7) {
    throw new Error(`rankHand needs 5 to 7 cards, got ${cards.length}`);
  }

  const rankCounts = new Array<number>(15).fill(0);
  const suitCounts = [0, 0, 0, 0];
  const suitMasks = [0, 0, 0, 0];
  let rankMask = 0;
  for (const card of cards) {
    const suit = SUIT_INDEX[card.suit];
    rankCounts[card.rank]!++;
    suitCounts[suit]!++;
    suitMasks[suit]! |= 1 << card.rank;
    rankMask |= 1 << card.rank;
  }

  // Seven cards can hold only one suit with five or more cards.
  const flushSuit = suitCounts.findIndex((count) => count >= 5);
  const flushMask = flushSuit >= 0 ? suitMasks[flushSuit]! : 0;

  if (flushMask) {
    const high = straightHigh(flushMask);
    if (high) return makeRank(8, [high]);
  }

  // Group ranks by how many times they appear, each list highest rank first.
  const quads: number[] = [];
  const trips: number[] = [];
  const pairs: number[] = [];
  for (let rank = 14; rank >= 2; rank--) {
    const count = rankCounts[rank]!;
    if (count === 4) quads.push(rank);
    else if (count === 3) trips.push(rank);
    else if (count === 2) pairs.push(rank);
  }
  const without = (...used: number[]) =>
    used.reduce((mask, rank) => mask & ~(1 << rank), rankMask);

  if (quads.length > 0) {
    const quad = quads[0]!;
    return makeRank(7, [quad, ...topRanks(without(quad), 1)]);
  }

  // A second set of trips can fill the pair half of a full house.
  if (trips.length > 0 && trips.length + pairs.length >= 2) {
    const three = trips[0]!;
    const two = Math.max(trips[1] ?? 0, pairs[0] ?? 0);
    return makeRank(6, [three, two]);
  }

  if (flushMask) return makeRank(5, topRanks(flushMask, 5));

  const straight = straightHigh(rankMask);
  if (straight) return makeRank(4, [straight]);

  if (trips.length > 0) {
    const three = trips[0]!;
    return makeRank(3, [three, ...topRanks(without(three), 2)]);
  }

  if (pairs.length >= 2) {
    const high = pairs[0]!;
    const low = pairs[1]!;
    // With three pairs, the third pair's rank can still be the kicker.
    return makeRank(2, [high, low, ...topRanks(without(high, low), 1)]);
  }

  if (pairs.length === 1) {
    const pair = pairs[0]!;
    return makeRank(1, [pair, ...topRanks(without(pair), 3)]);
  }

  return makeRank(0, topRanks(rankMask, 5));
}

const RANK_NAMES = [
  "", "", "two", "three", "four", "five", "six", "seven",
  "eight", "nine", "ten", "jack", "queen", "king", "ace",
];
const one = (rank: number) => RANK_NAMES[rank]!;
const many = (rank: number) => (rank === 6 ? "sixes" : `${one(rank)}s`);
const capital = (text: string) => text[0]!.toUpperCase() + text.slice(1);

/** A hand in words, for example "Full house, kings full of sevens". */
export function describeHand(hand: HandRank): string {
  const [first = 0, second = 0] = hand.tiebreak;
  switch (hand.name) {
    case "High card":
      return `${capital(one(first))} high`;
    case "Pair":
      return `Pair of ${many(first)}`;
    case "Two pair":
      return `Two pair, ${many(first)} and ${many(second)}`;
    case "Three of a kind":
      return `Three of a kind, ${many(first)}`;
    case "Straight":
      return `Straight, ${one(first)} high`;
    case "Flush":
      return `Flush, ${one(first)} high`;
    case "Full house":
      return `Full house, ${many(first)} full of ${many(second)}`;
    case "Four of a kind":
      return `Four of a kind, ${many(first)}`;
    case "Straight flush":
      return first === 14 ? "Royal flush" : `Straight flush, ${one(first)} high`;
  }
}

/** Positive if `a` wins, negative if `b` wins, zero for a tie. */
export function compareHands(a: HandRank, b: HandRank): number {
  return a.score - b.score;
}

/** Indexes of the winning hands. More than one index means a tie. */
export function findWinners(hands: readonly HandRank[]): number[] {
  let best = -1;
  let winners: number[] = [];
  hands.forEach((hand, index) => {
    if (hand.score > best) {
      best = hand.score;
      winners = [index];
    } else if (hand.score === best) {
      winners.push(index);
    }
  });
  return winners;
}

/**
 * The five cards that make the best hand from 5 to 7 cards, laid out the way
 * a dealer would read them: sets and pairs first, then the kickers, high to low.
 */
export function bestFive(cards: readonly Card[]): Card[] {
  const best = rankHand(cards);
  let pick: Card[] = cards.slice(0, 5);
  const n = cards.length;
  outer: for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++)
      for (let c = b + 1; c < n; c++)
        for (let d = c + 1; d < n; d++)
          for (let e = d + 1; e < n; e++) {
            const five = [cards[a]!, cards[b]!, cards[c]!, cards[d]!, cards[e]!];
            if (rankHand(five).score === best.score) {
              pick = five;
              break outer;
            }
          }
  const count = (rank: number) => pick.filter((card) => card.rank === rank).length;
  // A wheel (A-2-3-4-5) reads five high, with the ace last.
  const wheel = (best.category === 4 || best.category === 8) && best.tiebreak[0] === 5;
  const value = (rank: number) => (wheel && rank === 14 ? 1 : rank);
  return pick.slice().sort((x, y) => count(y.rank) - count(x.rank) || value(y.rank) - value(x.rank));
}

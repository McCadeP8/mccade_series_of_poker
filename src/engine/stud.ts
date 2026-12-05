/**
 * Seven Card Stud's card rules: which cards are face up, who brings it in, who
 * acts first on each later street, and Razz's ace-to-five low.
 *
 * A Stud player's cards are kept in the order dealt: two down and one up on
 * third street, one up on each of fourth, fifth and sixth, and one down on
 * seventh. So cards 3 to 6 (indexes 2 to 5) are the up cards. When the deck
 * can't give every player left a seventh card, one card is dealt face up in the
 * middle for everyone (the board).
 */
import type { Card, Suit } from "./cards";
import type { GameKind } from "./games";
import type { LowHand } from "./games";

/** Stud's three games: high (`stud`), high-low 8 or better (`stud8`), and Razz (ace-to-five low). */
export const isStud = (game: GameKind = "holdem") => game === "stud" || game === "stud8" || game === "razz";

/** Whether the card at this index of a Stud hand is dealt face up. */
export const isUpCard = (index: number) => index >= 2 && index <= 5;

/** A Stud hand's up cards, in the order dealt. */
export const upCards = (cards: readonly Card[]) => cards.filter((_, i) => isUpCard(i));

/** Suits for the bring-in, low to high (WSOP): clubs, diamonds, hearts, spades. */
const SUIT_ORDER: Record<Suit, number> = { c: 0, d: 1, h: 2, s: 3 };
/** Razz counts the ace low. */
const razzRank = (c: Card) => (c.rank === 14 ? 1 : c.rank);

/**
 * Who brings it in on third street: the lowest up card in Stud and Stud Hi-Lo
 * (the ace is high), the highest in Razz (the ace is low, so a king brings it
 * in); ties go by suit, clubs lowest and spades highest. Only seats in `can`
 * (those with chips left after the ante) are considered.
 */
export function bringInSeat(game: GameKind, door: readonly Card[], can: (seat: number) => boolean = () => true): number {
  let best = -1;
  let bestKey = 0;
  door.forEach((c, seat) => {
    if (!can(seat)) return;
    // Lower key brings it in.
    const key = game === "razz" ? -(razzRank(c) * 4 + SUIT_ORDER[c.suit]) : c.rank * 4 + SUIT_ORDER[c.suit];
    if (best < 0 || key < bestKey) {
      best = seat;
      bestKey = key;
    }
  });
  return best;
}

/**
 * How good the cards showing are for deciding who acts first: pairs, two pair,
 * trips and quads, then the high cards (straights and flushes don't count).
 * Higher is better.
 */
export function showingHighScore(up: readonly Card[]): number {
  const counts = new Map<number, number>();
  for (const c of up) counts.set(c.rank, (counts.get(c.rank) ?? 0) + 1);
  // Bigger groups first (the pair before its kickers), then higher ranks.
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  // Quads > trips > two pair > pair > no pair.
  const category = groups[0]![1] === 4 ? 4 : groups[0]![1] === 3 ? 3 : groups[0]![1] === 2 && groups[1]?.[1] === 2 ? 2 : groups[0]![1] === 2 ? 1 : 0;
  let score = category;
  for (let i = 0; i < 4; i++) score = score * 15 + (groups[i]?.[0] ?? 0);
  return score;
}

/**
 * Razz: how low the cards showing are (lower is better): fewer paired cards
 * first, then the highest card, the next, and so on, the ace low.
 */
export function showingLowScore(up: readonly Card[]): number {
  const ranks = up.map(razzRank);
  const distinct = [...new Set(ranks)].sort((a, b) => b - a);
  const paired = ranks.length - distinct.length;
  let score = paired;
  for (let i = 0; i < 4; i++) score = score * 15 + (distinct[i] ?? 0);
  return score;
}

/**
 * Who acts first from fourth street on: the best hand showing in Stud and Stud
 * Hi-Lo, the lowest in Razz. On a tie, the first of them clockwise from the
 * dealer's left. `live` says which seats are still in the hand.
 */
export function openerSeat(game: GameKind, hands: readonly (readonly Card[])[], button: number, live: (seat: number) => boolean): number {
  const count = hands.length;
  let best = -1;
  let bestScore = 0;
  for (let step = 1; step <= count; step++) {
    const seat = (button + step) % count;
    if (!live(seat)) continue;
    const up = upCards(hands[seat]!);
    if (up.length === 0) continue;
    const score = game === "razz" ? -showingLowScore(up) : showingHighScore(up);
    if (best < 0 || score > bestScore) {
      best = seat;
      bestScore = score;
    }
  }
  return best;
}

/** Stud High: a pair showing on fourth street (two up cards of one rank) lets the first bet be the big bet. */
export function hasOpenPair(hands: readonly (readonly Card[])[], live: (seat: number) => boolean): boolean {
  return hands.some((cards, seat) => {
    if (!live(seat)) return false;
    const up = upCards(cards);
    return up.length === 2 && up[0]!.rank === up[1]!.rank;
  });
}

function fives(cards: readonly Card[]): Card[][] {
  const out: Card[][] = [];
  const n = cards.length;
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++)
      for (let c = b + 1; c < n; c++)
        for (let d = c + 1; d < n; d++)
          for (let e = d + 1; e < n; e++) out.push([cards[a]!, cards[b]!, cards[c]!, cards[d]!, cards[e]!]);
  return out;
}

/**
 * The ace-to-five low score of five cards (lower wins): straights and flushes
 * don't count, pairs do (any pair is worse than no pair, two pair worse still,
 * and so on); then the ranks that decide it, most important first.
 */
function razzFiveScore(five: readonly Card[]): { score: number; ranks: number[] } {
  const counts = new Map<number, number>();
  for (const c of five) counts.set(razzRank(c), (counts.get(razzRank(c)) ?? 0) + 1);
  // Bigger groups first (the pair matters before the kickers), then higher ranks.
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const shape = groups[0]![1] === 1 ? 0 : groups[0]![1] === 2 ? (groups[1]?.[1] === 2 ? 2 : 1) : groups[0]![1] === 3 ? (groups[1]?.[1] === 2 ? 4 : 3) : 5;
  let score = shape;
  for (let i = 0; i < 5; i++) score = score * 16 + (groups[i]?.[0] ?? 0);
  const ranks = groups.flatMap(([r, n]) => new Array<number>(n).fill(r));
  return { score, ranks };
}

/** Razz: the best ace-to-five low from five to seven cards (always one: pairs count, but count against it). */
export function rankRazz(cards: readonly Card[]): LowHand {
  let best: LowHand | null = null;
  for (const five of fives(cards)) {
    const { score, ranks } = razzFiveScore(five);
    if (!best || score < best.score) best = { ranks, score, cards: five };
  }
  return best!;
}

/** Razz: just the low's score (lower wins), for bots' estimates. */
export const razzScore = (cards: readonly Card[]) => rankRazz(cards).score;

/**
 * 0 to 1: how good a Stud hand is from the player's own cards so far, for hand
 * logs and simple reads. High (Stud, Stud Hi-Lo): the hand's category and top
 * card (pairs and trips before five cards). Razz: how low the best low is so far.
 */
export function studStrength(game: GameKind, cards: readonly Card[]): number {
  if (cards.length === 0) return 0;
  if (game === "razz") {
    const distinct = [...new Set(cards.map(razzRank))].sort((a, b) => a - b);
    const want = Math.min(5, cards.length);
    const used = distinct.slice(0, want);
    const top = used[used.length - 1]!;
    const missing = want - used.length;
    return Number(Math.max(0, Math.min(1, (13 - top) / 12 - 0.3 * missing)).toFixed(4));
  }
  const counts = new Map<number, number>();
  for (const c of cards) counts.set(c.rank, (counts.get(c.rank) ?? 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  if (cards.length >= 5) {
    // Same scale as Hold'em's: category, then the top card.
    let category = groups[0]![1] === 4 ? 7 : groups[0]![1] === 3 ? (groups[1]?.[1] ?? 0) >= 2 ? 6 : 3 : groups[0]![1] === 2 ? (groups[1]?.[1] === 2 ? 2 : 1) : 0;
    // Straights and flushes.
    const suits = new Map<string, number>();
    for (const c of cards) suits.set(c.suit, (suits.get(c.suit) ?? 0) + 1);
    if ([...suits.values()].some((n) => n >= 5)) category = Math.max(category, 5);
    const mask = cards.reduce((m, c) => m | (1 << c.rank) | (c.rank === 14 ? 2 : 0), 0);
    for (let high = 14; high >= 5; high--) if (((mask >> (high - 4)) & 0b11111) === 0b11111) { category = Math.max(category, 4); break; }
    return Number(((category + (groups[0]![0] - 2) / 13) / 9).toFixed(4));
  }
  const category = groups[0]![1] === 4 ? 7 : groups[0]![1] === 3 ? 3 : groups[0]![1] === 2 ? (groups[1]?.[1] === 2 ? 2 : 1) : 0;
  return Number(((category + (groups[0]![0] - 2) / 13) / 9).toFixed(4));
}

/** The ranks in a mask (bit r = rank r, the ace as 1), lowest `n` of them, scored highest first in base 16. */
function lowestScore(mask: number, n: number): number {
  const ranks: number[] = [];
  for (let r = 1; r <= 13 && ranks.length < n; r++) if (mask & (1 << r)) ranks.push(r);
  let score = 0;
  for (let i = ranks.length - 1; i >= 0; i--) score = score * 16 + ranks[i]!;
  return score;
}

/**
 * Razz's low score, fast (the same numbers as `rankRazz`): five different ranks
 * take the lowest five; fewer fall back to the full search. For bots' estimates.
 */
export function fastRazzScore(cards: readonly Card[]): number {
  let mask = 0;
  for (const c of cards) mask |= 1 << razzRank(c);
  let n = 0;
  for (let m = mask; m; m &= m - 1) n++;
  return n >= 5 ? lowestScore(mask, 5) : rankRazz(cards).score;
}

/** Stud Hi-Lo's eight-or-better low score, fast (the same numbers as `rankLow`), or Infinity with none. */
export function fastLow8Score(cards: readonly Card[]): number {
  let mask = 0;
  for (const c of cards) {
    const r = razzRank(c);
    if (r <= 8) mask |= 1 << r;
  }
  let n = 0;
  for (let m = mask; m; m &= m - 1) n++;
  return n >= 5 ? lowestScore(mask, 5) : Infinity;
}

/**
 * 0 to 1: how good three starting cards are in this game, for reading the
 * hands other players start with. High: trips, then pairs by rank, three to a
 * flush, three to a straight, high cards. Razz: three different low cards (an
 * ace-two-three best). Stud Hi-Lo: three low cards, or aces, or rolled up.
 */
export function startQuality(game: GameKind, three: readonly Card[]): number {
  const ranks = three.map((c) => c.rank);
  const counts = new Map<number, number>();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
  const pairRank = [...counts.entries()].find(([, n]) => n >= 2)?.[0];
  const trips = [...counts.values()].some((n) => n === 3);
  const lows = [...new Set(three.map(razzRank))];
  if (game === "razz") {
    if (trips) return 0;
    if (pairRank !== undefined) return 0.08;
    return Math.max(0, Math.min(1, (13 - Math.max(...lows)) / 11));
  }
  const hi = Math.max(...ranks);
  const suited = new Set(three.map((c) => c.suit)).size;
  const sorted = [...new Set(ranks)].sort((a, b) => a - b);
  const straighty = sorted.length === 3 && sorted[2]! - sorted[0]! <= 4;
  if (game === "stud8") {
    if (trips) return 1;
    if (pairRank === 14) return 0.9;
    const low = lows.filter((r) => r <= 8);
    if (low.length === 3 && pairRank === undefined) return 0.4 + (0.5 * (8 - Math.max(...low))) / 5 + (suited === 1 ? 0.05 : 0);
    if (pairRank !== undefined) return 0.3 + (0.3 * (pairRank - 2)) / 12;
    return 0.05 + (suited === 1 ? 0.1 : 0) + (low.length === 2 ? 0.1 : 0);
  }
  if (trips) return 1;
  if (pairRank !== undefined) return 0.5 + (0.4 * (pairRank - 2)) / 12;
  if (suited === 1) return 0.45 + (0.15 * (hi - 2)) / 12;
  if (straighty) return 0.35 + (0.1 * (hi - 2)) / 12;
  return 0.05 + (0.3 * (hi - 2)) / 12 + (suited === 2 ? 0.05 : 0);
}

/**
 * Draw games: five cards (Badugi: four) dealt face down, no board. Between
 * betting rounds each player still in may throw away any of their cards and
 * draw that many new ones. The lowest hand wins.
 *
 * - draw27: No-Limit 2-7 Single Draw (one draw). Deuce-to-seven: aces are
 *   high, straights and flushes count against a hand. The nuts: 7-5-4-3-2.
 * - triple27: Limit 2-7 Triple Draw (three draws), the same hands.
 * - tripleA5: Limit A-5 Triple Draw: ace-to-five, as Razz: aces low,
 *   straights and flushes don't count. The nuts: 5-4-3-2-A (the wheel).
 * - badugi: Limit Badugi, triple draw with four cards: the best hand is the
 *   most cards of different suits and different ranks (a badugi is all four),
 *   then the lowest, aces low. The nuts: 4-3-2-A of four suits.
 * - draw5: Pot-Limit Five-Card Double Draw High, two draws, the best high
 *   hand wins (as Hold'em ranks five cards).
 * - badeucy: Limit Badeucy, triple draw with five cards, the pot split: half
 *   to the best 2-7 low of the five, half to the best Badugi of four of them,
 *   with aces high in both (a deuce is the best card).
 * - badacey: Limit Badacey, the same with ace-to-five: half to the best A-5
 *   low, half to the best Badugi, aces low in both.
 */
import type { Card } from "./cards";
import type { LowHand } from "./games";
import { describeHand, rankHand } from "./handRank";
import { rankRazz } from "./stud";

export type DrawGame = "draw27" | "triple27" | "tripleA5" | "badugi" | "draw5" | "badeucy" | "badacey";
export const DRAW_GAMES: readonly DrawGame[] = ["draw27", "triple27", "tripleA5", "badugi", "draw5", "badeucy", "badacey"];
export const isDraw = (game: string | undefined): game is DrawGame => DRAW_GAMES.includes(game as DrawGame);
/** How many times players draw: once in Single Draw and Five Card Draw, three times in the triple draws, Badugi, Badeucy and Badacey. */
export const drawRounds = (game: DrawGame): 1 | 2 | 3 => (game === "draw27" ? 1 : game === "draw5" ? 2 : 3);

/** What a draw game's betting rounds are called, by how many draws the hand has. */
export function drawStreetName(draws: number, street: string): string {
  if (street === "preflop") return "Before the draw";
  if (draws === 1) return "After the draw";
  if (draws === 2) return street === "turn" ? "First draw" : "Second draw";
  return ({ flop: "First draw", turn: "Second draw", river: "Third draw" } as Record<string, string>)[street] ?? street;
}
/** Cards in a hand: four in Badugi, five in the others. */
export const drawCardCount = (game: DrawGame) => (game === "badugi" ? 4 : 5);
/** The draw games whose pot is split between a low and a Badugi. */
export const isSplitDraw = (game: string | undefined): game is "badeucy" | "badacey" => game === "badeucy" || game === "badacey";
/** Whether the game counts aces high: 2-7 (and its Badeucy) and Five Card Draw; low in A-5, Badugi and Badacey. */
export const acesHigh = (game: DrawGame) => game === "draw27" || game === "triple27" || game === "badeucy" || game === "draw5";

const aceLow = (c: Card) => (c.rank === 14 ? 1 : c.rank);

/**
 * Deuce-to-seven: the five cards as a high hand with aces only high (A-2-3-4-5
 * is no straight, just ace high), scored so that lower is better. Category
 * first (no pair, pair, two pair, trips, straight, flush, full house, quads,
 * straight flush), then the ranks that decide it, most important first.
 */
export function rank27(five: readonly Card[]): LowHand {
  const counts = new Map<number, number>();
  for (const c of five) counts.set(c.rank, (counts.get(c.rank) ?? 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const flush = five.every((c) => c.suit === five[0]!.suit);
  const distinct = groups.length === 5;
  const straight = distinct && groups[0]![0] - groups[4]![0] === 4;
  const top = groups[0]![1];
  const second = groups[1]?.[1] ?? 0;
  const category =
    straight && flush ? 8 : top === 4 ? 7 : top === 3 && second === 2 ? 6 : flush ? 5 : straight ? 4 : top === 3 ? 3 : top === 2 && second === 2 ? 2 : top === 2 ? 1 : 0;
  let score = category;
  for (let i = 0; i < 5; i++) score = score * 16 + (groups[i]?.[0] ?? 0);
  const ranks = groups.flatMap(([r, n]) => new Array<number>(n).fill(r));
  return { ranks, score, cards: five.slice() };
}

/** Ace-to-five: Razz's low of five cards (aces low; straights and flushes don't count; pairs do). */
export function rankA5(five: readonly Card[]): LowHand {
  return rankRazz(five);
}

/**
 * Badugi: the best set of cards with no two of a suit and no two of a rank
 * (four is a badugi; with a pair or two of a suit, the best three or two or
 * one). More cards always beat fewer; then the lowest top card, and so on
 * down, aces low (aces high in Badeucy: `aceHigh`). Lower score wins. Given
 * five cards (Badeucy, Badacey), the best Badugi of any four of them.
 */
export function rankBadugi(four: readonly Card[], aceHigh = false): LowHand {
  let best: { cards: Card[]; ranks: number[]; score: number } | null = null;
  const n = four.length;
  const value = aceHigh ? (c: Card) => c.rank : aceLow;
  for (let mask = 1; mask < 1 << n; mask++) {
    const cards = four.filter((_, i) => mask & (1 << i));
    if (cards.length > 4) continue;
    if (new Set(cards.map((c) => c.suit)).size !== cards.length) continue;
    if (new Set(cards.map(value)).size !== cards.length) continue;
    const ranks = cards.map(value).sort((a, b) => b - a);
    let score = 4 - cards.length;
    for (let i = 0; i < 4; i++) score = score * 16 + (ranks[i] ?? 0);
    if (!best || score < best.score) best = { cards, ranks, score };
  }
  return best!;
}

/**
 * The hand a draw player holds, scored so that lower wins. Five Card Draw's
 * high hand comes negated (its `ranks` the hand's ranks high to low). Badeucy
 * and Badacey: the low half (2-7, A-5); their Badugi half is `rankBadugiHalf`.
 */
export function rankDraw(game: DrawGame, hand: readonly Card[]): LowHand {
  if (game === "badugi") return rankBadugi(hand);
  if (game === "draw5") {
    const high = rankHand(hand);
    return { ranks: hand.map((c) => c.rank).sort((a, b) => b - a), score: -high.score, cards: hand.slice() };
  }
  return game === "tripleA5" || game === "badacey" ? rankA5(hand) : rank27(hand);
}

/** Badeucy and Badacey: the Badugi half (the best Badugi of four of the five cards; aces high in Badeucy). */
export const rankBadugiHalf = (game: "badeucy" | "badacey", hand: readonly Card[]): LowHand => rankBadugi(hand, game === "badeucy");

/** Just the score (lower wins), for bots' estimates. */
export const drawScore = (game: DrawGame, hand: readonly Card[]) => rankDraw(game, hand).score;

const LABEL: Record<number, string> = { 1: "A", 10: "T", 11: "J", 12: "Q", 13: "K", 14: "A" };
const label = (r: number) => LABEL[r] ?? String(r);
const PLURAL: Record<number, string> = { 1: "aces", 2: "deuces", 3: "threes", 4: "fours", 5: "fives", 6: "sixes", 7: "sevens", 8: "eights", 9: "nines", 10: "tens", 11: "jacks", 12: "queens", 13: "kings", 14: "aces" };
const ONE: Record<number, string> = { 1: "ace", 2: "deuce", 3: "three", 4: "four", 5: "five", 6: "six", 7: "seven", 8: "eight", 9: "nine", 10: "ten", 11: "jack", 12: "queen", 13: "king", 14: "ace" };

/** The hand as players say it: "7-5-4-3-2", "Pair of nines", "Badugi 8-5-3-A", "Three-card 7-4-2". */
export function describeDraw(game: DrawGame, low: LowHand): string {
  const r = low.ranks;
  if (game === "draw5") return describeHand(rankHand(low.cards));
  if (game === "badugi") {
    const name = ["One-card", "Two-card", "Three-card", "Badugi"][r.length - 1]!;
    return `${name} ${r.map(label).join("-")}`;
  }
  const counts = new Map<number, number>();
  for (const x of r) counts.set(x, (counts.get(x) ?? 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const [g1, g2] = groups;
  if (game === "draw27" || game === "triple27" || game === "badeucy") {
    const category = Math.floor(low.score / 16 ** 5);
    if (category === 8) return `Straight flush, ${ONE[g1![0]]} high`;
    if (category === 5) return `Flush, ${r.map(label).join("-")}`;
    if (category === 4) return `Straight, ${ONE[g1![0]]} high`;
  }
  if (g1![1] === 4) return `Four ${PLURAL[g1![0]]}`;
  if (g1![1] === 3) return g2?.[1] === 2 ? `${cap(PLURAL[g1![0]]!)} full of ${PLURAL[g2[0]]}` : `Three ${PLURAL[g1![0]]}`;
  if (g1![1] === 2) return g2?.[1] === 2 ? `Two pair, ${PLURAL[g1![0]]} and ${PLURAL[g2[0]]}` : `Pair of ${PLURAL[g1![0]]}`;
  return r.map(label).join("-");
}

const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/** A Badugi half in words ("Badugi 8-5-3-2", "Three-card 7-4-2"): Badeucy's and Badacey's other half. */
export const describeBadugi = (low: LowHand) => describeDraw("badugi", low);

/** The game's name, for the table and logs. */
export const DRAW_NAMES: Record<DrawGame, string> = {
  draw27: "2-7 Single Draw",
  triple27: "2-7 Triple Draw",
  tripleA5: "A-5 Triple Draw",
  badugi: "Badugi",
  draw5: "Five-Card Double Draw",
  badeucy: "Badeucy",
  badacey: "Badacey",
};

/**
 * 0 to 1: how good a draw hand is as it stands (made hands by their top card,
 * pairs and worse near the bottom). For hand logs, reads and bots' first look.
 */
export function drawStrength(game: DrawGame, hand: readonly Card[]): number {
  // Five Card Draw: the high hand, on Hold'em's scale (category, then the top card).
  if (game === "draw5") {
    const high = rankHand(hand);
    return Number(Math.min(1, (high.category + (high.tiebreak[0]! - 2) / 13) / 9 + (high.category >= 1 ? 0.15 : 0)).toFixed(4));
  }
  // Badeucy and Badacey: half for each half of the pot.
  if (isSplitDraw(game)) {
    const lowHalf = drawStrength(game === "badeucy" ? "triple27" : "tripleA5", hand);
    const bad = rankBadugiHalf(game, hand);
    const top = game === "badeucy" ? bad.ranks[0]! - 1 : bad.ranks[0]!;
    const badHalf = bad.ranks.length === 4 ? 0.62 + ((13 - top) / 9) * 0.38 : bad.ranks.length === 3 ? 0.18 + ((13 - top) / 10) * 0.32 : 0.05;
    return Number(Math.max(0, Math.min(1, (lowHalf + badHalf) / 2)).toFixed(4));
  }
  const low = rankDraw(game, hand);
  const r = low.ranks;
  const clamp = (x: number) => Number(Math.max(0, Math.min(1, x)).toFixed(4));
  if (game === "badugi") {
    const top = r[0]!;
    if (r.length === 4) return clamp(0.62 + ((13 - top) / 9) * 0.38 - (r[1]! - 3) * 0.004);
    if (r.length === 3) return clamp(0.18 + ((13 - top) / 10) * 0.32);
    return clamp(r.length === 2 ? 0.04 + ((13 - top) / 12) * 0.1 : 0);
  }
  if (game === "tripleA5") {
    if (new Set(r).size < 5) return clamp(0.12 - (5 - new Set(r).size) * 0.04);
    const TOP: Record<number, number> = { 5: 0.99, 6: 0.94, 7: 0.86, 8: 0.75, 9: 0.62, 10: 0.48, 11: 0.36, 12: 0.26, 13: 0.17 };
    return clamp((TOP[r[0]!] ?? 0.1) - (r[1]! - 4) * 0.008);
  }
  const category = Math.floor(low.score / 16 ** 5);
  if (category >= 4) return 0.03;
  if (category > 0) return clamp(0.14 - category * 0.04 - (r[0]! - 2) * 0.004);
  const TOP: Record<number, number> = { 7: 0.98, 8: 0.9, 9: 0.79, 10: 0.64, 11: 0.5, 12: 0.38, 13: 0.27, 14: 0.17 };
  return clamp((TOP[r[0]!] ?? 0.1) - (r[1]! - 5) * 0.01);
}

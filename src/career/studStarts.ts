/**
 * Stud starting hands in groups, for the career page: your first three cards
 * (two down, one up) put in the group a Stud player would name them by.
 *
 * Seven Card Stud: rolled up, then pairs by size, three to a flush or a
 * straight, high cards. Razz: by the highest of three different cards (the ace
 * low), a pair worst. Stud Hi-Lo: rolled up, aces, three low cards, low pairs
 * and the rest.
 */
import type { Card } from "../engine/cards";
import type { GameKind } from "../engine/games";
import { isStud } from "../engine/stud";
import { isDraw, rankDraw, type DrawGame } from "../engine/draw";
import { dealHand, type Hand } from "../engine/hand";

/** A player's cards as dealt: in draw games the hand changes, so it is dealt again from the hand's seed. */
export const dealtCards = (hand: Hand, seat: number): readonly Card[] => (isDraw(hand.config.game) ? dealHand(hand.config).holeCards[seat]! : hand.holeCards[seat]!);

/** Each Stud game's groups, best first. */
export const STUD_GROUPS: Record<"stud" | "stud8" | "razz", readonly string[]> = {
  stud: ["Rolled up", "Big pair (J–A)", "Middle pair (7–10)", "Small pair (2–6)", "Three to a flush", "Three to a straight", "Two big cards (Q+)", "Other"],
  razz: ["Three to a 5", "Three to a 6", "Three to a 7", "Three to an 8", "Three to a 9 or 10", "Jack or worse", "A pair"],
  stud8: ["Rolled up", "Aces", "Three low to a 6", "Three low to an 8", "Low pair, low card", "Other pair", "Two low cards", "Other"],
};

const low = (c: Card) => (c.rank === 14 ? 1 : c.rank);

/** The group three starting cards fall in. */
export function studGroup(game: GameKind, three: readonly Card[]): string {
  const ranks = three.map((c) => c.rank);
  const counts = new Map<number, number>();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
  const trips = [...counts.values()].some((n) => n === 3);
  const pair = [...counts.entries()].find(([, n]) => n === 2)?.[0];
  if (game === "razz") {
    if (pair !== undefined || trips) return "A pair";
    const top = Math.max(...three.map(low));
    return top <= 5 ? "Three to a 5" : top === 6 ? "Three to a 6" : top === 7 ? "Three to a 7" : top === 8 ? "Three to an 8" : top <= 10 ? "Three to a 9 or 10" : "Jack or worse";
  }
  if (trips) return "Rolled up";
  if (game === "stud8") {
    if (pair === 14) return "Aces";
    const lows = three.map(low).filter((r) => r <= 8);
    const distinct = new Set(lows).size;
    if (pair === undefined && distinct === 3) return Math.max(...lows) <= 6 ? "Three low to a 6" : "Three low to an 8";
    if (pair !== undefined) return pair <= 8 && distinct >= 2 ? "Low pair, low card" : "Other pair";
    return distinct === 2 ? "Two low cards" : "Other";
  }
  if (pair !== undefined) return pair >= 11 ? "Big pair (J–A)" : pair >= 7 ? "Middle pair (7–10)" : "Small pair (2–6)";
  if (new Set(three.map((c) => c.suit)).size === 1) return "Three to a flush";
  const sorted = [...ranks].sort((a, b) => a - b);
  const wheel = sorted.map((r) => (r === 14 ? 1 : r)).sort((a, b) => a - b);
  if (sorted[2]! - sorted[0]! <= 4 || wheel[2]! - wheel[0]! <= 4) return "Three to a straight";
  if (ranks.filter((r) => r >= 12).length >= 2) return "Two big cards (Q+)";
  return "Other";
}

/** A hand's starting group, as the career grid keys it: the Hold'em class as it was, "stud:Rolled up" for Stud. */
export const studKey = (game: GameKind, group: string) => `${game}:${group}`;

/**
 * Draw games: the group a hand falls in as dealt, by its best cards now
 * ("Pat 8 or better", "Four to a 7", "Three-card Badugi to a 7"). Kept apart
 * from Hold'em's classes by the game's name, as Stud is.
 */
export function drawGroup(game: DrawGame, hand: readonly Card[]): string {
  const low = rankDraw(game, hand);
  if (game === "badugi") {
    if (low.ranks.length === 4) return "Badugi dealt";
    if (low.ranks.length === 3) return low.ranks[0]! <= 7 ? "Three-card to a 7" : "Three-card, 8 or worse";
    return "Two cards or fewer";
  }
  const made = new Set(low.ranks).size === 5 && (game === "tripleA5" || Math.floor(low.score / 16 ** 5) === 0);
  if (made && low.ranks[0]! <= 8) return "Pat 8 or better";
  if (made && low.ranks[0]! <= 10) return "Pat 9 or 10";
  // Draws: the most different cards of 7 or lower (aces low in A-5 only).
  const val = (c: Card) => (c.rank === 14 ? (game === "tripleA5" ? 1 : 14) : c.rank);
  const smooth = new Set(hand.map(val).filter((r) => r <= 7 && (game === "tripleA5" || r >= 2))).size;
  return smooth >= 4 ? "Four to a 7" : smooth === 3 ? "Three to a 7" : "Two or fewer to a 7";
}

/** The games the career page knows, by the hand log's name for them. */
export const VARIANT_GAME: Record<string, GameKind> = {
  NLHE: "holdem", LHE: "holdem", PLO: "omaha", PLO8: "omaha8", LO: "omaha", O8: "omaha8", PLO5: "omaha5", BIGO: "bigO", STUD: "stud", STUD8: "stud8", RAZZ: "razz", "27SD": "draw27", "27TD": "triple27", A5TD: "tripleA5", BADUGI: "badugi",
};

/** Names for each game on the career page. */
export const GAME_NAMES: Record<GameKind, string> = {
  holdem: "Hold'em", omaha: "Omaha", omaha8: "Omaha Hi-Lo", omaha5: "5-card PLO", bigO: "Big O", stud: "Stud", stud8: "Stud Hi-Lo", razz: "Razz", draw27: "2-7 Single Draw", triple27: "2-7 Triple Draw", tripleA5: "A-5 Triple Draw", badugi: "Badugi",
};

export const isStudGame = (game: GameKind) => isStud(game);

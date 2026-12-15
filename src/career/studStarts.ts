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
import { isHiLo, isOmaha } from "../engine/games";
import { isStud } from "../engine/stud";
import { isDraw, rankDraw, type DrawGame } from "../engine/draw";
import { dealHand, type Hand } from "../engine/hand";

/** A player's cards as dealt: in draw games the hand changes, so it is dealt again from the hand's seed. */
export const dealtCards = (hand: Hand, seat: number): readonly Card[] => (isDraw(hand.config.game) ? dealHand(hand.config).holeCards[seat]! : hand.holeCards[seat]!);

/** Each Stud game's groups, best first. */
export type StudGame = "stud" | "stud8" | "studHL" | "razz" | "razz27";
export const STUD_GROUPS: Record<StudGame, readonly string[]> = {
  stud: ["Rolled up", "Big pair (J–A)", "Middle pair (7–10)", "Small pair (2–6)", "Three to a flush", "Three to a straight", "Two big cards (Q+)", "Other"],
  razz: ["Three to a 5", "Three to a 6", "Three to a 7", "Three to an 8", "Three to a 9 or 10", "Jack or worse", "A pair"],
  razz27: ["Three to a 7", "Three to an 8", "Three to a 9", "Three to a 10", "Jack or worse", "A pair"],
  stud8: ["Rolled up", "Aces", "Three low to a 6", "Three low to an 8", "Low pair, low card", "Other pair", "Two low cards", "Other"],
  studHL: ["Rolled up", "Aces", "Three low to a 6", "Three low to an 8", "Low pair, low card", "Other pair", "Two low cards", "Other"],
};

const low = (c: Card) => (c.rank === 14 ? 1 : c.rank);

/** The group three starting cards fall in. */
export function studGroup(game: GameKind, three: readonly Card[]): string {
  const ranks = three.map((c) => c.rank);
  const counts = new Map<number, number>();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
  const trips = [...counts.values()].some((n) => n === 3);
  const pair = [...counts.entries()].find(([, n]) => n === 2)?.[0];
  if (game === "razz27") {
    // Aces high: the ace is the worst card, a deuce the best.
    if (pair !== undefined || trips) return "A pair";
    const top = Math.max(...ranks);
    return top <= 7 ? "Three to a 7" : top === 8 ? "Three to an 8" : top === 9 ? "Three to a 9" : top === 10 ? "Three to a 10" : "Jack or worse";
  }
  if (game === "razz") {
    if (pair !== undefined || trips) return "A pair";
    const top = Math.max(...three.map(low));
    return top <= 5 ? "Three to a 5" : top === 6 ? "Three to a 6" : top === 7 ? "Three to a 7" : top === 8 ? "Three to an 8" : top <= 10 ? "Three to a 9 or 10" : "Jack or worse";
  }
  if (trips) return "Rolled up";
  if (game === "stud8" || game === "studHL") {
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
  if (game === "draw5") return draw5Group(hand);
  const low = rankDraw(game, hand);
  if (game === "badugi") {
    if (low.ranks.length === 4) return "Badugi dealt";
    if (low.ranks.length === 3) return low.ranks[0]! <= 7 ? "Three-card to a 7" : "Three-card, 8 or worse";
    return "Two cards or fewer";
  }
  const aceLow = game === "tripleA5" || game === "badacey";
  const made = new Set(low.ranks).size === 5 && (aceLow || Math.floor(low.score / 16 ** 5) === 0);
  if (made && low.ranks[0]! <= 8) return "Pat 8 or better";
  if (made && low.ranks[0]! <= 10) return "Pat 9 or 10";
  // Draws: the most different cards of 7 or lower (aces low in A-5 only).
  const val = (c: Card) => (c.rank === 14 ? (aceLow ? 1 : 14) : c.rank);
  const smooth = new Set(hand.map(val).filter((r) => r <= 7 && (aceLow || r >= 2))).size;
  return smooth >= 4 ? "Four to a 7" : smooth === 3 ? "Three to a 7" : "Two or fewer to a 7";
}

/** Five Card Draw's groups: the hand as dealt, by what it is and what it draws to. */
function draw5Group(hand: readonly Card[]): string {
  const counts = new Map<number, number>();
  for (const c of hand) counts.set(c.rank, (counts.get(c.rank) ?? 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const flush = hand.every((c) => c.suit === hand[0]!.suit);
  const ranks = [...counts.keys()].sort((a, b) => a - b);
  const straight = ranks.length === 5 && (ranks[4]! - ranks[0]! === 4 || ranks.join() === "2,3,4,5,14");
  if (straight || flush || groups[0]![1] >= 4 || (groups[0]![1] === 3 && groups[1]![1] === 2)) return "Pat hand (straight or better)";
  if (groups[0]![1] === 3 || (groups[0]![1] === 2 && groups[1]![1] === 2)) return "Trips or two pair";
  if (groups[0]![1] === 2) return groups[0]![0] >= 11 ? "Pair of jacks or better" : "Small pair";
  const suits = new Map<string, number>();
  for (const c of hand) suits.set(c.suit, (suits.get(c.suit) ?? 0) + 1);
  const withLowAce = ranks.includes(14) ? [1, ...ranks] : ranks;
  const fourStraight = withLowAce.some((lo) => withLowAce.filter((r) => r >= lo && r <= lo + 4).length >= 4);
  if ([...suits.values()].some((n) => n >= 4) || fourStraight) return "Four to a flush or straight";
  if (ranks.includes(14) || ranks.includes(13)) return "Ace or king high";
  return "Other";
}

/** Each draw game's groups (`drawGroup`), best first. */
export const DRAW_GROUPS: Record<DrawGame, readonly string[]> = {
  draw27: ["Pat 8 or better", "Pat 9 or 10", "Four to a 7", "Three to a 7", "Two or fewer to a 7"],
  triple27: ["Pat 8 or better", "Pat 9 or 10", "Four to a 7", "Three to a 7", "Two or fewer to a 7"],
  tripleA5: ["Pat 8 or better", "Pat 9 or 10", "Four to a 7", "Three to a 7", "Two or fewer to a 7"],
  badugi: ["Badugi dealt", "Three-card to a 7", "Three-card, 8 or worse", "Two cards or fewer"],
  draw5: ["Pat hand (straight or better)", "Trips or two pair", "Pair of jacks or better", "Small pair", "Four to a flush or straight", "Ace or king high", "Other"],
  badeucy: ["Pat 8 or better", "Pat 9 or 10", "Four to a 7", "Three to a 7", "Two or fewer to a 7"],
  badacey: ["Pat 8 or better", "Pat 9 or 10", "Four to a 7", "Three to a 7", "Two or fewer to a 7"],
};

/** Omaha's groups, best first: high (PLO, 5-card PLO) and hi-lo (Omaha Hi-Lo, Big O). */
export const OMAHA_GROUPS = {
  high: ["Aces", "Big pair, double-suited", "Rundown, double-suited", "Big pair (K–J)", "Rundown", "Suited ace", "Double-suited", "Small pair (10 or lower)", "Other"],
  hiLo: ["A-2 and another low card", "A-2", "A-3 and another low card", "Aces", "Three low cards", "Ace and a low card", "Big cards (10 and up)", "Other"],
} as const;

/**
 * Omaha starting hands in the groups an Omaha player names them by (four or
 * five cards). High: aces, big pairs, rundowns (four cards within five ranks),
 * suits (double-suited: two cards each of two suits; a suited ace). Hi-lo: the
 * low cards (8 or lower, the ace low) and A-2 first.
 */
export function omahaGroup(game: GameKind, cards: readonly Card[]): string {
  const counts = new Map<number, number>();
  for (const c of cards) counts.set(c.rank, (counts.get(c.rank) ?? 0) + 1);
  const pairs = [...counts.entries()].filter(([, n]) => n >= 2).map(([r]) => r);
  const bySuit = new Map<string, number>();
  for (const c of cards) bySuit.set(c.suit, (bySuit.get(c.suit) ?? 0) + 1);
  const suited = [...bySuit.values()].filter((n) => n >= 2).length;
  const aceSuited = cards.some((a) => a.rank === 14 && cards.some((c) => c !== a && c.suit === a.suit));
  if (isHiLo(game)) {
    const lows = new Set(cards.map((c) => (c.rank === 14 ? 1 : c.rank)).filter((r) => r <= 8));
    if (lows.has(1) && lows.has(2)) return lows.size >= 3 ? "A-2 and another low card" : "A-2";
    if (lows.has(1) && lows.has(3) && lows.size >= 3) return "A-3 and another low card";
    if (pairs.includes(14)) return "Aces";
    if (!lows.has(1) && lows.size >= 3) return "Three low cards";
    if (lows.has(1) && lows.size >= 2) return "Ace and a low card";
    if (cards.filter((c) => c.rank >= 10).length >= 4) return "Big cards (10 and up)";
    return "Other";
  }
  // A rundown: four different ranks inside a span of five (an ace can play low).
  const distinct = [...new Set(cards.map((c) => c.rank))];
  const withLowAce = distinct.includes(14) ? [...distinct, 1] : distinct;
  const rundown = withLowAce.some((lo) => withLowAce.filter((r) => r >= lo && r <= lo + 4).length >= 4);
  const bigPair = pairs.some((r) => r >= 11 && r <= 13);
  if (pairs.includes(14)) return "Aces";
  if (bigPair && suited >= 2) return "Big pair, double-suited";
  if (rundown && suited >= 2) return "Rundown, double-suited";
  if (bigPair) return "Big pair (K–J)";
  if (rundown) return "Rundown";
  if (aceSuited) return "Suited ace";
  if (suited >= 2) return "Double-suited";
  if (pairs.length) return "Small pair (10 or lower)";
  return "Other";
}

/** A game's starting-hand groups, best first; null for Hold'em (its 169 classes and the 13 × 13 grid). */
export function groupsOf(game: GameKind): readonly string[] | null {
  if (isStud(game)) return STUD_GROUPS[game as StudGame];
  if (isDraw(game)) return DRAW_GROUPS[game as DrawGame];
  if (isOmaha(game)) return isHiLo(game) ? OMAHA_GROUPS.hiLo : OMAHA_GROUPS.high;
  return null;
}

/** A starting hand's class or group in its own game: "AKs" in Hold'em, "Rundown" in Omaha, "Rolled up" in Stud. */
export function startingClass(game: GameKind, cards: readonly Card[], dealt: readonly Card[] = cards): string {
  if (isStud(game)) return studGroup(game, cards.slice(0, 3));
  if (isDraw(game)) return drawGroup(game as DrawGame, dealt);
  if (isOmaha(game)) return omahaGroup(game, cards);
  return handClassOf(cards);
}

/** Two hole cards as their Hold'em class ("AKs"), as `analytics.handClass` (kept here to avoid a cycle). */
function handClassOf(cards: readonly Card[]): string {
  const L: Record<number, string> = { 14: "A", 13: "K", 12: "Q", 11: "J", 10: "T" };
  const lab = (r: number) => L[r] ?? String(r);
  const [a, b] = cards[0]!.rank >= cards[1]!.rank ? [cards[0]!, cards[1]!] : [cards[1]!, cards[0]!];
  if (a.rank === b.rank) return lab(a.rank) + lab(b.rank);
  return lab(a.rank) + lab(b.rank) + (a.suit === b.suit ? "s" : "o");
}

/** The games the career page knows, by the hand log's name for them. */
export const VARIANT_GAME: Record<string, GameKind> = {
  NLHE: "holdem", LHE: "holdem", PLHE: "holdem", STUDHL: "studHL", RAZZ27: "razz27", PL27TD: "triple27", "5CD": "draw5", BADEUCY: "badeucy", BADACEY: "badacey", PLO: "omaha", PLO8: "omaha8", LO: "omaha", O8: "omaha8", PLO5: "omaha5", BIGO: "bigO", STUD: "stud", STUD8: "stud8", RAZZ: "razz", "27SD": "draw27", "27TD": "triple27", A5TD: "tripleA5", BADUGI: "badugi",
  SHORTDECK: "shortDeck", PINEAPPLE: "pineapple", FUSION: "fusion", SWAP: "swap", WATERMELON: "watermelon",
};

/** Names for each game on the career page. */
export const GAME_NAMES: Record<GameKind, string> = {
  holdem: "Hold'em", omaha: "Omaha", omaha8: "Omaha Hi-Lo", omaha5: "5-card PLO", bigO: "Big O", stud: "Stud", stud8: "Stud Hi-Lo", razz: "Razz", draw27: "2-7 Single Draw", triple27: "2-7 Triple Draw", tripleA5: "A-5 Triple Draw", badugi: "Badugi",
  studHL: "Stud Hi-Lo Regular", razz27: "2-7 Razz", draw5: "Five-Card Double Draw", badeucy: "Badeucy", badacey: "Badacey",
  shortDeck: "Short Deck", pineapple: "Crazy Pineapple", fusion: "Pot-Limit Fusion", swap: "Swap Hold'em", watermelon: "Watermelon",
};

/** Names for each game in the analytics, a PLO bomb pot apart from PLO. */
export const STAT_GAME_NAMES: Record<GameKind | "omahaBomb", string> = { ...GAME_NAMES, omahaBomb: "PLO Bomb Pot" };

export const isStudGame = (game: GameKind) => isStud(game);

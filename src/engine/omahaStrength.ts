/**
 * How good an Omaha starting hand is, before the flop.
 *
 * Omaha hands run close (aces with junk are only about 60% against a random
 * hand), so what matters is how well the cards work together: a high pair,
 * cards of the same suit (best with the ace, for the nut flush), cards close
 * enough in rank to make straights, and no "dangler" that helps nothing. In
 * hi-lo the low cards count too: ace-deuce above all, with a third low card as
 * protection against being counterfeited.
 *
 * `omahaFeatures` measures those things; `omahaScore` weighs them (weights
 * fitted to each card's share of the pot in three-way all-ins, see
 * src/cli/omahaFit.ts); `omahaPercentile` places a hand among all deals.
 */
import { createDeck, type Card } from "./cards";
import { holeCardCount, isHiLo, lowScoreHole, type GameKind } from "./games";
import { scoreFive } from "./handRank";
import { strengthNow } from "./handStrength";
import { createRng } from "./rng";

/** A card's value from 0 (deuce) to 1 (ace). */
const value = (rank: number) => (rank - 2) / 12;

export const FEATURES = [
  "bias",
  "topPair", // value of the best pair (0 if none), 1 for aces
  "aces", // 1 with a pair of aces
  "secondPair", // value of the second pair (double paired)
  "trips", // 1 with three or more of a rank (the extra cards are dead)
  "suitedTop", // value of the highest card that has a suit-mate
  "nutSuit", // 1 with an ace that has a suit-mate (the nut flush)
  "suitedPairs", // suits with two or more cards: 2 is double suited
  "overSuited", // cards beyond two in a suit (they block your own flush)
  "window", // most different ranks within any five in a row (straights), 0-3 scaled
  "connectors", // two-card combos close enough for one straight
  "highCards", // average card value
  "broadway", // cards ten or higher, as a share
  "danglers", // cards that pair, suit and connect with nothing
  "lowCards", // different ranks eight or lower (ace low), as a share
  "aceDeuce", // ace and deuce together
  "aceTrey", // ace and trey (no deuce)
  "deuceTrey", // deuce and trey, no ace
  "lowProtect", // a third different low card with ace-deuce or ace-trey
  "aceLowSuited", // the ace with a suit-mate and a low partner
] as const;

/** The features of a hand, in `FEATURES` order. */
export function omahaFeatures(hole: readonly Card[]): number[] {
  const n = hole.length;
  const counts = new Map<number, number>();
  for (const c of hole) counts.set(c.rank, (counts.get(c.rank) ?? 0) + 1);
  const pairRanks = [...counts.entries()].filter(([, k]) => k >= 2).map(([r]) => r).sort((a, b) => b - a);
  const topPair = pairRanks.length ? value(pairRanks[0]!) : 0;
  const secondPair = pairRanks.length > 1 ? value(pairRanks[1]!) : 0;
  const trips = [...counts.values()].some((k) => k >= 3) ? 1 : 0;

  const bySuit = new Map<string, Card[]>();
  for (const c of hole) bySuit.set(c.suit, [...(bySuit.get(c.suit) ?? []), c]);
  let suitedTop = 0;
  let nutSuit = 0;
  let suitedPairs = 0;
  let overSuited = 0;
  for (const cards of bySuit.values()) {
    if (cards.length < 2) continue;
    suitedPairs++;
    overSuited += cards.length - 2;
    const top = Math.max(...cards.map((c) => c.rank));
    suitedTop = Math.max(suitedTop, value(top));
    if (top === 14) nutSuit = 1;
  }

  // Straights: the ace plays high and low.
  const ranks = new Set<number>(hole.map((c) => c.rank));
  if (ranks.has(14)) ranks.add(1);
  let window = 0;
  for (let low = 1; low <= 10; low++) {
    let k = 0;
    for (let r = low; r < low + 5; r++) if (ranks.has(r)) k++;
    window = Math.max(window, k);
  }
  const distinct = [...new Set(hole.map((c) => c.rank))];
  let connectors = 0;
  for (let i = 0; i < distinct.length; i++)
    for (let j = i + 1; j < distinct.length; j++) {
      const a = distinct[i]!;
      const b = distinct[j]!;
      const gap = Math.min(Math.abs(a - b), a === 14 || b === 14 ? Math.abs((a === 14 ? 1 : a) - (b === 14 ? 1 : b)) : 99);
      if (gap >= 1 && gap <= 4) connectors += gap === 1 ? 1 : gap === 2 ? 0.8 : gap === 3 ? 0.55 : 0.3;
    }

  const highCards = hole.reduce((s, c) => s + value(c.rank), 0) / n;
  const broadway = hole.filter((c) => c.rank >= 10).length / n;
  let danglers = 0;
  for (const c of hole) {
    const others = hole.filter((x) => x !== c);
    const pairs = others.some((x) => x.rank === c.rank);
    const suits = others.some((x) => x.suit === c.suit);
    const near = others.some((x) => {
      const d = Math.abs(x.rank - c.rank);
      const dLow = Math.abs((x.rank === 14 ? 1 : x.rank) - (c.rank === 14 ? 1 : c.rank));
      return Math.min(d, dLow) <= 4;
    });
    if (!pairs && !suits && !near) danglers++;
  }

  const lowRanks = new Set<number>(hole.map((c) => (c.rank === 14 ? 1 : c.rank)).filter((r) => r <= 8));
  const has = (r: number) => lowRanks.has(r);
  const aceDeuce = has(1) && has(2) ? 1 : 0;
  const aceTrey = has(1) && has(3) && !has(2) ? 1 : 0;
  const deuceTrey = has(2) && has(3) && !has(1) ? 1 : 0;
  const lowProtect = (aceDeuce || aceTrey) && lowRanks.size >= 3 ? 1 : 0;
  const ace = hole.find((c) => c.rank === 14 && hole.some((x) => x !== c && x.suit === c.suit));
  const aceLowSuited = ace && lowRanks.size >= 2 ? 1 : 0;

  return [
    1,
    topPair,
    pairRanks[0] === 14 ? 1 : 0,
    secondPair,
    trips,
    suitedTop,
    nutSuit,
    suitedPairs,
    overSuited,
    Math.max(0, window - 1) / 3,
    connectors / 3,
    highCards,
    broadway,
    danglers,
    lowRanks.size / n,
    aceDeuce,
    aceTrey,
    deuceTrey,
    lowProtect,
    aceLowSuited,
  ];
}

/** Which weights a game uses. */
type WeightSet = "omaha" | "omaha8" | "omaha5" | "bigO";
const weightSet = (game: GameKind): WeightSet => (game === "omaha8" || game === "omaha5" || game === "bigO" ? game : "omaha");

/**
 * Fitted weights, by game: each feature's part in a hand's share of a
 * three-way all-in pot (6,000 hands, 400 deals each; src/cli/omahaFit.ts).
 * They rank hands about as the real shares do (rank correlation 0.88 in
 * Omaha, 0.87 five-card, 0.81 Omaha Hi-Lo, 0.84 Big O).
 */
export const FITTED: Record<WeightSet, readonly number[]> = {
  omaha: [0.1928, 0.0795, 0.0275, 0.043, -0.0887, 0.0084, 0.0012, 0.0321, -0.0119, -0.0089, 0.0361, 0.1331, 0.0316, -0.0057, -0.0128, -0.0057, 0.0036, -0.0194, -0.0129, 0.0144],
  omaha8: [0.1853, 0.0404, 0.0509, 0.0395, -0.0747, -0.0073, -0.0075, 0.0225, -0.0078, -0.0137, 0.009, -0.0049, 0.0945, -0.0118, 0.142, 0.0548, 0.0473, 0.0204, -0.0164, 0.0466],
  omaha5: [0.1786, 0.0366, 0.0236, 0.0328, -0.0874, 0.0221, -0.0051, 0.0307, -0.011, -0.0036, 0.0225, 0.1171, 0.0406, -0.0069, -0.0118, -0.0133, -0.0015, -0.0153, -0.0041, 0.0141],
  bigO: [0.2045, 0.0071, 0.0473, -0.003, -0.0722, -0.0006, -0.0058, 0.0186, -0.0079, -0.0121, -0.0004, -0.0488, 0.1184, -0.0146, 0.1304, 0.0576, 0.0486, 0.029, -0.0044, 0.0411],
};

/**
 * What an all-in misses: how a hand plays after the flop. Suited cards (the
 * nut suit most) and straight cards make the hands that win big pots, and a
 * dangler is a card you play blind. In hi-lo, ace-deuce with a third low card
 * draws to the nut low that won't be counterfeited, and an ace suited makes
 * scoops. Added to the fitted weights.
 */
const PLAYABILITY: Record<WeightSet, Partial<Record<(typeof FEATURES)[number], number>>> = {
  omaha: { aces: 0.01, suitedPairs: 0.012, nutSuit: 0.012, window: 0.02, connectors: 0.012, danglers: -0.01 },
  omaha5: { suitedPairs: 0.008, nutSuit: 0.012, window: 0.015, connectors: 0.008, danglers: -0.008 },
  omaha8: { aceDeuce: 0.015, lowProtect: 0.015, nutSuit: 0.01, suitedPairs: 0.006, danglers: -0.01 },
  bigO: { aceDeuce: 0.012, lowProtect: 0.012, nutSuit: 0.01, suitedPairs: 0.006, danglers: -0.008 },
};

/** Fitted weights plus playability, by game. */
export const WEIGHTS: Record<WeightSet, readonly number[]> = Object.fromEntries(
  (Object.keys(FITTED) as WeightSet[]).map((g) => [g, FITTED[g].map((w, i) => w + (PLAYABILITY[g][FEATURES[i]!] ?? 0))]),
) as unknown as Record<WeightSet, readonly number[]>;

/** The hand's expected share of a three-way pot, as the fitted weights see it. */
export function omahaScore(hole: readonly Card[], game: GameKind): number {
  const w = WEIGHTS[weightSet(game)];
  const f = omahaFeatures(hole);
  let s = 0;
  for (let i = 0; i < f.length; i++) s += f[i]! * (w[i] ?? 0);
  return s;
}

/** Scores of a fixed sample of random deals, sorted, by game: what a percentile is measured against. */
const samples = new Map<WeightSet, Float64Array>();
function sampleOf(game: GameKind): Float64Array {
  const key = weightSet(game);
  let sorted = samples.get(key);
  if (!sorted) {
    const rng = createRng(0x0a4a);
    const k = holeCardCount(key);
    const deck = createDeck();
    const out = new Float64Array(6000);
    for (let t = 0; t < out.length; t++) {
      for (let i = 0; i < k; i++) {
        const j = i + Math.floor(rng() * (deck.length - i));
        [deck[i], deck[j]] = [deck[j]!, deck[i]!];
      }
      out[t] = omahaScore(deck.slice(0, k), key);
    }
    sorted = out.sort();
    samples.set(key, sorted);
  }
  return sorted;
}

/** The share of starting hands this one beats, 0 to 1, in this game. */
export function omahaPercentile(hole: readonly Card[], game: GameKind): number {
  const sorted = sampleOf(game);
  const s = omahaScore(hole, game);
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]! < s) lo = mid + 1;
    else hi = mid;
  }
  return (lo + 0.5) / (sorted.length + 1);
}


/**
 * How strong a low is, 0 to 1, from its score: the nut wheel (5-4-3-2-A) is
 * 0.55, a seven low about 0.4, an eight low about 0.3. 0 for no low.
 */
export function lowStrength(lowScore: number): number {
  if (lowScore === Infinity) return 0;
  const top = Math.floor(lowScore / 16 ** 4); // the low's highest card, 5 to 8
  const second = Math.floor(lowScore / 16 ** 3) % 16;
  return 0.55 - (top - 5) * 0.08 - Math.max(0, second - 4) * 0.012;
}

/**
 * A made hand's strength after the flop, 0 to 1, as the bot ranges read it:
 * the high hand, or in hi-lo the low when that is the better half to hold.
 */
export function madeStrength(hole: readonly Card[], board: readonly Card[], game: GameKind = "holdem"): number {
  const high = strengthNow(hole, board);
  if (!isHiLo(game) || board.length < 3) return high;
  return Math.max(high, lowStrength(lowScoreHole(hole, board)));
}

/**
 * True when no hand an opponent could hold beats my high hand on this board:
 * Hold'em plays the best five of all seven cards, Omaha exactly two from the
 * hand and three from the board. On the river that hand can't lose (a tie at
 * most), so it never folds.
 */
export function holdsTheNuts(hole: readonly Card[], board: readonly Card[]): boolean {
  if (board.length < 3) return false;
  if (hole.length > 2) return beatenShare(hole, board) === 0;
  const best = (cards: readonly Card[]) => {
    let top = -1;
    const n = cards.length;
    for (let a = 0; a < n; a++)
      for (let b = a + 1; b < n; b++)
        for (let c = b + 1; c < n; c++)
          for (let d = c + 1; d < n; d++)
            for (let e = d + 1; e < n; e++) {
              const sc = scoreFive(cards[a]!, cards[b]!, cards[c]!, cards[d]!, cards[e]!);
              if (sc > top) top = sc;
            }
    return top;
  };
  const key = (c: Card) => c.rank * 4 + "cdhs".indexOf(c.suit);
  const seen = new Set([...hole, ...board].map(key));
  const unseen = createDeck().filter((c) => !seen.has(key(c)));
  const mine = best([...hole, ...board]);
  for (let i = 0; i < unseen.length; i++)
    for (let j = i + 1; j < unseen.length; j++) if (best([unseen[i]!, unseen[j]!, ...board]) > mine) return false;
  return true;
}

/**
 * Omaha's nut check: the share of the hands an opponent could hold (every two
 * unseen cards, played with three from the board) that beat my high hand now.
 * 0 means I hold the nuts. Big Omaha pots go to the nuts, so good players
 * slow down with the second-best flush or the low end of a straight.
 */
export function beatenShare(hole: readonly Card[], board: readonly Card[]): number {
  if (board.length < 3) return 0.5;
  const seen = new Set([...hole, ...board].map((c) => c.rank * 4 + "cdhs".indexOf(c.suit)));
  const unseen = createDeck().filter((c) => !seen.has(c.rank * 4 + "cdhs".indexOf(c.suit)));
  let mine = -1;
  const h = hole.length;
  const b = board.length;
  const best2 = (p: Card, q: Card) => {
    let best = -1;
    for (let x = 0; x < b; x++)
      for (let y = x + 1; y < b; y++)
        for (let z = y + 1; z < b; z++) {
          const sc = scoreFive(p, q, board[x]!, board[y]!, board[z]!);
          if (sc > best) best = sc;
        }
    return best;
  };
  for (let i = 0; i < h; i++) for (let j = i + 1; j < h; j++) mine = Math.max(mine, best2(hole[i]!, hole[j]!));
  let beaten = 0;
  let total = 0;
  for (let i = 0; i < unseen.length; i++)
    for (let j = i + 1; j < unseen.length; j++) {
      total++;
      if (best2(unseen[i]!, unseen[j]!) > mine) beaten++;
    }
  return beaten / total;
}

/**
 * Hand strength as seen by the player holding the cards: built only from their
 * own two hole cards and the board, never from anyone else's cards.
 */
import { createDeck, type Card } from "./cards";
import { rankHole } from "./games";
import { rankHand } from "./handRank";
import type { Rng } from "./rng";

const cardKey = (card: Card) => card.rank * 4 + "cdhs".indexOf(card.suit);

/**
 * A preflop score from 0 (7-2 offsuit) to 1 (aces), loosely after the Chen
 * formula: high card, pair bonus, suited bonus, gap penalty.
 */
export function preflopStrength(hole: readonly Card[]): number {
  // Omaha: the average of the two best two-card holdings in the hand.
  if (hole.length > 2) {
    const scores: number[] = [];
    for (let i = 0; i < hole.length; i++) for (let j = i + 1; j < hole.length; j++) scores.push(preflopStrength([hole[i]!, hole[j]!]));
    scores.sort((x, y) => y - x);
    return Number(((scores[0]! + scores[1]!) / 2).toFixed(4));
  }
  const [a, b] = hole.map((c) => c.rank).sort((x, y) => y - x) as [number, number];
  const highPoints = (rank: number) => (rank === 14 ? 10 : rank === 13 ? 8 : rank === 12 ? 7 : rank === 11 ? 6 : rank / 2);
  let points = highPoints(a);
  if (a === b) {
    points = Math.max(5, points * 2);
  } else {
    if (hole[0]!.suit === hole[1]!.suit) points += 2;
    const gap = a - b - 1;
    points -= gap === 0 ? 0 : gap === 1 ? 1 : gap === 2 ? 2 : gap === 3 ? 4 : 5;
    if (gap <= 1 && a < 12) points += 1;
  }
  // Range is -1.5 (7-2 offsuit) to 20 (aces).
  return Number(Math.min(1, Math.max(0, (points + 1.5) / 21.5)).toFixed(4));
}

/**
 * Strength of the made hand right now, 0 to 1. Preflop it is the preflop
 * score; after the flop it is the hand category plus how high its top card is.
 */
export function strengthNow(hole: readonly Card[], board: readonly Card[]): number {
  if (board.length < 3) return preflopStrength(hole);
  const rank = rankHole(hole, board);
  const top = (rank.tiebreak[0] ?? 2) - 2; // 0..12
  return Number(((rank.category + top / 13) / 9).toFixed(4));
}

export interface Draws {
  /** Four to a flush with cards to come, using at least one hole card. */
  readonly flushDraw: boolean;
  /** 0 none, 1 gutshot, 2 open-ended (or better), with cards to come. */
  readonly straightDraw: 0 | 1 | 2;
  /** Unseen cards that would improve the hand category on the next card. */
  readonly outs: number;
}

export function findDraws(hole: readonly Card[], board: readonly Card[]): Draws {
  if (board.length < 3 || board.length >= 5) return { flushDraw: false, straightDraw: 0, outs: 0 };
  const cards = [...hole, ...board];
  const flushDraw = hole.some(
    (h) => cards.filter((c) => c.suit === h.suit).length === 4,
  );

  let mask = 0;
  for (const c of cards) {
    mask |= 1 << c.rank;
    if (c.rank === 14) mask |= 1 << 1;
  }
  // Count the distinct ranks that would complete a straight.
  let completing = 0;
  const hasStraight = (m: number) => {
    for (let high = 14; high >= 5; high--) {
      const run = 0b11111 << (high - 4);
      if ((m & run) === run) return true;
    }
    return false;
  };
  const madeStraight = hasStraight(mask);
  if (!madeStraight) {
    for (let r = 2; r <= 14; r++) {
      if (mask & (1 << r)) continue;
      const m = mask | (1 << r) | (r === 14 ? 1 << 1 : 0);
      if (hasStraight(m)) completing++;
    }
  }
  const straightDraw: 0 | 1 | 2 = completing >= 2 ? 2 : completing === 1 ? 1 : 0;

  const seen = new Set(cards.map(cardKey));
  const now = rankHole(hole, board).category;
  let outs = 0;
  for (const card of createDeck()) {
    if (seen.has(cardKey(card))) continue;
    // A card that only improves the board for everyone (board pairs) still counts here.
    if (rankHole(hole, [...board, card]).category > now) outs++;
  }
  return { flushDraw, straightDraw, outs };
}

/**
 * Chance to win at showdown against `opponents` random hands, by Monte Carlo.
 * Only the holder's cards and the board are known; everything else is drawn
 * from the unseen cards. Ties count as a share.
 */
export function estimateEquity(
  hole: readonly Card[],
  board: readonly Card[],
  opponents: number,
  trials: number,
  rng: Rng,
): number {
  if (opponents < 1 || trials < 1) return 1;
  const seen = new Set([...hole, ...board].map(cardKey));
  const unseen = createDeck().filter((c) => !seen.has(cardKey(c)));
  const k = hole.length; // two hole cards in Hold'em, four in Omaha
  const need = 5 - board.length + opponents * k;
  let total = 0;
  for (let t = 0; t < trials; t++) {
    // Partial Fisher-Yates: draw only the cards needed.
    for (let i = 0; i < need; i++) {
      const j = i + Math.floor(rng() * (unseen.length - i));
      const tmp = unseen[i]!;
      unseen[i] = unseen[j]!;
      unseen[j] = tmp;
    }
    const fullBoard = [...board, ...unseen.slice(0, 5 - board.length)];
    const mine = rankHole(hole, fullBoard).score;
    let best = true;
    let ties = 1;
    for (let o = 0; o < opponents; o++) {
      const start = 5 - board.length + o * k;
      const theirs = rankHole(unseen.slice(start, start + k), fullBoard).score;
      if (theirs > mine) {
        best = false;
        break;
      }
      if (theirs === mine) ties++;
    }
    if (best) total += 1 / ties;
  }
  return Number((total / trials).toFixed(4));
}

/**
 * Chance to win at showdown against opponents who each hold a hand from their
 * own likely range. `accepts[i]` says whether a two-card holding fits opponent
 * i's range; holdings are redrawn until one fits (giving up after a few tries,
 * so a range that fits nothing falls back to random hands).
 */
export function estimateEquityVsRanges(
  hole: readonly Card[],
  board: readonly Card[],
  accepts: readonly ((cards: readonly Card[]) => boolean)[],
  trials: number,
  rng: Rng,
): number {
  if (accepts.length === 0 || trials < 1) return 1;
  // Ranges are of two-card holdings: in Omaha, random hands.
  if (hole.length > 2) return estimateEquity(hole, board, accepts.length, trials, rng);
  const seen = new Set([...hole, ...board].map(cardKey));
  const unseen = createDeck().filter((c) => !seen.has(cardKey(c)));
  let total = 0;
  for (let t = 0; t < trials; t++) {
    const used = new Set<number>();
    const take = () => {
      for (;;) {
        const i = Math.floor(rng() * unseen.length);
        if (!used.has(i)) {
          used.add(i);
          return i;
        }
      }
    };
    const hands: Card[][] = [];
    for (const accept of accepts) {
      let pick: [number, number] = [take(), take()];
      for (let tries = 0; tries < 25; tries++) {
        if (accept([unseen[pick[0]]!, unseen[pick[1]]!])) break;
        used.delete(pick[0]);
        used.delete(pick[1]);
        pick = [take(), take()];
      }
      hands.push([unseen[pick[0]]!, unseen[pick[1]]!]);
    }
    const runout: Card[] = [];
    while (board.length + runout.length < 5) runout.push(unseen[take()]!);
    const fullBoard = [...board, ...runout];
    const mine = rankHand([...hole, ...fullBoard]).score;
    let best = true;
    let ties = 1;
    for (const h of hands) {
      const theirs = rankHand([...h, ...fullBoard]).score;
      if (theirs > mine) {
        best = false;
        break;
      }
      if (theirs === mine) ties++;
    }
    if (best) total += 1 / ties;
  }
  return total / trials;
}

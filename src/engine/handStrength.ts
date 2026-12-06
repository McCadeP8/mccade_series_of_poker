/**
 * Hand strength as seen by the player holding the cards: built only from their
 * own two hole cards and the board, never from anyone else's cards.
 */
import { createDeck, type Card } from "./cards";
import { lowScoreHole, rankHole, scoreHole } from "./games";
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
  if (hole.length > 2) {
    // Omaha: from the score alone (category, then the top card), without building hands.
    const score = scoreHole(hole, board);
    const category = Math.floor(score / 15 ** 5);
    const top = (Math.floor(score / 15 ** 4) % 15) - 2;
    return Number(((category + top / 13) / 9).toFixed(4));
  }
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
  if (hole.length > 2) return omahaDraws(hole, board);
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

/** Five different ranks (a bit mask, the ace as 14) that make a straight, the wheel included. */
function isStraightMask(mask: number): boolean {
  const m = mask & (1 << 14) ? mask | 2 : mask;
  for (let high = 14; high >= 5; high--) {
    const run = 0b11111 << (high - 4);
    if ((m & run) === run) return true;
  }
  return false;
}

/** Whether exactly two of `hole`'s ranks and three of `board`'s make a straight. */
function omahaStraight(hole: readonly number[], board: readonly number[]): boolean {
  for (let i = 0; i < hole.length; i++)
    for (let j = i + 1; j < hole.length; j++) {
      if (hole[i] === hole[j]) continue;
      const two = (1 << hole[i]!) | (1 << hole[j]!);
      for (let x = 0; x < board.length; x++)
        for (let y = x + 1; y < board.length; y++)
          for (let z = y + 1; z < board.length; z++) {
            const three = (1 << board[x]!) | (1 << board[y]!) | (1 << board[z]!);
            if (two & three) continue;
            const mask = two | three;
            // Five different ranks only.
            if (board[x] === board[y] || board[y] === board[z] || board[x] === board[z]) continue;
            if (isStraightMask(mask)) return true;
          }
    }
  return false;
}

/**
 * Omaha's draws, by its rule of exactly two hole cards: a flush draw needs two
 * of the suit in hand and two on the board (one suited hole card draws to
 * nothing), and a straight draw counts every rank that would complete one,
 * so a wrap shows its 13 to 20 outs.
 */
function omahaDraws(hole: readonly Card[], board: readonly Card[]): Draws {
  let flushDraw = false;
  let flushOuts = 0;
  for (const suit of ["c", "d", "h", "s"] as const) {
    const mine = hole.filter((c) => c.suit === suit).length;
    const onBoard = board.filter((c) => c.suit === suit).length;
    if (mine >= 2 && onBoard === 2) {
      flushDraw = true;
      flushOuts = Math.max(flushOuts, 13 - mine - onBoard);
    }
  }
  const holeRanks = hole.map((c) => c.rank);
  const boardRanks = board.map((c) => c.rank);
  let straightOuts = 0;
  let completing = 0;
  if (!omahaStraight(holeRanks, boardRanks)) {
    for (let r = 2; r <= 14; r++) {
      if (!omahaStraight(holeRanks, [...boardRanks, r])) continue;
      completing++;
      straightOuts += 4 - holeRanks.filter((x) => x === r).length - boardRanks.filter((x) => x === r).length;
    }
  }
  const straightDraw: 0 | 1 | 2 = completing >= 2 ? 2 : completing === 1 ? 1 : 0;
  // A flush card that also makes the straight counts once (about a quarter of the straight outs).
  const outs = flushOuts + (flushDraw ? Math.round(straightOuts * 0.75) : straightOuts);
  return { flushDraw, straightDraw, outs };
}

/**
 * One showdown's share of the pot for me: the high half (all of it when no one
 * has a low) shared among the best high hands, the low half among the best
 * lows. `others` are the opponents' hands.
 */
function showdownShare(hole: readonly Card[], others: readonly (readonly Card[])[], board: readonly Card[], hiLo: boolean): number {
  const mine = scoreHole(hole, board);
  if (!hiLo) {
    let ties = 1;
    for (const h of others) {
      const theirs = scoreHole(h, board);
      if (theirs > mine) return 0;
      if (theirs === mine) ties++;
    }
    return 1 / ties;
  }
  let highBest = mine;
  let highTies = 1;
  let highMine = true;
  const myLow = lowScoreHole(hole, board);
  let lowBest = myLow;
  let lowTies = 1;
  let lowMine = true;
  for (const h of others) {
    const theirs = scoreHole(h, board);
    if (theirs > highBest) {
      highBest = theirs;
      highMine = false;
      highTies = 1;
    } else if (theirs === highBest) highTies++;
    const low = lowScoreHole(h, board);
    if (low < lowBest) {
      lowBest = low;
      lowMine = false;
      lowTies = 1;
    } else if (low === lowBest && low !== Infinity) lowTies++;
  }
  const high = highMine ? 1 / highTies : 0;
  if (lowBest === Infinity) return high; // no low: the high hand scoops
  return high / 2 + (lowMine ? 1 / lowTies : 0) / 2;
}

/**
 * Expected share of the pot at showdown against `opponents` random hands, by
 * Monte Carlo. Only the holder's cards and the board are known; everything
 * else is drawn from the unseen cards. Ties count as a share; in hi-lo games
 * (`hiLo`) the low half goes to the best eight-or-better low.
 */
export function estimateEquity(
  hole: readonly Card[],
  board: readonly Card[],
  opponents: number,
  trials: number,
  rng: Rng,
  hiLo = false,
  dead: readonly Card[] = [],
): number {
  if (opponents < 1 || trials < 1) return 1;
  // Omaha: each hand takes 60 (five cards: 100) rankings, so fewer, rougher trials.
  if (hole.length > 2) trials = omahaTrials(trials, hole.length);
  const seen = new Set([...hole, ...board, ...dead].map(cardKey));
  const unseen = createDeck().filter((c) => !seen.has(cardKey(c)));
  const k = hole.length; // two hole cards in Hold'em, four or five in Omaha
  const need = 5 - board.length + opponents * k;
  let total = 0;
  const others: Card[][] = [];
  for (let t = 0; t < trials; t++) {
    // Partial Fisher-Yates: draw only the cards needed.
    for (let i = 0; i < need; i++) {
      const j = i + Math.floor(rng() * (unseen.length - i));
      const tmp = unseen[i]!;
      unseen[i] = unseen[j]!;
      unseen[j] = tmp;
    }
    const fullBoard = [...board, ...unseen.slice(0, 5 - board.length)];
    others.length = 0;
    for (let o = 0; o < opponents; o++) {
      const start = 5 - board.length + o * k;
      others.push(unseen.slice(start, start + k));
    }
    total += showdownShare(hole, others, fullBoard, hiLo);
  }
  return Number((total / trials).toFixed(4));
}

/** Omaha's trials: each one ranks 60 (five cards: 100) hands a player, so fewer, rougher ones. */
const omahaTrials = (trials: number, cards: number) => Math.max(12, Math.round(trials / (cards > 4 ? 16 : 10)));

/**
 * Expected share of the pot against opponents who each hold a hand from their
 * own likely range. `accepts[i]` says whether a holding (two cards in Hold'em,
 * four or five in Omaha) fits opponent i's range; holdings are redrawn until
 * one fits (giving up after a few tries, so a range that fits nothing falls
 * back to random hands).
 */
export function estimateEquityVsRanges(
  hole: readonly Card[],
  board: readonly Card[],
  accepts: readonly ((cards: readonly Card[]) => boolean)[],
  trials: number,
  rng: Rng,
  hiLo = false,
  dead: readonly Card[] = [],
): number {
  if (accepts.length === 0 || trials < 1) return 1;
  const k = hole.length;
  if (k > 2) trials = omahaTrials(trials, k);
  const seen = new Set([...hole, ...board, ...dead].map(cardKey));
  const unseen = createDeck().filter((c) => !seen.has(cardKey(c)));
  let total = 0;
  const used = new Uint8Array(unseen.length);
  const take = () => {
    for (;;) {
      const i = Math.floor(rng() * unseen.length);
      if (!used[i]) {
        used[i] = 1;
        return i;
      }
    }
  };
  const hands: Card[][] = [];
  for (let t = 0; t < trials; t++) {
    used.fill(0);
    hands.length = 0;
    for (const accept of accepts) {
      // Up to 25 redraws; after that the last draw stands, fitting or not.
      let pick = Array.from({ length: k }, take);
      for (let tries = 0; tries < 25; tries++) {
        if (accept(pick.map((i) => unseen[i]!))) break;
        for (const i of pick) used[i] = 0;
        pick = Array.from({ length: k }, take);
      }
      hands.push(pick.map((i) => unseen[i]!));
    }
    const runout: Card[] = [];
    while (board.length + runout.length < 5) runout.push(unseen[take()]!);
    total += showdownShare(hole, hands, [...board, ...runout], hiLo);
  }
  return total / trials;
}

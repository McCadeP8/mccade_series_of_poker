/**
 * Sort Cards: how your hole cards are laid out (Hold'em and Omaha here; draw
 * and stud games at the end).
 *
 * Before the flop (and on the flop, where both always play) the higher card
 * goes first. From the turn on, if only one of them is in your best five
 * cards, that one goes first and the other sits a little lower; if neither is
 * (the board plays), both sit lower, the higher first.
 */
import type { Card } from "../engine/cards";
import { acesHigh, rankBadugi, type DrawGame } from "../engine/draw";
import { bestHighFive, type GameKind } from "../engine/games";
import { rankHand } from "../engine/handRank";
import { isUpCard } from "../engine/stud";

export interface CardLayout {
  /** Which dealt card (0 or 1) goes in each place, left to right. */
  readonly order: readonly [number, number];
  /** By dealt card: true when it isn't part of your best hand (shown a little lower). */
  readonly idle: readonly [boolean, boolean];
}

const DEALT: CardLayout = { order: [0, 1], idle: [false, false] };

/** Higher first; a pair stays as dealt. */
const highFirst = (hole: readonly Card[]): [number, number] => (hole[1]!.rank > hole[0]!.rank ? [1, 0] : [0, 1]);

/**
 * Which hole cards your best hand needs: as few as possible, so a card that
 * only matches one on the board (the board's queen would do as well) doesn't count.
 */
export function playingHoleCards(hole: readonly Card[], board: readonly Card[]): number[] {
  const best = rankHand([...hole, ...board]).score;
  const scoreOf = (five: Card[]) => rankHand(five).score;
  const combos = (cards: readonly Card[], k: number): Card[][] => {
    if (k === 0) return [[]];
    const out: Card[][] = [];
    cards.forEach((c, i) => {
      for (const rest of combos(cards.slice(i + 1), k - 1)) out.push([c, ...rest]);
    });
    return out;
  };
  if (board.length >= 5 && combos(board, 5).some((f) => scoreOf(f) === best)) return [];
  // One hole card: the higher of the two first, should either do.
  for (const i of highFirst(hole)) {
    if (board.length >= 4 && combos(board, 4).some((f) => scoreOf([hole[i]!, ...f]) === best)) return [i];
  }
  return [0, 1];
}

/** How to lay out your hole cards, given the board you can see. */
export function sortHoleCards(hole: readonly Card[], board: readonly Card[]): CardLayout {
  if (hole.length !== 2) return DEALT;
  if (board.length < 4) return { order: highFirst(hole), idle: [false, false] };
  const playing = playingHoleCards(hole, board);
  if (playing.length === 2) return { order: highFirst(hole), idle: [false, false] };
  if (playing.length === 0) return { order: highFirst(hole), idle: [true, true] };
  const used = playing[0]!;
  const other = 1 - used;
  return { order: [used, other], idle: used === 0 ? [false, true] : [true, false] };
}

export interface CardGrid {
  /** Dealt-card indexes in the front row (the two your hand is using), higher first. */
  readonly front: readonly [number, number];
  /** The others (two in Omaha, three in Big O and 5-card PLO), in the back row, higher first. */
  readonly back: readonly number[];
}

/**
 * Omaha's four cards as a 2x2 grid: in front, the two your best high hand
 * uses (exactly two in Omaha); before the flop, the highest pair, else the two highest cards.
 * The other two sit behind.
 */
export function gridHoleCards(hole: readonly Card[], board: readonly Card[]): CardGrid {
  const all = hole.map((_, i) => i);
  let front: number[];
  if (board.length >= 3) {
    const five = bestHighFive("omaha", hole, board);
    front = all.filter((i) => five.includes(hole[i]!));
  } else {
    // Before the flop: the highest pair (T-T from K-T-T-2), else the two highest cards (K-8 from K-8-5-2).
    const high = all.slice().sort((x, y) => hole[y]!.rank - hole[x]!.rank || x - y);
    const pairAt = high.findIndex((i, k) => k > 0 && hole[high[k - 1]!]!.rank === hole[i]!.rank);
    front = pairAt > 0 ? [high[pairAt - 1]!, high[pairAt]!] : high.slice(0, 2);
  }
  const byRank = (xs: number[]) => xs.slice().sort((x, y) => hole[y]!.rank - hole[x]!.rank || x - y);
  return { front: byRank(front) as [number, number], back: byRank(all.filter((i) => !front.includes(i))) };
}

/** A row of cards rearranged: where each dealt card goes, and which sit a little lower. */
export interface RowLayout {
  /** By dealt card: its place in the row, left to right. */
  readonly place: readonly number[];
  /** By dealt card: true when it does nothing for your hand (shown a little lower). */
  readonly idle: readonly boolean[];
}

const aceLow = (c: Card) => (c.rank === 14 ? 1 : c.rank);
const same = (a: Card, b: Card) => a.rank === b.rank && a.suit === b.suit;

/**
 * Draw games: the hand read the way players say it, high to low ("9-7-5-3-2";
 * aces low in A-5 and Badugi, high in 2-7). The cards that hurt the hand sit
 * at the right, a little lower: the second card of a pair (or the third of
 * trips) in 2-7, A-5, Badeucy and Badacey; in Badugi every card outside your
 * best hand (one that repeats a rank or a suit). Five Card Draw (high): the
 * cards that make your hand first (pairs, trips), then the rest high to low.
 */
export function sortDrawCards(game: DrawGame, hand: readonly Card[]): RowLayout {
  const value = acesHigh(game) ? (c: Card) => c.rank : aceLow;
  const all = hand.map((_, i) => i);
  if (game === "draw5") {
    const count = (r: number) => hand.filter((c) => c.rank === r).length;
    const order = all.slice().sort((a, b) => count(hand[b]!.rank) - count(hand[a]!.rank) || hand[b]!.rank - hand[a]!.rank || a - b);
    const place = new Array<number>(hand.length);
    order.forEach((i, k) => (place[i] = k));
    return { place, idle: all.map(() => false) };
  }
  let live: number[];
  if (game === "badugi") {
    const best = rankBadugi(hand).cards;
    live = all.filter((i) => best.some((c) => same(c, hand[i]!)));
  } else {
    // The first of each rank plays; any more of it are what you'd throw.
    live = all.filter((i) => hand.findIndex((c) => c.rank === hand[i]!.rank) === i);
  }
  const dead = all.filter((i) => !live.includes(i));
  const high = (xs: number[]) => xs.slice().sort((a, b) => value(hand[b]!) - value(hand[a]!) || a - b);
  const order = [...high(live), ...high(dead)];
  const place = new Array<number>(hand.length);
  order.forEach((i, k) => (place[i] = k));
  return { place, idle: all.map((i) => dead.includes(i)) };
}

/**
 * Stud: your down cards (the first two, and seventh street) sorted among the
 * places down cards take, high first (Razz: low first, aces low). The up cards
 * stay where they were dealt: everyone sees them in that order.
 */
export function sortStudCards(game: GameKind, cards: readonly Card[]): RowLayout {
  const all = cards.map((_, i) => i);
  const down = all.filter((i) => !isUpCard(i));
  const value = game === "razz" ? (c: Card) => -aceLow(c) : game === "razz27" ? (c: Card) => -c.rank : (c: Card) => c.rank;
  const sorted = down.slice().sort((a, b) => value(cards[b]!) - value(cards[a]!) || a - b);
  const place = all.slice();
  sorted.forEach((i, k) => (place[i] = down[k]!));
  return { place, idle: all.map(() => false) };
}

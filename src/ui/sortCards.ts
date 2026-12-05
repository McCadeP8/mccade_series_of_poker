/**
 * Sort Cards: how your two hole cards are laid out.
 *
 * Before the flop (and on the flop, where both always play) the higher card
 * goes first. From the turn on, if only one of them is in your best five
 * cards, that one goes first and the other sits a little lower; if neither is
 * (the board plays), both sit lower, the higher first.
 */
import type { Card } from "../engine/cards";
import { bestHighFive } from "../engine/games";
import { rankHand } from "../engine/handRank";
import { preflopStrength } from "../engine/handStrength";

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
  /** The other two, in the back row, higher first. */
  readonly back: readonly [number, number];
}

/**
 * Omaha's four cards as a 2x2 grid: in front, the two your best high hand
 * uses (exactly two in Omaha); before the flop, the best two-card holding
 * among them. The other two sit behind.
 */
export function gridHoleCards(hole: readonly Card[], board: readonly Card[]): CardGrid {
  const all = [0, 1, 2, 3];
  let front: number[];
  if (board.length >= 3) {
    const five = bestHighFive("omaha", hole, board);
    front = all.filter((i) => five.includes(hole[i]!));
  } else {
    let best = -1;
    front = [0, 1];
    for (let a = 0; a < 4; a++)
      for (let b = a + 1; b < 4; b++) {
        const s = preflopStrength([hole[a]!, hole[b]!]);
        if (s > best) {
          best = s;
          front = [a, b];
        }
      }
  }
  const byRank = (xs: number[]) => xs.slice().sort((x, y) => hole[y]!.rank - hole[x]!.rank || x - y) as [number, number];
  return { front: byRank(front), back: byRank(all.filter((i) => !front.includes(i))) };
}

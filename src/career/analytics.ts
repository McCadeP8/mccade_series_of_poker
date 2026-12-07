/**
 * Starting-hand analytics: how you did with each of the 169 starting hands.
 *
 * Two cards make one of 169 classes: 13 pairs (AA), 78 suited (AKs) and 78
 * offsuit (AKo). In the 13 × 13 grid, row and column are the two ranks (A at
 * the top left): pairs on the diagonal, suited hands above it, offsuit below.
 *
 * Each class keeps plain counts, so every rate can be shown with its
 * denominator: dealt, played (put money in voluntarily before the flop),
 * raised before the flop, won (finished the hand with more chips), went to
 * showdown, won at showdown, and the net result in big blinds (chips won or
 * lost ÷ the big blind of that hand, so early and late levels compare).
 */
import type { Card } from "../engine/cards";
import type { Hand } from "../engine/hand";
import { isStud } from "../engine/stud";
import { dealtCards, startingClass, studKey } from "./studStarts";
import { isDraw } from "../engine/draw";

export interface HandCell {
  dealt: number;
  played: number;
  raised: number;
  won: number;
  showdowns: number;
  showdownsWon: number;
  /** Net result in big blinds, summed over the hands. */
  netBb: number;
}

/** Results by starting-hand class ("AKs"). Missing classes were never dealt. */
export type HandGrid = Record<string, HandCell>;

/** Ranks from the top of the grid down: A, K, Q ... 2. */
export const GRID_RANKS = [14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2] as const;
const LABEL: Record<number, string> = { 14: "A", 13: "K", 12: "Q", 11: "J", 10: "T" };
export const rankLabel = (r: number) => LABEL[r] ?? String(r);

/** Two hole cards as their class: "AA", "AKs", "T9o". */
export function handClass(cards: readonly Card[]): string {
  const [a, b] = cards[0]!.rank >= cards[1]!.rank ? [cards[0]!, cards[1]!] : [cards[1]!, cards[0]!];
  if (a.rank === b.rank) return rankLabel(a.rank) + rankLabel(b.rank);
  return rankLabel(a.rank) + rankLabel(b.rank) + (a.suit === b.suit ? "s" : "o");
}

/** The class in grid row `row`, column `col` (0 = A): suited above the diagonal, offsuit below. */
export function classAt(row: number, col: number): string {
  const r = GRID_RANKS[row]!;
  const c = GRID_RANKS[col]!;
  if (row === col) return rankLabel(r) + rankLabel(c);
  return row < col ? rankLabel(r) + rankLabel(c) + "s" : rankLabel(c) + rankLabel(r) + "o";
}

/** Ways a class can be dealt (out of 1,326 two-card hands): pairs 6, suited 4, offsuit 12. */
export const combos = (cls: string) => (cls.length === 2 ? 6 : cls.endsWith("s") ? 4 : 12);

export const emptyCell = (): HandCell => ({ dealt: 0, played: 0, raised: 0, won: 0, showdowns: 0, showdownsWon: 0, netBb: 0 });

/** Adds one finished hand you were dealt into the grid (changes it in place). */
export function recordHand(grid: HandGrid, hand: Hand, seat: number, startStack: number, endStack: number): void {
  const cards = hand.holeCards[seat];
  if (!cards || cards.length < 2) return;
  const game = hand.config.game ?? "holdem";
  const stud = isStud(game);
  // Stud: kept apart from Hold'em's 169 classes by the game's name ("stud:Rolled up").
  // Every other game kept apart from Hold'em's 169 classes by its name ("omaha:Rundown", "stud:Rolled up").
  const cls = game === "holdem" ? handClass(cards) : studKey(game, startingClass(game, cards, isDraw(game) ? dealtCards(hand, seat) : cards));
  const cell = (grid[cls] ??= emptyCell());
  const b = hand.betting;
  const pre = b.log.filter((x) => x.seat === seat && x.street === (stud ? "third" : "preflop"));
  const net = endStack - startStack;
  const showdown = b.status === "showdown" && !b.players[seat]!.folded;
  cell.dealt++;
  if (pre.some((x) => x.type === "call" || x.type === "raise" || x.type === "bet")) cell.played++;
  if (pre.some((x) => x.type === "raise" || x.type === "bet")) cell.raised++;
  if (net > 0) cell.won++;
  if (showdown) {
    cell.showdowns++;
    if (net > 0) cell.showdownsWon++;
  }
  cell.netBb += net / b.bigBlind;
}

/** Grids added together (a season, a career). */
export function addGrids(...grids: readonly (HandGrid | undefined)[]): HandGrid {
  const out: HandGrid = {};
  for (const g of grids) {
    if (!g) continue;
    for (const [cls, c] of Object.entries(g)) {
      const t = (out[cls] ??= emptyCell());
      t.dealt += c.dealt;
      t.played += c.played;
      t.raised += c.raised;
      t.won += c.won;
      t.showdowns += c.showdowns;
      t.showdownsWon += c.showdownsWon;
      t.netBb += c.netBb;
    }
  }
  return out;
}

/** Every class added up: the whole grid as one cell. */
export const gridTotal = (g: HandGrid): HandCell => addGrids({ all: emptyCell() }, ...Object.values(g).map((c) => ({ all: c }))).all!;

/** Hold'em's part of a career grid (Stud groups are keyed "stud:..."). */
export const holdemGrid = (g: HandGrid): HandGrid => Object.fromEntries(Object.entries(g).filter(([k]) => !k.includes(":")));

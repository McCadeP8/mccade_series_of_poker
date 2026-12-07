/**
 * One small record per hand you're dealt, kept with each event's result. Every
 * analytics view is built from these: filter them (table size, position,
 * starting hand, stack depth, stage of the event) and add them up, or plot
 * them in order for an event's review (your stack against the average,
 * players left, your ICM value).
 */
import type { Hand } from "../engine/hand";
import type { HandResult } from "../engine/pots";
import { describeHand, type HandRank } from "../engine/handRank";
import { positionNames } from "../engine/handLog";
import { cardToString } from "../engine/cards";
import type { HandLog } from "../engine/handLog";
import { emptyCell, handClass, type HandCell, type HandGrid } from "./analytics";
import { describeLow, type GameKind } from "../engine/games";
import { isStud } from "../engine/stud";
import { isDraw } from "../engine/draw";
import { describeShown } from "../engine/handLog";
import { isStudLow } from "../engine/stud";
import { cardFromString } from "../engine/cards";
import { dealtCards, groupsOf, startingClass, VARIANT_GAME } from "./studStarts";

export interface HandRow {
  /** The game (Hold'em when missing: records from before other games). */
  readonly game?: GameKind;
  /** The hand's label at the table, "11.4". */
  readonly label: string;
  /** Tournament clock when dealt, ms. */
  readonly clockMs: number;
  /** Level, from 1. */
  readonly level: number;
  /** Day, from 1. */
  readonly day: number;
  /** Which of your entries (1, 2 with a re-entry). */
  readonly entry: number;
  /** Players dealt in. */
  readonly players: number;
  /** Your position: "UTG", "HJ", "CO", "BTN", "SB", "BB", "BTN/SB" heads-up. Stud: "Bring-in" or none. */
  readonly position: string;
  /** Starting hand class, "AKs". Stud: the group of your first three cards (`studGroup`), "Big pair (J–A)". */
  readonly cls: string;
  /** Your cards, "Ah Kh" (Stud: all of them, in the order dealt). */
  readonly cards: string;
  readonly bigBlind: number;
  /** Your stack as the hand started, chips. */
  readonly startStack: number;
  readonly endStack: number;
  /** Players left in the event once the hand was over. */
  readonly playersLeft: number;
  /** Average stack in the event once the hand was over, chips. */
  readonly averageStack: number;
  /** Your prize equity by ICM once the hand was over (dollars; projected while registration is open). */
  readonly icm: number | null;
  /** Places paid as the hand was played (projected while registration is open); absent on older records. */
  readonly paid?: number;
  readonly played: boolean;
  readonly raised: boolean;
  readonly showdown: boolean;
  /** Your hand at showdown, "Full house, kings over sevens"; null without one. */
  readonly made: string | null;
  /** For ranking showdown hands: category then tiebreaks. */
  readonly madeRank: readonly number[] | null;
  /** The pot in all, chips. */
  readonly pot: number;
  /** Who won the pot you lost (their name and cards), for bad beats. */
  readonly beatBy: string | null;
  /** The whole hand (every player's cards, the board, each action), for the hand history viewer. */
  readonly log?: HandLog;
}

/** A row's game: as recorded, or from its hand log, or Hold'em. */
export const rowGame = (r: HandRow): GameKind => r.game ?? (r.log ? VARIANT_GAME[r.log.hand.variant] : undefined) ?? "holdem";

/**
 * The game as the analytics keep it apart: each game, and a PLO bomb pot on
 * its own (no preflop, so no hands played or raised before the flop, and
 * everyone sees the flop: its numbers are nothing like PLO's).
 */
export type StatGame = GameKind | "omahaBomb";
export const statGame = (r: HandRow): StatGame => (r.log?.hand.bombPot ? "omahaBomb" : rowGame(r));
/** The game a stat game is dealt as (a bomb pot is Omaha). */
export const baseGame = (g: StatGame): GameKind => (g === "omahaBomb" ? "omaha" : g);

/**
 * A stored row as today's views read it: its game set, and its starting hand in
 * its own game's groups. Omaha rows saved before Omaha had groups carry a
 * Hold'em class from their first two cards ("AKo"); they're grouped again from
 * their cards.
 */
export function upgradeRow(r: HandRow): HandRow {
  const game = rowGame(r);
  const groups = groupsOf(game);
  if (!groups || groups.includes(r.cls) || !r.cards) return r.game || game === "holdem" ? r : { ...r, game };
  const cards = r.cards.split(" ").filter(Boolean).map(cardFromString);
  return { ...r, game, cls: startingClass(game, cards) };
}

export const netChips = (r: HandRow) => r.endStack - r.startStack;
export const netBb = (r: HandRow) => (r.endStack - r.startStack) / r.bigBlind;
export const stackBb = (r: HandRow) => r.startStack / r.bigBlind;
export const won = (r: HandRow) => r.endStack > r.startStack;

/** Everything a row needs besides the hand itself. */
export interface RowContext {
  readonly label: string;
  readonly clockMs: number;
  readonly level: number;
  readonly day: number;
  readonly entry: number;
  readonly playersLeft: number;
  readonly averageStack: number;
  readonly icm: number | null;
  /** Names by hand seat, for "beaten by". */
  readonly names: readonly string[];
  readonly log?: HandLog;
  readonly paid?: number;
}

/** The record of one finished hand, from your seat. */
export function handRow(hand: Hand, result: HandResult, seat: number, startStack: number, endStack: number, ctx: RowContext): HandRow {
  const b = hand.betting;
  const game = hand.config.game ?? "holdem";
  const stud = isStud(game);
  // The first round of betting: preflop, or Stud's third street (where the bring-in isn't voluntary).
  const pre = b.log.filter((x) => x.seat === seat && x.street === (stud ? "third" : "preflop"));
  const showdown = b.status === "showdown" && !b.players[seat]!.folded;
  const rank: HandRank | null = showdown ? (result.ranks[seat] ?? null) : null;
  const lowHand = showdown ? result.lows?.[seat] : undefined;
  const pot = b.players.reduce((s, p) => s + p.totalCommitted, 0) + b.deadMoney;
  let beatBy: string | null = null;
  if (showdown && endStack < startStack) {
    const winner = result.winnings.map((w, i) => ({ w, i })).filter((x) => x.i !== seat && x.w > 0).sort((a, c) => c.w - a.w)[0];
    if (winner) {
      const theirs = result.ranks[winner.i];
      const theirLow = result.lows?.[winner.i];
      const what = describeShown(game, theirs, theirLow, result.badugis?.[winner.i]) ?? "";
      beatBy = `${ctx.names[winner.i] ?? "Opponent"} (${hand.holeCards[winner.i]!.map(cardToString).join(" ")}${what ? `, ${what}` : ""})`;
    }
  }
  // Razz is won by the low hand; hi-lo games show both halves.
  const made = !showdown ? null : describeShown(game, rank, lowHand, result.badugis?.[seat]);
  // For ranking showdown hands: a low by its score (lower is better), a high hand by category and kickers.
  const madeRank = !showdown ? null : (isStudLow(game) || (isDraw(game) && game !== "draw5")) && lowHand ? [-lowHand.score] : rank ? [rank.category, ...rank.tiebreak] : null;
  return {
    ...(game !== "holdem" ? { game } : {}),
    label: ctx.label,
    clockMs: ctx.clockMs,
    level: ctx.level,
    day: ctx.day,
    entry: ctx.entry,
    players: b.players.length,
    position: stud ? (seat === b.bigBlindSeat ? "Bring-in" : "") : (positionNames(b.players.length, b.button)[seat] ?? ""),
    cls: startingClass(game, hand.holeCards[seat]!, isDraw(game) ? dealtCards(hand, seat) : hand.holeCards[seat]!),
    cards: hand.holeCards[seat]!.map(cardToString).join(" "),
    bigBlind: b.bigBlind,
    startStack,
    endStack,
    playersLeft: ctx.playersLeft,
    averageStack: Math.round(ctx.averageStack),
    icm: ctx.icm === null ? null : Math.round(ctx.icm),
    played: pre.some((x) => x.type === "call" || x.type === "raise" || x.type === "bet"),
    raised: pre.some((x) => x.type === "raise" || x.type === "bet"),
    showdown,
    made,
    madeRank,
    pot,
    beatBy,
    ...(ctx.log ? { log: ctx.log } : {}),
    ...(ctx.paid !== undefined ? { paid: ctx.paid } : {}),
  };
}

/** Positions in acting order for a table of `players`, e.g. 6: UTG, HJ, CO, BTN, SB, BB. */
export function positionsFor(players: number): string[] {
  const names = positionNames(players, 0);
  // Seat 0 is the button: acting order runs from the seat after the big blind round to the blinds.
  return [...names.slice(3), ...names.slice(0, 3)].filter(Boolean);
}

export interface RowFilter {
  /** One game only, or null for every game. */
  readonly game?: GameKind | null;
  /** Players dealt in, or null for any. */
  readonly players: number | null;
  /** Positions to include; empty for any. */
  readonly positions: readonly string[];
  /** Starting hand classes; empty for any. */
  readonly classes: readonly string[];
  /** Stack in big blinds, inclusive. */
  readonly minBb: number;
  readonly maxBb: number;
  /** Only hands you played (put money in voluntarily). */
  readonly playedOnly: boolean;
}

export const anyFilter = (maxBb = Infinity): RowFilter => ({ players: null, positions: [], classes: [], minBb: 0, maxBb, playedOnly: false });

export function filterRows(rows: readonly HandRow[], f: RowFilter): HandRow[] {
  return rows.filter(
    (r) =>
      (!f.game || rowGame(r) === f.game) &&
      (f.players === null || r.players === f.players) &&
      (f.positions.length === 0 || f.positions.includes(r.position)) &&
      (f.classes.length === 0 || f.classes.includes(r.cls)) &&
      stackBb(r) >= f.minBb &&
      stackBb(r) <= f.maxBb &&
      (!f.playedOnly || r.played),
  );
}

/** Rows added up by starting hand, for the 13 × 13 grid. */
export function gridOf(rows: readonly HandRow[]): HandGrid {
  const g: HandGrid = {};
  for (const r of rows) {
    const c: HandCell = (g[r.cls] ??= emptyCell());
    c.dealt++;
    if (r.played) c.played++;
    if (r.raised) c.raised++;
    if (won(r)) c.won++;
    if (r.showdown) {
      c.showdowns++;
      if (won(r)) c.showdownsWon++;
    }
    c.netBb += netBb(r);
  }
  return g;
}

/** The best hand you made at showdown. */
export function bestHand(rows: readonly HandRow[]): HandRow | null {
  return rows.reduce<HandRow | null>((best, r) => (r.madeRank && (!best || compareRank(r.madeRank, best.madeRank!) > 0) ? r : best), null);
}

/** Worst beat: the strongest hand you lost a showdown with. */
export function worstBeat(rows: readonly HandRow[]): HandRow | null {
  return bestHand(rows.filter((r) => r.showdown && r.endStack < r.startStack));
}

export const biggestWin = (rows: readonly HandRow[]) => rows.reduce<HandRow | null>((b, r) => (netChips(r) > 0 && (!b || netBb(r) > netBb(b)) ? r : b), null);
export const biggestLoss = (rows: readonly HandRow[]) => rows.reduce<HandRow | null>((b, r) => (netChips(r) < 0 && (!b || netBb(r) < netBb(b)) ? r : b), null);

function compareRank(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

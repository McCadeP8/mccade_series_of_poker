/**
 * The hand log: a finished hand written out as three flat tables.
 *
 *   hands    one row per hand
 *   players  one row per player in a hand
 *   actions  one row per action
 *
 * Every value is a string, number, boolean or null, so the tables export
 * straight to CSV or JSON for analysis in Python. A logged hand holds enough to
 * be replayed exactly: the seed, the setup and every action.
 *
 * Each action also records the actor's hand strength (from their own cards
 * and the board at that moment only).
 */
import {
  applyAction,
  legalActions,
  potTotal,
  startHand as startBetting,
  type Action,
  type AnteType,
  type BettingState,
  type Street,
} from "./betting";
import { cardToString } from "./cards";
import { actInHand, dealHand, finishHand, type Hand, type HandConfig } from "./hand";
import { describeHand, type HandRank } from "./handRank";
import { describeLow, isHiLo, isHoldemVariant, type GameKind, type LowHand } from "./games";
import { strengthNow } from "./handStrength";
import { isStud, studStrength } from "./stud";
import { describeBadugi, describeDraw, drawStrength, isDraw, isSplitDraw } from "./draw";

const BOARD_CARDS: Record<Street, number> = { preflop: 0, flop: 3, turn: 4, river: 5, third: 0, fourth: 0, fifth: 0, sixth: 0, seventh: 0 };
/** Stud: cards each player holds once a street is dealt. */
const STUD_CARDS: Partial<Record<Street, number>> = { third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7 };
import type { HandResult } from "./pots";

export interface HandRow {
  handId: string;
  /** The tournament or sitting this hand belongs to. */
  gameId: string;
  handNumber: number;
  /** Blind level, counting from 1. */
  level: number;
  /** The game: No-Limit or Limit Hold'em, Pot-Limit or Limit Omaha (high, or hi-lo 8 or better). */
  variant: Variant;
  seed: number;
  playerCount: number;
  buttonSeat: number;
  smallBlind: number;
  bigBlind: number;
  ante: number;
  anteType: AnteType;
  anteFirst: boolean;
  /** Stud: the bring-in (the small bet is `bigBlind`; `smallBlind` is unused). */
  bringIn?: number;
  /** No small blind was posted (dead small blind after a player left the table). */
  deadSmallBlind?: boolean;
  /** "table.hand", e.g. "1.14": table 1's 14th hand. */
  label?: string;
  /** Tournament clock at the deal and at the end of the hand, in ms. */
  startClockMs?: number;
  endClockMs?: number;
  /** Community cards, for example "2d 5d 3s Ks 3h". Empty if the hand ended before the flop. */
  board: string;
  /**
   * All five community cards, including any that were never dealt because the
   * hand ended early: the cards that would have come off the deck next.
   */
  fullBoard: string;
  /** Two boards (Double Board Bomb Pot): the second board, as `board`. */
  board2?: string;
  /** Bomb pot: everyone anted and the hand began on the flop. */
  bombPot?: boolean;
  /** The last street that had betting. */
  street: Street;
  /** "showdown" or "uncontested" (everyone else folded). */
  ending: "showdown" | "uncontested";
  /** Every chip that went in, including any uncalled bet later returned. */
  totalPot: number;
  actionCount: number;
  /** Players still in the tournament when the hand began. */
  playersLeft: number;
}

export interface HandPlayerRow {
  handId: string;
  /** Seat within this hand, 0 to playerCount - 1, clockwise. */
  seat: number;
  /** Seat at the table, which stays the same from hand to hand. */
  tableSeat: number;
  name: string;
  isHero: boolean;
  /** BTN, SB, BB, UTG, UTG+1, HJ, CO; heads-up the button is "BTN/SB". */
  position: string;
  startingStack: number;
  startingStackBb: number;
  /** For example "As Kd". Draw games: the hand at the end. */
  holeCards: string;
  /** Draw games: the hand as dealt, before any draw. */
  dealtCards?: string;
  /** Chips put in over the hand, not counting a big blind ante. */
  committed: number;
  /** Chips won from pots. */
  won: number;
  /** Uncalled chips returned. */
  refunded: number;
  finalStack: number;
  /** Final stack minus starting stack. */
  net: number;
  /** The street the player folded on, or null. */
  foldedOn: Street | null;
  allIn: boolean;
  wentToShowdown: boolean;
  wonAPot: boolean;
  /** For example "Pair of fives". Null unless the player went to showdown. */
  handDescription: string | null;
  /** Two boards (bomb pots) at showdown: the hand on each board, top then bottom (`handDescription` is the top's). */
  boardDescriptions?: readonly [string | null, string | null];
  /** Two boards at showdown: whether this player won (or split) each board's half, top then bottom. */
  wonBoards?: readonly [boolean, boolean];
  /** Finishing place if the player busted on this hand, otherwise null. */
  place: number | null;
}

export interface ActionRow {
  handId: string;
  /** Order within the hand, starting at 0. */
  actionIndex: number;
  street: Street;
  seat: number;
  position: string;
  /** Stud: "bringIn" is the forced bring-in on third street. Draw games: "draw" (`drew` cards; 0 stood pat). */
  action: "fold" | "check" | "call" | "bet" | "raise" | "bringIn" | "draw";
  /** A draw: cards thrown away and drawn. */
  drew?: number;
  /** A draw: which cards went (bit i for card i), for replaying. */
  discard?: number;
  /** A draw: the player's hand after it, for example "7s 5d 4c 3h 2s". */
  cards?: string;
  /** Chips this action added to the pot. */
  amount: number;
  /** The player's total for the street after the action. */
  to: number;
  allIn: boolean;
  /** Chips the player needed to call before acting. */
  toCall: number;
  /** toCall / (winnable pot + toCall), or 0 when there was nothing to call. The winnable pot leaves out chips beyond what this player can match. */
  potOdds: number;
  potBefore: number;
  potAfter: number;
  stackBefore: number;
  stackAfter: number;
  /** Stack-to-pot ratio after the action, using the effective stack. */
  sprAfter: number;
  /** Players not folded after the action. */
  playersInHand: number;
  /** The actor's hand strength (0 to 1) from their own cards and the board at that moment. */
  handStrength: number;
}

export interface HandLog {
  hand: HandRow;
  players: HandPlayerRow[];
  actions: ActionRow[];
}

/** Who was sitting in a hand seat. Optional: unnamed seats are called "Seat N". */
export interface LoggedPlayer {
  readonly name: string;
  readonly tableSeat: number;
  readonly isHero: boolean;
  /** Finishing place if this hand knocked them out. */
  readonly place?: number | null;
}

export interface HandLogMeta {
  readonly handId: string;
  readonly gameId?: string;
  readonly handNumber?: number;
  readonly level?: number;
  readonly playersLeft?: number;
  /** How the hand is named: "table.hand", e.g. "1.14". */
  readonly label?: string;
  /** Tournament clock when the hand was dealt and when it ended, in ms. */
  readonly startClockMs?: number;
  readonly endClockMs?: number;
  /** By hand seat. */
  readonly players?: readonly LoggedPlayer[];
}

/** Position names by seat, for example ["BTN", "SB", "BB", "UTG", "HJ", "CO"]. */
export function positionNames(seatCount: number, button: number, buttonBlind = false): string[] {
  // A button blind (Short Deck): no blinds but the button's, so every seat from its left is UTG on round to the cutoff.
  if (buttonBlind && seatCount > 2) {
    const wider = positionNames(seatCount + 2, 0).filter((n) => n !== "SB" && n !== "BB");
    return Array.from({ length: seatCount }, (_, seat) => wider[(seat - button + seatCount) % seatCount]!);
  }
  const names = new Array<string>(seatCount).fill("");
  if (seatCount === 2) {
    names[button] = "BTN/SB";
    names[(button + 1) % 2] = "BB";
    return names;
  }
  names[button] = "BTN";
  names[(button + 1) % seatCount] = "SB";
  names[(button + 2) % seatCount] = "BB";
  // The seats between the big blind and the button, in the order they act.
  const middle = seatCount - 3;
  for (let index = 0; index < middle; index++) {
    const fromButton = middle - 1 - index;
    const name =
      fromButton === 0 ? "CO" : fromButton === 1 ? "HJ" : index === 0 ? "UTG" : `UTG+${index}`;
    names[(button + 3 + index) % seatCount] = name;
  }
  return names;
}

const round = (value: number, places: number) => Number(value.toFixed(places));

/** The stack that can actually be played for: no more than the biggest opponent still in. */
function effectiveStack(state: BettingState, seat: number): number {
  const own = state.players[seat]!.stack;
  const opponents = state.players.filter((p) => p.seat !== seat && !p.folded).map((p) => p.stack);
  return opponents.length ? Math.min(own, Math.max(...opponents)) : own;
}

function toAction(type: ActionRow["action"], to: number, discard = 0): Action {
  if (type === "draw") return { type: "draw", discard: [0, 1, 2, 3, 4].filter((i) => discard & (1 << i)) };
  return type === "bet" || type === "raise" ? { type: "raise", to } : type === "bringIn" ? { type: "call" } : { type };
}

/** Writes a finished hand out as its three tables. */
export function buildHandLog(hand: Hand, result: HandResult, meta: HandLogMeta): HandLog {
  const { config, betting } = hand;
  const { handId } = meta;
  const seatCount = config.stacks.length;
  const positions = positionNames(seatCount, config.button, !!config.buttonBlind);
  const anteType: AnteType = (config.ante ?? 0) > 0 ? (config.anteType ?? "bigBlind") : "none";

  // Walk the betting again from the start to capture the state around each action.
  const actions: ActionRow[] = [];
  const foldedOn = new Array<Street | null>(seatCount).fill(null);
  // Stud: replayed through the hand (the cards say who acts first on each street).
  const stud = isStud(config.game);
  const draw = isDraw(config.game);
  // Stud and draw games replay through the hand (the cards decide who acts first, and draws change them).
  // So do the Hold'em variants whose cards change in the hand (swaps, Crazy Pineapple's discard, Fusion's extra cards).
  let replay = stud || draw || isHoldemVariant(config.game) ? dealHand(config) : null;
  const dealtCards = replay && draw ? replay.holeCards.map((h) => h.map(cardToString).join(" ")) : null;
  let state = replay ? replay.betting : startBetting(config);
  betting.log.forEach((record, actionIndex) => {
    const before = state.players[record.seat]!;
    const toCall = legalActions(state)?.callAmount ?? 0;
    const potBefore = potTotal(state);
    // Only what this player can win: chips beyond what they can match (an overshove) aren't in their pot.
    const myMax = before.totalCommitted + before.stack;
    const winnable = state.players.reduce((sum, p) => sum + Math.min(p.totalCommitted, myMax), 0) + state.deadMoney;
    if (replay) {
      replay = actInHand(replay, toAction(record.type, record.to, record.discard));
      state = replay.betting;
    } else state = applyAction(state, toAction(record.type, record.to));
    const potAfter = potTotal(state);
    if (record.type === "fold") foldedOn[record.seat] = record.street;
    actions.push({
      handId,
      actionIndex,
      street: record.street,
      seat: record.seat,
      position: positions[record.seat]!,
      action: record.type,
      amount: record.amount,
      to: record.to,
      allIn: record.allIn,
      toCall,
      potOdds: toCall > 0 ? round(toCall / (winnable + toCall), 4) : 0,
      potBefore,
      potAfter,
      stackBefore: before.stack,
      stackAfter: state.players[record.seat]!.stack,
      sprAfter: round(effectiveStack(state, record.seat) / potAfter, 2),
      playersInHand: state.players.filter((p) => !p.folded).length,
      ...(record.type === "draw" ? { drew: record.drew ?? 0, discard: record.discard ?? 0, cards: replay!.holeCards[record.seat]!.map(cardToString).join(" ") } : {}),
      handStrength: draw
        ? drawStrength(config.game as never, replay!.holeCards[record.seat]!)
        : stud
        ? studStrength(config.game!, hand.holeCards[record.seat]!.slice(0, STUD_CARDS[record.street]))
        : strengthNow((replay ?? hand).holeCards[record.seat]!, hand.board.slice(0, BOARD_CARDS[record.street])),
    });
  });

  const showdown = betting.status === "showdown";
  // Anyone who took chips from a pot: the high hand, the low half, either board.
  const winners = new Set(result.pots.flatMap((pot) => [...pot.winners, ...(pot.lowWinners ?? []), ...(pot.winners2 ?? [])]));
  const wonBoard = (seat: number, which: "winners" | "winners2") => result.pots.some((pot) => (pot[which] ?? []).includes(seat));
  const players: HandPlayerRow[] = betting.players.map((player) => {
    const seat = player.seat;
    const who = meta.players?.[seat];
    const startingStack = config.stacks[seat]!;
    const rank = result.ranks[seat];
    return {
      handId,
      seat,
      tableSeat: who?.tableSeat ?? seat,
      name: who?.name ?? `Seat ${seat}`,
      isHero: who?.isHero ?? false,
      position: positions[seat]!,
      startingStack,
      startingStackBb: round(startingStack / config.bigBlind, 1),
      holeCards: hand.holeCards[seat]!.map(cardToString).join(" "),
      ...(dealtCards ? { dealtCards: dealtCards[seat]! } : {}),
      committed: player.totalCommitted,
      won: result.winnings[seat]!,
      refunded: result.refunds[seat]!,
      finalStack: result.finalStacks[seat]!,
      net: result.finalStacks[seat]! - startingStack,
      foldedOn: foldedOn[seat]!,
      allIn: player.allIn,
      wentToShowdown: showdown && !player.folded,
      wonAPot: winners.has(seat),
      handDescription: describeShown(config.game ?? "holdem", rank, result.lows?.[seat], result.badugis?.[seat]),
      ...(result.ranks2 && rank
        ? {
            boardDescriptions: [describeShown(config.game ?? "holdem", rank, null), describeShown(config.game ?? "holdem", result.ranks2[seat], null)] as const,
            wonBoards: [wonBoard(seat, "winners"), wonBoard(seat, "winners2")] as const,
          }
        : {}),
      place: who?.place ?? null,
    };
  });

  const handRow: HandRow = {
    handId,
    gameId: meta.gameId ?? "",
    handNumber: meta.handNumber ?? 1,
    level: meta.level ?? 1,
    variant: variantOf(config),
    seed: config.seed,
    playerCount: seatCount,
    buttonSeat: config.button,
    smallBlind: config.smallBlind,
    bigBlind: config.bigBlind,
    ante: anteType === "none" ? 0 : (config.ante ?? 0),
    anteType,
    anteFirst: config.anteFirst ?? false,
    ...(stud ? { bringIn: betting.bringIn ?? config.bringIn } : {}),
    ...(config.deadSmallBlind ? { deadSmallBlind: true } : {}),
    board: hand.board.map(cardToString).join(" "),
    fullBoard: stud || draw ? hand.board.map(cardToString).join(" ") : [...hand.board, ...hand.deck.slice(0, 5 - hand.board.length)].map(cardToString).join(" "),
    ...(hand.board2 ? { board2: hand.board2.map(cardToString).join(" ") } : {}),
    ...(betting.bombPot ? { bombPot: true } : {}),
    street: betting.street,
    ending: showdown ? "showdown" : "uncontested",
    totalPot: potTotal(betting),
    actionCount: actions.length,
    playersLeft: meta.playersLeft ?? seatCount,
    ...(meta.label !== undefined ? { label: meta.label } : {}),
    ...(meta.startClockMs !== undefined ? { startClockMs: meta.startClockMs, endClockMs: meta.endClockMs } : {}),
  };

  return { hand: handRow, players, actions };
}

/** A shown hand in words: Razz by its low, hi-lo games by both halves ("Flush, ace high; low 8-6-4-2-A"), Badeucy and Badacey by the low and the Badugi. */
export function describeShown(game: GameKind, rank: HandRank | null | undefined, low: LowHand | null | undefined, badugi?: LowHand | null): string | null {
  if (game === "draw5") return rank ? describeHand(rank) : null;
  if (isSplitDraw(game)) return low && badugi ? `${describeDraw(game, low)}; ${describeBadugi(badugi)}` : low ? describeDraw(game, low) : null;
  if (isDraw(game)) return low ? describeDraw(game, low) : null;
  if (!rank) return null;
  if (game === "razz") return low ? `${describeLow(low)} low` : describeHand(rank);
  if (game === "razz27") return low ? `${describeDraw("triple27", low)} low` : describeHand(rank);
  if (isHiLo(game)) return `${describeHand(rank)}; ${low ? `low ${describeLow(low)}` : "no low"}`;
  return describeHand(rank);
}

export type Variant =
  | "NLHE" | "LHE" | "PLHE" | "PLO" | "PLO8" | "LO" | "O8" | "PLO5" | "BIGO"
  | "STUD" | "STUD8" | "STUDHL" | "RAZZ" | "RAZZ27"
  | "27SD" | "27TD" | "PL27TD" | "A5TD" | "BADUGI" | "5CD" | "BADEUCY" | "BADACEY"
  | "SHORTDECK" | "PINEAPPLE" | "FUSION" | "SWAP" | "WATERMELON";
const VARIANTS: Record<Variant, Pick<HandConfig, "game" | "limit" | "potLimit">> = {
  NLHE: {},
  LHE: { limit: true },
  PLHE: { potLimit: true },
  PLO: { game: "omaha", potLimit: true },
  PLO8: { game: "omaha8", potLimit: true },
  LO: { game: "omaha", limit: true },
  O8: { game: "omaha8", limit: true },
  PLO5: { game: "omaha5", potLimit: true },
  BIGO: { game: "bigO", potLimit: true },
  STUD: { game: "stud", limit: true },
  STUD8: { game: "stud8", limit: true },
  STUDHL: { game: "studHL", limit: true },
  RAZZ: { game: "razz", limit: true },
  RAZZ27: { game: "razz27", limit: true },
  "27SD": { game: "draw27" },
  "27TD": { game: "triple27", limit: true },
  PL27TD: { game: "triple27", potLimit: true },
  A5TD: { game: "tripleA5", limit: true },
  BADUGI: { game: "badugi", limit: true },
  "5CD": { game: "draw5", potLimit: true },
  BADEUCY: { game: "badeucy", limit: true },
  BADACEY: { game: "badacey", limit: true },
  SHORTDECK: { game: "shortDeck" },
  PINEAPPLE: { game: "pineapple" },
  FUSION: { game: "fusion", potLimit: true },
  SWAP: { game: "swap" },
  WATERMELON: { game: "watermelon" },
};
/** A hand's game, as the log names it. */
export function variantOf(config: Pick<HandConfig, "game" | "limit" | "potLimit">): Variant {
  const game = config.game ?? "holdem";
  const found = (Object.keys(VARIANTS) as Variant[]).find((v) => (VARIANTS[v].game ?? "holdem") === game && !!VARIANTS[v].limit === !!config.limit && !!VARIANTS[v].potLimit === (!!config.potLimit && !config.limit));
  return found ?? "NLHE";
}
const setupOfVariant = (v: Variant) => VARIANTS[v] ?? {};

/** The setup a logged hand was dealt from. */
export function configFromLog(log: HandLog): HandConfig {
  const { hand } = log;
  const bySeat = log.players.slice().sort((a, b) => a.seat - b.seat);
  return {
    stacks: bySeat.map((player) => player.startingStack),
    button: hand.buttonSeat,
    smallBlind: hand.smallBlind,
    bigBlind: hand.bigBlind,
    ante: hand.ante,
    anteType: hand.anteType,
    anteFirst: hand.anteFirst,
    deadSmallBlind: hand.deadSmallBlind,
    ...(hand.bringIn !== undefined ? { bringIn: hand.bringIn } : {}),
    ...setupOfVariant(hand.variant),
    // A bomb pot (everyone antes, the hand starts on the flop), on two boards if it was dealt two.
    ...(hand.bombPot ? { bombPot: true } : {}),
    ...(hand.board2 ? { boards: 2 as const } : {}),
    seed: hand.seed,
  };
}

/**
 * Plays a logged hand again from its seed, setup and actions, and returns the
 * hand and its payout. Throws if the log holds an action that is not legal.
 */
export function replayHand(log: HandLog): { hand: Hand; result: HandResult } {
  let hand = dealHand(configFromLog(log));
  const inOrder = log.actions.slice().sort((a, b) => a.actionIndex - b.actionIndex);
  for (const row of inOrder) {
    if (hand.betting.toAct !== row.seat) {
      throw new Error(`Action ${row.actionIndex}: seat ${row.seat} acted out of turn`);
    }
    hand = actInHand(hand, toAction(row.action, row.to, row.discard));
  }
  if (hand.betting.status === "betting") throw new Error("The logged hand stops before it is over");
  return { hand, result: finishHand(hand) };
}

type Cell = string | number | boolean | null;

/** Turns rows into CSV text with a header line. Null becomes an empty cell. */
export function toCsv<Row extends object>(rows: readonly Row[]): string {
  if (rows.length === 0) return "";
  const columns = Object.keys(rows[0]!);
  const cell = (value: Cell): string => {
    if (value === null) return "";
    const text = String(value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const lines = rows.map((row) =>
    columns.map((column) => cell((row as Record<string, Cell>)[column] ?? null)).join(","),
  );
  return [columns.join(","), ...lines].join("\n") + "\n";
}

/** Stacks many hand logs into the three tables. */
export function combineLogs(logs: readonly HandLog[]) {
  return {
    hands: logs.map((log) => log.hand),
    players: logs.flatMap((log) => log.players),
    actions: logs.flatMap((log) => log.actions),
  };
}

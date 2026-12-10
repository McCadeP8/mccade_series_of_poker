/**
 * A single-table tournament: the same players play hand after hand with stacks
 * carried over, the button moving round, blinds rising by level, and players
 * finishing in the order they run out of chips, until one has them all.
 *
 * No screen code lives here, so a whole tournament can be run by tests or bots
 * alone.
 *
 * Levels rise after a set number of hands. The tournament clock (build plan
 * step 13) will replace that with time.
 */
import type { MixKind } from "./mixed";
import type { GameKind } from "../engine/games";
import type { TournamentInfo } from "../bots/botInput";
import type { Action } from "../engine/betting";
import { actInHand, dealHand, finishHand, isHandOver, type Hand } from "../engine/hand";
import { buildHandLog, type HandLog } from "../engine/handLog";
import type { HandResult } from "../engine/pots";
import { createRng } from "../engine/rng";

/** The game and betting a hand is dealt with, from the event's options (only what's set, so Hold'em hands stay as they were). */
export function gameSetup(o: { readonly limit?: boolean; readonly potLimit?: boolean; readonly game?: GameKind; readonly bombPot?: boolean; readonly doubleBoard?: boolean }): {
  limit?: true;
  potLimit?: true;
  game?: GameKind;
  bombPot?: true;
  boards?: 2;
  anteType?: "each";
} {
  return {
    ...(o.limit ? { limit: true } : {}),
    ...(o.potLimit && !o.limit ? { potLimit: true } : {}),
    ...(o.game && o.game !== "holdem" ? { game: o.game } : {}),
    // A bomb pot: the level's ante from everyone, two boards.
    ...(o.bombPot ? { bombPot: true, boards: 2, anteType: "each" } : {}),
    // Double board: the usual blinds and betting, two boards dealt card for card, each pot split between them.
    ...(o.doubleBoard && !o.bombPot ? { boards: 2 } : {}),
  };
}

export interface BlindLevel {
  readonly smallBlind: number;
  readonly bigBlind: number;
  /** Big blind ante: posted by the big blind for the whole table. */
  readonly ante: number;
  /** This level's length in tournament ms, if it differs from the event's `levelMs` (real structure sheets). */
  readonly ms?: number;
  /** Past the end of the structure sheet: continued along the usual ladder (`extendLevels`), not printed by the WSOP. */
  readonly estimated?: boolean;
  /**
   * Mixed games: this level's amounts for each kind of game (limit, stud,
   * pot-limit, no-limit, big-bet draw), as the WSOP's mixed sheets print them.
   * The level's own amounts are the first kind's. See `mixed.ts`.
   */
  readonly mixed?: Readonly<Partial<Record<MixKind, { readonly smallBlind: number; readonly bigBlind: number; readonly ante: number }>>>;
}

/** `startMs`: when level 1 starts on the clock (default 0; a heads-up match's blinds restart at its own start). */
type LevelClock = { readonly levels: readonly BlindLevel[]; readonly levelMs?: number; readonly startMs?: number };

/** Level `i`'s length in ms: its own, else the event's. Past the last level, the last one repeats. */
export const levelLengthMs = (o: LevelClock, i: number) => {
  const level = o.levels[Math.min(i, o.levels.length - 1)]!;
  return level.ms ?? o.levelMs ?? 0;
};

/** When level `i` (from 0, may be past the last level) starts on the tournament clock. */
export function levelStartMs(o: LevelClock, i: number): number {
  let ms = o.startMs ?? 0;
  for (let k = 0; k < i; k++) ms += levelLengthMs(o, k);
  return ms;
}

/** The level running at a clock time, counting on past the last level (which repeats). */
export function levelNumberAt(o: LevelClock, clockMs: number): number {
  clockMs -= o.startMs ?? 0;
  let i = 0;
  let end = levelLengthMs(o, 0);
  while (end <= clockMs && levelLengthMs(o, i) > 0) end += levelLengthMs(o, ++i);
  return i;
}

/** The blinds' index at a clock time: `levelNumberAt`, held at the last level. */
export const levelIndexAt = (o: LevelClock, clockMs: number) => Math.min(o.levels.length - 1, levelNumberAt(o, clockMs));

export interface TablePlayer {
  readonly name: string;
  readonly stack: number;
  readonly isHero: boolean;
  /** Tag Team: the teammate in the seat (in front) and the one behind them. */
  readonly team?: { readonly playing: string; readonly behind: string; readonly playingPerson: number; readonly behindPerson: number };
}

export interface SessionOptions {
  readonly seed: number;
  /** Quick Game: an endless table that never has a winner (lost stacks are bought back every hand). */
  readonly cashGame?: boolean;
  readonly playerCount: number;
  readonly startingStack: number;
  /** Blind levels in order. The last one repeats for as long as play continues. */
  readonly levels: readonly BlindLevel[];
  /** Hands per level, used when `levelMs` is not set. */
  readonly handsPerLevel: number;
  /**
   * Clock-driven levels: tournament time per level, in ms. Tournament time is
   * not wall time: each action adds the time it took (real for you, a sampled
   * think time for bots) and each deal adds `handOverheadMs`.
   */
  readonly levelMs?: number;
  /** When level 1 starts on the clock (a heads-up match's own start); default 0. */
  readonly startMs?: number;
  /** Tournament time for shuffling, dealing and pushing the pot, per hand. */
  readonly handOverheadMs?: number;
  /** Extra tournament time per hand for each player dealt in (more players, slower dealing and pushing). */
  readonly overheadPerPlayerMs?: number;
  /** Names for the opponents in table seats 1, 2, ...; "Bot 1" and so on if missing. */
  readonly opponentNames?: readonly string[];
  /** Prizes by finishing place, in units of the buy-in: 1st first. None means no prizes. */
  readonly payouts?: readonly number[];
  /** What it costs to enter, in the same units as the payouts. */
  readonly buyIn?: number;
  /** The human player's name; "You" if missing. */
  readonly heroName?: string;
  /** Limit: fixed bets and raises (see `HandSetup.limit`). No-Limit if missing (and not `potLimit`). */
  readonly limit?: boolean;
  /** Pot-limit betting (see `HandSetup.potLimit`). */
  readonly potLimit?: boolean;
  /** The game dealt: Hold'em if missing, or Omaha (four hole cards; `omaha8` splits the pot high and low). */
  readonly game?: GameKind;
  /** Double Board Bomb Pot: every hand everyone antes, the flop comes with no betting before it, and two boards split each pot (see `HandSetup.bombPot`). */
  readonly bombPot?: boolean;
  /** Double-board PLO: blinds and betting as usual, but two boards, each pot split half to the best hand on each. */
  readonly doubleBoard?: boolean;
}

export interface Session {
  readonly options: SessionOptions;
  /** Everyone at the table, by table seat. Seat 0 is the human player. */
  readonly players: readonly TablePlayer[];
  /** Table seat holding the dealer button. */
  readonly button: number;
  /** How many hands have been dealt. */
  readonly handNumber: number;
  /** Index into `options.levels` for the current hand. */
  readonly levelIndex: number;
  /** Tournament time so far, in ms (see `SessionOptions.levelMs`). */
  readonly clockMs: number;
  /** How long each action of the current hand took, in tournament ms, matching `hand.betting.log`. */
  readonly turnMs: readonly number[];
  /** The hand in progress or just finished, or null before the first deal. */
  readonly hand: Hand | null;
  /** For the current hand: the table seat of each hand seat. Busted players are not dealt in. */
  readonly seats: readonly number[];
  /** Each table seat's stack when the current hand began. */
  readonly startStacks: readonly number[];
  /** Set once the current hand is over and paid out. */
  readonly result: HandResult | null;
  /** Seats at the physical table: 9, 6, 4 or 2, picked from how many players are left. */
  /** Seats at the table: one of TABLE_SIZES in a sit-and-go; a tournament's table max (2 to 10) in multi-table play. */
  readonly tableSize: number;
  /** The chair each player sits in (by table seat), or -1 once they have busted. */
  readonly chairs: readonly number[];
  /** Table seats in the order they busted, first out first. */
  readonly bustOrder: readonly number[];
  /** The log of every finished hand, oldest first. */
  readonly history: readonly HandLog[];
  /** Multi-table: the hand each busted player went out on, by table seat (player id). */
  readonly outHands?: Readonly<Record<number, HandLog>>;
  /** Multi-table: the hand's name ("1.14") and the tournament clock when it was dealt. */
  readonly handLabel?: string;
  readonly handStartMs?: number;
}

const level = (smallBlind: number, bigBlind: number): BlindLevel => ({ smallBlind, bigBlind, ante: bigBlind });

/** A sit-and-go structure for 1,000-chip stacks: 100 big blinds to start. */
export const DEFAULT_LEVELS: readonly BlindLevel[] = [
  level(5, 10),
  level(10, 20),
  level(15, 30),
  level(20, 40),
  level(30, 60),
  level(40, 80),
  level(50, 100),
  level(80, 160),
  level(100, 200),
  level(150, 300),
  level(200, 400),
  level(300, 600),
  level(400, 800),
  level(500, 1000),
];

export const DEFAULT_OPTIONS: Omit<SessionOptions, "seed"> = {
  playerCount: 9,
  startingStack: 1000,
  levels: DEFAULT_LEVELS,
  handsPerLevel: 15,
  levelMs: 30 * 60_000,
  handOverheadMs: 55_000,
  overheadPerPlayerMs: 500,
  // One unit in each; the top three are paid 5.5, 2 and 1 (the whole 9-unit pool, less 0.5).
  payouts: [5.5, 2, 1],
  buyIn: 1,
};

/** The four tables: nine seats (7-9 players), six (5-6), four (3-4) and two (heads-up). */
export const TABLE_SIZES = [2, 4, 6, 9] as const;
export type TableSize = (typeof TABLE_SIZES)[number];

/** The smallest table that seats this many players. */
export function tableSizeFor(players: number): TableSize {
  return TABLE_SIZES.find((size) => size >= players) ?? 9;
}

/** Random chairs at a table of the right size for the given players. Others get -1. */
function drawChairs(playerCount: number, seated: readonly number[], rng: () => number) {
  const tableSize = tableSizeFor(seated.length);
  const free = Array.from({ length: tableSize }, (_, chair) => chair);
  for (let i = free.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [free[i], free[j]] = [free[j]!, free[i]!];
  }
  const chairs = new Array<number>(playerCount).fill(-1);
  seated.forEach((seat, i) => (chairs[seat] = free[i]!));
  return { tableSize, chairs };
}

/** Players with chips, in clockwise order round the table. */
function inChairOrder(session: Pick<Session, "chairs" | "players">): number[] {
  return seatsWithChips(session as Session).sort((a, b) => session.chairs[a]! - session.chairs[b]!);
}

export function newSession(options: SessionOptions): Session {
  if (options.levels.length === 0) throw new Error("A tournament needs at least one blind level");
  if (!Number.isInteger(options.handsPerLevel) || options.handsPerLevel < 1) {
    throw new Error("Hands per level must be a whole number of at least one");
  }
  if (options.playerCount < 2 || options.playerCount > 9) throw new Error("A table holds 2 to 9 players");
  const players = Array.from({ length: options.playerCount }, (_, seat) => ({
    name: seat === 0 ? (options.heroName ?? "You") : (options.opponentNames?.[seat - 1] ?? `Bot ${seat}`),
    stack: options.startingStack,
    isHero: seat === 0,
  }));
  const rng = createRng(options.seed);
  const button = Math.floor(rng() * options.playerCount);
  return {
    options,
    players,
    button,
    ...drawChairs(options.playerCount, players.map((_, seat) => seat), rng),
    handNumber: 0,
    levelIndex: 0,
    clockMs: 0,
    turnMs: [],
    hand: null,
    seats: [],
    startStacks: players.map((p) => p.stack),
    result: null,
    bustOrder: [],
    history: [],
  };
}

/** The blind level a given hand (counting from 1) is played at, dealt at tournament time `clockMs`. */
function levelIndexForHand(options: SessionOptions, handNumber: number, clockMs = 0): number {
  if (options.levelMs) return levelIndexAt(options, clockMs);
  return Math.min(options.levels.length - 1, Math.floor((handNumber - 1) / options.handsPerLevel));
}

/** The blinds for the current hand. */
export function currentLevel(session: Session): BlindLevel {
  return session.options.levels[session.levelIndex]!;
}

/** The level after this one, or null on the last level. */
export function nextLevel(session: Session): BlindLevel | null {
  return session.options.levels[session.levelIndex + 1] ?? null;
}

/** Hands left at the current level, counting the one in progress. Null on the last level. */
export function handsLeftAtLevel(session: Session): number | null {
  if (!nextLevel(session) || session.options.levelMs) return null;
  const firstHandOfNext = (session.levelIndex + 1) * session.options.handsPerLevel + 1;
  return firstHandOfNext - Math.max(1, session.handNumber);
}

/** Tournament time between hands: shuffle, deal, push the pot. */
export function handOverhead(options: SessionOptions, playersDealt: number): number {
  return (options.handOverheadMs ?? 0) + (options.overheadPerPlayerMs ?? 0) * playersDealt;
}

/**
 * Clock-driven levels: tournament time left until the next level, in ms, with
 * `extraMs` of the current turn already gone. Null on the last level or when
 * levels go by hands. A level that runs out mid-hand starts at the next deal.
 */
export function levelTimeLeft(session: Session, extraMs = 0): number | null {
  const { levelMs } = session.options;
  if (!levelMs || !nextLevel(session)) return null;
  return Math.max(0, levelStartMs(session.options, session.levelIndex + 1) - (session.clockMs + extraMs));
}

/** Table seats that still have chips. */
export function seatsWithChips(session: Session): number[] {
  return session.players.flatMap((p, seat) => (p.stack > 0 ? [seat] : []));
}

/** True when the tournament has a winner: one player has all the chips. */
export function isSessionOver(session: Session): boolean {
  return !session.options.cashGame && seatsWithChips(session).length < 2;
}

/**
 * A player's finishing place, with 1 for the winner, or null while they still
 * have chips and the tournament is going on.
 */
export function placeOf(session: Session, tableSeat: number): number | null {
  const bustIndex = session.bustOrder.indexOf(tableSeat);
  if (bustIndex >= 0) return session.players.length - bustIndex;
  return isSessionOver(session) && session.result ? 1 : null;
}

/** Pays out the hand if it has ended and moves the chips into the table stacks. */
function settle(session: Session, hand: Hand): Session {
  if (!isHandOver(hand)) return { ...session, hand, result: null };
  const result = finishHand(hand);
  const players = session.players.map((player, tableSeat) => {
    const handSeat = session.seats.indexOf(tableSeat);
    return handSeat < 0 ? player : { ...player, stack: result.finalStacks[handSeat]! };
  });

  // Players who bust in the same hand finish in order of the chips they started
  // it with: the smaller stack takes the lower place.
  const busted = session.seats
    .filter((seat) => players[seat]!.stack === 0)
    .sort((a, b) => session.startStacks[a]! - session.startStacks[b]!);

  const bustOrder = [...session.bustOrder, ...busted];

  const log = buildHandLog(hand, result, {
    handId: `${session.options.seed}-${session.handNumber}`,
    gameId: String(session.options.seed),
    handNumber: session.handNumber,
    level: session.levelIndex + 1,
    playersLeft: session.seats.length,
    players: session.seats.map((tableSeat) => {
      const bustIndex = bustOrder.indexOf(tableSeat);
      return {
        name: players[tableSeat]!.name,
        tableSeat,
        isHero: players[tableSeat]!.isHero,
        place: bustIndex >= 0 ? players.length - bustIndex : null,
      };
    }),
  });

  return { ...session, players, hand, result, bustOrder, history: [...session.history, log] };
}

/** Deals the next hand to everyone who still has chips, moving the button on one seat. */
export function dealNextHand(session: Session): Session {
  if (session.hand && !session.result) throw new Error("The current hand is not finished");
  if (isSessionOver(session)) throw new Error("The tournament is over");

  const { options } = session;
  // After a bust-out everyone is redrawn to new chairs, at a smaller table if
  // the field now fits one, and the button is drawn again.
  let { chairs, tableSize } = session;
  let redrawn = false;
  const alive = seatsWithChips(session);
  if (session.players.some((p, seat) => p.stack === 0 && chairs[seat]! >= 0)) {
    const rng = createRng((options.seed ^ (session.handNumber * 2654435761)) >>> 0);
    ({ chairs, tableSize } = drawChairs(session.players.length, alive, rng));
    redrawn = true;
  }
  const seats = inChairOrder({ chairs, players: session.players });
  const handNumber = session.handNumber + 1;
  const clockMs = session.clockMs + (session.handNumber > 0 ? handOverhead(options, session.seats.length) : 0);
  const levelIndex = levelIndexForHand(options, handNumber, clockMs);
  const blinds = options.levels[levelIndex]!;

  // For the first hand the button stays on the randomly drawn player.
  let button = session.button;
  if (redrawn) {
    button = seats[Math.floor(createRng((options.seed + session.handNumber * 7919 + 1) >>> 0)() * seats.length)]!;
  } else if (session.handNumber > 0 || !seats.includes(button)) {
    // The button passes clockwise to the next chair.
    button = seats[(seats.indexOf(button) + 1) % seats.length]!;
  }

  const hand = dealHand({
    stacks: seats.map((seat) => session.players[seat]!.stack),
    button: seats.indexOf(button),
    smallBlind: blinds.smallBlind,
    bigBlind: blinds.bigBlind,
    ante: blinds.ante,
    anteType: "bigBlind",
    ...gameSetup(options),
    seed: (options.seed + session.handNumber * 7919) >>> 0,
  });

  return settle(
    {
      ...session,
      button,
      seats,
      chairs,
      tableSize,
      handNumber,
      levelIndex,
      clockMs,
      turnMs: [],
      startStacks: session.players.map((p) => p.stack),
      result: null,
    },
    hand,
  );
}

/** Applies the action of the player to act in the current hand. */
export function actInSession(session: Session, action: Action, elapsedMs = 0): Session {
  if (!session.hand || session.result) throw new Error("There is no hand in progress");
  const timed = { ...session, clockMs: session.clockMs + elapsedMs, turnMs: [...session.turnMs, elapsedMs] };
  return settle(timed, actInHand(session.hand, action));
}

/** The table seat whose turn it is, or null. */
export function tableSeatToAct(session: Session): number | null {
  const toAct = session.hand && !session.result ? session.hand.betting.toAct : null;
  return toAct === null ? null : session.seats[toAct]!;
}

/** The prize for a finishing place (1 = winner), or 0 if it isn't paid. */
export function prizeFor(session: Session, place: number): number {
  return session.options.payouts?.[place - 1] ?? 0;
}

/**
 * What a player at this table knows about the tournament: how many are left,
 * how many are paid, where their stack ranks, and the prizes. A single table
 * shows every stack, so the payouts let bots work out ICM exactly.
 */
export function tournamentInfo(session: Session, tableSeat: number): TournamentInfo {
  const alive = seatsWithChips(session);
  // During a hand, count chips already bet as still the player's.
  const chipsOf = (seat: number) => {
    const handSeat = session.seats.indexOf(seat);
    const state = handSeat >= 0 && session.hand ? session.hand.betting.players[handSeat] : null;
    return state && !session.result ? state.stack + state.totalCommitted : session.players[seat]!.stack;
  };
  const inPlay = session.seats.length > 0 ? session.seats : alive;
  const stacks = inPlay.map(chipsOf);
  const chipsInPlay = stacks.reduce((a, b) => a + b, 0);
  const mine = chipsOf(tableSeat);
  const payouts = session.options.payouts ?? [];
  const left = inPlay.length;
  const bustNow = payouts[left - 1] ?? 0;
  const nextUp = payouts[left - 2] ?? 0;
  return {
    playersLeft: left,
    placesPaid: payouts.length,
    averageStack: Math.round(chipsInPlay / Math.max(1, left)),
    nextPayJump: nextUp - bustNow,
    chipsInPlay,
    level: session.levelIndex + 1,
    payouts,
  };
}

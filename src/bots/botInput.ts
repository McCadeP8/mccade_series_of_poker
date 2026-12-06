/**
 * The bot input builder (build plan step 9): one wide row of numbers describing
 * everything a bot may know at the moment it acts.
 *
 * Leak rule: a bot must never see other players' hole cards, the deck, the seed
 * (which decides the deck), or anything from the hand's future. So the row is
 * built from a `BotView`, and `botView` is the only way to get one from a hand:
 * it copies the public betting state, the board dealt so far and the acting
 * player's own two cards, and nothing else.
 *
 * Seats in the row are relative to the bot: opponent 1 is the next seat
 * clockwise, and so on. Missing opponents (short tables) are filled with zeros,
 * so the row always has the same columns in the same order.
 */
import { rankHole } from "../engine/games";
import { legalActions, potTotal, type ActionRecord, type BettingState, type Street } from "../engine/betting";
import { cardToString, type Card } from "../engine/cards";
import type { Hand } from "../engine/hand";
import { estimateEquity, findDraws, strengthNow } from "../engine/handStrength";
import { isHiLo, type GameKind } from "../engine/games";
import { isStud, upCards } from "../engine/stud";
import { rankHand } from "../engine/handRank";
import { createRng } from "../engine/rng";

export const MAX_OPPONENTS = 8;
const STREETS: readonly Street[] = ["preflop", "flop", "turn", "river"];
const SUIT_NUM: Record<string, number> = { c: 1, d: 2, h: 3, s: 4 };
const ACTION_NUM: Record<ActionRecord["type"], number> = { fold: 1, check: 2, call: 3, bet: 4, raise: 5, bringIn: 3, draw: 0 };

/** The 22 player skills, each 0 to 100. See PLAN.md section 5. */
export const SKILL_NAMES = [
  "handsPlayed", "raiseVsCall", "reRaise", "foldToReRaise", "steal", "blindDefense",
  "cBet", "foldToBets", "aggression", "bluff", "checkRaise", "showdown", "betSizing",
  "bubbleTightness", "shovePoint", "bankrollShare", "rebuy",
  "positionAwareness", "accuracy", "adaptability", "icmAwareness",
  "tilt",
] as const;
export type SkillName = (typeof SKILL_NAMES)[number];
export type Skills = Readonly<Record<SkillName, number>>;

/** What the bot has observed about one opponent, keyed by hand seat. */
export interface OpponentRead {
  readonly looseness: number;
  readonly aggression: number;
  readonly foldsToBets: number;
  readonly handsSeen: number;
  readonly showdownsSeen: number;
}

export interface TournamentInfo {
  readonly playersLeft: number;
  readonly placesPaid: number;
  readonly averageStack: number;
  /** Prize for the next place up the ladder minus this player's current minimum prize. */
  readonly nextPayJump: number;
  readonly chipsInPlay: number;
  readonly level: number;
  /**
   * Prizes by finishing place, 1st first, when the bot can see the whole field
   * (a single table). With them the bot works out ICM from every stack.
   */
  readonly payouts?: readonly number[];
  /**
   * Time left (tournament ms) to re-enter if this player busts now; absent when
   * they can't (no re-entry in the event, registration closed, or none left).
   */
  readonly reEntryLeftMs?: number;
  /** The chance this player would buy in again if they busted now (their own decision, `reEntryChance`). */
  readonly reEntryChance?: number;
  /** Bounty events: what knocking a player out is worth, in chips (the average mystery envelope). 0 or absent otherwise. */
  readonly bountyChips?: number;
}

/** Everything a bot is allowed to see. Build it with `botView`. */
export interface BotView {
  readonly seat: number;
  readonly holeCards: readonly Card[];
  readonly board: readonly Card[];
  /** The second board, with two boards (Double Board Bomb Pot). */
  readonly board2?: readonly Card[];
  readonly betting: BettingState;
  readonly smallBlind: number;
  readonly ante: number;
  /** Stacks when the hand began, by hand seat (public: everyone saw the chips). */
  readonly startingStacks: readonly number[];
  /** The game (public: everyone knows what they're playing). Hold'em if missing. */
  readonly game?: GameKind;
  /** Stud: every player's face-up cards, by hand seat (folded players' too: everyone saw them). */
  readonly upCards?: readonly (readonly Card[])[];
}

/** The only door from a hand to a bot: copies public state and the seat's own cards. */
export function botView(hand: Hand, seat: number): BotView {
  const { config } = hand;
  return {
    seat,
    holeCards: hand.holeCards[seat]!.slice(),
    board: hand.board.slice(),
    ...(hand.board2 ? { board2: hand.board2.slice() } : {}),
    betting: hand.betting,
    smallBlind: config.smallBlind,
    ante: (config.ante ?? 0) > 0 && config.anteType !== "none" ? config.ante! : 0,
    startingStacks: config.stacks.slice(),
    game: config.game ?? "holdem",
    ...(isStud(config.game) ? { upCards: hand.holeCards.map(upCards) } : {}),
  };
}

export interface BotInputContext {
  readonly tournament?: TournamentInfo;
  /** By hand seat. */
  readonly reads?: readonly (OpponentRead | undefined)[];
  readonly skills?: Skills;
  /** Monte Carlo trials for equity. 0 skips the estimate (column is 0). */
  readonly equityTrials?: number;
}

export type BotInput = Record<string, number>;

/** A small hash of what the bot can see, so equity estimates repeat exactly. */
function visibleSeed(view: BotView): number {
  let h = 2166136261;
  const text = [view.seat, view.betting.log.length, ...view.holeCards.map(cardToString), ...view.board.map(cardToString)].join("|");
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

function boardTexture(board: readonly Card[]) {
  const ranks = board.map((c) => c.rank);
  const paired = new Set(ranks).size < ranks.length;
  const suitCounts = [0, 0, 0, 0];
  for (const c of board) suitCounts[SUIT_NUM[c.suit]! - 1]!++;
  // Most board ranks inside any five-rank window: 3+ means a straight is possible.
  let mask = 0;
  for (const r of ranks) mask |= (1 << r) | (r === 14 ? 2 : 0);
  let connected = 0;
  for (let low = 1; low <= 10; low++) {
    let n = 0;
    for (let r = low; r < low + 5; r++) if (mask & (1 << r)) n++;
    connected = Math.max(connected, n);
  }
  return {
    paired,
    maxSuit: Math.max(...suitCounts),
    straightPossible: connected >= 3,
    high: ranks.length ? Math.max(...ranks) : 0,
  };
}

/** Builds the row. Column order is fixed; see `BOT_INPUT_COLUMNS`. */
export function buildBotInput(view: BotView, context: BotInputContext = {}): BotInput {
  const { seat, holeCards: hole, board, betting } = view;
  const row: BotInput = {};
  const put = (name: string, value: number | boolean) => {
    row[name] = typeof value === "boolean" ? (value ? 1 : 0) : value;
  };
  const count = betting.players.length;
  const me = betting.players[seat]!;
  const bb = betting.bigBlind;
  const legal = legalActions(betting);
  const pot = potTotal(betting);

  // My cards (8)
  const [c1, c2] = hole as [Card, Card];
  put("card1Rank", c1.rank);
  put("card1Suit", SUIT_NUM[c1.suit]!);
  put("card2Rank", c2.rank);
  put("card2Suit", SUIT_NUM[c2.suit]!);
  put("pair", c1.rank === c2.rank);
  put("suited", c1.suit === c2.suit);
  put("gap", Math.abs(c1.rank - c2.rank));
  put("highCard", Math.max(c1.rank, c2.rank));

  // My hand (6)
  const opponentsIn = betting.players.filter((p) => p.seat !== seat && !p.folded).length;
  const draws = findDraws(hole, board);
  const board2 = view.board2;
  put("handCategory", board.length >= 3 ? Math.max(rankHole(hole, board).category, board2 ? rankHole(hole, board2).category : 0) : c1.rank === c2.rank ? 1 : 0);
  put("strengthNow", board2 ? (strengthNow(hole, board) + strengthNow(hole, board2)) / 2 : strengthNow(hole, board));
  put("flushDraw", draws.flushDraw);
  put("straightDraw", draws.straightDraw);
  put("outs", draws.outs);
  const trials = context.equityTrials ?? 200;
  // Two boards: half the pot rides on each, so equity is the average of the two.
  const equityOn = (b: readonly Card[], dead: readonly Card[] = []) => estimateEquity(hole, b, opponentsIn, trials, createRng(visibleSeed(view)), isHiLo(view.game), dead);
  put("equity", trials <= 0 ? 0 : board2 ? (equityOn(board, board2) + equityOn(board2, board)) / 2 : equityOn(board));

  // Board (16)
  for (let i = 0; i < 5; i++) {
    const card = board[i];
    put(`board${i + 1}Rank`, card ? card.rank : 0);
    put(`board${i + 1}Suit`, card ? SUIT_NUM[card.suit]! : 0);
  }
  const texture = boardTexture(board);
  put("street", STREETS.indexOf(betting.street));
  put("boardCards", board.length);
  put("boardPaired", texture.paired);
  put("boardMaxSuit", texture.maxSuit);
  put("boardStraightPossible", texture.straightPossible);
  put("boardHighCard", texture.high);

  // Table (6)
  const seatsFromButton = (seat - betting.button + count) % count;
  let leftToAct = 0;
  for (let step = 1; step < count; step++) {
    const p = betting.players[(seat + step) % count]!;
    if (!p.folded && !p.allIn && (p.actedAtBet === null || p.committed < betting.currentBet)) leftToAct++;
  }
  put("playersDealt", count);
  put("playersInHand", opponentsIn + 1);
  put("leftToAct", leftToAct);
  put("seatsFromButton", seatsFromButton);
  put("isButton", seat === betting.button);
  put("isBlind", seat === betting.smallBlindSeat || seat === betting.bigBlindSeat);

  // Blinds (4)
  put("smallBlind", view.smallBlind);
  put("bigBlind", bb);
  put("ante", view.ante);
  put("level", context.tournament?.level ?? 0);

  // My chips (3)
  put("stack", me.stack);
  put("stackBb", Number((me.stack / bb).toFixed(2)));
  put("myTotalIn", me.totalCommitted);

  // Each opponent (8 x 7)
  const lastAction = new Map<number, number>();
  for (const record of betting.log) if (record.street === betting.street) lastAction.set(record.seat, ACTION_NUM[record.type]);
  for (let k = 1; k <= MAX_OPPONENTS; k++) {
    const p = k < count ? betting.players[(seat + k) % count]! : null;
    put(`opp${k}Present`, p !== null);
    put(`opp${k}InHand`, p !== null && !p.folded);
    put(`opp${k}SeatsFromButton`, p ? (p.seat - betting.button + count) % count : 0);
    put(`opp${k}Stack`, p ? p.stack : 0);
    put(`opp${k}Bet`, p ? p.committed : 0);
    put(`opp${k}TotalIn`, p ? p.totalCommitted : 0);
    put(`opp${k}LastAction`, p ? (lastAction.get(p.seat) ?? 0) : 0);
    put(`opp${k}AllIn`, p !== null && p.allIn);
  }

  // Price (6)
  const toCall = legal && legal.seat === seat ? legal.callAmount : Math.max(0, Math.min(betting.currentBet - me.committed, me.stack));
  const opponentsStacks = betting.players.filter((p) => p.seat !== seat && !p.folded).map((p) => p.stack);
  const effective = opponentsStacks.length ? Math.min(me.stack, Math.max(...opponentsStacks)) : me.stack;
  put("pot", pot);
  put("toCall", toCall);
  // Pot odds count only what this player can win: chips anyone put in beyond what
  // this player can match (an overshove) aren't in their pot.
  const myMax = me.totalCommitted + me.stack;
  const winnable = betting.players.reduce((sum, p) => sum + Math.min(p.totalCommitted, myMax), 0) + (betting.deadMoney ?? 0);
  put("potOdds", toCall > 0 ? Number((toCall / (winnable + toCall)).toFixed(4)) : 0);
  put("minRaiseTo", legal && legal.seat === seat && legal.canRaise ? legal.minRaiseTo : 0);
  put("spr", Number((effective / pot).toFixed(2)));
  put("effectiveStack", effective);

  // Action so far (4 x 4)
  for (const street of STREETS) {
    const records = betting.log.filter((r) => r.street === street);
    const aggressive = records.filter((r) => r.type === "bet" || r.type === "raise");
    const last = aggressive[aggressive.length - 1];
    const mine = records.filter((r) => r.seat === seat);
    const role = mine.length === 0 ? 0 : mine.some((r) => r.type === "fold") ? 3 : mine.some((r) => r.type === "bet" || r.type === "raise") ? 2 : 1;
    put(`${street}Bets`, aggressive.filter((r) => r.type === "bet").length);
    put(`${street}Raises`, aggressive.filter((r) => r.type === "raise").length);
    // Seats clockwise from me, 1-based; 0 = me; -1 = nobody.
    put(`${street}LastAggressor`, last ? (last.seat - seat + count) % count : -1);
    put(`${street}MyRole`, role);
  }

  // Tournament (8)
  const t = context.tournament;
  const chipsOnTable = betting.players.reduce((s, p) => s + p.stack, pot);
  put("playersLeft", t?.playersLeft ?? count);
  put("placesPaid", t?.placesPaid ?? 0);
  put("bubbleDistance", t ? Math.max(0, t.playersLeft - t.placesPaid) : 0);
  put("nextPayJump", t?.nextPayJump ?? 0);
  put("averageStack", t?.averageStack ?? Math.round(chipsOnTable / count));
  put("chipsOnTable", chipsOnTable);
  put("chipsInPlay", t?.chipsInPlay ?? chipsOnTable);

  // Reads (8 x 5)
  for (let k = 1; k <= MAX_OPPONENTS; k++) {
    const read = k < count ? context.reads?.[(seat + k) % count] : undefined;
    put(`opp${k}Looseness`, read?.looseness ?? 0);
    put(`opp${k}Aggression`, read?.aggression ?? 0);
    put(`opp${k}FoldsToBets`, read?.foldsToBets ?? 0);
    put(`opp${k}HandsSeen`, read?.handsSeen ?? 0);
    put(`opp${k}ShowdownsSeen`, read?.showdownsSeen ?? 0);
  }

  // My skills (22)
  for (const name of SKILL_NAMES) put(`skill_${name}`, context.skills?.[name] ?? 50);

  return row;
}

/** Column names in order. */
export const BOT_INPUT_COLUMNS: readonly string[] = (() => {
  const cards = [
    { rank: 14 as const, suit: "s" as const },
    { rank: 13 as const, suit: "s" as const },
  ];
  const fake: BotView = {
    seat: 0,
    holeCards: cards,
    board: [],
    betting: {
      players: [0, 1].map((s) => ({ seat: s, stack: 100, committed: 0, totalCommitted: 0, folded: false, allIn: false, actedAtBet: null })),
      button: 0, smallBlindSeat: 0, bigBlindSeat: 1, bigBlind: 2, street: "preflop", status: "betting",
      currentBet: 0, minRaise: 2, toAct: 0, deadMoney: 0, log: [],
    },
    smallBlind: 1,
    ante: 0,
    startingStacks: [100, 100],
  };
  return Object.keys(buildBotInput(fake, { equityTrials: 0 }));
})();

/**
 * No-Limit, Pot-Limit and Limit betting for one hand: blinds, antes, whose turn it is, which actions
 * are legal, and when each betting round ends.
 *
 * This module only moves chips. It knows nothing about cards, and it does not
 * award the pot: side pots and showdown are build plan step 4.
 *
 * Seats are array indexes, in clockwise order. Every function returns a new
 * state and leaves its input unchanged.
 */

export type Street = "preflop" | "flop" | "turn" | "river";

/**
 * betting     - someone still has to act (see `toAct`)
 * showdown    - betting is over with two or more players left in; deal any
 *               remaining board cards and compare hands
 * uncontested - everyone but one player folded
 */
export type HandStatus = "betting" | "showdown" | "uncontested";

/**
 * none     - no ante
 * bigBlind - the big blind posts one ante for the whole table (WSOP format)
 * each     - every player posts an ante
 */
export type AnteType = "none" | "bigBlind" | "each";

export interface HandSetup {
  /** Chips for each player dealt into the hand, in seat order. All must be above zero. */
  readonly stacks: readonly number[];
  /** Seat index of the dealer button. */
  readonly button: number;
  readonly smallBlind: number;
  readonly bigBlind: number;
  readonly ante?: number;
  readonly anteType?: AnteType;
  /**
   * For a big blind ante, when the big blind cannot cover both: true posts the
   * ante first, false (the default) posts the blind first.
   */
  readonly anteFirst?: boolean;
  /**
   * Dead small blind (multi-table play, after the player due to post it has
   * left the table): no small blind is posted and the big blind is the first
   * seat after the button. Ignored heads-up. `smallBlindSeat` is then -1.
   */
  readonly deadSmallBlind?: boolean;
  /**
   * Fixed-limit betting (Limit Hold'em): every bet and raise is one fixed size,
   * the small bet (the big blind) before the flop and on the flop, the big bet
   * (two big blinds) on the turn and river, with at most a bet and three raises a
   * street unless only two players are left in the hand.
   */
  readonly limit?: boolean;
  /**
   * Pot-limit betting (Pot-Limit Omaha): a raise may be at most the size of the
   * pot after calling. A big blind ante only counts toward the pot after the
   * flop (WSOP rule).
   */
  readonly potLimit?: boolean;
}

/** A bet and three raises a street (the big blind counts as the bet before the flop). */
export const LIMIT_CAP = 4;

export interface PlayerState {
  readonly seat: number;
  /** Chips behind, not yet in the pot. */
  readonly stack: number;
  /** Chips put in on the current street (blinds count, antes do not). */
  readonly committed: number;
  /** Chips put in over the whole hand, including a per-player ante. */
  readonly totalCommitted: number;
  readonly folded: boolean;
  readonly allIn: boolean;
  /**
   * The bet level when this player last acted on this street, or null if they
   * have not acted yet. Used to decide whether they may raise again.
   */
  readonly actedAtBet: number | null;
}

export type Action =
  | { readonly type: "fold" }
  | { readonly type: "check" }
  | { readonly type: "call" }
  /** `to` is the player's total for this street, not the amount added. */
  | { readonly type: "bet" | "raise"; readonly to: number };

export interface ActionRecord {
  readonly seat: number;
  readonly street: Street;
  readonly type: "fold" | "check" | "call" | "bet" | "raise";
  /** Chips this action added to the pot. */
  readonly amount: number;
  /** The player's total for the street after the action. */
  readonly to: number;
  readonly allIn: boolean;
}

export interface BettingState {
  readonly players: readonly PlayerState[];
  readonly button: number;
  readonly smallBlindSeat: number;
  readonly bigBlindSeat: number;
  readonly bigBlind: number;
  readonly street: Street;
  readonly status: HandStatus;
  /** The highest total any player has to match on this street. */
  readonly currentBet: number;
  /** Size of the last full bet or raise; the next raise must be at least this much more. */
  readonly minRaise: number;
  /** Seat whose turn it is, or null when the hand is no longer in betting. */
  readonly toAct: number | null;
  /** A big blind ante: chips in the pot that belong to no player's contribution. */
  readonly deadMoney: number;
  readonly log: readonly ActionRecord[];
  /** Fixed-limit betting (see `HandSetup.limit`). */
  readonly limit?: boolean;
  /** Pot-limit betting (see `HandSetup.potLimit`). */
  readonly potLimit?: boolean;
  /** Limit: bets and raises so far this street, the big blind counting before the flop. */
  readonly bets?: number;
  /**
   * Limit: the street's bet as of the last full bet or raise. An all-in for half a
   * bet or more counts as full (the next raise goes a full bet over it); a smaller
   * one doesn't, and the next raise completes it (this plus one bet).
   */
  readonly limitBase?: number;
}

/** Limit: the one bet size on this street. */
export function limitBetSize(state: Pick<BettingState, "street" | "bigBlind">): number {
  return state.street === "turn" || state.street === "river" ? state.bigBlind * 2 : state.bigBlind;
}

export interface LegalActions {
  readonly seat: number;
  readonly canFold: true;
  readonly canCheck: boolean;
  /** Chips needed to call; 0 when there is nothing to call. May be the whole stack. */
  readonly callAmount: number;
  /** Whether a bet or raise is allowed. When true, the two limits below apply. */
  readonly canRaise: boolean;
  /** Smallest legal total. Equals `maxRaiseTo` when only an all-in is possible. */
  readonly minRaiseTo: number;
  /** The player's all-in total for this street. */
  readonly maxRaiseTo: number;
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type Draft = Mutable<Omit<BettingState, "players" | "log">> & {
  players: Mutable<PlayerState>[];
  log: ActionRecord[];
};

const STREETS: readonly Street[] = ["preflop", "flop", "turn", "river"];

function isChipCount(value: number): boolean {
  return Number.isInteger(value) && value >= 0;
}

function canAct(player: PlayerState): boolean {
  return !player.folded && !player.allIn;
}

/** Moves chips from a player's stack into the pot for the current street. */
function pay(player: Mutable<PlayerState>, amount: number, countsOnStreet = true): number {
  const paid = Math.min(amount, player.stack);
  player.stack -= paid;
  player.totalCommitted += paid;
  if (countsOnStreet) player.committed += paid;
  if (player.stack === 0) player.allIn = true;
  return paid;
}

/** Whether a player still owes a decision on this street. */
function needsToAct(state: Draft, player: PlayerState): boolean {
  if (!canAct(player)) return false;
  if (player.committed < state.currentBet) return true;
  // With nobody left to bet against, a player who has matched the bet is done.
  const othersWhoCanAct = state.players.some((p) => p !== player && canAct(p));
  return othersWhoCanAct && player.actedAtBet === null;
}

function nextToAct(state: Draft, fromSeat: number): number | null {
  const count = state.players.length;
  for (let step = 1; step <= count; step++) {
    const player = state.players[(fromSeat + step) % count]!;
    if (needsToAct(state, player)) return player.seat;
  }
  return null;
}

/** Finds the next player to act, moving to later streets or ending the hand as needed. */
function settle(state: Draft, fromSeat: number): void {
  for (;;) {
    if (state.players.filter((p) => !p.folded).length === 1) {
      state.status = "uncontested";
      state.toAct = null;
      return;
    }
    const next = nextToAct(state, fromSeat);
    if (next !== null) {
      state.toAct = next;
      return;
    }
    // The betting round is over. With one or no players able to bet, or after
    // the river, there is no more betting in this hand.
    const streetIndex = STREETS.indexOf(state.street);
    if (streetIndex === STREETS.length - 1 || state.players.filter(canAct).length <= 1) {
      state.status = "showdown";
      state.toAct = null;
      return;
    }
    state.street = STREETS[streetIndex + 1]!;
    state.currentBet = 0;
    state.minRaise = state.bigBlind;
    if (state.limit) {
      state.bets = 0;
      state.limitBase = 0;
    }
    for (const player of state.players) {
      player.committed = 0;
      player.actedAtBet = null;
    }
    // After the flop the first player left of the button acts first.
    fromSeat = state.button;
  }
}

/** Posts antes and blinds and returns the state with the first player to act. */
export function startHand(setup: HandSetup): BettingState {
  const { stacks, button, smallBlind, bigBlind } = setup;
  const ante = setup.ante ?? 0;
  const anteType: AnteType = ante > 0 ? (setup.anteType ?? "bigBlind") : "none";
  const count = stacks.length;

  if (count < 2) throw new Error("A hand needs at least two players");
  if (!stacks.every((stack) => isChipCount(stack) && stack > 0)) {
    throw new Error("Every stack must be a whole number above zero");
  }
  if (!Number.isInteger(button) || button < 0 || button >= count) {
    throw new Error(`Button seat ${button} is not at the table`);
  }
  if (!isChipCount(smallBlind) || !isChipCount(bigBlind) || bigBlind <= 0 || smallBlind > bigBlind) {
    throw new Error("Blinds must be whole numbers with small blind <= big blind");
  }
  if (!isChipCount(ante)) throw new Error("Ante must be a whole number");

  // Heads-up, the button posts the small blind and acts first before the flop.
  const deadSmall = setup.deadSmallBlind === true && count > 2;
  const smallBlindSeat = count === 2 ? button : deadSmall ? -1 : (button + 1) % count;
  const bigBlindSeat = deadSmall ? (button + 1) % count : (smallBlindSeat + 1) % count;

  const state: Draft = {
    players: stacks.map((stack, seat) => ({
      seat,
      stack,
      committed: 0,
      totalCommitted: 0,
      folded: false,
      allIn: false,
      actedAtBet: null,
    })),
    button,
    smallBlindSeat,
    bigBlindSeat,
    bigBlind,
    street: "preflop",
    status: "betting",
    // A short big blind does not lower the price: the bet to match is a full big blind.
    currentBet: bigBlind,
    minRaise: bigBlind,
    toAct: null,
    deadMoney: 0,
    log: [],
    ...(setup.limit ? { limit: true, bets: 1, limitBase: bigBlind } : {}),
    ...(setup.potLimit && !setup.limit ? { potLimit: true } : {}),
  };

  const bigBlindPlayer = state.players[bigBlindSeat]!;
  const postBigBlindAnte = () => {
    const paid = Math.min(ante, bigBlindPlayer.stack);
    bigBlindPlayer.stack -= paid;
    if (bigBlindPlayer.stack === 0) bigBlindPlayer.allIn = true;
    state.deadMoney += paid;
  };

  if (anteType === "each") {
    for (const player of state.players) pay(player, ante, false);
  }
  if (anteType === "bigBlind" && setup.anteFirst) postBigBlindAnte();
  if (smallBlindSeat >= 0) pay(state.players[smallBlindSeat]!, smallBlind);
  pay(bigBlindPlayer, bigBlind);
  if (anteType === "bigBlind" && !setup.anteFirst) postBigBlindAnte();

  settle(state, bigBlindSeat);
  return state;
}

/** Total chips in the middle, including bets from the current street. */
export function potTotal(state: BettingState): number {
  return state.players.reduce((sum, p) => sum + p.totalCommitted, state.deadMoney);
}

/** Pot limit: the pot a raise is measured against (a big blind ante counts only after the flop). */
function potForRaise(state: BettingState): number {
  return potTotal(state) - (state.street === "preflop" ? state.deadMoney : 0);
}

/** What the player to act may do, or null when nobody is to act. */
export function legalActions(state: BettingState): LegalActions | null {
  if (state.status !== "betting" || state.toAct === null) return null;
  const player = state.players[state.toAct]!;
  const owed = Math.max(0, state.currentBet - player.committed);
  const callAmount = Math.min(owed, player.stack);
  const maxRaiseTo = player.committed + player.stack;
  const someoneToRaise = state.players.some((p) => p !== player && canAct(p));

  if (state.limit) {
    const base = state.limitBase ?? 0;
    const reopened = player.actedAtBet === null || base > player.actedAtBet;
    const capped = (state.bets ?? 0) >= LIMIT_CAP && state.players.filter((p) => !p.folded).length > 2;
    const to = Math.min(base + limitBetSize(state), maxRaiseTo);
    return {
      seat: player.seat,
      canFold: true,
      canCheck: owed === 0,
      callAmount,
      canRaise: reopened && !capped && player.stack > owed && someoneToRaise,
      minRaiseTo: to,
      maxRaiseTo: to,
    };
  }

  // A player who has already acted may raise again only if the bet has since
  // gone up by at least a full raise. A short all-in does not reopen the betting.
  const reopened =
    player.actedAtBet === null || state.currentBet - player.actedAtBet >= state.minRaise;
  const hasChipsBeyondCall = player.stack > owed;
  const canRaise = reopened && hasChipsBeyondCall && someoneToRaise;

  // Pot limit: call, then raise by the pot that makes (every chip in the middle, the call included).
  const potMax = state.potLimit ? state.currentBet + potForRaise(state) + owed : Infinity;
  const top = Math.min(maxRaiseTo, potMax);
  return {
    seat: player.seat,
    canFold: true,
    canCheck: owed === 0,
    callAmount,
    canRaise,
    minRaiseTo: Math.min(state.currentBet + state.minRaise, top),
    maxRaiseTo: top,
  };
}

/** Applies the action of the player to act. Throws if the action is not legal. */
export function applyAction(state: BettingState, action: Action): BettingState {
  const legal = legalActions(state);
  if (!legal) throw new Error("No player is to act");

  const next: Draft = {
    ...state,
    players: state.players.map((p) => ({ ...p })),
    log: state.log.slice(),
  };
  const player = next.players[legal.seat]!;
  const street = next.street;
  let amount = 0;
  let type: ActionRecord["type"];

  switch (action.type) {
    case "fold":
      player.folded = true;
      type = "fold";
      break;

    case "check":
      if (!legal.canCheck) throw new Error("Cannot check when facing a bet");
      type = "check";
      break;

    case "call":
      if (legal.callAmount === 0) throw new Error("There is nothing to call");
      amount = pay(player, legal.callAmount);
      type = "call";
      break;

    case "bet":
    case "raise": {
      const { to } = action;
      if (!legal.canRaise) throw new Error("This player cannot bet or raise");
      if (!Number.isInteger(to)) throw new Error("Bet size must be a whole number");
      if (to > legal.maxRaiseTo) throw new Error(`Cannot bet ${to}: only ${legal.maxRaiseTo} available`);
      if (to < legal.minRaiseTo) throw new Error(`Cannot bet ${to}: the minimum is ${legal.minRaiseTo}`);
      type = next.currentBet === 0 ? "bet" : "raise";
      const raiseSize = to - next.currentBet;
      amount = pay(player, to - player.committed);
      if (next.limit) {
        // Half a bet or more is a full bet (it counts toward the cap and reopens the betting).
        if (to - next.limitBase! >= limitBetSize(next) / 2) {
          next.limitBase = to;
          next.bets = next.bets! + 1;
        }
        next.currentBet = Math.max(next.currentBet, to);
        break;
      }
      // An all-in for less than a full raise leaves the minimum raise unchanged.
      if (raiseSize >= next.minRaise) next.minRaise = raiseSize;
      next.currentBet = to;
      break;
    }
  }

  player.actedAtBet = next.currentBet;
  next.log.push({
    seat: player.seat,
    street,
    type,
    amount,
    to: player.committed,
    allIn: player.allIn,
  });

  settle(next, player.seat);
  return next;
}

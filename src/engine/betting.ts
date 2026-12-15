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

/** Flop games: preflop to river. Stud: third street (two down, one up) to seventh (one down). */
export type Street = "preflop" | "flop" | "turn" | "river" | "third" | "fourth" | "fifth" | "sixth" | "seventh";

/** Stud's streets, in order. */
export const STUD_STREETS: readonly Street[] = ["third", "fourth", "fifth", "sixth", "seventh"];
/** Whether a street is a Stud street. */
export const isStudStreet = (street: Street) => STUD_STREETS.includes(street);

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
  /**
   * Seven Card Stud (and Razz, Stud Hi-Lo): no blinds. Everyone antes (`ante`,
   * any `anteType`), and on third street the player the cards pick (`bringInSeat`:
   * the lowest up card in Stud, the highest in Razz) must either bring it in for
   * `bringIn` or complete to the small bet (`bigBlind`); they can't fold. Limit
   * betting: the small bet on third and fourth street, the big bet (twice it)
   * from fifth on. From fourth street the hand (`hand.ts`) says who acts first
   * (`openStreet`), by the cards showing. `limit` is implied; `smallBlind` is ignored.
   */
  readonly stud?: { readonly bringIn: number; readonly bringInSeat: number };
  /**
   * Bomb pot (the WSOP's Double Board Bomb Pot PLO deals one every hand): no
   * blinds and no betting before the flop. Everyone posts `ante` (whatever
   * `anteType` says), the flop comes at once, and betting starts there, left
   * of the button. After the flop the smallest bet is the ante (`bigBlind`
   * should be the ante). `smallBlindSeat` and `bigBlindSeat` are -1.
   */
  readonly bombPot?: boolean;
  /**
   * Draw games: how many draws the hand has (1 for Single Draw, 3 for the
   * triple draws and Badugi). Before each betting round after the first,
   * everyone still in (all-in players too) draws in turn from the button's
   * left: `toAct` is the drawer, and the only action is `{ type: "draw" }`.
   * Triple draw bets preflop, flop, turn and river (small, small, big, big);
   * Single Draw bets preflop and river.
   */
  readonly draws?: 1 | 2 | 3;
  /**
   * Button blind (Short Deck): no small blind; the button posts the one blind
   * (`bigBlind`) and acts last before the flop, the player on its left first.
   * `smallBlindSeat` is -1 and `bigBlindSeat` is the button.
   */
  readonly buttonBlind?: boolean;
  /**
   * Swap Hold'em: on their turn, on any street, a player may throw away hole
   * card 0 or 1 for a new one (`{ type: "draw", discard: [i] }`), each place
   * once a hand. A swap isn't their action: they still act after it.
   */
  readonly swaps?: boolean;
  /**
   * Crazy Pineapple and Watermelon: once these streets' betting is over
   * (Pineapple the flop; Watermelon the flop and the turn), everyone still in
   * (all-in players too) throws one hole card away, in turn from the button's
   * left, before the next card is dealt: a draw with nothing drawn back.
   */
  readonly discardAfter?: readonly Street[];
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
  | { readonly type: "bet" | "raise"; readonly to: number }
  /** Draw games, in a draw: the hole cards (by index) thrown away; none is standing pat. */
  | { readonly type: "draw"; readonly discard: readonly number[] };

export interface ActionRecord {
  readonly seat: number;
  readonly street: Street;
  /** Stud: "bringIn" is the forced bring-in on third street (completing it is a "bet"). */
  readonly type: "fold" | "check" | "call" | "bet" | "raise" | "bringIn" | "draw";
  /** A draw: how many cards were thrown away and drawn (0: stood pat). Everyone sees this. */
  readonly drew?: number;
  /** A draw: which hole cards went (bit i for card i), for replaying the hand. */
  readonly discard?: number;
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
  /** Stud (see `HandSetup.stud`). */
  readonly stud?: boolean;
  /** Stud: the seat that must bring it in, until they have (they can't fold). */
  readonly bringInDue?: number;
  /** Stud: the bring-in amount (calling it is all third street costs until someone completes). */
  readonly bringIn?: number;
  /** A bomb pot: everyone anted, there was no betting before the flop (see `HandSetup.bombPot`). */
  readonly bombPot?: boolean;
  /**
   * Stud High, fourth street with a pair showing: the first bet may be the small
   * bet or the big bet; once one is made the street's raises are that size.
   */
  readonly openPair?: boolean;
  /** Limit: this street's bet size once set by an open-pair bet on fourth street. */
  readonly streetBet?: number;
  /** Draw games: draws in the hand (see `HandSetup.draws`). */
  readonly draws?: 1 | 2 | 3;
  /** Draw games, during a draw: the seats still to draw, in order (the first is `toAct`). */
  readonly drawing?: readonly number[];
  /** Draw games: draws finished so far. */
  readonly drawsDone?: number;
  /** Swap Hold'em (see `HandSetup.swaps`). */
  readonly swaps?: boolean;
  /** Crazy Pineapple and Watermelon (see `HandSetup.discardAfter`); `discardedOn`: the streets whose discard has begun. */
  readonly discardAfter?: readonly Street[];
  readonly discardedOn?: readonly Street[];
}

/** Swap Hold'em: the places (0 left, 1 right) this seat may still swap. */
export function swapsLeft(state: Pick<BettingState, "swaps" | "log">, seat: number): number[] {
  if (!state.swaps) return [];
  const used = state.log.reduce((m, r) => (r.seat === seat && r.type === "draw" ? m | (r.discard ?? 0) : m), 0);
  return [0, 1].filter((i) => !(used & (1 << i)));
}

/**
 * The least a player can do: check if they can, else fold, but Stud's bring-in
 * can't fold, so they post it. For a player out of time or sitting out.
 */
export const passiveAction = (legal: { readonly canCheck: boolean; readonly mustBringIn?: true }): Action =>
  legal.canCheck ? { type: "check" } : legal.mustBringIn ? { type: "call" } : { type: "fold" };

/** Draw games: a draw is under way (the player to act draws rather than bets). */
export const isDrawing = (state: Pick<BettingState, "drawing">) => (state.drawing?.length ?? 0) > 0;

/** Limit: the one bet size on this street (Stud: the small bet on third and fourth, the big bet after). */
export function limitBetSize(state: Pick<BettingState, "street" | "bigBlind" | "streetBet">): number {
  if (state.streetBet) return state.streetBet;
  const big = state.street === "turn" || state.street === "river" || state.street === "fifth" || state.street === "sixth" || state.street === "seventh";
  return big ? state.bigBlind * 2 : state.bigBlind;
}

export interface LegalActions {
  readonly seat: number;
  /** Always offered, except to Stud's bring-in, who must bring it in or complete (see `mustBringIn`). */
  readonly canFold: true;
  /** Stud: this player must bring it in ("call") or complete ("raise"); folding is refused. */
  readonly mustBringIn?: true;
  readonly canCheck: boolean;
  /** Chips needed to call; 0 when there is nothing to call. May be the whole stack. */
  readonly callAmount: number;
  /** Whether a bet or raise is allowed. When true, the two limits below apply. */
  readonly canRaise: boolean;
  /** Smallest legal total. Equals `maxRaiseTo` when only an all-in is possible. */
  readonly minRaiseTo: number;
  /** The player's all-in total for this street. */
  readonly maxRaiseTo: number;
  /** Draw games: it's a draw, not a bet. The only action is `{ type: "draw" }` (a fold or check stands pat). */
  readonly draw?: true;
  /** Swap Hold'em: the hole-card places this player may still swap before acting (see `HandSetup.swaps`). */
  readonly canSwap?: readonly number[];
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type Draft = Mutable<Omit<BettingState, "players" | "log">> & {
  players: Mutable<PlayerState>[];
  log: ActionRecord[];
};

const STREETS: readonly Street[] = ["preflop", "flop", "turn", "river"];
const SINGLE_DRAW_STREETS: readonly Street[] = ["preflop", "river"];
/** Double draw: a round before the draws and one after each (the last is still the river). */
const DOUBLE_DRAW_STREETS: readonly Street[] = ["preflop", "turn", "river"];
export const streetsOf = (state: Pick<BettingState, "stud" | "draws">) =>
  state.stud ? STUD_STREETS : state.draws === 1 ? SINGLE_DRAW_STREETS : state.draws === 2 ? DOUBLE_DRAW_STREETS : STREETS;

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
    const streets = streetsOf(state);
    const streetIndex = streets.indexOf(state.street);
    // Draw games draw before every later street, even with nobody left to bet (all-in hands still draw).
    const drawNext = !!state.draws && streetIndex < streets.length - 1;
    // Crazy Pineapple and Watermelon: each discard comes after its street's betting, even with nobody left to bet
    // (all in before the flop: the flop comes, then the discard, and so on).
    const pending = (state.discardAfter ?? []).filter((s) => !state.discardedOn?.includes(s));
    const discardNext = pending.includes(state.street);
    const discardAhead = pending.some((s) => streets.indexOf(s) > streetIndex);
    if (!drawNext && !discardNext && !discardAhead && (streetIndex === streets.length - 1 || state.players.filter(canAct).length <= 1)) {
      state.status = "showdown";
      state.toAct = null;
      return;
    }
    state.street = streets[streetIndex + 1]!;
    state.currentBet = 0;
    state.minRaise = state.bigBlind;
    if (state.limit) {
      state.bets = 0;
      state.limitBase = 0;
    }
    delete state.openPair;
    delete state.streetBet;
    for (const player of state.players) {
      player.committed = 0;
      player.actedAtBet = null;
    }
    if (drawNext || discardNext) {
      if (discardNext) state.discardedOn = [...(state.discardedOn ?? []), STREETS[streetIndex]!];
      // Everyone still in draws, from the button's left.
      const count = state.players.length;
      state.drawing = Array.from({ length: count }, (_, i) => (state.button + 1 + i) % count).filter((s) => !state.players[s]!.folded);
      state.toAct = state.drawing[0]!;
      return;
    }
    // After the flop the first player left of the button acts first.
    fromSeat = state.button;
  }
}

/** Posts antes and blinds and returns the state with the first player to act. */
export function startHand(setup: HandSetup): BettingState {
  if (setup.stud) return startStud(setup, setup.stud);
  if (setup.bombPot) return startBombPot(setup);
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
  const smallBlindSeat = setup.buttonBlind ? -1 : count === 2 ? button : deadSmall ? -1 : (button + 1) % count;
  const bigBlindSeat = setup.buttonBlind ? button : deadSmall ? (button + 1) % count : (smallBlindSeat + 1) % count;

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
    ...(setup.draws ? { draws: setup.draws, drawsDone: 0 } : {}),
    ...(setup.swaps ? { swaps: true } : {}),
    ...(setup.discardAfter?.length ? { discardAfter: setup.discardAfter } : {}),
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

/** A bomb pot: everyone antes, then the flop is bet first, left of the button. */
function startBombPot(setup: HandSetup): BettingState {
  const { stacks, button, bigBlind } = setup;
  const ante = setup.ante ?? 0;
  const count = stacks.length;
  if (count < 2) throw new Error("A hand needs at least two players");
  if (!stacks.every((stack) => isChipCount(stack) && stack > 0)) throw new Error("Every stack must be a whole number above zero");
  if (!Number.isInteger(button) || button < 0 || button >= count) throw new Error(`Button seat ${button} is not at the table`);
  if (!isChipCount(bigBlind) || bigBlind <= 0 || !isChipCount(ante) || ante <= 0) throw new Error("A bomb pot needs an ante and a smallest bet above zero");
  const state: Draft = {
    players: stacks.map((stack, seat) => ({ seat, stack, committed: 0, totalCommitted: 0, folded: false, allIn: false, actedAtBet: null })),
    button,
    smallBlindSeat: -1,
    bigBlindSeat: -1,
    bigBlind,
    street: "flop",
    status: "betting",
    currentBet: 0,
    minRaise: bigBlind,
    toAct: null,
    deadMoney: 0,
    log: [],
    bombPot: true,
    ...(setup.limit ? { limit: true, bets: 0, limitBase: 0 } : {}),
    ...(setup.potLimit && !setup.limit ? { potLimit: true } : {}),
  };
  for (const player of state.players) pay(player, ante, false);
  settle(state, button);
  return state;
}

/** Stud: antes from everyone, then the bring-in seat to act (bring it in or complete). */
function startStud(setup: HandSetup, stud: NonNullable<HandSetup["stud"]>): BettingState {
  const { stacks, button, bigBlind } = setup;
  const ante = setup.ante ?? 0;
  const count = stacks.length;
  if (count < 2) throw new Error("A hand needs at least two players");
  if (!stacks.every((stack) => isChipCount(stack) && stack > 0)) throw new Error("Every stack must be a whole number above zero");
  if (!Number.isInteger(button) || button < 0 || button >= count) throw new Error(`Button seat ${button} is not at the table`);
  if (!isChipCount(bigBlind) || bigBlind <= 0 || !isChipCount(stud.bringIn) || stud.bringIn <= 0 || stud.bringIn > bigBlind) {
    throw new Error("Stud needs a bring-in of at least 1 and at most the small bet");
  }
  const state: Draft = {
    players: stacks.map((stack, seat) => ({ seat, stack, committed: 0, totalCommitted: 0, folded: false, allIn: false, actedAtBet: null })),
    button,
    smallBlindSeat: -1,
    bigBlindSeat: stud.bringInSeat,
    bigBlind,
    street: "third",
    status: "betting",
    // Calling costs the bring-in until someone completes to the small bet.
    currentBet: stud.bringIn,
    minRaise: bigBlind,
    toAct: null,
    deadMoney: 0,
    log: [],
    limit: true,
    bets: 0,
    limitBase: 0,
    stud: true,
    bringIn: stud.bringIn,
  };
  for (const player of state.players) pay(player, ante, false);
  const bringer = state.players[stud.bringInSeat];
  if (!bringer || !canAct(bringer)) {
    // Nobody able to bring it in (all in on the ante): third street opens unbet, left of the button.
    state.currentBet = 0;
    settle(state, button);
    return state;
  }
  state.bringInDue = bringer.seat;
  state.toAct = bringer.seat;
  // Everyone else all in on the ante: nothing to bet.
  if (!state.players.some((p) => p !== bringer && canAct(p))) {
    delete state.bringInDue;
    state.currentBet = 0;
    settle(state, bringer.seat);
  }
  return state;
}

/**
 * Stud, from fourth street: the cards say who acts first (`opener`: the best
 * hand showing, the lowest in Razz). If they can't act (all in), the next player
 * who can does. `openPair`: Stud High's open pair on fourth street (see
 * `BettingState.openPair`). Call it as each new street is dealt.
 */
export function openStreet(state: BettingState, opener: number, openPair = false): BettingState {
  if (state.status !== "betting" || !state.stud) return state;
  const next: Draft = { ...state, players: state.players.map((p) => ({ ...p })), log: state.log.slice() };
  const count = next.players.length;
  let toAct: number | null = null;
  for (let step = 0; step < count; step++) {
    const player = next.players[(opener + step) % count]!;
    if (needsToAct(next, player)) {
      toAct = player.seat;
      break;
    }
  }
  if (toAct === null) return state;
  next.toAct = toAct;
  if (openPair && next.street === "fourth") next.openPair = true;
  return next;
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
  const legal = legalBets(state);
  if (!legal || legal.draw || !state.swaps) return legal;
  const canSwap = swapsLeft(state, legal.seat);
  return canSwap.length ? { ...legal, canSwap } : legal;
}

function legalBets(state: BettingState): LegalActions | null {
  if (state.status !== "betting" || state.toAct === null) return null;
  if (isDrawing(state)) return { seat: state.drawing![0]!, canFold: true, canCheck: false, callAmount: 0, canRaise: false, minRaiseTo: 0, maxRaiseTo: 0, draw: true };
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
    // Stud High's open pair on fourth street: the first bet may be the big bet.
    const top = state.openPair && !state.streetBet && (state.bets ?? 0) === 0 ? Math.min(base + state.bigBlind * 2, maxRaiseTo) : to;
    // The bring-in: posting it is the "call"; it can't fold, and completing is the raise.
    const bringing = state.bringInDue === player.seat;
    return {
      seat: player.seat,
      canFold: true,
      ...(bringing ? { mustBringIn: true } : {}),
      canCheck: owed === 0,
      callAmount,
      canRaise: (reopened || bringing) && !capped && player.stack > owed && someoneToRaise,
      minRaiseTo: to,
      maxRaiseTo: top,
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

/** Draw games: the drawer throws away `discard` (the hand layer swaps the cards); then the next drawer, or the betting. */
function applyDraw(state: BettingState, action: Action): BettingState {
  if (!isDrawing(state)) throw new Error("Nobody is drawing");
  if (action.type !== "draw") throw new Error("It's a draw: the only action is to draw (or stand pat)");
  const seat = state.drawing![0]!;
  const discard = action.discard;
  if (new Set(discard).size !== discard.length || discard.some((i) => !Number.isInteger(i) || i < 0 || i > 4)) throw new Error(`Can't throw away cards ${discard.join(", ")}`);
  const next: Draft = { ...state, players: state.players.map((p) => ({ ...p })), log: state.log.slice() };
  next.log.push({
    seat,
    street: state.street,
    type: "draw",
    amount: 0,
    to: 0,
    allIn: state.players[seat]!.allIn,
    drew: discard.length,
    discard: discard.reduce((m, i) => m | (1 << i), 0),
  });
  const rest = state.drawing!.slice(1);
  if (rest.length > 0) {
    next.drawing = rest;
    next.toAct = rest[0]!;
    return next;
  }
  delete next.drawing;
  next.drawsDone = (state.drawsDone ?? 0) + 1;
  settle(next, next.button);
  return next;
}

/** Swap Hold'em: the player to act throws away hole cards (the hand layer deals the new ones); still their turn. */
function applySwap(state: BettingState, discard: readonly number[]): BettingState {
  const seat = state.toAct!;
  const left = swapsLeft(state, seat);
  if (discard.length === 0 || new Set(discard).size !== discard.length || discard.some((i) => !left.includes(i))) throw new Error(`Seat ${seat} can't swap cards ${discard.join(", ")}`);
  return {
    ...state,
    log: [
      ...state.log,
      { seat, street: state.street, type: "draw", amount: 0, to: state.players[seat]!.committed, allIn: false, drew: discard.length, discard: discard.reduce((m, i) => m | (1 << i), 0) },
    ],
  };
}

/** Applies the action of the player to act. Throws if the action is not legal. */
export function applyAction(state: BettingState, action: Action): BettingState {
  // In a draw, anything but a draw (a timed-out fold or check) stands pat.
  if (isDrawing(state)) return applyDraw(state, action.type === "draw" ? action : { type: "draw", discard: [] });
  if (action.type === "draw") {
    if (state.swaps && state.status === "betting" && state.toAct !== null) return applySwap(state, action.discard);
    throw new Error("Nobody is drawing");
  }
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
      if (legal.mustBringIn) throw new Error("The bring-in can't fold: bring it in or complete");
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
      type = legal.mustBringIn ? "bringIn" : "call";
      break;

    case "bet":
    case "raise": {
      const { to } = action;
      if (!legal.canRaise) throw new Error("This player cannot bet or raise");
      if (!Number.isInteger(to)) throw new Error("Bet size must be a whole number");
      if (to > legal.maxRaiseTo) throw new Error(`Cannot bet ${to}: only ${legal.maxRaiseTo} available`);
      if (to < legal.minRaiseTo) throw new Error(`Cannot bet ${to}: the minimum is ${legal.minRaiseTo}`);
      if (next.limit && legal.maxRaiseTo > legal.minRaiseTo && to !== legal.minRaiseTo && to !== legal.maxRaiseTo) {
        throw new Error(`Cannot bet ${to}: it is ${legal.minRaiseTo} or ${legal.maxRaiseTo}`);
      }
      // Stud: completing the bring-in (or bringing in a completion) is the street's first bet.
      type = next.currentBet === 0 || (next.stud && next.street === "third" && (next.bets ?? 0) === 0) ? "bet" : "raise";
      const raiseSize = to - next.currentBet;
      amount = pay(player, to - player.committed);
      if (next.limit) {
        // An open-pair bet sets the street's size.
        if (next.openPair && !next.streetBet && (next.bets ?? 0) === 0) next.streetBet = to - next.limitBase! >= next.bigBlind * 2 ? next.bigBlind * 2 : next.bigBlind;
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
  if (next.bringInDue === player.seat) delete next.bringInDue;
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

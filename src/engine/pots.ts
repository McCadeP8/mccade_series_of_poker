/**
 * Side pots and showdown: turns the chips a finished betting state has collected
 * into pots, decides who wins each one, and works out everyone's final stack.
 */
import type { BettingState } from "./betting";
import type { Card } from "./cards";
import { holeCardCount, isHiLo, rankHigh, rankLow, type GameKind, type LowHand } from "./games";
import { isDraw, isSplitDraw, rankBadugiHalf, rankDraw } from "./draw";
import { rankHand, type HandRank } from "./handRank";
import { isStud, isStudLow, rankStudLow } from "./stud";

export interface Pot {
  readonly amount: number;
  /** Seats that can win this pot: not folded, and paid in enough to reach it. */
  readonly eligible: readonly number[];
}

export interface PotBreakdown {
  /** Main pot first, then side pots in the order they were created. */
  readonly pots: readonly Pot[];
  /** Uncalled chips handed back, by seat. */
  readonly refunds: readonly number[];
}

export interface PotResult extends Pot {
  /** The high hand's winners (in Hold'em and Omaha high, the pot's). */
  readonly winners: readonly number[];
  /** Hi-lo: the low half's winners; missing when nobody qualified for low (the high hand scooped). */
  readonly lowWinners?: readonly number[];
  /** Two boards: the second board's half's winners (`winners` then hold the first board's). */
  readonly winners2?: readonly number[];
}

export interface HandResult {
  readonly pots: readonly PotResult[];
  /** Uncalled chips handed back, by seat. */
  readonly refunds: readonly number[];
  /** Chips won from pots, by seat. Refunds are not included. */
  readonly winnings: readonly number[];
  /** Each player's stack once the hand is paid out, by seat. */
  readonly finalStacks: readonly number[];
  /** Each showdown hand, by seat. Null for folded players and uncontested hands. */
  readonly ranks: readonly (HandRank | null)[];
  /** Hi-lo: each showdown low, by seat (null without one). */
  readonly lows?: readonly (LowHand | null)[];
  /** Two boards: each showdown hand on the second board, by seat (`ranks` are the first board's). */
  readonly ranks2?: readonly (HandRank | null)[];
  /** Badeucy and Badacey: each showdown hand's Badugi half, by seat (`lows` hold the 2-7 or A-5 half; pots' `winners` are the Badugi half's, `lowWinners` the low's). */
  readonly badugis?: readonly (LowHand | null)[];
}

/**
 * Splits the chips in the middle into a main pot and side pots.
 *
 * A player can only win, from each opponent, as much as they put in themselves.
 * Chips nobody else matched are refunded instead of forming a pot.
 */
export function buildPots(state: BettingState): PotBreakdown {
  const players = state.players;
  const refunds = players.map(() => 0);
  const pots: { amount: number; eligible: number[] }[] = [];
  const sameSeats = (a: number[], b: number[]) =>
    a.length === b.length && a.every((seat, i) => seat === b[i]);

  // A big blind who went all-in on the ante alone has put nothing in as a bet,
  // so the ante is the only pot they can win.
  const liveSeats = players.filter((p) => !p.folded).map((p) => p.seat);
  let deadMoney = state.deadMoney;
  if (deadMoney > 0 && players.some((p) => !p.folded && p.totalCommitted === 0)) {
    pots.push({ amount: deadMoney, eligible: liveSeats });
    deadMoney = 0;
  }

  // Work up through each distinct amount a player has put in. Each step is a
  // layer of chips contested by everyone who reached it.
  const levels = [...new Set(players.map((p) => p.totalCommitted))]
    .filter((level) => level > 0)
    .sort((a, b) => a - b);
  let previous = 0;
  for (const level of levels) {
    const contributors = players.filter((p) => p.totalCommitted >= level);
    const eligible = contributors.filter((p) => !p.folded).map((p) => p.seat);
    const amount = (level - previous) * contributors.length;
    previous = level;

    const last = pots[pots.length - 1];
    if (contributors.length === 1) {
      // Nobody matched these chips, so they go back to whoever put them in. This
      // is usually an uncalled bet, but it also covers a player who folds after
      // posting more than a short all-in opponent can win from them.
      refunds[contributors[0]!.seat]! += amount;
    } else if (last && (eligible.length === 0 || sameSeats(last.eligible, eligible))) {
      // Chips from players who later folded stay with the pot they were bet into.
      last.amount += amount;
    } else {
      pots.push({ amount, eligible });
    }
  }

  // With no pot (a walk with a dead small blind: the big blind's bet is refunded), the ante is a pot of its own.
  if (deadMoney > 0) {
    if (pots[0]) pots[0].amount += deadMoney;
    else pots.push({ amount: deadMoney, eligible: liveSeats });
  }
  return { pots, refunds };
}

/**
 * Awards each pot to the best hand among its eligible seats.
 *
 * `scores` holds each seat's hand score (higher wins), or null for seats with no
 * hand. Tied winners split the pot; chips that do not divide evenly go one at a
 * time to the winners closest to the left of the button.
 */
export function awardPots(
  pots: readonly Pot[],
  scores: readonly (number | null)[],
  button: number,
): { results: PotResult[]; winnings: number[] } {
  const seatCount = scores.length;
  const winnings = scores.map(() => 0);
  const distanceFromButton = (seat: number) => (seat - button - 1 + seatCount) % seatCount;

  const results = pots.map((pot) => {
    let best = -Infinity;
    let winners: number[] = [];
    for (const seat of pot.eligible) {
      const score = scores[seat];
      if (score === null || score === undefined) {
        throw new Error(`Seat ${seat} is in a pot but has no hand`);
      }
      if (score > best) {
        best = score;
        winners = [seat];
      } else if (score === best) {
        winners.push(seat);
      }
    }
    winners.sort((a, b) => distanceFromButton(a) - distanceFromButton(b));

    const share = Math.floor(pot.amount / winners.length);
    const oddChips = pot.amount - share * winners.length;
    winners.forEach((seat, index) => {
      winnings[seat]! += share + (index < oddChips ? 1 : 0);
    });
    return { ...pot, winners };
  });

  return { results, winnings };
}

/**
 * Pays out a hand whose betting is finished.
 *
 * `holeCards` is indexed by seat. For a showdown the board must hold all five
 * cards; for an uncontested hand neither cards nor board are looked at.
 */
export function resolveHand(
  state: BettingState,
  holeCards: readonly (readonly Card[] | null | undefined)[],
  board: readonly Card[],
  game: GameKind = "holdem",
  board2?: readonly Card[],
): HandResult {
  if (state.status === "betting") {
    throw new Error("Cannot resolve a hand while betting is still going on");
  }
  const { pots, refunds } = buildPots(state);
  if (board2 && state.status === "showdown") return resolveTwoBoards(state, pots, refunds, holeCards, board, board2, game);

  let ranks: (HandRank | null)[] = state.players.map(() => null);
  let scores: (number | null)[];
  if (state.status === "uncontested") {
    // The last player standing wins without showing a hand.
    scores = state.players.map((p) => (p.folded ? null : 0));
  } else if (isDraw(game)) {
    const handOf = (seat: number) => {
      const cards = holeCards[seat];
      if (!cards || cards.length !== holeCardCount(game)) throw new Error(`Seat ${seat} is at showdown without ${holeCardCount(game)} cards`);
      return cards;
    };
    // Five Card Draw: the best high hand wins.
    if (game === "draw5") {
      const highs = state.players.map((p) => (p.folded ? null : rankHand(handOf(p.seat))));
      const { results, winnings } = awardPots(pots, highs.map((r) => r?.score ?? null), state.button);
      const finalStacks = state.players.map((p) => p.stack + winnings[p.seat]! + refunds[p.seat]!);
      return { pots: results, refunds, winnings, finalStacks, ranks: highs };
    }
    // Badeucy and Badacey: every pot split, half to the best Badugi, half to the best low (there is always one of each).
    if (isSplitDraw(game)) {
      const lows = state.players.map((p) => (p.folded ? null : rankDraw(game, handOf(p.seat))));
      const badugis = state.players.map((p) => (p.folded ? null : rankBadugiHalf(game, handOf(p.seat))));
      const { results, winnings } = awardHiLo(pots, badugis.map((b) => (b ? -b.score : null)), lows, state.button);
      const finalStacks = state.players.map((p) => p.stack + winnings[p.seat]! + refunds[p.seat]!);
      return { pots: results, refunds, winnings, finalStacks, ranks: state.players.map(() => null), lows, badugis };
    }
    // The low draw games: no board; the lowest hand wins (scored negated, so the best is the highest).
    const lows = state.players.map((p) => (p.folded ? null : rankDraw(game, handOf(p.seat))));
    const { results, winnings } = awardPots(pots, lows.map((l) => (l ? -l.score : null)), state.button);
    const finalStacks = state.players.map((p) => p.stack + winnings[p.seat]! + refunds[p.seat]!);
    return { pots: results, refunds, winnings, finalStacks, ranks: state.players.map(() => null), lows };
  } else {
    const stud = isStud(game);
    // Stud: seven cards each, or six and the one community card when the deck ran short.
    if (!stud && board.length !== 5) throw new Error("A showdown needs all five board cards");
    ranks = state.players.map((p) => {
      if (p.folded) return null;
      const cards = holeCards[p.seat];
      const want = holeCardCount(game) - (stud ? board.length : 0);
      if (!cards || cards.length !== want) {
        throw new Error(`Seat ${p.seat} is at showdown without ${want} hole cards`);
      }
      return rankHigh(game, cards, board);
    });
    scores = ranks.map((rank) => rank?.score ?? null);
    // Razz and 2-7 Razz: the lowest hand wins (scored negated, so the best is the highest).
    if (isStudLow(game)) {
      const lows = state.players.map((p) => (p.folded ? null : rankStudLow(game, [...holeCards[p.seat]!, ...board])));
      const { results, winnings } = awardPots(pots, lows.map((l) => (l ? -l.score : null)), state.button);
      const finalStacks = state.players.map((p) => p.stack + winnings[p.seat]! + refunds[p.seat]!);
      return { pots: results, refunds, winnings, finalStacks, ranks, lows };
    }
  }

  if (isHiLo(game) && state.status === "showdown") {
    const lows = state.players.map((p) => (p.folded ? null : rankLow(game, holeCards[p.seat]!, board)));
    const { results, winnings } = awardHiLo(pots, scores, lows, state.button);
    const finalStacks = state.players.map((p) => p.stack + winnings[p.seat]! + refunds[p.seat]!);
    return { pots: results, refunds, winnings, finalStacks, ranks, lows };
  }

  const { results, winnings } = awardPots(pots, scores, state.button);
  const finalStacks = state.players.map(
    (p) => p.stack + winnings[p.seat]! + refunds[p.seat]!,
  );
  return { pots: results, refunds, winnings, finalStacks, ranks };
}

/**
 * Two boards (Double Board Bomb Pot): each pot is split in half, the first half
 * (with the odd chip) to the best hand on the first board, the second to the
 * best on the second. Winning both is a scoop.
 */
function resolveTwoBoards(
  state: BettingState,
  pots: readonly Pot[],
  refunds: readonly number[],
  holeCards: readonly (readonly Card[] | null | undefined)[],
  board: readonly Card[],
  board2: readonly Card[],
  game: GameKind,
): HandResult {
  if (board.length !== 5 || board2.length !== 5) throw new Error("A showdown needs both boards dealt");
  const rankOn = (cards: readonly Card[]) =>
    state.players.map((p) => {
      if (p.folded) return null;
      const hole = holeCards[p.seat];
      if (!hole || hole.length !== holeCardCount(game)) throw new Error(`Seat ${p.seat} is at showdown without ${holeCardCount(game)} hole cards`);
      return rankHigh(game, hole, cards);
    });
  const ranks = rankOn(board);
  const ranks2 = rankOn(board2);
  const winnings = state.players.map(() => 0);
  const results = pots.map((pot) => {
    const second = Math.floor(pot.amount / 2);
    const a = awardPots([{ ...pot, amount: pot.amount - second }], ranks.map((r) => r?.score ?? null), state.button);
    const b = awardPots([{ ...pot, amount: second }], ranks2.map((r) => r?.score ?? null), state.button);
    a.winnings.forEach((x, i) => (winnings[i]! += x));
    b.winnings.forEach((x, i) => (winnings[i]! += x));
    return { ...pot, winners: a.results[0]!.winners, winners2: b.results[0]!.winners };
  });
  const finalStacks = state.players.map((p) => p.stack + winnings[p.seat]! + refunds[p.seat]!);
  return { pots: results, refunds, winnings, finalStacks, ranks, ranks2 };
}

/**
 * Hi-lo: each pot is split in half between the best high hand and the best
 * qualifying low (the odd chip to the high half); with no low among the pot's
 * players, the high hand takes it all. A player can win both halves.
 */
export function awardHiLo(
  pots: readonly Pot[],
  scores: readonly (number | null)[],
  lows: readonly (LowHand | null)[],
  button: number,
): { results: PotResult[]; winnings: number[] } {
  const winnings = scores.map(() => 0);
  const results = pots.map((pot) => {
    const eligibleLows = pot.eligible.filter((seat) => lows[seat]);
    if (eligibleLows.length === 0) {
      const { results: [r], winnings: w } = awardPots([pot], scores, button);
      w.forEach((x, i) => (winnings[i]! += x));
      return r!;
    }
    const lowHalf = Math.floor(pot.amount / 2);
    const high = awardPots([{ ...pot, amount: pot.amount - lowHalf }], scores, button);
    // Lower low scores win: score them negated so the best is the highest.
    const lowScores = scores.map((_, seat) => (lows[seat] ? -lows[seat]!.score : null));
    const low = awardPots([{ amount: lowHalf, eligible: eligibleLows }], lowScores, button);
    high.winnings.forEach((x, i) => (winnings[i]! += x));
    low.winnings.forEach((x, i) => (winnings[i]! += x));
    return { ...pot, winners: high.results[0]!.winners, lowWinners: low.results[0]!.winners };
  });
  return { results, winnings };
}

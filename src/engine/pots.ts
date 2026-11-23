/**
 * Side pots and showdown: turns the chips a finished betting state has collected
 * into pots, decides who wins each one, and works out everyone's final stack.
 */
import type { BettingState } from "./betting";
import type { Card } from "./cards";
import { rankHand, type HandRank } from "./handRank";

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
  readonly winners: readonly number[];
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
): HandResult {
  if (state.status === "betting") {
    throw new Error("Cannot resolve a hand while betting is still going on");
  }
  const { pots, refunds } = buildPots(state);

  let ranks: (HandRank | null)[] = state.players.map(() => null);
  let scores: (number | null)[];
  if (state.status === "uncontested") {
    // The last player standing wins without showing a hand.
    scores = state.players.map((p) => (p.folded ? null : 0));
  } else {
    if (board.length !== 5) throw new Error("A showdown needs all five board cards");
    ranks = state.players.map((p) => {
      if (p.folded) return null;
      const cards = holeCards[p.seat];
      if (!cards || cards.length !== 2) {
        throw new Error(`Seat ${p.seat} is at showdown without two hole cards`);
      }
      return rankHand([...cards, ...board]);
    });
    scores = ranks.map((rank) => rank?.score ?? null);
  }

  const { results, winnings } = awardPots(pots, scores, state.button);
  const finalStacks = state.players.map(
    (p) => p.stack + winnings[p.seat]! + refunds[p.seat]!,
  );
  return { pots: results, refunds, winnings, finalStacks, ranks };
}

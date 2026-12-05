/**
 * Runs one Hold'em hand from shuffle to payout by tying together the deck, the
 * betting engine and the showdown.
 *
 * The whole hand is decided by its seed and the actions taken, so the same seed
 * and the same actions always replay the same hand.
 */
import {
  applyAction,
  startHand as startBetting,
  type Action,
  type BettingState,
  type HandSetup,
  type Street,
} from "./betting";
import { createDeck, deal, shuffle, type Card } from "./cards";
import { holeCardCount, type GameKind } from "./games";
import { resolveHand, type HandResult } from "./pots";
import { createRng } from "./rng";

export interface HandConfig extends HandSetup {
  /** Decides the shuffle. */
  readonly seed: number;
  /** Hold'em (two hole cards) if missing; Omaha deals four. */
  readonly game?: GameKind;
}

export interface Hand {
  readonly config: HandConfig;
  readonly betting: BettingState;
  /** The hole cards, by seat: two in Hold'em, four in Omaha. */
  readonly holeCards: readonly (readonly Card[])[];
  /** Community cards dealt so far. */
  readonly board: readonly Card[];
  /** Cards still in the deck, top first. */
  readonly deck: readonly Card[];
}

const BOARD_CARDS: Record<Street, number> = { preflop: 0, flop: 3, turn: 4, river: 5 };

/** Deals board cards to match where the betting has got to. */
function dealBoard(betting: BettingState, board: readonly Card[], deck: readonly Card[]) {
  let target = BOARD_CARDS[betting.street];
  // When betting ends early with players all-in, the rest of the board runs out.
  if (betting.status === "showdown") target = 5;
  if (betting.status === "uncontested") target = board.length;
  const remaining = deck.slice();
  const dealt = deal(remaining, Math.max(0, target - board.length));
  return { board: [...board, ...dealt], deck: remaining };
}

/** Shuffles, posts blinds and antes, and deals the hole cards (two each in Hold'em, four in Omaha). */
export function dealHand(config: HandConfig): Hand {
  const betting = startBetting(config);
  const deck = shuffle(createDeck(), createRng(config.seed));
  const seatCount = config.stacks.length;

  // One card at a time, starting with the small blind, once round the table for each card.
  const holeCards: Card[][] = config.stacks.map(() => []);
  for (let round = 0; round < holeCardCount(config.game); round++) {
    for (let offset = 0; offset < seatCount; offset++) {
      const first = betting.smallBlindSeat >= 0 ? betting.smallBlindSeat : (betting.button + 1) % seatCount;
      const seat = (first + offset) % seatCount;
      holeCards[seat]!.push(...deal(deck, 1));
    }
  }

  return { config, betting, holeCards, ...dealBoard(betting, [], deck) };
}

/** Applies the action of the player to act, dealing the next street when a round ends. */
export function actInHand(hand: Hand, action: Action): Hand {
  const betting = applyAction(hand.betting, action);
  return { ...hand, betting, ...dealBoard(betting, hand.board, hand.deck) };
}

export function isHandOver(hand: Hand): boolean {
  return hand.betting.status !== "betting";
}

/** Pays out a finished hand. */
export function finishHand(hand: Hand): HandResult {
  return resolveHand(hand.betting, hand.holeCards, hand.board, hand.config.game);
}

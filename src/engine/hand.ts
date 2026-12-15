/**
 * Runs one Hold'em hand from shuffle to payout by tying together the deck, the
 * betting engine and the showdown.
 *
 * The whole hand is decided by its seed and the actions taken, so the same seed
 * and the same actions always replay the same hand.
 */
import {
  applyAction,
  openStreet,
  startHand as startBetting,
  STUD_STREETS,
  type Action,
  type BettingState,
  type HandSetup,
  type Street,
} from "./betting";
import { createDeck, deal, shuffle, type Card } from "./cards";
import { rankHand } from "./handRank";
import { dealtCardCount, fusionCards, isDrawGame, type GameKind } from "./games";
import { resolveHand, type HandResult } from "./pots";
import { drawRounds, type DrawGame } from "./draw";
import { createRng } from "./rng";
import { bringInSeat, hasOpenPair, isStud, openerSeat } from "./stud";

export interface HandConfig extends HandSetup {
  /** Decides the shuffle. */
  readonly seed: number;
  /** Hold'em (two hole cards) if missing; Omaha deals four. */
  readonly game?: GameKind;
  /** Stud: the bring-in amount (the small bet is `bigBlind`; antes from everyone, `anteType` "each"). Missing: `smallBlind`, as tournament levels give it. */
  readonly bringIn?: number;
  /** Two boards (Double Board Bomb Pot): each pot is split in half, one half to the best hand on each board. */
  readonly boards?: 2;
}

export interface Hand {
  readonly config: HandConfig;
  readonly betting: BettingState;
  /**
   * The hole cards, by seat: two in Hold'em, four in Omaha. Stud: every card a
   * player has been dealt, in order (two down, four up, one down: `isUpCard`).
   */
  readonly holeCards: readonly (readonly Card[])[];
  /** Community cards dealt so far. Stud: none, or the one seventh-street card when the deck runs short. */
  readonly board: readonly Card[];
  /** The second board, with two boards (`HandConfig.boards`): dealt alongside the first, card for card. */
  readonly board2?: readonly Card[];
  /** Cards still in the deck, top first. */
  readonly deck: readonly Card[];
  /** Draw games: the cards thrown away so far (shuffled into a new deck if the deck runs out). */
  readonly muck?: readonly Card[];
}

const BOARD_CARDS: Record<Street, number> = { preflop: 0, flop: 3, turn: 4, river: 5, third: 0, fourth: 0, fifth: 0, sixth: 0, seventh: 0 };
/** Stud: cards each player holds once a street is dealt. */
const STUD_CARDS: Partial<Record<Street, number>> = { third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7 };

/** Deals board cards to match where the betting has got to (each street to the first board, then the second). */
function dealBoard(betting: BettingState, board: readonly Card[], deck: readonly Card[], board2?: readonly Card[]) {
  let target = BOARD_CARDS[betting.street];
  // When betting ends early with players all-in, the rest of the board runs out.
  if (betting.status === "showdown") target = 5;
  // Crazy Pineapple and Watermelon's discards: the next card waits until everyone has thrown one away.
  if (betting.drawing?.length) target = Math.min(target, betting.street === "river" ? 4 : 3);
  if (betting.status === "uncontested") target = board.length;
  const remaining = deck.slice();
  const dealt = deal(remaining, Math.max(0, target - board.length));
  if (!board2) return { board: [...board, ...dealt], deck: remaining };
  const dealt2 = deal(remaining, Math.max(0, target - board2.length));
  return { board: [...board, ...dealt], board2: [...board2, ...dealt2], deck: remaining };
}

/** Shuffles, posts blinds and antes, and deals the hole cards (two each in Hold'em, four in Omaha). */
export function dealHand(config: HandConfig): Hand {
  if (isStud(config.game)) return dealStud(config);
  if (isDrawGame(config.game)) config = { ...config, draws: drawRounds(config.game as DrawGame) };
  // The Hold'em variants' rules, from the game (so a logged hand replays with them).
  if (config.game === "shortDeck") config = { ...config, buttonBlind: true, anteType: "each", deadSmallBlind: undefined };
  if (config.game === "swap") config = { ...config, swaps: true };
  if (config.game === "pineapple") config = { ...config, discardAfter: ["flop"] };
  if (config.game === "watermelon") config = { ...config, discardAfter: ["flop", "turn"] };
  const betting = startBetting(config);
  // Short Deck: the 2s to 5s are taken out.
  const fresh = config.game === "shortDeck" ? createDeck().filter((c) => c.rank >= 6) : createDeck();
  const deck = shuffle(fresh, createRng(config.seed));
  const seatCount = config.stacks.length;

  // One card at a time, starting with the small blind, once round the table for each card.
  const holeCards: Card[][] = config.stacks.map(() => []);
  for (let round = 0; round < dealtCardCount(config.game); round++) {
    for (let offset = 0; offset < seatCount; offset++) {
      const first = betting.smallBlindSeat >= 0 ? betting.smallBlindSeat : (betting.button + 1) % seatCount;
      const seat = (first + offset) % seatCount;
      holeCards[seat]!.push(...deal(deck, 1));
    }
  }

  if (isDrawGame(config.game)) return { config, betting, holeCards, board: [], deck, muck: [] };
  return { config, betting, holeCards, ...dealBoard(betting, [], deck, config.boards === 2 ? [] : undefined) };
}

/** Applies the action of the player to act, dealing the next street when a round ends. */
export function actInHand(hand: Hand, action: Action): Hand {
  if (action.type === "draw" || hand.betting.drawing?.length) {
    // Crazy Pineapple and Watermelon's discards are exactly one card (a timed-out player throws away the card that helps least).
    if (discards(hand.config.game) && hand.betting.drawing?.length) {
      const seat = hand.betting.toAct!;
      const asked = action.type === "draw" ? action.discard : [];
      action = { type: "draw", discard: asked.length === 1 && asked[0]! < hand.holeCards[seat]!.length ? asked : [pineappleDiscard(hand.holeCards[seat]!, hand.board)] };
    }
    const drawn = drawInHand(hand, action.type === "draw" ? action.discard : []);
    if (isDrawGame(hand.config.game)) return drawn;
    // Swap Hold'em and Crazy Pineapple: the board (and Fusion's cards) carry on once the swap or discard is done.
    return dealtAfter({ ...drawn, ...dealBoard(drawn.betting, drawn.board, drawn.deck, drawn.board2) });
  }
  const betting = applyAction(hand.betting, action);
  if (isDrawGame(hand.config.game)) return { ...hand, betting };
  if (isStud(hand.config.game)) return studDealt(hand, betting);
  return dealtAfter({ ...hand, betting, ...dealBoard(betting, hand.board, hand.deck, hand.board2) });
}

/**
 * Fusion: once the flop's betting is over everyone still in gets a third hole
 * card, once the turn's a fourth (all of them at once when the hand runs out
 * all in), dealt from the button's left after the board card.
 */
function dealtAfter(hand: Hand): Hand {
  if (hand.config.game !== "fusion") return hand;
  const { betting } = hand;
  const want = betting.status === "showdown" ? 4 : betting.status === "uncontested" ? 0 : fusionCards(betting.street);
  const count = betting.players.length;
  const order = Array.from({ length: count }, (_, i) => (betting.button + 1 + i) % count).filter((s) => !betting.players[s]!.folded);
  if (order.every((s) => hand.holeCards[s]!.length >= want)) return hand;
  const deck = hand.deck.slice();
  const holeCards = hand.holeCards.map((h) => h.slice());
  for (let n = 3; n <= want; n++) for (const seat of order) if (holeCards[seat]!.length < n) holeCards[seat]!.push(...deal(deck, 1));
  return { ...hand, holeCards, deck };
}

/** Crazy Pineapple and Watermelon: games where everyone throws a card away after a street's betting. */
export const discards = (game: GameKind | undefined) => game === "pineapple" || game === "watermelon";

/** Crazy Pineapple and Watermelon: the card to throw away, by the hand the rest make with the board (the kicker the pair doesn't need, the off-suit card). */
export function pineappleDiscard(hole: readonly Card[], board: readonly Card[]): number {
  let best = 0;
  let bestScore = -Infinity;
  hole.forEach((_, i) => {
    const kept = hole.filter((__, j) => j !== i);
    const made = board.length >= 3 ? rankHand([...kept, ...board]).score : 0;
    // Before a flop (only for a hand that never saw one): pairs, then suited, then high cards.
    const [a, b] = kept as [Card, Card];
    const shape = (a.rank === b.rank ? 100 : 0) + (a.suit === b.suit ? 10 : 0) + (Math.abs(a.rank - b.rank) <= 2 ? 4 : 0) + (a.rank + b.rank) / 10;
    const score = made * 1000 + shape;
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
}

/**
 * Draw games: the player to draw throws away the cards at `discard` and gets as
 * many new ones in their places. When the deck runs short, the discards (not
 * this player's) and the folded hands are shuffled into a new deck, as dealers do.
 */
function drawInHand(hand: Hand, discard: readonly number[]): Hand {
  const seat = hand.betting.toAct;
  if (seat === null) throw new Error("Nobody is drawing");
  const betting = applyAction(hand.betting, { type: "draw", discard });
  const hole = hand.holeCards[seat]!;
  if (discard.some((i) => i >= hole.length)) throw new Error(`Seat ${seat} has only ${hole.length} cards`);
  let deck = hand.deck.slice();
  let muck = (hand.muck ?? []).slice();
  if (deck.length < discard.length) {
    const dead = hand.betting.players.filter((p) => p.folded && p.seat !== seat).flatMap((p) => hand.holeCards[p.seat]!);
    // Every card thrown away so far is dead, and so are folded hands: none is in a live hand.
    const reshuffle = [...muck, ...dead];
    deck = [...deck, ...shuffle(reshuffle, createRng((hand.config.seed ^ Math.imul(hand.betting.log.length + 1, 0x9e3779b1)) >>> 0))];
    muck = [];
  }
  const holeCards = hand.holeCards.map((h) => h.slice());
  // Crazy Pineapple and Watermelon: the card goes, and nothing comes back.
  if (discards(hand.config.game)) {
    const thrown = discard.map((i) => hole[i]!);
    holeCards[seat] = hole.filter((_, i) => !discard.includes(i));
    return { ...hand, betting, holeCards, muck: [...muck, ...thrown] };
  }
  const thrown: Card[] = [];
  for (const i of [...discard].sort((a, b) => a - b)) {
    thrown.push(hole[i]!);
    // A deck that can't cover the draw (only possible with almost every card live) leaves the card where it is.
    const [card] = deck.length > 0 ? deal(deck, 1) : [hole[i]!];
    holeCards[seat]![i] = card!;
  }
  return { ...hand, betting, holeCards, deck, muck: [...muck, ...thrown.filter((c) => !holeCards[seat]!.includes(c))] };
}

/** Seats from the dealer's left round to the button: Stud deals each street in this order. */
const fromButtonLeft = (button: number, count: number) => Array.from({ length: count }, (_, i) => (button + 1 + i) % count);

/**
 * Stud: shuffles, deals third street (two down, one up each), finds the
 * bring-in (lowest up card in Stud, highest in Razz, among players with chips
 * left after the ante) and posts antes.
 */
function dealStud(config: HandConfig): Hand {
  const deck = shuffle(createDeck(), createRng(config.seed));
  const count = config.stacks.length;
  const holeCards: Card[][] = config.stacks.map(() => []);
  for (let round = 0; round < 3; round++) for (const seat of fromButtonLeft(config.button, count)) holeCards[seat]!.push(...deal(deck, 1));
  const ante = config.ante ?? 0;
  const game = config.game!;
  // Tournament levels carry the bring-in as the small blind (the small bet as the big blind).
  const asked = config.bringIn ?? (config.smallBlind > 0 ? config.smallBlind : Math.round(config.bigBlind / 3));
  const bringIn = Math.max(1, Math.min(asked, config.bigBlind));
  const seat = bringInSeat(game, holeCards.map((h) => h[2]!), (s) => config.stacks[s]! > ante);
  // Stud's own rules, whatever the caller's blind-game settings: antes from everyone, fixed limits, no dead blind.
  const studConfig: HandConfig = { ...config, anteType: "each", limit: true, potLimit: undefined, deadSmallBlind: undefined, bringIn };
  const betting = startBetting({ ...studConfig, stud: { bringIn, bringInSeat: Math.max(0, seat) } });
  return studDealt({ config: studConfig, betting, holeCards, board: [], deck }, betting, true);
}

/**
 * Stud, after an action: deals each street the betting has moved to (to the
 * players still in, one card each; all of them when the hand runs out all in),
 * then opens the new street at the best hand showing (the lowest in Razz).
 */
function studDealt(hand: Hand, betting: BettingState, fresh = false): Hand {
  const game = hand.config.game!;
  const count = betting.players.length;
  const live = (seat: number) => !betting.players[seat]!.folded;
  const target = betting.status === "showdown" ? 7 : betting.status === "uncontested" ? 0 : STUD_CARDS[betting.street]!;
  const holeCards = hand.holeCards.map((h) => h.slice());
  const deck = hand.deck.slice();
  let board = hand.board;
  const order = fromButtonLeft(betting.button, count).filter(live);
  // Cards each player has (a community seventh card counts for everyone).
  const dealtTo = Math.max(...order.map((s) => holeCards[s]!.length)) + board.length;
  for (let cards = dealtTo + 1; cards <= target; cards++) {
    // Seventh street with too few cards left for everyone: one card face up in the middle, for all.
    if (cards === 7 && deck.length < order.length) {
      board = [...board, ...deal(deck, 1)];
      continue;
    }
    for (const seat of order) holeCards[seat]!.push(...deal(deck, 1));
  }
  let next = betting;
  const newStreet = fresh || betting.street !== hand.betting.street;
  if (!fresh && newStreet && betting.status === "betting" && STUD_STREETS.indexOf(betting.street) >= 1) {
    const opener = openerSeat(game, holeCards, betting.button, live);
    next = openStreet(betting, opener, game === "stud" && betting.street === "fourth" && hasOpenPair(holeCards, live));
  }
  return { ...hand, betting: next, holeCards, board, deck };
}

export function isHandOver(hand: Hand): boolean {
  return hand.betting.status !== "betting";
}

/** Pays out a finished hand. */
export function finishHand(hand: Hand): HandResult {
  return resolveHand(hand.betting, hand.holeCards, hand.board, hand.config.game, hand.board2);
}

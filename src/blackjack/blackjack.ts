/**
 * Blackjack (Quick Game and the Blackjack Tournament): one deck, a house dealer, up to seven players.
 *
 * The house rules, as player-friendly as a casino gets:
 * - Single deck, reshuffled between rounds once it runs low (mid-round, the
 *   discards are shuffled back in if it runs out). The first player to act
 *   moves one seat round the table every round (the button).
 * - The dealer stands on all 17s (soft 17 too) and peeks for blackjack under an
 *   ace or a ten: when the dealer has it, you lose only your original bet.
 * - Blackjack pays 3 to 2. Insurance pays 2 to 1 (with a blackjack, insurance is
 *   even money).
 * - Double down on any first two cards, after splits too, and even on a
 *   blackjack: give up the 3 to 2, the ace counts 1, and it's an 11 for one card.
 * - Split any pair (any two ten-value cards too) as often as you like; split
 *   aces can be split again and hit.
 * - Late surrender: give up half your bet on your first two cards (not after a split).
 * - Five-card Charlie: five cards without busting wins at once (1 to 1).
 *
 * Pure functions on plain data: the screen (`ui/Blackjack.tsx`) drives it.
 */
import { createDeck, shuffle, type Card } from "../engine/cards";
import type { Rng } from "../engine/rng";

export const TABLE_MIN = 10;
export const TABLE_MAX = 1000;
export const SEATS = 7;
/** Reshuffle before a round once fewer cards than this are left. */
const RESHUFFLE_BELOW = 20;

export type Outcome = "blackjack" | "charlie" | "win" | "push" | "lose" | "bust" | "surrender";

export interface BjHand {
  readonly cards: readonly Card[];
  /** Chips on this hand (doubled hands: twice the bet). */
  readonly bet: number;
  readonly doubled: boolean;
  /** Came from a split (a two-card 21 is then just 21, not a blackjack; no surrender). */
  readonly split: boolean;
  /** No more cards: stood, doubled, busted, 21, Charlie or surrendered. */
  readonly done: boolean;
  readonly surrendered: boolean;
  /** Once the round is settled. */
  readonly outcome?: Outcome;
  /** Chips back to the player (stake and winnings; 0 for a loss). */
  readonly paid?: number;
}

export interface BjSeat {
  readonly hands: readonly BjHand[];
  /** Insurance bet (half the original bet at most), and what it paid back. */
  readonly insurance: number;
  readonly insuranceDecided: boolean;
  readonly insurancePaid?: number;
}

export type Phase = "insurance" | "playing" | "dealer" | "done";

export interface BjRound {
  /** By table seat (0 is first base, the dealer's left); null: nobody betting there. */
  readonly seats: readonly (BjSeat | null)[];
  /** Chips behind, by table seat (bets already taken off). */
  readonly chips: readonly number[];
  readonly dealer: readonly Card[];
  /** The dealer's second card is face down until the dealer plays (or has blackjack). */
  readonly holeShown: boolean;
  readonly deck: readonly Card[];
  readonly discards: readonly Card[];
  /** Seats in the order they act this round, from the button. */
  readonly order: readonly number[];
  readonly phase: Phase;
  /** Whose hand is being played (phase "playing"), or whose insurance is asked (phase "insurance"). */
  readonly turn: { readonly seat: number; readonly hand: number } | null;
  /** The deck was shuffled during this round (for the display). */
  readonly shuffled: boolean;
  readonly rngState: number;
}

const tenValue = (c: Card) => (c.rank >= 10 && c.rank <= 13 ? 10 : c.rank === 14 ? 11 : c.rank);

/** A hand's best total, and whether an ace still counts 11 (soft). */
export function handValue(cards: readonly Card[]): { total: number; soft: boolean } {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    total += tenValue(c);
    if (c.rank === 14) aces++;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return { total, soft: aces > 0 };
}

export const isBlackjack = (cards: readonly Card[]) => cards.length === 2 && handValue(cards).total === 21;
const isNatural = (h: BjHand) => !h.split && isBlackjack(h.cards);

/** Small seeded rng whose state travels with the round (so a round is plain data). */
function stepRng(state: number): [number, number] {
  const s = (state + 0x6d2b79f5) >>> 0;
  let t = Math.imul(s ^ (s >>> 15), s | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, s];
}
function rngFrom(state: { s: number }): Rng {
  return () => {
    const [x, s] = stepRng(state.s);
    state.s = s;
    return x;
  };
}

interface Draft {
  seats: (BjSeat | null)[];
  chips: number[];
  dealer: Card[];
  deck: Card[];
  discards: Card[];
  rng: { s: number };
  shuffled: boolean;
}

/** Takes the top card, shuffling the discards back in when the deck is empty. */
function draw(d: Draft): Card {
  if (d.deck.length === 0) {
    d.deck = shuffle(d.discards, rngFrom(d.rng));
    d.discards = [];
    d.shuffled = true;
  }
  return d.deck.shift()!;
}

/** The table between rounds: the deck, the discards and the shuffle's state. */
export interface Shoe {
  readonly deck: readonly Card[];
  readonly discards: readonly Card[];
  readonly rngState: number;
}

export function newShoe(seed: number): Shoe {
  const rng = { s: seed >>> 0 };
  return { deck: shuffle(createDeck(), rngFrom(rng)), discards: [], rngState: rng.s };
}

/** The shoe after a round: every card on the table goes to the discards. */
export function shoeAfter(round: BjRound): Shoe {
  const onTable = [...round.dealer, ...round.seats.flatMap((s) => (s ? s.hands.flatMap((h) => h.cards) : []))];
  return { deck: round.deck, discards: [...round.discards, ...onTable], rngState: round.rngState };
}

/**
 * Deals a round: `bets` by table seat (null or 0: not playing), `chips` each
 * seat's chips before betting, `button` the seat that acts first. Two cards
 * each from the button round, the dealer's up card then the hole card.
 */
export function deal(shoe: Shoe, bets: readonly (number | null)[], chips: readonly number[], button: number, limits: { readonly min: number; readonly max: number } = { min: TABLE_MIN, max: TABLE_MAX }): BjRound {
  const d: Draft = {
    seats: bets.map((b) => (b && b > 0 ? { hands: [], insurance: 0, insuranceDecided: false } : null)),
    chips: chips.map((c, i) => c - (bets[i] && bets[i]! > 0 ? bets[i]! : 0)),
    dealer: [],
    deck: shoe.deck.slice(),
    discards: shoe.discards.slice(),
    rng: { s: shoe.rngState },
    shuffled: false,
  };
  bets.forEach((b, i) => {
    if (b && b > 0 && (b > chips[i]! || b < limits.min || b > limits.max)) throw new Error(`Seat ${i} can't bet ${b}`);
  });
  if (d.deck.length < RESHUFFLE_BELOW) {
    d.deck = shuffle([...d.deck, ...d.discards], rngFrom(d.rng));
    d.discards = [];
    d.shuffled = true;
  }
  const order = Array.from({ length: SEATS }, (_, k) => (button + k) % SEATS).filter((i) => d.seats[i]);
  if (order.length === 0) throw new Error("Nobody is betting");
  const cards: Card[][] = d.seats.map(() => []);
  for (let round = 0; round < 2; round++) {
    for (const i of order) cards[i]!.push(draw(d));
    d.dealer.push(draw(d));
  }
  d.seats = d.seats.map((s, i) => (s ? { ...s, hands: [{ cards: cards[i]!, bet: bets[i]!, doubled: false, split: false, done: false, surrendered: false }] } : null));
  const round = finish(d, order, "insurance", null, false);
  // An ace showing: everyone is offered insurance first. Otherwise the dealer peeks (a ten) and play starts.
  if (tenValue(round.dealer[0]!) === 11) return { ...round, turn: { seat: order[0]!, hand: 0 } };
  return peek(round);
}

function finish(d: Draft, order: readonly number[], phase: Phase, turn: BjRound["turn"], holeShown: boolean): BjRound {
  return { seats: d.seats, chips: d.chips, dealer: d.dealer, holeShown, deck: d.deck, discards: d.discards, order, phase, turn, shuffled: d.shuffled, rngState: d.rng.s };
}

function draftOf(r: BjRound): Draft {
  return {
    seats: r.seats.map((s) => (s ? { ...s, hands: s.hands.map((h) => ({ ...h, cards: h.cards.slice() })) } : null)),
    chips: r.chips.slice(),
    dealer: r.dealer.slice(),
    deck: r.deck.slice(),
    discards: r.discards.slice(),
    rng: { s: r.rngState },
    shuffled: r.shuffled,
  };
}

/** The most insurance a seat can take: half its bet, as far as its chips go. */
export const insuranceMax = (r: BjRound, seat: number) => Math.min(Math.floor(r.seats[seat]!.hands[0]!.bet / 2), r.chips[seat]!);

/** Insurance, asked of each player in turn while the dealer shows an ace: `take` buys half the bet's worth (as far as the chips go). */
export function decideInsurance(r: BjRound, take: boolean): BjRound {
  if (r.phase !== "insurance" || !r.turn) throw new Error("No insurance to decide");
  const seat = r.turn.seat;
  const d = draftOf(r);
  const amount = take ? insuranceMax(r, seat) : 0;
  d.chips[seat]! -= amount;
  d.seats[seat] = { ...d.seats[seat]!, insurance: amount, insuranceDecided: true };
  const next = r.order[r.order.indexOf(seat) + 1];
  const round = finish(d, r.order, "insurance", next !== undefined ? { seat: next, hand: 0 } : null, false);
  return next !== undefined ? round : peek(round);
}

/**
 * The dealer checks the hole card under an ace or a ten. With blackjack it's
 * turned over and the round is settled (a player's blackjack pushes; everyone
 * else loses the original bet only). Otherwise play starts at the button.
 */
function peek(r: BjRound): BjRound {
  if (tenValue(r.dealer[0]!) >= 10 && isBlackjack(r.dealer)) return settle({ ...r, holeShown: true, phase: "dealer", turn: null });
  return nextTurn({ ...r, phase: "playing", turn: null });
}

/** A blackjack that may still be doubled (as an 11): it waits for its player. Not after even money. */
const canDoubleNatural = (h: BjHand, insurance: number, chips: number) => isNatural(h) && insurance === 0 && chips >= h.bet;

/** The next hand still to play, or the dealer's turn. A 21 needs no decision; a blackjack only if it can be doubled. */
function nextTurn(r: BjRound): BjRound {
  const d = draftOf(r);
  for (const i of r.order)
    d.seats[i] = {
      ...d.seats[i]!,
      hands: d.seats[i]!.hands.map((h) => (!h.done && handValue(h.cards).total >= 21 && !canDoubleNatural(h, d.seats[i]!.insurance, d.chips[i]!) ? { ...h, done: true } : h)),
    };
  for (const i of r.order) {
    for (;;) {
      const hands = d.seats[i]!.hands;
      const k = hands.findIndex((h) => !h.done);
      if (k < 0) break;
      const h = hands[k]!;
      // A split hand waits on one card until its turn: its second card comes now.
      if (h.cards.length === 1) {
        const cards = [...h.cards, draw(d)];
        const next = { ...h, cards, done: handValue(cards).total >= 21 };
        d.seats[i] = { ...d.seats[i]!, hands: hands.map((x, j) => (j === k ? next : x)) };
        if (next.done) continue;
      }
      return finish(d, r.order, "playing", { seat: i, hand: k }, false);
    }
  }
  return dealerPlays(finish(d, r.order, "dealer", null, true));
}

export type BjAction = "hit" | "stand" | "double" | "split" | "surrender";

/** What the hand to play may do. */
export function legalMoves(r: BjRound): BjAction[] {
  if (r.phase !== "playing" || !r.turn) return [];
  const seat = r.seats[r.turn.seat]!;
  const h = seat.hands[r.turn.hand]!;
  const chips = r.chips[r.turn.seat]!;
  // A blackjack: take it, or double it as an 11.
  if (isNatural(h)) return chips >= h.bet ? ["stand", "double"] : ["stand"];
  const moves: BjAction[] = ["hit", "stand"];
  if (h.cards.length === 2 && chips >= h.bet) moves.push("double");
  if (h.cards.length === 2 && tenValue(h.cards[0]!) === tenValue(h.cards[1]!) && chips >= h.bet) moves.push("split");
  if (h.cards.length === 2 && !h.split && seat.hands.length === 1) moves.push("surrender");
  return moves;
}

/** Plays a move for the hand whose turn it is. */
export function play(r: BjRound, move: BjAction): BjRound {
  if (!legalMoves(r).includes(move)) throw new Error(`Can't ${move} now`);
  const { seat, hand } = r.turn!;
  const d = draftOf(r);
  const s = d.seats[seat]!;
  const hands = s.hands.map((h) => ({ ...h, cards: h.cards.slice() }));
  const h = hands[hand]!;
  switch (move) {
    case "hit": {
      h.cards = [...h.cards, draw(d)];
      const total = handValue(h.cards).total;
      // Bust, 21, or a five-card Charlie: no more cards.
      if (total >= 21 || h.cards.length >= 5) h.done = true;
      break;
    }
    case "stand":
      h.done = true;
      break;
    case "double":
      d.chips[seat]! -= h.bet;
      h.bet *= 2;
      h.doubled = true;
      h.cards = [...h.cards, draw(d)];
      h.done = true;
      break;
    case "split": {
      d.chips[seat]! -= h.bet;
      const [a, b] = h.cards as [Card, Card];
      // The first hand gets its second card now; the second waits for its turn (see nextTurn).
      const first = { ...h, cards: [a, draw(d)], split: true };
      const second = { ...h, cards: [b], split: true };
      hands.splice(hand, 1, first, second);
      break;
    }
    case "surrender":
      h.surrendered = true;
      h.done = true;
      break;
  }
  d.seats[seat] = { ...s, hands };
  return nextTurn(finish(d, r.order, "playing", r.turn, false));
}

/** The dealer turns the hole card over and draws to 17 (standing on soft 17), unless no hand needs beating. */
function dealerPlays(r: BjRound): BjRound {
  const d = draftOf(r);
  const live = r.order.some((i) => r.seats[i]!.hands.some((h) => !h.surrendered && handValue(h.cards).total <= 21 && h.cards.length < 5 && !isNatural(h)));
  if (live) while (handValue(d.dealer).total < 17) d.dealer.push(draw(d));
  return settle(finish(d, r.order, "dealer", null, true));
}

/** Pays every hand and every insurance bet. */
function settle(r: BjRound): BjRound {
  const d = draftOf(r);
  const dealerBj = isBlackjack(r.dealer);
  const dealer = handValue(r.dealer).total;
  for (const i of r.order) {
    const s = d.seats[i]!;
    const insurancePaid = s.insurance > 0 && dealerBj ? s.insurance * 3 : 0;
    const hands = s.hands.map((h): BjHand => {
      const total = handValue(h.cards).total;
      let outcome: Outcome;
      let paid: number;
      if (dealerBj) {
        // Only the original bet is lost to a dealer blackjack (nothing more went in before the peek).
        [outcome, paid] = isNatural(h) ? ["push", h.bet] : ["lose", 0];
      } else if (h.surrendered) [outcome, paid] = ["surrender", Math.floor(h.bet / 2)];
      else if (total > 21) [outcome, paid] = ["bust", 0];
      else if (isNatural(h)) [outcome, paid] = ["blackjack", h.bet + Math.floor((h.bet * 3) / 2)];
      else if (h.cards.length >= 5) [outcome, paid] = ["charlie", h.bet * 2];
      else if (dealer > 21 || total > dealer) [outcome, paid] = ["win", h.bet * 2];
      else if (total === dealer) [outcome, paid] = ["push", h.bet];
      else [outcome, paid] = ["lose", 0];
      d.chips[i]! += paid;
      return { ...h, done: true, outcome, paid };
    });
    d.chips[i]! += insurancePaid;
    d.seats[i] = { ...s, hands, insuranceDecided: true, insurancePaid };
  }
  return finish(d, r.order, "done", null, true);
}

/** What a seat won or lost this round, net (insurance included). */
export function netOf(r: BjRound, seat: number): number {
  const s = r.seats[seat];
  if (!s) return 0;
  return s.hands.reduce((n, h) => n + (h.paid ?? 0) - h.bet, 0) + (s.insurancePaid ?? 0) - s.insurance;
}

/**
 * Basic strategy for this game (one deck, dealer stands on 17, double any two,
 * double after split, late surrender): what the book says to do. The bots play
 * it, and the table can show it to you.
 */
export function bookMove(hand: readonly Card[], up: Card, moves: readonly BjAction[]): BjAction {
  const can = (m: BjAction) => moves.includes(m);
  const u = tenValue(up); // 2..11
  const { total, soft } = handValue(hand);
  // A blackjack's 3 to 2 is worth more than any double of it.
  if (isBlackjack(hand)) return "stand";
  if (hand.length === 2) {
    // Late surrender: 16 against 9, 10 or an ace; 15 against a ten.
    if (can("surrender") && !soft && tenValue(hand[0]!) !== tenValue(hand[1]!) && ((total === 16 && u >= 9) || (total === 15 && u === 10))) return "surrender";
    if (can("split") && tenValue(hand[0]!) === tenValue(hand[1]!)) {
      const p = tenValue(hand[0]!);
      const split =
        p === 11 || p === 8 ? true
        : p === 10 || p === 5 ? false
        : p === 9 ? u <= 9 && u !== 7
        : p === 7 ? u <= 8
        : p === 6 ? u <= 7
        : p === 4 ? u >= 4 && u <= 6
        : u <= 7; // 2s and 3s
      if (split) return "split";
    }
  }
  const dbl = (ok: boolean, otherwise: BjAction): BjAction => (ok && can("double") ? "double" : otherwise);
  if (soft) {
    if (total >= 20) return "stand";
    if (total === 19) return dbl(u === 6, "stand");
    if (total === 18) return dbl(u >= 3 && u <= 6, u <= 8 ? "stand" : "hit");
    if (total === 17) return dbl(u >= 2 && u <= 6, "hit");
    if (total >= 15) return dbl(u >= 4 && u <= 6, "hit");
    return dbl(u >= 4 && u <= 6, "hit");
  }
  if (total >= 17) return "stand";
  if (total >= 13) return u <= 6 ? "stand" : "hit";
  if (total === 12) return u >= 4 && u <= 6 ? "stand" : "hit";
  if (total === 11) return dbl(true, "hit");
  if (total === 10) return dbl(u <= 9, "hit");
  if (total === 9) return dbl(u >= 2 && u <= 6, "hit");
  if (total === 8) return dbl(u === 5 || u === 6, "hit");
  return "hit";
}

/** "Hard 16 v 10", "Soft 18 v A", "8s v 6": a decision's situation, for the stats. */
export function situationOf(hand: readonly Card[], up: Card): string {
  const u = tenValue(up) === 11 ? "A" : String(tenValue(up));
  if (hand.length === 2 && tenValue(hand[0]!) === tenValue(hand[1]!)) {
    const p = tenValue(hand[0]!);
    return `${p === 11 ? "A" : p}s v ${u}`;
  }
  const { total, soft } = handValue(hand);
  return `${soft ? "Soft" : "Hard"} ${total} v ${u}`;
}

/**
 * A close call: where the book's play is only a little better than another
 * (stiff hands against a strong card or a 2 or 3, soft 17 to 19, the marginal
 * doubles and splits, surrender). Players get these wrong far more than the
 * easy ones.
 */
export function isCloseCall(hand: readonly Card[], up: Card, book: BjAction): boolean {
  const u = tenValue(up);
  const { total, soft } = handValue(hand);
  if (book === "surrender") return true;
  if (book === "split") return tenValue(hand[0]!) !== 11 && tenValue(hand[0]!) !== 8;
  if (book === "double") return !(total === 11 && u <= 10) && !(total === 10 && u <= 8);
  if (soft) return total >= 17 && total <= 19;
  return (total >= 12 && total <= 16 && (u >= 9 || u <= 3)) || (total === 12 && u <= 4);
}

/**
 * How a computer player plays: the book, except that now and then it slips,
 * mostly on close calls (`mistakes` is its rate on those, about a tenth of
 * that on clear ones). A slip is the play people really make instead: standing
 * where the book hits (and the other way round), hitting where it doubles,
 * not splitting, not surrendering.
 */
export function botMove(hand: readonly Card[], up: Card, moves: readonly BjAction[], mistakes: number, rng: Rng): BjAction {
  const book = bookMove(hand, up, moves);
  if (isBlackjack(hand)) return book;
  const rate = isCloseCall(hand, up, book) ? mistakes : mistakes * 0.1;
  if (rng() >= rate) return book;
  const { total, soft } = handValue(hand);
  switch (book) {
    case "stand":
      // Nobody hits a hard 17 or a soft 19: a slip there is still a stand.
      return total <= (soft ? 18 : 16) ? "hit" : "stand";
    case "hit":
      return total >= 12 ? "stand" : moves.includes("double") && total >= 8 ? "double" : "hit";
    case "double":
      return total >= 17 ? "stand" : "hit";
    case "split":
      return bookMove(hand, up, moves.filter((m) => m !== "split"));
    case "surrender":
      return rng() < 0.5 ? "hit" : "stand";
  }
}

/** Insurance as a computer player takes it: never by the book, but some do (and many take even money with a blackjack). */
export function botInsurance(hand: readonly Card[], mistakes: number, rng: Rng): boolean {
  return rng() < (isBlackjack(hand) ? mistakes * 1.2 : mistakes * 0.3);
}

/**
 * Blackjack stats: every round you play, kept by profile in the browser, and
 * what the stats page reads from them. Amounts are in bets (one bet a hand).
 */
import type { Card } from "../engine/cards";
import { handValue, isBlackjack, netOf, type BjAction, type BjRound, type Outcome } from "./blackjack";

export interface BjDecision {
  /** "Hard 16 v 10". */
  readonly k: string;
  /** What you did, and what the book says. */
  readonly m: BjAction;
  readonly b: BjAction;
  /** A close call (see `isCloseCall`). */
  readonly close?: 1;
}

export interface BjRecord {
  /** When the round was played (ms since 1970). */
  readonly t: number;
  /** The dealer's up card, 2 to 11 (11: an ace). */
  readonly up: number;
  /** Your first two cards: "BJ", "P8" (a pair of 8s; P11 aces, P10 any two tens), "S18" (soft), "H16" (hard). */
  readonly first: string;
  /** Each of your hands (more than one after a split): outcome, net in bets, doubled, from a split, cards, total. */
  readonly hands: readonly { readonly o: Outcome; readonly n: number; readonly d?: 1; readonly s?: 1; readonly c: number; readonly tot: number }[];
  /** The dealer's final total (over 21: bust), and a dealer blackjack. */
  readonly dealer: number;
  readonly dbj?: 1;
  /** Insurance: offered (an ace up), and if taken, its net in bets. */
  readonly insOffered?: 1;
  readonly ins?: number;
  readonly moves: readonly BjDecision[];
  /** The round's net, in bets. */
  readonly net: number;
}

const KEY = (profileId: string) => `mcsop.blackjack.${profileId}`;
/** The most rounds kept (the oldest go first). */
const LIMIT = 20_000;

export function loadRecords(profileId: string): BjRecord[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY(profileId)) ?? "[]") as BjRecord[];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveRecord(profileId: string, record: BjRecord): void {
  const list = loadRecords(profileId);
  list.push(record);
  try {
    localStorage.setItem(KEY(profileId), JSON.stringify(list.slice(-LIMIT)));
  } catch {
    /* storage full: this round isn't kept */
  }
}

export function clearRecords(profileId: string): void {
  localStorage.removeItem(KEY(profileId));
}

const value = (c: Card) => (c.rank >= 10 && c.rank <= 13 ? 10 : c.rank === 14 ? 11 : c.rank);

/** Your first two cards as the stats group them. */
export function startingClass(cards: readonly Card[]): string {
  if (isBlackjack(cards)) return "BJ";
  if (value(cards[0]!) === value(cards[1]!)) return `P${value(cards[0]!)}`;
  const { total, soft } = handValue(cards);
  return `${soft ? "S" : "H"}${total}`;
}

/** A finished round as your record: `seat` is yours, `unit` one bet in chips. */
export function recordOf(round: BjRound, seat: number, unit: number, moves: readonly BjDecision[], insOffered: boolean): BjRecord {
  const s = round.seats[seat]!;
  const dealer = handValue(round.dealer).total;
  return {
    t: Date.now(),
    up: value(round.dealer[0]!),
    first: startingClass(firstCards(round, seat)),
    hands: s.hands.map((h) => ({
      o: h.outcome!,
      n: ((h.paid ?? 0) - h.bet) / unit,
      ...(h.doubled ? { d: 1 as const } : {}),
      ...(h.split ? { s: 1 as const } : {}),
      c: h.cards.length,
      tot: handValue(h.cards).total,
    })),
    dealer,
    ...(isBlackjack(round.dealer) ? { dbj: 1 as const } : {}),
    ...(insOffered ? { insOffered: 1 as const } : {}),
    ...(s.insurance > 0 ? { ins: ((s.insurancePaid ?? 0) - s.insurance) / unit } : {}),
    moves,
    net: netOf(round, seat) / unit,
  };
}

/** Your first two cards even after a split (the split hands each start with one of them). */
function firstCards(round: BjRound, seat: number): Card[] {
  const hands = round.seats[seat]!.hands;
  if (!hands[0]!.split) return hands[0]!.cards.slice(0, 2);
  // Split hands keep the pair's cards first: the first card of the first two hands.
  return [hands[0]!.cards[0]!, hands[hands.length - 1]!.cards[0]!];
}

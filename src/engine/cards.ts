import type { Rng } from "./rng";

export const SUITS = ["c", "d", "h", "s"] as const;
export type Suit = (typeof SUITS)[number];

/** 2..14, where 11 = Jack, 12 = Queen, 13 = King, 14 = Ace. */
export const RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14] as const;
export type Rank = (typeof RANKS)[number];

export interface Card {
  readonly rank: Rank;
  readonly suit: Suit;
}

const RANK_CHARS: Record<Rank, string> = {
  2: "2", 3: "3", 4: "4", 5: "5", 6: "6", 7: "7", 8: "8", 9: "9",
  10: "T", 11: "J", 12: "Q", 13: "K", 14: "A",
};

/** Short text form, e.g. "As" for the ace of spades, "Td" for the ten of diamonds. */
export function cardToString(card: Card): string {
  return RANK_CHARS[card.rank] + card.suit;
}

export function cardFromString(text: string): Card {
  const rankChar = text[0]?.toUpperCase();
  const suit = text[1]?.toLowerCase();
  const rank = RANKS.find((r) => RANK_CHARS[r] === rankChar);
  if (text.length !== 2 || rank === undefined || !SUITS.includes(suit as Suit)) {
    throw new Error(`Not a card: "${text}"`);
  }
  return { rank, suit: suit as Suit };
}

/** A fresh 52-card deck in a fixed order. */
export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ rank, suit });
    }
  }
  return deck;
}

/** Returns a shuffled copy (Fisher-Yates). The input deck is not changed. */
export function shuffle(deck: readonly Card[], rng: Rng): Card[] {
  const cards = deck.slice();
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const a = cards[i]!;
    cards[i] = cards[j]!;
    cards[j] = a;
  }
  return cards;
}

/** Removes `count` cards from the top of the deck and returns them. */
export function deal(deck: Card[], count: number): Card[] {
  if (!Number.isInteger(count) || count < 0) {
    throw new Error(`Cannot deal ${count} cards`);
  }
  if (count > deck.length) {
    throw new Error(`Cannot deal ${count} cards from a deck of ${deck.length}`);
  }
  return deck.splice(0, count);
}

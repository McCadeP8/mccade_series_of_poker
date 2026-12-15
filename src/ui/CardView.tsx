/** A playing card, face up or face down (the table, the hand viewer and Blackjack draw it). */
import type { CSSProperties } from "react";
import type { Card } from "../engine/cards";

export const SUIT_SYMBOL ={ c: "♣", d: "♦", h: "♥", s: "♠" } as const;
export const RANK_LABEL: Record<number, string> = { 10: "10", 11: "J", 12: "Q", 13: "K", 14: "A" };

export function CardView({ card, small, className = "", style }: { card?: Card; small?: boolean; className?: string; style?: CSSProperties }) {
  const size = small ? " card-small" : "";
  const extra = className ? ` ${className}` : "";
  if (!card) return <span className={`card card-back${size}${extra}`} style={style} aria-label="Face-down card" />;
  const rank = RANK_LABEL[card.rank] ?? String(card.rank);
  return (
    <span className={`card suit-${card.suit}${size}${extra}`} style={style} aria-label={`${rank} of ${card.suit}`}>
      <span className="card-rank">{rank}</span>
      <span className="card-suit">{SUIT_SYMBOL[card.suit]}</span>
    </span>
  );
}

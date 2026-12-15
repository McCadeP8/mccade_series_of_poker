/**
 * The Blackjack table itself: a half-moon felt, the dealer across the top, the
 * shoe and the discards, and up to seven seats round the arc. Quick Game and
 * the Blackjack Tournament both draw their tables with it.
 */
import type { CSSProperties } from "react";
import { handValue, isBlackjack, SEATS, type BjHand, type BjRound, type Outcome } from "../blackjack/blackjack";
import { countryCode } from "../players/names";
import { CardView } from "./CardView";

export interface FeltSeat {
  readonly name: string;
  readonly country: string;
  readonly hero: boolean;
  readonly colors: { readonly main: string; readonly accent: string };
  /** The line under the name (chips, the round's result). */
  readonly line: string;
  readonly tone?: "up" | "down";
  /** The chip in the betting circle when no hand is dealt (a bet, "?" for a secret one), or null for none. */
  readonly chip: string | number | null;
  /** The hand is played in the dark: cards face down, no totals, until it's revealed. */
  readonly hidden?: boolean;
  /** Place at the table now (1 is the chip leader). */
  readonly rank?: number;
  /** Knocked out of the round. */
  readonly out?: boolean;
  /** A note on the plate (how they play). */
  readonly title?: string;
}

/** Seat positions round the arc (seat 0, first base, on the dealer's left: your right), as shares of the felt. */
const seatPoint = (seat: number) => {
  const t = (seat + 0.5) / SEATS;
  return { x: 50 + 41 * Math.cos(Math.PI * t), y: 24 + 52 * Math.sin(Math.PI * t) };
};
export const OUTCOME_TEXT: Record<Outcome, string> = { blackjack: "Blackjack!", charlie: "5-card Charlie", win: "Win", push: "Push", lose: "Lose", bust: "Bust", surrender: "Surrender" };
export const totalText = (cards: BjHand["cards"]) => {
  if (isBlackjack(cards)) return "BJ";
  const { total, soft } = handValue(cards);
  return soft && total < 21 ? `${total - 10}/${total}` : String(total);
};
export const money = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-US")}`;
const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;

export function BjFelt({
  seats,
  round,
  dealerShown,
  dealerDone,
  button,
  cardsLeft,
  discards,
  arc = "BLACKJACK PAYS 3 TO 2",
}: {
  seats: readonly (FeltSeat | null)[];
  round: BjRound | null;
  /** Dealer cards turned over so far, once the round is over (the hole card is the 2nd). */
  dealerShown: number;
  dealerDone: boolean;
  /** The seat that acts first this round. */
  button: number | null;
  cardsLeft: number;
  discards: number;
  arc?: string;
}) {
  const holeUp = !!round && round.phase === "done" && dealerShown >= 2;
  const dealerCards = round ? round.dealer.slice(0, round.phase === "done" ? Math.max(2, dealerShown) : 2) : [];
  const dealerTotal = round && holeUp ? handValue(dealerCards).total : null;
  return (
    <div className="bj-felt">
      <svg className="bj-arc" viewBox="0 0 1000 560" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <path id="bj-arc-1" d="M 190 120 Q 500 400 810 120" />
          <path id="bj-arc-2" d="M 150 70 Q 500 350 850 70" />
        </defs>
        <text className="bj-arc-big">
          <textPath href="#bj-arc-1" startOffset="50%" textAnchor="middle">{arc}</textPath>
        </text>
        <text className="bj-arc-small">
          <textPath href="#bj-arc-2" startOffset="50%" textAnchor="middle">Dealer stands on all 17s · Insurance pays 2 to 1 · 5-card Charlie wins</textPath>
        </text>
      </svg>
      <div className="bj-rack" aria-hidden="true">
        {["#e8e8e8", "#c9302c", "#2f7d46", "#1d1d1d", "#6a3fbf", "#d9a521"].map((c) => (
          <span key={c} style={{ background: c }} />
        ))}
      </div>
      <div className="bj-shoe" title={`${cardsLeft} cards left in the deck`}>
        <CardView small />
        <span>{cardsLeft} left{round?.shuffled ? " · shuffled" : ""}</span>
      </div>
      <div className="bj-discards" title="Discards">{discards > 0 && <CardView small />}</div>

      <div className="bj-dealer">
        <div className="bj-cards">
          {dealerCards.map((card, i) => (
            // The hole card stays face down until the dealer turns it over.
            <CardView key={i} card={i === 0 || holeUp ? card : undefined} className="bj-deal" style={{ "--n": i } as CSSProperties} />
          ))}
        </div>
        {dealerTotal !== null && <div className={`bj-total${dealerTotal > 21 ? " bust" : ""}`}>{isBlackjack(round!.dealer) ? "Blackjack" : dealerTotal > 21 ? `Bust ${dealerTotal}` : dealerTotal}</div>}
        <div className="bj-dealer-name">Dealer</div>
      </div>

      {seats.map((s, seat) => {
        const p = seatPoint(seat);
        if (!s) return <div key={seat} className="bj-spot bj-spot-empty" style={{ left: `${p.x}%`, top: `${p.y}%` }} />;
        const mine = round?.seats[seat];
        const acting = !s.hidden && round?.turn?.seat === seat;
        return (
          <div key={seat} className={`bj-seat${s.hero ? " bj-hero" : ""}${acting ? " bj-acting" : ""}${s.out ? " bj-out" : ""}`} style={{ left: `${p.x}%`, top: `${p.y}%` }}>
            <div className="bj-hands">
              {mine?.hands.map((h, k) =>
                s.hidden ? (
                  <div key={k} className="bj-hand">
                    <div className="bj-cards">
                      {h.cards.map((_, i) => (
                        <CardView key={i} small={!s.hero} className="bj-deal" />
                      ))}
                    </div>
                    <div className="bj-total">?</div>
                  </div>
                ) : (
                  <div key={k} className={`bj-hand${round!.turn?.seat === seat && round!.turn.hand === k && round!.phase === "playing" ? " on" : ""}${h.outcome && dealerDone ? ` out-${h.outcome}` : ""}`}>
                    <div className="bj-cards">
                      {h.cards.map((c, i) => (
                        <CardView key={i} card={c} small={!s.hero} className={`bj-deal${h.doubled && i === 2 ? " bj-sideways" : ""}`} style={{ "--n": i } as CSSProperties} />
                      ))}
                    </div>
                    <div className={`bj-total${handValue(h.cards).total > 21 ? " bust" : ""}`}>
                      {totalText(h.cards)}
                      {h.doubled ? " · 2x" : ""}
                    </div>
                    {h.outcome && dealerDone && <div className={`bj-result r-${h.outcome}`}>{OUTCOME_TEXT[h.outcome]}</div>}
                  </div>
                ),
              )}
            </div>
            <div className="bj-circle">
              {mine && !s.hidden ? (
                <span className="bj-chip">{mine.hands.reduce((n, h) => n + h.bet, 0)}</span>
              ) : mine && s.hidden ? (
                <span className="bj-chip bj-chip-secret">?</span>
              ) : (
                s.chip !== null && <span className={`bj-chip${s.chip === "?" ? " bj-chip-secret" : ""}`}>{s.chip}</span>
              )}
              {mine && !s.hidden && mine.insurance > 0 && (
                <span className="bj-chip bj-ins" title="Insurance">
                  {mine.insurance}
                </span>
              )}
            </div>
            {button === seat && (
              <span className="bj-button" title="Bets and acts first this hand">
                1st
              </span>
            )}
            <div className="bj-plate" style={{ "--main": s.colors.main, "--accent": s.colors.accent } as CSSProperties} title={s.title}>
              <span className="bj-name">
                {s.rank !== undefined && <span className={`bj-rank${s.rank <= 3 ? " in" : ""}`}>{ordinal(s.rank)}</span>}
                {s.name} <span className={`fi fi-${countryCode(s.country)} flag`} />
              </span>
              <span className={`bj-net${s.tone ? ` ${s.tone}` : ""}`}>{s.line}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

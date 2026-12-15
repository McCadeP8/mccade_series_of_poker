/**
 * The Blackjack table, built from the poker table's own parts: the same top
 * bar and buttons, a half-moon felt with the player area, black betting line
 * and rail of the poker table, poker's plates and chips, and the bottom bar.
 * Quick Game and the Blackjack Tournament both draw their tables with it.
 *
 * The cards are dealt one at a time from the shoe, at the poker table's pace,
 * and once the dealer is done the chips are settled seat by seat from third
 * base: a winner is paid and takes the chips back to the plate, a loser's
 * chips are swept to the dealer.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { handValue, isBlackjack, netOf, SEATS, type BjHand, type BjRound, type Outcome } from "../blackjack/blackjack";
import type { Card } from "../engine/cards";
import { countryCode } from "../players/names";
import { CardView } from "./CardView";
import { plateStyle } from "./profiles";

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
  /** Settled one seat at a time (the reveal of the hand in the dark): pay or sweep now, whatever the others do. */
  readonly settle?: boolean;
  /** In the spotlight (being revealed). */
  readonly spotlight?: boolean;
}

/** The poker table's deal: one card every 150 ms, each taking 450 ms to land. */
const DEAL_STEP = 150;
const DEAL_LAND = 450;
/** Settling: from third base round to first, this far apart. */
const SETTLE_STEP = 260;
const SETTLE_START = 450;
/** How long the payout and the chips' trip back take, all told, for a seat. */
const SETTLE_TAKES = 1500;

/**
 * Seat positions round the arc, as shares of the felt (seat 0, first base, is
 * on the dealer's left: your right). The felt is the bottom half of an
 * ellipse whose centre is the middle of its top edge; r is the share of the
 * way out to the rail.
 */
const angle = (seat: number) => ((23 + (134 * seat) / (SEATS - 1)) * Math.PI) / 180;
const at = (seat: number, r: number) => ({ x: 50 + 50 * r * Math.cos(angle(seat)), y: 100 * r * Math.sin(angle(seat)) });
const R = { cards: 0.6, circle: 0.86 };
/** Each plate sits this far below its betting circle. */
const PLATE_BELOW = 60;
const SHOE = { x: 86, y: 8 };
const DEALER = { x: 50, y: 15 };
const TRAY = { x: 50, y: 3 };

export const OUTCOME_TEXT: Record<Outcome, string> = { blackjack: "Blackjack!", charlie: "5-card Charlie", win: "Win", push: "Push", lose: "Lose", bust: "Bust", surrender: "Surrender" };
export const totalText = (cards: BjHand["cards"]) => {
  if (isBlackjack(cards)) return "BJ";
  const { total, soft } = handValue(cards);
  return soft && total < 21 ? `${total - 10}/${total}` : String(total);
};
export const money = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-US")}`;
const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;

/** The draw for who acts first: a card each, highest (suits break ties: spades, hearts, diamonds, clubs) wins. */
export interface FirstDraw {
  readonly cards: readonly (Card | null)[];
  readonly winner: number;
}
const SUIT_ORDER = { c: 0, d: 1, h: 2, s: 3 } as const;
const drawValue = (c: Card) => c.rank * 4 + SUIT_ORDER[c.suit];
/** Cards for a draw that `winner` wins (who acts first is settled already; the draw shows it). */
export function drawForFirst(seated: readonly number[], winner: number, rng: () => number): FirstDraw {
  const deck: Card[] = [];
  for (const suit of ["c", "d", "h", "s"] as const) for (let rank = 2; rank <= 14; rank++) deck.push({ rank, suit } as Card);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j]!, deck[i]!];
  }
  const picked = deck.slice(0, seated.length).sort((a, b) => drawValue(b) - drawValue(a));
  const others = seated.filter((x) => x !== winner);
  const cards: (Card | null)[] = new Array(SEATS).fill(null);
  cards[winner] = picked[0]!;
  others.forEach((seat, i) => (cards[seat] = picked[i + 1]!));
  return { cards, winner };
}
/** How long the draw is on show: the cards dealt round, then a moment on the winner. */
export const drawMs = (players: number) => players * 250 + DEAL_LAND + 2200;

/** How long the opening deal takes on screen (two cards each and two for the dealer, then the last one landing). */
export const dealMs = (round: BjRound) => (round.order.length + 1) * 2 * DEAL_STEP - DEAL_STEP + DEAL_LAND + 150;
/** How long the chips take to be settled once the dealer is done. */
export const settleMs = (round: BjRound) => SETTLE_START + (round.order.length - 1) * SETTLE_STEP + SETTLE_TAKES;

/** A doubled card goes face down; they're turned over one at a time once the dealer is done, from third base round. */
const FLIP_MS = 1300;
const FLIP_FIRST_MS = 900;
const posFor = (seat: number, heroSeat: number) => (heroSeat >= 0 ? (seat - heroSeat + 3 + SEATS * 2) % SEATS : seat);
/** The doubled hands, in the order they're turned over. */
export function doubledOrder(round: BjRound, heroSeat: number): { seat: number; hand: number }[] {
  return [...round.order]
    .sort((a, b) => posFor(b, heroSeat) - posFor(a, heroSeat))
    .flatMap((seat) => round.seats[seat]!.hands.flatMap((h, hand) => (h.doubled ? [{ seat, hand }] : [])));
}
/** The doubled cards turned over so far, once the dealer is done (all at once when `skip`), and whether that's all of them. */
export function useDoubleFlips(round: BjRound | null, dealerDone: boolean, skip: boolean, heroSeat: number, pace: (ms: number) => number = (x) => x) {
  const [state, setState] = useState<{ round: BjRound | null; n: number }>({ round: null, n: 0 });
  const n = state.round === round ? state.n : 0;
  const total = round ? doubledOrder(round, heroSeat).length : 0;
  useEffect(() => {
    if (!round || !dealerDone || skip || n >= total) return;
    const t = window.setTimeout(() => setState({ round, n: n + 1 }), pace(n === 0 ? FLIP_FIRST_MS : FLIP_MS));
    return () => window.clearTimeout(t);
  }, [round, dealerDone, skip, n, total]); // eslint-disable-line react-hooks/exhaustive-deps
  return { flipped: skip ? Infinity : n, done: dealerDone && (skip || n >= total) };
}

/** True once the opening deal of `key`'s round has landed (nothing acts until then). */
export function useDealt(round: BjRound | null, key: string | number): boolean {
  const [dealt, setDealt] = useState<string | number | null>(null);
  const has = !!round;
  useEffect(() => {
    if (!round) return;
    const t = window.setTimeout(() => setDealt(key), dealMs(round));
    return () => window.clearTimeout(t);
  }, [key, has]); // eslint-disable-line react-hooks/exhaustive-deps
  return !round || dealt === key;
}

/** A poker chip's colour for a bet this size. */
const chipColor = (a: number) => (a >= 1000 ? "yellow" : a >= 500 ? "blue" : a >= 100 ? "black" : a >= 25 ? "green" : "red");
function Chip({ amount, label }: { amount: number; label: string }) {
  return (
    <>
      <span className={`chip chip-${chipColor(amount)} bj-chip`} data-value={label} />
      <span className="amount-tag bj-amount">{label}</span>
    </>
  );
}

/** The top bar, as at the poker table: the series and event, what's on, and the buttons. */
export function BjTopBar({ event, info, buttons }: { event: string; info: ReactNode; buttons: readonly { icon: string; text: string; onClick: () => void; title?: string; menu?: boolean }[] }) {
  return (
    <header className="top-bar">
      <div className="top-title">
        <h1>McCade's Series of Poker</h1>
        <span className="event-name">{event}</span>
      </div>
      <div className="tournament-info">
        {info}
        <div className="top-buttons">
          {buttons.map((b) => (
            <button key={b.text} className={`test-toggle leaderboard-button${b.menu ? " menu-return" : ""}`} onClick={b.onClick} title={b.title}>
              <span className="top-icon" aria-hidden="true">{b.icon}</span>
              <span className="top-text">{b.text}</span>
              <span className="top-short" aria-hidden="true">{b.text}</span>
            </button>
          ))}
        </div>
      </div>
    </header>
  );
}

export function BjFelt({
  seats,
  round,
  dealKey,
  dealt,
  dealerShown,
  dealerDone,
  button,
  cardsLeft,
  discards,
  label,
  arc = "Blackjack pays 3 to 2",
  amount,
  heroSeat,
  onSeat,
  draw,
  flipped = Infinity,
}: {
  seats: readonly (FeltSeat | null)[];
  round: BjRound | null;
  /** Changes with every deal (the cards of a new round fly in afresh). */
  dealKey: string | number;
  /** The opening deal has landed. */
  dealt: boolean;
  /** Dealer cards turned over so far, once the round is over (the hole card is the 2nd). */
  dealerShown: number;
  dealerDone: boolean;
  /** The seat that acts first this round. */
  button: number | null;
  cardsLeft: number;
  discards: number;
  /** What table this is, printed on the felt ("Quick Game", "Table 455"). */
  label: string;
  arc?: string;
  /** How a bet reads ("$10", "1,500"). */
  amount: (n: number) => string;
  /** Your seat: the table turns so you're always in the middle. */
  heroSeat: number;
  /** A plate clicked: that player's card. */
  onSeat?: (seat: number) => void;
  /** The draw for who acts first, on show before the first hand. */
  draw?: FirstDraw | null;
  /** Doubled cards turned over so far (see `useDoubleFlips`). */
  flipped?: number;
}) {
  // Where each seat sits on screen: the table turned so you're in the middle (position 3).
  const posOf = (seat: number) => posFor(seat, heroSeat);
  const flipOrder = round ? doubledOrder(round, heroSeat) : [];
  const faceDown = (seat: number, hand: number) => {
    const k = flipOrder.findIndex((f) => f.seat === seat && f.hand === hand);
    return k >= 0 && k >= flipped;
  };
  // The felt's size in pixels, for the cards' and chips' flights.
  const felt = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1000, h: 600 });
  useLayoutEffect(() => {
    const el = felt.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const px = (from: { x: number; y: number }, to: { x: number; y: number }) => ({ "--dx": `${((from.x - to.x) / 100) * size.w}px`, "--dy": `${((from.y - to.y) / 100) * size.h}px` });

  const holeUp = !!round && round.phase === "done" && dealerShown >= 2;
  const dealerCards = round ? round.dealer.slice(0, round.phase === "done" ? Math.max(2, dealerShown) : 2) : [];
  const dealerTotal = round && holeUp ? handValue(dealerCards).total : null;
  const n = round ? round.order.length : 0;
  // The opening deal: one card to each player in turn, one to the dealer, then round again.
  const dealDelay = (seat: number | "dealer", card: number) => (dealt ? 0 : (card * (n + 1) + (seat === "dealer" ? n : round!.order.indexOf(seat))) * DEAL_STEP);
  // Settling goes from third base (the dealer's right) round to first.
  const settleOrder = round ? [...round.order].sort((a, b) => posOf(b) - posOf(a)) : [];
  const drawOrder = draw ? draw.cards.flatMap((c, seat) => (c ? [seat] : [])).sort((a, b) => posOf(a) - posOf(b)) : [];
  const dealerLine = !round
    ? "Waiting for bets"
    : dealerTotal === null
      ? `Shows ${totalText(dealerCards.slice(0, 1))}`
      : isBlackjack(round.dealer) && dealerShown >= 2
        ? "Blackjack"
        : dealerTotal > 21
          ? `Bust (${dealerTotal})`
          : String(dealerTotal);

  return (
    <div className="bj-felt" ref={felt}>
      <div className="bj-felt-inner" />
      <svg className="bj-arc" viewBox="0 0 1000 600" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          {/* Arcs round the dealer, as far out as the text sits (shares of the way to the rail). */}
          {[0.275, 0.375].map((r, i) => {
            const a = (162 * Math.PI) / 180;
            const b = (18 * Math.PI) / 180;
            return <path key={i} id={`bj-arc-${i}`} d={`M ${500 + 500 * r * Math.cos(a)} ${600 * r * Math.sin(a)} A ${500 * r} ${600 * r} 0 0 0 ${500 + 500 * r * Math.cos(b)} ${600 * r * Math.sin(b)}`} />;
          })}
        </defs>
        <text className="bj-arc-small">
          <textPath href="#bj-arc-0" startOffset="50%" textAnchor="middle">Stands on all 17s · Insurance pays 2 to 1</textPath>
        </text>
        <text className="bj-arc-big">
          <textPath href="#bj-arc-1" startOffset="50%" textAnchor="middle">{arc}</textPath>
        </text>
      </svg>
      <div className="felt-table bj-label">{label}</div>
      <div className="bj-shoe" title={`${cardsLeft} cards left in the deck`}>
        <CardView small />
        <span>{cardsLeft} left{round?.shuffled ? " · shuffled" : ""}</span>
      </div>
      <div className="bj-discards" title="Discards">{discards > 0 && <CardView small />}</div>

      {/* The dealer, on the flat edge: a plate like the players', the cards below it. */}
      <div className="bj-dealer-plate plate" style={{ left: `${TRAY.x}%` }}>
        <div className="plate-name">
          <span className="plate-name-text">Dealer</span>
        </div>
        <div className="plate-action">{dealerLine}</div>
      </div>
      <div className="bj-cards bj-dealer-cards" style={{ left: `${DEALER.x}%`, top: `${DEALER.y}%` }}>
        {dealerCards.map((card, i) => (
          // The hole card stays face down until the dealer turns it over.
          <CardView key={`${dealKey}-d${i}`} card={i === 0 || holeUp ? card : undefined} small className="bj-fly" style={{ ...px(SHOE, DEALER), "--deal-delay": `${i < 2 ? dealDelay("dealer", i) : 0}ms` } as CSSProperties} />
        ))}
      </div>

      {seats.map((s, seat) => {
        const pc = at(posOf(seat), R.cards);
        const pb = at(posOf(seat), R.circle);
        if (!s) return <div key={seat} className="bj-spot-empty" style={{ left: `${pb.x}%`, top: `${pb.y}%` }} />;
        const mine = round?.seats[seat];
        const acting = (!s.hidden && round?.turn?.seat === seat && dealt) || !!s.spotlight;
        const doneHere = s.settle ?? dealerDone;
        const bet = mine ? mine.hands.reduce((x, h) => x + h.bet, 0) : null;
        // Settling, once the dealer is done: paid and back to the plate, or swept to the dealer.
        const net = mine && doneHere ? netOf(round!, seat) : null;
        const settle = net === null ? null : net > 0 ? "win" : net === 0 ? "push" : "lose";
        const settleVars = {
          "--settle-delay": `${s.settle !== undefined ? 250 : SETTLE_START + settleOrder.indexOf(seat) * SETTLE_STEP}ms`,
          "--px": "0px",
          "--py": `${PLATE_BELOW}px`,
          "--sx": `${((TRAY.x - pb.x) / 100) * size.w}px`,
          "--sy": `${((TRAY.y + 10 - pb.y) / 100) * size.h}px`,
        } as CSSProperties;
        const dealerBj = !!round && round.phase === "done" && isBlackjack(round.dealer);
        // What the dealer pays out on the winning hands.
        const won = mine ? mine.hands.reduce((x, h) => x + Math.max(0, (h.paid ?? 0) - h.bet), 0) : 0;
        return (
          <div key={seat} className={`bj-seat${s.hero ? " bj-hero" : ""}${acting ? " seat-active" : ""}${s.spotlight ? " bj-spotlight" : ""}${s.out ? " seat-out" : ""}`}>
            <div className="bj-hands" style={{ left: `${pc.x}%`, top: `${pc.y}%` }}>
              {!round && draw?.cards[seat] && (
                <div className={`bj-hand bj-draw${draw.winner === seat ? " bj-draw-win" : ""}`} style={{ "--win-delay": `${drawOrder.length * 250 + 450}ms` } as CSSProperties}>
                  <div className="bj-cards">
                    <CardView key={`draw-${dealKey}`} card={draw.cards[seat]!} small={!s.hero} className="bj-fly" style={{ ...px(SHOE, pc), "--deal-delay": `${drawOrder.indexOf(seat) * 250}ms` } as CSSProperties} />
                  </div>
                  {draw.winner === seat && <div className="bj-total bj-draw-tag">Acts first</div>}
                </div>
              )}
              {mine?.hands.map((h, k) => (
                <div key={k} className={`bj-hand${!s.hidden && acting && round!.turn?.hand === k && round!.phase === "playing" ? " on" : ""}${!s.hidden && h.outcome && doneHere && ["lose", "bust", "surrender"].includes(h.outcome) ? " lost" : ""}`}>
                  <div className="bj-cards">
                    {h.cards.map((c, i) => (
                      <CardView
                        key={`${dealKey}-${c.rank}${c.suit}`}
                        // A doubled card lies face down until it's turned over.
                        card={s.hidden || (h.doubled && i === 2 && faceDown(seat, k)) ? undefined : c}
                        small={!s.hero}
                        className={`bj-fly${h.doubled && i === 2 ? " bj-sideways" : ""}`}
                        style={{ ...px(SHOE, pc), "--deal-delay": `${k === 0 && i < 2 && mine.hands.length === 1 ? dealDelay(seat, i) : 0}ms` } as CSSProperties}
                      />
                    ))}
                  </div>
                  {dealt && (
                    <div className={`bj-total${!s.hidden && !(h.doubled && faceDown(seat, k)) && handValue(h.cards).total > 21 ? " bust" : ""}`}>
                      {s.hidden
                        ? "?"
                        : h.doubled && faceDown(seat, k)
                          ? `${isBlackjack(h.cards.slice(0, 2)) ? "11" : totalText(h.cards.slice(0, 2))} + ? · 2x`
                          : `${totalText(h.cards)}${h.doubled ? " · 2x" : ""}`}
                    </div>
                  )}
                </div>
              ))}
            </div>
            <div className="bj-circle" style={{ left: `${pb.x}%`, top: `${pb.y}%` }}>
              {mine && s.hidden ? (
                <div className="bj-bet">
                  <span className="chip chip-gray bj-chip" />
                  <span className="amount-tag bj-amount">?</span>
                </div>
              ) : bet !== null ? (
                <>
                  <div key={`${dealKey}-bet`} className={`bj-bet${settle ? ` settle-${settle}` : ""}`} style={settleVars}>
                    <Chip amount={bet} label={amount(bet)} />
                  </div>
                  {settle === "win" && won > 0 && (
                    <div key={`${dealKey}-paid`} className="bj-bet bj-payout" style={settleVars}>
                      <Chip amount={won} label={amount(won)} />
                    </div>
                  )}
                  {mine!.insurance > 0 && (
                    <div key={`${dealKey}-ins`} className={`bj-bet bj-ins${settle ? (dealerBj ? " settle-push" : " settle-lose") : ""}`} style={settleVars} title="Insurance">
                      <Chip amount={mine!.insurance} label={amount(mine!.insurance)} />
                    </div>
                  )}
                </>
              ) : (
                s.chip !== null && (
                  <div key={`${dealKey}-pre`} className="bj-bet bet-placed">
                    {s.chip === "?" ? (
                      <>
                        <span className="chip chip-gray bj-chip" />
                        <span className="amount-tag bj-amount">?</span>
                      </>
                    ) : (
                      <Chip amount={Number(s.chip)} label={amount(Number(s.chip))} />
                    )}
                  </div>
                )
              )}
              {button === seat && (
                <span className="button-disc bj-first" title="Bets and acts first this hand">
                  1st
                </span>
              )}
            </div>
            <div className="bj-plate-at" style={{ left: `${pb.x}%`, top: `calc(${pb.y}% + ${PLATE_BELOW}px)` }}>
              <div
                className={`plate${s.hero ? " plate-hero" : ""}${onSeat ? " plate-clickable" : ""}`}
                onClick={onSeat ? () => onSeat(seat) : undefined}
                style={(s.hero ? plateStyle({ primary: s.colors.main, secondary: s.colors.accent }) : { "--main": s.colors.main, "--accent": s.colors.accent }) as CSSProperties}
                title={s.title}
              >
                <div className="plate-name">
                  {s.rank !== undefined && <span className={`bj-rank${s.rank <= 3 ? " in" : ""}`}>{ordinal(s.rank)}</span>}
                  <span className="plate-name-text">{s.name}</span>
                  <span className={`fi fi-${countryCode(s.country)} flag`} />
                </div>
                <div className={`plate-action${s.tone ? ` bj-${s.tone}` : ""}`}>{s.line}</div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

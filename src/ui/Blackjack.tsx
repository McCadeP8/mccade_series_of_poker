/**
 * Blackjack (Quick Game): a half-moon table, the dealer across the top, up to
 * seven players round the arc. Like Quick Game's poker, everyone sits with 100
 * bets every hand and bets exactly one; the result goes into your Blackjack
 * stats. The computer players play the book, slipping now and then on the
 * close calls (more often the less accurate they are).
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  botInsurance,
  botMove,
  bookMove,
  deal,
  decideInsurance,
  handValue,
  insuranceMax,
  isBlackjack,
  isCloseCall,
  legalMoves,
  netOf,
  newShoe,
  play,
  SEATS,
  shoeAfter,
  situationOf,
  type BjAction,
  type BjHand,
  type BjRound,
  type Outcome,
  type Shoe,
} from "../blackjack/blackjack";
import { recordOf, saveRecord, type BjDecision } from "../blackjack/stats";
import { createRng, randomSeed } from "../engine/rng";
import type { Player } from "../players/createPlayer";
import { countryCode } from "../players/names";
import { BjFelt, money } from "./BjFelt";
import { Rules } from "./Rules";
import { BlackjackStats } from "./BlackjackStats";

/** One bet, in chips; everyone sits with 100 of them every hand. */
export const UNIT = 10;
export const STACK = 100 * UNIT;

export interface BlackjackSetup {
  /** Players at the table, you included: 1 to 7. */
  readonly players: number;
  /** A table colour (App's TABLE_COLORS), or null for a random one. */
  readonly tableColor: string | null;
}

interface Sitter {
  readonly name: string;
  readonly country: string;
  readonly hero: boolean;
  /** How often this player slips on a close call (0 for you: you make your own). */
  readonly mistakes: number;
  readonly colors: { readonly main: string; readonly accent: string };
}

/** Where players sit as the table fills: you in the middle, then out from you. */
const FILL = [3, 2, 4, 1, 5, 0, 6];
const COLORS = ["blue", "green", "red", "purple", "yellow", "white", "black"];
const MOVE_NAME: Record<BjAction, string> = { hit: "Hit", stand: "Stand", double: "Double", split: "Split", surrender: "Surrender" };
const KEYS: Record<string, BjAction> = { h: "hit", s: "stand", d: "double", p: "split", r: "surrender" };


export function Blackjack({
  hero,
  pool,
  setup,
  profileId,
  onQuit,
}: {
  hero: { readonly name: string; readonly country: string; readonly colors: { readonly main: string; readonly accent: string } };
  pool: readonly Player[] | null;
  setup: BlackjackSetup;
  profileId: string;
  onQuit: () => void;
}) {
  const color = useMemo(() => setup.tableColor ?? COLORS[Math.floor(Math.random() * COLORS.length)]!, [setup.tableColor]);
  // Who sits where: you in the middle, the computer players round you, from the player pool.
  const sitters = useMemo(() => {
    const out: (Sitter | null)[] = new Array(SEATS).fill(null);
    const picks = (pool ?? []).slice().sort(() => Math.random() - 0.5);
    FILL.slice(0, Math.max(1, Math.min(SEATS, setup.players))).forEach((seat, i) => {
      if (i === 0) {
        out[seat] = { name: hero.name, country: hero.country, hero: true, mistakes: 0, colors: hero.colors };
        return;
      }
      const p = picks[i];
      const accuracy = p ? p.skills.accuracy / 100 : Math.random();
      out[seat] = {
        name: p ? `${p.firstName} ${p.lastName}` : `Player ${i}`,
        country: p?.country ?? "United States",
        hero: false,
        // A sharp player slips on about one close call in twelve, a loose one on nearly half.
        mistakes: 0.08 + (1 - accuracy) * 0.38,
        colors: p?.colors ?? { main: "#3f86e0", accent: "#6fa6ee" },
      };
    });
    return out;
  }, [pool, setup.players, hero]);
  const heroSeat = sitters.findIndex((s) => s?.hero);
  const occupied = sitters.flatMap((s, i) => (s ? [i] : []));

  const rng = useRef(createRng(randomSeed()));
  const [shoe, setShoe] = useState<Shoe>(() => newShoe(randomSeed()));
  const [round, setRound] = useState<BjRound | null>(null);
  const [button, setButton] = useState(occupied[0]!);
  /** Your decisions this round (for the stats). */
  const moves = useRef<BjDecision[]>([]);
  const insOffered = useRef(false);
  /** The dealer's cards on show while the dealer plays them out, one at a time. */
  const [dealerShown, setDealerShown] = useState(2);
  const [hint, setHint] = useState(() => localStorage.getItem("mcsop.bjHint") === "1");
  const [rulesOpen, setRulesOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [session, setSession] = useState({ rounds: 0, net: 0 });
  const recorded = useRef<BjRound | null>(null);
  /** The finished round whose dealer cards are being turned over. */
  const revealed = useRef<BjRound | null>(null);

  const dealerDone = !!round && round.phase === "done" && revealed.current === round && dealerShown >= round.dealer.length;

  const dealRound = () => {
    // Everyone sits with 100 bets and bets one: the button moves one player on each round.
    const next = round ? occupied[(occupied.indexOf(button) + 1) % occupied.length]! : button;
    const base = round ? shoeAfter(round) : shoe;
    const bets = sitters.map((s) => (s ? UNIT : null));
    const chips = sitters.map((s) => (s ? STACK : 0));
    moves.current = [];
    recorded.current = null;
    const r = deal(base, bets, chips, next);
    insOffered.current = r.phase === "insurance" || r.dealer[0]!.rank === 14;
    setButton(next);
    setShoe(base);
    setRound(r);
  };

  // The computer players act in turn, at a human pace.
  useEffect(() => {
    if (!round || !round.turn || round.turn.seat === heroSeat) return;
    const who = sitters[round.turn.seat]!;
    const timer = window.setTimeout(
      () => {
        if (round.phase === "insurance") setRound(decideInsurance(round, botInsurance(round.seats[round.turn!.seat]!.hands[0]!.cards, who.mistakes, rng.current)));
        else {
          const h = round.seats[round.turn!.seat]!.hands[round.turn!.hand]!;
          setRound(play(round, botMove(h.cards, round.dealer[0]!, legalMoves(round), who.mistakes, rng.current)));
        }
      },
      round.phase === "insurance" ? 450 : 650 + rng.current() * 500,
    );
    return () => window.clearTimeout(timer);
  }, [round, heroSeat, sitters]);

  // The round is over: the dealer turns the hole card over, then draws one card at a time.
  useEffect(() => {
    if (round?.phase === "done" && revealed.current !== round) {
      revealed.current = round;
      setDealerShown(1);
    }
  }, [round]);
  useEffect(() => {
    if (!round || round.phase !== "done" || dealerShown >= round.dealer.length) return;
    const timer = window.setTimeout(() => setDealerShown((n) => n + 1), dealerShown < 2 ? 500 : 750);
    return () => window.clearTimeout(timer);
  }, [round, dealerShown]);

  // Your round goes into the stats once the dealer is done.
  useEffect(() => {
    if (!round || !dealerDone || recorded.current === round || !round.seats[heroSeat]) return;
    recorded.current = round;
    saveRecord(profileId, recordOf(round, heroSeat, UNIT, moves.current, insOffered.current));
    setSession((s) => ({ rounds: s.rounds + 1, net: s.net + netOf(round, heroSeat) / UNIT }));
  }, [round, dealerDone, heroSeat, profileId]);

  const heroTurn = !!round && round.turn?.seat === heroSeat;
  const heroMoves = heroTurn && round!.phase === "playing" ? legalMoves(round!) : [];
  const heroHand = heroTurn && round!.phase === "playing" ? round!.seats[heroSeat]!.hands[round!.turn!.hand]! : null;
  const book = heroHand ? bookMove(heroHand.cards, round!.dealer[0]!, heroMoves) : null;

  const heroPlay = (m: BjAction) => {
    if (!round || !heroHand || !heroMoves.includes(m)) return;
    const up = round.dealer[0]!;
    const b = bookMove(heroHand.cards, up, heroMoves);
    moves.current.push({ k: situationOf(heroHand.cards, up), m, b, ...(isCloseCall(heroHand.cards, up, b) ? { close: 1 as const } : {}) });
    setRound(play(round, m));
  };
  const heroInsurance = (take: boolean) => {
    if (!round || !heroTurn || round.phase !== "insurance") return;
    setRound(decideInsurance(round, take));
  };

  // Keyboard: H S D P R to play; I or N for insurance; Space or Enter deals the next round.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (rulesOpen || statsOpen || e.target instanceof HTMLInputElement) return;
      const k = e.key.toLowerCase();
      if (round?.phase === "insurance" && heroTurn) {
        if (k === "i" || k === "y") heroInsurance(true);
        if (k === "n") heroInsurance(false);
        return;
      }
      if (KEYS[k] && heroMoves.includes(KEYS[k]!)) heroPlay(KEYS[k]!);
      else if ((k === " " || k === "enter") && (!round || dealerDone)) {
        e.preventDefault();
        dealRound();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const cardsLeft = round ? round.deck.length : shoe.deck.length;

  return (
    <div className={`bj-room table-theme-${color}`}>
      <header className="bj-top">
        <div>
          <h1>McCade's Series of Poker</h1>
          <span className="event-name">Quick Game · Blackjack</span>
        </div>
        <div className="bj-top-info">
          <span>100 bets every hand · one bet ({money(UNIT)}) a hand</span>
          <span className={session.net >= 0 ? "bj-up" : "bj-down"}>
            This sitting: {session.rounds} {session.rounds === 1 ? "round" : "rounds"}, {session.net > 0 ? "+" : ""}
            {session.net} {Math.abs(session.net) === 1 ? "bet" : "bets"}
          </span>
          <button className="top-button" onClick={() => setStatsOpen(true)}>Stats</button>
          <button className="top-button" onClick={() => setRulesOpen(true)}>Rules</button>
          <button className="top-button" onClick={onQuit}>Menu</button>
        </div>
      </header>

      <main className="bj-main">
        <BjFelt
          seats={sitters.map((x, seat) => {
            if (!x) return null;
            const net = round && dealerDone ? netOf(round, seat) : null;
            return { ...x, line: net === null ? money(STACK) : `${net > 0 ? "+" : ""}${money(net)}`, tone: net === null || net === 0 ? undefined : net > 0 ? "up" : "down", chip: round ? null : UNIT };
          })}
          round={round}
          dealerShown={dealerShown}
          dealerDone={dealerDone}
          button={button}
          cardsLeft={cardsLeft}
          discards={round ? round.discards.length : shoe.discards.length}
        />
      </main>

      <footer className="bj-controls">
        {heroTurn && round!.phase === "insurance" ? (
          <>
            <span className="bj-ask">{isBlackjack(round!.seats[heroSeat]!.hands[0]!.cards) ? "You have blackjack. Even money?" : `The dealer shows an ace. Insurance (${money(insuranceMax(round!, heroSeat))})?`}</span>
            <button className="btn btn-call" onClick={() => heroInsurance(true)}>{isBlackjack(round!.seats[heroSeat]!.hands[0]!.cards) ? "Even money" : "Insurance"} (I)</button>
            <button className="btn btn-fold" onClick={() => heroInsurance(false)}>No (N)</button>
          </>
        ) : heroMoves.length > 0 ? (
          <>
            {(["hit", "stand", "double", "split", "surrender"] as const).map((m) => (
              <button key={m} className={`btn bj-move bj-${m}${hint && book === m ? " bj-book" : ""}`} disabled={!heroMoves.includes(m)} onClick={() => heroPlay(m)}>
                {MOVE_NAME[m]} <kbd>{Object.keys(KEYS).find((k) => KEYS[k] === m)!.toUpperCase()}</kbd>
              </button>
            ))}
          </>
        ) : !round || dealerDone ? (
          <button className="btn btn-call bj-deal-button" onClick={dealRound} autoFocus>
            {round ? "Next round" : "Deal"} <kbd>Space</kbd>
          </button>
        ) : (
          <span className="bj-ask">{round.turn ? `${sitters[round.turn.seat]!.name} is playing…` : "The dealer plays…"}</span>
        )}
        <label className="bj-hint-toggle">
          <input
            type="checkbox"
            checked={hint}
            onChange={(e) => {
              setHint(e.target.checked);
              localStorage.setItem("mcsop.bjHint", e.target.checked ? "1" : "0");
            }}
          />
          Show the book play
        </label>
      </footer>

      {rulesOpen && <Rules start="blackjack" here={["blackjack"]} onClose={() => setRulesOpen(false)} />}
      {statsOpen && (
        <div className="card-backdrop" onClick={() => setStatsOpen(false)}>
          <div className="bj-stats-modal" onClick={(e) => e.stopPropagation()}>
            <BlackjackStats profileId={profileId} name={hero.name} onClose={() => setStatsOpen(false)} />
          </div>
        </div>
      )}
    </div>
  );
}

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
import { BjFelt, BjTopBar, drawForFirst, drawMs, money, OUTCOME_TEXT, totalText, useDealt, useDoubleFlips } from "./BjFelt";
import { BjPlayerCard } from "./BjPlayerCard";
import { addRound, NO_STATS, type SeatStats } from "../blackjack/seatStats";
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
  /** The pool player (absent for you). */
  readonly player?: Player;
}

/** Where players sit as the table fills: you in the middle, then out from you. */
const FILL = [3, 2, 4, 1, 5, 0, 6];
const COLORS = ["blue", "green", "red", "purple", "yellow", "white", "black"];
/** Each computer player's choice, and each of the dealer's cards, takes about a second. */
const THINK_MS = [850, 1250] as const;
/** The dealer takes their time: a pause before turning the hole card over, then each card drawn. */
const DEALER_FLIP_MS = 1800;
const DEALER_MS = 1500;
/** A blackjack's choices: take it, or double it as an 11. */
const NATURAL_NAME: Partial<Record<BjAction, string>> = { stand: "Take 3 to 2", double: "Double as 11" };
const MOVE_NAME: Record<BjAction, string> = { hit: "Hit", stand: "Stand", double: "Double", split: "Split", surrender: "Surrender" };
const KEYS: Record<string, BjAction> = { h: "hit", s: "stand", d: "double", p: "split", r: "surrender" };


export function Blackjack({
  hero,
  pool,
  setup,
  profileId,
  notesKey,
  onQuit,
}: {
  /** Where your notes on players are kept. */
  notesKey: string;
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
        player: p,
      };
    });
    return out;
  }, [pool, setup.players, hero]);
  const heroSeat = sitters.findIndex((s) => s?.hero);
  const occupied = sitters.flatMap((s, i) => (s ? [i] : []));

  const rng = useRef(createRng(randomSeed()));
  const [shoe, setShoe] = useState<Shoe>(() => newShoe(randomSeed()));
  const [round, setRound] = useState<BjRound | null>(null);
  // Who acts first is drawn for when you sit down: a card each, highest goes first.
  const [button, setButton] = useState(() => occupied[Math.floor(Math.random() * occupied.length)]!);
  const firstDraw = useMemo(() => drawForFirst(occupied, button, Math.random), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [drawing, setDrawing] = useState(true);
  useEffect(() => {
    const t = window.setTimeout(() => setDrawing(false), drawMs(occupied.length));
    return () => window.clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  /** Every seat's results this sitting (for the player cards). */
  const [seatStats, setSeatStats] = useState<SeatStats[]>(() => sitters.map(() => NO_STATS));
  const [carded, setCarded] = useState<number | null>(null);
  /** Your decisions this round (for the stats). */
  const moves = useRef<BjDecision[]>([]);
  const insOffered = useRef(false);
  /** The dealer's cards on show while the dealer plays them out, one at a time. */
  const [dealerShown, setDealerShown] = useState(2);
  const [hint, setHint] = useState(() => localStorage.getItem("mcsop.bjHint") === "1");
  const [rulesOpen, setRulesOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [session, setSession] = useState({ rounds: 0, net: 0 });
  /** The rounds played this sitting, latest first. */
  const [log, setLog] = useState<{ n: number; dealer: string; hands: string; net: number }[]>([]);
  const [dealNo, setDealNo] = useState(0);
  const dealt = useDealt(round, dealNo);
  const recorded = useRef<BjRound | null>(null);
  /** The finished round whose dealer cards are being turned over. */
  const revealed = useRef<BjRound | null>(null);

  const dealerFinished = !!round && round.phase === "done" && revealed.current === round && dealerShown >= round.dealer.length;
  // Then the doubled cards are turned over, one at a time, before anyone is paid.
  const { flipped, done: flipsDone } = useDoubleFlips(round, dealerFinished, false, heroSeat);
  const dealerDone = dealerFinished && flipsDone;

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
    setDealNo((k) => k + 1);
    setRound(r);
  };

  // The computer players act in turn, about a second each, once the cards are out.
  useEffect(() => {
    if (!round || !round.turn || round.turn.seat === heroSeat || !dealt) return;
    const who = sitters[round.turn.seat]!;
    const timer = window.setTimeout(
      () => {
        if (round.phase === "insurance") setRound(decideInsurance(round, botInsurance(round.seats[round.turn!.seat]!.hands[0]!.cards, who.mistakes, rng.current)));
        else {
          const h = round.seats[round.turn!.seat]!.hands[round.turn!.hand]!;
          setRound(play(round, botMove(h.cards, round.dealer[0]!, legalMoves(round), who.mistakes, rng.current)));
        }
      },
      THINK_MS[0] + rng.current() * (THINK_MS[1] - THINK_MS[0]),
    );
    return () => window.clearTimeout(timer);
  }, [round, heroSeat, sitters, dealt]);

  // The round is over: the dealer turns the hole card over, then draws one card at a time.
  useEffect(() => {
    if (round?.phase === "done" && dealt && revealed.current !== round) {
      revealed.current = round;
      setDealerShown(1);
    }
  }, [round, dealt]);
  useEffect(() => {
    if (!round || round.phase !== "done" || revealed.current !== round || dealerShown >= round.dealer.length) return;
    const timer = window.setTimeout(() => setDealerShown((n) => n + 1), dealerShown < 2 ? DEALER_FLIP_MS : DEALER_MS);
    return () => window.clearTimeout(timer);
  }, [round, dealerShown, dealt]);

  // Your round goes into the stats once the dealer is done.
  useEffect(() => {
    if (!round || !dealerDone || recorded.current === round || !round.seats[heroSeat]) return;
    recorded.current = round;
    setSeatStats((xs) => xs.map((x, seat) => addRound(x, round, seat)));
    saveRecord(profileId, recordOf(round, heroSeat, UNIT, moves.current, insOffered.current));
    setSession((s) => ({ rounds: s.rounds + 1, net: s.net + netOf(round, heroSeat) / UNIT }));
    const d = handValue(round.dealer).total;
    setLog((l) => [
      {
        n: (l[0]?.n ?? 0) + 1,
        dealer: isBlackjack(round.dealer) ? "blackjack" : d > 21 ? `bust (${d})` : String(d),
        hands: round.seats[heroSeat]!.hands.map((h) => `${totalText(h.cards)} ${h.outcome ? OUTCOME_TEXT[h.outcome].toLowerCase() : ""}`.trim()).join(", "),
        net: netOf(round, heroSeat),
      },
      ...l,
    ].slice(0, 200));
  }, [round, dealerDone, heroSeat, profileId]);

  const heroTurn = !!round && dealt && round.turn?.seat === heroSeat;
  const heroMoves = heroTurn && round!.phase === "playing" ? legalMoves(round!) : [];
  const heroHand = heroTurn && round!.phase === "playing" ? round!.seats[heroSeat]!.hands[round!.turn!.hand]! : null;
  const natural = !!heroHand && !heroHand.split && isBlackjack(heroHand.cards);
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
      else if ((k === " " || k === "enter") && ((!round && !drawing) || dealerDone)) {
        e.preventDefault();
        dealRound();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const cardsLeft = round ? round.deck.length : shoe.deck.length;
  const status = !round
    ? drawing
      ? "Drawing for who acts first: a card each, highest goes first…"
      : `${button === heroSeat ? "You act" : `${sitters[button]!.name} acts`} first. Deal when you're ready.`
    : !dealt
      ? "Dealing…"
      : heroTurn
        ? round.phase === "insurance"
          ? isBlackjack(round.seats[heroSeat]!.hands[0]!.cards)
            ? "You have blackjack. Even money?"
            : `The dealer shows an ace. Insurance (${money(insuranceMax(round, heroSeat))})?`
          : natural
            ? "Blackjack! Take 3 to 2, or double down: the ace counts 1 and it's an 11 for one card."
            : `Your hand: ${totalText(heroHand!.cards)} against the dealer's ${totalText(round.dealer.slice(0, 1))}`
        : round.turn
          ? `${sitters[round.turn.seat]!.name} is ${round.phase === "insurance" ? "deciding on insurance" : "playing"}…`
          : !dealerFinished
            ? "The dealer plays…"
            : !dealerDone
              ? "Turning over the doubled cards…"
            : (() => {
                const net = round.seats[heroSeat] ? netOf(round, heroSeat) : 0;
                return net > 0 ? `You win ${money(net)}.` : net < 0 ? `You lose ${money(-net)}.` : "A push: your bet comes back.";
              })();

  return (
    <div className={`app bj-room table-theme-${color}`}>
      <BjTopBar
        event="Quick Game · Blackjack"
        info={
          <>
            <span className="info-main">One bet ({money(UNIT)}) a round · 100 bets every round</span>
            <span>Round {Math.max(1, dealNo)}</span>
            <span className="table-label">
              This sitting: {session.net > 0 ? "+" : ""}
              {session.net} {Math.abs(session.net) === 1 ? "bet" : "bets"}
            </span>
          </>
        }
        buttons={[
          { icon: "📊", text: "Stats", onClick: () => setStatsOpen(true) },
          { icon: "☰", text: "Menu", onClick: onQuit, menu: true, title: "Leave the table and go back to the menu" },
          { icon: "📖", text: "Rules", onClick: () => setRulesOpen(true), title: "How to play this game" },
        ]}
      />

      <main className="layout">
        <section className="table-area bj-area" aria-label="Blackjack table">
          <BjFelt
            seats={sitters.map((x, seat) => {
              if (!x) return null;
              const net = round && dealerDone ? netOf(round, seat) : null;
              return { ...x, line: net === null ? money(STACK) : `${net > 0 ? "+" : ""}${money(net)}`, tone: net === null || net === 0 ? undefined : net > 0 ? "up" : "down", chip: round ? null : UNIT };
            })}
            round={round}
            dealKey={dealNo}
            dealt={dealt}
            dealerShown={dealerShown}
            dealerDone={dealerDone}
            button={drawing && !round ? null : button}
            cardsLeft={cardsLeft}
            discards={round ? round.discards.length : shoe.discards.length}
            label="Quick Game"
            amount={money}
            heroSeat={heroSeat}
            onSeat={setCarded}
            draw={round ? null : firstDraw}
            flipped={flipped}
          />
          <div className="level-clock" aria-label="This round">
            <div className="level-clock-level">Blackjack</div>
            <div className="level-clock-time">Round {Math.max(1, dealNo)}</div>
            <div className="level-clock-blinds">{money(UNIT)} a round · 3 to 2</div>
            <div className="level-clock-next">
              This sitting: {session.net > 0 ? "+" : ""}
              {session.net} {Math.abs(session.net) === 1 ? "bet" : "bets"}
            </div>
          </div>
        </section>
        <aside className="log bj-log" aria-label="Round log">
          <h2>Round log</h2>
          <div className="log-lines">
            {log.length === 0 && <div className="log-line">Nothing yet: deal the first round.</div>}
            {log.map((x) => (
              <div key={x.n} className="log-line">
                <span>
                  <span className="log-heading">Round {x.n}</span>
                  <br />
                  You {x.hands} · dealer {x.dealer}
                </span>
                <b className={x.net > 0 ? "bj-up" : x.net < 0 ? "bj-down" : ""}>{x.net > 0 ? "+" : ""}{money(x.net)}</b>
              </div>
            ))}
          </div>
        </aside>
      </main>

      <footer className="bottom-bar bj-bar">
        <div className="status-block">
          <div className="status" role="status">{status}</div>
          <div className="pot-info">
            <span>
              Bet <strong>{money(UNIT)}</strong>
            </span>
            <span>
              Deck <strong>{cardsLeft} cards</strong>
            </span>
          </div>
        </div>
        <div className="action-bar">
          <div className="action-buttons">
            {heroTurn && round!.phase === "insurance" ? (
              <>
                <button className="btn btn-call" onClick={() => heroInsurance(true)}>
                  {isBlackjack(round!.seats[heroSeat]!.hands[0]!.cards) ? "Even money" : "Insurance"} <kbd>I</kbd>
                </button>
                <button className="btn btn-fold" onClick={() => heroInsurance(false)}>
                  No <kbd>N</kbd>
                </button>
              </>
            ) : heroMoves.length > 0 ? (
              (["hit", "stand", "double", "split", "surrender"] as const).map((m) => (
                <button key={m} className={`btn bj-move bj-${m}${hint && book === m ? " bj-book" : ""}`} disabled={!heroMoves.includes(m)} onClick={() => heroPlay(m)}>
                  {natural ? NATURAL_NAME[m] ?? MOVE_NAME[m] : MOVE_NAME[m]} <kbd>{Object.keys(KEYS).find((k) => KEYS[k] === m)!.toUpperCase()}</kbd>
                </button>
              ))
            ) : (!round && !drawing) || dealerDone ? (
              <button className="btn btn-call" onClick={dealRound} autoFocus>
                {round ? "Next round" : "Deal"} <kbd>Space</kbd>
              </button>
            ) : null}
          </div>
        </div>
        <div className="bj-toggles">
          <label className="bj-toggle">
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
        </div>
      </footer>

      {rulesOpen && <Rules start="blackjack" here={["blackjack"]} onClose={() => setRulesOpen(false)} />}
      {carded !== null && sitters[carded] && (
        <BjPlayerCard
          name={sitters[carded]!.name}
          country={sitters[carded]!.country}
          colors={sitters[carded]!.colors}
          player={sitters[carded]!.player}
          notesKey={notesKey}
          lines={
            sitters[carded]!.hero
              ? []
              : [
                  "Bets one unit a round, like everyone here.",
                  "Plays the book (basic strategy) for this game.",
                  `Gets about ${Math.round(sitters[carded]!.mistakes * 100)}% of the close calls wrong.`,
                ]
          }
          stats={seatStats[carded]!}
          scope="This sitting"
          amount={money}
          onClose={() => setCarded(null)}
        />
      )}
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

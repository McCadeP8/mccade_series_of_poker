/**
 * The Blackjack Tournament (Quick Tournament): you and 10,121 players from the
 * pool, ten rounds at tables of seven, 29 hands a round with the last played in
 * the dark. Your table is played here; the other tables are played out in the
 * background while you play yours. Saved after every hand, so you can leave and
 * come back.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { bookMove, insuranceMax, isBlackjack, legalMoves, netOf, play, decideInsurance, type BjAction, type BjRound } from "../blackjack/blackjack";
import {
  activeSeats,
  afterHand,
  betCap,
  betView,
  bettingOrder,
  BJT_ROUNDS,
  botStep,
  chooseBet,
  dealHand,
  drawFieldIds,
  ENTRY,
  entrantsOf,
  FIELD,
  FINAL_PRIZE,
  finishOf,
  finishTable,
  HANDS,
  isOver,
  isSecret,
  LAST_ROUND,
  loadFinishes,
  loadSave,
  LOSER_PRIZE,
  losersIn,
  mix,
  newTable,
  PAID,
  placesOf,
  prizeFor,
  PRIZE_POOL,
  resultOf,
  roundOf,
  saveFinish,
  seatTables,
  settleTable,
  tiebreakAfter,
  tiebreakTables,
  type TieNeed,
  simulateTable,
  standings,
  styleNote,
  tableSeed,
  whoGoesOn,
  writeSave,
  type BjtSave,
  type Entrant,
  type TableResult,
  type TableState,
} from "../blackjack/tournament";
import { createRng, randomSeed } from "../engine/rng";
import type { Player } from "../players/createPlayer";
import { countryCode } from "../players/names";
import { BjFelt, money, type FeltSeat } from "./BjFelt";
import { Rules } from "./Rules";

const MOVE_NAME: Record<BjAction, string> = { hit: "Hit", stand: "Stand", double: "Double", split: "Split", surrender: "Surrender" };
const KEYS: Record<string, BjAction> = { h: "hit", s: "stand", d: "double", p: "split", r: "surrender" };
const COLORS = ["blue", "green", "red", "purple", "yellow", "white", "black"];
const chipsText = (n: number) => n.toLocaleString("en-US");
const ordinal = (n: number) => `${n.toLocaleString("en-US")}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;
/** Tables played out per slice of background work (a few milliseconds each). */
const CHUNK = 6;

type Hero = { readonly name: string; readonly country: string; readonly colors: { readonly main: string; readonly accent: string } };

/** The round being played now (1 to 10), or 11 once the tournament is over. */
const roundNow = (s: BjtSave) => s.results.length + 1;

/**
 * Plays the other tables of a round in slices, off the main work, so the page
 * stays smooth. `skip` is your table (played at the table instead).
 */
function useFieldRound(save: BjtSave | null, entrants: Entrant[] | null, active: boolean) {
  const round = save ? roundNow(save) : 0;
  const key = save && round <= LAST_ROUND ? `${save.seed}.${round}` : "";
  const players = save && round <= LAST_ROUND ? save.players[round - 1] : undefined;
  const tables = useMemo(() => (save && players ? seatTables(players, round, save.seed) : []), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const heroTable = tables.findIndex((t) => t.includes(0));
  const results = useRef<{ key: string; list: (TableResult | null)[] }>({ key: "", list: [] });
  const [progress, setProgress] = useState({ key: "", n: 0 });
  const done = progress.key === key ? progress.n : 0;
  if (results.current.key !== key) results.current = { key, list: tables.map(() => null) };
  useEffect(() => {
    if (!save || !entrants || !active || !key) return;
    let cancelled = false;
    let next = 0;
    const step = () => {
      if (cancelled) return;
      const list = results.current.list;
      let n = 0;
      while (next < tables.length && n < CHUNK) {
        if (next !== heroTable && !list[next]) {
          list[next] = simulateTable(entrants, round, tables[next]!, tableSeed(save.seed, round, next));
          n++;
        }
        next++;
      }
      setProgress({ key, n: list.filter(Boolean).length });
      if (next < tables.length) window.setTimeout(step, 0);
    };
    step();
    return () => {
      cancelled = true;
    };
  }, [key, entrants, active]); // eslint-disable-line react-hooks/exhaustive-deps
  const others = tables.length - (heroTable >= 0 ? 1 : 0);
  return { round, tables, heroTable, results: results.current.list, done: Math.min(done, others), others };
}

export function BlackjackTournament({ hero, pool, profileId, onQuit }: { hero: Hero; pool: readonly Player[] | null; profileId: string; onQuit: () => void }) {
  const [save, setSaveState] = useState<BjtSave | null>(() => loadSave(profileId));
  const setSave = (s: BjtSave | null) => {
    writeSave(profileId, s);
    setSaveState(s);
  };
  const [started, setStarted] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [structureOpen, setStructureOpen] = useState(false);
  const color = useMemo(() => COLORS[Math.floor(Math.random() * COLORS.length)]!, []);
  const entrants = useMemo(() => (save && pool ? entrantsOf(pool, save.fieldIds, hero) : null), [save?.seed, pool]); // eslint-disable-line react-hooks/exhaustive-deps
  const playing = !!save && started && !!save.table && !save.out && !isOver(save.table);
  const field = useFieldRound(save, entrants, !!save && started && roundNow(save) <= LAST_ROUND && !save.out);
  /** Playing out the rounds after you're out (or the field after your round), with progress. */
  const [finishing, setFinishing] = useState<{ round: number; done: number; total: number } | null>(null);

  const enter = () => {
    if (!pool) return;
    const seed = randomSeed();
    const players = Array.from({ length: FIELD }, (_, i) => i);
    const fresh: BjtSave = { v: 1, seed, started: Date.now(), fieldIds: drawFieldIds(pool.map((p) => p.id), seed), players: [players], results: [], wildcards: [], table: null, out: null };
    setSave(sitDown(fresh));
    setStarted(true);
  };

  /** Your seat for the round: the round's tables, and yours played here. */
  function sitDown(s: BjtSave): BjtSave {
    const round = roundNow(s);
    const tables = seatTables(s.players[round - 1]!, round, s.seed);
    const k = tables.findIndex((t) => t.includes(0));
    return { ...s, table: newTable(round, tables[k]!, tableSeed(s.seed, round, k)) };
  }

  /** A sudden-death hand you're in: sit down at its table. */
  const startTie = (s: BjtSave, need: TieNeed): BjtSave => ({ ...s, tiebreak: { need, table: tiebreakTables(need.ids, need.chips, roundNow(s), need.key)[0]! } });

  /**
   * Your table is done: once the field's tables are, the round is settled
   * (ties by sudden death, who goes on, your finish), or you're sat down for a
   * sudden-death hand you're in.
   */
  const settleRound = (s: BjtSave, heroRaw: TableResult, list: readonly (TableResult | null)[], heroTable: number): BjtSave => {
    const round = roundNow(s);
    const ctx = { entrants: entrants!, round, seed: s.seed, played: s.played ?? {} };
    const mine = settleTable(heroRaw, ctx);
    if ("need" in mine) return startTie(s, mine.need);
    const results = list.map((r, i) => (i === heroTable ? mine.result : r!));
    if (round === LAST_ROUND) {
      const place = results[0]!.ranking.indexOf(0) + 1;
      return { ...s, results: [...s.results, results], wildcards: [...s.wildcards, []], table: null, tiebreak: null, out: { round, place } };
    }
    const goes = whoGoesOn(round, results, ctx);
    if ("need" in goes) return startTie(s, goes.need);
    const { next, wildcards, wildTie } = goes;
    return {
      ...s,
      results: [...s.results, results],
      wildcards: [...s.wildcards, wildcards],
      wildTies: [...(s.wildTies ?? s.results.map(() => null)), wildTie ?? null],
      players: [...s.players, next],
      table: null,
      tiebreak: null,
      out: next.includes(0) ? null : { round },
    };
  };

  // Your table is over and the field's tables are done: settle the round.
  const roundOver = !!save?.table && isOver(save.table);
  const fieldReady = field.done >= field.others;
  useEffect(() => {
    if (!save?.table || !roundOver || !fieldReady || !entrants || save.tiebreak) return;
    const settled = settleRound(save, resultOf(save.table), field.results, field.heroTable);
    if (settled.out) recordFinish(settled);
    setSave(settled);
  }, [roundOver, fieldReady, save]); // eslint-disable-line react-hooks/exhaustive-deps

  function recordFinish(s: BjtSave) {
    const out = s.out!;
    const winner = s.results.length === LAST_ROUND && entrants ? entrants[s.results[LAST_ROUND - 1]![0]!.ranking[0]!]!.name : "";
    saveFinish(profileId, { t: s.started, round: out.round, place: out.place, prize: prizeFor(out.round, out.place), winner });
  }

  /** Plays every round left with computer players (you're out), in slices with progress. */
  const playOut = () => {
    if (!save || !entrants) return;
    let s = save;
    let round = roundNow(s);
    let tables = seatTables(s.players[round - 1]!, round, s.seed);
    let list: TableResult[] = [];
    const step = () => {
      const end = Math.min(tables.length, list.length + CHUNK * 3);
      for (let k = list.length; k < end; k++) list.push(simulateTable(entrants, round, tables[k]!, tableSeed(s.seed, round, k)));
      setFinishing({ round, done: list.length, total: tables.length });
      if (list.length === tables.length) {
        if (round === LAST_ROUND) {
          s = { ...s, results: [...s.results, list], wildcards: [...s.wildcards, []] };
          recordFinish(s);
          setSave(s);
          setFinishing(null);
          return;
        }
        const goes = whoGoesOn(round, list, { entrants, round, seed: s.seed, played: {} });
        if ("need" in goes) throw new Error("You're out: no sudden death needs you");
        const { next, wildcards } = goes;
        s = { ...s, results: [...s.results, list], wildcards: [...s.wildcards, wildcards], players: [...s.players, next] };
        round++;
        tables = seatTables(next, round, s.seed);
        list = [];
      }
      window.setTimeout(step, 0);
    };
    setFinishing({ round, done: 0, total: tables.length });
    window.setTimeout(step, 0);
  };

  const leave = () => {
    if (save?.results.length === LAST_ROUND) setSave(null);
    onQuit();
  };

  const header = (
    <header className="bj-top">
      <div>
        <h1>McCade's Series of Poker</h1>
        <span className="event-name">Quick Tournament · Blackjack Tournament</span>
      </div>
      <div className="bj-top-info">
        {save && roundNow(save) <= LAST_ROUND && <span>Round {roundNow(save)} of {LAST_ROUND}</span>}
        <button className="top-button" onClick={() => setStructureOpen(true)}>Structure</button>
        <button className="top-button" onClick={() => setRulesOpen(true)}>Rules</button>
        <button className="top-button" onClick={leave}>Menu</button>
      </div>
    </header>
  );
  const overlays = (
    <>
      {rulesOpen && <Rules start="blackjack" here={["blackjack"]} onClose={() => setRulesOpen(false)} />}
      {structureOpen && (
        <div className="card-backdrop" onClick={() => setStructureOpen(false)}>
          <div className="bjt-modal" onClick={(e) => e.stopPropagation()}>
            <Structure />
            <button className="menu-back" onClick={() => setStructureOpen(false)}>Close</button>
          </div>
        </div>
      )}
    </>
  );

  if (!pool) return <div className="loading">Shuffling up and dealing…</div>;

  // The intro: enter, or pick up where you left off.
  if (!save || !started) {
    const finishes = loadFinishes(profileId);
    return (
      <div className={`bj-room table-theme-${color}`}>
        {header}
        <main className="bjt-page">
          <div className="bjt-intro">
            <h2>Blackjack Tournament</h2>
            <p className="bjt-lede">
              {money(ENTRY)} entry · {FIELD.toLocaleString("en-US")} players · ten rounds at tables of seven · {money(PRIZE_POOL)} in prizes, {PAID.toLocaleString("en-US")} paid
            </p>
            <ul className="bjt-points">
              <li>Every round is {HANDS} hands with fresh chips. The 1st button moves a seat every hand, so everyone bets first four times in the first 28.</li>
              <li>Bets go down in order from the button, and each hand is played out in the same order. You see every bet before yours.</li>
              <li>Hand {HANDS} is played in the dark: nobody sees anyone else's bet or cards until the dealer is done.</li>
              <li>The top three at each table go on (or the last three with chips), plus a few wildcards: the 4th places with the most chips. Level in chips? A sudden-death hand with blind bets decides it.</li>
              <li>No max bet: bet any multiple of the minimum, up to everything you have.</li>
              <li>Knocked out from round 3 on? You're paid. The final table plays for {money(FINAL_PRIZE[0])}.</li>
            </ul>
            {save && !save.out && save.results.length < LAST_ROUND ? (
              <>
                <button className="menu-big-button" onClick={() => setStarted(true)} autoFocus>
                  {save.table ? `Back to round ${roundNow(save)}, hand ${Math.min(save.table.hand, HANDS)}` : `On to round ${roundNow(save)}`}
                </button>
                <button
                  className="menu-back"
                  onClick={() => {
                    if (!window.confirm("Give up this tournament and enter a new one?")) return;
                    enter();
                  }}
                >
                  Enter a new one instead ({money(ENTRY)})
                </button>
              </>
            ) : save ? (
              <button className="menu-big-button" onClick={() => setStarted(true)} autoFocus>
                See your last tournament
              </button>
            ) : (
              <button className="menu-big-button" onClick={enter} autoFocus>
                Enter · {money(ENTRY)}
              </button>
            )}
            {save && (save.out || save.results.length === LAST_ROUND) && (
              <button className="menu-back" onClick={enter}>
                Enter a new one · {money(ENTRY)}
              </button>
            )}
            {finishes.length > 0 && (
              <div className="bjt-history">
                <h3>Your tournaments</h3>
                <div className="bjt-history-sum">
                  {finishes.length} entered · {finishes.filter((f) => f.prize > 0).length} cashed · {money(finishes.reduce((n, f) => n + f.prize, 0) - finishes.length * ENTRY)} net · best:{" "}
                  {finishText(finishes.reduce((b, f) => (rankValue(f) > rankValue(b) ? f : b)))}
                </div>
              </div>
            )}
            <Structure />
          </div>
        </main>
        {overlays}
      </div>
    );
  }

  // The tournament is over (for you, and played to the end): the results.
  if (save.results.length === LAST_ROUND && entrants) {
    return (
      <div className={`bj-room table-theme-${color}`}>
        {header}
        <main className="bjt-page">
          <Results save={save} entrants={entrants} onDone={leave} onAgain={enter} />
        </main>
        {overlays}
      </div>
    );
  }

  // A sudden-death hand you're in.
  if (save.tiebreak && entrants) {
    const { need, table: tieTable } = save.tiebreak;
    return (
      <div className={`bj-room table-theme-${color}`}>
        {header}
        <HandPlay
          key={`tie.${need.key}`}
          table={tieTable}
          entrants={entrants}
          tie={need}
          field={{ done: field.done, others: field.others, tableNo: field.heroTable + 1, tables: field.tables.length }}
          onDone={(played) =>
            setSave({ ...save, tiebreak: null, played: { ...(save.played ?? {}), [need.key]: tiebreakAfter(need, roundNow(save), entrants, played) } })
          }
        />
        {overlays}
      </div>
    );
  }

  // Between rounds: how your table went, who's going on.
  if (!playing && entrants) {
    const lastRound = save.results.length;
    const heroTableIdx = lastRound ? seatTables(save.players[lastRound - 1]!, lastRound, save.seed).findIndex((t) => t.includes(0)) : -1;
    const mine = lastRound ? save.results[lastRound - 1]![heroTableIdx]! : null;
    const waiting = !!save.table && isOver(save.table);
    return (
      <div className={`bj-room table-theme-${color}`}>
        {header}
        <main className="bjt-page">
          <div className="bjt-between">
            {waiting ? (
              <>
                <h2>Round {roundNow(save)}: your table is done</h2>
                <p>
                  The other tables are finishing: {field.done.toLocaleString("en-US")} of {field.others.toLocaleString("en-US")}.
                </p>
                <Progress done={field.done} total={field.others} />
                <TableStandings result={resultOf(save.table!)} entrants={entrants} wildcards={[]} round={roundNow(save)} />
              </>
            ) : finishing ? (
              <>
                <h2>Playing out round {finishing.round}</h2>
                <Progress done={finishing.done} total={finishing.total} />
                <p>{finishing.done.toLocaleString("en-US")} of {finishing.total.toLocaleString("en-US")} tables</p>
              </>
            ) : mine ? (
              <RoundEnd save={save} round={lastRound} mine={mine} entrants={entrants} onNext={() => setSave(sitDown(save))} onPlayOut={playOut} onLeave={leave} />
            ) : (
              <button className="menu-big-button" onClick={() => setSave(sitDown(save))}>
                Sit down for round {roundNow(save)}
              </button>
            )}
          </div>
        </main>
        {overlays}
      </div>
    );
  }

  if (!entrants || !save.table) return <div className="loading">Shuffling up and dealing…</div>;
  const table = save.table;
  return (
    <div className={`bj-room table-theme-${color}`}>
      {header}
      <HandPlay
        key={`${table.round}.${table.hand}`}
        table={table}
        entrants={entrants}
        field={{ done: field.done, others: field.others, tableNo: field.heroTable + 1, tables: field.tables.length }}
        onDone={(next) => setSave({ ...save, table: next })}
      />
      {overlays}
    </div>
  );
}

// ------------------------------------------------------------------ one hand at your table

function HandPlay({
  table,
  entrants,
  field,
  tie,
  onDone,
}: {
  table: TableState;
  entrants: readonly Entrant[];
  field: { done: number; others: number; tableNo: number; tables: number };
  /** A sudden-death hand: what it's for. */
  tie?: TieNeed;
  onDone: (next: TableState) => void;
}) {
  const cfg = roundOf(table);
  const heroSeat = table.ids.indexOf(0);
  const heroIn = heroSeat >= 0 && table.outOn[heroSeat] === 0;
  const secret = isSecret(table);
  const styles = table.ids.map((id) => (id === null ? null : entrants[id]!.style));
  const order = useMemo(() => bettingOrder(table), [table]);
  const rng = useRef(createRng(mix(randomSeed(), table.hand)));
  const [fast, setFast] = useState(() => localStorage.getItem("mcsop.bjtFast") === "1");
  const pace = (ms: number) => (fast || !heroIn ? ms / 3 : ms);
  const [bets, setBets] = useState<(number | null)[]>(() => table.ids.map(() => null));
  const [betAt, setBetAt] = useState(0);
  const [round, setRound] = useState<BjRound | null>(null);
  const [dealerShown, setDealerShown] = useState(2);
  const revealed = useRef<BjRound | null>(null);
  const [hint, setHint] = useState(() => localStorage.getItem("mcsop.bjHint") === "1");
  const cap = heroIn ? betCap(table.chips[heroSeat]!, cfg.min) : 0;
  const [heroBet, setHeroBet] = useState(() => {
    // Your last bet's size (as a share of the most allowed), but the minimum to start a round.
    const last = table.hand === 1 ? 0 : Number(localStorage.getItem("mcsop.bjtBet") ?? "0") / 10;
    return Math.max(cfg.min, Math.min(cap, Math.round((last * cfg.scale) / cfg.min) * cfg.min || cfg.min));
  });

  const bettingSeat = !round && betAt < order.length ? order[betAt]! : null;
  const dealerDone = !!round && round.phase === "done" && revealed.current === round && dealerShown >= round.dealer.length;

  // The computer players bet in turn.
  useEffect(() => {
    if (bettingSeat === null || bettingSeat === heroSeat) return;
    const timer = window.setTimeout(() => {
      const b = chooseBet(styles[bettingSeat]!, betView(table, bettingSeat, bets), rng.current);
      setBets((xs) => xs.map((x, i) => (i === bettingSeat ? b : x)));
      setBetAt((n) => n + 1);
    }, pace(secret ? 250 : 420));
    return () => window.clearTimeout(timer);
  }, [bettingSeat]); // eslint-disable-line react-hooks/exhaustive-deps

  // All bets down: deal.
  useEffect(() => {
    if (!round && betAt >= order.length) setRound(dealHand(table, bets));
  }, [betAt]); // eslint-disable-line react-hooks/exhaustive-deps

  // The computer players play in turn (quickly, in the dark, on the last hand).
  useEffect(() => {
    if (!round || !round.turn || round.turn.seat === heroSeat) return;
    const timer = window.setTimeout(() => setRound(botStep(table, round, styles[round.turn!.seat]!, rng.current)), pace(secret ? 160 : round.phase === "insurance" ? 400 : 600 + rng.current() * 400));
    return () => window.clearTimeout(timer);
  }, [round]); // eslint-disable-line react-hooks/exhaustive-deps

  // The dealer turns the hole card over and draws, a card at a time.
  useEffect(() => {
    if (round?.phase === "done" && revealed.current !== round) {
      revealed.current = round;
      setDealerShown(1);
    }
  }, [round]);
  useEffect(() => {
    if (!round || round.phase !== "done" || revealed.current !== round || dealerShown >= round.dealer.length) return;
    const timer = window.setTimeout(() => setDealerShown((n) => n + 1), pace(dealerShown < 2 ? 500 : 700));
    return () => window.clearTimeout(timer);
  }, [round, dealerShown]); // eslint-disable-line react-hooks/exhaustive-deps

  // The hand's over: on to the next after a moment.
  const next = () => round && onDone(afterHand(table, round));
  useEffect(() => {
    // The hand in the dark waits for you, so the reveal can be taken in (unless you're out and watching).
    if (!dealerDone || (secret && heroIn)) return;
    const timer = window.setTimeout(next, pace(1900));
    return () => window.clearTimeout(timer);
  }, [dealerDone]); // eslint-disable-line react-hooks/exhaustive-deps

  const placeBet = (amount: number) => {
    if (bettingSeat !== heroSeat) return;
    const b = Math.max(cfg.min, Math.min(cap, Math.round(amount / cfg.min) * cfg.min));
    localStorage.setItem("mcsop.bjtBet", String(Math.round((b / cfg.scale) * 10)));
    setBets((xs) => xs.map((x, i) => (i === heroSeat ? b : x)));
    setBetAt((n) => n + 1);
  };

  const heroTurn = !!round && round.turn?.seat === heroSeat;
  const heroMoves = heroTurn && round!.phase === "playing" ? legalMoves(round!) : [];
  const heroHand = heroTurn && round!.phase === "playing" ? round!.seats[heroSeat]!.hands[round!.turn!.hand]! : null;
  const book = heroHand ? bookMove(heroHand.cards, round!.dealer[0]!, heroMoves) : null;
  const heroPlay = (m: BjAction) => heroMoves.includes(m) && setRound(play(round!, m));
  const heroInsurance = (take: boolean) => heroTurn && round!.phase === "insurance" && setRound(decideInsurance(round!, take));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement && e.target.type !== "range") return;
      const k = e.key.toLowerCase();
      if (bettingSeat === heroSeat && (k === "enter" || k === " ")) {
        e.preventDefault();
        placeBet(heroBet);
      } else if (round?.phase === "insurance" && heroTurn) {
        if (k === "i" || k === "y") heroInsurance(true);
        if (k === "n") heroInsurance(false);
      } else if (KEYS[k] && heroMoves.includes(KEYS[k]!)) heroPlay(KEYS[k]!);
      else if (dealerDone && (k === " " || k === "enter")) {
        e.preventDefault();
        next();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Standings (chips before this hand's bets).
  const ranking = standings(table);
  const rankOf = (seat: number) => ranking.indexOf(seat) + 1;
  const seats: (FeltSeat | null)[] = table.ids.map((id, seat) => {
    if (id === null) return null;
    const e = entrants[id]!;
    const out = table.outOn[seat]! > 0;
    const hidden = secret && seat !== heroSeat && !dealerDone;
    const net = round && dealerDone && round.seats[seat] ? netOf(round, seat) : null;
    const behind = round && round.seats[seat] && !hidden ? round.chips[seat]! : table.chips[seat]! - (bets[seat] && !hidden ? bets[seat]! : 0);
    const chip = round ? null : bets[seat] ? (secret && seat !== heroSeat ? "?" : bets[seat]!) : null;
    return {
      name: e.name,
      country: e.country,
      hero: id === 0,
      colors: e.colors,
      line: out ? "Out" : net !== null ? `${chipsText(round!.chips[seat]!)} (${net > 0 ? "+" : ""}${chipsText(net)})` : chipsText(behind),
      tone: net === null || net === 0 ? undefined : net > 0 ? "up" : "down",
      chip,
      hidden,
      rank: out || tie ? undefined : rankOf(seat),
      out,
      title: e.style ? styleNote(e.style) : undefined,
    };
  });

  const status = !heroIn
    ? "You're out of this round: the table plays on."
    : bettingSeat !== null
      ? `${entrants[table.ids[bettingSeat]!]!.name} is betting…`
      : round && round.turn && secret
        ? "Everyone plays in the dark…"
        : round?.turn
          ? `${entrants[table.ids[round.turn.seat]!]!.name} is playing…`
          : round && !dealerDone
            ? "The dealer plays…"
            : "";

  return (
    <div className="bjt-layout">
      <main className="bj-main">
        <BjFelt seats={seats} round={round} dealerShown={dealerShown} dealerDone={dealerDone} button={table.button} cardsLeft={round ? round.deck.length : table.shoe.deck.length} discards={round ? round.discards.length : table.shoe.discards.length} arc={tie ? "SUDDEN DEATH · BLIND BETS" : secret ? "THE LAST HAND · IN THE DARK" : "BLACKJACK PAYS 3 TO 2"} />
        <footer className="bj-controls">
          {bettingSeat === heroSeat ? (
            <BetControls min={cfg.min} cap={cap} value={heroBet} onChange={setHeroBet} onBet={() => placeBet(heroBet)} secret={secret} />
          ) : heroTurn && round!.phase === "insurance" ? (
            <>
              <span className="bj-ask">{isBlackjack(round!.seats[heroSeat]!.hands[0]!.cards) ? "You have blackjack. Even money?" : `The dealer shows an ace. Insurance (${chipsText(insuranceMax(round!, heroSeat))})?`}</span>
              <button className="btn btn-call" onClick={() => heroInsurance(true)}>{isBlackjack(round!.seats[heroSeat]!.hands[0]!.cards) ? "Even money" : "Insurance"} (I)</button>
              <button className="btn btn-fold" onClick={() => heroInsurance(false)}>No (N)</button>
            </>
          ) : heroMoves.length > 0 ? (
            (["hit", "stand", "double", "split", "surrender"] as const).map((m) => (
              <button key={m} className={`btn bj-move bj-${m}${hint && book === m ? " bj-book" : ""}`} disabled={!heroMoves.includes(m)} onClick={() => heroPlay(m)}>
                {MOVE_NAME[m]} <kbd>{Object.keys(KEYS).find((k) => KEYS[k] === m)!.toUpperCase()}</kbd>
              </button>
            ))
          ) : dealerDone ? (
            <button className="btn btn-call bj-deal-button" onClick={next}>
              {tie ? "See who goes on" : table.hand >= HANDS ? "End of the round" : "Next hand"} <kbd>Space</kbd>
            </button>
          ) : (
            <span className="bj-ask">{status}</span>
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
            Book play
          </label>
          <label className="bj-hint-toggle">
            <input
              type="checkbox"
              checked={fast}
              onChange={(e) => {
                setFast(e.target.checked);
                localStorage.setItem("mcsop.bjtFast", e.target.checked ? "1" : "0");
              }}
            />
            Fast dealing
          </label>
        </footer>
      </main>

      <aside className="bjt-panel">
        {tie && (
          <div className="bjt-tie">
            <div className="bjt-tie-head">Sudden death {tieFor(tie, table.round)}</div>
            You're level with {tie.ids.length - 1 === 1 ? "another player" : `${tie.ids.length - 1} others`} on {chipsText(tie.chips)} chips. One hand: everyone starts from {chipsText(tie.chips)}, bets blind and plays in the dark. {table.round >= LAST_ROUND ? "Most chips after it takes the higher place" : tie.spots === 1 ? "Most chips after it goes on" : `The top ${tie.spots} after it go on`}; level again, you play again.
          </div>
        )}
        <div className="bjt-panel-head">
          <div className="bjt-round">
            Round {table.round} of {LAST_ROUND} · Table {field.tableNo.toLocaleString("en-US")} of {field.tables.toLocaleString("en-US")}
          </div>
          <div className={`bjt-hand${secret ? " secret" : ""}`}>
            {tie ? "Sudden-death hand" : secret ? `Hand ${HANDS} of ${HANDS}: in the dark` : `Hand ${table.hand} of ${HANDS}`}
            {!secret && !tie && HANDS - table.hand <= 5 && <span> · {HANDS - table.hand} before the last hand</span>}
          </div>
          <div className="bjt-limits">
            Bets {chipsText(cfg.min)} and up, no max · {table.round === LAST_ROUND ? "the final table" : `top ${placesOf(table)} go on`}
          </div>
        </div>
        <ol className="bjt-standings">
          {ranking.map((seat, i) => {
            const id = table.ids[seat]!;
            const e = entrants[id]!;
            const out = table.outOn[seat]! > 0;
            const cut = table.round < LAST_ROUND && i === placesOf(table) - 1;
            return (
              <li key={seat} className={`${id === 0 ? "me" : ""}${out ? " out" : ""}${cut ? " cut" : ""}`} title={e.style ? styleNote(e.style) : "You"}>
                <span className="bjt-place">{out ? "–" : i + 1}</span>
                <span className="bjt-who">
                  <span className={`fi fi-${countryCode(e.country)} flag`} /> {e.name}
                  {e.style && <span className="bjt-style">{e.style.label}</span>}
                </span>
                <span className="bjt-chips">{out ? `out (hand ${table.outOn[seat]})` : chipsText(table.chips[seat]!)}</span>
              </li>
            );
          })}
        </ol>
        {heroIn && !tie && table.round < LAST_ROUND && <CutLine table={table} heroSeat={heroSeat} />}
        {!tie && <div className="bjt-field">
          Other tables: {field.done.toLocaleString("en-US")} of {field.others.toLocaleString("en-US")} done
          <Progress done={field.done} total={field.others} />
          {roundOf(table).wildcards > 0 && <div className="bjt-wild">Wildcards this round: {roundOf(table).wildcards}, the 4th places with the most chips (level: sudden death)</div>}
        </div>}
        {!heroIn && (
          <button
            className="menu-big-button bjt-skip"
            onClick={() => onDone(finishTable(table, styles, createRng(mix(randomSeed(), 7))))}
          >
            Finish the round
          </button>
        )}
      </aside>
    </div>
  );
}

/** How far you are from the places that go on. */
function CutLine({ table, heroSeat }: { table: TableState; heroSeat: number }) {
  const mine = table.chips[heroSeat]!;
  const others = activeSeats(table)
    .filter((i) => i !== heroSeat)
    .map((i) => table.chips[i]!)
    .sort((a, b) => b - a);
  const places = placesOf(table);
  const cut = others[places - 1];
  if (cut === undefined) return <div className="bjt-cut up">You're through: only {places} or fewer left.</div>;
  if (table.hand === 1 && mine === cut) return <div className="bjt-cut up">Everyone starts with {chipsText(mine)}. Top {places} go on.</div>;
  if (mine > cut) return <div className="bjt-cut up">In the top {places}: {chipsText(mine - cut)} clear of {ordinal(places + 1)}.</div>;
  if (mine === cut) return <div className="bjt-cut down">Level with {ordinal(places)} place: a tie at the end goes to sudden death.</div>;
  return <div className="bjt-cut down">{chipsText(cut - mine)} behind {ordinal(places)} place.</div>;
}

function BetControls({ min, cap, value, onChange, onBet, secret }: { min: number; cap: number; value: number; onChange: (v: number) => void; onBet: () => void; secret: boolean }) {
  const v = Math.max(min, Math.min(cap, value));
  const steps = [min, min * 5, min * 10, min * 25].filter((s) => s <= cap);
  return (
    <div className="bjt-bet">
      <span className="bj-ask">{secret ? "Your bet, in the dark:" : "Your bet:"}</span>
      <button className="btn bjt-step" onClick={() => onChange(min)}>Min</button>
      {steps.map((s) => (
        <button key={s} className="btn bjt-step" onClick={() => onChange(Math.min(cap, v + s))}>
          +{chipsText(s)}
        </button>
      ))}
      <button className="btn bjt-step" onClick={() => onChange(Math.max(min, v - min))}>−{chipsText(min)}</button>
      <button className="btn bjt-step" onClick={() => onChange(cap)}>Max</button>
      <input type="range" min={min} max={cap} step={min} value={v} onChange={(e) => onChange(Number(e.target.value))} aria-label="Bet" />
      <button className="btn btn-call bjt-place-bet" onClick={onBet} autoFocus>
        Bet {chipsText(v)} <kbd>Enter</kbd>
      </button>
    </div>
  );
}

function Progress({ done, total }: { done: number; total: number }) {
  return (
    <div className="bjt-progress">
      <span style={{ width: `${total ? (done / total) * 100 : 100}%` }} />
    </div>
  );
}

function TableStandings({ result, entrants, wildcards, round }: { result: TableResult; entrants: readonly Entrant[]; wildcards: readonly number[]; round: number }) {
  return (
    <ol className="bjt-standings bjt-final">
      {result.ranking.map((id, i) => {
        const e = entrants[id]!;
        const on = round < LAST_ROUND && (i < 3 || wildcards.includes(id));
        return (
          <li key={id} className={`${id === 0 ? "me" : ""}${on ? " on" : ""}`}>
            <span className="bjt-place">{i + 1}</span>
            <span className="bjt-who">
              <span className={`fi fi-${countryCode(e.country)} flag`} /> {e.name}
            </span>
            <span className="bjt-chips">{chipsText(result.chips[i]!)}</span>
            <span className="bjt-tag">{round === LAST_ROUND ? money(FINAL_PRIZE[i]!) : i < 3 ? "Goes on" : wildcards.includes(id) ? "Wildcard" : ""}</span>
          </li>
        );
      })}
    </ol>
  );
}

function RoundEnd({ save, round, mine, entrants, onNext, onPlayOut, onLeave }: { save: BjtSave; round: number; mine: TableResult; entrants: readonly Entrant[]; onNext: () => void; onPlayOut: () => void; onLeave: () => void }) {
  const wild = save.wildcards[round - 1] ?? [];
  const place = mine.ranking.indexOf(0) + 1;
  const out = save.out;
  const cfgNext = BJT_ROUNDS[round];
  return (
    <>
      <h2>Round {round} is over</h2>
      {out ? (
        <p className="bjt-verdict down">
          You finished {ordinal(place)} at your table: out in round {round}
          {prizeFor(round) > 0 ? `, and paid ${money(prizeFor(round))}.` : ". Paid places start with round 3."}
        </p>
      ) : (
        <p className="bjt-verdict up">
          {wild.includes(0) ? `A wildcard! You finished 4th with ${chipsText(mine.chips[3]!)} chips, one of the best 4th places.` : `You finished ${ordinal(place)} at your table and go on.`} Round {round + 1}: {cfgNext!.players.toLocaleString("en-US")} players, {chipsText(cfgNext!.chips)} chips each, bets from {chipsText(cfgNext!.min)}, no max.
        </p>
      )}
      <TableStandings result={mine} entrants={entrants} wildcards={wild} round={round} />
      {(mine.ties ?? []).map((t, i) => (
        <p key={i} className="bjt-note">
          Sudden death at your table: {t.map((id) => entrants[id]!.name).join(", then ")}.
        </p>
      ))}
      {wild.length > 0 && (
        <p className="bjt-note">
          Wildcards: {wild.map((id) => entrants[id]!.name).join(", ")}.
          {save.wildTies?.[round - 1] ? ` Sudden death for the last one: ${save.wildTies[round - 1]!.map((id) => entrants[id]!.name).join(", then ")}.` : ""}
        </p>
      )}
      <div className="bjt-actions">
        {out ? (
          <>
            <button className="menu-big-button" onClick={onPlayOut} autoFocus>
              See how it ends
            </button>
            <button className="menu-back" onClick={onLeave}>Leave</button>
          </>
        ) : (
          <button className="menu-big-button" onClick={onNext} autoFocus>
            Sit down for round {round + 1}
          </button>
        )}
      </div>
    </>
  );
}

function Results({ save, entrants, onDone, onAgain }: { save: BjtSave; entrants: readonly Entrant[]; onDone: () => void; onAgain: () => void }) {
  const final = save.results[LAST_ROUND - 1]![0]!;
  const mine = finishOf(save, 0);
  const prize = mine ? prizeFor(mine.round, mine.place) : 0;
  return (
    <div className="bjt-between">
      <h2>{entrants[final.ranking[0]!]!.name} wins the Blackjack Tournament</h2>
      <p className={`bjt-verdict ${prize > 0 ? "up" : "down"}`}>
        {mine?.place ? `You finished ${ordinal(mine.place)} at the final table: ${money(prize)}.` : mine ? `You went out in round ${mine.round}${prize ? `: ${money(prize)}` : ""}.` : ""}
      </p>
      <h3>The final table</h3>
      <TableStandings result={final} entrants={entrants} wildcards={[]} round={LAST_ROUND} />
      <h3>Everyone paid</h3>
      <Payouts />
      <div className="bjt-actions">
        <button className="menu-big-button" onClick={onAgain}>
          Enter another · {money(ENTRY)}
        </button>
        <button className="menu-back" onClick={onDone}>Back to the menu</button>
      </div>
    </div>
  );
}

function Payouts() {
  return (
    <table className="viz-table bjt-table">
      <thead>
        <tr>
          <th>Finish</th>
          <th className="lb-num">Players</th>
          <th className="lb-num">Each</th>
          <th className="lb-num">In all</th>
        </tr>
      </thead>
      <tbody>
        {FINAL_PRIZE.map((p, i) => (
          <tr key={`f${i}`}>
            <td>{ordinal(i + 1)} at the final table</td>
            <td className="lb-num">1</td>
            <td className="lb-num">{money(p)}</td>
            <td className="lb-num">{money(p)}</td>
          </tr>
        ))}
        {BJT_ROUNDS.slice(0, LAST_ROUND - 1)
          .map((r) => r.round)
          .reverse()
          .filter((r) => LOSER_PRIZE[r - 1]! > 0)
          .map((r) => (
            <tr key={r}>
              <td>Out in round {r}</td>
              <td className="lb-num">{losersIn(r).toLocaleString("en-US")}</td>
              <td className="lb-num">{money(LOSER_PRIZE[r - 1]!)}</td>
              <td className="lb-num">{money(losersIn(r) * LOSER_PRIZE[r - 1]!)}</td>
            </tr>
          ))}
        <tr className="bjt-total">
          <td>Prize pool ({FIELD.toLocaleString("en-US")} × {money(ENTRY)} = {money(FIELD * ENTRY)} in entries)</td>
          <td className="lb-num">{PAID.toLocaleString("en-US")}</td>
          <td />
          <td className="lb-num">{money(PRIZE_POOL)}</td>
        </tr>
      </tbody>
    </table>
  );
}

function Structure(): ReactNode {
  return (
    <div className="bjt-structure">
      <h3>Structure</h3>
      <table className="viz-table bjt-table">
        <thead>
          <tr>
            <th>Round</th>
            <th className="lb-num">Tables</th>
            <th className="lb-num">Players</th>
            <th className="lb-num">Go on</th>
            <th className="lb-num">Wildcards</th>
            <th className="lb-num">Chips</th>
            <th className="lb-num">Min bet</th>
            <th className="lb-num">Out here, paid</th>
          </tr>
        </thead>
        <tbody>
          {BJT_ROUNDS.map((r) => (
            <tr key={r.round}>
              <td>{r.round === LAST_ROUND ? "10 · final table" : r.round}</td>
              <td className="lb-num">{r.tables.toLocaleString("en-US")}</td>
              <td className="lb-num">{r.players.toLocaleString("en-US")}</td>
              <td className="lb-num">{r.round === LAST_ROUND ? "–" : (r.tables * 3).toLocaleString("en-US")}</td>
              <td className="lb-num">{r.round === LAST_ROUND ? "–" : r.wildcards}</td>
              <td className="lb-num">{chipsText(r.chips)}</td>
              <td className="lb-num">
                {chipsText(r.min)} and up
              </td>
              <td className="lb-num">{r.round === LAST_ROUND ? `${money(FINAL_PRIZE[6])} to ${money(FINAL_PRIZE[0])}` : LOSER_PRIZE[r.round - 1] ? money(LOSER_PRIZE[r.round - 1]!) : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="bjt-note">
        {HANDS} hands a round ({LAST_ROUND * HANDS} to win it). Bets are any multiple of the round's minimum, up to all your chips: there's no max.
      </p>
      <h3>Payouts</h3>
      <Payouts />
    </div>
  );
}

/** What a sudden-death hand is for. */
const tieFor = (tie: TieNeed, round: number) =>
  tie.what === "wildcard" ? (tie.spots === 1 ? "for the last wildcard" : `for the last ${tie.spots} wildcards`) : round >= LAST_ROUND ? "for your place at the final table" : tie.spots >= 3 ? "for the top three" : tie.spots === 2 ? "for 2nd and 3rd place" : "for 3rd place";

const finishText = (f: { round: number; place?: number }) => (f.place ? `${ordinal(f.place)} at the final table` : `out in round ${f.round}`);
const rankValue = (f: { round: number; place?: number }) => f.round * 10 + (f.place ? 8 - f.place : 0);

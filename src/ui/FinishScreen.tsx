/**
 * Shown when the tournament is over for you (knocked out, or won): where you
 * finished, what you won, how your tournament went, and the final standings.
 */
import type { HandLog } from "../engine/handLog";
import { countryCode } from "../players/names";

export interface FinishStanding {
  tableSeat: number;
  name: string;
  country: string;
  /** null while still playing (you went out before the end). */
  place: number | null;
  prize: number;
  isHero: boolean;
}

export interface FinishStat {
  label: string;
  value: string;
  title?: string;
}

export function FinishScreen({
  place,
  playerCount,
  prize,
  buyIn,
  history,
  heroSeat,
  standings,
  stats,
  amount,
  units,
  ordinal,
  onViewHand,
  onNewGame,
  onClose,
  timedOut,
  onOpenPlayer,
  winningHand,
  bankrollLine,
  newGameLabel,
}: {
  place: number;
  playerCount: number;
  prize: number;
  buyIn: number;
  history: readonly HandLog[];
  heroSeat: number;
  standings: FinishStanding[];
  stats: FinishStat[];
  amount: (chips: number) => string;
  units: (n: number) => string;
  ordinal: (n: number) => string;
  onViewHand: (handNumber: number) => void;
  onNewGame: () => void;
  onClose: () => void;
  /** Your time bank ran out and you were blinded down. */
  timedOut?: boolean;
  /** Opens a player's card (skills and whole tournament). */
  onOpenPlayer?: (tableSeat: number) => void;
  /** The hand that won the tournament. */
  winningHand?: HandLog | null;
  /** Career mode: "+$41,200 → bankroll $66,200". */
  bankrollLine?: string;
  newGameLabel?: string;
}) {
  const mine = history.flatMap((log) => {
    const row = log.players.find((p) => p.tableSeat === heroSeat);
    return row ? [{ log, row }] : [];
  });
  const peak = mine.reduce((best, { row }) => Math.max(best, row.startingStack, row.finalStack), 0);
  const biggest = mine.reduce<{ hand: number; won: number } | null>(
    (best, { log, row }) => (row.won - row.committed > (best?.won ?? 0) ? { hand: log.hand.handNumber, won: row.won - row.committed } : best),
    null,
  );
  const handsWon = mine.filter(({ row }) => row.won > 0).length;
  // A knockout: someone was eliminated in a hand you won chips in.
  const knockouts = mine.filter(
    ({ log, row }) => row.won > 0 && log.players.some((p) => p.tableSeat !== heroSeat && p.finalStack === 0 && p.startingStack > 0),
  ).length;
  const bust = place > 1 ? mine.find(({ row }) => row.finalStack === 0 && row.startingStack > 0) : undefined;
  const bustedBy = bust
    ? [...bust.log.players].filter((p) => p.tableSeat !== heroSeat).sort((a, b) => b.won - a.won)[0]
    : undefined;
  const won = place === 1 && winningHand ? winningHand.players.find((p) => p.tableSeat === heroSeat) : undefined;
  const lastOut = place === 1 && winningHand ? winningHand.players.filter((p) => p.tableSeat !== heroSeat && p.finalStack === 0 && p.startingStack > 0) : [];
  const net = prize - buyIn;
  const headline = place === 1 ? "Champion!" : prize > 0 ? `${ordinal(place)} place, in the money` : `${ordinal(place)} place`;

  return (
    <div className="card-backdrop" onClick={onClose}>
      <div className="player-card finish" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Tournament result">
        <header className={`finish-head${place === 1 ? " finish-win" : prize > 0 ? " finish-itm" : ""}`}>
          <div className="finish-place">{ordinal(place)}</div>
          <div>
            <div className="player-card-name">{headline}</div>
            <div className="player-card-sub">
              of {playerCount} · {prize > 0 ? `won ${units(prize)}` : "no prize"} ·{" "}
              <span className={net >= 0 ? "finish-up" : "finish-down"}>
                {net >= 0 ? "+" : "−"}
                {units(Math.abs(net))}
              </span>{" "}
              net
            </div>
          </div>
          <button className="player-card-close" onClick={onClose} aria-label="Close">×</button>
        </header>
        <div className="player-card-body">
          {bankrollLine && <p className={`finish-bankroll${prize > 0 ? " finish-up" : ""}`}>{bankrollLine}</p>}
          {timedOut && <p className="finish-bust finish-down">You ran out of time and sat out, folding every hand.</p>}
          {won && winningHand && (
            <p className="finish-bust finish-up">
              Won on{" "}
              <button className="link-button" onClick={() => onViewHand(winningHand.hand.handNumber)}>
                hand {winningHand.hand.label ?? winningHand.hand.handNumber}
              </button>
              {lastOut.length > 0 && (
                <>
                  , knocking out {lastOut.map((p) => `${p.name}${p.holeCards ? ` (${p.holeCards})` : ""}`).join(" and ")}
                </>
              )}
              {won.holeCards && <>, holding {won.holeCards}</>}.
            </p>
          )}
          {bust && (
            <p className="finish-bust">
              Knocked out on{" "}
              <button className="link-button" onClick={() => onViewHand(bust.log.hand.handNumber)}>
                hand {bust.log.hand.label ?? bust.log.hand.handNumber}
              </button>
              {bustedBy && bustedBy.won > 0 && (
                <>
                  {" "}by {bustedBy.name}
                  {bustedBy.holeCards && <> ({bustedBy.holeCards})</>}
                </>
              )}
              {bust.row.holeCards && <>, holding {bust.row.holeCards}</>}.
            </p>
          )}
          <section>
            <h3>Your tournament</h3>
            <div className="finish-grid">
              <div><span>{mine.length}</span><small>Hands dealt</small></div>
              <div><span>{handsWon}</span><small>Hands won</small></div>
              <div><span>{knockouts}</span><small>Knockouts</small></div>
              <div><span>{amount(peak)}</span><small>Biggest stack</small></div>
              <div>
                {biggest ? (
                  <button className="link-button" onClick={() => onViewHand(biggest.hand)}>{amount(biggest.won)}</button>
                ) : (
                  <span>–</span>
                )}
                <small>Biggest pot won</small>
              </div>
            </div>
          </section>
          {stats.length > 0 && (
            <section>
              <h3>Your stats</h3>
              <div className="finish-grid">
                {stats.map((s) => (
                  <div key={s.label} title={s.title}><span>{s.value}</span><small>{s.label}</small></div>
                ))}
              </div>
            </section>
          )}
          <section>
            <h3>Final standings{onOpenPlayer && <small> · click a player for their skills and tournament</small>}</h3>
            <table className="lb-table">
              <tbody>
                {[...standings].sort((a, b) => (a.place ?? 0) - (b.place ?? 0)).map((s) => (
                  <tr
                    key={s.tableSeat}
                    className={`${s.isHero ? "lb-hero" : ""}${onOpenPlayer ? " lb-open" : ""}`}
                    onClick={onOpenPlayer ? () => onOpenPlayer(s.tableSeat) : undefined}
                    title={onOpenPlayer ? "See their skills and whole tournament" : undefined}
                  >
                    <td className="lb-rank">{s.place === null ? "In" : ordinal(s.place)}</td>
                    <td className="lb-name">{s.name} <span className={`fi fi-${countryCode(s.country)} flag`} /></td>
                    <td className="lb-num lb-prize">{s.place === null ? "still playing" : s.prize > 0 ? units(s.prize) : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
        <footer className="finish-foot">
          <button className="btn btn-call" onClick={onClose}>Look at the table</button>
          <button className="btn btn-raise" onClick={onNewGame}>{newGameLabel ?? "New game"}</button>
        </footer>
      </div>
    </div>
  );
}

/**
 * Analytics game by game, shared by User Stats and Career Mode's page. Every
 * game has its own: Hold'em its 169 starting hands on the 13 × 13 grid, Omaha,
 * Stud and the draw games their own starting-hand groups, each its own stats
 * (worked out from your hand records, one game at a time) and its own
 * situation filters. "All games" shows each game side by side.
 */
import { useMemo, type ReactNode } from "react";
import { holdemGrid, type HandGrid } from "../career/analytics";
import { baseGame, netBb, statGame, won, type HandRow, type StatGame } from "../career/handRows";
import { groupsOf, STAT_GAME_NAMES as GAME_NAMES } from "../career/studStarts";
import type { GameStats } from "../career/scouting";
import { emptyStats, StatTracker, trackFromLog, type BotStats } from "../bots/skillStats";
import { isStud } from "../engine/stud";
import { HandGridView, PlayStats, StudStartsView } from "./Career";
import { STATS } from "./PlayerCard";
import { Situations, Summary } from "./Situations";

const count = (n: number) => n.toLocaleString("en-US");
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "–");

/** The games your hands span, most played first. */
export function useGamesPlayed(rows: readonly HandRow[] | null): [StatGame, number][] {
  return useMemo(() => {
    const seen = new Map<StatGame, number>();
    for (const r of rows ?? []) seen.set(statGame(r), (seen.get(statGame(r)) ?? 0) + 1);
    return [...seen.entries()].sort((a, b) => b[1] - a[1]);
  }, [rows]);
}

/**
 * Your stats in each game, counted from your hand records (each hand replayed
 * from its log, as a tracking program would). Hands stored without a log can't
 * be counted and are left out.
 */
export function heroStatsByGame(rows: readonly HandRow[]): Map<StatGame, BotStats> {
  const trackers = new Map<StatGame, StatTracker>();
  for (const row of rows) {
    const log = row.log;
    const you = log?.players.find((p) => p.isHero) ?? log?.players.find((p) => p.holeCards === row.cards);
    if (!log || !you) continue;
    const game = statGame(row);
    let t = trackers.get(game);
    if (!t) trackers.set(game, (t = new StatTracker()));
    try {
      trackFromLog(t, log, (seat) => (seat === you.tableSeat ? "you" : seat));
    } catch {
      // A log that no longer replays (an older format): skipped.
    }
  }
  return new Map([...trackers].map(([g, t]) => [g, t.stats.get("you") ?? emptyStats()]));
}

/** The stats the scouting report reads: one game, or every game (Hold'em when nothing was logged). */
export function scoutingGames(byGame: Map<StatGame, BotStats>, game: StatGame | null, fallback: BotStats): GameStats[] {
  if (game) return byGame.has(game) ? [{ game, stats: byGame.get(game)! }] : [];
  const list = [...byGame].filter(([, s]) => s.hands > 0).map(([g, stats]) => ({ game: g, stats }));
  return list.length ? list : fallback.hands ? [{ game: "holdem", stats: fallback }] : [];
}

/** The game picker: All games, then each game you've played. */
export function GameTabs({ games, game, onGame }: { games: readonly [StatGame, number][]; game: StatGame | null; onGame: (g: StatGame | null) => void }) {
  if (games.length < 2) return null;
  return (
    <div className="career-scope career-games" role="radiogroup" aria-label="Game">
      <button role="radio" aria-checked={game === null} className={game === null ? "on" : ""} onClick={() => onGame(null)}>
        All games
      </button>
      {games.map(([g, n]) => (
        <button key={g} role="radio" aria-checked={game === g} className={game === g ? "on" : ""} onClick={() => onGame(g)} title={`${count(n)} hands`}>
          {GAME_NAMES[g]} <small>{count(n)}</small>
        </button>
      ))}
    </div>
  );
}

/** Every game side by side: hands, how often you played and raised, won, and your result. */
function GamesTable({ rows, games, onGame }: { rows: readonly HandRow[]; games: readonly [StatGame, number][]; onGame: (g: StatGame) => void }) {
  return (
    <table className="lb-table career-results">
      <thead>
        <tr>
          <th>Game</th>
          <th className="lb-num">Hands</th>
          <th className="lb-num">Played</th>
          <th className="lb-num">Raised first round</th>
          <th className="lb-num">Won</th>
          <th className="lb-num">Showdowns won</th>
          <th className="lb-num">Per 100 hands</th>
        </tr>
      </thead>
      <tbody>
        {games.map(([g]) => {
          const rs = rows.filter((r) => statGame(r) === g);
          const sds = rs.filter((r) => r.showdown);
          const net = rs.reduce((t, r) => t + netBb(r), 0);
          const per100 = rs.length ? (net / rs.length) * 100 : 0;
          return (
            <tr key={g} className="lb-open" onClick={() => onGame(g)} title={`Open ${GAME_NAMES[g]}`}>
              <td>{GAME_NAMES[g]}</td>
              <td className="lb-num">{count(rs.length)}</td>
              <td className="lb-num">{pct(rs.filter((r) => r.played).length, rs.length)}</td>
              <td className="lb-num">{pct(rs.filter((r) => r.raised).length, rs.length)}</td>
              <td className="lb-num">{pct(rs.filter(won).length, rs.length)}</td>
              <td className="lb-num">{pct(sds.filter(won).length, sds.length)}</td>
              <td className={`lb-num ${per100 >= 0 ? "finish-up" : "finish-down"}`}>
                {per100 >= 0 ? "+" : "−"}
                {Math.abs(per100).toFixed(1)} {isStud(baseGame(g)) ? "SB" : "BB"}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Before the flop, nothing is chosen in a bomb pot (everyone antes and the hand starts on the flop), and no one raised preflop to continuation-bet. */
const BOMB_POT_HIDDEN = ["VPIP", "PFR", "RFI", "3Bet", "F3B", "ATS", "FTS", "CBet", "FCB"];

/** The stats that mean nothing in a game: a bomb pot's preflop, and (away from Hold'em) any the game never gives a chance at, such as steals in Stud. */
function hiddenStats(game: StatGame, stats: BotStats): string[] {
  if (game === "omahaBomb") return BOMB_POT_HIDDEN;
  if (game === "holdem") return [];
  return STATS.filter((st) => st.rate(stats).chances === 0).map((st) => st.label);
}

/** "How you played", for the game in view (or every game side by side). */
export function HowYouPlayed({
  rows,
  games,
  game,
  onGame,
  byGame,
  fallbackStats,
  fallbackGrid,
  empty,
}: {
  rows: readonly HandRow[] | null;
  games: readonly [StatGame, number][];
  game: StatGame | null;
  onGame: (g: StatGame) => void;
  byGame: Map<StatGame, BotStats>;
  /** Totals kept with each session, for sessions played before hand records. */
  fallbackStats: BotStats;
  fallbackGrid: HandGrid;
  empty: ReactNode;
}) {
  if (rows && rows.length) {
    if (!game) {
      return (
        <>
          <p className="career-note">Each game on its own line (results in each game's own big blinds; Stud in small bets). Pick a game for its full stats and starting hands.</p>
          <GamesTable rows={rows} games={games} onGame={onGame} />
        </>
      );
    }
    const rs = rows.filter((r) => statGame(r) === game);
    const stats = byGame.get(game);
    return (
      <>
        <p className="career-note">{GAME_NAMES[game]} only, from your hand records.</p>
        <Summary rows={rs} game={baseGame(game)} />
        {stats && stats.hands > 0 && <PlayStats stats={stats} grid={{}} statsOnly hide={hiddenStats(game, stats)} />}
      </>
    );
  }
  if (fallbackStats.hands) return <PlayStats stats={fallbackStats} grid={holdemGrid(fallbackGrid)} />;
  return <>{empty}</>;
}

/** "Situations and starting hands", for the game in view: its own filters and its own starting-hand view. */
export function SituationsSection({ rows, games, game, scopeKey, fallbackGrid, empty }: { rows: readonly HandRow[] | null; games: readonly [StatGame, number][]; game: StatGame | null; scopeKey: string; fallbackGrid: HandGrid; empty: ReactNode }) {
  if (rows && rows.length) {
    if (!game) return <p className="career-note">Every game deals different starting hands, so each has its own. Pick a game above: {games.map(([g]) => GAME_NAMES[g]).join(", ")}.</p>;
    const rs = rows.filter((r) => statGame(r) === game);
    const base = baseGame(game);
    const grouped = groupsOf(base) !== null;
    const stud = isStud(base);
    return (
      <>
        <p className="career-note">
          {stud
            ? "Filter down to a situation: table size, your starting hand, the bring-in, your stack in small bets. The numbers and the table show only the hands that match."
            : grouped
              ? "Filter down to a situation: table size, your position, your starting hand, your stack in big blinds. The numbers and the table show only the hands that match."
              : "Filter down to a situation: table size, your position, your cards, your stack in big blinds. The numbers and the grid show only the hands that match."}
        </p>
        <Situations
          key={`${scopeKey}-${game}`}
          rows={rs}
          game={base}
          renderGrid={(g, onFilterHand, handsOf, openHand) =>
            grouped ? <StudStartsView game={base} grid={g} onFilterHand={onFilterHand} handsOf={handsOf} openHand={openHand} /> : <HandGridView grid={g} onFilterHand={onFilterHand} handsOf={handsOf} openHand={openHand} />
          }
        />
      </>
    );
  }
  const holdem = holdemGrid(fallbackGrid);
  if (Object.keys(holdem).length)
    return (
      <>
        <p className="career-note">Filters need hand-by-hand records, kept for sessions played from now on. These only have totals:</p>
        <HandGridView grid={holdem} />
      </>
    );
  return <>{empty}</>;
}


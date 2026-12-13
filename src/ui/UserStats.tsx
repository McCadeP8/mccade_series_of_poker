/**
 * User Stats: every hand you've played as this profile, in every mode: Career
 * Mode's events, Quick Tournaments and Quick Games. Filter to one mode (or one
 * session) and the scouting report, how you played, the starting-hand grid and
 * the situation filters cover just those hands.
 *
 * Career Mode's own page (bankroll, ROI, bracelets) stays on the schedule; this
 * is the player's whole record.
 */
import { Lab } from "./Lab";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { addGrids, type HandGrid } from "../career/analytics";
import { dateText, resultKey, type Career } from "../career/career";
import { statGame, type HandRow, type StatGame } from "../career/handRows";
import { loadEventHands } from "../career/handStore";
import type { History } from "../career/scouting";
import { STAT_GAME_NAMES } from "../career/studStarts";
import { loadSessions, MODE_NAMES, PLAY_MODES, sessionHandsKey, type PlayMode } from "../career/userSessions";
import type { BotStats } from "../bots/skillStats";
import type { GameKind } from "../engine/games";
import type { Player } from "../players/createPlayer";
import { Figure, sumStats } from "./Career";
import { GameTabs, heroStatsByGame, HowYouPlayed, scoutingGames, SituationsSection, useGamesPlayed, useMeasures, MeasuresNote, useRatings } from "./GameAnalytics";
import { ScoutingReport } from "./Scouting";
import { EventReview } from "./Situations";

/** One session in the record: a career event entry, a Quick Tournament or a Quick Game. */
interface StatSession {
  /** Where its hands are stored. */
  readonly key: string;
  readonly mode: PlayMode;
  readonly label: string;
  /** When it was last played (ms). */
  readonly when: number;
  readonly finish: string;
  readonly hands: number;
  readonly stats?: BotStats;
  readonly grid?: HandGrid;
  /** A tournament (its review makes sense), not an endless Quick Game. */
  readonly tournament: boolean;
}

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
const count = (n: number) => n.toLocaleString("en-US");
const shortName = (name: string) => name.replace(/^\$[\d,]+\s*/, "").replace(/\s*\(.*\)$/, "");
const when = (ms: number) => dateText(new Date(ms).toISOString().slice(0, 10));

/** Every session the profile has played, oldest first. */
function sessionsOf(profileId: string, career: Career): StatSession[] {
  const fromCareer: StatSession[] = career.results.map((r) => ({
    key: resultKey(r),
    mode: "career",
    label: `#${r.eventNumber} ${shortName(r.eventName)}${r.entry && (r.ofEntries ?? 1) > 1 ? ` · entry ${r.entry}` : ""}`,
    when: r.finishedAt,
    finish: r.place === null ? "Left unfinished" : `${ordinal(r.place)} of ${count(r.fieldSize)}`,
    hands: r.stats?.hands ?? r.handCount ?? 0,
    stats: r.stats,
    grid: r.grid,
    tournament: true,
  }));
  const quick: StatSession[] = loadSessions(profileId).map((s) => ({
    key: sessionHandsKey(s.id),
    mode: s.mode,
    label: s.mode === "quickTournament" ? `${s.eventNumber ? `#${s.eventNumber} ` : ""}${shortName(s.name)}` : s.name,
    when: s.updatedAt,
    finish: s.mode === "quickGame" ? "Endless table" : s.place ? `${ordinal(s.place)} of ${count(s.fieldSize ?? 0)}` : "Not finished",
    hands: s.handCount,
    stats: s.stats,
    grid: s.grid,
    tournament: s.mode === "quickTournament",
  }));
  return [...fromCareer, ...quick].sort((a, b) => a.when - b.when);
}

export function UserStatsScreen({
  profileId,
  career,
  name,
  plate,
  pool,
  onBack,
}: {
  profileId: string;
  career: Career;
  name: string;
  plate: CSSProperties;
  pool: readonly Player[] | null;
  onBack: () => void;
}) {
  const all = useMemo(() => sessionsOf(profileId, career), [profileId, career]);
  const [mode, setMode] = useState<PlayMode | "all">("all");
  const [one, setOne] = useState<string | null>(null);
  const inMode = mode === "all" ? all : all.filter((s) => s.mode === mode);
  const single = one !== null ? (inMode.find((s) => s.key === one) ?? null) : null;
  const shown = single ? [single] : inMode;
  const scopeKey = `${mode}:${single?.key ?? ""}:${all.length}`;

  // Every stored hand of the sessions in view, loaded as the filter changes.
  const [rows, setRows] = useState<{ key: string; rows: HandRow[] } | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.all(shown.map((s) => loadEventHands(profileId, s.key))).then((lists) => live && setRows({ key: scopeKey, rows: lists.flat() }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeKey, profileId]);
  const allRows = rows?.key === scopeKey ? rows.rows : null;

  // Which game: all together, or one (offered once your hands span more than one). Everything below follows it.
  const [game, setGame] = useState<StatGame | null>(null);
  const gamesPlayed = useGamesPlayed(allRows);
  const onlyGame = gamesPlayed.length === 1 ? gamesPlayed[0]![0] : null;
  const viewGame = game && gamesPlayed.some(([g]) => g === game) ? game : onlyGame;
  // Kept as the same list between renders: the accuracy run-outs (`useMeasures`) start over whenever it's a new one,
  // and a new one every render meant starting over after every progress update, for as long as the page was open.
  const handRows = useMemo(() => (allRows && viewGame ? allRows.filter((r) => statGame(r) === viewGame) : allRows), [allRows, viewGame]);
  const byGame = useMemo(() => heroStatsByGame(allRows ?? []), [allRows]);

  // What the hand histories add to the scouting report (the skills no stat shows).
  const ratingOf = useRatings(pool);
  const [measures, measuresProgress] = useMeasures(handRows);
  const history = useMemo<History>(() => {
    const reEntries = career.results.filter((r) => shown.some((s) => s.key === resultKey(r))).flatMap((r) => r.reEntryChoices ?? []);
    return { measures, reEntries };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measures, scopeKey]);

  const stats = sumStats(shown.map((s) => s.stats));
  const grid = addGrids(...shown.map((s) => s.grid));
  const hands = shown.reduce((t, s) => t + s.hands, 0);
  const byMode = (m: PlayMode) => inMode.filter((s) => s.mode === m);

  return (
    <div className="career user-stats">
      <div className="career-title">
        <div className="plate plate-hero menu-plate" style={plate}>
          <div className="plate-name">
            <span className="plate-name-text">{name}</span>
          </div>
          <div className="plate-action">User Stats</div>
        </div>
        <span className="career-since">Every hand, every mode</span>
      </div>

      <div className="career-scope" role="radiogroup" aria-label="Mode">
        {(["all", ...PLAY_MODES] as const).map((m) => (
          <button
            key={m}
            role="radio"
            aria-checked={mode === m}
            className={mode === m ? "on" : ""}
            onClick={() => {
              setMode(m);
              setOne(null);
              setGame(null);
            }}
          >
            {m === "all" ? "Everything" : MODE_NAMES[m]}
            <small> {count((m === "all" ? all : all.filter((s) => s.mode === m)).reduce((t, s) => t + s.hands, 0))}</small>
          </button>
        ))}
        <select
          className={single ? "on" : ""}
          value={single?.key ?? ""}
          onChange={(e) => {
            setOne(e.target.value === "" ? null : e.target.value);
            setGame(null);
          }}
          aria-label="One session"
        >
          <option value="">One session…</option>
          {[...inMode].reverse().map((s) => (
            <option key={s.key} value={s.key}>
              {when(s.when)} · {MODE_NAMES[s.mode]} · {s.label} ({s.finish})
            </option>
          ))}
        </select>
      </div>
      <h2 className="career-scope-title">{single ? single.label : mode === "all" ? "Everything" : MODE_NAMES[mode]}</h2>

      <div className="career-tiles">
        <Figure label="Hands" value={count(hands)} detail={single ? MODE_NAMES[single.mode] : `${shown.length} ${shown.length === 1 ? "session" : "sessions"}`} />
        {single ? (
          <>
            <Figure label="Finish" value={single.finish} />
            <Figure label="Played" value={when(single.when)} />
          </>
        ) : (
          PLAY_MODES.filter((m) => mode === "all" || mode === m).map((m) => (
            <Figure
              key={m}
              label={m === "career" ? "Career events" : m === "quickTournament" ? "Quick Tournaments" : "Quick Games"}
              value={count(byMode(m).length)}
              detail={`${count(byMode(m).reduce((t, s) => t + s.hands, 0))} hands`}
            />
          ))
        )}
        {gamesPlayed.length > 0 && <Figure label="Games" value={String(gamesPlayed.length)} detail={gamesPlayed.slice(0, 3).map(([g]) => STAT_GAME_NAMES[g]).join(", ")} />}
      </div>

      <GameTabs games={gamesPlayed} game={viewGame} onGame={setGame} />

      <section className="career-section">
        <h3>Scouting report{viewGame && gamesPlayed.length > 1 ? ` · ${STAT_GAME_NAMES[viewGame]}` : gamesPlayed.length > 1 ? " · all games" : ""}</h3>
        {!viewGame && gamesPlayed.length > 1 && (
          <p className="career-note">
            Every game you've played, each read through how bots really play that game (a tight Hold'em player and a tight Triple Draw player play very different numbers of hands), then put together: Hold'em counts most, the others half as much per hand.
          </p>
        )}
        <ScoutingReport games={scoutingGames(byGame, viewGame, stats)} pool={pool} history={history} />
        <MeasuresNote progress={measuresProgress} />
      </section>

      <section className="career-section">
        <h3>How you played</h3>
        <HowYouPlayed
          rows={allRows}
          games={gamesPlayed}
          game={viewGame}
          onGame={setGame}
          byGame={byGame}
          fallbackStats={stats}
          fallbackGrid={grid}
          empty={<p className="career-note">No hands yet. Play a Quick Game, a Quick Tournament or a career event and they appear here.</p>}
        />
      </section>

      <section className="career-section">
        <h3>The Lab{viewGame && gamesPlayed.length > 1 ? ` · ${STAT_GAME_NAMES[viewGame]}` : gamesPlayed.length > 1 ? " · all games" : ""}</h3>
        <Lab rows={allRows} game={viewGame} games={gamesPlayed} ratingOf={ratingOf} />
      </section>

      {single?.tournament && handRows && handRows.length > 0 && (
        <section className="career-section">
          <h3>Tournament review</h3>
          <EventReview rows={handRows} />
        </section>
      )}

      <section className="career-section">
        <h3>Situations and starting hands</h3>
        <SituationsSection
          rows={allRows}
          games={gamesPlayed}
          game={viewGame}
          scopeKey={scopeKey}
          fallbackGrid={grid}
          empty={<p className="career-note">{allRows === null ? "Loading…" : "Nothing recorded yet: this fills in as you play."}</p>}
        />
      </section>

      {!single && (
        <section className="career-section">
          <h3>Sessions</h3>
          {inMode.length ? (
            <table className="lb-table career-results">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Mode</th>
                  <th>Session</th>
                  <th>Finish</th>
                  <th className="lb-num">Hands</th>
                </tr>
              </thead>
              <tbody>
                {[...inMode].reverse().map((s) => (
                  <tr key={s.key} className="lb-open" onClick={() => setOne(s.key)} title="Open this session's stats">
                    <td>{when(s.when)}</td>
                    <td>{MODE_NAMES[s.mode]}</td>
                    <td>{s.label}</td>
                    <td>{s.finish}</td>
                    <td className="lb-num">{count(s.hands)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="career-note">Nothing played in {mode === "all" ? "any mode" : MODE_NAMES[mode]} yet.</p>
          )}
        </section>
      )}

      <button className="menu-back" onClick={single ? () => setOne(null) : onBack}>
        {single ? "← All sessions" : "← Main menu"}
      </button>
    </div>
  );
}

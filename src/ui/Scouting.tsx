/**
 * Your scouting report: the skills and Overall the bots carry, estimated from
 * your stats with a range on each, an Overall level (Rookie … Hall of Famer)
 * and the animal your style plays like.
 */
import { useMemo } from "react";
import type { BotStats } from "../bots/skillStats";
import type { Player } from "../players/createPlayer";
import { poolScale, scoutGames, TIERS, type GameStats, type History } from "../career/scouting";
import { SKILL_GROUPS } from "./PlayerCard";

const scaleCache = new WeakMap<readonly Player[], ReturnType<typeof poolScale>>();
const scaleOf = (pool: readonly Player[]) => {
  let s = scaleCache.get(pool);
  if (!s) scaleCache.set(pool, (s = poolScale(pool)));
  return s;
};

/** From your stats (Hold'em's), or from each game's stats (`games`: every game read through its own curves). */
export function ScoutingReport({ stats, games, pool, history }: { stats?: BotStats; games?: readonly GameStats[]; pool: readonly Player[] | null; history?: History }) {
  const list = useMemo(() => games ?? (stats ? [{ game: "holdem" as const, stats }] : []), [games, stats]);
  const key = list.map((g) => `${g.game}:${g.stats.hands}:${g.stats.vpip.taken}:${g.stats.aggression.taken}`).join("|");
  const report = useMemo(
    () => (pool && list.some((g) => g.stats.hands > 0) ? scoutGames(list, pool, scaleOf(pool), 400, 7, history) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, pool, history],
  );
  if (!pool) return <p className="career-note">Loading the player pool…</p>;
  if (!report) return <p className="career-note">Play some hands and your scouting report appears here.</p>;
  const { overall, animal } = report;
  const little = report.hands < 200;
  return (
    <div className="scout">
      <div className="scout-head">
        <div className="scout-overall" title="Your Overall, worked out the way the bots' is: your strength among the 50,000 players in the pool">
          <span className="scout-overall-n">{overall.value}</span>
          <small>overall</small>
          <em>
            likely {overall.low}–{overall.high}
          </em>
        </div>
        <div className="scout-tier">
          <div className="scout-tier-name">{report.tier}</div>
          <div className="scout-tier-scale">
            {TIERS.map((t) => (
              <span key={t.name} className={t.name === report.tier ? "on" : ""} title={`${t.name}: ${t.min}+`}>
                {t.name}
              </span>
            ))}
          </div>
        </div>
        <div className="scout-animal">
          <span className="scout-animal-icon" aria-hidden="true">
            {animal.icon}
          </span>
          <div>
            <div className="scout-animal-name">{animal.name}</div>
            <div className="scout-animal-blurb">{animal.blurb}</div>
            <div className="scout-animal-style">Plays like: {report.style}</div>
          </div>
        </div>
      </div>
      <p className="career-note">
        Read from {report.hands.toLocaleString("en-US")} {report.hands === 1 ? "hand" : "hands"}. Each skill shows its likeliest value and, shaded, the range it most likely sits in (80% sure).
        {little ? " With this few hands the ranges are wide: they narrow as you play." : ""} Most skills come from your stats. The hidden ones come from your hand
        histories (Accuracy from whether you continued or folded right when facing a bet, judged against the cards the others actually held; Tilt from how you play after a big loss; Adaptability from betting
        weak hands into players who fold a lot; Bubble tightness, ICM awareness and Shove point from how you play near the money and when short), your buy-ins
        against your bankroll, and your re-entry choices. Skills still grey haven't had enough chances yet: the Overall assumes they could be anything a real
        player's are.
      </p>
      <div className="scout-groups">
        {SKILL_GROUPS.map((g) => (
          <section key={g.title} className="scout-group">
            <h4>
              {g.title}
              {g.note && <small> · {g.note}</small>}
            </h4>
            {g.skills.map(([name, label]) => {
              const e = report.skills[name];
              return (
                <div key={name} className={`scout-row${e.measured ? "" : " unknown"}`} title={e.measured ? `${label}: ${e.value} (likely ${e.low}–${e.high}), from ${e.chances} chances` : `${label}: no stat shows this yet`}>
                  <span className="skill-label">{label}</span>
                  <span className="scout-bar">
                    {e.measured && <span className="scout-range" style={{ left: `${e.low}%`, width: `${Math.max(1, e.high - e.low)}%` }} />}
                    {e.measured && <span className="scout-dot" style={{ left: `${e.value}%` }} />}
                  </span>
                  <span className="skill-value">{e.measured ? `${e.value}` : "?"}</span>
                  <span className="scout-ci">{e.measured ? `${e.low}–${e.high}` : "unknown"}</span>
                </div>
              );
            })}
          </section>
        ))}
      </div>
    </div>
  );
}

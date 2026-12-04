/**
 * The bracket of a heads-up event (in place of the leaderboard): pick a day
 * and section (Day 1A Section 1-8, Day 1B Section 1-8, Day 2 Section 1-4, Day
 * 3) and see its matches round by round: who plays whom, the chips while a
 * match is on, and who went through. A day not drawn yet says so.
 */
import { useState } from "react";
import { bracketStages, liveStack, roundName, type BracketMatch, type Tournament } from "../game/tournament";

export function Bracket({
  tour,
  isYou,
  amount,
  onClose,
}: {
  tour: Tournament;
  /** Whether an entry is yours. */
  isYou: (id: number) => boolean;
  /** Formats a chip amount. */
  amount: (n: number) => string;
  onClose: () => void;
}) {
  const b = tour.bracket!;
  const stages = bracketStages(tour.options);
  // Open where you are: your latest match, else the day under way.
  const [pick, setPick] = useState(() => {
    const mine = [...b.matches].reverse().find((m) => m.players.some((p) => p !== null && isYou(p)));
    return mine ? { stage: mine.stage, section: mine.section } : { stage: b.stage, section: 0 };
  });
  const stage = stages[pick.stage]!;
  const drawn = b.draws[pick.stage] !== null;
  const matches = b.matches.filter((m) => m.stage === pick.stage && m.section === pick.section);
  const name = (id: number | null) => (id === null ? null : tour.players[id]!.name);

  const cell = (m: BracketMatch) => {
    const live = m.table !== null && m.winner === null;
    return (
      <div key={`${m.round}-${m.slot}`} className={`bracket-match${live ? " bracket-live" : ""}`}>
        {m.players.map((p, i) => {
          const won = m.winner !== null && m.winner === p;
          const lost = m.winner !== null && p !== null && m.winner !== p;
          return (
            <div key={i} className={`bracket-player${won ? " bracket-won" : ""}${lost ? " bracket-lost" : ""}${p !== null && isYou(p) ? " bracket-you" : ""}`}>
              <span className="bracket-name">{name(p) ?? <i>Winner of the match before</i>}</span>
              {live && p !== null && <span className="bracket-chips">{amount(liveStack(tour, p))}</span>}
              {won && <span className="bracket-chips">through</span>}
            </div>
          );
        })}
        {live && <div className="bracket-note">Table {m.table! + 1} · playing</div>}
        {m.table === null && m.winner === null && drawn && <div className="bracket-note">Waiting</div>}
      </div>
    );
  };

  return (
    <div className="card-backdrop" onClick={onClose}>
      <div className="player-card leaderboard bracket" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Bracket">
        <header className="player-card-head">
          <div>
            <div className="player-card-name">Bracket</div>
            <div className="player-card-sub">
              {tour.options.bracket!.rounds[0]!.players} players · {stages.map((s) => s.label).join(", ")} · each day drawn when it starts
            </div>
          </div>
          <button className="player-card-close" onClick={onClose} aria-label="Close">×</button>
        </header>
        <div className="player-card-body">
          <div className="bracket-picker">
            {stages.map((s) => (
              <div key={s.index} className="bracket-picker-day">
                <span className="bracket-picker-label">{s.label}</span>
                {Array.from({ length: s.sections }, (_, k) => (
                  <button
                    key={k}
                    className={`entry-level${pick.stage === s.index && pick.section === k ? " on" : ""}`}
                    onClick={() => setPick({ stage: s.index, section: k })}
                    title={b.draws[s.index] ? undefined : "Not drawn yet"}
                  >
                    {s.sections > 1 ? `Section ${k + 1}` : "Semifinals and final"}
                  </button>
                ))}
              </div>
            ))}
          </div>
          <h3>
            {stage.label}
            {stage.sections > 1 ? ` · Section ${pick.section + 1}` : ""}
            <small> · {stage.sectionSize} players, {stage.rounds.map((r) => roundName(tour, r.round)).join(", ")}</small>
          </h3>
          {!drawn ? (
            <p className="bracket-empty">Not drawn yet: the draw is made when {stage.label} starts.</p>
          ) : (
            <div className="bracket-rounds">
              {stage.rounds.map((r) => (
                <div key={r.round} className="bracket-round">
                  <div className="bracket-round-head">
                    {roundName(tour, r.round)} <small>{amount(r.startingStack)} each</small>
                  </div>
                  {matches.filter((m) => m.round === r.round).sort((x, y) => x.slot - y.slot).map(cell)}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

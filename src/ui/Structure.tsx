/**
 * The tournament structure: what it costs, what it pays, and every blind
 * level, with the levels already played dimmed and the current one highlighted.
 */
import type { BlindLevel } from "../game/session";

/** Runs of places paying the same prize (below the final table), as [first, last] indexes. */
function tiers(payouts: readonly number[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < payouts.length; i++) {
    const last = out[out.length - 1];
    if (last && i >= 9 && payouts[last[0]] === payouts[i] && last[0] >= 9) last[1] = i;
    else out.push([i, i]);
  }
  return out;
}

export function Structure({
  levels,
  current,
  levelMinutes,
  handsPerLevel,
  timeLeft,
  payouts,
  buyIn,
  entries,
  projected,
  winners,
  dayEnds = [],
  note,
  limit = false,
  stud = false,
  blinds,
  units,
  ordinal,
  onClose,
}: {
  levels: readonly BlindLevel[];
  /** Index of the level being played. */
  current: number;
  /** Minutes per level, or null when levels go by hands. */
  levelMinutes: number | null;
  handsPerLevel: number;
  /** Time left in the current level, already formatted ("12:34"), or null. */
  timeLeft: string | null;
  payouts: readonly number[];
  buyIn: number;
  /** Entries so far. */
  entries?: number;
  /** Registration still open: the payouts will change. */
  projected?: boolean;
  /** Who finished in each paid place so far, by place (1st first). */
  winners: (string | null)[];
  /** Where each day ends (`dayEndsPlan`): marked under that level, and listed above the levels. */
  dayEnds?: readonly { day: number; afterLevel?: number; players?: number; done: boolean }[];
  /** A line under the heading (a heads-up match: its day, round and section). */
  note?: string;
  /** Limit Hold'em: the bet sizes (small bet / big bet) in place of the ante. */
  limit?: boolean;
  /** Stud: levels are an ante, a bring-in (the small blind's place) and limits. */
  stud?: boolean;
  /** Formats a blind or ante amount. */
  blinds: (amount: number, bigBlind: number) => string;
  units: (n: number) => string;
  ordinal: (n: number) => string;
  onClose: () => void;
}) {
  const pool = payouts.reduce((a, b) => a + b, 0);
  return (
    <div className="card-backdrop" onClick={onClose}>
      <div className="player-card leaderboard structure" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Structure">
        <header className="player-card-head">
          <div>
            <div className="player-card-name">Structure</div>
            <div className="player-card-sub">
              Buy-in {units(buyIn)} · {levelMinutes ? (levels.some((l) => l.ms !== undefined && l.ms !== levels[0]!.ms) ? "levels of their own length" : `${(levels[0]!.ms ?? levelMinutes * 60_000) / 60_000}-minute levels`) : `${handsPerLevel} hands a level`} · {payouts.length} paid
            </div>
            {note && <div className="player-card-sub structure-note">{note}</div>}
          </div>
          <button className="player-card-close" onClick={onClose} aria-label="Close">×</button>
        </header>
        <div className="player-card-body">
          <section>
            <h3>
              {projected ? "Projected payouts" : "Payouts"}
              <small>
                {entries !== undefined && <> · {entries} entries</>} · prize pool {units(Number(pool.toFixed(1)))}
                {projected && <> · changes until late registration closes</>}
              </small>
            </h3>
            <table className="lb-table">
              <tbody>
                {tiers(payouts).map(([from, to]) => {
                  const p = payouts[from]!;
                  const band = to > from;
                  return (
                    <tr key={from}>
                      <td className="lb-rank">{band ? `${ordinal(from + 1)}–${ordinal(to + 1)}` : ordinal(from + 1)}</td>
                      <td className="lb-name">
                        {band ? <span className="lb-muted">{to - from + 1} places</span> : winners[from] ?? <span className="lb-muted">–</span>}
                      </td>
                      <td className="lb-num lb-muted">{((p / pool) * 100).toFixed(band ? 2 : 1)}%{band ? " each" : ""}</td>
                      <td className="lb-num lb-prize">{units(p)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
          <section>
            <h3>Blind levels</h3>
            {dayEnds.length > 0 && (
              <ul className="dash-facts struct-days">
                {dayEnds.map((d) => (
                  <li key={d.day} className={d.done ? "lb-muted" : ""}>
                    Day {d.day} {d.done ? "ended" : "ends"}
                    {d.afterLevel !== undefined ? ` after level ${d.afterLevel}` : ""}
                    {d.players !== undefined ? `${d.afterLevel !== undefined ? ", or" : ""} when ${d.players} ${d.players === 1 ? "player is" : "players are"} left${d.afterLevel !== undefined ? ", whichever comes first" : ""}` : ""}
                    {d.afterLevel === undefined && d.players === undefined ? " (no plan)" : ""}
                  </li>
                ))}
                <li>Day {dayEnds.length + 1} plays to a winner</li>
              </ul>
            )}
            <table className="lb-table">
              <thead>
                {stud ? <tr><th>Level</th><th className="lb-num">Ante</th><th className="lb-num">Bring-in</th><th className="lb-num">Limits</th><th className="lb-num">{levelMinutes ? "Length" : "Hands"}</th></tr> :
                <tr><th>Level</th><th className="lb-num">Small blind</th><th className="lb-num">Big blind</th><th className="lb-num">{limit ? "Limits" : "Ante"}</th><th className="lb-num">{levelMinutes ? "Length" : "Hands"}</th></tr>}
              </thead>
              <tbody>
                {levels.map((level, i) => {
                  const state = i < current ? " lvl-done" : i === current ? " lvl-now" : "";
                  const last = i === levels.length - 1;
                  const ends = dayEnds.filter((d) => d.afterLevel === i + 1);
                  return [
                    <tr key={i} className={state.trim()}>
                      <td className="lb-rank">
                        {i + 1}
                        {i === current && <span className="lvl-tag">Now</span>}
                        {level.estimated && <span className="lvl-est" title="Past the end of the printed structure sheet: continued along the usual ladder">est.</span>}
                      </td>
                      <td className="lb-num">{stud ? blinds(level.ante, level.bigBlind) : blinds(level.smallBlind, level.bigBlind)}</td>
                      <td className="lb-num">{stud ? blinds(level.smallBlind, level.bigBlind) : blinds(level.bigBlind, level.bigBlind)}</td>
                      <td className="lb-num">{limit ? `${blinds(level.bigBlind, level.bigBlind)} / ${blinds(level.bigBlind * 2, level.bigBlind)}` : blinds(level.ante, level.bigBlind)}</td>
                      <td className="lb-num lb-muted">
                        {i === current && timeLeft ? `${timeLeft} left` : last ? "Until the end" : levelMinutes ? `${(levels[i]!.ms ?? levelMinutes * 60_000) / 60_000} min` : handsPerLevel}
                      </td>
                    </tr>,
                    ...ends.map((d) => (
                      <tr key={`day${d.day}`} className="struct-day-end">
                        <td colSpan={5}>
                          End of Day {d.day}
                          {d.players !== undefined ? ` (or at ${d.players} left)` : ""}
                        </td>
                      </tr>
                    )),
                  ];
                })}
              </tbody>
            </table>
          </section>
        </div>
      </div>
    </div>
  );
}

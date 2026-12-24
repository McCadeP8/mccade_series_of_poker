/**
 * The tournament structure: what it costs, what it pays, and every blind
 * level, with the levels already played dimmed and the current one highlighted.
 */
import type { BlindLevel } from "../game/session";
import type { DayRow, StructureDays } from "../series/structureDays";
import { blindsFor, type MixKind } from "../game/mixed";

/** A mixed event's rotation as the Structure screen shows it. */
export interface RotationView {
  /** Each game's full name, in the order dealt. */
  readonly games: readonly string[];
  /** The game being dealt at your table (an index into `games`). */
  readonly current: number;
  /** Which hand of the game this is, and how many each game gets. */
  readonly hand: number;
  readonly per: number;
  /** Which of each level's amounts the game being dealt uses. */
  readonly kind: MixKind;
  readonly potLimit: boolean;
  /** Dealer's Choice: no order; who called the game being dealt, and who calls the next one. */
  readonly choice?: { readonly by: string | null; readonly next: string | null };
}

/** The games in order, the one being dealt highlighted, and how long until the change. */
function RotationOrder({ rotation }: { rotation: RotationView }) {
  const { games, current, hand, per } = rotation;
  if (rotation.choice) {
    const { by, next } = rotation.choice;
    const left = per - hand;
    return (
      <div className="struct-rotation">
        <div className="struct-rotation-head">
          <span>Dealer's Choice · {games.length} games · each called for an orbit</span>
          <span className="struct-rotation-left">
            {current < 0 ? "The first call is the button's" : `${by ?? "The table"} called it · hand ${hand} of ${per}`}
            {next ? ` · ${next} ${next === "You" ? "call" : "calls"} ${left === 0 ? "next hand" : `in ${left + 1}`}` : ""}
          </span>
        </div>
        <ol className="struct-rotation-list">
          {games.map((g, i) => (
            <li key={i} className={i === current ? "on" : ""} aria-current={i === current ? "step" : undefined}>
              <span className="struct-rotation-n">{i + 1}</span>
              <span className="struct-rotation-name">{g}</span>
              {i === current && <span className="struct-rotation-tag">Now · {hand}/{per}</span>}
            </li>
          ))}
        </ol>
      </div>
    );
  }
  const left = per - hand;
  const next = games[(current + 1) % games.length]!;
  return (
    <div className="struct-rotation">
      <div className="struct-rotation-head">
        <span>Order of games · {per} hands each</span>
        <span className="struct-rotation-left">{left === 0 ? `${next} next hand` : `Hand ${hand} of ${per} · ${left} ${left === 1 ? "hand" : "hands"} until ${next}`}</span>
      </div>
      <ol className="struct-rotation-list">
        {games.map((g, i) => (
          <li key={i} className={i === current ? "on" : i === (current + 1) % games.length ? "next" : ""} aria-current={i === current ? "step" : undefined}>
            <span className="struct-rotation-n">{i + 1}</span>
            <span className="struct-rotation-name">{g}</span>
            {i === current && <span className="struct-rotation-tag">Now · {hand}/{per}</span>}
            {i !== current && i === (current + 1) % games.length && <span className="struct-rotation-tag">{left === 0 ? "Next hand" : `In ${left + 1}`}</span>}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** When late registration closes: after a level, or partway into the next one (`intoMin` minutes in). */
export interface RegistrationEnd {
  /** The marker goes under this level (counted from 1). */
  readonly afterLevel: number;
  /** Closes this many minutes into `afterLevel` rather than at its end. */
  readonly intoMin?: number;
  readonly done: boolean;
}

const regEndText = (r: RegistrationEnd) => (r.intoMin !== undefined ? `End of Registration (${r.intoMin} min into level ${r.afterLevel})` : "End of Registration");

/** When the money comes: the level it's guessed to come in, or the level it came in. */
export interface Cashing {
  /** The marker goes under this level (counted from 1). */
  readonly level: number;
  /** The bubble has burst (then `level` is where it did). */
  readonly done: boolean;
  readonly paid: number;
}

const cashText = (c: Cashing) => (c.done ? `In the Money (${c.paid.toLocaleString("en-US")} paid)` : `Estimated Cashing (${c.paid.toLocaleString("en-US")} paid)`);

/** The cashing row under its level. */
function cashRow(c: Cashing | undefined, level: number, cols: number) {
  if (!c || c.level !== level) return [];
  return [
    <tr key="cash" className={`struct-day-end struct-cash${c.done ? " lvl-done" : ""}`}>
      <td colSpan={cols}>{cashText(c)}</td>
    </tr>,
  ];
}

/** The End of Registration row under its level. */
function regEndRow(r: RegistrationEnd | undefined, level: number, cols: number) {
  if (!r || r.afterLevel !== level) return [];
  return [
    <tr key="reg-end" className={`struct-day-end struct-reg-end${r.done ? " lvl-done" : ""}`}>
      <td colSpan={cols}>{regEndText(r)}</td>
    </tr>,
  ];
}

/** Column headings for a mixed sheet's kinds of game. */
const KIND_NAMES: Record<MixKind, string> = { limit: "Limit games", stud: "Stud games", pl: "Pot-limit", nl: "No-limit", draw: "Big-bet draw" };

/** Runs of places paying the same prize (below the final table), as [first, last] indexes. */
export function tiers(payouts: readonly number[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < payouts.length; i++) {
    const last = out[out.length - 1];
    if (last && i >= 9 && payouts[last[0]] === payouts[i] && last[0] >= 9) last[1] = i;
    else out.push([i, i]);
  }
  return out;
}

/** What a day's end says in the levels: with several Day 1s, that each of them ends here, and where the survivors go. */
function dayEndText(d: { day: number; players?: number }, days?: StructureDays): string {
  const at = d.players !== undefined ? ` (or at ${d.players} left)` : "";
  if (days && d.day === 1) return `End of every Day 1 (${days.dayOnes})${at} · survivors go on to Day 2`;
  if (days?.dayTwos && d.day === 2) return `End of every Day 2 (${days.dayTwos})${at} · survivors combine for Day 3`;
  return `End of Day ${d.day}${at}`;
}

/** The levels' first row when there are several Day 1s: each of them starts here. */
function dayOneRow(days: StructureDays | undefined, cols: number) {
  if (!days) return null;
  return (
    <tr className="struct-day-end struct-day-start">
      <td colSpan={cols}>Every Day 1 ({days.dayOnes}) starts here at level 1</td>
    </tr>
  );
}

/** Every day of an event with several Day 1s: the Day 1s side by side as one step, then the days everyone left plays. */
function DaySchedule({ days }: { days: StructureDays }) {
  const card = (r: DayRow) => (
    <li key={r.name} className={`struct-sched-row struct-sched-${r.state}${r.yours ? " struct-sched-yours" : ""}`}>
      <span className="struct-sched-name">
        {r.name}
        {r.yours && <span className="struct-sched-tag struct-sched-you">You</span>}
        {r.state === "now" && <span className="struct-sched-tag">Now</span>}
        {r.state === "done" && <span className="struct-sched-over">Done</span>}
      </span>
      {r.when && <span className="struct-sched-when">{r.when}</span>}
      <span className="struct-sched-plays">{r.plays}</span>
    </li>
  );
  return (
    <section className="struct-sched">
      <h3>
        Schedule<small> · {days.starts.length} separate Day 1s</small>
      </h3>
      <p className="struct-sched-lead">
        Day 1 is played {days.starts.length} times, with different players each time. You play <b>one</b> of them, and whoever has chips at the end goes on to Day 2.
      </p>
      <div className="struct-sched-label">Day 1: play one of these</div>
      <ul className="struct-sched-list struct-sched-ones">{days.starts.map(card)}</ul>
      <div className="struct-sched-label">{days.dayTwos ? "Then: Day 2 with your group, and everyone together from Day 3" : "Then: every Day 1's survivors together"}</div>
      <ul className="struct-sched-list">{days.later.map(card)}</ul>
    </section>
  );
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
  days,
  registrationEnd,
  cashing,
  note,
  limit = false,
  stud = false,
  rotation,
  blinds,
  units,
  ordinal,
  onClose,
  lateStack,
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
  /** Late registration open: the chips a new entry starts with, shown in the heading. */
  lateStack?: number;
  /** Who finished in each paid place so far, by place (1st first). */
  winners: (string | null)[];
  /** Where each day ends (`dayEndsPlan`): marked under that level, and listed above the levels. */
  dayEnds?: readonly { day: number; afterLevel?: number; players?: number; done: boolean }[];
  /** Several Day 1s: every day of the event and how they fit together, shown above everything else (in place of the list of day ends). */
  days?: StructureDays;
  /** When late registration closes: marked under that level like the end of a day, and listed above the levels. */
  registrationEnd?: RegistrationEnd;
  /** When the money comes (guessed, or where it came): marked under its level, and listed above the levels. */
  cashing?: Cashing;
  /** A line under the heading (a heads-up match: its day, round and section). */
  note?: string;
  /** Limit Hold'em: the bet sizes (small bet / big bet) in place of the ante. */
  limit?: boolean;
  /** Stud: levels are an ante, a bring-in (the small blind's place) and limits. */
  stud?: boolean;
  /** Mixed games: the games in the order they're dealt, the one at your table now and how far into it. */
  rotation?: RotationView;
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
              {lateStack !== undefined && (
                <>
                  {" "}· late entries start with <b>{lateStack.toLocaleString()}</b> chips
                  {!stud && !rotation && levels[current] ? ` (${Math.round(lateStack / levels[current]!.bigBlind)} BB now)` : ""}
                </>
              )}
            </div>
            {note && <div className="player-card-sub structure-note">{note}</div>}
          </div>
          <button className="player-card-close" onClick={onClose} aria-label="Close">×</button>
        </header>
        <div className="player-card-body">
          {days && <DaySchedule days={days} />}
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
            {rotation && <RotationOrder rotation={rotation} />}
            {((!days && dayEnds.length > 0) || registrationEnd || cashing) && (
              <ul className="dash-facts struct-days">
                {registrationEnd && (
                  <li className={registrationEnd.done ? "lb-muted" : ""}>
                    Registration {registrationEnd.done ? "closed" : "closes"}{" "}
                    {registrationEnd.intoMin !== undefined ? `${registrationEnd.intoMin} minutes into level ${registrationEnd.afterLevel}` : `at the end of level ${registrationEnd.afterLevel}`}
                    {days && !registrationEnd.done && (dayEnds[0]?.afterLevel === undefined || registrationEnd.afterLevel <= dayEnds[0].afterLevel) ? " of each Day 1" : ""}
                  </li>
                )}
                {cashing && (
                  <li className={cashing.done ? "lb-muted" : ""}>
                    {cashing.done ? `The money came in level ${cashing.level}` : `The money should come around level ${cashing.level} (a guess from the structure)`}, {cashing.paid.toLocaleString("en-US")} paid
                  </li>
                )}
                {!days && dayEnds.map((d) => (
                  <li key={d.day} className={d.done ? "lb-muted" : ""}>
                    Day {d.day} {d.done ? "ended" : "ends"}
                    {d.afterLevel !== undefined ? ` after level ${d.afterLevel}` : ""}
                    {d.players !== undefined ? `${d.afterLevel !== undefined ? ", or" : ""} when ${d.players} ${d.players === 1 ? "player is" : "players are"} left${d.afterLevel !== undefined ? ", whichever comes first" : ""}` : ""}
                    {d.afterLevel === undefined && d.players === undefined ? " (no plan)" : ""}
                  </li>
                ))}
                {!days && dayEnds.length > 0 && <li>Day {dayEnds.length + 1} plays to a winner</li>}
              </ul>
            )}
            {levels.some((l) => l.mixed) ? (
              <MixedLevels levels={levels} current={current} levelMinutes={levelMinutes} handsPerLevel={handsPerLevel} timeLeft={timeLeft} dayEnds={dayEnds} days={days} registrationEnd={registrationEnd} cashing={cashing} blinds={blinds} game={rotation?.games[rotation.current] ?? ""} kind={rotation?.kind ?? "limit"} potLimit={rotation?.potLimit ?? false} />
            ) : (
            <table className="lb-table">
              <thead>
                {stud ? <tr><th>Level</th><th className="lb-num">Ante</th><th className="lb-num">Bring-in</th><th className="lb-num">Limits</th><th className="lb-num">{levelMinutes ? "Length" : "Hands"}</th></tr> :
                <tr><th>Level</th><th className="lb-num">Small blind</th><th className="lb-num">Big blind</th><th className="lb-num">{limit ? "Limits" : "Ante"}</th><th className="lb-num">{levelMinutes ? "Length" : "Hands"}</th></tr>}
              </thead>
              <tbody>
                {dayOneRow(days, 5)}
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
                    ...regEndRow(registrationEnd, i + 1, 5),
                    ...cashRow(cashing, i + 1, 5),
                    ...ends.map((d) => (
                      <tr key={`day${d.day}`} className="struct-day-end">
                        <td colSpan={5}>{dayEndText(d, days)}</td>
                      </tr>
                    )),
                  ];
                })}
              </tbody>
            </table>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

/**
 * A mixed sheet, for the game being dealt: each level's amounts for its kind
 * of game (limit games blinds and limits; stud an ante, a bring-in and limits;
 * pot-limit and no-limit blinds and their antes). The other games' amounts
 * show when the rotation reaches them.
 */
function MixedLevels({
  levels,
  current,
  levelMinutes,
  handsPerLevel,
  timeLeft,
  dayEnds,
  days,
  registrationEnd,
  cashing,
  blinds,
  game,
  kind,
  potLimit,
}: {
  levels: readonly BlindLevel[];
  current: number;
  levelMinutes: number | null;
  handsPerLevel: number;
  timeLeft: string | null;
  dayEnds: readonly { day: number; afterLevel?: number; players?: number }[];
  days?: StructureDays;
  registrationEnd?: RegistrationEnd;
  cashing?: Cashing;
  blinds: (amount: number, bigBlind: number) => string;
  game: string;
  kind: MixKind;
  potLimit: boolean;
}) {
  const stud = kind === "stud";
  const heads = stud ? ["Ante", "Bring-in", "Limits"] : kind === "limit" ? ["Small blind", "Big blind", "Limits"] : ["Small blind", "Big blind", "Ante"];
  const cells = (l: BlindLevel): string[] => {
    const b = blindsFor(l, kind, potLimit);
    const f = (n: number) => blinds(n, b.bigBlind);
    if (stud) return [f(b.ante), f(b.smallBlind), `${f(b.bigBlind)}/${f(b.bigBlind * 2)}`];
    if (kind === "limit") return [f(b.smallBlind), f(b.bigBlind), `${f(b.bigBlind)}/${f(b.bigBlind * 2)}`];
    return [f(b.smallBlind), f(b.bigBlind), f(b.ante)];
  };
  return (
    <>
      <p className="struct-rotation lb-muted">
        {KIND_NAMES[kind]}: the levels for {game || "this game"}. The others show when the rotation reaches them.
      </p>
      <table className="lb-table">
        <thead>
          <tr>
            <th>Level</th>
            {heads.map((h) => (
              <th key={h} className="lb-num">{h}</th>
            ))}
            <th className="lb-num">{levelMinutes ? "Length" : "Hands"}</th>
          </tr>
        </thead>
        <tbody>
          {dayOneRow(days, heads.length + 2)}
          {levels.map((level, i) => {
            const state = i < current ? "lvl-done" : i === current ? "lvl-now" : "";
            const last = i === levels.length - 1;
            return [
              <tr key={i} className={state}>
                <td className="lb-rank">
                  {i + 1}
                  {i === current && <span className="lvl-tag">Now</span>}
                  {level.estimated && <span className="lvl-est" title="Past the end of the printed structure sheet: continued along the usual ladder">est.</span>}
                </td>
                {cells(level).map((c, j) => (
                  <td key={j} className="lb-num">{c}</td>
                ))}
                <td className="lb-num lb-muted">
                  {i === current && timeLeft ? `${timeLeft} left` : last ? "Until the end" : levelMinutes ? `${(level.ms ?? levelMinutes * 60_000) / 60_000} min` : handsPerLevel}
                </td>
              </tr>,
              ...regEndRow(registrationEnd, i + 1, heads.length + 2),
              ...cashRow(cashing, i + 1, heads.length + 2),
              ...dayEnds
                .filter((d) => d.afterLevel === i + 1)
                .map((d) => (
                  <tr key={`day${d.day}`} className="struct-day-end">
                    <td colSpan={heads.length + 2}>{dayEndText(d, days)}</td>
                  </tr>
                )),
            ];
          })}
        </tbody>
      </table>
    </>
  );
}

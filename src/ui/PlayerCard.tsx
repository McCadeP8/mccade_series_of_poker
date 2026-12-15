import { useState } from "react";
/**
 * The card that opens when a plate is clicked: the player's skills (See Skill)
 * and their live stats from this tournament (See Stats), in their own colours.
 */
import type { CSSProperties } from "react";
import type { SkillName } from "../bots/botInput";
import { summarize, type BotStats, type Rate } from "../bots/skillStats";
import type { Player, PlayerColors } from "../players/createPlayer";
import { countryCode } from "../players/names";
import { expertiseOf } from "../players/expertise";

export const SKILL_GROUPS: { title: string; note?: string; skills: [SkillName, string][] }[] = [
  {
    title: "Preflop",
    note: "50 is balanced",
    skills: [
      ["handsPlayed", "Hands played"], ["raiseVsCall", "Raise vs call"], ["reRaise", "Re-raise"],
      ["foldToReRaise", "Fold to re-raise"], ["steal", "Steal"], ["blindDefense", "Blind defense"],
    ],
  },
  {
    title: "After the flop",
    note: "50 is balanced",
    skills: [
      ["cBet", "Continuation bet"], ["foldToBets", "Fold to bets"], ["aggression", "Aggression"], ["bluff", "Bluff"],
      ["checkRaise", "Check-raise"], ["showdown", "Calls to showdown"], ["betSizing", "Bet sizing"],
    ],
  },
  {
    title: "Tournament",
    skills: [
      ["bubbleTightness", "Bubble tightness"], ["shovePoint", "Shove point"], ["icmAwareness", "ICM awareness"],
      ["bankrollShare", "Buy-in vs bankroll"], ["rebuy", "Rebuy chance"],
    ],
  },
  {
    title: "Mind",
    note: "higher is better, except Tilt",
    skills: [["accuracy", "Accuracy"], ["positionAwareness", "Position awareness"], ["adaptability", "Adaptability"], ["tilt", "Tilt"]],
  },
];

/** The stats shown, as tracking software names them, with the counts behind each. */
/**
 * The stats shown, as tracking software names them. `full` is the formal
 * definition shown on hover: what is counted, and out of what.
 */
export const STATS: { label: string; name: string; full: string; rate: (s: BotStats) => Rate; invert?: boolean }[] = [
  // Preflop.
  {
    label: "VPIP", name: "Voluntarily Put Money In Pot",
    full: "The percentage of hands dealt in which the player voluntarily put chips into the pot before the flop, by calling or raising. Forced bets (the blinds and the big blind ante) do not count, so a big blind who checks has not voluntarily entered the pot. The principal measure of how many hands a player chooses to play.",
    rate: (s) => s.vpip,
  },
  {
    label: "PFR", name: "Preflop Raise",
    full: "The percentage of hands dealt in which the player raised at least once before the flop, whether as an open-raise, a re-raise or any later raise. PFR can never exceed VPIP; the gap between the two shows how often the player calls rather than raises.",
    rate: (s) => s.pfr,
  },
  {
    label: "RFI", name: "Raise First In",
    full: "Of the hands in which every player before them folded, giving the player the first opportunity to enter the pot, the percentage in which they opened with a raise. Limping (calling the big blind) and folding both count against it. The cleanest measure of a player's opening range.",
    rate: (s) => s.rfi,
  },
  {
    label: "3Bet", name: "Three-Bet",
    full: "Of the occasions on which the player faced exactly one raise before the flop and had the opportunity to act, the percentage in which they re-raised (the \"third bet\", counting the big blind as the first and the open-raise as the second).",
    rate: (s) => s.threeBet,
  },
  {
    label: "F3B", name: "Fold to Three-Bet",
    full: "Of the occasions on which the player raised before the flop and was then re-raised, the percentage in which they folded rather than calling or re-raising again. A high figure means their raises can be attacked profitably.",
    rate: (s) => s.foldToThreeBet,
  },
  // Steals and the flop.
  {
    label: "ATS", name: "Attempt to Steal",
    full: "Of the hands in which the action was folded to the player in the cutoff, on the button or in the small blind, the percentage in which they opened with a raise. These late-position raises are treated as attempts to win the blinds and antes uncontested.",
    rate: (s) => s.steal,
  },
  {
    label: "FTS", name: "Fold to Steal",
    full: "Of the occasions on which the player was in the small or big blind and faced a single raise from the cutoff, button or small blind with no callers, the percentage in which they folded. The inverse of blind defence.",
    rate: (s) => s.blindDefense,
    invert: true,
  },
  {
    label: "CBet", name: "Continuation Bet",
    full: "Of the hands in which the player made the last raise before the flop and the action was checked to them on the flop (or they were first to act), the percentage in which they bet. The continuation bet carries the preflop aggression forward, whether or not the flop improved the hand.",
    rate: (s) => s.cBet,
  },
  {
    label: "FCB", name: "Fold to Continuation Bet",
    full: "Of the occasions on which the player faced a flop bet from the preflop raiser, where that bet was the first and only bet on the flop, the percentage in which they folded. A high figure means continuation bets against this player win the pot often.",
    rate: (s) => s.foldToCBet,
  },
  {
    label: "XR", name: "Check-Raise",
    full: "Of the occasions on which the player checked on a postflop street and then faced a bet on that same street, the percentage in which they raised. A check-raise is a deliberate show of strength, or a bluff disguised as one.",
    rate: (s) => s.checkRaise,
  },
  // Later streets and results.
  {
    label: "FtB", name: "Fold to Bet",
    full: "Of all the occasions on the flop, turn and river on which the player faced a bet or raise, the percentage in which they folded. A broad measure of how easily the player can be moved off a hand after the flop.",
    rate: (s) => s.foldToBet,
  },
  {
    label: "Agg", name: "Aggression Frequency",
    full: "Of the player's postflop actions that were bets, raises or calls, the percentage that were bets or raises. Checks and folds are excluded. A high figure marks a player who drives the betting; a low one, a player who mostly calls.",
    rate: (s) => s.aggression,
  },
  {
    label: "WWSF", name: "Won When Saw Flop",
    full: "Of the hands in which the player saw the flop, the percentage in which they finished the hand with more chips than they started it, whether by winning at showdown or by making every opponent fold.",
    rate: (s) => s.wwsf,
  },
  {
    label: "WTSD", name: "Went to Showdown",
    full: "Of the hands in which the player saw the flop, the percentage that they played through to a showdown, still holding cards when the hands were revealed. A high figure marks a player who is reluctant to fold once involved. In tournaments, hands all-in before the flop also count.",
    rate: (s) => s.wtsd,
  },
  {
    label: "W$SD", name: "Won Money at Showdown",
    full: "Of the hands the player took to showdown, the percentage in which they won chips. Read together with WTSD: a player who reaches showdown often but wins there rarely is calling too much.",
    rate: (s) => s.wonAtShowdown,
  },
];

/** A specialist's reputation: known around the circuit, so shown whatever See Skill says. */
function ExpertBadges({ player }: { player: Player }) {
  const e = expertiseOf(player);
  if (!e.holdem && !e.omaha && !e.omahaHiLo && !e.stud && !e.studHiLo && !e.razz) return null;
  return (
    <div className="expert-badges">
      {e.holdem && <span className="expert-badge" title="Enters more Hold'em events and plays them sharper than their everyday game">★ Hold'em expert</span>}
      {e.omaha && <span className="expert-badge expert-omaha" title="Pot-Limit Omaha and 5-card PLO: enters more of them and plays them sharper than their everyday game">★ Omaha expert</span>}
      {e.omahaHiLo && <span className="expert-badge expert-hilo" title="Omaha Hi-Lo and Big O: enters more of them and plays them sharper than their everyday game">★ Omaha Hi-Lo expert</span>}
      {e.stud && <span className="expert-badge expert-stud" title="Seven Card Stud: enters more of it and plays it sharper than their everyday game">★ Stud expert</span>}
      {e.studHiLo && <span className="expert-badge expert-stud" title="Seven Card Stud Hi-Lo 8 or Better: enters more of it and plays it sharper than their everyday game">★ Stud Hi-Lo expert</span>}
      {e.razz && <span className="expert-badge expert-razz" title="Razz: enters more of it and plays it sharper than their everyday game">★ Razz expert</span>}
    </div>
  );
}

export interface CardProfile {
  name: string;
  country: string;
  colors: PlayerColors;
  /** Pool player: shown with skills when See Skill is on. Absent for you. */
  player?: Player;
  /** Their bankroll in this world (yours in career mode). */
  bankroll?: number | null;
}

export function PlayerCard({
  profile,
  stats: seenStats,
  fullStats,
  scopeLabel,
  startWith = "seen",
  knockedOut,
  onViewHand,
  showSkills,
  onClose,
  note,
  extra,
}: {
  /** Another game's numbers (Blackjack), shown like the poker stats: a heading, a line or two on how they play, and stat tiles. */
  extra?: {
    readonly title: string;
    readonly sub?: string;
    readonly lines?: readonly string[];
    readonly tiles: readonly { readonly label: string; readonly value: string; readonly count?: string; readonly title?: string }[];
  };
  /** Your notes on this opponent: the text and where changes go (saved as you type). */
  note?: { text: string; onChange: (text: string) => void };
  profile: CardProfile;
  /** Live stats from the hands you sat at the same table, when See Stats is on. */
  stats: BotStats | null;
  /** Their whole tournament, every table. */
  fullStats?: BotStats | null;
  /** Which view opens first. */
  startWith?: "seen" | "full";
  /** What the stats cover, where it isn't a tournament ("This session" in a Quick Game: one table, so no switch). */
  scopeLabel?: string;
  /** For a player knocked out: the hand they went out on. */
  knockedOut?: {
    place: number;
    /** The winner: the hand is the one that won the tournament, `by` who they beat in it. */
    won?: boolean;
    label: string | null;
    clock: string | null;
    cards: string | null;
    by: string | null;
    handNumber: number | null;
    board?: string;
    level?: number;
  } | null;
  onViewHand?: (handNumber: number) => void;
  showSkills: boolean;
  onClose: () => void;
}) {
  const { player } = profile;
  const [view, setView] = useState<"seen" | "full">(fullStats ? startWith : "seen");
  const stats = view === "full" && fullStats ? fullStats : seenStats;
  const style = { "--main": profile.colors.main, "--accent": profile.colors.accent } as CSSProperties;
  const summary = stats ? summarize(stats) : null;
  return (
    <div className="card-backdrop" onClick={onClose}>
      <div className="player-card" style={style} onClick={(e) => e.stopPropagation()} role="dialog" aria-label={profile.name}>
        <header className="player-card-head">
          <div>
            <div className="player-card-name">
              {profile.name} <span className={`fi fi-${countryCode(profile.country)} flag`} />
            </div>
            <div className="player-card-sub">
              {profile.country}
              {player && showSkills && <> · {player.gender === "woman" ? "Woman" : "Man"} · {player.style} · #{player.id}</>}
            </div>
            {profile.bankroll != null && (
              <div className="player-card-bankroll" title="Their money for the series: buy-ins come off it, prizes go into it">
                Bankroll <b>${Math.round(profile.bankroll).toLocaleString("en-US")}</b>
              </div>
            )}
            {player && <ExpertBadges player={player} />}
          </div>
          {player && showSkills && (
            <div className="player-card-overall">
              <span>{player.overall}</span>
              <small>overall</small>
            </div>
          )}
          <button className="player-card-close" onClick={onClose} aria-label="Close">×</button>
        </header>
        <div className="player-card-body">
          {note && <NoteBox note={note} name={profile.name} />}
          {knockedOut && (
            <section className="knocked-out">
              <h3>{knockedOut.won ? "Champion · won the tournament" : `Knocked out · ${ordinal(knockedOut.place)}`}</h3>
              {knockedOut.label ? (
                <p>
                  Hand{" "}
                  {knockedOut.handNumber !== null && onViewHand ? (
                    <button className="link-button" onClick={() => onViewHand(knockedOut.handNumber!)}>{knockedOut.label}</button>
                  ) : (
                    knockedOut.label
                  )}
                  {knockedOut.clock && <> at {knockedOut.clock} on the tournament clock</>}
                  {knockedOut.level !== undefined && <>, level {knockedOut.level}</>}.
                  {knockedOut.cards && <> Holding {knockedOut.cards}</>}
                  {knockedOut.by && <>, {knockedOut.won ? "knocking out" : "against"} {knockedOut.by}</>}
                  {knockedOut.board && <>; board {knockedOut.board}</>}.
                </p>
              ) : (
                <p>The hand isn't in the log.</p>
              )}
            </section>
          )}
          {extra && (
            <section>
              <h3 className="stats-head">
                <span>
                  {extra.title}
                  {extra.sub && <small> · {extra.sub}</small>}
                </span>
              </h3>
              {extra.lines && extra.lines.length > 0 && (
                <ul className="player-card-lines">
                  {extra.lines.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
              )}
              <div className="stat-grid">
                {extra.tiles.map((t) => (
                  <div className="stat" key={t.label} title={t.title}>
                    <span className="stat-name">{t.label}</span>
                    <span className="stat-value">{t.value}</span>
                    <span className="stat-count">{t.count ?? ""}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
          {stats && summary && (
            <section>
              <h3 className="stats-head">
                <span>
                  {scopeLabel ?? (view === "full" ? "Whole tournament" : "At your table")}
                  <small> · {stats.hands} {stats.hands === 1 ? "hand" : "hands"}</small>
                </span>
                {fullStats && !scopeLabel && (
                  <span className="stats-switch" role="tablist">
                    <button className={view === "seen" ? "on" : ""} onClick={() => setView("seen")}>At your table</button>
                    <button className={view === "full" ? "on" : ""} onClick={() => setView("full")}>Whole tournament</button>
                  </span>
                )}
              </h3>
              <div className="stat-grid">
                {STATS.map((stat) => {
                  const r = stat.rate(stats);
                  const value = r.chances ? (stat.invert ? 1 - r.taken / r.chances : r.taken / r.chances) : null;
                  return (
                    <div className="stat" key={stat.label} title={`${stat.label} — ${stat.name}\n\n${stat.full}\n\nThis tournament: ${stat.invert ? r.chances - r.taken : r.taken} of ${r.chances} occasions.`}>
                      <span className="stat-name">{stat.label}</span>
                      <span className="stat-value">{value === null ? "–" : `${(value * 100).toFixed(2)}%`}</span>
                      <span className="stat-count">{r.chances ? `of ${r.chances}` : "no chances"}</span>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
          {player && showSkills &&
            SKILL_GROUPS.map((group) => (
              <section key={group.title}>
                <h3>
                  {group.title}
                  {group.note && <small> · {group.note}</small>}
                </h3>
                {group.skills.map(([name, label]) => (
                  <div className="skill-row" key={name}>
                    <span className="skill-label">{label}</span>
                    <span className="skill-bar">
                      <span style={{ width: `${player.skills[name]}%` }} />
                    </span>
                    <span className="skill-value">{player.skills[name]}</span>
                  </div>
                ))}
              </section>
            ))}
        </div>
      </div>
    </div>
  );
}

/** A notes box: saved as you type, kept for the next time you meet this player. */
function NoteBox({ note, name }: { note: { text: string; onChange: (text: string) => void }; name: string }) {
  const [text, setText] = useState(note.text);
  return (
    <section className="player-notes">
      <h3>
        Your notes <small>· saved as you type, there next time you meet {name.split(" ")[0]}</small>
      </h3>
      <textarea
        value={text}
        placeholder="e.g. 3-bets light from the button, folds to river bets…"
        rows={3}
        onChange={(e) => {
          setText(e.target.value);
          note.onChange(e.target.value);
        }}
        onKeyDown={(e) => e.stopPropagation()}
      />
    </section>
  );
}

function ordinal(n: number): string {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${suffix}`;
}

/**
 * Career mode screens: the series schedule (what's on today, what's coming,
 * what you've played), the career summary (bankroll graph, results, lifetime
 * stats, bracelet case) and game over when the bankroll can't cover an event.
 */
import { Lab } from "./Lab";
import { countryCode } from "../players/names";
import { PoyBracelet } from "./PoyBracelet";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import type { History } from "../career/scouting";
import { EventReview, HandList, Situations, Summary } from "./Situations";
import { GAME_NAMES, groupsOf, STAT_GAME_NAMES, studKey } from "../career/studStarts";
import { holeCardCount, isDrawGame } from "../engine/games";
import { isStud } from "../engine/stud";
import type { GameKind } from "../engine/games";
import { ScoutingReport } from "./Scouting";
import type { Player } from "../players/createPlayer";
import { loadEventHands } from "../career/handStore";
import { statGame, type HandRow, type StatGame } from "../career/handRows";
import {
  addStats,
  bankrollHistory,
  buildSchedule,
  dateText,
  FIRST_SERIES_YEAR,
  summarize,
  pendingOf,
  resultKey,
  type CalendarEvent,
  type Career,
  type EventResult,
  type Slot,
} from "../career/career";
import { emptyStats, type BotStats } from "../bots/skillStats";
import { addGrids, classAt, combos, emptyCell, GRID_RANKS, gridTotal, holdemGrid, type HandCell, type HandGrid } from "../career/analytics";
import { STATS } from "./PlayerCard";
import { GameTabs, heroStatsByGame, HowYouPlayed, scoutingGames, SituationsSection, useGamesPlayed, useMeasures, MeasuresNote, useRatings } from "./GameAnalytics";

const money = (n: number) => `${n < 0 ? "−" : ""}$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
/** " · entry 2 of 3" for a re-entered event's results. */
const entryTag = (r: EventResult) => (r.entry && (r.ofEntries ?? 1) > 1 ? ` · entry ${r.entry} of ${r.ofEntries}` : "");
const shortName = (name: string) => name.replace(/^#\d+\s*/, "").replace(/\s*\(.*\)$/, "");

function SlotCard({ slot, onEnter, onResume }: { slot: Slot; onEnter: (n: number) => void; onResume?: () => void }) {
  const { event: e, status, reason } = slot;
  const resumable = status === "playing" && !!onResume;
  const enterable = (status === "open" && reason === null) || resumable;
  const label =
    status === "open" ? (reason ?? `Take your seat →`) : resumable ? "In progress: continue →" : status === "played" ? "Played" : reason ?? "";
  return (
    <button
      className={`menu-event sched-slot sched-${resumable ? "resume" : status}`}
      disabled={!enterable}
      title={reason ?? undefined}
      onClick={() => (resumable ? onResume!() : onEnter(e.number))}
    >
      <div className="menu-event-top">
        <span className="menu-event-number">Event #{e.number}</span>
        <span className="menu-event-date">{dateText(slot.date, false)}</span>
      </div>
      <div className="menu-event-name">{shortName(e.name) || "To be announced"}</div>
      <div className="menu-event-facts">
        {e.buyIn > 0 && (
          <span>
            <b>{money(e.buyIn)}</b> buy-in
          </span>
        )}
      </div>
      <div className={`menu-event-go${status === "broke" ? " sched-reason" : ""}`}>{label}</div>
    </button>
  );
}

export function Schedule({
  career,
  calendar,
  onEnter,
  onNextDay,
  onCareer,
  onResume,
}: {
  career: Career;
  calendar: readonly CalendarEvent[];
  /** Sits you back down in the event you're in (its save). */
  onResume?: () => void;
  onEnter: (eventNumber: number) => void;
  onNextDay: (next: Career) => void;
  onCareer: () => void;
}) {
  const s = buildSchedule(calendar, career);
  const year = FIRST_SERIES_YEAR + career.season;
  const firstDate = (season: number) => buildSchedule(calendar, { ...career, season, today: "" }).today;
  const next = () => onNextDay(s.nextDay ? { ...career, today: s.nextDay } : { ...career, season: career.season + 1, today: firstDate(career.season + 1) });
  return (
    <div className="sched">
      <div className="sched-head">
        <div>
          <div className="sched-series">{year} Series</div>
          <div className="sched-today">{s.today ? dateText(s.today) : "No dates in the event sheet yet"}</div>
        </div>
        <div className="sched-actions">
          <button className="menu-back" onClick={onCareer}>
            Career →
          </button>
          <button
            className="btn btn-call"
            onClick={next}
            disabled={pendingOf(career).length > 0}
            title={pendingOf(career).length > 0 ? "Finish the event you're in first (Continue from the title screen)" : undefined}
          >
            {s.nextDay ? `Next day: ${dateText(s.nextDay, false)} →` : `Series over: on to ${year + 1} →`}
          </button>
        </div>
      </div>

      <h3 className="sched-h">Today</h3>
      {s.todays.length ? (
        <div className="menu-events">
          {s.todays.map((slot) => (
            <SlotCard key={slot.event.number} slot={slot} onEnter={onEnter} onResume={onResume} />
          ))}
        </div>
      ) : (
        <p className="sched-empty">No event starts today. Move on to the next day.</p>
      )}

      {s.upcoming.length > 0 && (
        <>
          <h3 className="sched-h">Coming up</h3>
          <div className="sched-list">
            {s.upcoming.map((slot) => (
              <div key={slot.event.number} className={`sched-row sched-${slot.status}`} title={slot.reason ?? undefined}>
                <span className="sched-date">{dateText(slot.date, false)}</span>
                <span className="sched-name">
                  #{slot.event.number} {shortName(slot.event.name)}
                </span>
                <span className="sched-note">{slot.status === "unplayable" ? "Coming soon" : slot.status === "broke" ? "Can't afford" : money(slot.event.buyIn)}</span>
              </div>
            ))}
          </div>
        </>
      )}

      <h3 className="sched-h">Played this series</h3>
      {s.played.length || s.missed.length ? (
        <div className="sched-list">
          {s.played.map((r) => (
            <div key={`p${r.eventNumber}`} className={`sched-row${r.prize > 0 ? " sched-cash" : ""}`}>
              <span className="sched-date">{dateText(r.date, false)}</span>
              <span className="sched-name">
                #{r.eventNumber} {shortName(r.eventName)}
                {entryTag(r)}
              </span>
              <span className="sched-note">
                {r.place === null ? "Left unfinished" : `${ordinal(r.place)} of ${r.fieldSize.toLocaleString("en-US")}`} · {r.prize > 0 ? `won ${money(r.prize)}` : `−${money(r.cost)}`}{r.bounties ? ` + ${money(r.bounties)} in bounties` : ""}
              </span>
            </div>
          ))}
          {s.missed.map((slot) => (
            <div key={`m${slot.event.number}`} className="sched-row sched-missed">
              <span className="sched-date">{dateText(slot.date, false)}</span>
              <span className="sched-name">
                #{slot.event.number} {shortName(slot.event.name)}
              </span>
              <span className="sched-note">Missed</span>
            </div>
          ))}
        </div>
      ) : (
        <p className="sched-empty">Nothing yet.</p>
      )}

      {s.comingSoon.length > 0 && (
        <>
          <h3 className="sched-h">Coming soon</h3>
          <p className="sched-empty">
            {s.comingSoon.length} more events aren't in the library yet (no date or details in the event sheet): #{s.comingSoon.slice(0, 12).join(", #")}
            {s.comingSoon.length > 12 ? " …" : ""}
          </p>
        </>
      )}
    </div>
  );
}

/** The bankroll after each event, as a line over a zero-based scale (or from just under the lowest point). */
function BankrollGraph({ career }: { career: Career }) {
  const points = bankrollHistory(career);
  const w = 640;
  const h = 200;
  const pad = { l: 64, r: 12, t: 12, b: 26 };
  const values = points.map((p) => p.bankroll);
  // Gridlines on round amounts: steps of 1, 2 or 5 times a power of ten, about four of them.
  const top = Math.max(...values, 1);
  const raw = top / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag;
  const max = Math.ceil(top / step) * step;
  const min = 0;
  const x = (i: number) => pad.l + (points.length === 1 ? 0 : (i / (points.length - 1)) * (w - pad.l - pad.r));
  const y = (v: number) => pad.t + (1 - (v - min) / (max - min)) * (h - pad.t - pad.b);
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step);
  const path = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.bankroll).toFixed(1)}`).join(" ");
  const start = career.startBankroll;
  return (
    <svg className="career-graph" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Bankroll after each event">
      {ticks.map((v) => (
        <g key={v}>
          <line x1={pad.l} x2={w - pad.r} y1={y(v)} y2={y(v)} className="career-grid" />
          <text x={pad.l - 8} y={y(v) + 4} textAnchor="end" className="career-axis">
            {money(v)}
          </text>
        </g>
      ))}
      <line x1={pad.l} x2={w - pad.r} y1={y(start)} y2={y(start)} className="career-start" />
      <path d={path} className="career-line" />
      {points.map((p, i) => (
        <g key={i}>
          <circle cx={x(i)} cy={y(p.bankroll)} r={4} className={p.bankroll >= start ? "career-dot up" : "career-dot down"}>
            <title>
              {p.label}: {money(p.bankroll)}
            </title>
          </circle>
          {(points.length <= 12 || i === 0 || i === points.length - 1) && (
            <text x={x(i)} y={h - 8} textAnchor="middle" className="career-axis">
              {p.label}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}

function Bracelet({ result }: { result: EventResult }) {
  return (
    <div className="bracelet" title={`${result.eventName}: won ${money(result.prize)} against ${result.fieldSize.toLocaleString("en-US")} entries`}>
      <PoyBracelet year={Number(result.date.slice(0, 4))} event={result.eventNumber} size={130} />
      <div className="bracelet-name">{shortName(result.eventName)}</div>
      <div className="bracelet-prize">{money(result.prize)}</div>
    </div>
  );
}

/** What the analytics page looks at: the whole career, one series (season), or one event. */
type Scope = { kind: "career" } | { kind: "season"; season: number } | { kind: "event"; index: number };

const pct = (taken: number, of: number, digits = 1) => (of ? `${((100 * taken) / of).toFixed(digits)}%` : "–");
const count = (n: number) => n.toLocaleString("en-US");
const bb = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 1 })} BB`;

/** A figure with what it's out of: "23.5%" over "290 of 1,234". */
export function Figure({ label, value, detail, title, tone }: { label: string; value: string; detail?: string; title?: string; tone?: "up" | "down" }) {
  return (
    <div className="career-tile" title={title}>
      <span className={tone === "up" ? "finish-up" : tone === "down" ? "finish-down" : undefined}>{value}</span>
      <small>{label}</small>
      {detail && <em className="career-detail">{detail}</em>}
    </div>
  );
}

type GridMetric = "net" | "perHand" | "played" | "won" | "dealt";
const METRICS: { id: GridMetric; label: string; note: string }[] = [
  { id: "net", label: "BB won", note: "Big blinds won or lost with the hand, in all (each hand's result ÷ that hand's big blind)." },
  { id: "perHand", label: "BB per hand", note: "Average big blinds won or lost each time you were dealt it." },
  { id: "played", label: "Played %", note: "How often you put money in before the flop voluntarily (VPIP for that hand)." },
  { id: "won", label: "Won %", note: "How often you finished the hand with more chips than you started it." },
  { id: "dealt", label: "Times dealt", note: "How often you were dealt it. Pairs come 6 ways in 1,326, suited 4, offsuit 12." },
];

/** The 13 × 13 starting-hand grid: A at the top left, pairs on the diagonal, suited above it, offsuit below. */
export function HandGridView({
  grid,
  onFilterHand,
  handsOf,
  openHand,
}: {
  grid: HandGrid;
  onFilterHand?: (cls: string) => void;
  /** The hands behind a square (when hand records exist), and opening one's history. */
  handsOf?: (cls: string) => HandRow[];
  openHand?: (row: HandRow) => void;
}) {
  const [metric, setMetric] = useState<GridMetric>("net");
  const [picked, setPicked] = useState<string | null>(null);
  const total = gridTotal(grid);
  const valueOf = (c: HandCell | undefined): number | null => {
    if (!c || !c.dealt) return null;
    switch (metric) {
      case "net":
        return c.netBb;
      case "perHand":
        return c.netBb / c.dealt;
      case "played":
        return c.played / c.dealt;
      case "won":
        return c.won / c.dealt;
      case "dealt":
        return c.dealt;
    }
  };
  const values = Object.values(grid).map(valueOf).filter((v): v is number => v !== null);
  const diverging = metric === "net" || metric === "perHand";
  const scale = Math.max(1e-9, ...values.map((v) => Math.abs(v)));
  const colour = (v: number | null): CSSProperties => {
    if (v === null) return {};
    // Results: green for won, red for lost, stronger with size. Rates and counts: gold, stronger with size.
    const s = Math.min(1, Math.abs(v) / scale);
    if (diverging) return { background: v >= 0 ? `rgba(47, 158, 91, ${0.15 + 0.75 * s})` : `rgba(214, 69, 69, ${0.15 + 0.75 * s})` };
    return { background: `rgba(217, 165, 33, ${0.12 + 0.78 * s})` };
  };
  const show = (v: number | null) => {
    if (v === null) return "";
    if (metric === "net") return `${v >= 0 ? "+" : "−"}${Math.abs(v) >= 100 ? Math.round(Math.abs(v)) : Math.abs(v).toFixed(1)}`;
    if (metric === "perHand") return `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(1)}`;
    if (metric === "dealt") return String(v);
    return `${Math.round(v * 100)}%`;
  };
  const cell = picked ? (grid[picked] ?? emptyCell()) : null;
  const expected = picked ? (total.dealt * combos(picked)) / 1326 : 0;
  return (
    <div className="hand-grid-wrap">
      <div className="hand-grid-metrics" role="radiogroup" aria-label="What the grid shows">
        {METRICS.map((m) => (
          <button key={m.id} role="radio" aria-checked={metric === m.id} className={metric === m.id ? "on" : ""} onClick={() => setMetric(m.id)} title={m.note}>
            {m.label}
          </button>
        ))}
      </div>
      <p className="career-note">{METRICS.find((m) => m.id === metric)!.note} Click a hand for its numbers.</p>
      <div className="hand-grid-body">
        <div className="hand-grid" role="grid" aria-label="Starting hands">
          {GRID_RANKS.map((_, row) =>
            GRID_RANKS.map((__, col) => {
              const cls = classAt(row, col);
              const c = grid[cls];
              const v = valueOf(c);
              return (
                <button
                  key={cls}
                  role="gridcell"
                  className={`hand-cell${row === col ? " pair" : row < col ? " suited" : " offsuit"}${picked === cls ? " picked" : ""}${v === null ? " none" : ""}`}
                  style={colour(v)}
                  onClick={() => setPicked(picked === cls ? null : cls)}
                  title={c ? `${cls}: dealt ${c.dealt}, played ${c.played}, won ${c.won}, ${bb(c.netBb)}` : `${cls}: never dealt`}
                >
                  <span className="hand-cell-name">{cls}</span>
                  <span className="hand-cell-value">{show(v)}</span>
                </button>
              );
            }),
          )}
        </div>
        <div className="hand-detail">
          {cell && picked ? (
            <>
              <div className="hand-detail-name">{picked}</div>
              <div className="hand-detail-sub">
                {picked.length === 2 ? "Pair" : picked.endsWith("s") ? "Suited" : "Offsuit"} · {combos(picked)} of 1,326 deals
              </div>
              <dl>
                <dt>Dealt</dt>
                <dd>
                  {count(cell.dealt)} <small>(expected about {expected.toFixed(1)} in {count(total.dealt)} hands)</small>
                </dd>
                <dt>Played</dt>
                <dd>
                  {pct(cell.played, cell.dealt)} <small>{cell.played} of {cell.dealt}</small>
                </dd>
                <dt>Raised preflop</dt>
                <dd>
                  {pct(cell.raised, cell.dealt)} <small>{cell.raised} of {cell.dealt}</small>
                </dd>
                <dt>Won the hand</dt>
                <dd>
                  {pct(cell.won, cell.dealt)} <small>{cell.won} of {cell.dealt}</small>
                </dd>
                <dt>Showdowns won</dt>
                <dd>
                  {pct(cell.showdownsWon, cell.showdowns)} <small>{cell.showdownsWon} of {cell.showdowns}</small>
                </dd>
                <dt>Result</dt>
                <dd className={cell.netBb >= 0 ? "finish-up" : "finish-down"}>
                  {bb(cell.netBb)} <small>{cell.dealt ? `${bb(cell.netBb / cell.dealt)} a hand` : ""}</small>
                </dd>
              </dl>
              {onFilterHand && (
                <button className="menu-back hand-detail-filter" onClick={() => onFilterHand(picked)}>
                  Filter everything to {picked} →
                </button>
              )}
            </>
          ) : (
            <div className="hand-detail-empty">
              <b>{count(total.dealt)}</b> hands dealt, <b>{Object.keys(grid).length}</b> of 169 starting hands seen.
              <br />
              Pairs run down the diagonal, suited hands sit above it and offsuit hands below.
            </div>
          )}
        </div>
      </div>
      {picked && handsOf && openHand && (
        <div className="hand-history-list">
          <h4 className="review-h">Your {picked} hands · click one for the full hand history</h4>
          <HandList rows={handsOf(picked)} onOpen={openHand} />
        </div>
      )}
    </div>
  );
}

/** What each game's starting hand is, for the note over its table. */
function startsNote(game: GameKind): string {
  if (isStud(game)) return "Your first three cards (two down, one up), grouped. Results are in small bets, each hand in its own level's small bet. Click a group for its hands.";
  if (isDrawGame(game)) return "Your five cards as dealt, before any draw, grouped. Results are in big blinds, each hand in its own level's big blind. Click a group for its hands.";
  return `Your ${holeCardCount(game)} hole cards, grouped. Results are in big blinds, each hand in its own level's big blind. Click a group for its hands.`;
}

/**
 * Starting hands in groups, for every game but Hold'em (which has the 13 × 13
 * grid): one line per group (best first), how often you were dealt it, played
 * it, raised with it, won, and your result. Click a group for its hands.
 */
export function StudStartsView({
  game,
  grid,
  onFilterHand,
  handsOf,
  openHand,
}: {
  game: GameKind;
  /** By group name (from hand records), or by "game:group" (career totals). */
  grid: HandGrid;
  onFilterHand?: (cls: string) => void;
  handsOf?: (cls: string) => HandRow[];
  openHand?: (row: HandRow) => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const cellOf = (g: string) => grid[g] ?? grid[studKey(game, g)];
  const groups = groupsOf(game) ?? [];
  const stud = isStud(game);
  const scale = Math.max(1e-9, ...groups.map((g) => Math.abs(cellOf(g)?.netBb ?? 0)));
  const sb = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 1 })} ${stud ? "SB" : "BB"}`;
  const dealt = groups.reduce((s, g) => s + (cellOf(g)?.dealt ?? 0), 0);
  return (
    <div className="stud-starts">
      <p className="career-note">{startsNote(game)}</p>
      <table className="lb-table stud-starts-table">
        <thead>
          <tr>
            <th>Starting hand</th>
            <th className="lb-num">Dealt</th>
            <th className="lb-num">Played</th>
            <th className="lb-num">{stud ? "Completed or raised" : "Raised"}</th>
            <th className="lb-num">Won</th>
            <th className="lb-num">Showdowns won</th>
            <th>Result</th>
            <th className="lb-num">Per hand</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => {
            const c = cellOf(g) ?? emptyCell();
            const w = Math.min(1, Math.abs(c.netBb) / scale);
            return (
              <tr key={g} className={`lb-open${picked === g ? " lb-hero" : ""}${c.dealt ? "" : " lb-muted"}`} onClick={() => setPicked(picked === g ? null : g)}>
                <td>{g}</td>
                <td className="lb-num">
                  {count(c.dealt)} <small className="lb-muted">{dealt ? `${((100 * c.dealt) / dealt).toFixed(0)}%` : ""}</small>
                </td>
                <td className="lb-num">{pct(c.played, c.dealt)}</td>
                <td className="lb-num">{pct(c.raised, c.dealt)}</td>
                <td className="lb-num">{pct(c.won, c.dealt)}</td>
                <td className="lb-num">{pct(c.showdownsWon, c.showdowns)}</td>
                <td>
                  <span className="stud-bar">
                    <i className={c.netBb >= 0 ? "up" : "down"} style={{ width: `${w * 100}%` }} />
                  </span>
                  <span className={c.netBb >= 0 ? "finish-up" : "finish-down"}>{c.dealt ? sb(c.netBb) : ""}</span>
                </td>
                <td className="lb-num">{c.dealt ? sb(c.netBb / c.dealt) : "–"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {picked && onFilterHand && (
        <button className="menu-back hand-detail-filter" onClick={() => onFilterHand(picked)}>
          Filter everything to {picked} →
        </button>
      )}
      {picked && handsOf && openHand && (
        <div className="hand-history-list">
          <h4 className="review-h">Your {picked} hands · click one for the full hand history</h4>
          <HandList rows={handsOf(picked)} onOpen={openHand} />
        </div>
      )}
    </div>
  );
}

/** How you played: counts and every stat with what it's out of. */
export function PlayStats({
  stats,
  grid,
  statsOnly,
  hide = [],
}: {
  stats: BotStats;
  grid: HandGrid;
  /** Only the stat list (the counts shown elsewhere). */
  statsOnly?: boolean;
  /** Stats (by label) that mean nothing in this game. */
  hide?: readonly string[];
}) {
  const g = gridTotal(grid);
  const hasGrid = g.dealt > 0;
  return (
    <>
      {!statsOnly && <div className="career-tiles">
        <Figure label="Hands dealt" value={count(stats.hands)} title="Every hand you were dealt cards in" />
        <Figure label="Hands played" value={count(stats.vpip.taken)} detail={`${pct(stats.vpip.taken, stats.vpip.chances)} of ${count(stats.vpip.chances)}`} title="Put money in before the flop voluntarily" />
        <Figure label="Hands won" value={count(stats.handsWon)} detail={`${pct(stats.handsWon, stats.hands)} of ${count(stats.hands)}`} title="Finished the hand with more chips than you started it" />
        <Figure label="Saw the flop" value={count(stats.wtsd.chances)} detail={`${pct(stats.wtsd.chances, stats.hands)} of ${count(stats.hands)}`} />
        <Figure label="Showdowns" value={count(stats.wtsd.taken)} detail={`${pct(stats.wtsd.taken, stats.wtsd.chances)} of ${count(stats.wtsd.chances)} flops`} />
        <Figure label="Showdowns won" value={count(stats.wonAtShowdown.taken)} detail={`${pct(stats.wonAtShowdown.taken, stats.wonAtShowdown.chances)} of ${count(stats.wonAtShowdown.chances)}`} />
        {hasGrid && (
          <>
            <Figure label="Result" value={bb(g.netBb)} tone={g.netBb >= 0 ? "up" : "down"} detail={`over ${count(g.dealt)} hands`} title="Chips won or lost, each hand in its own big blinds" />
            <Figure label="BB per 100 hands" value={((g.netBb / g.dealt) * 100).toFixed(1)} tone={g.netBb >= 0 ? "up" : "down"} title="The usual win rate: big blinds won per 100 hands dealt" />
          </>
        )}
      </div>}
      <div className="career-stats">
        {STATS.filter((st) => !hide.includes(st.label)).map((st) => {
          const r = st.rate(stats);
          const taken = st.invert ? r.chances - r.taken : r.taken;
          return (
            <div key={st.label} className="career-stat" title={`${st.name}\n\n${st.full}`}>
              <span className="career-stat-label">{st.label}</span>
              <span className="career-stat-value">{pct(taken, r.chances)}</span>
              <span className="career-stat-count">{r.chances ? `${count(taken)} of ${count(r.chances)}` : "no chances yet"}</span>
            </div>
          );
        })}
      </div>
    </>
  );
}

export const sumStats = (list: readonly (BotStats | undefined)[]) => list.reduce<BotStats>((t, s) => (s ? addStats(t, s) : t), emptyStats());

export function CareerScreen({
  profileId,
  career,
  name,
  plate,
  onBack,
  pool,
}: {
  profileId: string;
  career: Career;
  name: string;
  plate: CSSProperties;
  onBack: () => void;
  /** The player pool, for placing your Overall among real players (null while it loads). */
  pool: readonly Player[] | null;
}) {
  const [scope, setScope] = useState<Scope>({ kind: "career" });
  // Every stored hand of the events in view (kept apart from the profile, compressed), loaded as the scope changes.
  const [rows, setRows] = useState<{ key: string; rows: HandRow[] } | null>(null);
  const seasons = [...new Set(career.results.map((r) => r.season))].sort((a, b) => a - b);
  const event = scope.kind === "event" ? career.results[scope.index] : undefined;
  const results = scope.kind === "career" ? career.results : scope.kind === "season" ? career.results.filter((r) => r.season === scope.season) : event ? [event] : [];
  const scopeKey = `${scope.kind}:${scope.kind === "season" ? scope.season : scope.kind === "event" ? scope.index : ""}:${career.results.length}`;
  useEffect(() => {
    let live = true;
    void Promise.all(results.map((r) => loadEventHands(profileId, resultKey(r)))).then((lists) => live && setRows({ key: scopeKey, rows: lists.flat() }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeKey, profileId]);
  const allRows = rows?.key === scopeKey ? rows.rows : null;
  // Which game to look at: every game together, or one. Offered once your hands span more than one game; everything below follows it.
  const [game, setGame] = useState<StatGame | null>(null);
  const gamesPlayed = useGamesPlayed(allRows);
  const onlyGame = gamesPlayed.length === 1 ? gamesPlayed[0]![0] : null;
  const viewGame = game && gamesPlayed.some(([g]) => g === game) ? game : onlyGame;
  // Kept as the same list between renders: the accuracy run-outs (`useMeasures`) start over whenever it's a new one,
  // and a new one every render meant starting over after every progress update, for as long as the page was open.
  const handRows = useMemo(() => (allRows && viewGame ? allRows.filter((r) => statGame(r) === viewGame) : allRows), [allRows, viewGame]);
  const byGame = useMemo(() => heroStatsByGame(allRows ?? []), [allRows]);
  // What your hand histories and career add to the scouting report (the skills no stat shows).
  const ratingOf = useRatings(pool);
  const [measures, measuresProgress] = useMeasures(handRows);
  const history = useMemo<History>(() => {
    // Each event's buy-in against the bankroll just before it (re-entries left out: the event was already chosen).
    const buyIns: { buyIn: number; bankrollBefore: number }[] = [];
    let before = career.startBankroll;
    for (const r of career.results) {
      if (results.includes(r) && (r.entry === undefined || r.entry === 1)) buyIns.push({ buyIn: r.buyIn, bankrollBefore: before });
      before = r.bankrollAfter;
    }
    const reEntries = results.flatMap((r) => r.reEntryChoices ?? []);
    return { measures, buyIns, reEntries };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measures, scopeKey]);
  const stats = scope.kind === "career" ? career.stats : scope.kind === "season" ? sumStats(results.map((r) => r.stats)) : (event?.stats ?? emptyStats());
  const grid = scope.kind === "career" ? (career.grid ?? addGrids(...results.map((r) => r.grid))) : addGrids(...results.map((r) => r.grid));
  // A series on its own: its bankroll graph starts where the bankroll stood before its first event.
  const before = results[0] ? career.results[career.results.indexOf(results[0]) - 1] : undefined;
  const sub: Career = scope.kind === "season" ? { ...career, results, startBankroll: before?.bankrollAfter ?? career.startBankroll } : career;
  const s = summarize(sub);
  const bracelets = results.filter((r) => r.bracelet);
  // Your Player of the Year bracelets (the whole career, or the series looked at).
  const poyWins = (career.poy ?? []).filter((y) => y.heroRank === 1 && (scope.kind === "career" || (scope.kind === "season" && y.season === scope.season)));
  const title = scope.kind === "career" ? "Career" : scope.kind === "season" ? `${FIRST_SERIES_YEAR + scope.season} series` : event ? `#${event.eventNumber} ${shortName(event.eventName)}${entryTag(event)}` : "";
  const tiles: [string, string, string?][] = [
    ...(scope.kind === "career" ? ([["Bankroll", money(career.bankroll), `Started at ${money(career.startBankroll)}`]] as [string, string, string?][]) : []),
    ["Profit", `${s.profit >= 0 ? "+" : ""}${money(s.profit)}`, "Prizes won minus buy-ins paid"],
    ["ROI", s.roi === null ? "–" : `${s.roi >= 0 ? "+" : ""}${(s.roi * 100).toFixed(1)}%`, `${money(s.profit)} ÷ ${money(s.spent)} paid`],
    ["Events", String(s.events), `${s.entries} entries in all`],
    ["Cashes", s.entries ? `${s.cashes} of ${s.entries}` : "0", s.entries ? `${pct(s.cashes, s.entries, 0)} of entries` : undefined],
    ["Winnings", money(s.winnings), "All prizes won"],
    ["Buy-ins paid", money(s.spent), `${s.entries} entries`],
    ["Biggest score", s.biggest ? money(s.biggest.prize) : "–", s.biggest ? `${ordinal(s.biggest.place!)} in #${s.biggest.eventNumber}` : undefined],
    ["Final tables", s.entries ? `${s.finalTables} of ${s.entries}` : "0", "per entry"],
    ["Bracelets", String(s.bracelets)],
  ];
  return (
    <div className="career">
      <div className="career-title">
        <div className="plate plate-hero menu-plate" style={plate}>
          <div className="plate-name">
            <span className="plate-name-text">{name}</span>
          </div>
          <div className="plate-action">{money(career.bankroll)}</div>
        </div>
        <span className="career-since">
          {career.restarts > 0 ? `Career ${career.restarts + 1} · ` : ""}
          {FIRST_SERIES_YEAR + career.season} series
        </span>
      </div>

      <div className="career-scope">
        <button className={scope.kind === "career" ? "on" : ""} onClick={() => setScope({ kind: "career" })}>
          Career
        </button>
        {seasons.map((season) => (
          <button key={season} className={scope.kind === "season" && scope.season === season ? "on" : ""} onClick={() => setScope({ kind: "season", season })}>
            {FIRST_SERIES_YEAR + season} series
          </button>
        ))}
        <select
          className={scope.kind === "event" ? "on" : ""}
          value={scope.kind === "event" ? scope.index : ""}
          onChange={(e) => e.target.value !== "" && setScope({ kind: "event", index: Number(e.target.value) })}
          aria-label="One event"
        >
          <option value="">One event…</option>
          {career.results.map((r, i) => (
            <option key={i} value={i}>
              {r.date.slice(0, 4)} #{r.eventNumber} {shortName(r.eventName)}
              {entryTag(r)} ({r.place === null ? "unfinished" : ordinal(r.place)})
            </option>
          ))}
        </select>
      </div>
      <h2 className="career-scope-title">{title}</h2>

      {event ? (
        <div className="career-tiles">
          <Figure label="Finish" value={event.place === null ? "Unfinished" : ordinal(event.place)} detail={`of ${count(event.fieldSize)} entries`} />
          <Figure label="Prize" value={event.prize ? money(event.prize) : "–"} tone={event.prize ? "up" : undefined} />
          <Figure label="Paid" value={money(event.cost)} detail={`${event.entries} ${event.entries === 1 ? "entry" : "entries"} × ${money(event.buyIn)}`} />
          {event.bounties ? <Figure label="Bounties" value={money(event.bounties)} tone="up" /> : null}
          <Figure label="Profit" value={`${event.prize + (event.bounties ?? 0) - event.cost >= 0 ? "+" : ""}${money(event.prize + (event.bounties ?? 0) - event.cost)}`} tone={event.prize + (event.bounties ?? 0) > event.cost ? "up" : "down"} />
          <Figure label="Date" value={dateText(event.date, false)} detail={event.date.slice(0, 4)} />
          <Figure label="Bankroll after" value={money(event.bankrollAfter)} />
        </div>
      ) : (
        <div className="career-tiles">
          {tiles.map(([label, value, note]) => (
            <Figure key={label} label={label} value={value} detail={note} />
          ))}
        </div>
      )}

      {!event && (
        <section className="career-section">
          <h3>Bankroll</h3>
          <BankrollGraph career={sub} />
          <p className="career-note">
            The bankroll after each event (dashed line: where {scope.kind === "season" ? "the series" : "you"} started). Buy-ins come off it when you pay them; prizes go in as soon as your finish is settled (out once registration has closed).
          </p>
        </section>
      )}

      {!event && (
        <section className="career-section">
          <h3>Bracelet case</h3>
          {bracelets.length || poyWins.length ? (
            <div className="bracelet-case">
              {poyWins.map((y) => (
                <div key={`poy-${y.season}`} className="bracelet bracelet-poy" title={`${FIRST_SERIES_YEAR + y.season} Player of the Year: ${y.winnerPoints.toLocaleString("en-US")} points, ahead of ${(y.players - 1).toLocaleString("en-US")} others`}>
                  <PoyBracelet year={FIRST_SERIES_YEAR + y.season} name={y.winner} size={170} />
                  <div className="bracelet-name">Player of the Year</div>
                  <div className="bracelet-prize">{y.winnerPoints.toLocaleString("en-US")} points</div>
                </div>
              ))}
              {bracelets.map((r) => (
                <Bracelet key={`${r.season}-${r.eventNumber}`} result={r} />
              ))}
            </div>
          ) : (
            <div className="bracelet-case empty">Empty, for now. Win an event to put a bracelet here.</div>
          )}
        </section>
      )}

      {!event && (career.poy ?? []).some((y) => scope.kind === "career" || (scope.kind === "season" && y.season === scope.season)) && (
        <section className="career-section">
          <h3>Player of the Year</h3>
          <table className="lb-table poy-history">
            <thead>
              <tr>
                <th>Series</th>
                <th>Winner</th>
                <th className="lb-num">Points</th>
                <th className="lb-num">You</th>
                <th className="lb-num">Your points</th>
              </tr>
            </thead>
            <tbody>
              {(career.poy ?? [])
                .filter((y) => scope.kind === "career" || (scope.kind === "season" && y.season === scope.season))
                .map((y) => (
                  <tr key={y.season} className={y.heroRank === 1 ? "lb-hero" : ""}>
                    <td>{FIRST_SERIES_YEAR + y.season}</td>
                    <td className="lb-name">
                      {y.heroRank === 1 ? "🏆 You" : y.winner} {y.heroRank !== 1 && y.winnerCountry ? <span className={`fi fi-${countryCode(y.winnerCountry)} flag`} title={y.winnerCountry} /> : null}
                    </td>
                    <td className="lb-num">{y.winnerPoints.toLocaleString("en-US")}</td>
                    <td className="lb-num">{y.heroRank ? `${ordinalNum(y.heroRank)} of ${y.players.toLocaleString("en-US")}` : "–"}</td>
                    <td className="lb-num">{y.heroPoints !== undefined ? y.heroPoints.toLocaleString("en-US") : "–"}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </section>
      )}

      <GameTabs games={gamesPlayed} game={viewGame} onGame={setGame} />

      <section className="career-section">
        <h3>Scouting report{viewGame && gamesPlayed.length > 1 ? ` · ${STAT_GAME_NAMES[viewGame]}` : gamesPlayed.length > 1 ? " · all games" : ""}</h3>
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
          empty={<p className="career-note">No hands yet{event && !event.stats ? " (this event was played before analytics were recorded)" : ""}.</p>}
        />
      </section>

      <section className="career-section">
        <h3>The Lab{viewGame && gamesPlayed.length > 1 ? ` · ${STAT_GAME_NAMES[viewGame]}` : gamesPlayed.length > 1 ? " · all games" : ""}</h3>
        <Lab rows={allRows} game={viewGame} games={gamesPlayed} ratingOf={ratingOf} />
      </section>

      {event && handRows && handRows.length > 0 && (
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

      {!event && (
        <section className="career-section">
          <h3>Results</h3>
          {results.length ? (
            <table className="lb-table career-results">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Event</th>
                  <th>Finish</th>
                  <th className="lb-num">Hands</th>
                  <th className="lb-num">Paid</th>
                  <th className="lb-num">Won</th>
                  <th className="lb-num">Bankroll</th>
                </tr>
              </thead>
              <tbody>
                {[...results].reverse().map((r) => (
                  <tr
                    key={`${r.season}-${r.eventNumber}-${r.finishedAt}`}
                    className={`lb-open${r.bracelet ? " lb-hero" : ""}`}
                    onClick={() => setScope({ kind: "event", index: career.results.indexOf(r) })}
                    title="Open this event's analytics"
                  >
                    <td>{dateText(r.date)}</td>
                    <td>
                      #{r.eventNumber} {shortName(r.eventName)}
                      {entryTag(r)}
                    </td>
                    <td>
                      {r.place === null ? "Left unfinished" : `${ordinal(r.place)} of ${r.fieldSize.toLocaleString("en-US")}`}
                      {r.bracelet ? " · Bracelet" : r.finalTable ? " · Final table" : ""}
                    </td>
                    <td className="lb-num">{r.stats ? count(r.stats.hands) : "–"}</td>
                    <td className="lb-num">
                      {money(r.cost)}
                      {r.entries > 1 ? ` (${r.entries} entries)` : ""}
                    </td>
                    <td className={`lb-num${r.prize > 0 ? " finish-up" : ""}`}>{r.prize > 0 ? money(r.prize) : "–"}</td>
                    <td className="lb-num">{money(r.bankrollAfter)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="career-note">No events played yet.</p>
          )}
        </section>
      )}

    </div>
  );
}

/** Broke: the bankroll can't cover the cheapest event. */
export function GameOver({ career, cheapest, onRestart, onCareer }: { career: Career; cheapest: number; onRestart: () => void; onCareer: () => void }) {
  const s = summarize(career);
  return (
    <div className="busto">
      <div className="busto-title">Busto</div>
      <p className="busto-text">
        Your bankroll is down to {money(career.bankroll)}, and the cheapest event costs {money(cheapest)}. That's the end of this career: {s.events}{" "}
        {s.events === 1 ? "event" : "events"}, {s.cashes} {s.cashes === 1 ? "cash" : "cashes"}, {s.profit >= 0 ? "+" : ""}
        {money(s.profit)} in all.
      </p>
      <div className="moment-buttons">
        <button className="btn btn-raise" onClick={onRestart}>
          Start a new career with {money(career.startBankroll)}
        </button>
        <button className="btn btn-call" onClick={onCareer}>
          Look back at this career
        </button>
      </div>
      <p className="career-note">A new career keeps your player and starting bankroll; this career's results and stats are cleared.</p>
    </div>
  );
}

function ordinalNum(n: number): string {
  return `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
}

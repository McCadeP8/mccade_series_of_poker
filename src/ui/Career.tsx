/**
 * Career mode screens: the series schedule (what's on today, what's coming,
 * what you've played), the career summary (bankroll graph, results, lifetime
 * stats, bracelet case) and game over when the bankroll can't cover an event.
 */
import type { CSSProperties } from "react";
import {
  bankrollHistory,
  buildSchedule,
  dateText,
  FIRST_SERIES_YEAR,
  summarize,
  type CalendarEvent,
  type Career,
  type EventResult,
  type Slot,
} from "../career/career";
import { ratio } from "../bots/skillStats";
import { STATS } from "./PlayerCard";

const money = (n: number) => `${n < 0 ? "−" : ""}$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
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
            disabled={!!career.active}
            title={career.active ? "Finish the event you're in first (Continue from the title screen)" : undefined}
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
              </span>
              <span className="sched-note">
                {r.place === null ? "Left unfinished" : `${ordinal(r.place)} of ${r.fieldSize.toLocaleString("en-US")}`} · {r.prize > 0 ? `won ${money(r.prize)}` : `−${money(r.cost)}`}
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
      <div className="bracelet-band" aria-hidden="true" />
      <div className="bracelet-face">
        <span className="bracelet-year">{result.date.slice(0, 4)}</span>
        <span className="bracelet-event">#{result.eventNumber}</span>
      </div>
      <div className="bracelet-name">{shortName(result.eventName)}</div>
      <div className="bracelet-prize">{money(result.prize)}</div>
    </div>
  );
}

export function CareerScreen({ career, name, plate, onBack }: { career: Career; name: string; plate: CSSProperties; onBack: () => void }) {
  const s = summarize(career);
  const bracelets = career.results.filter((r) => r.bracelet);
  const stats = career.stats;
  const tiles: [string, string, string?][] = [
    ["Bankroll", money(career.bankroll), `Started at ${money(career.startBankroll)}`],
    ["Profit", `${s.profit >= 0 ? "+" : ""}${money(s.profit)}`, "Prizes won minus buy-ins paid"],
    ["ROI", s.roi === null ? "–" : `${s.roi >= 0 ? "+" : ""}${(s.roi * 100).toFixed(1)}%`, "Profit divided by buy-ins paid"],
    ["Events", String(s.events), `${s.entries} entries, re-entries included`],
    ["Cashes", s.events ? `${s.cashes} (${Math.round((100 * s.cashes) / s.events)}%)` : "0", "Events that paid you"],
    ["Winnings", money(s.winnings), "All prizes won"],
    ["Biggest score", s.biggest ? money(s.biggest.prize) : "–", s.biggest ? `${ordinal(s.biggest.place!)} in #${s.biggest.eventNumber}` : undefined],
    ["Final tables", String(s.finalTables)],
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

      <div className="career-tiles">
        {tiles.map(([label, value, note]) => (
          <div key={label} className="career-tile" title={note}>
            <span>{value}</span>
            <small>{label}</small>
          </div>
        ))}
      </div>

      <section className="career-section">
        <h3>Bankroll</h3>
        <BankrollGraph career={career} />
        <p className="career-note">The bankroll after each event (dashed line: where you started). Buy-ins come off it when you pay them; prizes go in when the event ends.</p>
      </section>

      <section className="career-section">
        <h3>Bracelet case</h3>
        {bracelets.length ? (
          <div className="bracelet-case">
            {bracelets.map((r) => (
              <Bracelet key={`${r.season}-${r.eventNumber}`} result={r} />
            ))}
          </div>
        ) : (
          <div className="bracelet-case empty">Empty, for now. Win an event to put a bracelet here.</div>
        )}
      </section>

      <section className="career-section">
        <h3>Results</h3>
        {career.results.length ? (
          <table className="lb-table career-results">
            <thead>
              <tr>
                <th>Date</th>
                <th>Event</th>
                <th>Finish</th>
                <th className="lb-num">Paid</th>
                <th className="lb-num">Won</th>
                <th className="lb-num">Bankroll</th>
              </tr>
            </thead>
            <tbody>
              {[...career.results].reverse().map((r) => (
                <tr key={`${r.season}-${r.eventNumber}-${r.finishedAt}`} className={r.bracelet ? "lb-hero" : ""}>
                  <td>{dateText(r.date)}</td>
                  <td>
                    #{r.eventNumber} {shortName(r.eventName)}
                  </td>
                  <td>
                    {r.place === null ? "Left unfinished" : `${ordinal(r.place)} of ${r.fieldSize.toLocaleString("en-US")}`}
                    {r.bracelet ? " · Bracelet" : r.finalTable ? " · Final table" : ""}
                  </td>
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

      <section className="career-section">
        <h3>Lifetime stats</h3>
        {stats.hands ? (
          <>
            <p className="career-note">
              Over {stats.hands.toLocaleString("en-US")} hands you were dealt, every event added up. Hover a stat for what it means.
            </p>
            <div className="finish-grid">
              {STATS.map((st) => {
                const r = st.rate(stats);
                return (
                  <div key={st.label} title={`${st.name}: ${st.full}`}>
                    <span>{r.chances ? `${(ratio(r) * 100).toFixed(1)}%` : "–"}</span>
                    <small>{st.label}</small>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <p className="career-note">Your stats start with your first hand.</p>
        )}
      </section>

      <button className="menu-back" onClick={onBack}>
        ← Back to the schedule
      </button>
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

/**
 * A finished event's dashboard, opened from its tile on the schedule: the
 * field (entries, re-entries, prize pool, the winner and the winning hand),
 * when people entered, how the field shrank and the average stack grew, when
 * the money and the final table came, each day's end, the hands worth
 * remembering (biggest pots, bad beats, best hands), and how you did.
 */
import { createPortal } from "react-dom";
import type { EventDef } from "../events/library";
import type { Career } from "../career/career";
import type { WorldEvent } from "../series/store";
import type { HandHighlight } from "../series/review";
import { clockParts, type EventTimes } from "../series/timetable";
import { LineChart } from "./Situations";

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const count = (n: number) => Math.round(n).toLocaleString("en-US");
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
const SUIT = { c: "♣", d: "♦", h: "♥", s: "♠" } as const;
const RANK: Record<string, string> = { T: "10" };

/** "As Kd" as cards with suit symbols, red suits coloured. */
function Cards({ text }: { text: string }) {
  if (!text) return <span className="dash-muted">–</span>;
  return (
    <span className="dash-cards">
      {text.split(" ").filter(Boolean).map((c, i) => {
        const suit = c.slice(-1) as keyof typeof SUIT;
        const rank = c.slice(0, -1);
        return (
          <span key={i} className={`dash-card${suit === "h" || suit === "d" ? " red" : ""}`}>
            {RANK[rank] ?? rank}
            {SUIT[suit] ?? suit}
          </span>
        );
      })}
    </span>
  );
}

function HandCard({ h, kind }: { h: HandHighlight; kind: "pot" | "beat" | "best" }) {
  const loser = kind === "beat" ? h.players.find((p) => !p.won && (p.equity ?? 0) >= 0.7) : undefined;
  return (
    <div className="dash-hand">
      <div className="dash-hand-top">
        <span>Hand {h.label}</span>
        <span>
          Level {h.level} · pot {count(h.potChips)} ({Math.round(h.potChips / Math.max(1, h.bigBlind))} BB)
        </span>
      </div>
      {loser && (
        <div className="dash-hand-note">
          {loser.name} was {Math.round((loser.equity ?? 0) * 100)}% to win when the money went in, and lost.
        </div>
      )}
      {h.players.map((p, i) => (
        <div key={i} className={`dash-hand-player${p.won ? " won" : ""}`}>
          <span className="dash-hand-name">
            {p.name}
            {p.place ? <small> · out {ordinal(p.place)}</small> : null}
          </span>
          <Cards text={p.cards} />
          <span className="dash-muted">
            {p.made ?? ""}
            {p.equity !== undefined ? ` · ${Math.round(p.equity * 100)}%` : ""}
          </span>
          <span className="dash-hand-result">{p.won ? "won" : ""}</span>
        </div>
      ))}
      <div className="dash-hand-board">
        Board <Cards text={h.board} />
      </div>
    </div>
  );
}

/** Entries in each level, first entries and re-entries stacked. */
function EntryBars({ data }: { data: readonly { level: number; first: number; reEntries: number }[] }) {
  const w = 720;
  const h = 180;
  const pad = { l: 46, r: 8, t: 10, b: 22 };
  const top = Math.max(1, ...data.map((d) => d.first + d.reEntries));
  const bw = (w - pad.l - pad.r) / Math.max(1, data.length);
  const y = (v: number) => pad.t + (1 - v / top) * (h - pad.t - pad.b);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="dash-bars" role="img" aria-label="Entries in each level">
      {[0, 0.5, 1].map((f) => (
        <g key={f}>
          <line x1={pad.l} x2={w - pad.r} y1={y(top * f)} y2={y(top * f)} className="chart-grid" />
          <text x={pad.l - 6} y={y(top * f) + 4} textAnchor="end" className="chart-axis">
            {count(top * f)}
          </text>
        </g>
      ))}
      {data.map((d, i) => {
        const x = pad.l + i * bw + 1;
        return (
          <g key={d.level}>
            <title>{`Level ${d.level}: ${count(d.first)} first entries, ${count(d.reEntries)} re-entries`}</title>
            <rect x={x} width={Math.max(1, bw - 2)} y={y(d.first)} height={h - pad.b - y(d.first)} className="dash-bar-first" />
            <rect x={x} width={Math.max(1, bw - 2)} y={y(d.first + d.reEntries)} height={y(d.first) - y(d.first + d.reEntries)} className="dash-bar-re" />
            {(data.length <= 16 || i % 2 === 0) && (
              <text x={x + bw / 2} y={h - 6} textAnchor="middle" className="chart-axis">
                {d.level}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export function EventDashboard({ e, ev, times, career, onClose }: { e: EventDef; ev: WorldEvent; times: EventTimes; career: Career; onClose: () => void }) {
  const f = ev.final!;
  const tl = ev.timeline;
  const hl = ev.highlights;
  const mine = career.results.filter((r) => r.eventNumber === e.number && r.season === career.season);
  const spent = mine.reduce((s, r) => s + r.cost, 0);
  const won = mine.reduce((s, r) => s + r.prize, 0);
  const tile = (label: string, value: string, sub?: string) => (
    <div className="dash-tile">
      <div className="dash-tile-label">{label}</div>
      <div className="dash-tile-value">{value}</div>
      {sub && <div className="dash-tile-sub">{sub}</div>}
    </div>
  );
  const levels = tl?.points.map((p) => `Level ${p.level}${p.day > 1 ? ` (Day ${p.day})` : ""}`) ?? [];

  // Drawn on the page itself: inside the schedule's blurred panel it would be trapped (and see-through).
  return createPortal(
    <div className="card-backdrop" onClick={onClose}>
      <div className="player-card dash" onClick={(x) => x.stopPropagation()} role="dialog" aria-label={`Event #${e.number} review`}>
        <header className="player-card-head">
          <div>
            <div className="player-card-name">
              #{e.number} {e.name.replace(/^#\d+\s*/, "")}
            </div>
            <div className="player-card-sub">
              {clockParts(times.from).date}{times.dayStarts.length > 1 ? ` to ${clockParts(times.dayStarts[times.dayStarts.length - 1]!).date}` : ""} · {money(e.buyIn)} buy-in · over on Day {f.day}, level {f.level}
            </div>
          </div>
          <button className="player-card-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
        <div className="player-card-body">
          <div className="dash-tiles">
            {tile("Entries", count(f.entries), tl ? `${count(tl.uniquePlayers)} players` : undefined)}
            {tl && tile("Re-entries", count(tl.reEntries), `${Math.round((tl.reEntries / Math.max(1, f.entries)) * 100)}% of entries`)}
            {tile("Prize pool", money(f.prizePool), `${count(f.placesPaid)} paid`)}
            {tile("First prize", money(f.firstPrize), f.winner)}
            {tl && tile("Hands dealt", count(tl.hands), `${tl.levels} levels`)}
          </div>

          <section className="dash-winner">
            <h3>The winner</h3>
            <p>
              <b>{f.winner}</b> won {money(f.firstPrize)}
              {f.winningHand && (
                <>
                  {" "}
                  with <Cards text={f.winningHand.cards} />
                  {f.winningHand.made ? ` (${f.winningHand.made.toLowerCase()})` : ""}
                  {f.winningHand.beat.length ? `, beating ${f.winningHand.beat.join(" and ")}` : ""} on hand {f.winningHand.label}.
                </>
              )}
            </p>
          </section>

          {mine.length > 0 && (
            <section>
              <h3>How you did</h3>
              <div className="dash-tiles">
                {mine.map((r, i) =>
                  tile(
                    mine.length > 1 ? `Entry ${r.entry ?? i + 1}` : "Your finish",
                    r.place ? ordinal(r.place) : "Unfinished",
                    `${r.prize ? `won ${money(r.prize)}` : "no cash"} · of ${count(r.fieldSize)}`,
                  ),
                )}
                {tile("Net", `${won - spent >= 0 ? "+" : "−"}${money(Math.abs(won - spent))}`, `${money(spent)} in, ${money(won)} back`)}
              </div>
            </section>
          )}

          {!tl ? (
            <p className="career-note">This event finished before reviews were recorded, so only its summary is here. Events that finish from now on get the full review.</p>
          ) : (
            <>
              <section>
                <h3>Milestones</h3>
                <ul className="dash-facts">
                  {tl.registrationClosedLevel && (
                    <li>
                      Registration closed in level {tl.registrationClosedLevel}, with {count(f.entries)} entries ({count(tl.reEntries)} of them re-entries).
                    </li>
                  )}
                  {tl.moneyLevel && <li>The bubble burst in level {tl.moneyLevel}, with {count(f.placesPaid)} players paid.</li>}
                  {tl.finalTableLevel && <li>The final table formed in level {tl.finalTableLevel}.</li>}
                  {tl.days.map((d) => (
                    <li key={d.day}>
                      Day {d.day} ended after level {d.endLevel} with {count(d.playersLeft)} players left.
                    </li>
                  ))}
                  <li>
                    Every entry started with {count(tl.startingStack)} chips; the winner ended with all {count(f.entries * tl.startingStack)}.
                  </li>
                </ul>
              </section>

              <section>
                <h3>When people entered</h3>
                <p className="career-note">Entries in each level: first entries in blue, re-entries in gold.</p>
                <EntryBars data={tl.entriesByLevel} />
              </section>

              {tl.points.length > 1 && (
                <>
                  <section>
                    <h3>Players left</h3>
                    <LineChart ariaLabel="Players left at the end of each level" labels={levels} format={count} series={[{ name: "Players left", className: "s-field", values: tl.points.map((p) => p.playersLeft) }]} />
                  </section>
                  <section>
                    <h3>Average stack</h3>
                    <LineChart ariaLabel="Average stack at the end of each level" labels={levels} format={count} series={[{ name: "Average stack", className: "s-avg", values: tl.points.map((p) => p.averageStack) }]} />
                    <LineChart ariaLabel="Average stack in big blinds" labels={levels} format={(v) => `${Math.round(v)} BB`} series={[{ name: "Average stack in big blinds", className: "s-you", values: tl.points.map((p) => p.averageStack / Math.max(1, p.bigBlind)) }]} />
                  </section>
                </>
              )}
            </>
          )}

          {hl && (hl.biggestPots.length > 0 || hl.badBeats.length > 0 || hl.bestHands.length > 0) && (
            <>
              {hl.badBeats.length > 0 && (
                <section>
                  <h3>Bad beats</h3>
                  <div className="dash-hands">{hl.badBeats.map((h, i) => <HandCard key={i} h={h} kind="beat" />)}</div>
                </section>
              )}
              {hl.biggestPots.length > 0 && (
                <section>
                  <h3>Biggest pots</h3>
                  <div className="dash-hands">{hl.biggestPots.map((h, i) => <HandCard key={i} h={h} kind="pot" />)}</div>
                </section>
              )}
              {hl.bestHands.length > 0 && (
                <section>
                  <h3>Best hands shown down</h3>
                  <div className="dash-hands">{hl.bestHands.map((h, i) => <HandCard key={i} h={h} kind="best" />)}</div>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

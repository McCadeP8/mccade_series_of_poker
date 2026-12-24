/**
 * A finished event's dashboard, opened from its tile on the schedule: the
 * field (entries, re-entries, prize pool, the winner and the winning hand),
 * when people entered, how the field shrank and the average stack grew, when
 * the money and the final table came, each day's end, the hands worth
 * remembering (biggest pots, bad beats, best hands), and how you did.
 */
import { pointsFor, poyEligible, poyEventInfo } from "../series/poy";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { HandLog } from "../engine/handLog";
import { HandViewer } from "./HandViewer";
import type { EventDef } from "../events/library";
import { addStats, resultKey, type Career, type EventResult } from "../career/career";
import { loadEventHands } from "../career/handStore";
import type { HandRow } from "../career/handRows";
import { emptyStats, summarize } from "../bots/skillStats";
import type { WorldEvent } from "../series/store";
import { heroHighlight, type HandHighlight, type Highlights } from "../series/review";
import { clockParts, type EventTimes } from "../series/timetable";
import { HERO as HERO_PERSON, type LiveSummary } from "../series/world";
import { dayEndsPlan, latestEntry, placeIn } from "../game/tournament";
import { structureDays } from "../series/structureDays";
import { Structure } from "./Structure";
import { estimatedCashLevel } from "../events/cashing";
import { isStudGame } from "../engine/games";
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

function HandCard({ h, kind, onOpen }: { h: HandHighlight; kind: "pot" | "beat" | "best" | "cooler"; onOpen: (log: HandLog) => void }) {
  const loser = kind === "beat" ? h.players.find((p) => !p.won && (p.equity ?? 0) >= 0.7) : undefined;
  const open = h.log ? () => onOpen(h.log!) : undefined;
  return (
    <div className={`dash-hand${open ? " dash-hand-open" : ""}`} onClick={open} title={open ? "See every action in this hand" : undefined}>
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
        {open && <span className="dash-hand-more">See the whole hand →</span>}
      </div>
    </div>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

/**
 * Your part of an event you played: each entry's finish, how far you got, your
 * stack against the field's average hand by hand, how you played, and your key
 * hands (where you went out, your biggest pots won and lost, your best showdown).
 */
function YourTournament({ mine, rows, poy, onOpen }: { mine: readonly EventResult[]; rows: readonly HandRow[] | null; poy: { points: number; counts: boolean } | null; onOpen: (log: HandLog) => void }) {
  const spent = mine.reduce((s, r) => s + r.cost, 0);
  const won = mine.reduce((s, r) => s + r.prize + (r.bounties ?? 0), 0);
  const tile = (label: string, value: string, sub?: string) => (
    <div className="dash-tile" key={label}>
      <div className="dash-tile-label">{label}</div>
      <div className="dash-tile-value">{value}</div>
      {sub && <div className="dash-tile-sub">{sub}</div>}
    </div>
  );
  const hands = [...(rows ?? [])].sort((a, b) => a.entry - b.entry || a.clockMs - b.clockMs);
  const best = mine.reduce<EventResult | null>((b, r) => (r.place !== null && (b?.place == null || r.place < b.place) ? r : b), null);
  const peak = hands.reduce<HandRow | null>((p, r) => (!p || r.endStack > p.endStack ? r : p), null);
  const last = hands[hands.length - 1];
  const showdowns = hands.filter((r) => r.showdown);
  const showdownsWon = showdowns.filter((r) => r.endStack > r.startStack).length;
  const stats = mine.reduce((t, r) => (r.stats ? addStats(t, r.stats) : t), emptyStats());
  const sum = stats.hands ? summarize(stats) : null;

  // Your stack and the average, in big blinds, hand by hand (a gap between entries). At most about 300 points.
  const every = Math.max(1, Math.ceil(hands.length / 300));
  const points: { label: string; you: number | null; avg: number | null }[] = [];
  hands.forEach((r, i) => {
    if (i > 0 && r.entry !== hands[i - 1]!.entry) points.push({ label: `Entry ${r.entry}`, you: null, avg: null });
    const end = i === hands.length - 1 || hands[i + 1]!.entry !== r.entry;
    if (i % every === 0 || end) points.push({ label: `${r.label} · Level ${r.level}${r.day > 1 ? `, Day ${r.day}` : ""}`, you: r.endStack / Math.max(1, r.bigBlind), avg: r.averageStack / Math.max(1, r.bigBlind) });
  });

  // Key hands: where each entry went out, the biggest pots you won and lost, your best hand shown down.
  const withLog = hands.filter((r) => r.log);
  const busts = withLog.filter((r, i) => r.endStack === 0 && (i === withLog.length - 1 || withLog[i + 1]!.entry !== r.entry));
  const wonPots = withLog.filter((r) => r.endStack > r.startStack).sort((a, b) => b.pot / b.bigBlind - a.pot / a.bigBlind);
  const lostPots = withLog.filter((r) => r.endStack < r.startStack && r.endStack > 0).sort((a, b) => a.endStack - a.startStack - (b.endStack - b.startStack));
  const compareRank = (a: readonly number[], b: readonly number[]) => {
    for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0);
    return 0;
  };
  const bestShown = withLog.filter((r) => r.showdown && r.madeRank).sort((a, b) => compareRank(b.madeRank!, a.madeRank!))[0];
  const key: { title: string; row: HandRow; note: string }[] = [
    ...busts.map((r) => ({ title: busts.length > 1 || mine.length > 1 ? `Entry ${r.entry} out` : "Where you went out", row: r, note: r.beatBy ? `Beaten by ${r.beatBy}` : `${r.cards}` })),
    ...(wonPots[0] ? [{ title: "Biggest pot you won", row: wonPots[0], note: `+${count(wonPots[0].endStack - wonPots[0].startStack)} chips` }] : []),
    ...(lostPots[0] ? [{ title: "Biggest pot you lost", row: lostPots[0], note: `−${count(lostPots[0].startStack - lostPots[0].endStack)} chips${lostPots[0].beatBy ? `, to ${lostPots[0].beatBy}` : ""}` }] : []),
    ...(bestShown ? [{ title: "Your best hand shown down", row: bestShown, note: bestShown.made ?? "" }] : []),
  ];

  return (
    <section className="dash-yours">
      <h3>Your tournament</h3>
      <div className="dash-tiles">
        {mine.map((r, i) =>
          tile(
            mine.length > 1 ? `Entry ${r.entry ?? i + 1}` : "Your finish",
            r.place ? ordinal(r.place) : "Unfinished",
            `${r.prize ? `won ${money(r.prize)}` : "no cash"}${r.bounties ? ` + ${money(r.bounties)} bounties` : ""} · of ${count(r.fieldSize)}`,
          ),
        )}
        {tile("Net", `${won - spent >= 0 ? "+" : "−"}${money(Math.abs(won - spent))}`, `${money(spent)} in, ${money(won)} back`)}
        {best?.place && tile("Better than", pct(1 - best.place / Math.max(1, best.fieldSize)), "of the field")}
        {poy && tile("Player of the Year", `${poy.points >= 1 ? Math.round(poy.points).toLocaleString("en-US") : poy.points.toFixed(1)} pts`, poy.counts ? "for your best finish" : "this event doesn't count")}
        {last && tile("Lasted", `Day ${last.day}, level ${last.level}`, `${count(hands.length)} hands dealt`)}
        {peak && tile("Peak stack", count(peak.endStack), `${Math.round(peak.endStack / Math.max(1, peak.bigBlind))} BB · level ${peak.level}`)}
        {showdowns.length > 0 && tile("Showdowns won", `${showdownsWon} of ${showdowns.length}`, pct(showdownsWon / showdowns.length))}
      </div>

      {points.length > 2 && (
        <>
          <h4 className="review-h">Your stack against the average, in big blinds</h4>
          <LineChart
            ariaLabel="Your stack and the average stack in big blinds, hand by hand"
            labels={points.map((p) => p.label)}
            format={(v) => `${Math.round(v)} BB`}
            tipTitle={(l) => (l.startsWith("Entry") ? l : `Hand ${l}`)}
            series={[
              { name: "You", className: "s-you", values: points.map((p) => p.you) },
              { name: "Average stack", className: "s-avg", values: points.map((p) => p.avg) },
            ]}
          />
        </>
      )}

      {sum && (
        <>
          <h4 className="review-h">How you played</h4>
          <div className="dash-tiles dash-tiles-small">
            {tile("Hands played", pct(sum.vpip), "VPIP")}
            {tile("Raised first in", pct(sum.pfr), "PFR")}
            {tile("3-bet", pct(sum.threeBet))}
            {tile("Steals", pct(sum.steal), "from the cutoff, button, small blind")}
            {tile("C-bet", pct(sum.cBet))}
            {tile("Aggression", pct(sum.aggression), "bets and raises, of actions after the flop")}
            {tile("Went to showdown", pct(sum.wtsd))}
            {tile("Won at showdown", pct(sum.wonAtShowdown))}
          </div>
        </>
      )}

      {key.length > 0 && (
        <>
          <h4 className="review-h">Your key hands</h4>
          <div className="dash-hands">
            {key.map((k, i) => (
              <div key={i} className="dash-key">
                <div className="dash-key-title">
                  {k.title}
                  {k.note && <small> · {k.note}</small>}
                </div>
                <HandCard h={heroHighlight(k.row.log!)} kind="pot" onOpen={onOpen} />
              </div>
            ))}
          </div>
        </>
      )}
      {rows === null && <p className="career-note">Loading your hands…</p>}
    </section>
  );
}

/** Entries in each level, first entries and re-entries stacked, on a readable scale, with a readout on hover. */
function EntryBars({ data }: { data: readonly { level: number; first: number; reEntries: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const w = 720;
  const h = 200;
  const pad = { l: 56, r: 10, t: 12, b: 26 };
  const top = Math.max(1, ...data.map((d) => d.first + d.reEntries));
  // Round gridlines: 1, 2 or 5 times a power of ten, four or so of them.
  const raw = top / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag;
  const max = Math.ceil(top / step) * step;
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step);
  const bw = (w - pad.l - pad.r) / Math.max(1, data.length);
  const y = (v: number) => pad.t + (1 - v / max) * (h - pad.t - pad.b);
  const every = Math.max(1, Math.ceil(data.length / 16));
  let running = 0;
  const totals = data.map((d) => (running += d.first + d.reEntries));
  const d = hover !== null ? data[hover] : null;
  return (
    <div className="line-chart">
      <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Entries in each level" onMouseLeave={() => setHover(null)}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={w - pad.r} y1={y(v)} y2={y(v)} className="career-grid" />
            <text x={pad.l - 8} y={y(v) + 4} textAnchor="end" className="career-axis">
              {count(v)}
            </text>
          </g>
        ))}
        {data.map((x, i) => {
          const left = pad.l + i * bw;
          return (
            <g key={x.level} onMouseEnter={() => setHover(i)}>
              <rect x={left} width={bw} y={pad.t} height={h - pad.t - pad.b} fill="transparent" />
              <rect x={left + 1} width={Math.max(1, bw - 2)} y={y(x.first)} height={h - pad.b - y(x.first)} className={`dash-bar-first${hover === i ? " on" : ""}`} />
              <rect x={left + 1} width={Math.max(1, bw - 2)} y={y(x.first + x.reEntries)} height={y(x.first) - y(x.first + x.reEntries)} className="dash-bar-re" />
              {i % every === 0 && (
                <text x={left + bw / 2} y={h - 8} textAnchor="middle" className="career-axis">
                  {x.level}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {d && hover !== null && (
        <div className="chart-tip" style={{ left: `${((pad.l + (hover + 0.5) * bw) / w) * 100}%` }}>
          <b>Level {d.level}</b>
          <span>{count(d.first)} first entries</span>
          <span>{count(d.reEntries)} re-entries</span>
          <span>{count(totals[hover]!)} entries so far</span>
        </div>
      )}
    </div>
  );
}


/** The hands worth remembering: bad beats and coolers, the biggest pots, the best hands shown down. */
function HighlightSections({ hl, onOpen }: { hl: Highlights; onOpen: (log: HandLog) => void }) {
  if (hl.biggestPots.length === 0 && hl.badBeats.length === 0 && hl.bestHands.length === 0 && !(hl.coolers?.length ?? 0)) return null;
  const setViewing = onOpen;
  return (
<>
              {(hl.badBeats.length > 0 || (hl.coolers?.length ?? 0) > 0) && (
                <section>
                  <h3>Bad beats</h3>
                  {hl.badBeats.length > 0 && (
                    <>
                      <h4 className="review-h">Suck-outs: all in as a big favourite, and lost</h4>
                      <div className="dash-hands">{hl.badBeats.map((h, i) => <HandCard key={i} h={h} kind="beat" onOpen={setViewing} />)}</div>
                    </>
                  )}
                  {(hl.coolers?.length ?? 0) > 0 && (
                    <>
                      <h4 className="review-h">Coolers: the best hands that came second at showdown</h4>
                      <div className="dash-hands">{hl.coolers!.map((h, i) => <HandCard key={i} h={h} kind="cooler" onOpen={setViewing} />)}</div>
                    </>
                  )}
                </section>
              )}
{hl.biggestPots.length > 0 && (
                <section>
                  <h3>Biggest pots</h3>
                  <div className="dash-hands">{hl.biggestPots.map((h, i) => <HandCard key={i} h={h} kind="pot" onOpen={setViewing} />)}</div>
                </section>
              )}
              {hl.bestHands.length > 0 && (
                <section>
                  <h3>Best hands shown down</h3>
                  <div className="dash-hands">{hl.bestHands.map((h, i) => <HandCard key={i} h={h} kind="best" onOpen={setViewing} />)}</div>
                </section>
              )}
            </>
  );
}

export function EventDashboard({ e, ev, times, career, profileId, onClose }: { e: EventDef; ev: WorldEvent; times: EventTimes; career: Career; profileId: string; onClose: () => void }) {
  const [viewing, setViewing] = useState<HandLog | null>(null);
  const [query, setQuery] = useState("");
  const f = ev.final!;
  // Your Player of the Year points from this event: your best entry's finish.
  const poyHere = (() => {
    const best = f.yours.reduce((b, y) => Math.min(b, y.place), Infinity);
    if (!Number.isFinite(best)) return null;
    return { points: poyEligible(e) ? pointsFor(poyEventInfo(e), best, f.entries, f.placesPaid) : 0, counts: poyEligible(e) };
  })();
  const tl = ev.timeline;
  const hl = ev.highlights;
  const mine = career.results.filter((r) => r.eventNumber === e.number && r.season === career.season);
  // Your hands in this event (stored apart from the career), for "Your tournament".
  const [rows, setRows] = useState<HandRow[] | null>(null);
  const mineKey = mine.map(resultKey).join("|");
  useEffect(() => {
    if (!mine.length) return;
    let live = true;
    void Promise.all(mine.map((r) => loadEventHands(profileId, resultKey(r)))).then((lists) => live && setRows(lists.flat()));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mineKey, profileId]);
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

          {mine.length > 0 && <YourTournament mine={mine} rows={rows} poy={poyHere} onOpen={setViewing} />}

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
            {tl?.finalHand && (
              <button className="sit-chip" onClick={() => setViewing(tl.finalHand!)}>
                See every action in the final hand →
              </button>
            )}
          </section>

          {f.bounties && (
            <section>
              <h3>
                {f.bounties.kind === "mystery" ? "Mystery bounties" : "Bounties"}
                <small> · {money(f.bounties.total)} paid out</small>
              </h3>
              <div className="dash-two">
                <div>
                  <h4 className="review-h">Top bounty earners</h4>
                  <table className="lb-table">
                    <tbody>
                      {f.bounties.top.map((r, i) => (
                        <tr key={r.name + i}>
                          <td className="lb-rank">{i + 1}</td>
                          <td className="lb-name">{r.name}</td>
                          <td className="lb-num">{r.knockouts} KO{r.knockouts === 1 ? "" : "s"}</td>
                          <td className="lb-num lb-prize">{money(r.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {f.bounties.kind === "mystery" && (
                <div>
                  <h4 className="review-h">Biggest envelopes</h4>
                  <ul className="dash-facts">
                    {f.bounties.biggest.map((b, i) => (
                      <li key={i}>
                        {b.to} won {money(b.amount)} for knocking out {b.from}
                      </li>
                    ))}
                  </ul>
                </div>
                )}
              </div>
            </section>
          )}

          {tl?.standings && tl.standings.length > 0 && (() => {
            const q = query.trim().toLowerCase();
            const rows = q ? tl.standings.filter((r) => r.name.toLowerCase().includes(q)).slice(0, 100) : tl.standings.filter((r, i) => i < 20 || r.isHero);
            return (
              <section>
                <h3>
                  Final standings
                  <small> · {q ? `${rows.length} found` : `top 20 of ${count(f.entries)}`}: search every paid place{tl.standings.some((r) => r.isHero) ? " (and yours)" : ""}</small>
                </h3>
                <input className="lb-search" type="search" placeholder="Search finishers" value={query} onChange={(x) => setQuery(x.target.value)} aria-label="Search finishers" />
                <table className="lb-table">
                  <thead>
                    <tr>
                      <th>Place</th>
                      <th>Player</th>
                      <th className="lb-num">Prize</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={`${r.place}-${r.name}`} className={r.isHero ? "lb-hero" : ""}>
                        <td className="lb-rank">{ordinal(r.place)}</td>
                        <td className="lb-name">{r.name}</td>
                        <td className="lb-num lb-prize">{r.prize ? money(r.prize) : "–"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            );
          })()}

          {tl && !tl.standings && (
            <p className="career-note">This event finished before final standings, the final-hand replay and clickable hands were recorded, so those aren't here. Events that finish from now on have them.</p>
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
                    <LineChart ariaLabel="Players left at the end of each level" labels={levels} format={count} tipTitle={(l) => l} series={[{ name: "Players left", className: "s-field", values: tl.points.map((p) => p.playersLeft) }]} />
                  </section>
                  <section>
                    <h3>Average stack</h3>
                    <LineChart ariaLabel="Average stack at the end of each level" labels={levels} format={count} tipTitle={(l) => l} series={[{ name: "Average stack", className: "s-avg", values: tl.points.map((p) => p.averageStack) }]} />
                    <LineChart ariaLabel="Average stack in big blinds" labels={levels} format={(v) => `${Math.round(v)} BB`} tipTitle={(l) => l} series={[{ name: "Average stack in big blinds", className: "s-you", values: tl.points.map((p) => p.averageStack / Math.max(1, p.bigBlind)) }]} />
                  </section>
                </>
              )}
            </>
          )}

          {hl && <HighlightSections hl={hl} onOpen={setViewing} />}
        </div>
      </div>
      {viewing && (
        // Clicks in the hand viewer stay there (they would close the review behind it).
        <div onClick={(x) => x.stopPropagation()}>
          <HandViewer log={viewing} money={(n) => count(n)} onClose={() => setViewing(null)} />
        </div>
      )}
    </div>,
    document.body,
  );
}

/**
 * An event still being played, opened from its tile on the schedule: where it
 * stands (day, level, players left, the money), the chip counts (top 20 and
 * yours, with a search), who went out last, and the hands worth remembering
 * so far. It follows the event as the series clock runs.
 */
export function LiveEventView({ e, ev, live, times, onClose }: { e: EventDef; ev: WorldEvent; live: LiveSummary; times: EventTimes; onClose: () => void }) {
  const [viewing, setViewing] = useState<HandLog | null>(null);
  const [query, setQuery] = useState("");
  const [structure, setStructure] = useState(false);
  const t = ev.tour!;
  const tile = (label: string, value: string, sub?: string) => (
    <div className="dash-tile">
      <div className="dash-tile-label">{label}</div>
      <div className="dash-tile-value">{value}</div>
      {sub && <div className="dash-tile-sub">{sub}</div>}
    </div>
  );
  // Where each player sits now.
  const tableOf = new Map<number, number>();
  for (const table of t.tables) for (const id of table.chairs) if (id !== null) tableOf.set(id, table.id);
  const alive = t.players.filter((p) => p.stack > 0).sort((a, b) => b.stack - a.stack);
  const rankOf = new Map(alive.map((p, i) => [p.id, i + 1]));
  const q = query.trim().toLowerCase();
  const shown = q ? alive.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 100) : alive.filter((p, i) => i < 20 || p.person === HERO_PERSON);
  const bb = live.bigBlind;
  const tables = new Set(tableOf.values()).size;
  const mine = t.players.filter((p) => p.person === HERO_PERSON);
  const busts = t.bustOrder.slice(-10).reverse();
  const level = t.options.levels[Math.min(live.level, t.options.levels.length) - 1];
  return createPortal(
    <div className="card-backdrop" onClick={onClose}>
      <div className="player-card dash" onClick={(x) => x.stopPropagation()} role="dialog" aria-label={`Event #${e.number} now`}>
        <header className="player-card-head">
          <div>
            <div className="player-card-name">
              #{e.number} {e.name.replace(/^#\d+\s*/, "")}
            </div>
            <div className="player-card-sub">
              <span className="series-live-dot">Live</span> · Day {live.day}
              {live.lane ?? ""} · Level {live.level}
              {level ? ` · Blinds ${count(level.smallBlind)}/${count(level.bigBlind)}${level.ante ? ` · Ante ${count(level.ante)}` : ""}` : ""}
              {live.bagged ? " · bagged for the night" : ""} · {clockParts(times.from).date} · {money(e.buyIn)} buy-in
            </div>
          </div>
          <div className="dash-head-actions">
            <button className="sit-chip" onClick={() => setStructure(true)}>
              Structure
            </button>
            <button className="player-card-close" onClick={onClose} aria-label="Close">
              ×
            </button>
          </div>
        </header>
        <div className="player-card-body">
          <div className="dash-tiles">
            {tile("Players left", count(live.playersLeft), `of ${count(live.entries)} entries${live.registrationOpen ? " so far" : ""}`)}
            {tile("Average stack", count(live.averageStack), bb ? `${Math.round(live.averageStack / bb)} BB` : undefined)}
            {tile("Prize pool", money(live.prizePool), `${count(live.placesPaid)} paid${live.registrationOpen ? ", still growing" : ""}`)}
            {tile("The money", live.inTheMoney ? "In the money" : `${count(live.playersLeft - live.placesPaid)} away`, `Min cash ${money(live.minCash)}`)}
            {tile("First prize", money(live.firstPrize), alive[0] ? `Chip leader: ${alive[0].name}` : undefined)}
            {tile("Tables", count(tables), live.registrationOpen ? "Registration open" : "Registration closed")}
          </div>

          {mine.length > 0 && (
            <section>
              <h3>You</h3>
              <ul className="dash-facts">
                {mine.map((p) => {
                  const place = placeIn(t, p.id);
                  return (
                    <li key={p.id}>
                      Entry {p.entry}:{" "}
                      {p.stack > 0
                        ? `${count(p.stack)} chips${bb ? ` (${Math.round(p.stack / bb)} BB)` : ""}, ${ordinal(rankOf.get(p.id)!)} of ${count(alive.length)}`
                        : place
                          ? `out in ${ordinal(place)}${!t.registrationOpen && t.payouts[place - 1] ? `, won ${money(t.payouts[place - 1]!)}` : ""}`
                          : "out"}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <section>
            <h3>
              Chip counts
              <small> · {q ? `${shown.length} found` : `top 20 of ${count(alive.length)}`}: search everyone still in</small>
            </h3>
            <input className="lb-search" type="search" placeholder="Search players" value={query} onChange={(x) => setQuery(x.target.value)} aria-label="Search players" />
            <table className="lb-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Player</th>
                  <th className="lb-num">Chips</th>
                  <th className="lb-num">BB</th>
                  <th className="lb-num">Table</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((p) => (
                  <tr key={p.id} className={p.person === HERO_PERSON ? "lb-hero" : ""}>
                    <td className="lb-rank">{rankOf.get(p.id)}</td>
                    <td className="lb-name">{p.name}</td>
                    <td className="lb-num">{count(p.stack)}</td>
                    <td className="lb-num lb-muted">{bb ? Math.round(p.stack / bb) : "–"}</td>
                    <td className="lb-num lb-muted">{tableOf.has(p.id) ? tableOf.get(p.id)! + 1 : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {busts.length > 0 && (
            <section>
              <h3>
                Latest eliminations<small> · {count(t.bustOrder.length)} out so far{t.registrationOpen ? ", places set when registration closes" : ""}</small>
              </h3>
              <table className="lb-table">
                <tbody>
                  {busts.map((id) => {
                    const p = t.players[id]!;
                    const place = placeIn(t, id);
                    const prize = place && !t.registrationOpen ? (t.payouts[place - 1] ?? 0) : 0;
                    return (
                      <tr key={id} className={p.person === HERO_PERSON ? "lb-hero" : ""}>
                        <td className="lb-rank">{place && !t.registrationOpen ? ordinal(place) : "Out"}</td>
                        <td className="lb-name">{p.name}</td>
                        <td className="lb-num lb-prize">{prize ? money(prize) : "–"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          )}

          {ev.highlights && <HighlightSections hl={ev.highlights} onOpen={setViewing} />}
        </div>
      </div>
      {viewing && (
        <div onClick={(x) => x.stopPropagation()}>
          <HandViewer log={viewing} money={(n) => count(n)} onClose={() => setViewing(null)} />
        </div>
      )}
      {structure && (
        <div onClick={(x) => x.stopPropagation()}>
          <LiveStructure e={e} t={t} live={live} times={times} onClose={() => setStructure(false)} />
        </div>
      )}
    </div>,
    document.body,
  );
}

/** The live event's structure: the level being played, where each day ends, when registration closes and the money comes, and who has cashed. */
function LiveStructure({ e, t, live, times, onClose }: { times: EventTimes; e: EventDef; t: NonNullable<WorldEvent["tour"]>; live: LiveSummary; onClose: () => void }) {
  const levels = t.options.levels;
  const paid = t.payouts.length;
  const cashing = (() => {
    if (!paid) return undefined;
    const moneyAt = t.events.find((x) => x.type === "money");
    if (moneyAt) {
      const level = levels.findIndex((_, i) => levels.slice(0, i + 1).reduce((a, l) => a + (l.ms ?? t.options.levelMs), 0) > moneyAt.clockMs);
      return { level: (level < 0 ? levels.length - 1 : level) + 1, done: true, paid };
    }
    const level = estimatedCashLevel(t.registrationOpen ? e : { ...e, expectedEntries: t.players.length, placesPaid: paid });
    return level === null ? undefined : { level, done: false, paid };
  })();
  // Who finished in each paid place so far (places are set once registration has closed).
  const winners: (string | null)[] = t.payouts.map(() => null);
  if (!t.registrationOpen)
    for (const id of t.bustOrder) {
      const place = placeIn(t, id);
      if (place && place <= winners.length) winners[place - 1] = t.players[id]!.name;
    }
  const minutes = (levels[0]?.ms ?? t.options.levelMs) / 60_000;
  return (
    <Structure
      levels={levels}
      current={Math.max(0, Math.min(live.level, levels.length) - 1)}
      levelMinutes={minutes}
      handsPerLevel={0}
      timeLeft={null}
      payouts={t.payouts}
      buyIn={e.buyIn}
      entries={t.players.length}
      projected={t.registrationOpen}
      lateStack={t.registrationOpen ? t.options.startingStack : undefined}
      winners={winners}
      dayEnds={dayEndsPlan(t)}
      days={structureDays(t.options, t.bracket ? [] : dayEndsPlan(t), times, { tour: t, yours: t.players[latestEntry(t, HERO_PERSON)]?.flight ?? null })}
      registrationEnd={e.lateRegCloseLevel > 0 ? { afterLevel: e.lateRegCloseLevel, done: !t.registrationOpen } : undefined}
      cashing={cashing}
      limit={!!t.options.limit}
      stud={isStudGame(t.options.game)}
      blinds={(n) => count(n)}
      units={money}
      ordinal={ordinal}
      onClose={onClose}
    />
  );
}

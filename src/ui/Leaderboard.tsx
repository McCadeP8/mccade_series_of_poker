/**
 * The leaderboard, kept short for live fields of thousands: the field in a
 * line (players left, entries, re-entries, average stack, tables), then the
 * top 20 still in (and you), the best 20 finishers, and a search for anyone
 * else. Only the rows on screen are worked out in full (stats, the hand they
 * went out on, ICM), so it opens at once however big the event.
 * Click a row to open that player's card.
 */
import { useState } from "react";
import { countryCode } from "../players/names";

/** Everyone, cheaply: who they are, and their stack or finishing place. */
export interface LeaderBase {
  tableSeat: number;
  name: string;
  /** Chips now; null once eliminated. */
  stack: number | null;
  /** Finishing place, once eliminated. */
  place: number | null;
  isHero: boolean;
}

/** The rest of a row, worked out only for the rows shown. */
export interface LeaderDetail {
  country: string;
  /** The hand they went out on, as "1.14 · 0:42:10". */
  bustHand: string | null;
  vpip: number | null;
  pfr: number | null;
  hands: number;
  /** Prize won, once eliminated (0 if out of the money). */
  prize: number | null;
  /** Prize equity by ICM while still in (small fields only). */
  icm: number | null;
  /** The table they sit at (0-based), or null once out. */
  table: number | null;
  /** Tag Team: the one playing, then the one behind, by last name and country. */
  team?: readonly { readonly name: string; readonly country: string }[];
}

const pct = (x: number | null) => (x === null ? "–" : `${(x * 100).toFixed(1)}%`);

export function Leaderboard({
  players,
  detail,
  amount,
  units,
  canOpen,
  onOpen,
  onClose,
  entries,
  reEntries,
  tableCount,
  yourTable,
  met,
  showIcm,
  event,
}: {
  players: LeaderBase[];
  detail: (tableSeat: number) => LeaderDetail;
  amount: (chips: number) => string;
  units: (prize: number) => string;
  canOpen: (row: LeaderBase) => boolean;
  onOpen: (tableSeat: number) => void;
  onClose: () => void;
  /** Entries so far, re-entries included. */
  entries: number;
  reEntries: number;
  tableCount: number;
  yourTable: number | null;
  /** Everyone you've been dealt a hand with. */
  met: ReadonlySet<number>;
  /** Show the ICM column (small fields: it's worked out from every stack). */
  showIcm: boolean;
  /** The event, e.g. "#2 · $5,000 8-Handed No-Limit Hold'em", and where it stands ("Day 2 · Level 14 · Blinds 1,000/2,000"). */
  event?: { title: string; status: string };
}) {
  const [query, setQuery] = useState("");
  const [metOnly, setMetOnly] = useState(false);
  const alive = players.filter((r) => r.stack !== null).sort((a, b) => b.stack! - a.stack!);
  const out = players.filter((r) => r.stack === null).sort((a, b) => a.place! - b.place!);
  const total = alive.reduce((sum, r) => sum + r.stack!, 0);
  const average = alive.length ? total / alive.length : 0;
  // Searching or "played against": the matches (up to 100). Otherwise the top 20 still in (and you), and the 20 best finishers out.
  const q = query.trim().toLowerCase();
  const filtering = q !== "" || metOnly;
  const keep = (r: LeaderBase) => (!metOnly || met.has(r.tableSeat) || r.isHero) && (q === "" || r.name.toLowerCase().includes(q));
  const ranked = alive.map((r, i) => [r, i + 1] as const);
  const aliveMatches = filtering ? ranked.filter(([r]) => keep(r)) : ranked.filter(([r, i]) => i <= LIMIT || r.isHero);
  const outMatches = filtering ? out.filter(keep) : out.slice(0, LIMIT);
  const aliveShown = aliveMatches.slice(0, SEARCH_LIMIT);
  const outShown = outMatches.slice(0, SEARCH_LIMIT);

  const row = (r: LeaderBase, rank: string) => {
    const open = canOpen(r);
    const d = detail(r.tableSeat);
    return (
      <tr key={r.tableSeat} className={`${r.isHero ? "lb-hero" : ""}${open ? " lb-open" : ""}`} onClick={open ? () => onOpen(r.tableSeat) : undefined}>
        <td className="lb-rank">{rank}</td>
        <td className="lb-name">
          {d.team ? (
            d.team.map((m, i) => (
              <span key={i}>
                {i > 0 && " / "}
                {m.name} <span className={`fi fi-${countryCode(m.country)} flag`} />
              </span>
            ))
          ) : (
            <>
              {r.name} <span className={`fi fi-${countryCode(d.country)} flag`} />
            </>
          )}
        </td>
        <td className={`lb-num lb-muted${d.table !== null && d.table === yourTable ? " lb-same-table" : ""}`}>{d.table !== null ? d.table + 1 : ""}</td>
        <td className="lb-num">{r.stack !== null ? amount(r.stack) : d.bustHand ? `Hand ${d.bustHand}` : "–"}</td>
        {(showIcm || r.stack === null) && (
          <td className="lb-num lb-prize" title={r.stack !== null ? "Expected prize by ICM, from the current stacks" : "Prize won"}>
            {r.stack !== null ? (d.icm !== null ? units(d.icm) : "–") : d.prize ? units(d.prize) : "–"}
          </td>
        )}
        <td className="lb-num lb-muted">
          {pct(d.vpip)}/{pct(d.pfr)}
        </td>
        <td className="lb-num lb-muted">{d.hands}</td>
      </tr>
    );
  };
  const more = (shown: number, all: number) => (all > shown ? ` · showing ${shown} of ${all}: search to narrow it down` : "");

  return (
    <div className="card-backdrop" onClick={onClose}>
      <div className="player-card leaderboard" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Leaderboard">
        <header className="player-card-head">
          <div>
            {event && <div className="lb-event">{event.title}</div>}
            <div className="player-card-name">Leaderboard{event ? <small className="lb-event-status"> · {event.status}</small> : null}</div>
            <div className="player-card-sub">
              {alive.length.toLocaleString("en-US")} left of {entries.toLocaleString("en-US")} entries{reEntries > 0 ? ` (${reEntries.toLocaleString("en-US")} re-entries)` : ""} · average stack {amount(Math.round(average))} · {tableCount} {tableCount === 1 ? "table" : "tables"}
            </div>
          </div>
          <button className="player-card-close" onClick={onClose} aria-label="Close">×</button>
        </header>
        <div className="player-card-body">
          <div className="lb-filters">
            <input className="lb-search" type="search" placeholder="Search players" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search players" />
            <label className="lb-toggle">
              <input type="checkbox" checked={metOnly} onChange={(e) => setMetOnly(e.target.checked)} /> Everyone I've played against ({Math.max(0, met.size - (met.has(heroSeat(players)) ? 1 : 0))})
            </label>
          </div>
          <section>
            <h3>
              Still in
              <small> · {filtering ? `${aliveMatches.length} found${more(aliveShown.length, aliveMatches.length)}` : alive.length > LIMIT ? `top ${LIMIT} of ${alive.length.toLocaleString("en-US")}` : ""}</small>
            </h3>
            <table className="lb-table">
              <thead>
                <tr><th>#</th><th>Player</th><th className="lb-num">Table</th><th className="lb-num">Stack</th>{showIcm && <th className="lb-num">ICM value</th>}<th className="lb-num">VPIP/PFR</th><th className="lb-num">Hands</th></tr>
              </thead>
              <tbody>{aliveShown.map(([r, rank]) => row(r, String(rank)))}</tbody>
            </table>
          </section>
          {outShown.length > 0 && (
            <section>
              <h3>
                Eliminated
                <small> · {filtering ? `${outMatches.length} found${more(outShown.length, outMatches.length)}` : out.length > LIMIT ? `best ${LIMIT} of ${out.length.toLocaleString("en-US")}` : "click a player to see how they played"}</small>
              </h3>
              <table className="lb-table">
                <thead>
                  <tr><th>Place</th><th>Player</th><th className="lb-num"></th><th className="lb-num">Out on</th><th className="lb-num">Prize</th><th className="lb-num">VPIP/PFR</th><th className="lb-num">Hands</th></tr>
                </thead>
                <tbody>{outShown.map((r) => row(r, ordinal(r.place!)))}</tbody>
              </table>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function ordinal(place: number): string {
  const suffix = place % 100 >= 11 && place % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][place % 10] ?? "th");
  return `${place}${suffix}`;
}

const LIMIT = 20;
/** Search results shown at most (the rest: narrow the search). */
const SEARCH_LIMIT = 100;
const heroSeat = (rows: readonly LeaderBase[]) => rows.find((r) => r.isHero)?.tableSeat ?? -1;

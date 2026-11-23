/**
 * The leaderboard: everyone still in, biggest stack first (the top 20), then
 * the players knocked out, by finishing place. Click a row to open that
 * player's card, so you can look back at how an eliminated player played.
 */
import { useState } from "react";
import { countryCode } from "../players/names";

export interface LeaderRow {
  tableSeat: number;
  name: string;
  country: string;
  /** Chips now; null once eliminated. */
  stack: number | null;
  /** Finishing place, once eliminated. */
  place: number | null;
  /** The hand they were knocked out on. */
  /** The hand they went out on, as "1.14 · 0:42:10". */
  bustHand: string | null;
  /** Their stats so far, for a quick look: VPIP / PFR and hands played. */
  vpip: number | null;
  pfr: number | null;
  hands: number;
  isHero: boolean;
  /** Prize won, once eliminated (0 if out of the money). */
  prize: number | null;
  /** Prize equity by ICM while still in. */
  icm: number | null;
  /** The table they sit at (0-based), or null once out. */
  table: number | null;
}

const pct = (x: number | null) => (x === null ? "–" : `${(x * 100).toFixed(2)}%`);

export function Leaderboard({
  rows,
  amount,
  units,
  canOpen,
  onOpen,
  onClose,
  tables,
  yourTable,
  met,
}: {
  rows: LeaderRow[];
  amount: (chips: number) => string;
  units: (prize: number) => string;
  canOpen: (row: LeaderRow) => boolean;
  onOpen: (tableSeat: number) => void;
  onClose: () => void;
  /** Each table still playing: players and chips. */
  tables: { id: number; players: number; chips: number }[];
  yourTable: number | null;
  /** Everyone you've been dealt a hand with. */
  met: ReadonlySet<number>;
}) {
  const [query, setQuery] = useState("");
  const [metOnly, setMetOnly] = useState(false);
  const alive = rows.filter((r) => r.stack !== null).sort((a, b) => b.stack! - a.stack!);
  const out = rows.filter((r) => r.stack === null).sort((a, b) => a.place! - b.place!);
  const total = alive.reduce((sum, r) => sum + r.stack!, 0);
  const average = alive.length ? total / alive.length : 0;
  // Searching or "played against": every match. Otherwise the top 20 still in (and you), and the 20 best finishers out.
  const q = query.trim().toLowerCase();
  const filtering = q !== "" || metOnly;
  const keep = (r: LeaderRow) => (!metOnly || (met.has(r.tableSeat) && !r.isHero)) && (q === "" || r.name.toLowerCase().includes(q));
  const aliveShown = alive.map((r, i) => [r, i + 1] as const).filter(([r, i]) => (filtering ? keep(r) : i <= LIMIT || r.isHero));
  const outShown = filtering ? out.filter(keep) : out.slice(0, LIMIT);

  const row = (r: LeaderRow, rank: string) => {
    const open = canOpen(r);
    return (
      <tr
        key={r.tableSeat}
        className={`${r.isHero ? "lb-hero" : ""}${open ? " lb-open" : ""}`}
        onClick={open ? () => onOpen(r.tableSeat) : undefined}
      >
        <td className="lb-rank">{rank}</td>
        <td className="lb-name">
          {r.name} <span className={`fi fi-${countryCode(r.country)} flag`} />
        </td>
        <td className={`lb-num lb-muted${r.table !== null && r.table === yourTable ? " lb-same-table" : ""}`}>{r.table !== null ? r.table + 1 : ""}</td>
        <td className="lb-num">{r.stack !== null ? amount(r.stack) : r.bustHand ? `Hand ${r.bustHand}` : "–"}</td>
        <td className="lb-num lb-prize" title={r.stack !== null ? "Expected prize by ICM, from the current stacks" : "Prize won"}>
          {r.stack !== null ? (r.icm !== null ? units(r.icm) : "–") : r.prize ? units(r.prize) : "–"}
        </td>
        <td className="lb-num lb-muted">
          {pct(r.vpip)}/{pct(r.pfr)}
        </td>
        <td className="lb-num lb-muted">{r.hands}</td>
      </tr>
    );
  };

  return (
    <div className="card-backdrop" onClick={onClose}>
      <div className="player-card leaderboard" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Leaderboard">
        <header className="player-card-head">
          <div>
            <div className="player-card-name">Leaderboard</div>
            <div className="player-card-sub">
              {alive.length} left · average stack {amount(Math.round(average))}
            </div>
          </div>
          <button className="player-card-close" onClick={onClose} aria-label="Close">×</button>
        </header>
        <div className="player-card-body">
          <div className="lb-filters">
            <input className="lb-search" type="search" placeholder="Search players" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search players" />
            <label className="lb-toggle">
              <input type="checkbox" checked={metOnly} onChange={(e) => setMetOnly(e.target.checked)} /> Everyone I've played against ({Math.max(0, met.size - (met.has(heroSeat(rows)) ? 1 : 0))})
            </label>
          </div>
          {tables.length > 0 && (
            <section>
              <h3>Tables</h3>
              <div className="lb-tables">
                {tables.map((t) => (
                  <div key={t.id} className={`lb-table-chip${t.id === yourTable ? " yours" : ""}`}>
                    <strong>Table {t.id + 1}</strong>
                    <span>{t.players} players</span>
                    <span>avg {amount(Math.round(t.chips / Math.max(1, t.players)))}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
          <section>
            <h3>Still in<small> · {filtering ? `${aliveShown.length} of ${alive.length}` : alive.length > LIMIT ? `top ${LIMIT} of ${alive.length}` : ""}</small></h3>
            <table className="lb-table">
              <thead>
                <tr><th>#</th><th>Player</th><th className="lb-num">Table</th><th className="lb-num">Stack</th><th className="lb-num">ICM value</th><th className="lb-num">VPIP/PFR</th><th className="lb-num">Hands</th></tr>
              </thead>
              <tbody>{aliveShown.map(([r, rank]) => row(r, String(rank)))}</tbody>
            </table>
          </section>
          {outShown.length > 0 && (
            <section>
              <h3>Eliminated<small> · {filtering ? `${outShown.length} of ${out.length}` : out.length > LIMIT ? `best ${LIMIT} of ${out.length}` : "click a player to see how they played"}</small></h3>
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
const heroSeat = (rows: readonly LeaderRow[]) => rows.find((r) => r.isHero)?.tableSeat ?? -1;

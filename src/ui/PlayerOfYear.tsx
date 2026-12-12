/**
 * Player of the Year: the season-long race, scored with the WSOP's 2026
 * formula (`series/poy.ts`). The standings (the top 100, you, and a search),
 * each player's results with the points each earned and which of them count,
 * and how the points work.
 */
import { useMemo, useState } from "react";
import type { EventDef } from "../events/library";
import type { Player } from "../players/createPlayer";
import { countryCode } from "../players/names";
import { POY_BEST, POY_EXCLUDED, poyMultiplier, type PoyRow, type PoyStandings } from "../series/poy";

const SHOW = 100;
const SEARCH_LIMIT = 100;

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const pts = (n: number) => Math.round(n).toLocaleString("en-US");
const title = (name: string) => name.replace(/^#\d+\s*/, "");
function ordinal(place: number): string {
  const suffix = place % 100 >= 11 && place % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][place % 10] ?? "th");
  return `${place}${suffix}`;
}

export function PlayerOfYear({
  year,
  standings,
  events,
  eventsLeft,
  byId,
  heroName,
  heroCountry,
  onCeremony,
  onClose,
}: {
  year: number;
  standings: PoyStandings;
  /** Every event of the series (for names, buy-ins and final-table sizes). */
  events: readonly EventDef[];
  /** Eligible events not finished yet. */
  eventsLeft: number;
  byId: ReadonlyMap<number, Player>;
  heroName: string;
  heroCountry: string;
  /** Once the series is over: watch the ceremony again. */
  onCeremony?: () => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [how, setHow] = useState(false);
  const defOf = useMemo(() => new Map(events.map((e) => [e.number, e])), [events]);
  const who = (r: Pick<PoyRow, "id" | "hero">) => {
    if (r.hero) return { name: heroName, country: heroCountry };
    const p = byId.get(r.id);
    return { name: p ? `${p.firstName} ${p.lastName}` : `Player ${r.id}`, country: p?.country ?? "" };
  };
  const ranked = standings.rows.map((r, i) => ({ r, rank: i + 1 }));
  const heroAt = ranked.find((x) => x.r.hero);
  const q = query.trim().toLowerCase();
  const matches = q ? ranked.filter((x) => who(x.r).name.toLowerCase().includes(q)) : null;
  const shown = matches ? matches.slice(0, SEARCH_LIMIT) : ranked.slice(0, SHOW);
  const leader = ranked[0];

  const row = ({ r, rank }: { r: PoyRow; rank: number }) => {
    const p = who(r);
    const isOpen = open === r.id;
    return [
      <tr key={r.id} className={`lb-open${r.hero ? " lb-hero" : ""}`} onClick={() => setOpen(isOpen ? null : r.id)} aria-expanded={isOpen}>
        <td className="lb-rank">{rank}</td>
        <td className="lb-name">
          {p.name} {p.country && <span className={`fi fi-${countryCode(p.country)} flag`} title={p.country} />}
        </td>
        <td className="lb-num poy-points">{pts(r.points)}</td>
        <td className="lb-num poy-wide">{r.events}</td>
        <td className="lb-num">{r.cashes}</td>
        <td className="lb-num poy-wide">{r.finalTables}</td>
        <td className="lb-num">{r.wins > 0 ? <b className="lb-prize">{r.wins}</b> : 0}</td>
        <td className="lb-num poy-wide">{money(r.earnings)}</td>
      </tr>,
      isOpen && (
        <tr key={`${r.id}-results`} className="poy-results-row">
          <td colSpan={8}>
            <Results r={r} defOf={defOf} />
          </td>
        </tr>
      ),
    ];
  };

  return (
    <div className="card-backdrop" onClick={onClose}>
      <div className="player-card leaderboard poy" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Player of the Year">
        <header className="player-card-head">
          <div>
            <div className="lb-event">{year} series</div>
            <div className="player-card-name">🏆 Player of the Year</div>
            <div className="player-card-sub">
              {standings.eventsCounted} of {standings.eventsCounted + eventsLeft} events counted{eventsLeft > 0 ? ` · ${eventsLeft} still to finish` : " · final standings"} · each player's best {POY_BEST} results
            </div>
          </div>
          <button className="player-card-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
        <div className="player-card-body">
          <div className="poy-summary">
            {leader ? (
              <div className="poy-tile poy-tile-lead">
                <small>{eventsLeft > 0 ? "Leading" : "Player of the Year"}</small>
                <b>{who(leader.r).name}</b>
                <span>{pts(leader.r.points)} points</span>
              </div>
            ) : (
              <div className="poy-tile">
                <small>No events finished yet</small>
                <span>The race starts when the first event ends.</span>
              </div>
            )}
            <div className="poy-tile poy-tile-you">
              <small>You</small>
              {heroAt ? (
                <>
                  <b>{ordinal(heroAt.rank)} of {ranked.length.toLocaleString("en-US")}</b>
                  <span>
                    {pts(heroAt.r.points)} points{leader && heroAt.rank > 1 ? ` · ${pts(leader.r.points - heroAt.r.points)} behind` : ""}
                  </span>
                </>
              ) : (
                <span>Finish an event to get on the board.</span>
              )}
            </div>
            {onCeremony && (
              <button className="poy-how-toggle poy-ceremony-toggle" onClick={onCeremony}>
                🏆 Watch the ceremony
              </button>
            )}
            <button className="poy-how-toggle" onClick={() => setHow((h) => !h)} aria-expanded={how}>
              {how ? "Hide" : "How points work"}
            </button>
          </div>
          {how && <HowItWorks />}
          {heroAt && open !== heroAt.r.id && (
            <button className="poy-mine" onClick={() => setOpen(heroAt.r.id)}>
              See your results ({heroAt.r.events} {heroAt.r.events === 1 ? "event" : "events"})
            </button>
          )}
          <input className="lb-search" type="search" placeholder="Search players" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search players" />
          <section>
            <h3>
              Standings
              <small>
                {" "}
                · {matches ? `${matches.length} found${matches.length > SEARCH_LIMIT ? `, showing ${SEARCH_LIMIT}` : ""}` : ranked.length > SHOW ? `top ${SHOW} of ${ranked.length.toLocaleString("en-US")}` : `${ranked.length} players`} · click a player for their results
              </small>
            </h3>
            <table className="lb-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Player</th>
                  <th className="lb-num">Points</th>
                  <th className="lb-num poy-wide">Events</th>
                  <th className="lb-num">Cashes</th>
                  <th className="lb-num poy-wide" title="Final tables">FTs</th>
                  <th className="lb-num">Wins</th>
                  <th className="lb-num poy-wide">Earnings</th>
                </tr>
              </thead>
              <tbody>
                {shown.flatMap(row)}
                {!matches && heroAt && heroAt.rank > SHOW && (
                  <>
                    <tr className="poy-gap">
                      <td colSpan={8}>…</td>
                    </tr>
                    {row(heroAt)}
                  </>
                )}
              </tbody>
            </table>
          </section>
          {standings.eventsWithoutPlaces > 0 && (
            <p className="poy-note">
              {standings.eventsWithoutPlaces} {standings.eventsWithoutPlaces === 1 ? "event" : "events"} finished before the race was added: only your own result in {standings.eventsWithoutPlaces === 1 ? "it" : "them"} counts.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

/** One player's results: every event, the points it earned, and whether it's among their best 15. */
function Results({ r, defOf }: { r: PoyRow; defOf: ReadonlyMap<number, EventDef> }) {
  const list = [...r.results].sort((a, b) => b.points - a.points);
  const counted = list.filter((x) => x.counted).length;
  return (
    <div className="poy-results">
      <div className="poy-results-head">
        {r.events} {r.events === 1 ? "event" : "events"} · {counted} counted
        {r.events > POY_BEST ? ` (best ${POY_BEST})` : ""}
      </div>
      <table className="lb-table">
        <thead>
          <tr>
            <th>Event</th>
            <th className="lb-num">Finish</th>
            <th className="lb-num">Prize</th>
            <th className="lb-num">Points</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {list.map((x) => {
            const e = defOf.get(x.event);
            const paid = x.prize > 0;
            const ft = e ? x.place <= (e.rounds ? 8 : e.tableMax) : false;
            return (
              <tr key={`${x.event}-${x.place}`} className={x.counted ? "" : "poy-uncounted"}>
                <td>
                  #{x.event} {e ? title(e.name) : ""}
                </td>
                <td className="lb-num">
                  {x.place === 1 ? <b className="lb-prize">1st</b> : ordinal(x.place)} <span className="lb-muted">of {x.entries.toLocaleString("en-US")}</span>
                  {ft && x.place > 1 ? <span className="poy-badge">FT</span> : null}
                </td>
                <td className="lb-num">{paid ? money(x.prize) : <span className="lb-muted">–</span>}</td>
                <td className="lb-num poy-points">{x.points >= 1 ? pts(x.points) : x.points.toFixed(1)}</td>
                <td className="lb-num lb-muted">{x.counted ? "✓" : ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function HowItWorks() {
  // Worked example: winning a $1,500 event of 1,000 entries, and finishing 50th of it.
  const win = 6 * 1500 ** (1 / 4.5) * Math.log(1000) ** 1.7;
  const fiftieth = poyMultiplier(50, 150, 9) * 1500 ** (1 / 4.5) * Math.abs(Math.log(50 / 1000)) ** 1.7;
  return (
    <div className="poy-how">
      <p>
        Every finish in an open bracelet event earns points, by the WSOP's 2026 formula:
        <code>points = C × buy-in^(1/4.5) × |ln(place ÷ entries)|^1.7</code>
      </p>
      <ul>
        <li>
          <b>C</b>, by how you finished: 6 for a win, 4 at the final table, 2 for a cash, 1 otherwise.
        </li>
        <li>
          <b>The buy-in</b> counts by its 4.5th root: a $10,000 event is worth about 1.7 times a $1,000 one.
        </li>
        <li>
          <b>Your place in the field</b>: the further you go and the bigger the field (re-entries count), the more it's worth. Going out early earns next to nothing.
        </li>
        <li>
          Points once per event (your best entry if you re-entered), and only your <b>best {POY_BEST} results</b> count.
        </li>
        <li>Every event counts but the Tag Team (#{[...POY_EXCLUDED].join(", #")}), where two players share an entry.</li>
      </ul>
      <p className="lb-muted">
        Example: winning a $1,500 event with 1,000 entries earns {pts(win)} points; 50th of the same field (a cash) earns {pts(fiftieth)}. The real race also counts WSOP Europe and WSOP Paradise; here it's the Las Vegas series.
      </p>
    </div>
  );
}

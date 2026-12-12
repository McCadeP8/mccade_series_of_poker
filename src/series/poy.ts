/**
 * Player of the Year: the WSOP's season-long race, scored with its 2026 formula.
 *
 * Every finish in an eligible bracelet event earns points (researched December
 * 11, 2026: VIP-Grinders' POY guide, PokerStrategy, SoMuchPoker; checked
 * against a published result, below):
 *
 *   points = C × buy-in^(1/4.5) × |ln(place ÷ entries)|^1.7
 *
 * - C by finish: 6 for the winner, 4 for the rest of the final table, 2 for
 *   the other places paid, 1 for everyone else.
 * - buy-in in US dollars. Its 4.5th root means a $10,000 event is worth about
 *   1.7 times a $1,000 one.
 * - place ÷ entries (re-entries count in the entries): the further through the
 *   field, the bigger |ln|; it grows with the field, so a win in a big field is
 *   worth more. A first-hour bust earns next to nothing.
 * - Points once per event: a player who re-enters scores their best entry.
 * - Only a player's best 15 results count.
 * - Players out at the same stage of a bracket share the average of those
 *   places' points.
 * - Every event counts but the Tag Team (#66), as in the real race. (The real
 *   race also leaves out the events open only to some: Industry Employees,
 *   Seniors, Ladies. Here those are open events, under new names, and count.)
 *
 * Check: the 2026 WSOP Europe Main Event (€5,300, about $6,100; 2,617 entries)
 * gave its winner 1,392 points; 6 × 6100^(1/4.5) × ln(2617)^1.7 = 1,389.
 *
 * The real race also counts WSOP Europe (spring) and WSOP Paradise (December);
 * here it's the Las Vegas series alone.
 */
import type { EventDef } from "../events/library";
import { HERO, type FinalSummary } from "./world";
import type { World } from "./store";

/** Events that don't count: the Tag Team (the 2026 numbering). */
export const POY_EXCLUDED: ReadonlySet<number> = new Set([66]);

/** How many of a player's results count. */
export const POY_BEST = 15;

export const poyEligible = (e: Pick<EventDef, "number">) => !POY_EXCLUDED.has(e.number);

/** The finish multiplier C. */
export function poyMultiplier(place: number, placesPaid: number, finalTable: number): number {
  if (place === 1) return 6;
  if (place <= finalTable) return 4;
  if (place <= placesPaid) return 2;
  return 1;
}

/** Points for one finish (unrounded). */
export function poyPoints(buyIn: number, place: number, entries: number, placesPaid: number, finalTable: number): number {
  if (entries < 2 || place < 1 || place > entries) return 0;
  return poyMultiplier(place, placesPaid, finalTable) * Math.max(0, buyIn) ** (1 / 4.5) * Math.abs(Math.log(place / entries)) ** 1.7;
}

/** The places that share a finish: in a heads-up bracket, everyone out in the same round (17th to 32nd, say). */
export function sharedPlaces(place: number, bracket: boolean): [number, number] {
  if (!bracket || place <= 1) return [place, place];
  let hi = 2;
  while (hi < place) hi *= 2;
  return [hi / 2 + 1, hi];
}

export interface PoyEventInfo {
  readonly number: number;
  readonly name: string;
  readonly buyIn: number;
  /** Final-table size: the event's table size, the last eight in a heads-up bracket. */
  readonly finalTable: number;
  readonly bracket: boolean;
}

export const poyEventInfo = (e: EventDef): PoyEventInfo => ({
  number: e.number,
  name: e.name,
  buyIn: e.buyIn,
  finalTable: e.rounds ? 8 : e.tableMax,
  bracket: !!e.rounds,
});

/** Points for a finish in an event, sharing bracket rounds. */
export function pointsFor(info: PoyEventInfo, place: number, entries: number, placesPaid: number): number {
  const [lo, hi] = sharedPlaces(place, info.bracket);
  let sum = 0;
  for (let p = lo; p <= hi; p++) sum += poyPoints(info.buyIn, p, entries, placesPaid, info.finalTable);
  return sum / (hi - lo + 1);
}

/** One counted (or not) result. */
export interface PoyResult {
  readonly event: number;
  readonly place: number;
  readonly entries: number;
  readonly prize: number;
  readonly points: number;
  /** Among the player's best 15. */
  readonly counted: boolean;
}

export interface PoyRow {
  /** Pool id, or `HERO` for you. */
  readonly id: number;
  readonly hero: boolean;
  /** Their best 15 results' points. */
  readonly points: number;
  readonly results: readonly PoyResult[];
  readonly events: number;
  readonly cashes: number;
  readonly finalTables: number;
  readonly wins: number;
  readonly earnings: number;
}

export interface PoyStandings {
  /** Best first; ties by more wins, then final tables, then cashes. */
  readonly rows: readonly PoyRow[];
  /** Finished eligible events counted, and how many of them had each player's place (events finished before places were kept count only your own result). */
  readonly eventsCounted: number;
  readonly eventsWithoutPlaces: number;
}

/** A finished event as the standings need it. */
export interface PoyFinished {
  readonly info: PoyEventInfo;
  readonly final: FinalSummary;
  /** Pool ids of persons 1 and up (`World.fields`). */
  readonly field: readonly number[];
}

/**
 * The standings from every finished eligible event: each person's best place in
 * each event, then each player's best 15.
 */
export function poyStandings(finished: readonly PoyFinished[]): PoyStandings {
  const byPlayer = new Map<number, PoyResult[]>();
  let eventsCounted = 0;
  let eventsWithoutPlaces = 0;
  const add = (id: number, r: Omit<PoyResult, "counted">) => {
    let list = byPlayer.get(id);
    if (!list) byPlayer.set(id, (list = []));
    list.push({ ...r, counted: false });
  };
  for (const { info, final, field } of finished) {
    if (POY_EXCLUDED.has(info.number)) continue;
    eventsCounted++;
    const result = (place: number) => ({
      event: info.number,
      place,
      entries: final.entries,
      prize: final.prizes?.[place - 1] ?? 0,
      points: pointsFor(info, place, final.entries, final.placesPaid),
    });
    const places = final.places;
    if (places) {
      places.forEach((place, person) => {
        if (!place) return;
        // An open seat (0: nobody drawn for it) is no one: only you are HERO.
        const id = person === HERO ? HERO : field[person - 1];
        if (id !== undefined && (person === HERO || id > 0)) add(id, result(place));
      });
    } else {
      eventsWithoutPlaces++;
      const best = final.yours.reduce((b, y) => Math.min(b, y.place), Infinity);
      if (Number.isFinite(best)) add(HERO, result(best));
    }
  }
  const rows: PoyRow[] = [];
  for (const [id, list] of byPlayer) {
    const ranked = [...list].sort((a, b) => b.points - a.points);
    const counted = new Set(ranked.slice(0, POY_BEST));
    const results = list.map((r) => (counted.has(r) ? { ...r, counted: true } : r));
    rows.push({
      id,
      hero: id === HERO,
      points: ranked.slice(0, POY_BEST).reduce((s, r) => s + r.points, 0),
      results,
      events: list.length,
      cashes: list.filter((r) => r.prize > 0).length,
      finalTables: list.filter((r) => r.points > 0 && r.place <= finalTableOf(finished, r.event)).length,
      wins: list.filter((r) => r.place === 1).length,
      earnings: list.reduce((s, r) => s + r.prize, 0),
    });
  }
  rows.sort((a, b) => b.points - a.points || b.wins - a.wins || b.finalTables - a.finalTables || b.cashes - a.cashes || a.id - b.id);
  return { rows, eventsCounted, eventsWithoutPlaces };
}

function finalTableOf(finished: readonly PoyFinished[], event: number): number {
  return finished.find((f) => f.info.number === event)?.info.finalTable ?? 9;
}

/** A season's race, kept in the career once the series is over. */
export interface PoySeason {
  readonly season: number;
  readonly winner: string;
  readonly winnerCountry?: string;
  readonly winnerPoints: number;
  /** Your place in the race and your points (absent if you played no eligible event). */
  readonly heroRank?: number;
  readonly heroPoints?: number;
  /** The top ten. */
  readonly top: readonly { name: string; country?: string; points: number; wins: number; hero?: boolean }[];
  readonly players: number;
}

/** The race so far in a series: every finished eligible event. */
export function poyFromWorld(w: World, events: readonly EventDef[]): PoyStandings {
  const finished: PoyFinished[] = [];
  for (const e of events) {
    const final = w.events[e.number]?.final;
    if (final) finished.push({ info: poyEventInfo(e), final, field: w.fields[e.number] ?? [] });
  }
  return poyStandings(finished);
}

/** The season's race as the career keeps it. */
export function poySeason(
  season: number,
  standings: PoyStandings,
  who: (id: number) => { name: string; country?: string },
): PoySeason | null {
  const first = standings.rows[0];
  if (!first) return null;
  const heroAt = standings.rows.findIndex((r) => r.hero);
  return {
    season,
    winner: who(first.id).name,
    winnerCountry: who(first.id).country,
    winnerPoints: Math.round(first.points),
    ...(heroAt >= 0 ? { heroRank: heroAt + 1, heroPoints: Math.round(standings.rows[heroAt]!.points) } : {}),
    top: standings.rows.slice(0, 10).map((r) => ({ ...who(r.id), points: Math.round(r.points), wins: r.wins, ...(r.hero ? { hero: true } : {}) })),
    players: standings.rows.length,
  };
}

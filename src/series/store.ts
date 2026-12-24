import { PLAYABLE_GAMES } from "../events/library";
import { bigGet, bigRemove, bigSet } from "../game/bigStore";
/**
 * The live series as it's kept between visits, one per career: the series
 * clock, every event's field, and each event's state (not started, running,
 * or over with its summary). Saved gzipped in this browser.
 *
 * While you're alive in an event (seated, or booked to sit down), your table's
 * own save (`game/save.ts`) is that event's state and the world leaves it alone;
 * when you leave it (bust, time out), it comes back here and plays on.
 */
import type { EventDef } from "../events/library";
import type { Player } from "../players/createPlayer";
import type { Tournament } from "../game/tournament";
import { isTournamentOver } from "../game/tournament";
import { decode, encode, gunzip, gzip } from "../game/save";
import { finalSummary, planFields, timesOf, type FinalSummary } from "./world";
import { timelineOf, type Highlights, type Timeline } from "./review";

/** What you did in an event so far (your trackers, hand records, feed): kept when you step away, for re-entering and for the result. */
export type HeroEventData = Record<string, unknown>;

export interface WorldEvent {
  readonly number: number;
  readonly seed: number;
  /** Running (absent before the start, and once it's over). */
  readonly tour?: Tournament;
  readonly banks?: number[];
  /** Once it's over. */
  readonly final?: FinalSummary;
  /** Your part in it, kept while you're away from the table. */
  readonly hero?: HeroEventData;
  /** You're seated or booked: your table drives this event. */
  readonly heroAlive?: boolean;
  /** Your results are in your career. */
  readonly recorded?: boolean;
  /** The hands worth remembering, picked as it plays (for the review once it's over). */
  readonly highlights?: Highlights;
  /** Once it's over: entries by level, players left and the average stack, the money and the days. */
  readonly timeline?: Timeline;
}

export interface World {
  readonly version: 1;
  readonly season: number;
  /** The series clock (series time: wall-clock ms, kept as UTC). */
  readonly clock: number;
  /**
   * Each playable event's field: pool ids by person (index person − 1, persons
   * 1 and up). In a series that draws players as they come free (`drawn`), it
   * fills as people sit down, 0 for a person not drawn yet.
   */
  readonly fields: Record<number, number[]>;
  readonly events: Record<number, WorldEvent>;
  /**
   * Players are drawn as they come to sit down, from those free then
   * (`draw.ts`), and can play one event after another. Unset: an older series,
   * every field drawn before it started (nobody in two events whose dates overlap).
   */
  readonly drawn?: true;
  /** Each pool player in an event (or drawn to sit down in one): that event's number. */
  readonly busy?: Record<number, number>;
  /** When each pool player last came out of an event (series time). */
  readonly freeAt?: Record<number, number>;
  /** How many events each pool player has sat down in so far (against their appetite, `appetite.ts`). */
  readonly played?: Record<number, number>;
}

const keyOf = (careerKey: string) => `mcsop.world.v1.${careerKey}`;

export async function loadWorld(careerKey: string): Promise<World | null> {
  try {
    const raw = await bigGet(keyOf(careerKey));
    return raw ? decode<World>(await gunzip(raw)) : null;
  } catch {
    return null;
  }
}

/** Each event as saved text, kept until the event changes: a series of 40 events re-packs only the few that moved on. */
const packed = new WeakMap<WorldEvent, string>();
const pause = () => new Promise<void>((r) => setTimeout(r));

/**
 * A series as text, the same as `encode(world)`. Events not packed since they last
 * changed are done one at a time, with a breath between them so the page never
 * freezes for the lot. Null if `stale` says a newer save has taken over.
 */
export async function encodeWorld(world: World, stale: () => boolean = () => false): Promise<string | null> {
  const { events, ...rest } = world;
  const parts: string[] = [];
  for (const [n, ev] of Object.entries(events)) {
    let text = packed.get(ev);
    if (text === undefined) {
      text = encode(ev);
      packed.set(ev, text);
      // (A hidden page's timers are slowed, and nobody sees it freeze.)
      if (typeof document === "undefined" || !document.hidden) await pause();
      if (stale()) return null;
    }
    parts.push(`${JSON.stringify(n)}:${text}`);
  }
  return `${encode(rest).slice(0, -1)},"events":{${parts.join(",")}}}`;
}

/**
 * Lets go of what an event kept from your table (everyone's stats, the hand feed,
 * your hands with their logs), once your result is in your career. `handsStored`:
 * your hands are safely in your career's own storage; if not, they stay here.
 */
export function dropTableLeftovers(ev: WorldEvent, handsStored: boolean): WorldEvent {
  if (!ev.hero || !ev.recorded || ev.heroAlive) return ev;
  const { hero, ...rest } = ev;
  if (handsStored) return rest;
  if (Object.keys(hero).every((k) => k === "rows" || k === "tourPlayers")) return ev;
  return { ...rest, hero: { rows: hero.rows, tourPlayers: hero.tourPlayers } };
}

/** Each career's latest save under way: one that a newer save overtakes waits for the newer one. */
const writing = new Map<string, Promise<boolean>>();

/** Saves a series. True once it (or a newer state of it) is stored. */
export function saveWorld(careerKey: string, world: World): Promise<boolean> {
  const work = async (): Promise<boolean> => {
    try {
      const overtaken = () => writing.get(careerKey) !== save;
      const plain = await encodeWorld(world, overtaken);
      const text = plain === null || typeof CompressionStream === "undefined" ? plain : await gzip(plain);
      if (text === null || overtaken()) return await writing.get(careerKey)!;
      if (await bigSet(keyOf(careerKey), text)) return true;
      console.warn("Couldn't save the series");
    } catch (e) {
      console.warn("Couldn't save the series", e);
    }
    return false;
  };
  // (Started a moment later, so `writing` points at this save before its work begins.)
  const save: Promise<boolean> = Promise.resolve().then(work);
  writing.set(careerKey, save);
  return save;
}

/**
 * Events marked as played at your table when you have no table: the seat was
 * lost (another game took over its save, or the page closed as you left). They
 * go back to the background, your seat checking and folding, so the event plays
 * on and your finish is settled like any other. `seatIn`: the event you really
 * are seated in.
 */
export function releaseLostSeats(w: World, seatIn: number | null): World {
  const lost = Object.values(w.events).filter((ev) => ev.heroAlive && ev.number !== seatIn);
  if (!lost.length) return w;
  return { ...w, events: { ...w.events, ...Object.fromEntries(lost.map((ev) => [ev.number, { ...ev, heroAlive: false, hero: ev.hero ?? {} }])) } };
}

export function deleteWorld(careerKey: string): void {
  void bigRemove(keyOf(careerKey));
}

/** Events the world plays: playable, with a date. */
export const worldEvents = (events: readonly EventDef[]) => events.filter((e) => e.levels.length > 0 && (e.game === "NLH HU" ? !!e.rounds : PLAYABLE_GAMES.has(e.game)));

/**
 * A saved series from before an event became playable (Limit Hold'em, say): the
 * new events join it, fields drawn as in `newWorld` (players already drawn
 * into the series' events at the same time are still free to play them).
 */
export function withNewEvents(w: World, events: readonly EventDef[], pool: readonly Player[], careerSeed: number, seedOf: (n: number) => number): World {
  const missing = worldEvents(events).filter((e) => !w.events[e.number]);
  if (!missing.length) return w;
  const fields = { ...w.fields, ...Object.fromEntries(w.drawn ? missing.map((e) => [e.number, []]) : planFields(missing, pool, w.season, careerSeed)) };
  const evs = { ...w.events, ...Object.fromEntries(missing.map((e) => [e.number, { number: e.number, seed: seedOf(e.number) }])) };
  return { ...w, fields, events: evs };
}

/**
 * A new series year: every event waiting for its start, the clock an hour before
 * the first. Fields fill as players sit down (`draw.ts`).
 */
export function newWorld(events: readonly EventDef[], _pool: readonly Player[], season: number, _careerSeed: number, seedOf: (n: number) => number): World {
  const playable = worldEvents(events);
  const fields = Object.fromEntries(playable.map((e) => [e.number, [] as number[]]));
  const starts = playable.map((e) => timesOf(e, season)?.from).filter((t): t is number => t !== undefined);
  const clock = (starts.length ? Math.min(...starts) : Date.UTC(2026 + season, 4, 26, 11)) - 3_600_000;
  const evs = Object.fromEntries(playable.map((e) => [e.number, { number: e.number, seed: seedOf(e.number) }]));
  return { version: 1, season, clock, fields, events: evs, drawn: true, busy: {}, freeAt: {}, played: {} };
}

/** An event whose tournament has just finished: keep its summary, drop the tournament. */
export function settle(ev: WorldEvent): WorldEvent {
  if (!ev.tour || !isTournamentOver(ev.tour)) return ev;
  return { ...ev, final: finalSummary(ev.tour), timeline: timelineOf(ev.tour), tour: undefined, banks: undefined };
}

/**
 * Every pool player's bankroll in this world: what they brought to the series
 * (`Player.bankroll`), moved by each finished event's buy-ins and prizes.
 * Each career is its own world, so the same player can be up in one and broke
 * in another. Only the players who played a finished event are listed;
 * everyone else still has their starting bankroll.
 */
export function worldBankrolls(w: World, byId: ReadonlyMap<number, Pick<Player, "bankroll">>): Map<number, number> {
  const out = new Map<number, number>();
  for (const ev of Object.values(w.events)) {
    const money = ev.final?.money;
    const field = w.fields[ev.number];
    if (!money || !field) continue;
    for (const [person, amount] of Object.entries(money)) {
      const id = field[Number(person) - 1];
      if (id === undefined || Number(person) < 1) continue;
      out.set(id, (out.get(id) ?? byId.get(id)?.bankroll ?? 0) + amount);
    }
  }
  return out;
}

/** One player's bankroll in this world. */
export const bankrollIn = (w: World | null, p: Pick<Player, "id" | "bankroll">, moved?: ReadonlyMap<number, number>) =>
  (moved ?? (w ? worldBankrolls(w, new Map([[p.id, p]])) : null))?.get(p.id) ?? p.bankroll ?? 0;

/** When the whole series is over: every event finished. */
export const seriesOver = (w: World) => Object.values(w.events).every((e) => !!e.final);

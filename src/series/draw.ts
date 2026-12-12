/**
 * Who plays each entry in the live series, drawn as they come to sit down.
 *
 * Nobody is ever in two events at once, and a player out of one event is free
 * to play the next, the way real players bust and register for the next
 * tournament. So an event's field isn't drawn before the series: each person
 * in it (a starting player, or a late registrant) is drawn only when they're
 * about to sit down, from the players free at that moment, weighted as any
 * field is (toughness, buy-in, game: `fieldWeights`).
 *
 * The world keeps who is where: `busy` (each player still in an event, or
 * drawn to sit down in one, with that event) and `freeAt` (when each last came
 * out of one, in series time). A player can be drawn only if they're in no
 * event and came out of their last one by the event's current time. A player
 * is out for good once they've busted and have no re-entry booked (or the event
 * is over); their bust time comes from the tournament's record.
 *
 * Every rule errs the same way: a player is never drawn before they're free.
 * Drawing happens a little ahead (before each stretch of play, for everyone
 * due in it), and releasing a little behind (at the bust's time, or the time
 * the event had reached), so some players are held a few minutes longer than
 * they would be, never less.
 */
import { eventOptions, type EventDef } from "../events/library";
import type { Player } from "../players/createPlayer";
import { fieldToughness, fieldWeights } from "../players/field";
import { memberOf } from "../players/teams";
import { appetites, appetitesById, chaseAppeal, chaserReEntrySkills, lateRegPull, volumeWeight } from "../players/appetite";
import { fieldGames } from "../game/mixed";
import { pairUp } from "../game/tagTeam";
import { withChoicePrefs } from "../game/dealersChoice";
import { createRng } from "../engine/rng";
import { entryName, isTournamentOver, laneLateReg, laneOf, teamName, totalEntries, type Tournament } from "../game/tournament";
import { HERO, seriesTimeAt, seriesTimeOf, timesOf } from "./world";
import type { EventTimes } from "./timetable";
import type { World } from "./store";

export interface PoolCtx {
  readonly pool: readonly Player[];
  readonly byId: ReadonlyMap<number, Player>;
}

/** Tag Team: the person number of an entry's partner is the entry's own plus this. 0 otherwise. */
const teamOffset = (t: Tournament) => (t.options.tagTeam ? (t.options.tagTeam.offset ?? totalEntries(t.options)) : 0);

/** Pool ids by person (index person − 1); 0 for a person not drawn yet. */
const idOf = (field: readonly number[], person: number) => field[person - 1] ?? 0;

/**
 * The persons not drawn yet who sit down by series time `until`: starting
 * players when their flight starts, late registrants at their arrival. An
 * arrival's series time is never counted later than it is (a late registrant
 * whose time falls on Day 2 is due a night early), so nobody sits down undrawn.
 */
export function dueUndrawn(t: Tournament, times: EventTimes, until: number, field: readonly number[]): number[] {
  const out = new Set<number>();
  const drawn = (person: number) => person === HERO || idOf(field, person) > 0;
  const flightStart = (f: number) => times.flightStarts?.[f] ?? times.from;
  for (const p of t.players) {
    if (p.entry !== 1 || drawn(p.person)) continue;
    if (flightStart(p.flight) <= until) out.add(p.person);
  }
  const bracket = !!t.bracket;
  for (const a of t.arrivals) {
    if (a.entry !== 1 || drawn(a.person)) continue;
    const at = bracket ? flightStart(a.flight) : flightStart(a.flight) + a.atMs;
    if (at <= until) out.add(a.person);
  }
  return [...out].sort((a, b) => a - b);
}

const weightCache = new WeakMap<readonly Player[], Map<number, Float64Array>>();
/**
 * Each pool player's weight for an event, before their appetite: skill by
 * toughness, the buy-in against their bankroll, the game against their
 * specialty (as when whole fields were drawn up front), and how much a pro
 * wants this kind of event (`chaseAppeal`).
 */
export function weightsOf(pool: readonly Player[], e: EventDef): Float64Array {
  let byEvent = weightCache.get(pool);
  if (!byEvent) weightCache.set(pool, (byEvent = new Map()));
  let w = byEvent.get(e.number);
  if (!w) {
    const o = eventOptions(e);
    const games = fieldGames(o);
    w = fieldWeights(pool, fieldToughness(o.fieldToughness ?? 0), o.buyInDollars, games);
    const look = {
      buyInDollars: o.buyInDollars ?? e.buyIn,
      mixedOrNonHoldem: typeof games === "string" ? games !== "holdem" || !/NO-LIMIT HOLD/i.test(e.name) : games.length > 1,
      championship: /CHAMPIONSHIP|MAIN EVENT/i.test(e.name),
      entries: e.expectedEntries,
    };
    const app = appetites(pool);
    for (let i = 0; i < pool.length; i++) w[i]! *= chaseAppeal(app.get(pool[i]!.id)!.tier, look);
    byEvent.set(e.number, w);
  }
  return w;
}

/** Whether a pool player can be drawn at series time `at`: in no event, out of their last by then, not already in this one. */
export const isFree = (w: Pick<World, "busy" | "freeAt">, id: number, at: number) => w.busy?.[id] === undefined && (w.freeAt?.[id] ?? -Infinity) <= at;

/** Draws `count` free players (fewer if not enough are free), weighted, the same for the same seed. */
function drawFree(w: World, e: EventDef, ctx: PoolCtx, count: number, at: number, seed: number, exclude: ReadonlySet<number>, regProgress = 0): Player[] {
  if (count <= 0) return [];
  const weights = weightsOf(ctx.pool, e);
  const app = appetites(ctx.pool);
  const played = w.played ?? {};
  const rng = createRng(seed >>> 0 || 1);
  const idx: number[] = [];
  const keys: number[] = [];
  for (let i = 0; i < ctx.pool.length; i++) {
    const p = ctx.pool[i]!;
    // The rng is drawn for every player, free or not, so one player's being busy doesn't reshuffle everyone else.
    const u = rng() || Number.MIN_VALUE;
    if (exclude.has(p.id) || !isFree(w, p.id, at)) continue;
    idx.push(i);
    // Weighted by what's left of their appetite for the series: the pros keep coming back.
    // The chasers mostly come late in registration (`lateRegPull`).
    const a = app.get(p.id)!;
    keys.push(Math.log(u) / (weights[i]! * volumeWeight(a.events, played[p.id] ?? 0) * lateRegPull(a.tier, regProgress)));
  }
  const order = idx.map((_, k) => k).sort((a, b) => keys[b]! - keys[a]!);
  return order.slice(0, count).map((k) => ctx.pool[idx[k]!]!);
}

/** How far into late registration persons arrive, on average: their arrival time against their lane's close (0 for the starting field). */
function regProgressOf(t: Tournament, persons: readonly number[]): number {
  const at = new Map(t.arrivals.map((a) => [a.person, a]));
  let sum = 0;
  for (const person of persons) {
    const a = at.get(person);
    if (!a) continue;
    const close = laneLateReg(t, laneOf(t, a.flight))?.closeMs;
    if (close) sum += Math.min(1, a.atMs / close);
  }
  return persons.length ? sum / persons.length : 0;
}

/**
 * Fills in names and skills on a tournament for the drawn persons that don't
 * have them yet (its names, re-entry skills, Dealer's Choice preferences, Tag
 * Team members, and the names on their entries).
 */
export function withDrawnNames(t: Tournament, field: readonly number[], byId: ReadonlyMap<number, Player>): Tournament {
  const o = t.options;
  const fresh: number[] = [];
  field.forEach((id, i) => {
    // (A saved series reads a person still to be drawn as null.)
    if (id > 0 && o.names[i + 1] == null) fresh.push(i + 1);
  });
  if (!fresh.length) return t;
  const names = o.names.slice();
  const reSkills = o.reEntry ? (o.reEntry.skills ?? []).slice() : undefined;
  const members = o.tagTeam ? (o.tagTeam.members ?? []).slice() : undefined;
  const prefs = o.dealersChoice ? (o.dealersChoice.prefs ?? []).slice() : undefined;
  for (const person of fresh) {
    const p = byId.get(field[person - 1]!);
    if (!p) continue;
    names[person] = `${p.firstName} ${p.lastName}`;
    // The POY chasers fire again whenever they can.
    if (reSkills) reSkills[person] = appetitesById(byId).get(p.id)?.tier === "chaser" ? chaserReEntrySkills(p.skills) : p.skills;
    if (members) members[person] = memberOf(p);
    if (prefs) prefs[person] = withChoicePrefs(o, [p]).dealersChoice?.prefs?.[0] ?? null;
  }
  const options = {
    ...o,
    names,
    ...(o.reEntry ? { reEntry: { ...o.reEntry, skills: reSkills } } : {}),
    ...(o.tagTeam ? { tagTeam: { ...o.tagTeam, members } } : {}),
    ...(o.dealersChoice ? { dealersChoice: { ...o.dealersChoice, prefs } } : {}),
  } as Tournament["options"];
  const offset = teamOffset(t);
  const touched = new Set(fresh.map((p) => (offset && p >= offset ? p - offset : p)));
  const players = t.players.map((p) => {
    if (!touched.has(p.person) || p.isHero) return p;
    return { ...p, name: p.team ? teamName(options, p.person) : entryName(names[p.person] ?? p.name, p.entry) };
  });
  return { ...t, options, players };
}

/**
 * Draws everyone due to sit down by series time `until` from the players free
 * now (the event's current time), marks them busy in this event, and fills in
 * their names. Tag Team: an entry's two players are drawn and paired together.
 * Worlds from before drawing as players came free (`World.drawn` unset) are
 * left as they are.
 */
export function drawDue(w: World, e: EventDef, t: Tournament, until: number, ctx: PoolCtx): { world: World; tour: Tournament } {
  if (!w.drawn) return { world: w, tour: t };
  const times = timesOf(e, w.season);
  if (!times) return { world: w, tour: t };
  const field = (w.fields[e.number] ?? []).slice();
  const due = dueUndrawn(t, times, until, field);
  if (!due.length) {
    const named = withDrawnNames(t, field, ctx.byId);
    return { world: w, tour: named };
  }
  const now = Math.max(times.from, seriesTimeOf(t, times));
  const exclude = new Set(field.filter((id) => id > 0));
  const seed = t.options.seed ^ Math.imul(due[0]! + 1, 0x9e3779b1) ^ Math.imul(due.length, 0x85ebca6b);
  const offset = teamOffset(t);
  // How far into late registration these seats come (0 the start, 1 the close), on average, each on its own lane's clock.
  const progress = regProgressOf(t, due);
  const busy = { ...(w.busy ?? {}) };
  const played = { ...(w.played ?? {}) };
  const set = (person: number, p: Player) => {
    while (field.length < person) field.push(0);
    field[person - 1] = p.id;
    busy[p.id] = e.number;
    played[p.id] = (played[p.id] ?? 0) + 1;
  };
  if (offset) {
    // Two players an entry: draw twice as many, then pair them up as real teams form.
    const drawn = drawFree(w, e, ctx, due.length * 2, now, seed, exclude, progress);
    const captains = drawn.slice(0, Math.min(due.length, Math.floor(drawn.length / 2)));
    const rest = drawn.slice(captains.length);
    const picks = pairUp(captains, rest, seed);
    const used = new Set(picks.filter((i) => i >= 0));
    const spare = rest.map((_, i) => i).filter((i) => !used.has(i));
    captains.forEach((c, k) => {
      const partner = rest[picks[k]! >= 0 ? picks[k]! : (spare.shift() ?? -1)];
      if (!partner) return;
      set(due[k]!, c);
      set(due[k]! + offset, partner);
    });
  } else {
    drawFree(w, e, ctx, due.length, now, seed, exclude, progress).forEach((p, k) => set(due[k]!, p));
  }
  let tour = withDrawnNames(t, field, ctx.byId);
  // Not enough players free (shouldn't happen with a 50,000-player pool): those late registrants never come.
  const missing = new Set(due.filter((person) => idOf(field, person) === 0));
  if (missing.size) tour = { ...tour, arrivals: tour.arrivals.filter((a) => !missing.has(a.person)) };
  return { world: { ...w, fields: { ...w.fields, [e.number]: field }, busy, played }, tour };
}

/**
 * Frees the players who are out of an event for good: busted with no re-entry
 * booked, or everyone once it's over. Each is free from their bust's series time
 * (or the time the event has reached, if that's sooner to know).
 */
export function releaseOut(w: World, e: EventDef, t: Tournament): World {
  if (!w.drawn) return w;
  const times = timesOf(e, w.season);
  const field = w.fields[e.number];
  if (!times || !field?.length) return w;
  const over = isTournamentOver(t);
  const stillIn = new Set<number>();
  if (!over) {
    for (const p of t.players) if (p.stack > 0) stillIn.add(p.person);
    for (const a of t.arrivals) stillIn.add(a.person);
  }
  const offset = teamOffset(t);
  const end = seriesTimeOf(t, times);
  let lastEntry: Map<number, number> | null = null;
  let bustClock: Map<number, number> | null = null;
  let busy: Record<number, number> | null = null;
  let freeAt: Record<number, number> | null = null;
  field.forEach((id, i) => {
    if (!id || w.busy?.[id] !== e.number) return;
    const person = i + 1;
    const owner = offset && person >= offset ? person - offset : person;
    if (stillIn.has(owner)) return;
    let when = end;
    if (!over) {
      if (!lastEntry) {
        lastEntry = new Map();
        for (const p of t.players) lastEntry.set(p.person, p.id);
        bustClock = new Map();
        for (const ev of t.events) if (ev.type === "bust") bustClock.set(ev.player, ev.clockMs);
      }
      const entry = lastEntry.get(owner);
      const clock = entry !== undefined ? bustClock!.get(entry) : undefined;
      if (entry !== undefined && clock !== undefined) when = Math.min(end, seriesTimeAt(t, times, laneOf(t, t.players[entry]!.flight), clock));
    }
    busy ??= { ...(w.busy ?? {}) };
    freeAt ??= { ...(w.freeAt ?? {}) };
    delete busy[id];
    freeAt[id] = when;
  });
  return busy ? { ...w, busy, freeAt: freeAt! } : w;
}

/**
 * Your table's event draws a day at a time: everyone due before the event's next
 * day starts (all of Day 1's flights on Day 1), as your table can run that far
 * between visits to the world. Infinity on the last day.
 */
export const tableHorizon = (t: Tournament, times: EventTimes) => times.dayStarts[t.day] ?? Infinity;

/** A seat's stand-in for a person not drawn yet, where a list needs someone (id 0: never seated, as their arrival waits until they're drawn). */
export const standIn = (like: Player): Player => ({ ...like, id: 0, firstName: "Seat", lastName: "open" });
export const isStandIn = (p: Pick<Player, "id"> | undefined) => !p || p.id === 0;

/**
 * The series world: every event runs on one series clock, whether you play it
 * or not. Plain data and functions, so it runs in the background worker, on the
 * page, or in tests.
 *
 * - `planFields`: who plays each event. Each event's field is drawn from the
 *   player pool (weighted by the event's toughness and buy-in, as before),
 *   leaving out everyone drawn for an earlier event whose days overlap it, so
 *   no one plays two events at once.
 * - `startEvent`: the event's tournament, with you not registered (`heroAbsent`).
 * - `advanceEvent`: plays it on to a series time: day by day, each day starting
 *   at its start time on its date, stopping overnight once a day's levels are
 *   done.
 * - `liveSummary` / `finalSummary`: what the schedule's tiles show.
 */
import { rankHole, type GameKind } from "../engine/games";
import { playSkills } from "../players/expertise";
import type { EventDef } from "../events/library";
import { eventOptions } from "../events/library";
import type { Player } from "../players/createPlayer";
import { drawField, fieldToughness, type Quality } from "../players/field";
import { drawTeams, memberOf } from "../players/teams";
import { createRng } from "../engine/rng";
import { describeHand, rankHand } from "../engine/handRank";
import { cardFromString } from "../engine/cards";
import { offscreenDecider, type FieldInit } from "../game/offscreen";
import { TIME_BANK_MS } from "../game/clock";
import { activeTables, advanceTables, bracketStages, dayEndFor, flightClock, isTournamentOver, laneLevels, laneName, laneOf, newTournament, organise, partnerOf, placeIn, playersLeft, splitDay2, splitFlights, totalEntries, tournamentClock, type Tournament } from "../game/tournament";
import { levelNumberAt } from "../game/session";
import { withChoicePrefs } from "../game/dealersChoice";
import { fieldGames } from "../game/mixed";
import { eventTimes, overlap, type EventTimes } from "./timetable";

/** You are person 0 in every event; the field are persons 1 and up. */
export const HERO = 0;

/** How many days an event runs: one per day plan, plus the final day. */
export const dayCount = (e: EventDef) => (e.rounds ? bracketStages(eventOptions(e)).length : e.days.length + 1);

/** A bracket plays its flights one after another, each a day of its own (Day 1A, Day 1B, Day 2...): every flight after the first is one of its days. */
export const timesOf = (e: EventDef, season: number): EventTimes | null =>
  eventTimes(
    {
      dayStart: e.dayStart,
      startTime: e.startTime,
      dayCount: dayCount(e),
      flightStarts: e.flightStarts,
      dayStarts: e.rounds && e.flightStarts ? [...e.flightStarts.slice(1), ...(e.dayStarts ?? [])] : e.dayStarts,
      day2Starts: e.day2Groups,
    },
    season,
  );

/**
 * Lanes on their own dates: the flights of Day 1, or the groups of a split Day 2
 * (Day 2ABC, Day 2D). Each has its own clock and its own place on the calendar;
 * its clock reads `t.dayStartMs` (0 on Day 1) at its start. Undefined when today isn't split that way.
 */
const laneStarts = (t: Tournament, times: EventTimes): readonly number[] | undefined =>
  !splitFlights(t) ? undefined : t.day === 1 ? times.flightStarts : splitDay2(t) ? times.day2Starts : undefined;
const ownDates = (t: Tournament, times: EventTimes) => !!laneStarts(t, times);

/** The series time at a clock time on one lane's clock (a flight on Day 1, a group on a split Day 2), or the event's. */
export function seriesTimeAt(t: Tournament, times: EventTimes, flight: number, clockMs: number): number {
  const starts = laneStarts(t, times);
  if (starts) return (starts[flight] ?? times.from) + clockMs - t.dayStartMs;
  const dayStart = times.dayStarts[Math.min(t.day, times.dayStarts.length) - 1] ?? times.from;
  return dayStart + Math.max(0, clockMs - t.dayStartMs);
}

/** An event's seed in a season: the same every time for the same career. */
export const eventSeed = (careerSeed: number, season: number, number: number) => ((careerSeed ^ Math.imul(season + 1, 0x9e3779b9) ^ Math.imul(number, 0x85ebca6b)) >>> 0) || 1;

/** The tournament options for an event in the world (you not registered). */
export function worldOptions(e: EventDef, seed: number, drawLate = false) {
  return { ...eventOptions(e), seed, heroId: HERO, heroAbsent: true, outHandsHeroOnly: true, ...(drawLate ? { drawLate: true } : {}) };
}

/**
 * Each playable event's field (pool ids, for persons 1 and up), in event-number
 * order: nobody drawn for an event is drawn for a later one whose days overlap it.
 */
export function planFields(events: readonly EventDef[], pool: readonly Player[], season: number, careerSeed: number, quality: Quality = "standard"): Map<number, number[]> {
  const out = new Map<number, number[]>();
  const placed: { times: EventTimes; ids: Set<number> }[] = [];
  for (const e of [...events].sort((a, b) => a.number - b.number)) {
    const times = timesOf(e, season);
    if (!times) continue;
    const seed = eventSeed(careerSeed, season, e.number);
    const options = worldOptions(e, seed);
    const count = totalEntries(options) - 1;
    const busy = new Set<number>();
    for (const p of placed) if (overlap(p.times, times)) for (const id of p.ids) busy.add(id);
    const free = busy.size ? pool.filter((p) => !busy.has(p.id)) : pool;
    const toughness = fieldToughness(options.fieldToughness ?? 0, quality);
    // Tag Team: two players to an entry. The field holds persons 1 and up: the other entries' players, then every
    // partner, the first of them waiting for you (you choose your own when you register: `withPartner`).
    const field = options.tagTeam
      ? drawTeams(free, count + 1, seed, toughness, e.buyIn, fieldGames(options)).slice(1)
      : drawField(free, count, seed, toughness, e.buyIn, fieldGames(options));
    const ids = field.map((p) => p.id);
    out.set(e.number, ids);
    placed.push({ times, ids: new Set(ids) });
  }
  return out;
}

/** Who plays, for the decider: you (null) and the field by person, each with the skills they bring to this game (`playSkills`). */
export function fieldInit(opponentIds: readonly number[], byId: ReadonlyMap<number, Player>, game: GameKind = "holdem"): FieldInit {
  // A person not drawn yet (0) has no one to play for them: their seat waits until they're drawn.
  return { heroId: HERO, field: [null, ...opponentIds.map((id) => (id > 0 && byId.get(id) ? { skills: playSkills(byId.get(id)!, game), tempoId: id } : null))] };
}

/**
 * An event's tournament at its start, you not registered. With `drawLate` (a
 * series drawing players as they come free) `opponents` is empty: each is drawn
 * as they come to sit down (`draw.ts`).
 */
export function startEvent(e: EventDef, seed: number, heroName: string, opponents: readonly Player[], drawLate = false): Tournament {
  const options = worldOptions(e, seed, drawLate);
  const reEntry = options.reEntry ? { ...options.reEntry, skills: [null, ...opponents.map((p) => p.skills)] } : undefined;
  const tagTeam = options.tagTeam ? { tagTeam: { offset: totalEntries(options), members: [null, ...opponents.map(memberOf)] } } : {};
  return newTournament(withChoicePrefs({ ...options, reEntry, ...tagTeam, names: [heroName, ...opponents.map((p) => `${p.firstName} ${p.lastName}`)] }, [null, ...opponents]));
}

/**
 * Tag Team: you and the partner you chose, put into the event as you register.
 * Your partner takes the place in the field kept for yours (person `offset`):
 * the field's ids, the tournament's names and the team plan's view of them.
 * Returns the new field (pool ids, persons 1 and up) and tournament.
 */
export function withPartner(t: Tournament, field: readonly number[], partner: Player, heroName: string): { field: number[]; tour: Tournament } {
  const offset = t.options.tagTeam?.offset ?? 0;
  const slot = offset - 1;
  const ids = field.slice();
  // Whoever held the slot gives it up; if your partner was in the field already (as someone else's), they swap.
  const was = ids.indexOf(partner.id);
  if (was >= 0 && was !== slot) ids[was] = ids[slot]!;
  ids[slot] = partner.id;
  const names = t.options.names.slice();
  const partnerName = `${partner.firstName} ${partner.lastName}`;
  if (was >= 0 && was !== slot) names[was + 1] = names[offset]!;
  names[0] = heroName;
  names[offset] = partnerName;
  const members = (t.options.tagTeam?.members ?? []).slice();
  if (was >= 0 && was !== slot) members[was + 1] = members[offset] ?? null;
  members[offset] = memberOf(partner);
  const options = { ...t.options, names, tagTeam: { ...t.options.tagTeam, offset, members } };
  const name = (person: number) => `${names[person] ?? ""} / ${names[person + offset] ?? ""}`;
  const players = t.players.map((p) => (p.team ? { ...p, name: name(p.person) } : p));
  return { field: ids, tour: { ...t, options, players } };
}

/** The series time a tournament has reached: its day's start plus the time played that day. */
export function seriesTimeOf(t: Tournament, times: EventTimes): number {
  const starts = laneStarts(t, times);
  if (starts) {
    // How far the event has got: the lane furthest behind that still has play left today.
    let behind = Infinity;
    let latest = times.from;
    for (let f = 0; f < starts.length; f++) {
      const clock = flightClock(t, f);
      const at = starts[f]! + clock - t.dayStartMs;
      latest = Math.max(latest, at);
      if (!flightDone(t, f)) behind = Math.min(behind, at);
    }
    return behind < Infinity ? behind : latest;
  }
  const dayStart = times.dayStarts[Math.min(t.day, times.dayStarts.length) - 1] ?? times.from;
  return dayStart + Math.max(0, tournamentClock(t) - t.dayStartMs);
}

/** A lane's day is over: every table of it has played its levels (or can't play), and no one is due to register before its end (one due after comes tomorrow). */
export function flightDone(t: Tournament, flight: number): boolean {
  const mine = activeTables(t).filter((x) => x.flight === flight);
  return mine.length > 0 && mine.every((x) => x.clockMs >= dayEndFor(t, x)) && !t.arrivals.some((a) => laneOf(t, a.flight) === flight && a.atMs < dayEndFor(t, { flight }));
}

/** The tournament clock a series time means on the event's current day (it can't run backwards). */
export function clockAt(t: Tournament, times: EventTimes, seriesMs: number): number;
export function clockAt(t: Tournament, times: EventTimes, seriesMs: number, perFlight: true): number | number[];
export function clockAt(t: Tournament, times: EventTimes, seriesMs: number, perFlight = false): number | number[] {
  const starts = laneStarts(t, times);
  if (starts) {
    // A lane waiting for its date stays where its tables are: floored at its table furthest behind, not its furthest on,
    // or the tables behind would play up to the one ahead, run a hand past it, and so creep on a day early.
    const behind = (f: number) => Math.min(flightClock(t, f), ...activeTables(t).filter((x) => x.flight === f).map((x) => x.clockMs));
    const each = starts.map((start, f) => Math.max(behind(f), t.dayStartMs + seriesMs - start));
    return perFlight ? each : Math.max(...each);
  }
  const dayStart = times.dayStarts[Math.min(t.day, times.dayStarts.length) - 1] ?? times.from;
  return Math.max(tournamentClock(t), t.dayStartMs + (seriesMs - dayStart));
}

/**
 * Plays an event on to a series time: each day up to the time (or to its end,
 * if the time is past it), then the next day from its own start. Nothing
 * happens before Day 1 starts. `banks` (time banks by entry) is changed in place.
 */
export function advanceEvent(t: Tournament, times: EventTimes, seriesMs: number, init: FieldInit, banks: number[], rng: () => number, onProgress?: (t: Tournament) => void): Tournament {
  let tour = t;
  // Only events you're not at the table of are played here: a seat of yours left in one checks and folds, or the event would wait on it forever.
  const decide = offscreenDecider({ ...init, heroAway: true }, banks, rng);
  while (banks.length < tour.players.length + tour.arrivals.length) banks.push(TIME_BANK_MS);
  for (let guard = 0; guard < 10_000 && !isTournamentOver(tour); guard++) {
    const day = tour.day;
    const dayStart = times.dayStarts[Math.min(day, times.dayStarts.length) - 1] ?? times.from;
    if (seriesMs < dayStart) break; // overnight, or not started yet
    const target = clockAt(tour, times, seriesMs, true);
    const clocks = (x: Tournament) => (typeof target === "number" ? [tournamentClock(x)] : target.map((_, f) => flightClock(x, f)));
    const before = clocks(tour);
    // A chunk at a time (two minutes of clock), so progress can be shown.
    const step = typeof target === "number" ? Math.min(target, before[0]! + 120_000) : target.map((x, f) => Math.min(x, before[f]! + 120_000));
    tour = organise(advanceTables(tour, decide, step, null, true));
    while (banks.length < tour.players.length + tour.arrivals.length) banks.push(TIME_BANK_MS);
    onProgress?.(tour);
    if (tour.day !== day) continue; // the day ended: the next starts on its own date
    const after = clocks(tour);
    const goals = typeof target === "number" ? [target] : target;
    if (after.every((c, f) => c >= goals[f]! || (typeof target !== "number" && flightDone(tour, f)))) break;
    if (after.every((c, f) => c === before[f])) break; // nothing more can happen today (the day is done, waiting for tomorrow)
  }
  return tour;
}

export interface LiveSummary {
  readonly kind: "live";
  readonly day: number;
  /** Lanes on their own dates: the Day 1 flight or Day 2 group under way (0 = the first). */
  readonly flight?: number;
  /** Its name: "A" for Day 1A, "ABC" for the Main Event's Day 2ABC. */
  readonly lane?: string;
  readonly level: number;
  readonly entries: number;
  readonly playersLeft: number;
  readonly averageStack: number;
  readonly bigBlind: number;
  readonly prizePool: number;
  readonly placesPaid: number;
  readonly inTheMoney: boolean;
  readonly minCash: number;
  readonly firstPrize: number;
  readonly registrationOpen: boolean;
  /** Overnight: the day's levels are done and the next day starts later. */
  readonly bagged: boolean;
}

export interface FinalSummary {
  readonly kind: "final";
  readonly entries: number;
  readonly prizePool: number;
  readonly placesPaid: number;
  readonly winner: string;
  readonly firstPrize: number;
  /** The winning hand: label, the winner's cards, what they made, and who they beat. */
  readonly winningHand: { label: string; cards: string; made: string | null; beat: string[] } | null;
  readonly day: number;
  readonly level: number;
  /** Your finishes, by entry (place and prize), if you played. */
  readonly yours: readonly { entry: number; place: number; prize: number; bounties?: number }[];
  /**
   * Each person's money from the event (prizes and bounties less every buy-in),
   * by person; persons who broke even are left out. The world turns persons
   * into pool players (`World.fields`) to move their bankrolls (`worldBankrolls`).
   */
  readonly money?: Readonly<Record<number, number>>;
  /**
   * Each person's best place (index = person, 0 for none), for Player of the
   * Year. Events finished before December 11, 2026 don't have it.
   */
  readonly places?: readonly number[];
  /** The prize for each place paid, first to last. */
  readonly prizes?: readonly number[];
  /** Bounty events: the bounty money paid out, and the biggest bounty earners. */
  readonly bounties?: { readonly total: number; readonly kind: "knockout" | "mystery"; readonly top: readonly { name: string; amount: number; knockouts: number }[]; readonly biggest: readonly { to: string; from: string; amount: number }[] };
}

export function liveSummary(t: Tournament, seriesMs: number, times: EventTimes): LiveSummary {
  const left = playersLeft(t);
  const chips = t.players.reduce((s, p) => s + p.stack, 0);
  // Lanes on their own dates: the level of the lane under way (the latest to have started).
  let flight: number | undefined;
  const starts = laneStarts(t, times);
  if (starts) {
    flight = 0;
    starts.forEach((start, f) => {
      if (start <= seriesMs) flight = f;
    });
  }
  const clock = flight === undefined ? tournamentClock(t) : flightClock(t, flight);
  const level = levelNumberAt(flight === undefined ? t.options : laneLevels(t, flight), clock) + 1;
  const pool = t.payouts.reduce((a, b) => a + b, 0);
  const dayStart = times.dayStarts[Math.min(t.day, times.dayStarts.length) - 1] ?? times.from;
  return {
    kind: "live",
    day: t.day,
    ...(flight !== undefined ? { flight, lane: laneName(t, flight) } : {}),
    level,
    entries: t.players.length,
    playersLeft: left,
    averageStack: left ? chips / left : 0,
    bigBlind: t.options.levels[Math.min(level, t.options.levels.length) - 1]?.bigBlind ?? 0,
    prizePool: pool,
    placesPaid: t.payouts.length,
    inTheMoney: left <= t.payouts.length,
    minCash: t.payouts[t.payouts.length - 1] ?? 0,
    firstPrize: t.payouts[0] ?? 0,
    registrationOpen: t.registrationOpen,
    // Overnight: today is done and the next day has not started yet (not merely behind the clock while it catches up).
    bagged: seriesMs < dayStart,
  };
}

/** Your finishes, by entry: place, prize and any bounties won. */
export function heroFinishes(t: Tournament): FinalSummary["yours"] {
  return t.players
    .filter((p) => p.person === HERO)
    .map((p) => {
      const place = placeIn(t, p.id) ?? t.players.length;
      const bounties = t.bounties?.won[p.id] ?? 0;
      // Tag Team: the prize is split evenly with your partner.
      const share = t.options.tagTeam ? 0.5 : 1;
      return { entry: p.entry, place, prize: (t.payouts[place - 1] ?? 0) * share, ...(bounties > 0 ? { bounties } : {}) };
    });
}

/**
 * You're out of this event for good, and your finish is settled: registration has
 * closed (no re-entering, and the field's size, so your place, is final), you
 * entered, and none of your entries is still alive or booked to arrive. From
 * here your result can go into your career without waiting for the event to end.
 */
export function heroOutForGood(t: Tournament): boolean {
  if (t.registrationOpen) return false;
  const mine = t.players.filter((p) => p.person === HERO);
  if (mine.length === 0) return false;
  if (t.arrivals.some((a) => a.person === HERO)) return false;
  return mine.every((p) => p.stack === 0 && placeIn(t, p.id) !== null);
}

export function finalSummary(t: Tournament): FinalSummary {
  const winner = t.players.find((p) => p.stack > 0)!;
  const log = t.winningHand;
  let winningHand: FinalSummary["winningHand"] = null;
  if (log) {
    const me = log.players.find((p) => p.tableSeat === winner.id);
    const board = log.hand.board ? log.hand.board.split(" ").map(cardFromString) : [];
    const made = me?.holeCards && board.length >= 3 ? describeHand(rankHole(me.holeCards.split(" ").map(cardFromString), board)) : null;
    winningHand = {
      label: log.hand.label ?? String(log.hand.handNumber),
      cards: me?.holeCards ?? "",
      made,
      beat: log.players.filter((p) => p.tableSeat !== winner.id && p.finalStack === 0 && p.startingStack > 0).map((p) => `${p.name}${p.holeCards ? ` (${p.holeCards})` : ""}`),
    };
  }
  const yours = heroFinishes(t);
  return {
    kind: "final",
    entries: t.players.length,
    prizePool: t.payouts.reduce((a, b) => a + b, 0),
    placesPaid: t.payouts.length,
    winner: winner.name,
    firstPrize: t.payouts[0] ?? 0,
    winningHand,
    day: t.day,
    level: levelNumberAt(t.options, tournamentClock(t)) + 1,
    yours,
    money: moneyByPerson(t),
    places: bestPlaces(t.players, (entry) => placeIn(t, entry)),
    prizes: t.payouts.slice(),
    ...(t.options.bounty && t.bounties ? { bounties: bountySummary(t) } : {}),
  };
}

/** Each person's best place (index = person; 0 for nobody there), for `FinalSummary.places`. */
export function bestPlaces(players: readonly { person: number }[], placeOf: (entry: number) => number | null): number[] {
  const out: number[] = [];
  players.forEach((p, entry) => {
    const place = placeOf(entry);
    if (place === null) return;
    const cur = out[p.person];
    if (!cur || place < cur) out[p.person] = place;
  });
  for (let i = 0; i < out.length; i++) out[i] ??= 0;
  return out;
}

/**
 * What each person took from the event: prizes and bounties, less a buy-in for
 * every entry. Tag Team splits both evenly between the two teammates.
 */
export function moneyByPerson(t: Tournament): Record<number, number> {
  const buyIn = t.options.buyInDollars ?? 0;
  const net: Record<number, number> = {};
  const add = (person: number, amount: number) => (net[person] = (net[person] ?? 0) + amount);
  for (const p of t.players) {
    const place = placeIn(t, p.id);
    const won = (place !== null ? (t.payouts[place - 1] ?? 0) : 0) + (t.bounties?.won[p.id] ?? 0) - buyIn;
    if (t.options.tagTeam) {
      add(p.person, won / 2);
      add(partnerOf(t.options, p.person), won / 2);
    } else add(p.person, won);
  }
  for (const k of Object.keys(net)) {
    const v = Math.round(net[Number(k)]!);
    if (v === 0) delete net[Number(k)];
    else net[Number(k)] = v;
  }
  return net;
}

/** Bounty totals for the review: everything paid, the top earners (by person) and the biggest single bounties. */
function bountySummary(t: Tournament): NonNullable<FinalSummary["bounties"]> {
  const log = t.bounties!.log;
  const byPerson = new Map<number, { name: string; amount: number; knockouts: number }>();
  for (const b of log) {
    const p = t.players[b.to]!;
    const cur = byPerson.get(p.person) ?? { name: p.name.replace(/ #\d+$/, ""), amount: 0, knockouts: 0 };
    cur.amount += b.amount;
    if (b.from !== b.to) cur.knockouts++;
    byPerson.set(p.person, cur);
  }
  return {
    total: log.reduce((a, b) => a + b.amount, 0),
    kind: t.options.bounty!.kind,
    top: [...byPerson.values()].sort((a, b) => b.amount - a.amount).slice(0, 10),
    biggest: [...log]
      .filter((b) => b.from !== b.to)
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 5)
      .map((b) => ({ to: t.players[b.to]!.name, from: t.players[b.from]!.name, amount: b.amount })),
  };
}

/** A fresh rng for an event's background play, different each time it's advanced but repeatable from the seed. */
export const worldRng = (seed: number, step: number) => createRng((seed ^ Math.imul(step + 1, 0x27d4eb2d)) >>> 0);

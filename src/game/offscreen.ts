/**
 * The tables you aren't watching, run as jobs: catching the other tables up
 * between your hands, and playing the whole event out once you're done. A job
 * is plain data in and out, so it can run in the background worker
 * (`tourWorker.ts`) or, where there is no worker, right here.
 */
import { addCounts, countsFromLogs } from "../bots/skillStats";
import { passiveAction } from "../engine/betting";
import { botView } from "../bots/botInput";
import { AVERAGE_SKILLS, chooseSkilledAction } from "../bots/skilledBot";
import { thinkTime, tempoFor } from "../bots/thinkTime";
import type { HandLog } from "../engine/handLog";
import { createRng } from "../engine/rng";
import { advanceEvent } from "../series/world";
import type { EventTimes } from "../series/timetable";
import type { Player } from "../players/createPlayer";
import { bankAfter, finalTableBanks, refillBanks, TIME_BANK_MS, TURN_DELAY_MS } from "./clock";
import { activeTables, canDeal, dayEndFor, laneCount, laneName, splitFlights, seatedPerson, flightClock, laneOf, sameMoment, advanceTables, handLogSink, isTournamentOver, latestEntry, organise, pendingEntryMs, playersLeft, tournamentClock, playerToAct, playOut, readyTable, tableOf, tourInfo, type Decider, type Tournament } from "./tournament";
import { highlightsFrom, type Highlights } from "../series/review";

type Skills = Player["skills"];

/** Who plays, by person (an entry's `person`; re-entries share it): each bot's skills and the id its tempo comes from. Null for you. */
export interface FieldInit {
  readonly heroId: number;
  readonly field: readonly ({ readonly skills: Skills; readonly tempoId: number } | null)[];
  /** You have no table in this event: any seat of yours checks and folds. */
  readonly heroAway?: boolean;
}

export type Job =
  /** Between your hands: the other tables catch up to your table's clock, then your table is made ready to deal. `tableId` is the table on screen. */
  | { readonly kind: "between"; readonly tour: Tournament; readonly tableId: number; readonly banks: readonly number[] }
  /** You're waiting to take a seat (registering late, or a re-entry booked for later): the event plays on until you're seated. */
  | { readonly kind: "wait"; readonly tour: Tournament; readonly banks: readonly number[] }
  /** You're out (or out of time): everything else is played to the end. */
  | { readonly kind: "playOut"; readonly tour: Tournament; readonly banks: readonly number[] }
  /** You're out of time: you sit out (check or fold) and the event plays on to the end of the day, or until you're out. */
  | { readonly kind: "sitOut"; readonly tour: Tournament; readonly banks: readonly number[] }
  /** The live series: an event plays on to a series time, day by day (`advanceEvent`). Carries its own field. */
  | {
      readonly kind: "series";
      readonly tour: Tournament;
      readonly banks: readonly number[];
      readonly init: FieldInit;
      readonly times: EventTimes;
      readonly untilMs: number;
      readonly seed: number;
    };

export interface JobResult {
  readonly tour: Tournament;
  /** Everyone's time banks after the job. */
  readonly banks: number[];
  /** Every hand finished during the job, for the whole-tournament stats. */
  readonly logs: HandLog[];
  /** Background series play: the hands worth remembering (its logs aren't kept). */
  readonly highlights?: Highlights;
}

export interface Progress {
  readonly playersLeft: number;
  readonly entries: number;
  readonly handsDealt: number;
  /** The tournament clock, while you wait to be seated. */
  readonly clockMs?: number;
  /** Your flight's day is over and the others are still playing theirs: which (as "Day 1B"), and where they've got to. */
  readonly flights?: { readonly names: string; readonly startMs: number; readonly levelClockMs: number; readonly dayEndMs: number };
}

/**
 * A bot short of time plays worse: under 30 seconds left in its bank its
 * Accuracy, Position and ICM awareness fall away, to almost nothing at zero.
 */
export function rushed(skills: Skills, bank: number): Skills {
  if (bank >= RUSHED_BELOW_MS) return skills;
  const keep = 0.1 + 0.9 * (bank / RUSHED_BELOW_MS);
  return { ...skills, accuracy: skills.accuracy * keep, icmAwareness: skills.icmAwareness * keep, positionAwareness: skills.positionAwareness * keep };
}
const RUSHED_BELOW_MS = 30_000;

/** Equity trials per off-screen decision: fewer in big fields, where thousands of hands are played out of sight. */
const trialsFor = (entries: number) => (entries > 200 ? 12 : 40);

/** How a bot (or you, sitting out) acts at a table you aren't watching. `banks` is spent as they think. */
export function offscreenDecider(init: FieldInit, banks: number[], rng: () => number): Decider {
  return (t, tableId, legal) => {
    const table = t.tables[tableId]!;
    const id = playerToAct(t, tableId)!;
    // Tag Team: whoever of the team is in the seat.
    const person = seatedPerson(t, id);
    // You are only played for when you've run out of time (sitting out); otherwise the table waits for you.
    // (`heroAway`: you've left the event for good, so your seat never holds the table up.)
    if (person === init.heroId) return init.heroAway || (banks[id] ?? TIME_BANK_MS) <= 0 ? { action: passiveAction(legal), ms: 0 } : null;
    // (A seat whose player isn't drawn yet in the live series shouldn't come up; if it does, an average player plays it.)
    const player = init.field[person] ?? { skills: AVERAGE_SKILLS, tempoId: person };
    const bank = banks[id] ?? TIME_BANK_MS;
    const action = chooseSkilledAction(botView(table.hand!, legal.seat), legal, rushed(player.skills, bank), rng, {
      equityTrials: trialsFor(t.players.length),
      tournament: tourInfo(t, id),
    });
    const ms = thinkTime({ betting: table.hand!.betting, legal, action, tempo: tempoFor(player.tempoId) * (t.options.thinkScale ?? 1), bankLeft: bank, delay: TURN_DELAY_MS, rng, game: table.hand!.config.game });
    banks[id] = bankAfter(bank, ms);
    return { action, ms };
  };
}

/** Runs one job. `onProgress` hears how a play-out is going. */
export function runJob(init: FieldInit, job: Job, rng: () => number, onProgress?: (p: Progress) => void): JobResult {
  const result = runJobInner(init, job, rng, onProgress);
  return { ...result, banks: withClockRules(job.tour, result.tour, result.banks) };
}

/**
 * The time-bank rules between one state and the next: a new day refills every
 * bank; the final table forming gives everyone left the extra time (see clock.ts).
 * Days end and final tables form between hands, which is when jobs run.
 */
function withClockRules(before: Tournament, after: Tournament, banks: number[]): number[] {
  const out = banks.slice();
  if (after.day > before.day) refillBanks(out);
  const formed = after.events.slice(before.events.length).some((e) => e.type === "finalTable");
  if (formed) finalTableBanks(out, after.players.filter((p) => p.stack > 0).map((p) => p.id));
  return out;
}

/** A split day's lanes still playing while yours is done for the day (your table can't deal). Empty when that isn't so. */
function lanesStillToPlay(t: Tournament, tableId: number): number[] {
  const table = t.tables[tableId];
  if (!table || !splitFlights(t) || canDeal(t, tableId) || isTournamentOver(t)) return [];
  if (table.clockMs < dayEndFor(t, table)) return [];
  const done = (lane: number) => activeTables(t).filter((x) => x.flight === lane).every((x) => x.clockMs >= dayEndFor(t, x));
  return Array.from({ length: laneCount(t) }, (_, f) => f).filter((f) => f !== table.flight && !done(f));
}

/** Plays the other lanes to the end of the day, ten minutes of their clocks at a time (so progress shows), until the day ends. */
function playOtherFlights(t: Tournament, tableId: number, decide: Decider, onProgress?: (p: Progress) => void): Tournament {
  let tour = t;
  const day = tour.day;
  for (let guard = 0; guard < 5000 && tour.day === day && !isTournamentOver(tour); guard++) {
    const lanes = lanesStillToPlay(tour, tableId);
    if (lanes.length === 0) break;
    const before = Array.from({ length: laneCount(tour) }, (_, f) => flightClock(tour, f));
    const until = before.map((c, f) => (lanes.includes(f) ? c + 10 * 60_000 : c));
    tour = organise(advanceTables(tour, decide, until, "hero", true));
    if (tour.day !== day) break;
    const lane = lanes[0]!;
    onProgress?.({
      playersLeft: playersLeft(tour),
      entries: tour.players.length,
      handsDealt: tour.handsDealt,
      flights: { names: lanes.map((f) => `Day ${day}${laneName(tour, f)}`).join(" and "), startMs: day === 1 ? 0 : tour.dayStartMs, levelClockMs: flightClock(tour, lane), dayEndMs: dayEndFor(tour, { flight: lane }) },
    });
    const after = Array.from({ length: laneCount(tour) }, (_, f) => flightClock(tour, f));
    if (after.every((c, f) => c === before[f])) break; // nothing more can happen
  }
  return tour;
}

function runJobInner(init: FieldInit, job: Job, rng: () => number, onProgress?: (p: Progress) => void): JobResult {
  const banks = job.banks.slice();
  if (job.kind === "series") {
    const logs: HandLog[] = [];
    const before = handLogSink.current;
    handLogSink.current = (log) => logs.push(log);
    try {
      const played = advanceEvent(job.tour, job.times, job.untilMs, job.init, banks, createRng(job.seed), (t) =>
        onProgress?.({ playersLeft: playersLeft(t), entries: t.players.length, handsDealt: t.handsDealt, clockMs: tournamentClock(t) }),
      );
      // Background events keep no hand logs (they'd only fill memory): only the highlights, for the event's review.
      // Everyone's hands, VPIP and PFR, kept in the tournament (for the leaderboard).
      const counts = countsFromLogs(logs, (id) => played.players[id]?.person ?? id);
      const tour = logs.length > 0 ? { ...played, awayCounts: addCounts(played.awayCounts, counts) } : played;
      return { tour, banks, logs: [], highlights: highlightsFrom(logs, undefined, createRng((job.seed ^ 0x6a09e667) >>> 0)) };
    } finally {
      handLogSink.current = before;
    }
  }
  // Late entrants and re-entries may join during the job: each new entry starts with a full bank.
  while (banks.length < job.tour.players.length + job.tour.arrivals.length) banks.push(TIME_BANK_MS);
  const decide = offscreenDecider(init, banks, rng);
  const logs: HandLog[] = [];
  const before = handLogSink.current;
  handLogSink.current = (log) => logs.push(log);
  try {
    let tour = job.tour;
    if (job.kind === "between") {
      const hero = latestEntry(tour, init.heroId);
      const mine = hero < 0 ? null : tableOf(tour, hero);
      // The table on screen is played by the game; the rest catch up to its clock.
      const onScreen = mine !== null && mine !== job.tableId && !tour.tables[job.tableId]!.broken ? job.tableId : mine;
      if (mine !== null) {
        // Flights on their own dates: each flight only as far as the same moment on the calendar.
        const watched = tour.tables[onScreen ?? mine]!;
        tour = advanceTables(tour, decide, sameMoment(tour, watched.flight, watched.clockMs), onScreen);
      }
      // Moves and table breaks happen between hands; then your table gets ready to deal (waiting on the others if it must).
      tour = readyTable(tour, job.tableId, decide);
      let at = (hero < 0 ? null : tableOf(tour, hero)) ?? job.tableId;
      if (at !== job.tableId) tour = readyTable(tour, at, decide);
      // Flights on their own dates: your flight's day is over, and the others still have theirs to play
      // (they don't start until later on the calendar, so catching up to your clock never moves them).
      // They play to the end of the day here, then Day 2 starts.
      if (lanesStillToPlay(tour, at).length > 0) {
        tour = playOtherFlights(tour, at, decide, onProgress);
        at = (hero < 0 ? null : tableOf(tour, hero)) ?? at;
        tour = readyTable(tour, at, decide);
      }
    } else if (job.kind === "wait") {
      const report = () => onProgress?.({ playersLeft: playersLeft(tour), entries: tour.players.length, handsDealt: tour.handsDealt, clockMs: tournamentClock(tour) });
      const before = latestEntry(tour, init.heroId);
      for (let guard = 0; guard < 500 && latestEntry(tour, init.heroId) === before && !isTournamentOver(tour); guard++) {
        const due = pendingEntryMs(tour, init.heroId);
        if (due === null) break;
        // A minute at a time, so progress shows; then registration seats you once the clock reaches your time.
        const flight = laneOf(tour, tour.arrivals.find((a) => a.person === init.heroId)?.flight ?? 0);
        // A bracket seats you when your flight is drawn: the matches play on ten minutes at a time until then.
        const until = tour.bracket ? tournamentClock(tour) + 10 * 60_000 : sameMoment(tour, flight, Math.min(due, flightClock(tour, flight) + 60_000));
        // Your table is never played for you: a bracket can seat you partway through the ten minutes.
        tour = organise(advanceTables(tour, decide, until, "hero", true));
        report();
      }
      const hero = latestEntry(tour, init.heroId);
      const at = hero < 0 ? null : tableOf(tour, hero);
      if (at !== null) tour = readyTable(tour, at, decide);
    } else if (job.kind === "sitOut") {
      const day = tour.day;
      const hero = latestEntry(tour, init.heroId);
      const report = () => onProgress?.({ playersLeft: playersLeft(tour), entries: tour.players.length, handsDealt: tour.handsDealt, clockMs: tournamentClock(tour) });
      for (let guard = 0; guard < 2000 && !isTournamentOver(tour) && tour.day === day && (hero < 0 || tour.players[hero]!.stack > 0); guard++) {
        const before = tournamentClock(tour);
        // Ten minutes of clock at a time, every table (yours too: you check or fold).
        tour = organise(advanceTables(tour, decide, before + 10 * 60_000, null, true));
        report();
        if (tournamentClock(tour) === before && tour.day === day) break;
      }
    } else {
      tour = playOut(tour, decide, onProgress ? (t) => onProgress({ playersLeft: playersLeft(t), entries: t.players.length, handsDealt: t.handsDealt }) : undefined);
    }
    return { tour, banks, logs };
  } finally {
    handLogSink.current = before;
  }
}

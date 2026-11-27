/**
 * Career mode: one player playing a whole series, with a bankroll that buy-ins
 * take from and prizes add to. Pure data and functions (no screen, no storage):
 * the profile keeps a `Career`, and the game calls these as money moves.
 *
 * Money, plainly:
 * - Each buy-in and each re-entry comes off the bankroll when you pay it.
 * - A cash adds the prize. Nothing else changes the bankroll.
 * - Profit is total prizes minus total buy-ins; ROI is profit over buy-ins.
 */
import { emptyStats, type BotStats, type Rate } from "../bots/skillStats";

/** One event you played, as it ended for you. */
export interface EventResult {
  readonly eventNumber: number;
  readonly eventName: string;
  /** Series day it started, "2026-05-26". */
  readonly date: string;
  readonly season: number;
  readonly buyIn: number;
  /** Bullets fired: 1, or more with re-entries. */
  readonly entries: number;
  /** What you paid in all: buy-in × entries. */
  readonly cost: number;
  /** Your finish (your last entry's), or null if you left the event unfinished. */
  readonly place: number | null;
  /** Entries in the event. */
  readonly fieldSize: number;
  readonly prize: number;
  readonly finalTable: boolean;
  readonly bracelet: boolean;
  /** Bankroll once the event was over. */
  readonly bankrollAfter: number;
  readonly finishedAt: number;
}

/** The event you're in now: paid for, not yet over. */
export interface ActiveEvent {
  readonly eventNumber: number;
  readonly eventName: string;
  readonly date: string;
  readonly buyIn: number;
  readonly entries: number;
  readonly startedAt: number;
}

export interface Career {
  readonly startBankroll: number;
  readonly bankroll: number;
  /** Series years played through: 0 is the first. */
  readonly season: number;
  /** The series day you're on, "2026-05-26"; empty until the calendar sets it. */
  readonly today: string;
  readonly results: readonly EventResult[];
  readonly active: ActiveEvent | null;
  /** Your stats over every hand you've played in the career. */
  readonly stats: BotStats;
  /** Careers restarted after going broke. */
  readonly restarts: number;
  readonly startedAt: number;
}

export function newCareer(bankroll: number, today = "", restarts = 0): Career {
  return { startBankroll: bankroll, bankroll, season: 0, today, results: [], active: null, stats: emptyStats(), restarts, startedAt: Date.now() };
}

/** Why you can't buy in, in plain words, or null if you can. */
export function cantAfford(career: Career, buyIn: number): string | null {
  if (career.bankroll >= buyIn) return null;
  return `Needs $${buyIn.toLocaleString("en-US")}; your bankroll is $${Math.round(career.bankroll).toLocaleString("en-US")}`;
}

/** Pays a buy-in: the first entry (opens the event) or a re-entry (same event). Throws if you can't afford it. */
export function payEntry(career: Career, event: { number: number; name: string; buyIn: number; date: string }, now = Date.now()): Career {
  const reason = cantAfford(career, event.buyIn);
  if (reason) throw new Error(reason);
  const active =
    career.active && career.active.eventNumber === event.number
      ? { ...career.active, entries: career.active.entries + 1 }
      : { eventNumber: event.number, eventName: event.name, date: event.date, buyIn: event.buyIn, entries: 1, startedAt: now };
  return { ...career, bankroll: career.bankroll - event.buyIn, active };
}

/**
 * The event is over for you: the prize (0 if none) goes into the bankroll and the
 * result into the history. `place` null means you left it unfinished (no prize).
 */
export function finishEvent(
  career: Career,
  outcome: { place: number | null; fieldSize: number; prize: number; tableMax: number },
  now = Date.now(),
): Career {
  const a = career.active;
  if (!a) return career;
  const prize = outcome.place === null ? 0 : outcome.prize;
  const bankroll = career.bankroll + prize;
  const result: EventResult = {
    eventNumber: a.eventNumber,
    eventName: a.eventName,
    date: a.date,
    season: career.season,
    buyIn: a.buyIn,
    entries: a.entries,
    cost: a.buyIn * a.entries,
    place: outcome.place,
    fieldSize: outcome.fieldSize,
    prize,
    finalTable: outcome.place !== null && outcome.place <= outcome.tableMax,
    bracelet: outcome.place === 1,
    bankrollAfter: bankroll,
    finishedAt: now,
  };
  return { ...career, bankroll, active: null, results: [...career.results, result] };
}

export interface CareerSummary {
  readonly events: number;
  readonly cashes: number;
  /** Total prizes won. */
  readonly winnings: number;
  /** Total paid in buy-ins (re-entries included). */
  readonly spent: number;
  readonly profit: number;
  /** Profit over buy-ins: 0.25 is +25%. Null before any buy-in. */
  readonly roi: number | null;
  readonly biggest: EventResult | null;
  readonly finalTables: number;
  readonly bracelets: number;
  readonly entries: number;
}

export function summarize(career: Career): CareerSummary {
  const r = career.results;
  const winnings = r.reduce((s, x) => s + x.prize, 0);
  const spent = r.reduce((s, x) => s + x.cost, 0);
  return {
    events: r.length,
    cashes: r.filter((x) => x.prize > 0).length,
    winnings,
    spent,
    profit: winnings - spent,
    roi: spent > 0 ? (winnings - spent) / spent : null,
    biggest: r.reduce<EventResult | null>((best, x) => (x.prize > (best?.prize ?? 0) ? x : best), null),
    finalTables: r.filter((x) => x.finalTable).length,
    bracelets: r.filter((x) => x.bracelet).length,
    entries: r.reduce((s, x) => s + x.entries, 0),
  };
}

/** The bankroll over time: the start, then after each event. */
export function bankrollHistory(career: Career): { label: string; bankroll: number }[] {
  return [{ label: "Start", bankroll: career.startBankroll }, ...career.results.map((x) => ({ label: `#${x.eventNumber}`, bankroll: x.bankrollAfter }))];
}

/** Adds one event's stats into the lifetime totals. */
export function addStats(total: BotStats, more: BotStats): BotStats {
  const out = { ...emptyStats() } as Record<string, number | Rate>;
  for (const key of Object.keys(out)) {
    const a = (total as unknown as Record<string, number | Rate | undefined>)[key];
    const b = (more as unknown as Record<string, number | Rate | undefined>)[key];
    if (typeof out[key] === "number") out[key] = ((a as number) ?? 0) + ((b as number) ?? 0);
    else {
      const ra = (a as Rate | undefined) ?? { chances: 0, taken: 0 };
      const rb = (b as Rate | undefined) ?? { chances: 0, taken: 0 };
      out[key] = { chances: ra.chances + rb.chances, taken: ra.taken + rb.taken };
    }
  }
  return out as unknown as BotStats;
}

/** Broke: no event left that the bankroll covers (and no event in progress). */
export function isBusto(career: Career, buyIns: readonly number[]): boolean {
  if (career.active) return false;
  const cheapest = Math.min(...buyIns);
  return Number.isFinite(cheapest) && career.bankroll < cheapest;
}

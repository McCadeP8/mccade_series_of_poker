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
import { addGrids, type HandGrid } from "./analytics";
import { isoDate, seasonDate } from "../series/timetable";
import type { HandRow } from "./handRows";

/** One event you played, as it ended for you. */
import type { PoySeason } from "../series/poy";

export interface EventResult {
  readonly eventNumber: number;
  readonly eventName: string;
  /** Series day it started, "2026-05-26". */
  readonly date: string;
  readonly season: number;
  readonly buyIn: number;
  /** Bullets this result covers: 1 for each entry's own result (older results: all of them). */
  readonly entries: number;
  /** Which of your entries in the event this is (1, 2 ...), and how many you fired; absent on older results. */
  readonly entry?: number;
  readonly ofEntries?: number;
  /** What this result paid: the buy-in (older results: buy-in × entries). */
  readonly cost: number;
  /** This entry's finish, or null if you left the event unfinished. */
  readonly place: number | null;
  /** Entries in the event. */
  readonly fieldSize: number;
  readonly prize: number;
  /** Bounties won (dollars, on top of the prize); absent when none. */
  readonly bounties?: number;
  readonly finalTable: boolean;
  readonly bracelet: boolean;
  /** Bankroll once the event was over. */
  readonly bankrollAfter: number;
  readonly finishedAt: number;
  /** Your stats in this event (every hand you were dealt, all entries). Absent on results from before analytics. */
  readonly stats?: BotStats;
  /** How you did with each starting hand in this event. */
  readonly grid?: HandGrid;
  /** Hands you were dealt; the hands themselves are stored apart (`handStore.ts`) under `resultKey`. */
  readonly handCount?: number;
  /** Re-entry offers in this event and what you did (kept on the event's last entry), for reading your Rebuy skill. */
  readonly reEntryChoices?: readonly ReEntryChoice[];
}

/** One re-entry offer: did you take it, and the situation (as the bots weigh it). */
export interface ReEntryChoice {
  readonly took: boolean;
  readonly buyIn: number;
  /** A fresh stack in big blinds at the time. */
  readonly freshBb: number;
  /** Entries already used, the busted one included. */
  readonly entriesUsed: number;
}

/** Where an event's hands are stored. */
export const resultKey = (r: Pick<EventResult, "season" | "eventNumber" | "finishedAt" | "entry">) =>
  `${r.season}-${r.eventNumber}-${r.finishedAt}${r.entry ? `-e${r.entry}` : ""}`;

/** Which event a result belongs to (entries of one event share it). */
export const eventKey = (r: Pick<EventResult, "season" | "eventNumber">) => `${r.season}-${r.eventNumber}`;

/** One entry's ending, for `finishEvent`. */
export interface EntryOutcome {
  readonly reEntryChoices?: readonly ReEntryChoice[];
  readonly place: number | null;
  readonly prize: number;
  /** Bounties won with this entry (dollars, on top of the prize). */
  readonly bounties?: number;
  readonly stats?: BotStats;
  readonly grid?: HandGrid;
  readonly hands?: readonly HandRow[];
}

/** An event you've paid into whose result isn't in yet (you may be playing it, or out and waiting for it to end). */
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
  /** Events paid into whose results aren't in yet (in the live series you can be out of one and playing another). */
  readonly pending?: readonly ActiveEvent[];
  /** Older careers: the one event in progress (read through `pendingOf`). */
  readonly active?: ActiveEvent | null;
  /** Your stats over every hand you've played in the career. */
  readonly stats: BotStats;
  /** Every starting hand over the career. */
  readonly grid?: HandGrid;
  /** Careers restarted after going broke. */
  readonly restarts: number;
  /** Each finished series' Player of the Year race: the winner and where you finished. */
  readonly poy?: readonly PoySeason[];
  readonly startedAt: number;
}

/** The first series' year; season 1 is the next summer, and so on. */
export const FIRST_SERIES_YEAR = 2026;

/** An event sheet date ("26-May") in a season, as "2026-05-26"; "" if unreadable. Later years keep the weekday (see `seasonDate`). */
export function seriesDate(dayStart: string, season: number): string {
  const t = seasonDate(dayStart, season);
  return t === null ? "" : isoDate(t);
}

/** "2026-05-26" as "Tue, May 26, 2026". */
export function dateText(iso: string, withYear = true): string {
  const [y, mo, d] = iso.split("-").map(Number);
  if (!y || !mo || !d) return iso;
  const day = new Date(Date.UTC(y, mo - 1, d));
  return day.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" });
}

export function newCareer(bankroll: number, today = "", restarts = 0): Career {
  return { startBankroll: bankroll, bankroll, season: 0, today, results: [], pending: [], stats: emptyStats(), restarts, startedAt: Date.now() };
}

/** Events paid into whose results aren't in yet. */
export const pendingOf = (c: Career): readonly ActiveEvent[] => c.pending ?? (c.active ? [c.active] : []);
/** The pending event with this number, if any. */
export const pendingEvent = (c: Career, number: number) => pendingOf(c).find((a) => a.eventNumber === number) ?? null;

/** Why you can't buy in, in plain words, or null if you can. */
export function cantAfford(career: Career, buyIn: number): string | null {
  if (career.bankroll >= buyIn) return null;
  return `Needs $${buyIn.toLocaleString("en-US")}; your bankroll is $${Math.round(career.bankroll).toLocaleString("en-US")}`;
}

/** Pays a buy-in: the first entry (opens the event) or a re-entry (same event). Throws if you can't afford it. */
export function payEntry(career: Career, event: { number: number; name: string; buyIn: number; date: string }, now = Date.now()): Career {
  const reason = cantAfford(career, event.buyIn);
  if (reason) throw new Error(reason);
  const list = pendingOf(career);
  const open = list.find((a) => a.eventNumber === event.number);
  const pending = open
    ? list.map((a) => (a === open ? { ...a, entries: a.entries + 1 } : a))
    : [...list, { eventNumber: event.number, eventName: event.name, date: event.date, buyIn: event.buyIn, entries: 1, startedAt: now }];
  return { ...career, bankroll: career.bankroll - event.buyIn, pending, active: undefined };
}

/**
 * The event is over for you: each entry's prize (0 if none) goes into the bankroll and
 * each entry becomes its own result, so a re-entry shows apart from the bullet before it.
 * `place` null means you left it unfinished (no prize). Without `perEntry`, the event is
 * one result covering every entry (as before re-entries were split).
 */
export function finishEvent(
  career: Career,
  outcome: { eventNumber?: number; place: number | null; fieldSize: number; prize: number; tableMax: number; stats?: BotStats; grid?: HandGrid; hands?: readonly HandRow[]; perEntry?: readonly EntryOutcome[] },
  now = Date.now(),
): Career {
  const list = pendingOf(career);
  const a = outcome.eventNumber === undefined ? list[0] : list.find((x) => x.eventNumber === outcome.eventNumber);
  if (!a) return career;
  const parts: EntryOutcome[] = outcome.perEntry?.length ? [...outcome.perEntry] : [{ place: outcome.place, prize: outcome.prize, stats: outcome.stats, grid: outcome.grid, hands: outcome.hands }];
  const split = parts.length > 1 || !!outcome.perEntry?.length;
  let bankroll = career.bankroll;
  let stats = career.stats;
  let grid = career.grid;
  const results: EventResult[] = parts.map((p, i) => {
    const prize = p.place === null ? 0 : p.prize;
    const bounties = p.place === null ? 0 : (p.bounties ?? 0);
    bankroll += prize + bounties;
    if (p.stats) stats = addStats(stats, p.stats);
    if (p.grid) grid = addGrids(grid, p.grid);
    // Bullets paid for but never seated are charged to the last entry.
    const bullets = split ? (i === parts.length - 1 ? Math.max(1, a.entries - (parts.length - 1)) : 1) : a.entries;
    return {
      eventNumber: a.eventNumber,
      eventName: a.eventName,
      date: a.date,
      season: career.season,
      buyIn: a.buyIn,
      entries: bullets,
      ...(split ? { entry: i + 1, ofEntries: parts.length } : {}),
      cost: a.buyIn * bullets,
      place: p.place,
      fieldSize: outcome.fieldSize,
      prize,
      ...(bounties > 0 ? { bounties } : {}),
      finalTable: p.place !== null && p.place <= outcome.tableMax,
      bracelet: p.place === 1,
      bankrollAfter: bankroll,
      finishedAt: now,
      ...(p.stats ? { stats: p.stats } : {}),
      ...(p.grid ? { grid: p.grid } : {}),
      ...(p.hands ? { handCount: p.hands.length } : {}),
      ...(p.reEntryChoices?.length ? { reEntryChoices: p.reEntryChoices } : {}),
    };
  });
  return { ...career, bankroll, pending: list.filter((x) => x !== a), active: undefined, results: [...career.results, ...results], stats, grid };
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
  /** Bullets fired: every buy-in, re-entries included. Cashes and final tables count per entry. */
  readonly entries: number;
}

export function summarize(career: Career): CareerSummary {
  const r = career.results;
  const winnings = r.reduce((s, x) => s + x.prize + (x.bounties ?? 0), 0);
  const spent = r.reduce((s, x) => s + x.cost, 0);
  return {
    // An event counts once however many entries you fired in it.
    events: new Set(r.map(eventKey)).size,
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
  return [
    { label: "Start", bankroll: career.startBankroll },
    ...career.results.map((x) => ({ label: `#${x.eventNumber}${x.entry && (x.ofEntries ?? 1) > 1 ? `·${x.entry}` : ""}`, bankroll: x.bankrollAfter })),
  ];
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
  if (pendingOf(career).length) return false;
  const cheapest = Math.min(...buyIns);
  return Number.isFinite(cheapest) && career.bankroll < cheapest;
}

// ---------------------------------------------------------------- the series calendar

/** What the calendar needs to know about an event. */
export interface CalendarEvent {
  readonly number: number;
  readonly name: string;
  readonly buyIn: number;
  /** Event sheet date, "26-May". */
  readonly dayStart: string;
  /** The engine can play its game (No-Limit Hold'em for now) and it has a structure. */
  readonly playable: boolean;
}

export type SlotStatus = "open" | "playing" | "played" | "missed" | "unplayable" | "broke";

export interface Slot {
  readonly event: CalendarEvent;
  /** "2026-05-26" this season. */
  readonly date: string;
  readonly status: SlotStatus;
  /** Why it can't be entered, in plain words. */
  readonly reason: string | null;
}

export interface Schedule {
  readonly today: string;
  /** Events starting today. */
  readonly todays: readonly Slot[];
  /** Events on later days, soonest first. */
  readonly upcoming: readonly Slot[];
  /** Earlier days' events you didn't play. */
  readonly missed: readonly Slot[];
  /** Your results this season, in the order played. */
  readonly played: readonly EventResult[];
  /** Event numbers with no date or details in the sheet yet. */
  readonly comingSoon: readonly number[];
  /** The next day with an event on it, or null when the series is over. */
  readonly nextDay: string | null;
}

/** The series as it stands for you: today's events, what's coming, what you've played. */
export function buildSchedule(events: readonly CalendarEvent[], career: Career): Schedule {
  const dated = events
    .map((event) => ({ event, date: seriesDate(event.dayStart, career.season) }))
    .filter((x) => x.date !== "")
    .sort((a, b) => a.date.localeCompare(b.date) || a.event.number - b.event.number);
  const today = career.today && career.today.startsWith(String(FIRST_SERIES_YEAR + career.season)) ? career.today : (dated[0]?.date ?? "");
  const played = career.results.filter((r) => r.season === career.season);
  const slot = ({ event, date }: { event: CalendarEvent; date: string }): Slot => {
    if (pendingEvent(career, event.number)) return { event, date, status: "playing", reason: "You have a seat in this event" };
    if (played.some((r) => r.eventNumber === event.number)) return { event, date, status: "played", reason: "Already played this series" };
    if (date < today) return { event, date, status: "missed", reason: "Started on an earlier day" };
    if (!event.playable) return { event, date, status: "unplayable", reason: "Coming soon: this game isn't in the library yet" };
    const broke = cantAfford(career, event.buyIn);
    if (broke) return { event, date, status: "broke", reason: broke };
    if (date > today) return { event, date, status: "open", reason: `Opens ${dateText(date, false)}` };
    return { event, date, status: "open", reason: null };
  };
  const slots = dated.map(slot);
  return {
    today,
    todays: slots.filter((s) => s.date === today),
    upcoming: slots.filter((s) => s.date > today),
    missed: slots.filter((s) => s.date < today && s.status === "missed"),
    played,
    comingSoon: events.filter((e) => seriesDate(e.dayStart, 0) === "").map((e) => e.number),
    nextDay: dated.find((x) => x.date > today)?.date ?? null,
  };
}

/** On to the next day with events; past the last, the next summer's series starts. */
export function advanceDay(career: Career, schedule: Schedule, firstDate: (season: number) => string): Career {
  if (schedule.nextDay) return { ...career, today: schedule.nextDay };
  const season = career.season + 1;
  return { ...career, season, today: firstDate(season) };
}

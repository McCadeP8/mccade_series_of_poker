/**
 * When things happen in the series. Times are "series time": milliseconds from
 * 1970 of the clock on the wall in Las Vegas, kept in UTC so no time zone or
 * daylight saving ever shifts them.
 *
 * - The sheet's dates ("26-May") are the 2026 series. Later years keep the
 *   weekday, not the date: each year is 52 weeks (364 days) on, so Tuesday
 *   May 26, 2026 becomes Tuesday May 25, 2027; when that drifts more than three
 *   days before the sheet's date, the series moves a week later (as the WSOP's
 *   own calendar does).
 * - Day N of an event starts on its start date + N − 1 days, at the event's
 *   start time (11:00 unless the sheet says otherwise).
 */
export const FIRST_YEAR = 2026;
const DAY = 86_400_000;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** The sheet's date in the first series, as series time at midnight; null if unreadable. */
export function sheetDate(dayStart: string): number | null {
  const m = /^(\d{1,2})[-\s/]([a-z]{3})/i.exec(dayStart.trim());
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(dayStart.trim());
  if (iso) return Date.UTC(FIRST_YEAR, Number(iso[2]) - 1, Number(iso[3]));
  if (!m) return null;
  const month = MONTHS.indexOf(m[2]!.toLowerCase());
  return month < 0 ? null : Date.UTC(FIRST_YEAR, month, Number(m[1]));
}

/** The date (midnight) an event starts in a season: the same weekday, 52 weeks a year on, kept within 3 days of the sheet's date. */
export function seasonDate(dayStart: string, season: number): number | null {
  const base = sheetDate(dayStart);
  if (base === null) return null;
  let t = base + season * 364 * DAY;
  const d = new Date(base);
  const sameDate = Date.UTC(FIRST_YEAR + season, d.getUTCMonth(), d.getUTCDate());
  while (sameDate - t > 3 * DAY) t += 7 * DAY;
  return t;
}

/** "11:00" as ms after midnight. */
export const timeOfDay = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return ((h ?? 11) * 60 + (m ?? 0)) * 60_000;
};

export interface EventTimes {
  /** When each day starts (series time), Day 1 first (Day 1: flight A's start). */
  readonly dayStarts: readonly number[];
  /** Flights on their own dates and times: when each starts (series time). */
  readonly flightStarts?: readonly number[];
  /** A Day 2 played in groups of flights on their own dates: when each group starts (series time). Day 2 in `dayStarts` is the first. */
  readonly day2Starts?: readonly number[];
  /** From Day 1's start to the end of the last day's date: when the event can be under way. */
  readonly from: number;
  readonly to: number;
}

/** An event's days on the series clock. `days` is how many days it runs (its day plans plus the final day). */
export function eventTimes(
  e: {
    dayStart: string;
    startTime: string;
    dayCount: number;
    flightStarts?: readonly { date: string; time: string }[];
    dayStarts?: readonly { date: string; time: string }[];
    day2Starts?: readonly { date: string; time: string }[];
  },
  season: number,
): EventTimes | null {
  const date = seasonDate(e.dayStart, season);
  if (date === null) return null;
  // Every date moves with the season the way the event's first date does.
  const shift = date - (sheetDate(e.dayStart) ?? date);
  const when = (x: { date: string; time: string }) => (sheetDate(x.date) ?? 0) + shift + timeOfDay(x.time);
  const flightStarts = e.flightStarts?.map(when);
  const start = flightStarts?.[0] ?? date + timeOfDay(e.startTime);
  const count = Math.max(1, e.dayCount);
  // Day 2 on: the sheet's dates, else each the day after the one before (after the last flight, with flights).
  const firstDay = flightStarts ? Math.floor(flightStarts[flightStarts.length - 1]! / DAY) * DAY : date;
  const day2Starts = e.day2Starts?.map(when);
  const dayStarts = Array.from({ length: count }, (_, i) => {
    if (i === 0) return start;
    if (i === 1 && day2Starts) return Math.min(...day2Starts);
    const given = e.dayStarts?.[i - 1];
    return given ? when(given) : firstDay + i * DAY + timeOfDay(e.startTime);
  });
  const lastDate = Math.floor(dayStarts[count - 1]! / DAY) * DAY;
  return { dayStarts, ...(flightStarts ? { flightStarts } : {}), ...(day2Starts ? { day2Starts } : {}), from: start, to: lastDate + DAY + 6 * 3_600_000 };
}

/** Whether two events can be under way at the same time (then nobody may play both). */
export const overlap = (a: EventTimes, b: EventTimes) => a.from < b.to && b.from < a.to;

/** "2026-05-26" for a series time (its date). */
export const isoDate = (t: number) => new Date(t).toISOString().slice(0, 10);

/** "Tue, May 26, 2026 · 2:41:07 PM" style pieces for the series clock. */
export function clockParts(t: number): { date: string; time: string } {
  const d = new Date(t);
  return {
    date: d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }),
    time: d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit", timeZone: "UTC" }),
  };
}

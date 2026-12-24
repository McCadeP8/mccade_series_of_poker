/**
 * The days of an event with several Day 1s, for its Structure screen: which
 * Day 1s there are and when, which levels each day plays, how the survivors
 * come together, and (once it's under way) which are over, which are being
 * played, and which is yours.
 */
import { flightLetter, bracketStages, splitFlights, type Tournament, type TournamentOptions } from "../game/tournament";
import { clockParts, type EventTimes } from "./timetable";
import { flightDone, seriesTimeOf } from "./world";

export interface DayRow {
  /** "Day 1A", "Day 2", "Day 2ABC". */
  readonly name: string;
  /** "Tue, May 26 · 12:00 PM", if the event is on the calendar. */
  readonly when?: string;
  /** What's played: "Levels 1 to 22 · 30-minute levels". */
  readonly plays: string;
  readonly state: "done" | "now" | "next";
  readonly yours: boolean;
}

export interface StructureDays {
  /** The Day 1s, in order. */
  readonly starts: readonly DayRow[];
  /** Day 2 on. */
  readonly later: readonly DayRow[];
  /** "1A to 1F" or "1A and 1B". */
  readonly dayOnes: string;
  /** A Day 2 in groups: "2ABC and 2D". */
  readonly dayTwos?: string;
}

interface DayEnd {
  readonly day: number;
  readonly afterLevel?: number;
  readonly players?: number;
}

const whenText = (t: number) => {
  const { date, time } = clockParts(t);
  return `${date.replace(/, \d{4}$/, "")} · ${time.replace(/:\d\d (AM|PM)$/, " $1")}`;
};

/**
 * Null for an event with a single Day 1. `dayEnds`: where each day ends (every
 * day but the last). `live`: the event under way, and the Day 1 you're in (null: none).
 */
export function structureDays(
  o: Pick<TournamentOptions, "flights" | "flightLevelMs" | "levels" | "levelMs" | "day2Groups" | "bracket">,
  dayEnds: readonly DayEnd[],
  times?: EventTimes | null,
  live?: { readonly tour: Tournament; readonly yours: number | null },
): StructureDays | undefined {
  const flights = o.flights ?? 1;
  if (flights < 2) return undefined;
  const tour = live?.tour;
  const mine = live?.yours ?? null;

  if (o.bracket) {
    // A heads-up bracket: every match starts again at level 1, so its days are rounds, not levels.
    const rows = bracketStages(o as TournamentOptions).map((s, i): DayRow & { flight: number | null } => {
      const start = times?.dayStarts[i];
      const rounds = s.rounds.map((r) => r.round);
      const last = rounds[rounds.length - 1]!;
      return {
        flight: s.flight,
        name: s.label,
        ...(start !== undefined ? { when: whenText(start) } : {}),
        plays: `${rounds.length > 1 ? `Rounds ${rounds[0]} to ${last}` : `Round ${last}`} · ${s.entrants} players`,
        state: !tour?.bracket || i > tour.bracket.stage ? "next" : i < tour.bracket.stage ? "done" : "now",
        yours: s.flight !== null && s.flight === mine,
      };
    });
    return { starts: rows.filter((r) => r.flight !== null), later: rows.filter((r) => r.flight === null), dayOnes: dayOnesText(flights) };
  }

  const endOf = (day: number) => dayEnds.find((d) => d.day === day);
  const lastDay = dayEnds.length + 1;
  /** The levels a day plays and how it ends. `where`: "across every Day 1", for a count of the whole field. */
  const plays = (day: number, where = "") => {
    const end = endOf(day);
    // (A day that can end early, on players left, leaves the next one's first level open.)
    const before = day === 1 ? 0 : endOf(day - 1)?.players === undefined ? endOf(day - 1)?.afterLevel : undefined;
    const from = before === undefined ? undefined : before + 1;
    if (!end) return `${from !== undefined ? `Level ${from} on, ` : ""}${from !== undefined ? "to" : "To"} a winner`;
    const levels = end.afterLevel === undefined ? (from !== undefined ? `Level ${from} on` : "") : from === undefined ? `To the end of level ${end.afterLevel}` : from >= end.afterLevel ? `Level ${end.afterLevel}` : `Levels ${from} to ${end.afterLevel}`;
    const left = end.players === undefined ? "" : `${end.afterLevel !== undefined ? "or until" : "until"} ${end.players.toLocaleString("en-US")} are left${where}`;
    const text = [levels, left].filter(Boolean).join(", ");
    return text ? text[0]!.toUpperCase() + text.slice(1) : "";
  };
  /** Today's lanes (Day 1s, or Day 2 groups): not started, being played, or done for the day. */
  const laneState = (day: number, lane: number, start?: number): DayRow["state"] => {
    if (!tour || tour.day < day) return "next";
    if (tour.day > day || !splitFlights(tour)) return tour.day > day ? "done" : "now";
    if (flightDone(tour, lane)) return "done";
    return start !== undefined && times && start >= seriesTimeOf(tour, times) && lane !== firstOpen(day) ? "next" : "now";
  };
  /** The first lane with play left today: it's on even before its first hand is over. */
  const firstOpen = (day: number) => {
    const lanes = day === 1 ? flights : Math.max(...o.day2Groups!) + 1;
    for (let f = 0; f < lanes; f++) if (!flightDone(tour!, f)) return f;
    return -1;
  };
  const dayState = (day: number): DayRow["state"] => (!tour || tour.day < day ? "next" : tour.day > day ? "done" : "now");

  const own = o.flightLevelMs?.some((ms) => ms != null) ?? false;
  const starts = Array.from({ length: flights }, (_, f): DayRow => {
    const start = times?.flightStarts?.[f] ?? times?.dayStarts[0];
    const ms = o.flightLevelMs?.[f] ?? o.levels[0]?.ms ?? o.levelMs;
    return {
      name: `Day 1${flightLetter(f)}`,
      ...(start !== undefined ? { when: whenText(start) } : {}),
      // A Day 1 that plays quicker or slower levels than the others says so.
      plays: `${plays(1, " across every Day 1")}${own ? ` · ${ms / 60_000}-minute levels` : ""}`,
      state: laneState(1, f, times?.flightStarts?.[f]),
      yours: f === mine,
    };
  });

  const later: DayRow[] = [];
  let dayTwos: string | undefined;
  for (let day = 2; day <= lastDay; day++) {
    if (day === 2 && o.day2Groups) {
      const groups = Array.from({ length: Math.max(...o.day2Groups) + 1 }, (_, g) => o.day2Groups!.flatMap((x, f) => (x === g ? [flightLetter(f)] : [])).join(""));
      dayTwos = listText(groups.map((g) => `2${g}`));
      groups.forEach((letters, g) => {
        const start = times?.day2Starts?.[g];
        later.push({
          name: `Day 2${letters}`,
          ...(start !== undefined ? { when: whenText(start) } : {}),
          plays: `${plays(2)} · survivors of Day ${listText(letters.split("").map((l) => `1${l}`))}`,
          state: laneState(2, g, start),
          yours: mine !== null && o.day2Groups![mine] === g,
        });
      });
      continue;
    }
    const start = times?.dayStarts[day - 1];
    later.push({ name: `Day ${day}`, ...(start !== undefined ? { when: whenText(start) } : {}), plays: plays(day), state: dayState(day), yours: false });
  }
  return { starts, later, dayOnes: dayOnesText(flights), ...(dayTwos ? { dayTwos } : {}) };
}

const dayOnesText = (flights: number) => (flights === 2 ? "1A and 1B" : `1A to 1${flightLetter(flights - 1)}`);
const listText = (all: readonly string[]) => (all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} and ${all[all.length - 1]}`);

import { sheetDate, timeOfDay } from "../series/timetable";
import type { BountyRules } from "../game/bounty";
/**
 * The event library: McCade's event sheet (`data/events/events.csv`, one row
 * per event) and structure sheet (`data/events/structures.csv`, one row per
 * level, keyed by event number), turned into tournaments the game can play.
 *
 * `readLibrary` parses both and lists every problem it finds (missing
 * columns, unreadable days, events with no structure). `eventOptions` turns
 * one event into tournament options: its blinds and level lengths, stack,
 * table max, days, flights, late registration, re-entries, real prize pool and
 * places paid, and a field drawn to match its expected entries.
 */
import { paceOf, type GameKind } from "../engine/games";
import { toughnessForBuyIn } from "../players/field";
import type { BlindLevel } from "../game/session";
import { levelStartMs } from "../game/session";
import { bracketPayouts, parseDays, type BracketRound, type DayPlan, type TournamentOptions } from "../game/tournament";
import { MIX_KINDS, type MixKind, type RotationGame } from "../game/mixed";

export interface EventDef {
  readonly number: number;
  readonly name: string;
  readonly game: string;
  readonly buyIn: number;
  readonly tableMax: number;
  readonly startingStack: number;
  /** The real prize pool, dollars. */
  readonly prizes: number;
  /** Real entries, re-entries included. */
  readonly expectedEntries: number;
  readonly placesPaid: number;
  /** Re-entries allowed each person (Infinity: unlimited). */
  readonly reEntries: number;
  readonly days: readonly DayPlan[];
  /** Registration is open through this level (from 1) and closes when it ends. */
  readonly lateRegCloseLevel: number;
  readonly flights: number;
  readonly dayStart: string;
  /** When each day starts, "11:00" (24-hour); the sheet's optional `start_time` column, else 11:00. */
  readonly startTime: string;
  readonly levels: readonly BlindLevel[];
  /** Bounties (the sheet's optional `bounty` column): "500" is a $500 bounty on every entry; "mystery 3000" puts $3,000 of each buy-in into mystery bounties from Day 2. `prizes` leaves the bounty money out. */
  readonly bounty?: BountyRules;
  /**
   * Flights on their own dates and times (the sheet's `flight_starts`: "26-May
   * 12:00; 27-May 10:00; ..."), one per flight. Absent: every flight starts with
   * Day 1 at the event's start time.
   */
  readonly flightStarts?: readonly { readonly date: string; readonly time: string }[];
  /** Each flight's Day 1 level length in minutes (`flight_level_minutes`: "30;30;20"), blank for the structure's. */
  readonly flightLevelMinutes?: readonly (number | null)[];
  /**
   * How long players take to act against the usual (`think_scale`; blank is 1),
   * set from real results. 1.35 is about 20 hands an hour at a full table
   * instead of 25: the Main Event (no shot clock, the biggest buy-in most of its
   * players ever pay) and the big recreational fields (#46, #61) play slower.
   * Below 1 is quicker: pro fields. The $10,000 Omaha Hi-Lo and Big O (0.7 and
   * 0.8: about 24 hands an hour instead of 20); the high rollers and $10,000
   * championships that bust faster than the usual pace allows (0.7: about 30
   * hands an hour, as a shot clock and pros give).
   */
  readonly thinkScale?: number;
  /**
   * Each flight's real entries (`flight_entries`: "772;1038;1573;4694"), used
   * as shares of the field: a flight's starters and late entries follow its
   * share. Blank: every flight the same size.
   */
  readonly flightEntries?: readonly number[];
  /**
   * The share of all entries that are re-entries (`re_entry_share`; blank: the
   * usual share for the re-entries allowed and how long registration stays
   * open, `reEntryShare`). Set from the simulation where the field re-enters
   * less than usual, so the unique players are sized to reach the real entries:
   * a $10,000 buy-in puts players off a second bullet (#17), and bomb pots
   * rarely bust anyone early (#83).
   */
  readonly reEntryShare?: number;
  /** Day 2 on, when they start (`day_starts`: "31-May 13:00; 1-Jun 13:00"). Absent: each the next day at the start time. */
  readonly dayStarts?: readonly { readonly date: string; readonly time: string }[];
  /**
   * A heads-up knockout bracket (`data/events/heads_up.csv`, one row per level
   * of each round): every match starts fresh on its round's stack, with its own
   * blinds from that round's level 1. Absent for ordinary events.
   */
  readonly rounds?: readonly BracketRound[];
  /**
   * Day 2 played in groups of flights, each on its own date (the sheet's
   * `day2_groups`: "ABC 6-Jul 11:00; D 7-Jul 11:00" for the Main Event's Day 2ABC
   * and Day 2D). Every flight is in exactly one group; Day 3 combines them.
   */
  readonly day2Groups?: readonly { readonly flights: readonly number[]; readonly date: string; readonly time: string }[];
}

/** "ABC 6-Jul 11:00; D 7-Jul 11:00": each Day 2 group's flights (letters) and when it starts. */
function readDay2Groups(text: string, flights: number, where: string, problems: string[]): EventDef["day2Groups"] {
  const parts = text.split(/[;|]/).map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return undefined;
  const out: { flights: number[]; date: string; time: string }[] = [];
  for (const p of parts) {
    const m = /^([A-Za-z]+)\s+(\S+)\s+(\d{1,2}:\d{2})$/.exec(p);
    if (!m) {
      problems.push(`${where}: \`day2_groups\` should look like "ABC 6-Jul 11:00; D 7-Jul 11:00" ("${p}")`);
      return undefined;
    }
    out.push({ flights: [...m[1]!.toUpperCase()].map((c) => c.charCodeAt(0) - 65), date: m[2]!, time: m[3]! });
  }
  const all = out.flatMap((g) => g.flights).sort((a, b) => a - b);
  if (all.length !== flights || all.some((f, i) => f !== i)) {
    problems.push(`${where}: \`day2_groups\` should put each of the ${flights} flights in exactly one group ("${text}")`);
    return undefined;
  }
  return out;
}

/** "26-May 12:00; 27-May 10:00" as dates and times. */
function readWhens(text: string, where: string, key: string, problems: string[]): { date: string; time: string }[] | undefined {
  const parts = text.split(/[;|]/).map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return undefined;
  const out: { date: string; time: string }[] = [];
  for (const p of parts) {
    const m = /^(\S+)\s+(\d{1,2}:\d{2})$/.exec(p);
    if (!m) {
      problems.push(`${where}: \`${key}\` should look like "26-May 12:00; 27-May 10:00" ("${p}")`);
      return undefined;
    }
    out.push({ date: m[1]!, time: m[2]! });
  }
  return out;
}

export interface Library {
  readonly events: readonly EventDef[];
  /** Everything that couldn't be read, by event: shown to McCade, never silently guessed. */
  readonly problems: readonly string[];
}

/** Games the engine can play today. */
export const PLAYABLE_GAMES = new Set(["NLH", "NLH HU", "NLH TAG TEAM", "LHE", "PLO", "PLO BOMB POT", "PLO DB", "PLO5 DB", "PLO8", "O8", "BIG O", "PLO5", "STUD", "STUD8", "RAZZ", "BADUGI", "27NL", "27TD", "A5TD", "TRIPLE DRAW MIX", "PLH", "LO", "PL27TD", "STUDHL", "RAZZ27", "5CD", "BADEUCY", "BADACEY", "HORSE", "TORSE", "O8/STUD8", "MIXED OMAHA", "NLH/PLO", "PLO/NLH", "8-GAME", "9-GAME", "PPC", "BIG BET MIX", "DEALERS CHOICE", "PICK YOUR PLO", "SHORTDECK", "PINEAPPLE", "WATERMELON", "FUSION", "SWAP", "SHOWTIME", "NLH DB"]);

/** Tag Team events: two players to an entry, one stack, one seat (`src/game/tagTeam.ts`). */
/** A local event (Quick Tournament only, `data/events/local_events.csv`): numbered from 1001, never in the series. */
export const isLocalEvent = (e: Pick<EventDef, "number">) => e.number > 1000;
export const isTagTeam = (e: Pick<EventDef, "game">) => e.game === "NLH TAG TEAM";

/**
 * The mixed events: their games in the order the 2026 WSOP structure sheets
 * list them (the order they're dealt in), and how many hands each is dealt for
 * where the sheet says ("games change every 7 hands"; else a round, one hand a seat).
 */
export const MIXED_EVENTS: Record<string, { readonly name: string; readonly games: readonly string[]; readonly hands?: number; readonly choice?: true }> = {
  // Mixed Triple Draw (#77): Limit 2-7, A-5 and Badugi.
  "TRIPLE DRAW MIX": { name: "Mixed Triple Draw", games: ["27TD", "A5TD", "BADUGI"] },
  // H.O.R.S.E. (#37, #54, #97): Limit Hold'em, Omaha Hi-Lo, Razz, Stud, Stud Hi-Lo.
  HORSE: { name: "H.O.R.S.E.", games: ["LHE", "O8", "RAZZ", "STUD", "STUD8"] },
  // T.O.R.S.E. (#92): 2-7 Triple Draw in Hold'em's place.
  TORSE: { name: "T.O.R.S.E.", games: ["27TD", "O8", "RAZZ", "STUD", "STUD8"] },
  // Mixed O.E. (#45): Omaha Hi-Lo and Stud Hi-Lo.
  "O8/STUD8": { name: "Mixed O.E.", games: ["O8", "STUD8"] },
  // Mixed Omaha (#14): PLO Hi-Lo, Limit Omaha Hi-Lo, Big O; 8 hands each.
  "MIXED OMAHA": { name: "Mixed Omaha", games: ["PLO8", "O8", "BIG O"], hands: 8 },
  // Deepstack NLH / PLO (#28): 8 hands each.
  "NLH/PLO": { name: "NLH / PLO", games: ["NLH", "PLO"], hands: 8 },
  // High Roller PLO / NLH (#64).
  "PLO/NLH": { name: "PLO / NLH", games: ["PLO", "NLH"] },
  // Eight Game (#74, #80): 6 hands each.
  "8-GAME": { name: "Eight Game", games: ["NLH", "STUD", "O8", "RAZZ", "PLO", "LHE", "STUD8", "27TD"], hands: 6 },
  // Nine Game (#52) and the Poker Players Championship (#60): No-Limit 2-7 added; 7 hands each.
  "9-GAME": { name: "Nine Game", games: ["NLH", "STUD", "O8", "RAZZ", "PLO", "LHE", "27NL", "STUD8", "27TD"], hands: 7 },
  PPC: { name: "Poker Players Championship", games: ["NLH", "STUD", "O8", "RAZZ", "PLO", "LHE", "27NL", "STUD8", "27TD"], hands: 7 },
  // Mixed Big Bet (#71): seven no-limit and pot-limit games; 6 hands each.
  "BIG BET MIX": { name: "Mixed Big Bet", games: ["BIG O", "NLH", "27NL", "PLO8", "5CD", "PLO", "PL27TD"], hands: 6 },
  // Dealer's Choice (#20, #27): the WSOP's list of 20 games, one called each orbit by the player whose turn it is (`src/game/dealersChoice.ts`).
  "DEALERS CHOICE": {
    name: "Dealer's Choice",
    games: ["NLH", "PLH", "LHE", "PLO", "PLO8", "LO", "O8", "BIG O", "STUD", "STUD8", "STUDHL", "RAZZ", "27NL", "27TD", "PL27TD", "A5TD", "BADUGI", "BADEUCY", "BADACEY", "5CD"],
    choice: true,
  },
  // Pick Your PLO (#91): Dealer's Choice among the WSOP's PLO games: four- or five-card PLO high on one board or two, PLO Hi-Lo and Big O.
  "PICK YOUR PLO": { name: "Pick Your PLO", games: ["PLO", "PLO5", "PLO DB", "PLO5 DB", "PLO8", "BIG O"], choice: true },
};

/** A mixed event's rules: its first game, and the rotation with each game's betting. */
function mixedRules(m: (typeof MIXED_EVENTS)[string]): Pick<TournamentOptions, "game" | "limit" | "potLimit" | "rotation" | "rotationHands" | "dealersChoice"> {
  const rotation: RotationGame[] = m.games.map((code) => {
    const r = SINGLE_GAME_RULES[code] ?? {};
    return { code, game: r.game ?? "holdem", ...(r.limit ? { limit: true } : {}), ...(r.potLimit ? { potLimit: true } : {}), ...(r.doubleBoard ? { doubleBoard: true } : {}) };
  });
  const first = rotation[0]!;
  return { game: first.game, ...(first.limit ? { limit: true } : {}), ...(first.potLimit ? { potLimit: true } : {}), rotation, ...(m.hands ? { rotationHands: m.hands } : {}), ...(m.choice ? { dealersChoice: {} } : {}) };
}

/** How each playable game in the sheet's `game` column is dealt and bet. */
const SINGLE_GAME_RULES: Record<string, Pick<TournamentOptions, "limit" | "potLimit" | "game" | "bombPot" | "doubleBoard">> = {
  NLH: {},
  LHE: { limit: true },
  PLO: { game: "omaha", potLimit: true },
  "PLO BOMB POT": { game: "omaha", potLimit: true, bombPot: true },
  // Double-board PLO, 4- and 5-card: no event deals them alone; Pick Your PLO and Quick Game do.
  "PLO DB": { game: "omaha", potLimit: true, doubleBoard: true },
  "PLO5 DB": { game: "omaha5", potLimit: true, doubleBoard: true },
  PLO8: { game: "omaha8", potLimit: true },
  O8: { game: "omaha8", limit: true },
  "BIG O": { game: "bigO", potLimit: true },
  PLO5: { game: "omaha5", potLimit: true },
  STUD: { game: "stud", limit: true },
  STUD8: { game: "stud8", limit: true },
  RAZZ: { game: "razz", limit: true },
  BADUGI: { game: "badugi", limit: true },
  "27NL": { game: "draw27" },
  "27TD": { game: "triple27", limit: true },
  // No event in the sheet deals A-5 Triple Draw alone (it is a third of the Triple Draw Mix); Quick Game deals it.
  A5TD: { game: "tripleA5", limit: true },
  // The rest of the Dealer's Choice list: no event in the sheet deals these alone, Quick Game (and Dealer's Choice) does.
  PLH: { potLimit: true },
  LO: { game: "omaha", limit: true },
  PL27TD: { game: "triple27", potLimit: true },
  STUDHL: { game: "studHL", limit: true },
  RAZZ27: { game: "razz27", limit: true },
  "5CD": { game: "draw5", potLimit: true },
  BADEUCY: { game: "badeucy", limit: true },
  BADACEY: { game: "badacey", limit: true },
  // Quick Game's Hold'em variants (no event deals them). Showtime is Hold'em, shown differently (folded hands face up).
  SHORTDECK: { game: "shortDeck" },
  PINEAPPLE: { game: "pineapple" },
  WATERMELON: { game: "watermelon" },
  FUSION: { game: "fusion", potLimit: true },
  SWAP: { game: "swap" },
  SHOWTIME: {},
  "NLH DB": { doubleBoard: true },
};

/** Every game code's rules: the single games, then the mixed events'. */
const GAME_RULES: Record<string, Pick<TournamentOptions, "limit" | "potLimit" | "game" | "bombPot" | "doubleBoard" | "rotation" | "rotationHands" | "dealersChoice">> = {
  ...SINGLE_GAME_RULES,
  ...Object.fromEntries(Object.entries(MIXED_EVENTS).map(([code, m]) => [code, mixedRules(m)])),
};

/** How a game code from the sheet is dealt and bet (No-Limit Hold'em for any code without rules). */
export const rulesOf = (code: string) => GAME_RULES[code] ?? {};

/** The game an event deals (Hold'em for every game not yet playable). */
export const gameOf = (e: Pick<EventDef, "game">): GameKind => GAME_RULES[e.game]?.game ?? "holdem";

/** CSV rows as objects by header (quoted fields, commas inside quotes, CRLF or LF). */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  const [header, ...body] = rows;
  if (!header) return [];
  const keys = header.map((h) => h.trim().replace(/^﻿/, ""));
  return body.filter((r) => r.some((v) => v.trim() !== "")).map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? "").trim()])));
}

const num = (s: string | undefined) => (s === undefined || s === "" ? NaN : Number(s.replace(/[$,\s]/g, "")));

/**
 * The heads-up sheet: rounds by event, each with its players, day, starting
 * stack and its own ladder of levels (from level 1).
 */
function readRounds(headsUpCsv: string, problems: string[]): Map<number, BracketRound[]> {
  const byEvent = new Map<number, Map<number, { players: number; day: number; startingStack: number; levels: { level: number; l: BlindLevel }[] }>>();
  for (const r of parseCsv(headsUpCsv)) {
    const [event, round, players, day, stack, level, minutes, sb, bb] = [r.event, r.round, r.players, r.day, r.starting_stack, r.level, r.minutes, r.small_blind, r.big_blind].map(num);
    const ante = r.ante === "" || r.ante === undefined ? 0 : num(r.ante);
    if ([event, round, players, day, stack, level, minutes, sb, bb, ante].some((x) => !Number.isFinite(x!))) {
      problems.push(`heads_up.csv row for event ${r.event || "?"} round ${r.round || "?"} level ${r.level || "?"}: a number is missing or unreadable`);
      continue;
    }
    const rounds = byEvent.get(event!) ?? new Map();
    byEvent.set(event!, rounds);
    const at = rounds.get(round!) ?? { players: players!, day: day!, startingStack: stack!, levels: [] };
    rounds.set(round!, at);
    at.levels.push({ level: level!, l: { smallBlind: sb!, bigBlind: bb!, ante, ms: minutes! * 60_000 } });
  }
  const out = new Map<number, BracketRound[]>();
  for (const [event, rounds] of byEvent) {
    const list = [...rounds.entries()].sort((a, b) => a[0] - b[0]);
    list.forEach(([n, x], i) => {
      if (n !== i + 1) problems.push(`Event ${event}: heads-up rounds should run 1, 2, 3... (found round ${n} in place ${i + 1})`);
      if (i > 0 && x.players * 2 !== list[i - 1]![1].players) problems.push(`Event ${event}: round ${n} should have half the players of round ${n - 1}`);
    });
    if (list[list.length - 1]?.[1].players !== 2) problems.push(`Event ${event}: the last heads-up round should be the final (2 players)`);
    out.set(
      event,
      list.map(([round, x]) => ({ round, players: x.players, day: x.day, startingStack: x.startingStack, levels: x.levels.sort((a, b) => a.level - b.level).map((l) => l.l) })),
    );
  }
  return out;
}

/** Reads the sheets (the heads-up sheet is optional). Blank event rows (just a number) are skipped. */
export function readLibrary(eventsCsv: string, structuresCsv: string, headsUpCsv = ""): Library {
  const problems: string[] = [];
  const roundsByEvent = readRounds(headsUpCsv, problems);
  // A sheet saved from Excel as plain "CSV" (Windows-1252) turns curly apostrophes into unreadable
  // characters when read as UTF-8: they're almost always apostrophes, so they're put back as one.
  if (eventsCsv.includes("�")) {
    problems.push("events.csv isn't saved as UTF-8: unreadable characters were read as apostrophes (save as \"CSV UTF-8\" to avoid this)");
    eventsCsv = eventsCsv.replace(/�/g, "’");
  }
  const levelsByEvent = new Map<number, { level: number; level_: BlindLevel }[]>();
  // Mixed sheets: a row per kind of game for each level (the first is the level's own amounts).
  const mixedRows = new Map<string, Partial<Record<MixKind, { smallBlind: number; bigBlind: number; ante: number }>>>();
  for (const r of parseCsv(structuresCsv)) {
    const event = num(r.event);
    const level = num(r.level);
    const minutes = num(r.minutes);
    const sb = num(r.small_blind);
    const bb = num(r.big_blind);
    const ante = r.ante === "" ? 0 : num(r.ante);
    if ([event, level, minutes, sb, bb, ante].some((x) => !Number.isFinite(x))) {
      problems.push(`Structure row for event ${r.event || "?"} level ${r.level || "?"}: a number is missing or unreadable`);
      continue;
    }
    const kind = (r.kind ?? "").trim() as MixKind | "";
    if (kind && !MIX_KINDS.includes(kind)) {
      problems.push(`Structure row for event ${r.event} level ${r.level}: \`kind\` should be one of ${MIX_KINDS.join(", ")} ("${kind}")`);
      continue;
    }
    if (kind) {
      const key = `${event}:${level}`;
      const seen = mixedRows.get(key);
      mixedRows.set(key, { ...seen, [kind]: { smallBlind: sb, bigBlind: bb, ante } });
      if (seen) continue; // the level is already listed (its first kind)
    }
    const list = levelsByEvent.get(event) ?? [];
    list.push({ level, level_: { smallBlind: sb, bigBlind: bb, ante, ms: minutes * 60_000 } });
    levelsByEvent.set(event, list);
  }
  for (const [event, list] of levelsByEvent) {
    for (const l of list) {
      const mixed = mixedRows.get(`${event}:${l.level}`);
      if (mixed) l.level_ = { ...l.level_, mixed };
    }
  }

  const events: EventDef[] = [];
  for (const r of parseCsv(eventsCsv)) {
    const number = num(r.event);
    if (!r.name) continue; // a row still to be filled in
    const where = `Event ${r.event}`;
    const need = (key: string) => {
      const v = num(r[key]);
      if (!Number.isFinite(v)) problems.push(`${where}: \`${key}\` is missing or not a number ("${r[key] ?? ""}")`);
      return v;
    };
    const buyIn = need("buy_in");
    const tableMax = need("table_max");
    const startingStack = need("starting_stack");
    const prizes = need("prizes");
    const expectedEntries = need("expected_entries");
    const placesPaid = need("places_paid");
    const lateRegCloseLevel = need("late_reg_close_level");
    const flights = r.flights ? need("flights") : 1;
    const rebuysText = (r.rebuys ?? "").toLowerCase();
    const reEntries = rebuysText === "unlimited" ? Infinity : rebuysText === "" ? 0 : num(rebuysText);
    if (!Number.isFinite(reEntries) && reEntries !== Infinity) problems.push(`${where}: \`rebuys\` should be a number or "unlimited" ("${r.rebuys}")`);
    let days: DayPlan[] = [];
    try {
      days = parseDays(r.days ?? "");
    } catch (e) {
      problems.push(`${where}: \`days\` "${r.days ?? ""}": ${(e as Error).message}. Write it like 10,10,F5,Winner`);
    }
    const rounds = roundsByEvent.get(number);
    if (r.game === "NLH HU" && !rounds) problems.push(`${where}: a heads-up event needs its rounds in heads_up.csv`);
    // A bracket's levels are its first round's (each round has its own ladder).
    const levels = rounds ? rounds[0]!.levels.map((l_, i) => ({ level: i + 1, level_: l_ })) : (levelsByEvent.get(number) ?? []).sort((a, b) => a.level - b.level);
    if (levels.length === 0) problems.push(`${where}: no structure rows in structures.csv`);
    levels.forEach((l, i) => {
      if (l.level !== i + 1) problems.push(`${where}: structure levels should run 1, 2, 3... (found level ${l.level} in place ${i + 1})`);
    });
    if (rounds && rounds[0]!.players !== expectedEntries) problems.push(`${where}: heads_up.csv starts with ${rounds[0]!.players} players, but \`expected_entries\` says ${expectedEntries}`);
    if (Number.isFinite(lateRegCloseLevel) && lateRegCloseLevel > levels.length) problems.push(`${where}: late registration runs through level ${lateRegCloseLevel}, past the ${levels.length} levels in the structure`);
    if (tableMax < 2 || tableMax > 10) problems.push(`${where}: \`table_max\` should be 2 to 10`);
    const bountyText = (r.bounty ?? "").trim().toLowerCase();
    let bounty: BountyRules | undefined;
    if (bountyText) {
      const m = /^(mystery\s+)?\$?([\d,]+)$/.exec(bountyText);
      if (!m) problems.push(`${where}: \`bounty\` should be a dollar amount, or "mystery" and one ("${r.bounty}")`);
      else bounty = m[1] ? { kind: "mystery", amount: num(m[2]), fromDay: 2 } : { kind: "knockout", amount: num(m[2]) };
    }
    const flightStarts = readWhens(r.flight_starts ?? "", where, "flight_starts", problems);
    if (flightStarts && Number.isFinite(flights) && flightStarts.length !== flights) problems.push(`${where}: \`flight_starts\` lists ${flightStarts.length} flights, but \`flights\` says ${flights}`);
    const flightEntriesText = (r.flight_entries ?? "").trim();
    const flightEntries = flightEntriesText ? flightEntriesText.split(/[;|]/).map((x) => Number(x.trim())) : undefined;
    if (flightEntries && (flightEntries.length !== flights || flightEntries.some((n) => !(n > 0))))
      problems.push(`${where}: \`flight_entries\` should give ${flights} positive numbers, one a flight ("${flightEntriesText}"); playing flights of equal size`);
    const reEntryShareText = (r.re_entry_share ?? "").trim();
    const reEntryShareSet = reEntryShareText ? Number(reEntryShareText) : undefined;
    if (reEntryShareSet !== undefined && !(reEntryShareSet >= 0 && reEntryShareSet < 1)) problems.push(`${where}: \`re_entry_share\` should be a share from 0 up to 1 ("${reEntryShareText}")`);
    const thinkScale = Number((r.think_scale ?? "").trim() || 1);
    if (!(thinkScale > 0)) problems.push(`${where}: \`think_scale\` should be a positive number ("${r.think_scale}")`);
    const flightLevelMinutes = (r.flight_level_minutes ?? "").trim() ? (r.flight_level_minutes ?? "").split(/[;|]/).map((x) => (x.trim() === "" ? null : Number(x))) : undefined;
    const laterDays = readWhens(r.day_starts ?? "", where, "day_starts", problems);
    let day2Groups = Number.isFinite(flights) ? readDay2Groups(r.day2_groups ?? "", flights, where, problems) : undefined;
    // The event moves from day to day as a whole: no Day 2 can start until every flight has played its Day 1.
    const lastFlightDay = Math.max(...(flightStarts ?? [{ date: r.day_start ?? "", time: "00:00" }]).map((x) => sheetDate(x.date) ?? 0));
    if (day2Groups?.some((g) => (sheetDate(g.date) ?? 0) <= lastFlightDay)) {
      problems.push(`${where}: \`day2_groups\` starts a Day 2 before the last flight's Day 1 is over (Day 2s on the same days as later flights aren't supported yet); playing Day 2 as one field`);
      day2Groups = undefined;
    }
    if (r.game === "NLH HU" ? !rounds : !PLAYABLE_GAMES.has(r.game ?? "")) problems.push(`${where}: ${r.game || "no game"} isn't playable yet (coming soon)`);
    events.push({
      number,
      name: r.name,
      game: r.game ?? "",
      buyIn,
      tableMax,
      startingStack,
      prizes,
      expectedEntries,
      placesPaid,
      reEntries,
      days,
      lateRegCloseLevel,
      flights,
      dayStart: r.day_start ?? "",
      startTime: /^\d{1,2}:\d{2}$/.test((r.start_time ?? "").trim()) ? r.start_time!.trim() : "11:00",
      levels: rounds ? levels.map((l) => l.level_) : extendLevels(levels.map((l) => l.level_)),
      ...(bounty ? { bounty } : {}),
      ...(flightStarts ? { flightStarts } : {}),
      ...(flightLevelMinutes ? { flightLevelMinutes } : {}),
      ...(thinkScale !== 1 ? { thinkScale } : {}),
      ...(reEntryShareSet !== undefined && reEntryShareSet >= 0 && reEntryShareSet < 1 ? { reEntryShare: reEntryShareSet } : {}),
      ...(flightEntries && flightEntries.length === flights && flightEntries.every((n) => n > 0) ? { flightEntries } : {}),
      ...(laterDays ? { dayStarts: laterDays } : {}),
      ...(rounds ? { rounds } : {}),
      ...(day2Groups ? { day2Groups } : {}),
    });
  }
  return { events, problems };
}

/**
 * Of an event's entries, the share that are re-entries, as our re-entry model
 * produces for this many re-entries allowed with registration open 8 hours or
 * more, measured with `npm run event-sim` (#2, #32, #33: one re-entry, 12
 * hours, 37-40%; #5, #42, #96: two, 8-12 hours, 47%). The field starts with
 * entries × (1 − share) unique players.
 */
export const RE_ENTRY_SHARE: Record<number, number> = { 0: 0, 1: 0.38, 2: 0.47 };

/**
 * The re-entry share for registration open `closeMs`: a shorter window leaves
 * less time to bust and come back (6 hours, the usual $1,500 close at level 9:
 * #13 and #26 come out at 29-32% with one re-entry, #21 and #53 at 34-43% with
 * two), so it scales by (hours / 8) to the 0.75, capped at 1.
 */
export function reEntryShare(allowed: number, closeMs: number): number {
  const full = RE_ENTRY_SHARE[Math.min(allowed, 2)] ?? 0;
  return full * Math.min(1, closeMs / (8 * 3_600_000)) ** 0.75;
}

/** Of the unique players, the share seated when the cards go in the air; the rest register late. */
export const START_SHARE = 0.55;

/**
 * Registration open into Day 2 in a big flighted field (2,000 entries or more):
 * Day 2 arrivals come at this rate (per hour) against Day 1's. With flights to
 * pick from, most players start on one; a Day 2 entry is the exception. The 2026 Main Event took 1,131 of its 9,208 entries on Day 2
 * (12%); arriving evenly over the whole window would put about 21% there.
 */
export const NEXT_DAY_RATE = 0.43;
/**
 * Every other event whose registration runs into Day 2 (one Day 1, or a small
 * flighted field): Day 2 arrivals come at three times Day 1's rate. Pros skip
 * Day 1 and buy in as Day 2 starts: real 2026 Day 1s took 58-75% of entries
 * (#11 64%, #19 72%, #24 69%, #36 58%, #90 65%, #94 64%); arriving evenly put
 * 77-91% there.
 */
export const LATE_NEXT_DAY_RATE = 3;

/** Late registration that runs past Day 1's last level: when Day 2 starts, and its slower arrival rate. */
function nextDay(e: EventDef, closeMs: number): { nextDayFromMs?: number; nextDayRate?: number } {
  const day1 = e.days?.[0]?.levels;
  if (!day1) return {};
  const end = levelStartMs({ levels: e.levels }, day1);
  const rate = e.flights > 1 && e.expectedEntries >= 2000 ? NEXT_DAY_RATE : LATE_NEXT_DAY_RATE;
  return end < closeMs ? { nextDayFromMs: end, nextDayRate: rate } : {};
}

/** Each flight's share of the field, from its real entries. */
export const flightShares = (entries: readonly number[]) => {
  const sum = entries.reduce((a, b) => a + b, 0);
  return entries.map((n) => n / sum);
};

/** Each flight's start, ms after flight A's (from the sheet's dates and times; the same every season). */
export function flightOffsets(starts: readonly { date: string; time: string }[]): number[] {
  const at = starts.map((x) => (sheetDate(x.date) ?? 0) + timeOfDay(x.time));
  return at.map((ms) => ms - at[0]!);
}

/** One event as tournament options (seed, names and you are added by the caller). */
export function eventOptions(e: EventDef): Omit<TournamentOptions, "seed" | "names" | "heroId"> {
  if (e.rounds) return bracketOptions(e, e.rounds);
  // Open through the listed level: it closes when that level ends.
  const closeMs = levelStartMs({ levels: e.levels }, Math.max(0, e.lateRegCloseLevel));
  // Re-entries are this share of all entries, so the unique players are the rest.
  const unique = e.expectedEntries * (1 - (e.reEntries > 0 ? (e.reEntryShare ?? reEntryShare(e.reEntries, closeMs)) : 0));
  const perFlight = unique / e.flights;
  const start = Math.max(2, Math.round(perFlight * START_SHARE));
  const late = Math.max(0, perFlight - start);
  const poolSize = 50_000;
  return {
    playerCount: start,
    ...(e.flightEntries ? { flightStarters: flightShares(e.flightEntries).map((share) => Math.max(2, Math.round(unique * share * START_SHARE))) } : {}),
    seatsPerTable: e.tableMax,
    startingStack: e.startingStack,
    levels: e.levels,
    levelMs: e.levels[0]?.ms ?? 60 * 60_000,
    // The dealer's part of each hand, by game: Omaha pitches more cards, hi-lo chops pots.
    handOverheadMs: paceOf(GAME_RULES[e.game]?.game, GAME_RULES[e.game]?.limit, GAME_RULES[e.game]?.doubleBoard).handOverheadMs,
    overheadPerPlayerMs: paceOf(GAME_RULES[e.game]?.game, GAME_RULES[e.game]?.limit, GAME_RULES[e.game]?.doubleBoard).overheadPerPlayerMs,
    buyIn: e.buyIn,
    buyInDollars: e.buyIn,
    prizeShare: e.prizes / (e.expectedEntries * e.buyIn),
    paidShare: e.placesPaid / e.expectedEntries,
    lateRegistration:
      closeMs > 0
        ? { closeMs, rushFromMs: Math.max(0, closeMs - 60 * 60_000), poolSize, joinChance: late / poolSize, rushShare: 0.3, ...nextDay(e, closeMs) }
        : undefined,
    days: e.days,
    flights: e.flights,
    reEntry: e.reEntries > 0 ? { maxReEntries: e.reEntries, delayMs: [60_000, 300_000] } : undefined,
    handForHandMs: 120_000,
    historyPerTable: e.expectedEntries > 200 ? 3 : undefined,
    fieldToughness: toughnessForBuyIn(e.buyIn),
    ...(e.bounty ? { bounty: e.bounty } : {}),
    ...(GAME_RULES[e.game] ?? {}),
    ...(isTagTeam(e) ? { tagTeam: {} } : {}),
    ...(e.thinkScale ? { thinkScale: e.thinkScale } : {}),
    ...(e.flightLevelMinutes?.some((m) => m) ? { flightLevelMs: e.flightLevelMinutes.map((m) => (m ? m * 60_000 : null)) } : {}),
    ...(e.flightStarts ? { flightOffsetMs: flightOffsets(e.flightStarts) } : {}),
    ...(e.day2Groups ? { day2Groups: day2GroupOf(e.day2Groups, e.flights), day2OffsetMs: flightOffsets(e.day2Groups) } : {}),
  };
}

/** Each flight's Day 2 group, by flight. */
const day2GroupOf = (groups: NonNullable<EventDef["day2Groups"]>, flights: number) =>
  Array.from({ length: flights }, (_, f) => Math.max(0, groups.findIndex((g) => g.flights.includes(f))));

/**
 * A heads-up bracket's options: always the full field (the first round's
 * players, split evenly over the flights and padded with bots), every match on
 * its round's stack and ladder, one re-entry from Day 1A into Day 1B, and the
 * real prize pool paid to the event's places, the same to everyone out in the same round.
 */
function bracketOptions(e: EventDef, rounds: readonly BracketRound[]): Omit<TournamentOptions, "seed" | "names" | "heroId"> {
  const flights = Math.max(1, e.flights);
  const field = rounds[0]!.players;
  return {
    playerCount: field / flights,
    seatsPerTable: 2,
    startingStack: rounds[0]!.startingStack,
    levels: rounds[0]!.levels,
    levelMs: rounds[0]!.levels[0]?.ms ?? 20 * 60_000,
    handOverheadMs: 55_000,
    overheadPerPlayerMs: 500,
    buyIn: e.buyIn,
    buyInDollars: e.buyIn,
    payouts: bracketPayouts(e.prizes, Math.min(e.placesPaid, field), field),
    flights,
    reEntry: e.reEntries > 0 ? { maxReEntries: Math.min(1, e.reEntries), delayMs: [60_000, 300_000] } : undefined,
    fieldToughness: toughnessForBuyIn(e.buyIn),
    bracket: { rounds },
  };
}


/** Big blinds on the usual tournament ladder: 1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8 times a power of ten. */
const LADDER_STEPS = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8];
/** Every sheet runs at least this many levels: past the end of the printed sheet the ladder continues. */
export const MIN_LEVELS = 80;

/** A number rounded to two significant figures (5,500 or 160,000, not 163,840). */
const twoFigures = (n: number) => {
  if (n <= 0) return 0;
  const p = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 1);
  return Math.round(n / p) * p;
};

/**
 * A structure sheet continued past its last printed level, so a tournament that
 * outlasts the sheet keeps climbing instead of repeating its last level forever.
 * Several 2026 sheets stop before the level the real event ended in (#10 prints 39
 * levels and ended in level 44; #72 prints 36 and ended in 48). Each new level takes
 * the next big blind on the ladder and scales the small blind (or bring-in) and the
 * ante with it, so each game keeps its own proportions; it keeps the last level's
 * length. Marked `estimated`.
 */
export function extendLevels(levels: readonly BlindLevel[], upTo = MIN_LEVELS): BlindLevel[] {
  const out = [...levels];
  const last = levels[levels.length - 1];
  if (!last || last.bigBlind <= 0) return out;
  const next = (bb: number) => {
    const p = 10 ** Math.floor(Math.log10(bb));
    for (const k of [...LADDER_STEPS, 10]) if (k * p > bb * 1.0001) return twoFigures(k * p);
    return bb * 2;
  };
  let bb = last.bigBlind;
  while (out.length < upTo) {
    bb = next(bb);
    const f = bb / last.bigBlind;
    // A mixed level: every kind of game's amounts climb with it, in their own proportions.
    const mixed = last.mixed
      ? Object.fromEntries(Object.entries(last.mixed).map(([k, b]) => [k, { smallBlind: twoFigures(b!.smallBlind * f), bigBlind: twoFigures(b!.bigBlind * f), ante: twoFigures(b!.ante * f) }]))
      : undefined;
    out.push({ smallBlind: twoFigures(last.smallBlind * f), bigBlind: bb, ante: twoFigures(last.ante * f), ...(last.ms !== undefined ? { ms: last.ms } : {}), ...(mixed ? { mixed } : {}), estimated: true });
  }
  return out;
}

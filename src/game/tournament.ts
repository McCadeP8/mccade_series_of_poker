/**
 * A multi-table tournament: players spread over tables of nine, each table
 * playing its own hands on its own copy of the tournament clock. Between
 * hands the tournament keeps the tables even (a player moves from a table two
 * or more bigger), breaks tables as the field shrinks, and redraws for the
 * final table. Near the money it can play hand-for-hand: every table plays one
 * hand, waits for the others, and each such hand costs exactly two minutes.
 *
 * Positions use the dead-button rule: the big blind moves on one player each
 * hand, the small blind goes where the big blind was (dead when that player
 * has gone), and the button where the small blind was (dead when that chair is
 * empty). So nobody escapes or doubles up on blinds when players bust or move.
 *
 * No screen code lives here: tests, the simulator and the game all drive it.
 * `tableView` gives one table as a single-table `Session`, which the game
 * screen already knows how to draw.
 */
import type { HandCounts } from "../bots/skillStats";
import { paceOf, type GameKind } from "../engine/games";
import { wsopBands, wsopPayouts } from "./payouts";
import { reEntryChance } from "../bots/skilledBot";
import type { Skills } from "../bots/botInput";
import type { TournamentInfo } from "../bots/botInput";
import { legalActions, type Action, type LegalActions } from "../engine/betting";
import { actInHand, dealHand, finishHand, isHandOver, type Hand } from "../engine/hand";
import { buildHandLog, type HandLog } from "../engine/handLog";
import type { HandResult } from "../engine/pots";
import { createRng } from "../engine/rng";
import { bountyValue, drawEnvelope, knockedOutBy, mysteryEnvelopes, splitBounty, type BountyPaid, type BountyRules, type BountyState } from "./bounty";
import { dealtTo, manualPlan, newTeamSeat, tagged, tagNow, teamPlan, AVERAGE_MEMBER, type TagMember, type TagPlan, type TagReason, type TeamSeat } from "./tagTeam";
import { DEFAULT_LEVELS, gameSetup, levelIndexAt, levelNumberAt, levelStartMs, type BlindLevel, type Session, type SessionOptions, type TablePlayer } from "./session";
import { chooseGame, type ChoiceSpot } from "./dealersChoice";
import { blindsFor, kindOf, normalizeRotation, rotationGameAt, type RotationEntry, type RotationGame } from "./mixed";
import { isStud } from "../engine/stud";

export interface TournamentOptions {
  readonly seed: number;
  readonly playerCount: number;
  readonly seatsPerTable: number;
  readonly startingStack: number;
  readonly levels: readonly BlindLevel[];
  /** Tournament time per level, in ms. */
  readonly levelMs: number;
  readonly handOverheadMs: number;
  readonly overheadPerPlayerMs: number;
  /** Names by player id. Player 0 is you, unless `heroId` says otherwise. */
  readonly names: readonly string[];
  /** Your player id, or null for a bots-only event. */
  readonly heroId: number | null;
  /**
   * You register late: you aren't seated at the start but arrive like a late
   * entrant at this time on the clock (before late registration closes).
   */
  readonly heroEntryMs?: number;
  /**
   * You haven't registered (the event runs in the series without you): you're
   * left out of the starting field and no arrival is booked. `registerLate` adds you.
   */
  readonly heroAbsent?: boolean;
  /** Fixed prizes by place, 1st first, in buy-ins. Leave out to pay by the size of the field (`payoutsFor`). */
  readonly payouts?: readonly number[];
  readonly buyIn: number;
  /**
   * Late registration until `closeMs` on the clock. Each of the `poolSize`
   * players waiting in the pool joins with chance `joinChance` (so the number of
   * late entrants is Poisson, averaging poolSize × joinChance). Most trickle in at
   * random through the early part (a Poisson process up to `rushFromMs`); a
   * `rushShare` of them pile in during the last minutes before it closes. Each
   * takes a seat (opening a new table when the others are full) with a starting stack.
   */
  readonly lateRegistration?: {
    readonly closeMs: number;
    readonly rushFromMs: number;
    readonly poolSize: number;
    readonly joinChance: number;
    readonly rushShare: number;
    /**
     * When registration stays open past the end of Day 1: from this time on
     * (Day 2), players arrive at `nextDayRate` times the Day 1 rate. Most
     * players start on Day 1; only some wait to buy in on Day 2.
     */
    readonly nextDayFromMs?: number;
    readonly nextDayRate?: number;
  };
  /** Hand-for-hand starts at this many players left (while there is more than one table). Default: one more than are paid. */
  readonly handForHandAt?: number;
  /** Tournament time each hand-for-hand hand costs, however long it really took. */
  readonly handForHandMs?: number;
  /** Keep only each table's last this-many hand logs (big fields: memory stays flat). Default: all. */
  readonly historyPerTable?: number;
  /**
   * Keep the hand each player went out on only for you (big fields: thousands of
   * busts, each a full hand log, make the tournament slow to save and copy).
   * Others' last hands are still in their table's recent history.
   */
  readonly outHandsHeroOnly?: boolean;
  /**
   * The live series: who plays each entry is drawn only as they come to sit down,
   * from the players free at that moment (`series/draw.ts`). A person still
   * without a name isn't drawn yet: their arrival waits at the door until they are.
   */
  readonly drawLate?: boolean;
  /**
   * The event's field character: how tough its players are, before the opponent
   * quality setting shifts it (`src/players/field.ts`; 0 is an ordinary field,
   * +1 about one standard deviation of overall better). Event data only: the
   * engine doesn't use it; whoever draws the players does. Default 0.
   */
  readonly fieldToughness?: number;
  /** How long players take to act against the usual (1 = usual): a slow event's bots think longer. Whoever times the bots uses it. */
  readonly thinkScale?: number;
  /**
   * Tournament days: how many levels each day plays (Day 1 first). When a day's
   * last level ends, each table finishes its hand and stops; once all have,
   * chips are bagged (stacks carry over) and everyone left is redrawn to new
   * seats for the next day, with the button drawn again. After the listed days
   * the event plays on to a winner. Leave out for a one-day event.
   */
  readonly dayLevels?: readonly number[];
  /**
   * Tournament days in full (instead of `dayLevels`): how each day before the
   * last ends. `levels`: after that many levels (counted from where the day
   * started; a level already under way counts as the first). `playersLeft`:
   * when the field is down to that many (no new hands; hands under way finish).
   * Both: whichever comes first. The day after the last entry plays to a
   * winner. `parseDays("10,10,F5,Winner")` builds it from the event sheet.
   */
  readonly days?: readonly DayPlan[];
  /**
   * Re-entry: a player who busts while late registration is open may buy in
   * again, as a new entry (a new player id, seated like a late entrant at a
   * random open seat, usually another table). `maxReEntries` is how many times
   * each person may re-enter (0 = freezeout, 1 = one re-entry, Infinity = unlimited);
   * anyone who has used them all is out for good.
   * Bots decide with `chance` (by person, 0 to 1, from their Rebuy skill) and
   * come back `delayMs` later (min, max: the trip to the cage); you decide on
   * screen (`reEnter`). Places and the prize pool count entries, not people.
   */
  /**
   * Starting flights: Day 1 is played as this many separate flights (Day 1A,
   * 1B, ...), each with `playerCount` starting players and its own late
   * registration and re-entries. Flights never mix on Day 1 (tables balance and
   * break within their flight); at the end of Day 1 the survivors of every
   * flight are bagged and redrawn together for Day 2. The flights are played
   * side by side on the clock (in real life they're on different days; it makes
   * no difference to the play). Needs `dayLevels`. Default 1.
   */
  readonly flights?: number;
  /**
   * Each flight's starting players, by flight, where flights differ in size
   * (the 2026 Main Event's 1D was six times 1A). Late entries scale with them:
   * a flight's late registration draws in proportion to its starters. Missing:
   * `playerCount` in every flight.
   */
  readonly flightStarters?: readonly number[];
  /** Bounties (dollars, on top of the prize pool): knockout or mystery. See `bounty.ts`. */
  readonly bounty?: BountyRules;
  /** Limit: fixed bets and raises (see `HandSetup.limit`). No-Limit if missing (and not `potLimit`). */
  readonly limit?: boolean;
  /** Pot-limit betting (see `HandSetup.potLimit`). */
  readonly potLimit?: boolean;
  /** The game dealt: Hold'em if missing, or Omaha (four hole cards; `omaha8` splits the pot high and low). */
  readonly game?: GameKind;
  /**
   * Mixed games: the games dealt in turn, each with its own betting, for
   * `rotationHands` hands before the next (see `mixed.ts`). `game` is the
   * first. Older saves list only the games (all bet as `limit` / `potLimit`).
   */
  readonly rotation?: readonly RotationEntry[];
  /** Mixed games: hands each game is dealt for at a table before the next (the sheet's "games change every 7 hands"); a round (a hand per seat) if missing. */
  readonly rotationHands?: number;
  /**
   * Dealer's Choice (and Pick Your PLO): no fixed order. `rotation` is the list
   * of games; each orbit the player whose turn it is calls one (see
   * `dealersChoice.ts`). `prefs`, by person: each bot's taste for each game in
   * the list (`gameAffinities`); null for you (you call your own, `heroPick`).
   */
  readonly dealersChoice?: { readonly prefs?: readonly (readonly number[] | null)[] };
  /** Double Board Bomb Pot: every hand everyone antes, the flop comes with no betting before it, and two boards split each pot (see `HandSetup.bombPot`). */
  readonly bombPot?: boolean;
  /** Double-board PLO: blinds and betting as usual, but two boards, each pot split half to the best hand on each. */
  readonly doubleBoard?: boolean;
  /**
   * Each flight's Day 1 level length (ms), where it differs from the structure's
   * (the WSOP's late-night flight F of the Mini Mystery Millions plays 20-minute
   * levels where the others play 30). Each flight runs on its own clock from its
   * own start: flight clocks all start at 0, and the series puts each on its own
   * date. Day 2 carries on from the structure's level after Day 1's last.
   */
  readonly flightLevelMs?: readonly (number | null)[];
  /**
   * When each flight starts, ms after flight A (flights on their own dates and
   * times). With it, the tables you don't watch are kept to the same moment on
   * the calendar as yours: each flight's clock to the time since its own start.
   */
  readonly flightOffsetMs?: readonly number[];
  /** The flight you play (0 = Day 1A). Default 0. */
  readonly heroFlight?: number;
  /**
   * Day 2 played in groups of flights, each on its own date (the Main Event's
   * Day 2ABC and Day 2D; Monster Stack's 2A to 2D): the group of each flight,
   * by flight. At the end of Day 1 each group's survivors are bagged and
   * redrawn among themselves; groups never mix on Day 2 (each balances and
   * breaks its own tables on its own clock, from where Day 1 ended) and are
   * combined for Day 3. Late entrants arriving on Day 2 join their flight's group.
   */
  readonly day2Groups?: readonly number[];
  /** When each Day 2 group starts, ms after the first (groups on their own dates). */
  readonly day2OffsetMs?: readonly number[];
  /**
   * Quick Game: an endless table, not a tournament. Nobody busts, and before
   * every hand each player at the table is set back to this many big blinds
   * (as if they cashed out their winnings, or bought back in after a loss). The
   * button and blinds move round as usual; the blinds never go up (give one level).
   */
  readonly cashGame?: { readonly bigBlinds: number };
  /** The event's table colour (see TABLE_COLORS in App.tsx); final tables are always gold. Default: picked from the seed. */
  readonly tableColor?: string;
  /** Share of each buy-in that goes into the prize pool (real events: prizes ÷ (entries × buy-in)). Default 1 − HOUSE_FEE. */
  readonly prizeShare?: number;
  /** Share of the entries paid (real events: places paid ÷ entries). Default about a fifth for small fields, 15% for big ones. */
  readonly paidShare?: number;
  /** The buy-in in dollars, for players weighing whether to buy in again. Default $1,500. */
  readonly buyInDollars?: number;
  /**
   * A heads-up knockout bracket (Event #7): the field is always the first
   * round's players, split evenly over the flights. Each match is a two-chair
   * table with its own clock: both players start on the round's stack, with
   * the round's blinds from its level 1. The rounds of each sheet day are
   * played in sections that end with one survivor; Day 1 is played flight by
   * flight (1A, then 1B), and each day's draw is made when the day starts.
   * See `bracketStages`.
   */
  readonly bracket?: { readonly rounds: readonly BracketRound[] };
  /**
   * Tag Team: each entry is a team of two sharing one stack and one seat
   * (`tagTeam.ts`). The partner of person p is person p + `offset` (the names
   * and the field hold both; `newTournament` sets `offset` to the total entries
   * when it's missing). `members`: each person as their team's plan sees them
   * (null for you: an average player). Between hands each team may tag; yours
   * tags when you ask (`requestTag`), your partner hands the seat back after
   * their stint, and both of you must play a round of blinds before late
   * registration closes.
   */
  readonly tagTeam?: { readonly offset?: number; readonly members?: readonly (TagMember | null)[] };
  readonly reEntry?: {
    readonly maxReEntries: number;
    /**
     * By person: the skills a bot decides with (`reEntryChance`: temperament,
     * whether it can afford the buy-in, how deep a fresh stack would be, how
     * many bullets it has fired). Null for you.
     */
    readonly skills?: readonly (Pick<Skills, "rebuy" | "bankrollShare" | "accuracy"> | null)[];
    /** By person: a fixed chance instead (for tests). */
    readonly chance?: readonly number[];
    readonly delayMs: readonly [number, number];
  };
}

export const EIGHTEEN_PLAYER: Omit<TournamentOptions, "seed" | "names"> = {
  playerCount: 18,
  seatsPerTable: 9,
  startingStack: 1000,
  levels: DEFAULT_LEVELS,
  levelMs: 30 * 60_000,
  handOverheadMs: 55_000,
  overheadPerPlayerMs: 500,
  heroId: 0,
  payouts: [9, 5, 2, 1],
  buyIn: 1,
  handForHandMs: 120_000,
};

/**
 * The standard event: 8 players at the start, about 10 more registering during
 * the first two levels (most events end with 14 to 22), paid by the size of the field.
 */
export const LATE_REG_EVENT: Omit<TournamentOptions, "seed" | "names"> = {
  ...EIGHTEEN_PLAYER,
  playerCount: 8,
  payouts: undefined,
  // 50,000 in the pool, each with a 1 in 5,000 chance: about 10 late entrants. A third of them come in the last 5 minutes.
  lateRegistration: { closeMs: 60 * 60_000, rushFromMs: 55 * 60_000, poolSize: 50_000, joinChance: 1 / 5000, rushShare: 1 / 3 },
  buyInDollars: 1500,
  // One re-entry each while registration is open, 1 to 5 minutes after busting. The game fills in each bot's skills.
  reEntry: { maxReEntries: 1, delayMs: [60_000, 300_000] },
};

/**
 * A big event: 200 at the start, about 800 more through two hours of late
 * registration (about 1,000 entries). They come steadily for the first 110
 * minutes (about 4.7 a minute), then the last 10 minutes are a rush (about 28 a minute).
 */
export const BIG_EVENT: Omit<TournamentOptions, "seed" | "names"> = {
  ...EIGHTEEN_PLAYER,
  playerCount: 200,
  payouts: undefined,
  // 400,000 in the pool, each with a 1 in 500 chance: about 800 late entrants. 35% of them come in the last 10 minutes.
  lateRegistration: { closeMs: 120 * 60_000, rushFromMs: 110 * 60_000, poolSize: 400_000, joinChance: 1 / 500, rushShare: 0.35 },
  historyPerTable: 3,
  buyInDollars: 1500,
  reEntry: { maxReEntries: 1, delayMs: [60_000, 300_000] },
  // Day 1 and Day 2 play 10 levels each; Day 3 plays to a winner. Placeholder until the real WSOP structures arrive.
  dayLevels: [10, 10],
};

/** Share of entry fees kept by the house; 18 entries of 1 unit make a 17-unit prize pool. */
export const HOUSE_FEE = 1 / 18;

/**
 * Prizes for a field of `entries` (in buy-ins, 1st first): the pool is the
 * entries less the house fee, about the top fifth are paid, and each place pays
 * in proportion to 1 / place^1.3, rounded to a tenth (the remainder to 1st).
 */
/** An event's own payout rules (from its real prize pool and places paid, and its table size), if it has them. */
export type PayoutRules = Partial<Pick<TournamentOptions, "prizeShare" | "paidShare" | "seatsPerTable">>;

export function payoutsFor(entries: number, buyIn = 1, rules: PayoutRules = {}): number[] {
  const share = rules.prizeShare ?? 1 - HOUSE_FEE;
  // Real-sized fields: the WSOP's own structure (`payouts.ts`).
  if (entries >= WSOP_FIELD) return wsopPayouts(entries, buyIn, share, rules.seatsPerTable ?? 9, rules.paidShare);
  const pool = Math.round(entries * buyIn * share * 10) / 10;
  const paid = Math.max(1, Math.min(entries - 1, Math.round(entries * (rules.paidShare ?? 0.2))));
  const weights = Array.from({ length: paid }, (_, i) => 1 / Math.pow(i + 1, 1.3));
  const total = weights.reduce((a, b) => a + b, 0);
  const prizes = weights.map((w) => Math.round((pool * w * 10) / total) / 10);
  prizes[0] = Math.round((prizes[0]! + pool - prizes.reduce((a, b) => a + b, 0)) * 10) / 10;
  return prizes;
}

/** From this many entries, payouts follow the WSOP's structure (fitted to real WSOP prize lists, `payouts.ts`). */
export const WSOP_FIELD = 30;
/** Kept for older callers: fields this big always used tiered payouts. */
export const BIG_FIELD = 100;

/** The places paid together, as [first, last] place indexes (0 = 1st): 1-9 singly, then the WSOP's bands for this table size. */
export function payoutTiers(paid: number, tableMax = 9): [number, number][] {
  const tiers: [number, number][] = [];
  for (let at = 0; at < Math.min(9, paid); at++) tiers.push([at, at]);
  for (const [from, to] of wsopBands(paid, tableMax)) tiers.push([from - 1, to - 1]);
  return tiers;
}

/** When the late entrants arrive (tournament ms, earliest first), drawn from the seed. */
export function entryPlan(options: Pick<TournamentOptions, "seed" | "lateRegistration">): number[] {
  const late = options.lateRegistration;
  if (!late) return [];
  const rng = createRng((options.seed ^ 0x2545f491) >>> 0);
  const count = poisson(late.poolSize * late.joinChance, rng);
  // Given how many come, a Poisson process puts their times uniformly at random; the rush lands at the end.
  const draw = () => Math.floor(rng() < late.rushShare ? late.rushFromMs + rng() * (late.closeMs - late.rushFromMs) : rng() * late.rushFromMs);
  // Day 2 arrivals come at `nextDayRate` times the Day 1 rate: a time drawn is
  // kept with chance (its day's rate ÷ the higher rate), else drawn again.
  const from = late.nextDayFromMs ?? Infinity;
  const rate = late.nextDayRate ?? 1;
  const top = Math.max(1, rate);
  return Array.from({ length: count }, () => {
    let at = draw();
    for (let i = 0; i < 20 && rng() >= (at >= from ? rate : 1) / top; i++) at = draw();
    return at;
  }).sort((a, b) => a - b);
}

/** A Poisson-distributed count with the given mean (Knuth's method; a normal approximation for big means). */
function poisson(mean: number, rng: () => number): number {
  if (mean > 60) {
    const normal = Math.sqrt(-2 * Math.log(Math.max(1e-9, rng()))) * Math.cos(2 * Math.PI * rng());
    return Math.max(0, Math.round(mean + normal * Math.sqrt(mean)));
  }
  const limit = Math.exp(-mean);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= rng();
  } while (p > limit);
  return k - 1;
}

/** Everyone who will play: the starting field plus the late entrants. */
/** A bracket draws one person more than its field: you, plus enough others to fill every flight even if nobody re-enters. */
export const totalEntries = (options: Pick<TournamentOptions, "seed" | "lateRegistration" | "playerCount" | "flights" | "levels" | "levelMs" | "flightLevelMs" | "bracket" | "flightStarters">) =>
  options.bracket ? options.bracket.rounds[0]!.players + 1 : flightPlans(options).reduce((n, plan) => n + plan.length, startingPlayers(options));

/** The flight sizes, if there is one for each flight (an options copy that changes `flights` drops them). */
const sizesOf = (o: Partial<Pick<TournamentOptions, "flightStarters" | "flights">>) => (o.flightStarters?.length === (o.flights ?? 1) ? o.flightStarters : undefined);

/** A flight's starting players. */
export const startersOf = (o: Pick<TournamentOptions, "playerCount" | "flightStarters" | "flights">, flight: number) => sizesOf(o)?.[flight] ?? o.playerCount;

/** Everyone seated when the cards go in the air, every flight together. */
export const startingPlayers = (o: Pick<TournamentOptions, "playerCount" | "flightStarters" | "flights">) =>
  Array.from({ length: o.flights ?? 1 }, (_, f) => startersOf(o, f)).reduce((a, b) => a + b, 0);

/** Each flight's late entrants' arrival times. Flight 1A uses the event's seed, so a one-flight event is unchanged. */
export const flightPlans = (options: Pick<TournamentOptions, "seed" | "lateRegistration" | "flights" | "levels" | "levelMs" | "flightLevelMs" | "playerCount" | "flightStarters">) =>
  Array.from({ length: options.flights ?? 1 }, (_, f) => entryPlan({ seed: (options.seed + f * 104729) >>> 0, lateRegistration: flightLateReg(options, f) }));

/** A flight's name: "A" for the first. */
export const flightLetter = (flight: number) => String.fromCharCode(65 + flight);

type Levelled = Pick<TournamentOptions, "levels" | "levelMs"> & { readonly startMs?: number };
const flightLevelCache = new WeakMap<object, Levelled[]>();
/** A flight's level clock on Day 1: the event's levels, at the flight's own length if it has one. */
export function flightLevels(o: Pick<TournamentOptions, "levels" | "levelMs" | "flightLevelMs">, flight: number): Levelled {
  const ms = o.flightLevelMs?.[flight];
  if (!ms) return o;
  let list = flightLevelCache.get(o);
  if (!list) flightLevelCache.set(o, (list = []));
  return (list[flight] ??= { levels: o.levels.map((l) => ({ ...l, ms })), levelMs: ms });
}

/** A flight's late registration: the same number of levels, on its own level clock. */
export function flightLateReg(o: Pick<TournamentOptions, "levels" | "levelMs" | "flightLevelMs" | "lateRegistration"> & Partial<Pick<TournamentOptions, "playerCount" | "flightStarters" | "flights">>, flight: number): TournamentOptions["lateRegistration"] {
  let late = o.lateRegistration;
  // A bigger flight draws more late entries, in proportion to its starters.
  const size = sizesOf(o)?.[flight];
  if (late && size !== undefined && o.playerCount) late = { ...late, joinChance: (late.joinChance * size) / o.playerCount };
  if (!late || !o.flightLevelMs?.[flight]) return late;
  const closeMs = levelStartMs(flightLevels(o, flight), levelNumberAt(o, late.closeMs));
  const r = closeMs / Math.max(1, late.closeMs);
  return { ...late, closeMs, rushFromMs: Math.round(late.rushFromMs * r), ...(late.nextDayFromMs !== undefined ? { nextDayFromMs: Math.round(late.nextDayFromMs * r) } : {}) };
}

/**
 * Lanes: the separate fields a split day is played in, each on its own clock.
 * On a split Day 1 a lane is a flight; on a split Day 2 (`day2Groups`) it is a
 * group of flights, and each table's `flight` holds its lane. Players and
 * arrivals keep their Day 1 flight: `laneOf` turns it into their lane.
 */
export const splitDay2 = (t: Pick<Tournament, "options" | "day">) => t.day === 2 && !!t.options.day2Groups && (t.options.flights ?? 1) > 1 && !t.options.bracket;

/** How many lanes today is split into (1 when it isn't split). */
export const laneCount = (t: Pick<Tournament, "options" | "day">) =>
  splitDay2(t) ? Math.max(...t.options.day2Groups!) + 1 : splitFlights(t) ? (t.options.flights ?? 1) : 1;

/** The lane a Day 1 flight plays in today. */
export const laneOf = (t: Pick<Tournament, "options" | "day">, flight: number) => (splitDay2(t) ? (t.options.day2Groups![flight] ?? 0) : flight);

/** The flights of a lane, as letters: "A" on Day 1, "ABC" for the Main Event's Day 2ABC. */
export function laneName(t: Pick<Tournament, "options" | "day">, lane: number): string {
  if (!splitDay2(t)) return flightLetter(lane);
  return t.options.day2Groups!.flatMap((g, f) => (g === lane ? [flightLetter(f)] : [])).join("");
}

/** A lane's level clock: its flight's own on a split Day 1, the event's on Day 2. */
export const laneLevels = (t: Pick<Tournament, "options" | "day">, lane: number): Levelled => (splitDay2(t) ? t.options : flightLevels(t.options, lane));

/** A lane's late registration (its flight's own on a split Day 1). */
export const laneLateReg = (t: Pick<Tournament, "options" | "day">, lane: number) => (splitDay2(t) ? t.options.lateRegistration : flightLateReg(t.options, lane));

/** When late registration closes in this lane (its own clock on a split day). */
const closeFor = (t: Pick<Tournament, "options" | "day">, lane: number) =>
  (splitFlights(t) ? laneLateReg(t, lane) : t.options.lateRegistration)?.closeMs ?? 0;

/** A lane's clock: its tables' furthest (each lane runs on its own clock on a split day). */
export function flightClock(t: Tournament, flight: number): number {
  if (!splitFlights(t)) return tournamentClock(t);
  let c = 0;
  for (const x of activeTables(t)) if (x.flight === flight && x.clockMs > c) c = x.clockMs;
  return c;
}

/**
 * Each flight's clock at the same moment as `clockMs` on `flight`'s clock
 * (flights on their own dates: `flightOffsetMs`). A plain number when the
 * flights share one clock.
 */
export function sameMoment(t: Tournament, flight: number, clockMs: number): number | number[] {
  const off = splitDay2(t) ? t.options.day2OffsetMs : t.options.flightOffsetMs;
  if (!splitFlights(t) || !off) return clockMs;
  // Day 1 clocks all start at 0; on Day 2 every lane starts where Day 1 ended, so the same offsets apply.
  return Array.from({ length: laneCount(t) }, (_, f) => Math.max(t.day === 1 ? 0 : t.dayStartMs, clockMs + (off[flight] ?? 0) - (off[f] ?? 0)));
}

/** The level clock a table runs on: its flight's on a split Day 1, else the event's. */
const levelClockOf = (t: Pick<Tournament, "options" | "day" | "bracket">, table: Pick<TableState, "flight" | "match">): Levelled => {
  const match = table.match !== undefined ? t.bracket?.matches[table.match] : undefined;
  if (match) return matchClock(t.options, match);
  return splitFlights(t) ? laneLevels(t, table.flight) : t.options;
};

const matchClocks = new WeakMap<BracketMatch, Levelled>();
/** A match's level clock: its round's ladder, from level 1 at the match's start. */
function matchClock(o: TournamentOptions, match: BracketMatch): Levelled {
  let c = matchClocks.get(match);
  if (!c) {
    const round = o.bracket!.rounds[match.round - 1]!;
    matchClocks.set(match, (c = { levels: round.levels, levelMs: round.levels[0]?.ms ?? o.levelMs, startMs: match.startMs ?? 0 }));
  }
  return c;
}

/** A table's level clock (its match's in a bracket, its flight's on a split Day 1, else the event's). */
export const tableLevels = (t: Tournament, tableId: number): Levelled => levelClockOf(t, t.tables[tableId]!);

/** Today is split into lanes: Day 1 into flights, or Day 2 into groups of flights (`day2Groups`). */
export const splitFlights = (t: Pick<Tournament, "options" | "day">): boolean => ((t.options.flights ?? 1) > 1 && t.day === 1 && !t.options.bracket) || splitDay2(t);

/** One round of a heads-up bracket, from `heads_up.csv`. */
export interface BracketRound {
  /** From 1. */
  readonly round: number;
  /** Players at the start of the round (128, 64, ... 2 for the final). */
  readonly players: number;
  /** The sheet's day the round is played on (Day 1 is split into flights). */
  readonly day: number;
  /** Every match of the round starts on this stack. */
  readonly startingStack: number;
  /** The round's own ladder, from its level 1. */
  readonly levels: readonly BlindLevel[];
}

/** One day of a bracket (Day 1A, Day 1B, Day 2, Day 3): who comes in, the rounds played, and its sections. */
export interface BracketStage {
  readonly index: number;
  readonly label: string;
  /** The sheet's day. */
  readonly day: number;
  /** The Day 1 flight this stage is (0 = 1A), or null for later days. */
  readonly flight: number | null;
  readonly rounds: readonly BracketRound[];
  /** Players drawn into the stage. */
  readonly entrants: number;
  /** Sections, each playing down to one survivor. */
  readonly sections: number;
  readonly sectionSize: number;
}

/** A match in the bracket: two players (null until known), its table once seated, and its winner once over. */
export interface BracketMatch {
  readonly stage: number;
  /** From 0. */
  readonly section: number;
  /** The event's round number (1 to 7). */
  readonly round: number;
  /** Its place among its section's matches of the round, from 0 (fed by slots 2k and 2k+1 of the round before). */
  readonly slot: number;
  readonly players: readonly (number | null)[];
  readonly table: number | null;
  readonly winner: number | null;
  /** When the match started and ended on the clock. */
  readonly startMs: number | null;
  readonly endMs: number | null;
}

export interface BracketState {
  /** The stage under way (index into `bracketStages`). */
  readonly stage: number;
  /** Each stage's draw (player ids in bracket order: sections are consecutive runs), or null until it is made. */
  readonly draws: readonly (readonly number[] | null)[];
  readonly matches: readonly BracketMatch[];
  /** The round each busted entry went out in. */
  readonly bustRound: Readonly<Record<number, number>>;
}

export interface TourPlayer {
  /** The entry's id: its index in `players`. */
  readonly id: number;
  /** Who is playing it: the index into `names` (and the game's profiles). One person can have several entries. */
  readonly person: number;
  /** Which of the person's entries this is, from 1. */
  readonly entry: number;
  /** The Day 1 flight the entry plays (0 = 1A). */
  readonly flight: number;
  /** The person's name, with "#2", "#3"... on re-entries. */
  readonly name: string;
  readonly stack: number;
  readonly isHero: boolean;
  /** Tag Team: who of the team is in the seat, and what each has done. */
  readonly team?: TeamSeat;
}

export interface TableState {
  readonly id: number;
  /** The Day 1 flight the table belongs to (0 = 1A); all tables are one field once the flights merge. */
  readonly flight: number;
  /** Player id in each chair, or null for an empty chair. */
  readonly chairs: readonly (number | null)[];
  /** Positions of the last hand dealt, as chairs; -1 before the table's first hand. */
  readonly buttonChair: number;
  readonly smallBlindChair: number;
  readonly bigBlindChair: number;
  /** The tournament's hand number of the hand in progress or just finished (unique across tables). */
  readonly handNumber: number;
  /** This table's own count of hands dealt: the "14" in hand "1.14". */
  readonly tableHands: number;
  /**
   * Mixed games: where in the rotation this table started. A table opened
   * once play is under way starts on the game the room is playing, not the
   * first. The table's next game is the rotation's at `rotationStart + tableHands`.
   */
  readonly rotationStart?: number;
  /**
   * Dealer's Choice: the game called for this orbit (an index into the
   * rotation), the hands still to come in it after the one dealt, and who
   * called it (player id and chair). The next call goes to the next player
   * on from that chair.
   */
  readonly pick?: { readonly game: number; readonly left: number; readonly hands: number; readonly chooser: number; readonly chooserChair: number };
  /** Tournament clock when the current hand was dealt. */
  readonly handStartMs: number;
  readonly clockMs: number;
  readonly levelIndex: number;
  readonly turnMs: readonly number[];
  readonly hand: Hand | null;
  /** Player id of each hand seat. */
  readonly seats: readonly number[];
  /** The chair of each hand seat when the hand was dealt (players may move or bust before the next). */
  readonly handChairs: readonly number[];
  /** Stacks at the start of the current hand, by hand seat. */
  readonly startStacks: readonly number[];
  readonly result: HandResult | null;
  readonly history: readonly HandLog[];
  /** Broken: its players have moved on and it deals no more. */
  readonly broken: boolean;
  /** The current hand is a hand-for-hand hand, started at this clock time; null otherwise. */
  readonly handForHandFrom: number | null;
  /** Hand-for-hand hands this table has played. */
  readonly handForHandHands: number;
  /** In a bracket: the match being played here (index into `bracket.matches`). */
  readonly match?: number;
}

export type TourEvent =
  | { readonly type: "move"; readonly player: number; readonly from: number; readonly to: number; readonly chair: number; readonly clockMs: number }
  | { readonly type: "break"; readonly table: number; readonly clockMs: number }
  | { readonly type: "finalTable"; readonly table: number; readonly clockMs: number }
  | { readonly type: "handForHand"; readonly on: boolean; readonly clockMs: number }
  | { readonly type: "money"; readonly clockMs: number }
  | { readonly type: "bust"; readonly player: number; readonly place: number; readonly table: number; readonly clockMs: number }
  /** A bounty paid for a knockout (dollars). */
  | { readonly type: "bounty"; readonly to: number; readonly from: number; readonly amount: number; readonly clockMs: number }
  | { readonly type: "register"; readonly player: number; readonly table: number; readonly chair: number; readonly clockMs: number; readonly entry: number }
  | { readonly type: "newTable"; readonly table: number; readonly clockMs: number }
  | { readonly type: "registrationClosed"; readonly entries: number; readonly clockMs: number }
  /** A bracket match is seated (`match`: index into `bracket.matches`). */
  | { readonly type: "match"; readonly match: number; readonly table: number; readonly clockMs: number }
  /** Tag Team: `person` tags in for their teammate at entry `player`. */
  | { readonly type: "tag"; readonly player: number; readonly person: number; readonly reason: TagReason; readonly table: number; readonly clockMs: number }
  /** A day is over: chips bagged, then everyone left redrawn over `tables` tables for day `day + 1`. */
  | {
      readonly type: "dayEnd";
      readonly day: number;
      readonly playersLeft: number;
      readonly tables: number;
      /** False when the next day carries on at the same single table (same seats, same button). */
      readonly redrawn: boolean;
      readonly clockMs: number;
    };

export interface Tournament {
  readonly options: TournamentOptions;
  readonly players: readonly TourPlayer[];
  readonly tables: readonly TableState[];
  /** Player ids in the order they busted, first out first. */
  readonly bustOrder: readonly number[];
  /** Hands dealt so far, across all tables. */
  readonly handsDealt: number;
  readonly handForHand: boolean;
  /** Players busted during the current hand-for-hand round, placed when the round ends. */
  readonly pendingBusts: readonly { readonly player: number; readonly startStack: number; readonly table: number }[];
  readonly events: readonly TourEvent[];
  /** Prizes by place for the field so far (projected while registration is open). */
  readonly payouts: readonly number[];
  /** Late entrants still to come: their player ids and arrival times. */
  readonly arrivals: readonly Arrival[];
  readonly registrationOpen: boolean;
  /**
   * The hand each busted player went out on, by player id. Kept apart from the
   * tables' histories, which big fields cap at a few hands per table.
   */
  readonly outHands: Readonly<Record<number, HandLog>>;
  /**
   * Every busted player's hand, as a label and the clock ("36.110", 4:37:37),
   * by player id: kept for everyone, even where `outHands` keeps only yours.
   * (Absent in saves from before it was kept.)
   */
  readonly outAt?: Readonly<Record<number, { readonly label: string; readonly clockMs: number }>>;
  /**
   * Hands, VPIP and PFR by person for the hands played in the background of a
   * live series, which keep no logs (see `HandCounts`). Hands with logs are
   * counted by the table's own trackers instead.
   */
  readonly awayCounts?: HandCounts;
  /** The day being played, from 1. */
  readonly day: number;
  /** Tournament clock when the current day started. */
  readonly dayStartMs: number;
  /** The hand that decided the tournament (the winner's last), once it is over. */
  readonly winningHand: HandLog | null;
  /** Bounty events: what's been won, and the mystery envelopes left. Absent otherwise (and in older saves). */
  readonly bounties?: BountyState;
  /** A heads-up bracket: its draws and matches. Absent otherwise. */
  readonly bracket?: BracketState;
  /** Dealer's Choice: the game you call when it's your turn (an index into the rotation). Unset: you call what a bot in your seat would. */
  readonly heroPick?: number;
}

/** An entry still to come: who, which of their entries, and when. Its player id is given when it is seated. */
export interface Arrival {
  readonly person: number;
  readonly entry: number;
  /** The Day 1 flight they enter. */
  readonly flight: number;
  readonly atMs: number;
}

/** An entry's name: the person's, with "#2" and up on re-entries. */
export const entryName = (name: string, entry: number) => (entry > 1 ? `${name} #${entry}` : name);

// ---------------------------------------------------------------- tag team

/** Tag Team: the partner of a team's own person. */
export const partnerOf = (o: Pick<TournamentOptions, "tagTeam">, person: number) => person + (o.tagTeam?.offset ?? 0);
/** Who is in an entry's seat: its own person, or (Tag Team) their partner. */
export function seatedPerson(t: Pick<Tournament, "players" | "options">, id: number): number {
  const p = t.players[id];
  if (!p) return id;
  return p.team?.playing === 1 ? partnerOf(t.options, p.person) : p.person;
}
const personName = (o: Pick<TournamentOptions, "names">, person: number) => o.names[person] ?? `Player ${person + 1}`;
/** The name of whoever is in an entry's seat. */
export const seatedName = (t: Pick<Tournament, "players" | "options">, id: number) => (t.players[id]?.team ? personName(t.options, seatedPerson(t, id)) : (t.players[id]?.name ?? ""));
/** A team's name, as the WSOP lists them: "Andy Chen / Jie Chen". */
export const teamName = (o: Pick<TournamentOptions, "names" | "tagTeam">, person: number) => `${personName(o, person)} / ${personName(o, partnerOf(o, person))}`;
/** A new entry's name and (Tag Team) seat. */
const entryIdentity = (o: TournamentOptions, person: number, entry: number, atMs: number) =>
  o.tagTeam ? { name: teamName(o, person), team: newTeamSeat(atMs) } : { name: entryName(personName(o, person), entry) };

/** The plan a team swaps by: yours is up to you (`manualPlan`); the others' from their two players. */
export function planOf(t: Pick<Tournament, "options">, person: number): TagPlan {
  const o = t.options;
  const member = (p: number) => o.tagTeam?.members?.[p] ?? AVERAGE_MEMBER;
  const partner = partnerOf(o, person);
  return person === o.heroId ? manualPlan(o.seed, member(partner)) : teamPlan(o.seed, person, member(person), member(partner));
}

/** Tag Team: asks to tag your partner in (or yourself back in) at your next hand. Asking again takes it back. */
export function requestTag(t: Tournament, id: number): Tournament {
  const p = t.players[id];
  if (!p?.team) return t;
  const players = t.players.slice();
  players[id] = { ...p, team: { ...p.team, request: !p.team.request } };
  return { ...t, players };
}

// ---------------------------------------------------------------- setup

function shuffled<T>(items: readonly T[], rng: () => number): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

function emptyTable(id: number, seats: number, flight = 0): TableState {
  return {
    id,
    flight,
    chairs: new Array<number | null>(seats).fill(null),
    buttonChair: -1,
    smallBlindChair: -1,
    bigBlindChair: -1,
    handNumber: 0,
    tableHands: 0,
    handStartMs: 0,
    clockMs: 0,
    levelIndex: 0,
    turnMs: [],
    hand: null,
    seats: [],
    handChairs: [],
    startStacks: [],
    result: null,
    history: [],
    broken: false,
    handForHandFrom: null,
    handForHandHands: 0,
  };
}

/** Seats players at random over as few tables as hold them, as evenly as possible. */
export function newTournament(options: TournamentOptions): Tournament {
  const { playerCount, seatsPerTable } = options;
  if (playerCount < 2) throw new Error("A tournament needs at least two players");
  if (seatsPerTable < 2) throw new Error("A table needs at least two seats");
  if (options.bracket) return newBracket(options);
  if (options.tagTeam && options.tagTeam.offset === undefined) options = { ...options, tagTeam: { ...options.tagTeam, offset: totalEntries(options) } };
  const flights = options.flights ?? 1;
  if (flights > 1 && dayPlans(options).length === 0) throw new Error("Starting flights need tournament days (days or dayLevels)");
  const rng = createRng(options.seed);
  // Starting players, flight by flight: your flight's come first, so you are player 0.
  const flightOf = (k: number) => (k + (options.heroFlight ?? 0)) % flights;
  // Registering late, you aren't among the starting players: the others keep their person numbers, with ids from 0.
  const heroLate = heroEntersLate(options);
  // Person numbers come in blocks, one per flight in that order, each its flight's size.
  const blockEnds: number[] = [];
  for (let k = 0, end = 0; k < flights; k++) blockEnds.push((end += startersOf(options, flightOf(k))));
  const flightOfPerson = (person: number) => flightOf(Math.max(0, blockEnds.findIndex((end) => person < end)));
  const starting = blockEnds[flights - 1]!;
  const players: TourPlayer[] = Array.from({ length: starting }, (_, person) => person)
    .filter((person) => !((heroLate || options.heroAbsent) && person === options.heroId))
    .map((person, id) => ({
      id,
      person,
      entry: 1,
      flight: flightOfPerson(person),
      ...entryIdentity(options, person, 1, 0),
      stack: options.startingStack,
      isHero: person === options.heroId,
    }));
  const tables: TableState[] = [];
  for (let f = 0; f < flights; f++) {
    const field = players.filter((p) => p.flight === f).map((p) => p.id);
    const tableCount = Math.ceil(field.length / seatsPerTable);
    const order = shuffled(field, rng);
    for (let k = 0; k < tableCount; k++) {
      const mine = order.filter((_, i) => i % tableCount === k);
      const chairs = new Array<number | null>(seatsPerTable).fill(null);
      // Short tables leave their empty chairs spread out, at random.
      shuffled(Array.from({ length: seatsPerTable }, (_, c) => c), rng)
        .slice(0, mine.length)
        .forEach((chair, i) => (chairs[chair] = mine[i]!));
      tables.push({ ...emptyTable(tables.length, seatsPerTable, f), chairs });
    }
  }
  // Late entrants for every flight, numbered after the starting players, in order of arrival.
  let arrivals: Arrival[] = flightPlans(options)
    .flatMap((plan, f) => plan.map((atMs) => ({ flight: f, atMs })))
    .sort((a, b) => a.atMs - b.atMs || a.flight - b.flight)
    .map((a, i) => ({ person: starting + i, entry: 1, flight: a.flight, atMs: a.atMs }));
  if (heroLate && !options.heroAbsent) arrivals = withArrival(arrivals, { person: options.heroId!, entry: 1, flight: flightOfPerson(options.heroId!), atMs: options.heroEntryMs! });
  return {
    options,
    players,
    tables,
    bustOrder: [],
    handsDealt: 0,
    handForHand: false,
    pendingBusts: [],
    events: [],
    payouts: options.payouts ?? payoutsFor(players.length, options.buyIn, options),
    arrivals,
    registrationOpen: options.lateRegistration !== undefined,
    outHands: {},
    day: 1,
    dayStartMs: 0,
    winningHand: null,
    ...(options.bounty ? { bounties: { won: {}, log: [] } } : {}),
  };
}

/** Whether you register late (a time after the start, while late registration is open). */
export const heroEntersLate = (o: Pick<TournamentOptions, "heroId" | "heroEntryMs" | "lateRegistration">) =>
  o.heroId !== null && o.lateRegistration !== undefined && (o.heroEntryMs ?? 0) > 0 && o.heroEntryMs! < o.lateRegistration.closeMs;

// ---------------------------------------------------------------- queries

// Cached per tables array / per table: both are never changed in place, and big fields ask for these every hand.
const activeCache = new WeakMap<readonly TableState[], TableState[]>();
export const activeTables = (t: Tournament): readonly TableState[] => {
  let live = activeCache.get(t.tables);
  if (!live) activeCache.set(t.tables, (live = t.tables.filter((table) => !table.broken)));
  return live;
};
const occupiedCache = new WeakMap<TableState, number>();
const occupied = (table: TableState) => {
  let n = occupiedCache.get(table);
  if (n === undefined) occupiedCache.set(table, (n = table.chairs.filter((c): c is number => c !== null).length));
  return n;
};
/** Players still in: everyone not yet out (busted players are placed, or waiting on a hand-for-hand round). */
export const playersLeft = (t: Tournament) => t.players.length - t.bustOrder.length - t.pendingBusts.length;
/** One player has every chip (a Quick Game never ends: lost stacks are bought back every hand). */
export const isTournamentOver = (t: Tournament) => !t.options.cashGame && playersLeft(t) < 2 && t.pendingBusts.length === 0 && !t.registrationOpen;
const idle = (table: TableState) => !table.hand || table.result !== null;

/** How one day (not the last) ends: after some levels, at some number of players left, or whichever comes first. */
export interface DayPlan {
  readonly levels?: number;
  readonly playersLeft?: number;
}

/** The event's day plans (`days`, or `dayLevels` as levels-only days); empty for a one-day event. */
export const dayPlans = (o: Pick<TournamentOptions, "days" | "dayLevels">): readonly DayPlan[] =>
  o.days ?? (o.dayLevels ?? []).map((levels) => ({ levels }));

/** Whether the event is played over more than one day. */
export const hasDays = (o: Pick<TournamentOptions, "days" | "dayLevels">) => dayPlans(o).length > 0;

/**
 * Days from the event sheet: "10,10,F5,Winner" (also "/" or ";" between days).
 * A number is that many levels; "F5" plays down to 5 players; "5|F9" is
 * whichever comes first; "Winner" (or "W") plays to the end and must be last.
 * The number of days is the number of entries.
 */
export function parseDays(text: string): DayPlan[] {
  const parts = text.replace(/[()\s]/g, "").split(/[,/;]/).filter((p) => p !== "");
  if (parts.length === 0) throw new Error("No days given");
  const plans: DayPlan[] = [];
  parts.forEach((part, i) => {
    const last = i === parts.length - 1;
    if (/^w(inner)?$/i.test(part)) {
      if (!last) throw new Error(`"${part}" must be the last day`);
      return;
    }
    if (last) throw new Error(`The last day must be "Winner" (got "${part}")`);
    const plan: { levels?: number; playersLeft?: number } = {};
    for (const bit of part.split("|")) {
      const players = /^f(\d+)$/i.exec(bit);
      if (players) plan.playersLeft = Number(players[1]);
      else if (/^\d+$/.test(bit)) plan.levels = Number(bit);
      else throw new Error(`Can't read day "${part}"`);
    }
    plans.push(plan);
  });
  return plans;
}

const todaysPlan = (t: Pick<Tournament, "options" | "day">): DayPlan | undefined => dayPlans(t.options)[t.day - 1];

/**
 * Tournament clock when the current day ends by levels (Infinity if it ends
 * some other way, or on the last day). Counted from the level the day started
 * in, so a day that resumes partway through a level counts that one first.
 */
export function dayEndMs(t: Pick<Tournament, "options" | "day" | "dayStartMs">): number {
  const levels = todaysPlan(t)?.levels;
  if (levels === undefined) return Infinity;
  return levelStartMs(t.options, levelNumberAt(t.options, t.dayStartMs) + levels);
}

/**
 * Where each day ends, for the structure: days already over at the level they
 * really ended (the day's last hands run a few minutes into the next level, so
 * it's the level boundary nearest the end), the rest as planned, counted on
 * from where today started. `afterLevel` is the last level of the day (from
 * 1); `players`, a day that ends at that many players left. A day that ends
 * only on players leaves later days' levels unknown (no `afterLevel`).
 */
export function dayEndsPlan(t: Pick<Tournament, "options" | "day" | "dayStartMs" | "events">): { day: number; afterLevel?: number; players?: number; done: boolean }[] {
  const plans = dayPlans(t.options);
  const out: { day: number; afterLevel?: number; players?: number; done: boolean }[] = [];
  const o = t.options;
  for (const e of t.events) {
    if (e.type !== "dayEnd") continue;
    // The level boundary nearest the end of the day: that level was the day's last.
    const n = levelNumberAt(o, e.clockMs);
    const before = levelStartMs(o, n);
    const after = levelStartMs(o, n + 1);
    const last = e.clockMs - before <= after - e.clockMs ? n : n + 1;
    out.push({ day: e.day, afterLevel: last, done: true });
  }
  // Today and the days still to come.
  let start: number | null = levelNumberAt(o, t.dayStartMs); // the level today started in (from 0)
  for (let d = t.day; d <= plans.length; d++) {
    if (out.some((x) => x.day === d)) continue;
    const plan = plans[d - 1]!;
    const afterLevel: number | undefined = start !== null && plan.levels !== undefined ? start + plan.levels : undefined;
    out.push({ day: d, afterLevel, players: plan.playersLeft, done: false });
    // The next day starts in the level after (unknown if this day ends on players only).
    start = afterLevel !== undefined && plan.playersLeft === undefined ? afterLevel : null;
  }
  return out;
}

/** When the day ends at this table: on a split Day 1, after the day's levels on its flight's own clock. */
export function dayEndFor(t: Pick<Tournament, "options" | "day" | "dayStartMs">, table: Pick<TableState, "flight">): number {
  if (!splitFlights(t)) return dayEndMs(t);
  const levels = todaysPlan(t)?.levels;
  if (levels === undefined) return Infinity;
  const lc = laneLevels(t, table.flight);
  return levelStartMs(lc, levelNumberAt(lc, t.dayStartMs) + levels);
}

/** The day ends when this many players are left (undefined if it doesn't end that way). */
export const dayEndPlayers = (t: Pick<Tournament, "options" | "day">) => todaysPlan(t)?.playersLeft;

/** The day's player target has been reached: no more hands today. */
const dayDoneByPlayers = (t: Tournament) => {
  const target = dayEndPlayers(t);
  return target !== undefined && playersLeft(t) <= target;
};

/** The table a player sits at, or null once they are out. */
export function tableOf(t: Tournament, player: number): number | null {
  const at = seatIndex(t)[player];
  return at === undefined || at < 0 ? null : at;
}

/** Player id -> table id (-1 out), built once per tables array (they never change in place). */
const seatIndexes = new WeakMap<readonly TableState[], Int32Array>();
function seatIndex(t: Tournament): Int32Array {
  let index = seatIndexes.get(t.tables);
  if (!index) {
    // Only open tables: broken ones are empty, and late in a big event they are nearly all of them.
    index = new Int32Array(t.players.length).fill(-1);
    for (const table of activeTables(t)) for (const c of table.chairs) if (c !== null) index[c] = table.id;
    seatIndexes.set(t.tables, index);
  }
  return index;
}

/** Finishing place (1 = winner), or null while still playing. */
export function placeIn(t: Tournament, player: number): number | null {
  const i = t.bustOrder.indexOf(player);
  if (i >= 0) return t.players.length - i;
  return isTournamentOver(t) && t.players[player]!.stack > 0 ? 1 : null;
}

export const prizeIn = (t: Tournament, place: number) => t.payouts[place - 1] ?? 0;

/** The latest clock across the tables still playing. */
export const tournamentClock = (t: Tournament) => Math.max(0, ...activeTables(t).map((table) => table.clockMs));

/** A player's chips, counting chips already bet in a hand in progress as still theirs. */
export function liveStack(t: Tournament, player: number): number {
  const id = tableOf(t, player);
  if (id === null) return t.players[player]!.stack;
  const table = t.tables[id]!;
  const handSeat = table.seats.indexOf(player);
  if (table.hand && !table.result && handSeat >= 0) {
    const state = table.hand.betting.players[handSeat]!;
    return state.stack + state.totalCommitted;
  }
  return t.players[player]!.stack;
}

/** The player to act at a table, by player id, or null. */
export function playerToAct(t: Tournament, tableId: number): number | null {
  const table = t.tables[tableId]!;
  if (!table.hand || table.result) return null;
  const seat = table.hand.betting.toAct;
  return seat === null ? null : table.seats[seat]!;
}

/** What a player knows about the tournament: the field, the money, and where they stand. */
export function tourInfo(t: Tournament, player: number): TournamentInfo {
  if (t.bracket) return bracketInfo(t, player);
  // Chips are never created or lost, so the chips in play are every entry's starting stack.
  const chipsInPlay = t.players.length * t.options.startingStack;
  const left = playersLeft(t);
  const payouts = t.payouts;
  const table = tableOf(t, player);
  return {
    playersLeft: left,
    placesPaid: payouts.length,
    averageStack: Math.round(chipsInPlay / Math.max(1, left)),
    nextPayJump: (payouts[left - 2] ?? 0) - (payouts[left - 1] ?? 0),
    chipsInPlay,
    level: (table === null ? 0 : t.tables[table]!.levelIndex) + 1,
    // The prize list only once the whole field is at one table: ICM works from every
    // stack, and with tables still elsewhere the stacks in view aren't the field.
    ...(left <= t.options.seatsPerTable ? { payouts } : {}),
    reEntryLeftMs: reEntryLeft(t, player, table),
    reEntryChance: reEntryChanceOf(t, t.players[player]!.person, table === null ? tournamentClock(t) : t.tables[table]!.clockMs),
    bountyChips: bountyChips(t, chipsInPlay, left),
  };
}

/**
 * What one more knockout is worth in chips: its dollars at the rate the prize
 * money still to be won buys the chips in play. 0 without bounties.
 */
function bountyChips(t: Tournament, chipsInPlay: number, left: number): number {
  const dollars = bountyValue(t.options.bounty, t.bounties);
  if (dollars <= 0) return 0;
  let prizes = 0;
  for (let i = 0; i < Math.min(left, t.payouts.length); i++) prizes += t.payouts[i]!;
  return prizes > 0 ? Math.round((dollars * chipsInPlay) / prizes) : 0;
}

/** The chance a person buys in again if they bust at this clock time (0 if they can't, or for you). */
export function reEntryChanceOf(t: Tournament, person: number, clockMs: number): number {
  const re = t.options.reEntry;
  if (!re) return 0;
  if (re.chance) return re.chance[person] ?? 0;
  const skills = re.skills?.[person];
  if (!skills) return 0;
  const o = t.options;
  const bigBlind = o.levels[levelIndexAt(o, clockMs)]!.bigBlind;
  return reEntryChance(skills, { buyInDollars: o.buyInDollars ?? 1500, freshBigBlinds: o.startingStack / bigBlind, entriesUsed: entriesOf(t, person) });
}

/** Time left to re-enter if this player busted now, or undefined if they couldn't. */
function reEntryLeft(t: Tournament, player: number, table: number | null): number | undefined {
  const re = t.options.reEntry;
  if (!re || !t.registrationOpen) return undefined;
  if (entriesOf(t, t.players[player]!.person) - 1 >= re.maxReEntries) return undefined;
  const now = table === null ? tournamentClock(t) : t.tables[table]!.clockMs;
  const left = closeFor(t, laneOf(t, t.players[player]!.flight)) - now;
  return left > 0 ? left : undefined;
}

/** The stacks the ICM sees: every player still in, live. */
export function icmStacks(t: Tournament): { ids: number[]; stacks: number[] } {
  const ids = t.players.filter((p) => tableOf(t, p.id) !== null).map((p) => p.id);
  return { ids, stacks: ids.map((id) => liveStack(t, id)) };
}

/** A table's current hand as "table.hand", e.g. "1.14". */
export const handLabel = (table: Pick<TableState, "id" | "tableHands">) => `${table.id + 1}.${table.tableHands}`;

/** A tournament clock time as h:mm:ss. */
export function clockText(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

// ---------------------------------------------------------------- dealing

const nextOccupied = (chairs: readonly (number | null)[], from: number) => {
  for (let k = 1; k <= chairs.length; k++) {
    const c = (from + k) % chairs.length;
    if (chairs[c] !== null) return c;
  }
  return -1;
};

/**
 * The dealer's part of the hand just played: the event's pace, or in a mixed
 * event that hand's game's (a stud hand pitches more cards than a Hold'em hand).
 */
const handOverheadOf = (o: TournamentOptions, dealt: number, table?: Pick<TableState, "tableHands" | "rotationStart" | "pick">) => {
  const mix = table && o.rotation?.length ? handGameAt(o, table) : null;
  if (!mix) return o.handOverheadMs + o.overheadPerPlayerMs * dealt;
  const pace = paceOf(mix.game, mix.limit, mix.doubleBoard);
  return pace.handOverheadMs + pace.overheadPerPlayerMs * dealt;
};

/**
 * Whether a table may deal now. It must be between hands; while a table
 * break or the final-table redraw is waiting for other tables to finish their
 * hands it holds; hand-for-hand it waits until every table has finished the
 * round. Call `prepare` first so moves and breaks are done.
 */
export function canDeal(t: Tournament, tableId: number): boolean {
  const table = t.tables[tableId]!;
  if (table.broken || !idle(table) || isTournamentOver(t)) return false;
  // A bracket match deals while both players are in it.
  if (t.bracket) return table.match !== undefined && occupied(table) === 2;
  // The day is over at this table: it waits for the others, then the bag and redraw.
  // Hand-for-hand, a table still to play a round that has started plays it first.
  const finishingRound = t.handForHand && table.handForHandHands < Math.max(...playingTables(t).map((x) => x.handForHandHands));
  // (Down to the day's players partway through a hand-for-hand round, the round is still finished: its busts are
  // placed together only once every table has played it, and the day can't end before they are.)
  if ((table.clockMs >= dayEndFor(t, table) || dayDoneByPlayers(t)) && !finishingRound) return false;
  if (occupied(table) < 2 && activeTables(t).length === 1) return false;
  if (needsBreak(t, groupOf(t, table))) return false;
  if (occupied(table) < 2) return false;
  if (t.handForHand) {
    const tables = activeTables(t);
    if (!tables.every(idle)) return false;
    // Only tables that can play count (a heads-up table down to one player waits for a break).
    const fewest = Math.min(...tables.filter((x) => occupied(x) >= 2).map((x) => x.handForHandHands));
    if (table.handForHandHands > fewest) return false;
    if (handForHandDayOver(t)) return false;
  }
  return true;
}

/** The open tables that can play a hand (two or more players). */
const playingTables = (t: Tournament) => activeTables(t).filter((x) => occupied(x) >= 2);

/**
 * Hand-for-hand, the clock a round starts at: every table deals it together,
 * when the last of the tables still to play it is ready.
 */
function handForHandStart(t: Tournament, table: TableState): number {
  return Math.max(table.clockMs, ...playingTables(t).filter((x) => x.handForHandHands === table.handForHandHands).map((x) => x.clockMs));
}

/**
 * Hand-for-hand, between rounds, once the next round would start at or after
 * the end of the day: no round starts, and the day ends (busts of the last
 * round are placed first). Without this a table that stopped for the night
 * could hold up a round the others had started, and the day never ended.
 */
function handForHandDayOver(t: Tournament): boolean {
  if (!t.handForHand) return false;
  const live = playingTables(t);
  if (live.length === 0) return false;
  const counts = live.map((x) => x.handForHandHands);
  if (Math.min(...counts) !== Math.max(...counts)) return false;
  return live.some((x) => x.clockMs >= dayEndFor(t, x));
}

/** Which group of tables a table plays in: its flight on a split Day 1, else everyone (-1). */
const groupOf = (t: Tournament, table: TableState) => (splitFlights(t) ? table.flight : -1);
/** The open tables of a group (-1: all). */
const groupTables = (t: Tournament, group: number) => (group < 0 ? activeTables(t) : activeTables(t).filter((x) => x.flight === group));
/** The groups tables are balanced and broken within: each flight on a split Day 1, else the whole field. */
const groups = (t: Tournament) => (splitFlights(t) ? Array.from({ length: laneCount(t) }, (_, f) => f) : [-1]);

/** True when a group's players fit on one table fewer and a table must break. */
function needsBreak(t: Tournament, group = -1): boolean {
  const tables = groupTables(t, group);
  if (tables.length < 2) return false;
  let left = 0;
  for (const x of tables) left += occupied(x);
  return tables.length > 1 && left <= (tables.length - 1) * t.options.seatsPerTable;
}

/** Deals the next hand at a table. Throws unless `canDeal`. */
export function dealAt(t: Tournament, tableId: number): Tournament {
  if (!canDeal(t, tableId)) throw new Error(`Table ${tableId + 1} cannot deal now`);
  const o = t.options;
  const table = t.tables[tableId]!;
  const chairs = table.chairs;
  const count = occupied(table);
  let button: number;
  let small: number;
  let big: number;
  if (table.bigBlindChair < 0 || chairs[table.buttonChair] === undefined) {
    // A new table (or the final table): the button is drawn.
    const rng = createRng((o.seed ^ (t.handsDealt * 2654435761) ^ (tableId * 40503)) >>> 0);
    const filled = chairs.flatMap((c, i) => (c !== null ? [i] : []));
    button = filled[Math.floor(rng() * filled.length)]!;
    small = count === 2 ? button : nextOccupied(chairs, button);
    big = nextOccupied(chairs, small);
  } else if (count === 2) {
    // Heads-up the button moves to the other player and posts the small blind.
    button = nextOccupied(chairs, table.buttonChair);
    small = button;
    big = nextOccupied(chairs, button);
  } else {
    // Dead button: the big blind moves on one player; the small blind and button follow it round by chair.
    big = nextOccupied(chairs, table.bigBlindChair);
    small = table.bigBlindChair;
    button = table.smallBlindChair;
    // After a heads-up spell or a redraw the old chairs may not line up: fall back to a live order.
    if (small === big || button === big || small < 0 || button < 0) {
      button = nextOccupied(chairs, table.buttonChair);
      small = nextOccupied(chairs, button);
      big = nextOccupied(chairs, small);
    }
  }

  // Hand seats: everyone seated, in chair order starting just after the button chair.
  // TDA / WSOP: a player who has just sat down (moved, or a new entry) is dealt in
  // anywhere except between the small blind and the button. With a dead button
  // that gap can hold a chair that was empty last hand; its player waits a hand.
  // (Never down to two players that way: heads-up everyone is dealt in.)
  const seatOrder = (skipGap: boolean) => {
    const out: number[] = [];
    let inGap = skipGap;
    for (let k = 1; k <= chairs.length; k++) {
      const c = (button + k) % chairs.length;
      if (c === small || c === big) inGap = false;
      if (chairs[c] !== null && !inGap) out.push(c);
    }
    return out;
  };
  const withGap = count > 2 && small !== button ? seatOrder(true) : null;
  const order = withGap && withGap.length > 2 ? withGap : seatOrder(false);
  const seats = order.map((c) => chairs[c]!);
  const deadSmall = count > 2 && chairs[small] === null;
  // The engine's button is the seat just before the first blind to post.
  const firstBlind = deadSmall ? big : small;
  const engineButton = count === 2 ? order.indexOf(button) : (order.indexOf(firstBlind) - 1 + order.length) % order.length;

  const handNumber = t.handsDealt + 1;
  const handForHandFrom = t.handForHand ? handForHandStart(t, table) : null;
  const clockMs = handForHandFrom ?? (table.handNumber > 0 ? table.clockMs + handOverheadOf(o, table.seats.length, table) : table.clockMs);
  const levelClock = levelClockOf(t, table);
  const levelIndex = levelIndexAt(levelClock, clockMs);
  // Mixed games: this hand's game, its betting and its row of the level's amounts.
  // Dealer's Choice: the orbit's game, or a new call when the orbit is over.
  const pick = o.dealersChoice && o.rotation?.length ? pickFor(t, table, button, order, levelClock.levels[levelIndex]!) : undefined;
  const mix = pick ? normalizeRotation(o.rotation!, o)[pick.game]! : rotationGameAt(o, rotationIndex(table));
  const blinds = mix ? blindsFor(levelClock.levels[levelIndex]!, kindOf(mix), mix.potLimit) : levelClock.levels[levelIndex]!;
  // Tag Team: between hands each team at the table may tag; then the hand and its blinds go to whoever is in.
  if (o.tagTeam) t = tagAtTable(t, table, order, { button, small, big, previousBig: table.bigBlindChair }, clockMs, blinds.bigBlind);
  // Quick Game: everyone starts the hand on the same stack again, whatever the last hand did.
  if (o.cashGame) {
    const players = t.players.slice();
    const reset = o.cashGame.bigBlinds * blinds.bigBlind;
    for (const id of seats) players[id] = { ...players[id]!, stack: reset };
    t = { ...t, players };
  }
  const hand = dealHand({
    stacks: seats.map((id) => t.players[id]!.stack),
    button: engineButton,
    smallBlind: blinds.smallBlind,
    bigBlind: blinds.bigBlind,
    ante: blinds.ante,
    anteType: "bigBlind",
    deadSmallBlind: deadSmall,
    ...gameSetup(mix ? { game: mix.game, limit: mix.limit, potLimit: mix.potLimit, doubleBoard: mix.doubleBoard } : o),
    seed: (o.seed + handNumber * 7919) >>> 0,
  });
  // Stud has no button: through a stud game the button stays where the next flop game will use it (TDA), so
  // stud hands deal from it but don't move it on. The first flop hand after deals from where it would have.
  const frozen = !!mix && isStud(mix.game) && table.bigBlindChair >= 0;
  const dealt: TableState = {
    ...table,
    buttonChair: frozen ? table.buttonChair : button,
    smallBlindChair: frozen ? table.smallBlindChair : small,
    bigBlindChair: frozen ? table.bigBlindChair : big,
    handNumber,
    tableHands: table.tableHands + 1,
    ...(pick ? { pick } : {}),
    handStartMs: clockMs,
    clockMs,
    levelIndex,
    turnMs: [],
    hand,
    seats,
    handChairs: order,
    startStacks: seats.map((id) => t.players[id]!.stack),
    result: null,
    handForHandFrom,
  };
  return settleTable({ ...t, handsDealt: handNumber }, dealt);
}

/** Where the next hand at this table is in a mixed event's rotation. */
export const rotationIndex = (table: Pick<TableState, "tableHands" | "rotationStart">) => (table.rotationStart ?? 0) + table.tableHands;

/** The game the next hand at this table deals (a mixed event's rotation moves on every `rotationHands` hands). */
export function gameAt(o: Pick<TournamentOptions, "game" | "rotation" | "rotationHands" | "seatsPerTable" | "limit" | "potLimit" | "dealersChoice">, table: Pick<TableState, "tableHands" | "rotationStart" | "pick">): GameKind | undefined {
  if (o.dealersChoice) return table.pick && table.pick.left > 0 ? normalizeRotation(o.rotation ?? [], o)[table.pick.game]?.game ?? o.game : o.game;
  return rotationGameAt(o, rotationIndex(table))?.game ?? o.game;
}

/** The game of the hand in progress (or just finished) at this table, with its betting: a mixed event's, else the event's own. */
export function handGameAt(o: TournamentOptions, table: Pick<TableState, "tableHands" | "rotationStart" | "pick">): RotationGame | null {
  if (o.dealersChoice) return table.pick ? normalizeRotation(o.rotation ?? [], o)[table.pick.game] ?? null : null;
  return rotationGameAt(o, rotationIndex(table) - 1);
}

/**
 * Dealer's Choice, as a hand is dealt: the orbit goes on, or (at a table's
 * first hand, or once the orbit is over) the next player calls a game for
 * the next orbit, a hand for each player dealt in. The call passes a seat to
 * the left each orbit, whatever the button does (Stud doesn't move it). The
 * first call at a table is the button's.
 */
function pickFor(t: Tournament, table: TableState, button: number, order: readonly number[], level: BlindLevel): NonNullable<TableState["pick"]> {
  const now = table.pick;
  if (now && now.left > 0) return { ...now, left: now.left - 1 };
  // A dead button (an empty chair) passes the first call to the next player on.
  const chooserChair = now || table.chairs[button] === null ? nextOccupied(table.chairs, now ? now.chooserChair : button) : button;
  const chooser = table.chairs[chooserChair]!;
  const o = t.options;
  const games = normalizeRotation(o.rotation!, o);
  const bigBlind = Math.max(1, blindsFor(level, "nl").bigBlind);
  const others = order.map((c) => table.chairs[c]!).filter((id) => id !== chooser);
  const spot = choiceSpot(t, chooser, others, bigBlind);
  const prefsOf = (id: number) => o.dealersChoice?.prefs?.[t.players[id]!.person] ?? null;
  const hero = t.players[chooser]!.isHero;
  const game = hero && t.heroPick !== undefined && t.heroPick < games.length ? t.heroPick : chooseGame(games, prefsOf(chooser), others.map(prefsOf), spot);
  return { game, left: Math.max(0, order.length - 1), hands: Math.max(1, order.length), chooser, chooserChair };
}

/** Where a caller stands: their stack and the others' in big blinds (the level's no-limit one), players dealt in, the bubble. */
function choiceSpot(t: Tournament, chooser: number, others: readonly number[], bigBlind: number): ChoiceSpot {
  const bb = (id: number) => t.players[id]!.stack / bigBlind;
  return {
    stackBb: bb(chooser),
    othersAvgBb: others.length ? others.reduce((s, id) => s + bb(id), 0) / others.length : 0,
    othersMaxBb: others.length ? Math.max(...others.map(bb)) : 0,
    players: others.length + 1,
    bubble: t.handForHand || nearBubble(t),
  };
}

/**
 * The game Auto would call for `chooser` at this table as things stand (the
 * players with chips now, the level's no-limit big blind): what the Your Call
 * pop-up recommends.
 */
export function autoCall(t: Tournament, table: TableState, chooser: number, level: BlindLevel): number {
  const o = t.options;
  const games = normalizeRotation(o.rotation ?? [], o);
  const others = table.chairs.filter((id): id is number => id !== null && id !== chooser && t.players[id]!.stack > 0);
  const spot = choiceSpot(t, chooser, others, Math.max(1, blindsFor(level, "nl").bigBlind));
  const prefsOf = (id: number) => o.dealersChoice?.prefs?.[t.players[id]!.person] ?? null;
  return chooseGame(games, prefsOf(chooser), others.map(prefsOf), spot);
}

/** Near the money: the players left are within a fifth of the places paid (and not yet in them). */
function nearBubble(t: Tournament): boolean {
  const left = playersLeft(t);
  const paid = t.payouts.length;
  return paid > 0 && left > paid && left <= Math.ceil(paid * 1.2) && !t.registrationOpen;
}

/** Who calls the game after the orbit at this table: the next player on from this orbit's caller (null before the first call). */
export function nextChooser(table: Pick<TableState, "pick" | "chairs">): number | null {
  if (!table.pick) return null;
  const c = nextOccupied(table.chairs, table.pick.chooserChair);
  return c < 0 ? null : table.chairs[c]!;
}

/** A table opened once play is under way joins the rotation where the room is (the first open table's next game). */
function roomRotation(tables: readonly TableState[]): Pick<TableState, "rotationStart"> {
  const room = tables.find((x) => !x.broken && x.tableHands > 0);
  return room ? { rotationStart: rotationIndex(room) } : {};
}

/** Tag Team, as a hand is dealt: each team at the table tags if it wants to, then hands and blinds go to whoever is in. */
function tagAtTable(t: Tournament, table: TableState, order: readonly number[], at: { button: number; small: number; big: number; previousBig: number }, clockMs: number, bigBlind: number): Tournament {
  const players = t.players.slice();
  const events: TourEvent[] = [];
  const close = t.registrationOpen ? closeFor(t, laneOf(t, table.flight)) : -Infinity;
  const levelMs = levelClockOf(t, table).levelMs;
  const left = playersLeft(t);
  const paid = t.payouts.length;
  const bigMoment = activeTables(t).length === 1 || (!t.registrationOpen && left > paid && left <= Math.ceil(paid * 1.12) + 1);
  const dayLeftMs = dayEndFor(t, table) - clockMs;
  for (const chair of order) {
    const id = table.chairs[chair];
    if (id === null || id === undefined) continue;
    const p = players[id]!;
    if (!p.team) continue;
    let seat = p.team;
    const reason = tagNow(planOf(t, p.person), seat, {
      clockMs,
      dayStartMs: t.dayStartMs,
      closeMs: close,
      levelMs,
      stackBb: p.stack / Math.max(1, bigBlind),
      blindsJustPassed: at.previousBig === chair,
      bigMoment,
      dayLeftMs,
    });
    if (reason) {
      seat = tagged(seat, clockMs, reason);
      events.push({ type: "tag", player: id, person: seat.playing === 1 ? partnerOf(t.options, p.person) : p.person, reason, table: table.id, clockMs });
    }
    players[id] = { ...p, team: dealtTo(seat, chair === at.small && at.small !== at.button, chair === at.big) };
  }
  return { ...t, players, events: events.length ? [...t.events, ...events] : t.events };
}

/** Applies the action of the player to act at a table, which took `elapsedMs` of tournament time. */
export function actAt(t: Tournament, tableId: number, action: Action, elapsedMs = 0): Tournament {
  const table = t.tables[tableId]!;
  if (!table.hand || table.result) throw new Error(`No hand in progress at table ${tableId + 1}`);
  // Hand-for-hand the clock is fixed per hand, so actions don't move it.
  const clockMs = table.handForHandFrom !== null ? table.clockMs : table.clockMs + elapsedMs;
  return settleTable(t, { ...table, clockMs, turnMs: [...table.turnMs, elapsedMs], hand: actInHand(table.hand, action) });
}

const withTable = (t: Tournament, table: TableState): Tournament => {
  const tables = t.tables.slice();
  tables[table.id] = table;
  return { ...t, tables };
};

const heroIn = (log: HandLog) => log.players.some((p) => p.isHero);
/**
 * A table's history with a new hand added. With a limit, only the last
 * `limit` hands without you are kept; hands you were dealt in are always kept,
 * so your own hands stay in the feed and the hand viewer.
 */
function keepHistory(history: readonly HandLog[], log: HandLog, limit: number | undefined): readonly HandLog[] {
  const all = [...history, log];
  if (limit === undefined) return all;
  let others = 0;
  for (const h of all) if (!heroIn(h)) others++;
  if (others <= limit) return all;
  const drop = all.findIndex((h) => !heroIn(h));
  return all.filter((_, i) => i !== drop);
}

/**
 * Plays the rest of a table's hand in one go, for tables nobody is watching:
 * the tournament is not rebuilt for every action, only once when the hand ends.
 * Stops early (hand still in progress) if `decide` returns null.
 */
export function playHandAt(t: Tournament, tableId: number, decide: Decider): Tournament | null {
  const start = t.tables[tableId]!;
  if (!start.hand || start.result) return null;
  const tables = t.tables.slice();
  const view: Tournament = { ...t, tables };
  let table = start;
  let acted = false;
  while (!isHandOver(table.hand!)) {
    const legal = legalActions(table.hand!.betting);
    if (!legal) break;
    const decided = decide(view, tableId, legal);
    if (!decided) break;
    const clockMs = table.handForHandFrom !== null ? table.clockMs : table.clockMs + decided.ms;
    table = { ...table, clockMs, turnMs: [...table.turnMs, decided.ms], hand: actInHand(table.hand!, decided.action) };
    tables[tableId] = table;
    acted = true;
  }
  if (!acted && !isHandOver(table.hand!)) return null;
  return settleTable(t, table);
}

/** Hears every finished hand's log as it is made (the background worker collects them for the stats). */
export const handLogSink: { current: ((log: HandLog) => void) | null } = { current: null };

/** Pays out a finished hand, records busts, then balances and breaks tables. */
function settleTable(t: Tournament, table: TableState): Tournament {
  const hand = table.hand!;
  if (!isHandOver(hand)) return withTable(t, { ...table, result: null });
  const result = finishHand(hand);
  const players = t.players.slice();
  table.seats.forEach((id, i) => (players[id] = { ...players[id]!, stack: result.finalStacks[i]! }));
  // Busted players leave their chairs. Several in one hand: the smaller starting stack finishes lower.
  // In a Quick Game nobody busts: a player who lost it all buys back in before the next hand.
  const busted = table.seats
    .map((id, i) => ({ player: id, startStack: table.startStacks[i]!, table: table.id }))
    .filter((b) => !t.options.cashGame && players[b.player]!.stack === 0)
    .sort((a, b) => a.startStack - b.startStack);
  const chairs = t.options.cashGame ? table.chairs : table.chairs.map((c) => (c !== null && players[c]!.stack === 0 ? null : c));
  const clockMs = table.handForHandFrom !== null ? table.handForHandFrom + (t.options.handForHandMs ?? 120_000) : table.clockMs;

  let next: Tournament = { ...t, players };
  let bustOrder = t.bustOrder;
  let pendingBusts = t.pendingBusts;
  const events: TourEvent[] = [];
  let bracket = t.bracket;
  if (bracket) {
    const ended = bracketBusts({ ...t, players }, table, busted.map((b) => b.player), clockMs, events);
    bustOrder = ended.bustOrder;
    bracket = ended.bracket;
  } else if (t.handForHand) {
    pendingBusts = [...pendingBusts, ...busted];
  } else {
    for (const b of busted) {
      bustOrder = [...bustOrder, b.player];
      events.push({ type: "bust", player: b.player, place: t.players.length - bustOrder.length + 1, table: table.id, clockMs });
    }
  }
  const bounties = payBounties(t, table, result, busted.map((b) => b.player), clockMs, events);
  const placeFor = (id: number) => {
    if (players[id]!.stack > 0) return null;
    const i = bustOrder.lastIndexOf(id);
    return i >= 0 ? t.players.length - i : null;
  };
  const log = buildHandLog(hand, result, {
    handId: `${t.options.seed}-${table.handNumber}`,
    gameId: String(t.options.seed),
    handNumber: table.handNumber,
    level: table.levelIndex + 1,
    playersLeft: table.seats.length,
    label: handLabel(table),
    startClockMs: table.handStartMs,
    endClockMs: clockMs,
    players: table.seats.map((id) => ({ name: seatedName({ players, options: t.options }, id), tableSeat: id, isHero: players[id]!.isHero, place: placeFor(id) })),
  });
  handLogSink.current?.(log);
  // Bots who bust while registration is open may buy in again (you choose on screen: `reEnter`).
  let arrivals = t.arrivals;
  for (const b of busted) {
    const who = players[b.player]!;
    if (bracket) {
      // Out of an early flight: a bot may buy into a later one (drawn when it starts).
      if (!who.isHero && mayReEnter({ ...t, players, arrivals, bracket }, who.person)) {
        const rng = createRng((t.options.seed ^ (b.player * 0x9e3779b1) ^ 0x51ed27) >>> 0);
        if (rng() < reEntryChanceOf({ ...t, players, arrivals }, who.person, clockMs)) {
          arrivals = withArrival(arrivals, { person: who.person, entry: entriesOf({ players, arrivals }, who.person) + 1, flight: who.flight + 1, atMs: clockMs });
        }
      }
      continue;
    }
    if (who.isHero || !mayReEnter({ ...t, players, arrivals }, who.person)) continue;
    const re = t.options.reEntry!;
    const rng = createRng((t.options.seed ^ (b.player * 0x9e3779b1) ^ 0x51ed27) >>> 0);
    if (rng() >= reEntryChanceOf({ ...t, players, arrivals }, who.person, clockMs)) continue;
    // WSOP: you must be registered (or in line at the cage) when late registration closes; no exceptions after it.
    const close = closeFor(t, laneOf(t, who.flight));
    if (clockMs >= close) continue;
    const atMs = Math.min(close, Math.round(clockMs + re.delayMs[0] + rng() * (re.delayMs[1] - re.delayMs[0])));
    arrivals = withArrival(arrivals, { person: who.person, entry: entriesOf({ players, arrivals }, who.person) + 1, flight: who.flight, atMs });
  }
  const kept = t.options.outHandsHeroOnly ? busted.filter((b) => players[b.player]!.isHero) : busted;
  const outHands = kept.length > 0 ? { ...t.outHands, ...Object.fromEntries(kept.map((b) => [b.player, log])) } : t.outHands;
  const outLabel = { label: log.hand.label ?? String(table.handNumber), clockMs };
  const outAt = busted.length > 0 ? { ...t.outAt, ...Object.fromEntries(busted.map((b) => [b.player, outLabel])) } : t.outAt;
  const done: TableState = {
    ...table,
    chairs,
    clockMs,
    result,
    history: keepHistory(table.history, log, t.options.historyPerTable),
    handForHandHands: table.handForHandFrom !== null ? table.handForHandHands + 1 : table.handForHandHands,
  };
  next = { ...withTable(next, done), bustOrder, pendingBusts, outHands, ...(outAt ? { outAt } : {}), arrivals, events: events.length > 0 ? [...t.events, ...events] : t.events, ...(bounties ? { bounties } : {}), ...(bracket ? { bracket } : {}) };
  next = organise(next);
  // The last bust: this hand won the tournament (and the winner keeps their own bounty, or draws the last envelope).
  if (isTournamentOver(next) && !next.winningHand && busted.length > 0) {
    next = { ...next, winningHand: log };
    const winner = next.players.find((p) => p.stack > 0);
    if (winner && next.bounties && next.options.bounty) {
      const b = next.bounties;
      const amount = next.options.bounty.kind === "knockout" ? next.options.bounty.amount : (b.envelopes ?? []).reduce((x, y) => x + y, 0);
      if (amount > 0) {
        const paid: BountyPaid = { to: winner.id, from: winner.id, amount, clockMs };
        next = { ...next, bounties: { won: { ...b.won, [winner.id]: (b.won[winner.id] ?? 0) + amount }, envelopes: b.envelopes ? [] : undefined, log: [...b.log, paid] } };
      }
    }
  }
  return next;
}

/**
 * Bounties for this hand's knockouts: each goes to whoever won the busted
 * player's last chips (split on a chop). Mystery bounties start on their day
 * once registration has closed: the envelopes are made then, one for each
 * player still in, and each knockout draws one. Returns the new state, or null
 * when nothing changed. Bounty events are added to `events`.
 */
function payBounties(t: Tournament, table: TableState, result: HandResult, busted: readonly number[], clockMs: number, events: TourEvent[]): BountyState | null {
  const rules = t.options.bounty;
  if (!rules || busted.length === 0) return null;
  let state: BountyState = t.bounties ?? { won: {}, log: [] };
  if (rules.kind === "mystery") {
    if (t.day < (rules.fromDay ?? 2) || t.registrationOpen) return null;
    if (!state.envelopes) state = { ...state, envelopes: mysteryEnvelopes(rules.amount * t.players.length, playersLeft(t)) };
  }
  const won = { ...state.won };
  const log = state.log.slice();
  let envelopes = state.envelopes;
  for (const id of busted) {
    const seat = table.seats.indexOf(id);
    const by = knockedOutBy(result.pots, seat).map((w) => table.seats[w]!);
    if (by.length === 0) continue;
    let amount = rules.amount;
    if (rules.kind === "mystery") {
      const drawn = drawEnvelope(envelopes ?? [], (t.options.seed ^ Math.imul(id + 1, 0x85ebca6b) ^ 0x3c6ef372) >>> 0);
      amount = drawn.amount;
      envelopes = drawn.left;
    }
    splitBounty(amount, by.length).forEach((share, i) => {
      const to = by[i]!;
      if (share <= 0) return;
      won[to] = (won[to] ?? 0) + share;
      log.push({ to, from: id, amount: share, clockMs });
      events.push({ type: "bounty", to, from: id, amount: share, clockMs });
    });
  }
  return { won, log, envelopes };
}

/**
 * Between hands: closes a hand-for-hand round, then turns hand-for-hand on or
 * off, breaks a table if the field fits on fewer, balances the tables, and
 * marks the money. Only tables between hands give up players.
 */
export function organise(t: Tournament): Tournament {
  if (t.bracket) return organiseBracket(t);
  let next = registration(t);
  const tables = () => activeTables(next);
  const clock = () => tournamentClock(next);

  // A hand-for-hand round ends when every table has played it: place its busts together, by starting stack.
  // (Also once hand-for-hand is off: the break to the final table ends it with the last round's busts still to place.)
  if (next.pendingBusts.length > 0 && tables().every(idle)) {
    const counts = tables().filter((x) => occupied(x) >= 2).map((x) => x.handForHandHands);
    if (Math.min(...counts) === Math.max(...counts) && next.pendingBusts.length > 0) {
      const sorted = [...next.pendingBusts].sort((a, b) => a.startStack - b.startStack);
      let bustOrder = next.bustOrder;
      const events: TourEvent[] = [];
      for (const b of sorted) {
        bustOrder = [...bustOrder, b.player];
        events.push({ type: "bust", player: b.player, place: next.players.length - bustOrder.length + 1, table: b.table, clockMs: clock() });
      }
      next = { ...next, bustOrder, pendingBusts: [], events: [...next.events, ...events] };
    }
  }

  // End of the day: once every table has stopped, bag and redraw for the next day.
  // Late registration can run on into the next day (entries close at the start of a level, whatever the day).
  const now = tournamentClock(next);
  // On a split Day 1 an entrant waits for their own flight's clock (one past the day's end comes on the next day).
  const split = splitFlights(next);
  // Each lane's clock once (not once per waiting entrant: thousands of them, each a scan of every table, after every hand).
  const laneNow = split ? Array.from({ length: laneCount(next) }, (_, f) => flightClock(next, f)) : null;
  if (playersLeft(next) >= 2 && next.arrivals.every((a) => a.atMs > (laneNow ? laneNow[laneOf(next, a.flight)]! : now))) {
    const end = dayEndMs(next);
    const allIdle = tables().every(idle) && next.pendingBusts.length === 0;
    const byLevels = end < Infinity && (tables().every((x) => x.clockMs >= dayEndFor(next, x) || occupied(x) < 2) || handForHandDayOver(next));
    if (allIdle && (byLevels || dayDoneByPlayers(next))) next = newDay(next, byLevels ? end : 0);
  }

  // Hand-for-hand: on near the bubble while there is more than one table; off once in the money or down to one table.
  const left = playersLeft(next);
  const paid = next.payouts.length;
  const h4hAt = next.options.handForHandAt ?? paid + 1;
  const wantH4H = !next.registrationOpen && !splitFlights(next) && tables().length > 1 && left <= h4hAt && left > paid;
  if (wantH4H !== next.handForHand && (next.pendingBusts.length === 0 || wantH4H)) {
    if (!wantH4H || tables().every(idle)) {
      next = {
        ...next,
        handForHand: wantH4H,
        tables: next.tables.map((x) => ({ ...x, handForHandHands: 0 })),
        events: [...next.events, { type: "handForHand", on: wantH4H, clockMs: clock() }],
      };
    }
  }

  // Break a table once the field (each flight, on Day 1) fits on one fewer.
  for (const group of groups(next)) if (needsBreak(next, group)) next = breakTable(next, group);

  // Balance: a table two or more players bigger than another (in its flight, on Day 1) gives one up.
  for (const group of groups(next)) for (let guard = 0; guard < 50; guard++) {
    const live = groupTables(next, group);
    if (live.length < 2) break;
    const sizes = live.map(occupied);
    const small = live[sizes.indexOf(Math.min(...sizes))]!;
    // Of the biggest tables, one between hands gives a player.
    const max = Math.max(...sizes);
    if (max - Math.min(...sizes) < 2) break;
    const source = live.find((x) => occupied(x) === max && idle(x) && x.id !== small.id);
    if (!source) break;
    next = movePlayer(next, source.id, small.id);
  }

  // Into the money: the bubble has burst once every unpaid place is taken.
  // The money can come on a split Day 2 (Monster Stack pays from its Day 2s), never on a split Day 1.
  if (!next.registrationOpen && (!splitFlights(next) || splitDay2(next)) && next.bustOrder.length >= next.players.length - paid && !next.events.some((e) => e.type === "money")) {
    next = { ...next, events: [...next.events, { type: "money", clockMs: clock() }] };
  }
  return next;
}

/**
 * Late registration: seats everyone whose arrival time has come (at the table
 * with the fewest players, opening a new table when every table is full), and
 * closes registration once its time is up. Payouts follow the field: projected
 * while registration is open, final when it closes.
 */
function registration(t: Tournament): Tournament {
  if (!t.registrationOpen) return t;
  const late = t.options.lateRegistration!;
  let now = tournamentClock(t);
  let next = t;
  // Nobody can play (everyone else has busted and the next entrant hasn't come yet): the clock runs on to them.
  const tables0 = activeTables(t);
  if (tables0.every(idle) && tables0.every((x) => occupied(x) < 2)) {
    const until = t.arrivals[0]?.atMs ?? late.closeMs;
    if (until > now) {
      now = until;
      next = { ...t, tables: t.tables.map((x) => (x.broken ? x : { ...x, clockMs: Math.max(x.clockMs, now) })) };
    }
  }
  // On a split Day 1 each flight runs on its own clock: an entrant comes when their flight's clock reaches them.
  const split = splitFlights(t);
  // A flight where nobody can play (everyone else in it has busted, the next entrant not here yet): its clock runs on to them.
  if (split) {
    for (let fl = 0; fl < laneCount(t); fl++) {
      const mine = activeTables(next).filter((x) => x.flight === fl);
      if (mine.length === 0 || !mine.every(idle) || !mine.every((x) => occupied(x) < 2)) continue;
      const nextIn = next.arrivals.find((x) => laneOf(next, x.flight) === fl);
      const to = nextIn?.atMs ?? closeFor(next, fl);
      const at = Math.max(...mine.map((x) => x.clockMs));
      if (to > at) next = { ...next, tables: next.tables.map((x) => (x.broken || x.flight !== fl ? x : { ...x, clockMs: Math.max(x.clockMs, to) })) };
    }
  }
  const flightNow = split ? Array.from({ length: laneCount(t) }, (_, f) => flightClock(next, f)) : null;
  const due: Arrival[] = [];
  // The live series: an entrant not drawn yet (no name) waits until they are.
  const drawn = (a: Arrival) => !t.options.drawLate || (t.options.names[a.person] != null && (!t.options.tagTeam || t.options.names[partnerOf(t.options, a.person)] != null));
  for (const arrival of t.arrivals) {
    if (!drawn(arrival)) continue;
    if (arrival.atMs > now) {
      if (!split) break;
      continue;
    }
    if (flightNow && arrival.atMs > flightNow[laneOf(t, arrival.flight)]!) continue;
    due.push(arrival);
  }
  for (const arrival of due) {
    const id = next.players.length;
    const rng = createRng((t.options.seed ^ (arrival.person * 2246822519) ^ (arrival.entry * 40503)) >>> 0);
    const flight = splitFlights(next) ? laneOf(next, arrival.flight) : -1;
    const open = groupTables(next, flight).filter((x) => x.chairs.some((c) => c === null));
    let tables = next.tables;
    const events: TourEvent[] = [];
    let target: TableState;
    if (open.length > 0) {
      target = [...open].sort((a, b) => occupied(a) - occupied(b) || a.id - b.id)[0]!;
    } else {
      // Every table is full: a new one opens on the clock (its lane's own on a split day, not one further on); balancing fills it.
      const at = flight >= 0 && flightNow ? flightNow[flight]! : now;
      target = { ...emptyTable(tables.length, t.options.seatsPerTable, Math.max(0, flight)), clockMs: at, ...roomRotation(tables) };
      tables = [...tables, target];
      events.push({ type: "newTable", table: target.id, clockMs: at });
    }
    const chair = arrivalChair(target, rng);
    const player: TourPlayer = {
      id,
      person: arrival.person,
      entry: arrival.entry,
      flight: arrival.flight,
      ...entryIdentity(t.options, arrival.person, arrival.entry, arrival.atMs),
      stack: t.options.startingStack,
      isHero: arrival.person === t.options.heroId,
    };
    tables = tables.map((x) => (x.id === target.id ? { ...x, chairs: x.chairs.map((c, i) => (i === chair ? id : c)) } : x));
    events.push({ type: "register", player: id, table: target.id, chair, clockMs: arrival.atMs, entry: arrival.entry });
    next = { ...next, tables, players: [...next.players, player], events: [...next.events, ...events] };
  }
  const seated = next.players.length - t.players.length;
  const seatedNow = new Set(due);
  next = { ...next, arrivals: seated > 0 ? t.arrivals.filter((a) => !seatedNow.has(a)) : t.arrivals };
  if (!t.options.payouts && seated > 0) next = { ...next, payouts: payoutsFor(next.players.length, t.options.buyIn, t.options) };
  const allClosed = flightNow ? flightNow.every((c, f) => c >= closeFor(t, f)) : now >= late.closeMs;
  if (allClosed && next.arrivals.length === 0) {
    const closed: TourEvent[] = [{ type: "registrationClosed", entries: next.players.length, clockMs: now }];
    // Already down to one table when registration closes: it is the final table.
    if (!splitFlights(next) && activeTables(next).length === 1 && !next.events.some((e) => e.type === "finalTable")) {
      closed.push({ type: "finalTable", table: activeTables(next)[0]!.id, clockMs: now });
    }
    next = { ...next, registrationOpen: false, events: [...next.events, ...closed] };
  }
  // Nothing happened: the same object, so callers can tell nothing changed.
  return seated === 0 && next.registrationOpen && next.tables === t.tables ? t : next;
}

// ---------------------------------------------------------------- re-entry

/** How many entries a person has, played or still to come. */
export function entriesOf(t: Pick<Tournament, "players" | "arrivals">, person: number): number {
  const { seated, arriving } = entryCounts(t);
  return (seated.get(person) ?? 0) + (arriving.get(person) ?? 0);
}

/**
 * Entries by person: bots ask on every decision, and a big field has thousands
 * of entries to count. Entries are only ever added to the end of `players`
 * (stacks change, ids never do), so the seated count is kept per event and
 * topped up as the list grows; arrivals are counted once per arrivals array.
 */
const seatedCounts = new WeakMap<object, { length: number; lastPerson: number; lastEntry: number; counts: Map<number, number> }>();
const arrivalCounts = new WeakMap<readonly Arrival[], Map<number, number>>();
function entryCounts(t: Pick<Tournament, "players" | "arrivals">): { seated: Map<number, number>; arriving: Map<number, number> } {
  // Kept per event (its options object), checked against the last entry counted in case two events share options.
  const key: object = (t as Partial<Tournament>).options ?? t.players;
  let s = seatedCounts.get(key);
  const lastCounted = s && s.length > 0 ? t.players[s.length - 1] : undefined;
  const same = s && s.length <= t.players.length && (s.length === 0 || (lastCounted?.person === s.lastPerson && lastCounted?.entry === s.lastEntry));
  if (!s || !same) seatedCounts.set(key, (s = { length: 0, lastPerson: -1, lastEntry: -1, counts: new Map() }));
  for (let i = s.length; i < t.players.length; i++) {
    const p = t.players[i]!.person;
    s.counts.set(p, (s.counts.get(p) ?? 0) + 1);
  }
  s.length = t.players.length;
  const last = t.players[s.length - 1];
  s.lastPerson = last?.person ?? -1;
  s.lastEntry = last?.entry ?? -1;
  let arriving = arrivalCounts.get(t.arrivals);
  if (!arriving) {
    arriving = new Map();
    for (const x of t.arrivals) arriving.set(x.person, (arriving.get(x.person) ?? 0) + 1);
    arrivalCounts.set(t.arrivals, arriving);
  }
  return { seated: s.counts, arriving };
}

/** A person's latest entry (their player id), or -1 if they haven't been seated yet. */
export function latestEntry(t: Pick<Tournament, "players">, person: number): number {
  for (let i = t.players.length - 1; i >= 0; i--) if (t.players[i]!.person === person) return i;
  return -1;
}

/** Whether a person may buy in again now: busted, registration open, entries left, and none already on the way. */
function mayReEnter(t: Tournament, person: number): boolean {
  const re = t.options.reEntry;
  if (!re || !t.registrationOpen) return false;
  if (t.bracket) {
    // Into the next flight only, while its draw is still to be made (or has a newcomer's place to take).
    if (t.arrivals.some((a) => a.person === person)) return false;
    const latest = latestEntry(t, person);
    if (latest < 0 || t.players[latest]!.stack > 0 || entriesOf(t, person) - 1 >= re.maxReEntries) return false;
    return bracketOpen(t, t.players[latest]!.flight + 1);
  }
  if (t.arrivals.some((a) => a.person === person)) return false;
  const latest = latestEntry(t, person);
  if (latest < 0 || t.players[latest]!.stack > 0) return false;
  return entriesOf(t, person) - 1 < re.maxReEntries;
}

/** When a person's entry still to come is due, or null if none is booked. */
export const pendingEntryMs = (t: Pick<Tournament, "arrivals">, person: number) => t.arrivals.find((a) => a.person === person)?.atMs ?? null;

/** Whether you (or any person) can re-enter right now. */
export const canReEnter = (t: Tournament, person: number, flight?: number) => {
  if (!mayReEnter(t, person)) return false;
  if (t.bracket) return flight === undefined || flight === t.players[latestEntry(t, person)]!.flight + 1;
  const f = laneOf(t, flight ?? t.players[latestEntry(t, person)]?.flight ?? 0);
  return flightClock(t, f) < closeFor(t, f);
};

const withArrival = (arrivals: readonly Arrival[], a: Arrival) => {
  const out = arrivals.slice();
  let i = out.length;
  while (i > 0 && out[i - 1]!.atMs > a.atMs) i--;
  out.splice(i, 0, a);
  return out;
};

/**
 * Buys a person a new entry: seated like a late entrant (the deal waits for the
 * table to be between hands), now or at `atMs` later on the clock, before
 * registration closes.
 */
/** `flight`: a re-entry may go into another (later) flight; default the last entry's. */
export function reEnter(t: Tournament, person: number, atMs?: number, flight?: number): Tournament {
  if (!canReEnter(t, person, flight)) throw new Error("Can't re-enter now");
  if (t.bracket) return enterBracket(t, person, entriesOf(t, person) + 1, t.players[latestEntry(t, person)]!.flight + 1);
  flight ??= t.players[latestEntry(t, person)]!.flight;
  const lane = laneOf(t, flight);
  atMs = Math.max(flightClock(t, lane), Math.min(atMs ?? flightClock(t, lane), closeFor(t, lane) - 1));
  return organise({ ...t, arrivals: withArrival(t.arrivals, { person, entry: entriesOf(t, person) + 1, flight, atMs }) });
}

/**
 * A first entry for someone not yet in the event (you, registering from the
 * schedule while late registration is open): seated like a late entrant, now or
 * at `atMs` later on the clock.
 */
export function registerLate(t: Tournament, person: number, atMs?: number, flight = 0): Tournament {
  if (!canRegister(t, person, flight)) throw new Error("Can't register now");
  if (t.bracket) return enterBracket(t, person, 1, flight, atMs);
  const lane = laneOf(t, flight);
  atMs = Math.max(flightClock(t, lane), Math.min(atMs ?? flightClock(t, lane), closeFor(t, lane) - 1));
  return organise({ ...t, arrivals: withArrival(t.arrivals, { person, entry: 1, flight, atMs }) });
}

/** Whether someone with no entry yet may register now. */
export const canRegister = (t: Tournament, person: number, flight = 0) =>
  t.bracket ? entriesOf(t, person) === 0 && bracketOpen(t, flight) : t.registrationOpen && t.options.lateRegistration !== undefined && flightClock(t, laneOf(t, flight)) < closeFor(t, laneOf(t, flight)) && entriesOf(t, person) === 0;

/** The empty chair at a table where a newcomer posts the big blind soonest. */
function arrivalChair(table: TableState, rng: () => number): number {
  const empties = table.chairs.flatMap((c, i) => (c === null ? [i] : []));
  if (table.bigBlindChair < 0) return empties[Math.floor(rng() * empties.length)]!;
  // Walk round from the chair after the last big blind: the first empty chair is the next big blind position.
  for (let k = 1; k <= table.chairs.length; k++) {
    const c = (table.bigBlindChair + k) % table.chairs.length;
    if (table.chairs[c] === null) return c;
  }
  return empties[0]!;
}

/** Moves the player due the big blind next at one table to the seat at another where they'll post it soonest. */
function movePlayer(t: Tournament, fromId: number, toId: number): Tournament {
  const from = t.tables[fromId]!;
  const to = t.tables[toId]!;
  const chairOut = from.bigBlindChair < 0 ? from.chairs.findIndex((c) => c !== null) : nextOccupied(from.chairs, from.bigBlindChair);
  const player = from.chairs[chairOut]!;
  const rng = createRng((t.options.seed ^ (t.handsDealt * 977) ^ player) >>> 0);
  const chairIn = arrivalChair(to, rng);
  const fromChairs = from.chairs.map((c, i) => (i === chairOut ? null : c));
  const toChairs = to.chairs.map((c, i) => (i === chairIn ? player : c));
  return {
    ...t,
    tables: t.tables.map((x) => (x.id === fromId ? { ...x, chairs: fromChairs } : x.id === toId ? { ...x, chairs: toChairs } : x)),
    events: [...t.events, { type: "move", player, from: fromId, to: toId, chair: chairIn, clockMs: from.clockMs }],
  };
}

/**
 * Bags the chips at the end of a day and seats everyone left for the next.
 * Down to one table (and staying one), play carries on there next day: same
 * seats, same button. Otherwise everyone is redrawn at random over as few
 * tables as hold them (the lowest-numbered tables still open; the rest break),
 * evenly, the button drawn again at each. Every table's clock starts the new
 * day together; the level carries on where it was (`endMs`: the day's level end, if it ended that way).
 */
function newDay(t: Tournament, endMs = 0): Tournament {
  const live = activeTables(t);
  // A day that ends by levels: the last hands run a few minutes past the level's end, but the
  // clock was stopped there, so the next day starts its first level with the full time on it.
  // (A split Day 1's flights run on clocks of their own: there, the furthest table's.)
  const clockMs = endMs > 0 && !splitFlights(t) ? endMs : Math.max(endMs, ...live.map((x) => x.clockMs));
  // Tomorrow is a split Day 2: each group of flights is bagged and redrawn among itself.
  const tomorrow = { options: t.options, day: t.day + 1 };
  const lanes = splitDay2(tomorrow) ? laneCount(tomorrow) : 1;
  if (live.length === 1 && lanes === 1) {
    const only = live[0]!;
    return {
      ...t,
      tables: t.tables.map((x) => (x.id === only.id ? { ...x, flight: 0, clockMs, handForHandHands: 0 } : x)),
      day: t.day + 1,
      dayStartMs: clockMs,
      events: [...t.events, { type: "dayEnd", day: t.day, playersLeft: occupied(only), tables: 1, redrawn: false, clockMs }],
    };
  }
  const rng = createRng((t.options.seed ^ (t.day * 0x2545f491)) >>> 0);
  const everyone = shuffled(live.flatMap((x) => x.chairs.filter((c): c is number => c !== null)), rng);
  const seats = t.options.seatsPerTable;
  const spare = [...live].sort((a, b) => a.id - b.id);
  const newChairs = new Map<number, { chairs: (number | null)[]; lane: number }>();
  const opened: TableState[] = [];
  let count = 0;
  for (let lane = 0; lane < lanes; lane++) {
    const mine = lanes === 1 ? everyone : everyone.filter((id) => laneOf(tomorrow, t.players[id]!.flight) === lane);
    if (mine.length === 0) continue;
    const n = Math.max(1, Math.ceil(mine.length / seats));
    count += n;
    for (let k = 0; k < n; k++) {
      const theirs = mine.filter((_, i) => i % n === k);
      const chairs = new Array<number | null>(seats).fill(null);
      shuffled(Array.from({ length: seats }, (_, c) => c), rng)
        .slice(0, theirs.length)
        .forEach((chair, i) => (chairs[chair] = theirs[i]!));
      // Reuse a table still open; a group that needs one more than is left opens a new one.
      let table = spare.shift();
      if (!table) opened.push((table = { ...emptyTable(t.tables.length + opened.length, seats, lane), clockMs, ...roomRotation(t.tables) }));
      newChairs.set(table.id, { chairs, lane });
    }
  }
  const tables = [...t.tables, ...opened].map((x) => {
    if (x.broken) return x;
    const next = newChairs.get(x.id);
    // The last hand stays as it was (its result still on show); the new seats apply from the next deal.
    if (next) return { ...x, flight: next.lane, chairs: next.chairs, buttonChair: -1, smallBlindChair: -1, bigBlindChair: -1, clockMs, handForHandHands: 0 };
    return { ...x, chairs: x.chairs.map(() => null), broken: true, handForHandHands: 0 };
  });
  const keep = tables.filter((x) => !x.broken && newChairs.has(x.id));
  return {
    ...t,
    tables,
    day: t.day + 1,
    dayStartMs: clockMs,
    events: [
      ...t.events,
      { type: "dayEnd", day: t.day, playersLeft: everyone.length, tables: count, redrawn: true, clockMs },
      // Everyone left now fits on one table: tomorrow is the final table.
      ...(count === 1 && !t.registrationOpen && !t.events.some((e) => e.type === "finalTable") ? [{ type: "finalTable" as const, table: keep[0]!.id, clockMs }] : []),
    ],
  };
}

/**
 * Breaks one table, once every table is between hands. Down to one table it is
 * the final table: everyone is redrawn to new chairs and the button is drawn.
 * Otherwise the smallest table breaks and its players fill the others' empty
 * chairs, each where they'll post the big blind soonest.
 */
function breakTable(t: Tournament, group = -1): Tournament {
  const tables = groupTables(t, group);
  if (!tables.every(idle)) return t;
  const clockMs = Math.max(...tables.map((x) => x.clockMs));
  const rng = createRng((t.options.seed ^ (t.handsDealt * 31337)) >>> 0);
  if (tables.length === 2 && group < 0) {
    const everyone = shuffled(tables.flatMap((x) => x.chairs.filter((c): c is number => c !== null)), rng);
    const keep = tables[0]!;
    const chairs = new Array<number | null>(t.options.seatsPerTable).fill(null);
    shuffled(Array.from({ length: chairs.length }, (_, c) => c), rng)
      .slice(0, everyone.length)
      .forEach((chair, i) => (chairs[chair] = everyone[i]!));
    // The last hand stays as it was (its result still to be shown); the new seats apply from the next deal.
    const final: TableState = { ...keep, chairs, buttonChair: -1, smallBlindChair: -1, bigBlindChair: -1, clockMs };
    const gone = tables[1]!;
    return {
      ...t,
      handForHand: false,
      tables: t.tables.map((x) => (x.id === keep.id ? final : x.id === gone.id ? { ...x, chairs: x.chairs.map(() => null), broken: true } : x)),
      events: [...t.events, { type: "break", table: gone.id, clockMs }, ...(t.registrationOpen ? [] : [{ type: "finalTable" as const, table: keep.id, clockMs }])],
    };
  }
  // The smallest table breaks (the highest-numbered on a tie).
  const victim = [...tables].sort((a, b) => occupied(a) - occupied(b) || b.id - a.id)[0]!;
  let next: Tournament = { ...t, events: [...t.events, { type: "break", table: victim.id, clockMs }] };
  for (const player of victim.chairs.filter((c): c is number => c !== null)) {
    const others = groupTables(next, group).filter((x) => x.id !== victim.id);
    const target = [...others].sort((a, b) => occupied(a) - occupied(b) || a.id - b.id)[0]!;
    const chairIn = arrivalChair(target, rng);
    next = {
      ...next,
      tables: next.tables.map((x) =>
        x.id === target.id ? { ...x, chairs: x.chairs.map((c, i) => (i === chairIn ? player : c)) } : x.id === victim.id ? { ...x, chairs: x.chairs.map((c) => (c === player ? null : c)) } : x,
      ),
      events: [...next.events, { type: "move", player, from: victim.id, to: target.id, chair: chairIn, clockMs }],
    };
  }
  return { ...next, tables: next.tables.map((x) => (x.id === victim.id ? { ...x, broken: true } : x)) };
}

// ---------------------------------------------------------------- running

/** Decides the action for the player to act at a table, and how long it took. */
/** Null: this player can't be acted for here (you, on the game screen): the table waits. */
export type Decider = (t: Tournament, tableId: number, legal: LegalActions) => { action: Action; ms: number } | null;

/** One step at one table: the next action, or the next deal. Returns null if the table can do nothing now. */
export function stepTable(t: Tournament, tableId: number, decide: Decider, wholeHands = false): Tournament | null {
  const table = t.tables[tableId]!;
  if (table.broken) return null;
  if (wholeHands) {
    if (table.hand && !table.result) return playHandAt(t, tableId, decide);
    const ready = organise(t);
    if (!canDeal(ready, tableId)) return ready !== t ? ready : null;
    const dealt = dealAt(ready, tableId);
    const t2 = dealt.tables[tableId]!;
    if (!t2.hand || t2.result) return dealt;
    return playHandAt(dealt, tableId, decide) ?? dealt;
  }
  if (table.hand && !table.result) {
    const legal = legalActions(table.hand.betting);
    if (!legal) return null;
    const decided = decide(t, tableId, legal);
    if (!decided) return null;
    return actAt(t, tableId, decided.action, decided.ms);
  }
  const ready = organise(t);
  return canDeal(ready, tableId) ? dealAt(ready, tableId) : ready !== t ? ready : null;
}

/**
 * Runs the tables other than `skip` until each is at least at `untilMs` on the
 * clock (or can't go on), always moving the one furthest behind. With
 * `finishHands`, they also play out any hand in progress.
 */
/**
 * Plays tables on to a clock time. `untilMs` may give each flight its own
 * target (by flight, on a split Day 1, where each flight runs on its own clock).
 * `skip` "hero": whichever table you sit at, even one you're seated at along the way.
 */
export function advanceTables(t: Tournament, decide: Decider, untilMs: number | readonly number[], skip: number | null | "hero", finishHands = false): Tournament {
  let next = t;
  const until = (x: TableState) => (typeof untilMs === "number" ? untilMs : splitFlights(next) ? (untilMs[x.flight] ?? 0) : Math.max(...untilMs));
  const skipped = (x: TableState) => (skip === "hero" ? x.chairs.some((c) => c !== null && next.players[c]!.isHero) : x.id === skip);
  for (let guard = 0; guard < 2_000_000 && !isTournamentOver(next); guard++) {
    const candidates = activeTables(next).filter(
      (x) => !skipped(x) && (x.clockMs < until(x) || (finishHands && x.hand !== null && !x.result)),
    );
    let moved = false;
    for (const table of behindFirst(candidates)) {
      // Between hands a table only deals while it is behind the clock.
      if (idle(table) && table.clockMs >= until(table)) continue;
      const stepped = stepTable(next, table.id, decide, true);
      if (stepped) {
        next = stepped;
        moved = true;
        break;
      }
    }
    if (!moved) break;
  }
  return next;
}

/** Tables furthest behind on the clock first: the first found in one pass, the full sort only if it can't move. */
function* behindFirst(tables: readonly TableState[]): Generator<TableState> {
  if (tables.length === 0) return;
  let first = tables[0]!;
  for (const x of tables) if (x.clockMs < first.clockMs) first = x;
  yield first;
  for (const x of [...tables].sort((a, b) => a.clockMs - b.clockMs)) if (x !== first) yield x;
}

/** Plays the whole tournament out with `decide` for every seat. `onProgress` hears how it's going every so often. */
export function playOut(t: Tournament, decide: Decider, onProgress?: (t: Tournament) => void): Tournament {
  let next = organise(t);
  for (let guard = 0; guard < 2_000_000 && !isTournamentOver(next); guard++) {
    if (onProgress && guard % 50 === 0) onProgress(next);
    const tables = activeTables(next);
    // Hands in progress first, then whichever table is furthest behind.
    const busy = tables.find((x) => x.hand && !x.result);
    const order = busy ? [busy] : behindFirst(tables);
    let moved = false;
    for (const table of order) {
      const stepped = stepTable(next, table.id, decide, true);
      if (stepped) {
        next = stepped;
        moved = true;
        break;
      }
    }
    if (!moved) next = organise(next);
    if (!moved && !tables.some((x) => canDeal(next, x.id))) break;
  }
  return next;
}

// ---------------------------------------------------------------- the game screen's view

/**
 * Every table's history in one list, oldest first. Rebuilt only when some
 * table's history has changed (a hand finished), not on every action, and the
 * same array is handed back otherwise so the screen's memos hold.
 */
let historyCache: { refs: (readonly HandLog[])[]; merged: readonly HandLog[] } | null = null;
function mergedHistory(tables: readonly TableState[]): readonly HandLog[] {
  const c = historyCache;
  if (c && c.refs.length === tables.length && tables.every((x, i) => x.history === c.refs[i])) return c.merged;
  const merged = tables.flatMap((x) => x.history).sort((a, b) => a.hand.handNumber - b.hand.handNumber);
  historyCache = { refs: tables.map((x) => x.history), merged };
  return merged;
}

/**
 * One table as a single-table `Session`, so the game screen can draw it.
 * "Table seats" are player ids across the whole field; players at other tables
 * (or out) have chair -1. Placings, stacks and the end of the tournament are
 * the whole field's.
 */
export function tableView(t: Tournament, tableId: number, opponentNames: readonly string[]): Session {
  const table = t.tables[tableId]!;
  const o = t.options;
  const options: SessionOptions = {
    seed: o.seed,
    ...(o.cashGame ? { cashGame: true } : {}),
    playerCount: t.players.length,
    startingStack: o.startingStack,
    levels: levelClockOf(t, table).levels,
    handsPerLevel: 15,
    levelMs: levelClockOf(t, table).levelMs,
    startMs: levelClockOf(t, table).startMs,
    handOverheadMs: o.handOverheadMs,
    overheadPerPlayerMs: o.overheadPerPlayerMs,
    opponentNames,
    payouts: t.payouts,
    buyIn: o.buyIn,
    heroName: t.players[o.heroId ?? 0]?.name,
    ...gameSetup(o),
  };
  // While a hand is on the table it is shown as it was dealt: players who have since
  // moved or busted stay in their chairs, and newcomers wait for the next deal.
  const chairs = t.players.map((p) => {
    if (!table.hand) return table.chairs.indexOf(p.id);
    const i = table.seats.indexOf(p.id);
    // You stay in view when sitting out a hand at your new table (between the small blind and the button).
    if (i < 0 && p.isHero && table.chairs.includes(p.id) && !table.handChairs.includes(table.chairs.indexOf(p.id))) return table.chairs.indexOf(p.id);
    return i >= 0 ? table.handChairs[i]! : -1;
  });
  const startStacks = t.players.map((p) => {
    const i = table.seats.indexOf(p.id);
    return i >= 0 ? table.startStacks[i]! : p.stack;
  });
  return {
    options,
    players: t.players.map((p) => ({ name: seatedName(t, p.id), stack: p.stack, isHero: p.isHero, ...(p.team ? { team: teamView(t, p) } : {}) })),
    button: table.chairs[table.buttonChair] ?? -1,
    handNumber: table.handNumber,
    levelIndex: table.levelIndex,
    clockMs: table.clockMs,
    turnMs: table.turnMs,
    hand: table.hand,
    seats: table.seats,
    startStacks,
    result: table.result,
    tableSize: o.seatsPerTable,
    chairs,
    bustOrder: t.bustOrder,
    history: mergedHistory(t.tables),
    outHands: t.outHands,
    handLabel: handLabel(table),
    handStartMs: table.handStartMs,
  };
}

/** Tag Team: who is in front at the seat and who sits behind. */
function teamView(t: Tournament, p: TourPlayer): NonNullable<TablePlayer["team"]> {
  const own = p.person;
  const partner = partnerOf(t.options, own);
  const [playingPerson, behindPerson] = p.team!.playing === 1 ? [partner, own] : [own, partner];
  return { playing: personName(t.options, playingPerson), behind: personName(t.options, behindPerson), playingPerson, behindPerson };
}

/**
 * Gets a table ready to deal, running the other tables as far as they must go
 * first: finishing their hands so a table can break or the final table can be
 * drawn, or playing their hand of a hand-for-hand round. Returns the
 * tournament with the table ready (`canDeal`), or as far as it could get.
 */
export function readyTable(t: Tournament, tableId: number, decide: Decider): Tournament {
  if (t.bracket) return readyBracketTable(t, tableId, decide);
  let next = organise(t);
  for (let guard = 0; guard < 20_000 && !canDeal(next, tableId) && !isTournamentOver(next); guard++) {
    if (next.tables[tableId]!.broken || (next.tables[tableId]!.hand && !next.tables[tableId]!.result)) break;
    const others = activeTables(next).filter((x) => x.id !== tableId);
    // Hands in progress elsewhere first; then, hand-for-hand, tables behind on the round.
    const busy = others.find((x) => x.hand && !x.result);
    const behind = next.handForHand ? others.find((x) => canDeal(next, x.id)) : undefined;
    const table = busy ?? behind;
    if (!table) {
      const organised = organise(next);
      if (organised === next) break;
      next = organised;
      continue;
    }
    const stepped = stepTable(next, table.id, decide);
    if (!stepped) break;
    next = stepped;
  }
  return next;
}

// ---------------------------------------------------------------- heads-up brackets

const stageCache = new WeakMap<object, BracketStage[]>();
/**
 * A bracket's days, in the order they are played. The rounds of each sheet
 * day are one stage (Day 1 one for each flight, each with its share of the
 * field). A stage's sections each play down to one survivor: as many sections
 * as players go on to the next day (one, the champion, on the last day).
 * Event #7: Day 1A and Day 1B 64 players each in 8 sections of 8 (rounds 1-3),
 * Day 2 16 players in 4 sections of 4 (rounds 4-5), Day 3 one section of 4 (the semifinals and final).
 */
export function bracketStages(o: Pick<TournamentOptions, "bracket" | "flights">): readonly BracketStage[] {
  const b = o.bracket;
  if (!b) return [];
  let out = stageCache.get(b);
  if (out) return out;
  out = [];
  const days = [...new Set(b.rounds.map((r) => r.day))].sort((x, y) => x - y);
  days.forEach((day, d) => {
    const rounds = b.rounds.filter((r) => r.day === day);
    const nextDay = days[d + 1];
    const leaving = nextDay === undefined ? 1 : b.rounds.find((r) => r.day === nextDay)!.players;
    const flights = d === 0 ? Math.max(1, o.flights ?? 1) : 1;
    for (let f = 0; f < flights; f++) {
      const entrants = rounds[0]!.players / flights;
      const sections = Math.max(1, leaving / flights);
      out!.push({
        index: out!.length,
        label: flights > 1 ? `Day ${day}${flightLetter(f)}` : `Day ${day}`,
        day,
        flight: flights > 1 ? f : null,
        rounds,
        entrants,
        sections,
        sectionSize: entrants / sections,
      });
    }
  });
  for (const s of out) if (s.sectionSize !== 2 ** s.rounds.length) throw new Error(`${s.label}: sections of ${s.sectionSize} can't play ${s.rounds.length} rounds to one survivor`);
  stageCache.set(b, out);
  return out;
}

/** The stage of a bracket under way (Day 1A first), or null for other events. */
export const bracketStage = (t: Tournament): BracketStage | null => (t.bracket ? bracketStages(t.options)[t.bracket.stage] ?? null : null);

/** The match a player is in now (or waiting at, between matches), or null. */
export function matchAt(t: Tournament, tableId: number): BracketMatch | null {
  const id = t.tables[tableId]?.match;
  return id === undefined ? null : (t.bracket?.matches[id] ?? null);
}

/** "Round 2 · Section 3": where a match sits in the bracket. */
export const matchLabel = (t: Pick<Tournament, "options">, m: Pick<BracketMatch, "round" | "section" | "stage">) => {
  const name = roundName(t, m.round);
  const stage = bracketStages(t.options)[m.stage];
  return stage && stage.sections > 1 ? `${name} · Section ${m.section + 1}` : name;
};

/** "Round 3", "Semifinal", "Final". */
export const roundName = (t: Pick<Tournament, "options">, round: number) => {
  const rounds = t.options.bracket?.rounds.length ?? 0;
  return round === rounds ? "Final" : round === rounds - 1 ? "Semifinal" : `Round ${round}`;
};

/**
 * Prizes for a bracket (dollars, 1st first): the prize pool over the places
 * paid, falling as 1 / place, then the same to everyone out in the same round
 * (3rd-4th, 5th-8th, 9th-16th), rounded to the dollar with the remainder to 1st.
 * A model: the real 2026 payouts aren't on the sheet.
 */
export function bracketPayouts(prizePool: number, paid: number, field: number): number[] {
  const n = Math.max(1, Math.min(paid, field));
  const w = Array.from({ length: n }, (_, i) => 1 / (i + 1));
  const total = w.reduce((a, b) => a + b, 0);
  const raw = w.map((x) => (prizePool * x) / total);
  const out: number[] = [];
  for (let from = 0; from < n; ) {
    const to = from < 2 ? from + 1 : Math.min(n, from * 2);
    const avg = Math.round(raw.slice(from, to).reduce((a, b) => a + b, 0) / (to - from));
    for (let i = from; i < to; i++) out.push(avg);
    from = to;
  }
  out[0] = out[0]! + Math.round(prizePool - out.reduce((a, b) => a + b, 0));
  return out;
}

/** A new bracket: Day 1A's players (you among them unless you play a later flight or aren't registered), drawn into its sections. */
function newBracket(o: TournamentOptions): Tournament {
  const stages = bracketStages(o);
  const first = stages[0]!;
  const flights = Math.max(1, o.flights ?? 1);
  const heroFlight = o.heroId === null || o.heroAbsent ? -1 : Math.min(flights - 1, o.heroFlight ?? 0);
  // Day 1A's persons: you first if you play it, then everyone else in order.
  const persons: number[] = heroFlight === 0 ? [o.heroId!] : [];
  for (let p = 0; persons.length < first.entrants; p++) if (p !== o.heroId) persons.push(p);
  const players: TourPlayer[] = persons.map((person, id) => ({
    id,
    person,
    entry: 1,
    flight: 0,
    name: o.names[person] ?? `Player ${person + 1}`,
    stack: first.rounds[0]!.startingStack,
    isHero: person === o.heroId,
  }));
  const arrivals: Arrival[] = heroFlight > 0 ? [{ person: o.heroId!, entry: 1, flight: heroFlight, atMs: 0 }] : [];
  const start: Tournament = {
    options: o,
    players,
    tables: [],
    bustOrder: [],
    handsDealt: 0,
    handForHand: false,
    pendingBusts: [],
    events: [],
    payouts: o.payouts ?? bracketPayouts(first.rounds[0]!.players * o.buyIn * (o.prizeShare ?? 1 - HOUSE_FEE), Math.round(first.rounds[0]!.players * (o.paidShare ?? 0.125)), first.rounds[0]!.players),
    arrivals,
    registrationOpen: flights > 1,
    outHands: {},
    day: 1,
    dayStartMs: 0,
    winningHand: null,
    bracket: { stage: 0, draws: stages.map(() => null), matches: [], bustRound: {} },
  };
  return drawStage(start, 0, 0);
}

/**
 * The draw for a stage, made as it starts: its entrants shuffled into
 * sections, every match of the stage laid out (later rounds waiting on their
 * winners) and the first round seated. A flight's entrants are its booked
 * entries (re-entries, you) and newcomers to fill it; later days', the
 * survivors of the day before.
 */
function drawStage(t: Tournament, index: number, clockMs: number): Tournament {
  const o = t.options;
  const stage = bracketStages(o)[index]!;
  const b = t.bracket!;
  let players = t.players;
  let arrivals = t.arrivals;
  let entrants: number[];
  if (stage.flight === null) {
    // Every section winner of the days before.
    const lastRound = (s: BracketStage) => s.rounds[s.rounds.length - 1]!.round;
    const before = bracketStages(o).filter((s) => s.day === bracketStages(o)[index - 1]!.day);
    entrants = b.matches.filter((m) => before.some((s) => s.index === m.stage && m.round === lastRound(s))).map((m) => m.winner!);
  } else if (index === 0) {
    entrants = players.map((p) => p.id);
  } else {
    // This flight's booked entries, then newcomers (people with no entry yet, never you) to fill it.
    const booked = arrivals.filter((a) => a.flight === stage.flight).slice(0, stage.entrants);
    arrivals = arrivals.filter((a) => !booked.includes(a));
    const entered = new Set(players.map((p) => p.person));
    for (const a of booked) entered.add(a.person);
    const fresh: Arrival[] = [];
    for (let p = 0; booked.length + fresh.length < stage.entrants; p++) {
      if (p === o.heroId || entered.has(p)) continue;
      fresh.push({ person: p, entry: 1, flight: stage.flight, atMs: clockMs });
    }
    const added = [...booked, ...fresh].map((a, k): TourPlayer => ({
      id: players.length + k,
      person: a.person,
      entry: a.entry,
      flight: stage.flight!,
      name: entryName(o.names[a.person] ?? `Player ${a.person + 1}`, a.entry),
      stack: stage.rounds[0]!.startingStack,
      isHero: a.person === o.heroId,
    }));
    players = [...players, ...added];
    entrants = added.map((p) => p.id);
  }
  const rng = createRng((o.seed ^ Math.imul(index + 1, 0x2545f491)) >>> 0);
  const draw = shuffled(entrants, rng);
  const matches = b.matches.slice();
  for (let section = 0; section < stage.sections; section++) {
    stage.rounds.forEach((round, k) => {
      const count = stage.sectionSize / 2 ** (k + 1);
      for (let slot = 0; slot < count; slot++) {
        const at = section * stage.sectionSize + slot * 2;
        matches.push({
          stage: index,
          section,
          round: round.round,
          slot,
          players: k === 0 ? [draw[at]!, draw[at + 1]!] : [null, null],
          table: null,
          winner: null,
          startMs: null,
          endMs: null,
        });
      }
    });
  }
  const events: TourEvent[] = [];
  // Into the money: the day the field is down to the places paid.
  if (stage.flight === null && draw.length <= t.payouts.length && !t.events.some((e) => e.type === "money")) events.push({ type: "money", clockMs });
  const drawn: Tournament = {
    ...t,
    players,
    arrivals,
    events: events.length ? [...t.events, ...events] : t.events,
    bracket: { ...b, stage: index, draws: b.draws.map((d, i) => (i === index ? draw : d)), matches },
  };
  return seatMatches(drawn, clockMs);
}

/**
 * Seats every match whose two players are known and which hasn't started:
 * at the table where one of them waits (the lower-numbered, the other moving
 * over and their table breaking), or a new table. Both start on the round's
 * stack; the match starts when the later of them is free (`dayStartMs` at the
 * start of a day), and the button is drawn.
 */
/** How long a flight's late seat waits: the first round's level 1. */
export const bracketLateMs = (round: Pick<BracketRound, "levels">, fallbackMs = 20 * 60_000) => round.levels[0]?.ms ?? fallbackMs;

/** The flight's late seat: its last first-round match (highest section, then slot). */
function isLateSeat(matches: readonly BracketMatch[], m: BracketMatch): boolean {
  const firsts = matches.filter((x) => x.stage === m.stage && x.round === m.round);
  const last = firsts.reduce((a, x) => (x.section > a.section || (x.section === a.section && x.slot > a.slot) ? x : a));
  return last === m;
}

function seatMatches(t: Tournament, dayStartMs: number): Tournament {
  const b = t.bracket!;
  let next = t;
  let matches = b.matches;
  b.matches.forEach((m, id) => {
    if (m.table !== null || m.winner !== null || m.players[0] === null || m.players[1] === null) return;
    const [p0, p1] = m.players as [number, number];
    const at = [tableOf(next, p0), tableOf(next, p1)];
    const fed = matches.filter((x) => x.stage === m.stage && x.section === m.section && x.round === m.round - 1 && (x.slot === m.slot * 2 || x.slot === m.slot * 2 + 1));
    const round = t.options.bracket!.rounds[m.round - 1]!;
    // A Day 1 flight's last first-round match holds its seat open for its first level: someone
    // registering a little late (you) can still take it. Nobody comes, and it starts then.
    // (Not a match you're already in: yours starts on time.)
    const yours = [p0, p1].some((p) => next.players[p]!.isHero || next.players[p]!.person === t.options.heroId);
    const lateSeat = !fed.length && !yours && bracketStages(t.options)[m.stage]!.flight !== null && isLateSeat(matches, m);
    const startMs = fed.length ? Math.max(...fed.map((x) => x.endMs ?? 0)) : dayStartMs + (lateSeat ? bracketLateMs(round) : 0);
    let tables = next.tables.slice();
    const events: TourEvent[] = [];
    const live = at.filter((x): x is number => x !== null).sort((x, y) => x - y);
    let tableId: number;
    if (live.length > 0) {
      tableId = live[0]!;
      // The other player's table breaks; they move over.
      for (const other of live.slice(1)) {
        const mover = tables[other]!.chairs.find((c) => c !== null)!;
        tables[other] = { ...tables[other]!, chairs: tables[other]!.chairs.map(() => null), broken: true };
        events.push({ type: "move", player: mover, from: other, to: tableId, chair: 1, clockMs: startMs });
      }
    } else {
      tableId = tables.length;
      tables.push(emptyTable(tableId, 2, bracketStages(t.options)[m.stage]!.flight ?? 0));
      events.push({ type: "newTable", table: tableId, clockMs: startMs });
    }
    const here = tables[tableId]!;
    // Whoever already sits here keeps their chair.
    const keep = here.chairs.find((c) => c === p0 || c === p1) ?? null;
    const chairs = keep === null ? [p0, p1] : here.chairs[0] === keep ? [keep, keep === p0 ? p1 : p0] : [keep === p0 ? p1 : p0, keep];
    tables[tableId] = {
      ...here,
      flight: bracketStages(t.options)[m.stage]!.flight ?? 0,
      chairs,
      buttonChair: -1,
      smallBlindChair: -1,
      bigBlindChair: -1,
      clockMs: Math.max(startMs, here.clockMs),
      levelIndex: 0,
      handForHandHands: 0,
      broken: false,
      match: id,
    };
    events.push({ type: "match", match: id, table: tableId, clockMs: startMs });
    const players = next.players.slice();
    for (const p of [p0, p1]) players[p] = { ...players[p]!, stack: round.startingStack };
    matches = matches.map((x, i) => (i === id ? { ...x, table: tableId, startMs: Math.max(startMs, here.clockMs) } : x));
    next = { ...next, tables, players, events: [...next.events, ...events] };
    tables = [];
  });
  return matches === b.matches ? next : { ...next, bracket: { ...next.bracket!, matches } };
}

/**
 * A finished hand at a match table: the loser is out, placed by round (everyone
 * out in an earlier round finishes below everyone out in a later one), and the
 * winner goes on to their next match in the section (waiting at this table
 * until it is seated).
 */
function bracketBusts(t: Tournament, table: TableState, busted: readonly number[], clockMs: number, events: TourEvent[]): { bustOrder: readonly number[]; bracket: BracketState } {
  const b = t.bracket!;
  if (busted.length === 0 || table.match === undefined) return { bustOrder: t.bustOrder, bracket: b };
  const m = b.matches[table.match]!;
  const winner = m.players.find((p) => p !== null && !busted.includes(p)) ?? null;
  const bustOrder = t.bustOrder.slice();
  const bustRound = { ...b.bustRound };
  for (const id of busted) {
    let at = 0;
    while (at < bustOrder.length && (bustRound[bustOrder[at]!] ?? 0) <= m.round) at++;
    bustOrder.splice(at, 0, id);
    bustRound[id] = m.round;
    events.push({ type: "bust", player: id, place: t.players.length - at, table: table.id, clockMs });
  }
  const matches = b.matches.map((x, i) => (i === table.match ? { ...x, winner, endMs: clockMs } : x));
  // Into the next match of the section.
  const nextIndex = matches.findIndex((x) => x.stage === m.stage && x.section === m.section && x.round === m.round + 1 && x.slot === m.slot >> 1);
  if (nextIndex >= 0 && winner !== null) {
    const nm = matches[nextIndex]!;
    const ps = nm.players.slice();
    ps[m.slot & 1] = winner;
    matches[nextIndex] = { ...nm, players: ps };
  }
  return { bustOrder, bracket: { ...b, matches, bustRound } };
}

/**
 * Between hands in a bracket: seats matches that are ready, and once every
 * section of the day has its survivor, ends the day and makes the next day's
 * draw (survivors of an earlier flight wait at their tables until Day 2).
 * Returns the same object when nothing changed.
 */
function organiseBracket(t: Tournament): Tournament {
  let next = seatMatches(t, t.dayStartMs);
  const b = next.bracket!;
  const stages = bracketStages(next.options);
  const stage = stages[b.stage]!;
  const lastRound = stage.rounds[stage.rounds.length - 1]!.round;
  const finals = b.matches.filter((m) => m.stage === b.stage && m.round === lastRound);
  if (b.stage + 1 < stages.length && finals.length > 0 && finals.every((m) => m.winner !== null) && activeTables(next).every(idle)) {
    const clockMs = Math.max(next.dayStartMs, ...finals.map((m) => m.endMs ?? 0));
    next = {
      ...next,
      day: next.day + 1,
      dayStartMs: clockMs,
      events: [...next.events, { type: "dayEnd", day: next.day, playersLeft: playersLeft(next), tables: activeTables(next).length, redrawn: true, clockMs }],
    };
    next = drawStage(next, b.stage + 1, clockMs);
  }
  // Registration closes once the last flight is drawn and every newcomer's first match has begun (no place left to take).
  const lastFlight = stages.filter((x) => x.flight !== null).pop()!;
  if (next.registrationOpen && next.bracket!.stage >= lastFlight.index && swappable(next, lastFlight.index) === null) {
    next = { ...next, registrationOpen: false, events: [...next.events, { type: "registrationClosed", entries: next.players.length, clockMs: tournamentClock(next) }] };
  }
  return next;
}

/** Whether a flight of a bracket still takes entries: its draw is still to be made, or a newcomer's first match hasn't started. */
function bracketOpen(t: Tournament, flight: number): boolean {
  const b = t.bracket!;
  const stage = bracketStages(t.options).find((s) => s.flight === flight);
  if (!stage || !t.registrationOpen && b.stage >= stage.index) return false;
  if (b.stage < stage.index) return true;
  return b.stage === stage.index && swappable(t, stage.index) !== null;
}

/** Of a stage's newcomers whose first match hasn't dealt a hand, the latest person's entry (they give up their place), or null. */
function swappable(t: Tournament, stage: number): number | null {
  const b = t.bracket!;
  let best: number | null = null;
  for (const m of b.matches) {
    if (m.stage !== stage || m.table === null || t.tables[m.table]!.tableHands > 0 || m.winner !== null) continue;
    for (const id of m.players) {
      const p = id === null ? undefined : t.players[id];
      if (!p || p.entry !== 1 || p.isHero || p.person === t.options.heroId) continue;
      if (best === null || p.person > t.players[best]!.person) best = id;
    }
  }
  return best;
}

/**
 * An entry into a bracket's flight: booked for its draw if that is still to
 * come, else in place of a newcomer whose first match hasn't started (they
 * leave the event, never having played a hand).
 */
function enterBracket(t: Tournament, person: number, entry: number, flight: number, atMs?: number): Tournament {
  const stage = bracketStages(t.options).find((s) => s.flight === flight)!;
  if (t.bracket!.stage < stage.index) return { ...t, arrivals: withArrival(t.arrivals, { person, entry, flight, atMs: tournamentClock(t) }) };
  const id = swappable(t, stage.index)!;
  const players = t.players.slice();
  players[id] = { ...players[id]!, person, entry, name: entryName(t.options.names[person] ?? `Player ${person + 1}`, entry), isHero: person === t.options.heroId };
  // Entries are counted as they are added: one changed in place is counted afresh.
  seatedCounts.delete(t.options);
  seatedCounts.delete(t.players);
  // Taking the flight's late seat: its match starts when you sit down, not when the seat would have given up waiting.
  const at = tableOf(t, id)!;
  const table = t.tables[at]!;
  let tables = t.tables;
  let bracket = t.bracket!;
  if (atMs !== undefined && table.match !== undefined && atMs < table.clockMs) {
    const startMs = Math.max(atMs, t.dayStartMs);
    tables = t.tables.map((x) => (x.id === at ? { ...x, clockMs: startMs } : x));
    bracket = { ...bracket, matches: bracket.matches.map((m, i) => (i === table.match ? { ...m, startMs } : m)) };
  }
  return { ...t, players, tables, bracket, events: [...t.events, { type: "register", player: id, table: at, chair: table.chairs.indexOf(id), clockMs: tournamentClock(t), entry }] };
}

/** What a player in a match knows: a heads-up match for its stacks, nothing paid until it's won (no ICM). */
function bracketInfo(t: Tournament, player: number): TournamentInfo {
  const at = tableOf(t, player);
  const m = at === null ? null : matchAt(t, at);
  const round = t.options.bracket!.rounds[(m?.round ?? 1) - 1]!;
  const chipsInPlay = round.startingStack * 2;
  return {
    playersLeft: 2,
    placesPaid: 0,
    averageStack: round.startingStack,
    nextPayJump: 0,
    chipsInPlay,
    level: (at === null ? 0 : t.tables[at]!.levelIndex) + 1,
    payouts: [],
    reEntryLeftMs: undefined,
    reEntryChance: 0,
    bountyChips: 0,
  };
}

/**
 * Gets a bracket table ready to deal: the other matches play on (the one
 * furthest behind on its clock first) until this table's next match is
 * seated, or it breaks (its player moved to their next match's table).
 */
function readyBracketTable(t: Tournament, tableId: number, decide: Decider): Tournament {
  let next = organise(t);
  for (let guard = 0; guard < 2_000_000 && !canDeal(next, tableId) && !isTournamentOver(next); guard++) {
    const mine = next.tables[tableId]!;
    if (mine.broken || (mine.hand && !mine.result)) break;
    let moved = false;
    for (const x of behindFirst(activeTables(next).filter((x) => x.id !== tableId))) {
      const stepped = stepTable(next, x.id, decide, true);
      if (stepped) {
        next = stepped;
        moved = true;
        break;
      }
    }
    if (!moved) break;
  }
  return next;
}

/**
 * Dealer's Choice (#20, #27) and Pick Your PLO (#91): the player whose turn it
 * is calls the game, from the event's list, for one orbit (a hand for each
 * player dealt in), and the right to call passes one seat to the left.
 *
 * How the WSOP runs it (PokerNews and PokerListings, 2014 to 2026): the
 * player on the button picks from a list of pre-approved games (20 in the
 * Dealer's Choice events since 2016) and it is played for an orbit. Pick Your
 * PLO is the same with Omaha games only.
 *
 * What players weigh when they call a game (PokerNews' Dealer's Choice
 * guide): their own strongest games, the weakest games of the opponents at
 * the table, and their stack and the blinds. No public source counts which
 * games get called, so the weights below are a model, not data. They follow
 * what those guides and players say:
 *  - Skill first. An expert calls a game from their specialty, nearly
 *    always; everyone else leans on their feel for each family and on what
 *    they know. Weaker players stay with Hold'em and PLO; strong players
 *    happily call the exotic games where their edge is biggest.
 *  - Some games are rarely called (Badacey, Badeucy, Limit Omaha; No-Limit
 *    Hold'em, the game everyone plays every day), some often (PLO, 2-7
 *    Triple Draw, Badugi, PLO Hi-Lo).
 *  - Stack depth: short stacks call no-limit games, where a shove has fold
 *    equity; deep stacks with an edge call the big-bet games, where skill
 *    pays most.
 *  - Their place at the table: the big stack bullies in the big-bet games;
 *    a middling stack near the bubble calls limit and split-pot games, where
 *    nobody can put them to the test in one bet.
 *  - Hand length: near the bubble a short stack calls the slow games (Stud,
 *    the triple draws) so fewer hands go by while others bust; the big stack
 *    calls quick ones to play more pots.
 *  - Players at the table: heads-up and short-handed favour Hold'em, PLO
 *    and the triple draws; a full table is hard on the triple draws (the
 *    deck runs out) and on the split games heads-up.
 *
 * Each player's taste (`gameAffinities`) is fixed: it comes from who they are
 * (badges, feel, skill) plus a steady personal lean for each game, so every
 * player has a favourite. The situation only moves things in steps (short,
 * middling or deep; short, average or big at the table; heads-up, short-
 * handed or full; near the bubble or not), so a player calls the same game
 * every time until their stack or the table changes enough to change a step.
 */
import { isDrawGame, isHiLo } from "../engine/games";
import { isStud } from "../engine/stud";
import type { Player } from "../players/createPlayer";
import { expertiseOf, specialtyOf } from "../players/expertise";
import { kindOf, normalizeRotation, type RotationEntry, type RotationGame } from "./mixed";

/**
 * How often each game gets called, everything else equal: the WSOP list's
 * favourites up, the games players say are seldom seen down.
 */
const POPULARITY: Record<string, number> = {
  NLH: -0.3, LHE: -0.1, PLH: -0.1,
  PLO: 0.1, PLO8: 0.15, O8: -0.2, LO: -0.35, "BIG O": 0.2, PLO5: 0.1, "PLO DB": 0.1, "PLO5 DB": 0.05,
  STUD: 0, STUD8: 0.1, STUDHL: -0.2, RAZZ: 0, RAZZ27: -0.3,
  "27NL": 0.1, "27TD": 0.4, PL27TD: 0.25, A5TD: 0.05, BADUGI: 0.35, BADEUCY: -0.3, BADACEY: -0.4, "5CD": -0.1,
};

/** How well the everyday player knows each game: they fall back on these when nothing else decides. */
const FAMILIARITY: Record<string, number> = {
  NLH: 1, PLO: 0.6, PLO5: 0.5, "PLO DB": 0.45, "PLO5 DB": 0.35, LHE: 0.6, PLH: 0.5, PLO8: 0.5, O8: 0.4, "BIG O": 0.4,
  STUD: 0.4, "27TD": 0.4, RAZZ: 0.35, STUD8: 0.35, LO: 0.3, BADUGI: 0.3, "27NL": 0.3,
  A5TD: 0.25, PL27TD: 0.25, "5CD": 0.2, STUDHL: 0.15, RAZZ27: 0.15, BADEUCY: 0.1, BADACEY: 0.1,
};

/**
 * How long a hand of each game takes, against a Hold'em hand: streets, draws,
 * cards pitched and split pots read (estimates from the pace of each game).
 */
export function handLength(g: Pick<RotationGame, "game" | "code" | "doubleBoard">): number {
  return baseLength(g) + (g.doubleBoard ? 0.1 : 0);
}

function baseLength(g: Pick<RotationGame, "game" | "code">): number {
  switch (g.game) {
    case "holdem": return 1;
    case "omaha": case "omaha5": return 1.05;
    case "omaha8": case "bigO": return 1.15;
    case "stud": case "razz": case "razz27": return 1.2;
    case "stud8": case "studHL": return 1.3;
    case "draw27": return 0.85;
    case "draw5": return 1.15;
    case "badeucy": case "badacey": return 1.4;
    default: return isDrawGame(g.game) ? 1.3 : 1;
  }
}

/** A steady number in [0, 1) from a player's id and a game (each player's own lean). */
function hash01(id: number, code: string): number {
  let h = Math.imul(id + 0x632be5ab, 0x9e3779b1);
  for (let i = 0; i < code.length; i++) h = Math.imul(h ^ code.charCodeAt(i), 0x85ebca77);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4_294_967_296;
}

/** What an expert's specialty is worth: well above anything the situation can do. */
export const EXPERT_PULL = 2;
/** The spread of each player's own lean per game (a favourite among games they're equally good at). */
export const PERSONAL_LEAN = 0.45;

/**
 * A player's taste for each game in the list, fixed for the event: their
 * badges and feel, how well they know the game (weaker players more so),
 * how often it gets called, and their own lean. Higher is better.
 */
export function gameAffinities(p: Pick<Player, "id" | "overall" | "skills">, games: readonly RotationGame[]): number[] {
  const e = expertiseOf(p);
  const skill = Math.max(-2, Math.min(2, (p.overall - 43.8) / 18.4));
  return games.map((g) => {
    const spec = specialtyOf(g.game);
    let a = POPULARITY[g.code] ?? 0;
    if (e[spec]) a += EXPERT_PULL;
    else if (isStud(g.game)) a += 0.7 * e.studFeel;
    else if (isDrawGame(g.game) && g.game !== "draw5") a += 0.7 * e.drawFeel;
    else if (spec === "omaha" || spec === "omahaHiLo") a += 0.7 * e.omahaFeel;
    // Comfort: a weak player sticks to what they know; a strong one doesn't need to.
    a += (FAMILIARITY[g.code] ?? 0.2) * Math.max(0, 0.45 - 0.4 * skill);
    a += PERSONAL_LEAN * (2 * hash01(p.id, g.code) - 1);
    return Math.round(a * 100) / 100;
  });
}

/** Where the player calling the game stands. */
export interface ChoiceSpot {
  /** Their chips in big blinds (the level's no-limit big blind). */
  readonly stackBb: number;
  /** The average of the others' stacks at the table, in big blinds. */
  readonly othersAvgBb: number;
  /** The biggest stack among the others, in big blinds (how deep it can play). */
  readonly othersMaxBb: number;
  /** Players dealt in. */
  readonly players: number;
  /** Near the money (or hand-for-hand). */
  readonly bubble: boolean;
}

export type DepthStep = "short" | "middling" | "deep";
export type RoleStep = "short" | "average" | "big";
export type SizeStep = "headsUp" | "shortHanded" | "full";

/** The situation in steps: the choice moves only when one of these does. */
export function stepsOf(s: ChoiceSpot): { depth: DepthStep; role: RoleStep; size: SizeStep; bubble: boolean } {
  const effective = Math.min(s.stackBb, Math.max(s.othersMaxBb, 1));
  const depth: DepthStep = effective <= 15 ? "short" : effective <= 40 ? "middling" : "deep";
  const ratio = s.othersAvgBb > 0 ? s.stackBb / s.othersAvgBb : 1;
  const role: RoleStep = ratio < 0.6 ? "short" : ratio >= 1.6 ? "big" : "average";
  const size: SizeStep = s.players <= 2 ? "headsUp" : s.players <= 4 ? "shortHanded" : "full";
  return { depth, role, size, bubble: s.bubble };
}

/** How the situation moves one game, given the caller's edge in it over the table. */
function situational(g: RotationGame, steps: ReturnType<typeof stepsOf>, edge: number): number {
  const kind = kindOf(g);
  const noLimit = kind === "nl" || (kind === "draw" && !g.potLimit);
  const bigBet = kind === "nl" || kind === "pl" || kind === "draw";
  const fixed = kind === "limit" || kind === "stud";
  // Split pots (hi-lo, or two boards) take the edge off the swings.
  const split = isHiLo(g.game) || !!g.doubleBoard;
  const tripleDraw = isDrawGame(g.game) && g.game !== "draw27" && g.game !== "draw5";
  const slow = handLength(g) - 1;
  let s = 0;
  // Depth: short wants a shove with fold equity; deep and better than the table wants big bets.
  if (steps.depth === "short") s += noLimit ? 0.7 : kind === "pl" ? 0.2 : -0.2;
  else if (steps.depth === "deep" && bigBet) s += 0.15 + Math.max(-0.3, Math.min(0.6, 0.4 * edge));
  // The table: the big stack bullies in big-bet games; near the bubble a middling stack hides in limit and split pots.
  if (steps.role === "big") s += bigBet ? 0.4 : split ? -0.1 : 0;
  if (steps.bubble) {
    if (steps.role === "average") s += (fixed ? 0.4 : bigBet ? -0.3 : 0) + (split ? 0.15 : 0);
    // Hand length: the short stack stalls in slow games; the big stack wants more hands.
    if (steps.role === "short" || steps.depth === "short") s += 1.5 * slow;
    if (steps.role === "big") s -= 1.2 * slow;
  }
  // Players at the table.
  if (steps.size === "headsUp") s += (g.game === "holdem" || g.game === "omaha" ? 0.3 : 0) + (tripleDraw ? 0.2 : 0) + (isStud(g.game) ? -0.3 : 0) + (split ? -0.2 : 0);
  else if (steps.size === "shortHanded") s += tripleDraw ? 0.2 : 0;
  else if (tripleDraw) s -= 0.2;
  return s;
}

/** How much a caller's edge over the table counts, at any depth. */
export const EDGE_WEIGHT = 0.5;

/**
 * Each game's score for the player calling it: their taste, their edge over
 * the others at the table (the others' average taste), and the situation.
 */
export function choiceScores(
  games: readonly RotationGame[],
  mine: readonly number[] | null,
  others: readonly (readonly number[] | null)[],
  spot: ChoiceSpot,
): number[] {
  const steps = stepsOf(spot);
  const known = others.filter((o): o is readonly number[] => !!o && o.length === games.length);
  return games.map((g, i) => {
    const own = mine?.[i] ?? POPULARITY[g.code] ?? 0;
    const field = known.length ? known.reduce((t, o) => t + o[i]!, 0) / known.length : own;
    const edge = own - field;
    return own + EDGE_WEIGHT * edge + situational(g, steps, edge);
  });
}

/** The game a player calls: the best score (ties to the first in the list). */
export function chooseGame(
  games: readonly RotationGame[],
  mine: readonly number[] | null,
  others: readonly (readonly number[] | null)[],
  spot: ChoiceSpot,
): number {
  const scores = choiceScores(games, mine, others, spot);
  let best = 0;
  for (let i = 1; i < scores.length; i++) if (scores[i]! > scores[best]! + 1e-9) best = i;
  return best;
}

/**
 * A Dealer's Choice event's options with every bot's taste filled in, by
 * person (null for you, or anyone without a profile). Other events come back as they are.
 */
export function withChoicePrefs<O extends { readonly rotation?: readonly (string | RotationGame)[]; readonly dealersChoice?: { readonly prefs?: readonly (readonly number[] | null)[] }; readonly limit?: boolean; readonly potLimit?: boolean }>(
  options: O,
  people: readonly (Pick<Player, "id" | "overall" | "skills"> | null)[],
): O {
  if (!options.dealersChoice || !options.rotation?.length) return options;
  const games = normalizeRotation(options.rotation as RotationEntry[], options);
  return { ...options, dealersChoice: { ...options.dealersChoice, prefs: people.map((p) => (p ? gameAffinities(p, games) : null)) } };
}

/** Your results in one game, from your recorded hands: hands dealt and big blinds won. */
export interface GameRecord {
  readonly hands: number;
  readonly bbWon: number;
}

/** Hands before your own results count fully: fewer, and they're pulled toward break-even (a few hands say little). */
export const RECORD_SHRINK = 400;
/** Big blinds per 100 hands worth one point of taste (an expert's specialty is two). */
export const RECORD_BB100_PER_POINT = 8;
/** The most your results can move a game, either way. */
export const RECORD_PULL_MAX = 1.5;

/** Your results in a game as big blinds per 100 hands, pulled toward 0 for a small sample. */
export function shrunkBb100(r: GameRecord | undefined): number {
  if (!r || r.hands <= 0) return 0;
  return ((100 * r.bbWon) / r.hands) * (r.hands / (r.hands + RECORD_SHRINK));
}

/**
 * Your taste for each game, as the bots have theirs: how often it gets called,
 * moved by how you've done in it (`records`, keyed by `variantOf`'s name).
 */
export function recordAffinities(games: readonly RotationGame[], records: ReadonlyMap<string, GameRecord>, keyOf: (g: RotationGame) => string): number[] {
  return games.map((g) => {
    const pull = Math.max(-RECORD_PULL_MAX, Math.min(RECORD_PULL_MAX, shrunkBb100(records.get(keyOf(g))) / RECORD_BB100_PER_POINT));
    return Math.round(((POPULARITY[g.code] ?? 0) + pull) * 100) / 100;
  });
}

/**
 * Markers of good play: the habits that set strong players apart, measured the
 * same way for everyone at your tables (every hand record has every player's
 * actions), so "what good players do" comes from the strongest players you've
 * actually sat with, game by game, not from a book.
 *
 * Each marker is a rate: how often something happened, of the times it could
 * have (a "chance"). Players are told apart by name and rated by the player
 * pool's Overall; your rate is set against the strongest fifth of the
 * opponents you've met and the weakest, and where you sit between them says
 * where to improve.
 */
import type { HandLog, HandPlayerRow } from "../engine/handLog";
import type { Street } from "../engine/betting";
import type { GameKind } from "../engine/games";
import { isStud } from "../engine/stud";
import { isDrawGame } from "../engine/games";
import { statGame, baseGame, type HandRow } from "./handRows";
import { streetsFor } from "./deepStats";

export type MarkerGroup = "First street" | "Later streets" | "Showdown" | "Last street" | "The draw" | "Stud";

export interface MarkerDef {
  readonly id: string;
  readonly label: string;
  readonly group: MarkerGroup;
  /** What it counts, in a line. */
  readonly what: string;
  /** For games where it applies. */
  readonly applies: (game: GameKind) => boolean;
  /** An average rather than a share (cards drawn): shown as a number, not a percentage. */
  readonly average?: boolean;
}

const all = () => true;
const positional = (g: GameKind) => !isStud(g);
const draws = (g: GameKind) => isDrawGame(g);
const stud = (g: GameKind) => isStud(g);

export const MARKERS: readonly MarkerDef[] = [
  { id: "vpip", label: "Played the hand", group: "First street", what: "Put chips in by choice on the first betting round (not a blind or the bring-in)", applies: all },
  { id: "raise1", label: "Raised first street", group: "First street", what: "Raised (or completed) on the first betting round, of hands dealt", applies: all },
  { id: "open", label: "Opened when folded to", group: "First street", what: "Raised when nobody had come in yet, rather than call or fold", applies: all },
  { id: "steal", label: "Stole from late position", group: "First street", what: "Raised from the cutoff, button or small blind when folded to", applies: positional },
  { id: "reraise", label: "Re-raised", group: "First street", what: "Raised again when facing a raise on the first round", applies: all },
  { id: "foldToReraise", label: "Folded to a re-raise", group: "First street", what: "After raising, folded when raised again", applies: all },
  { id: "deadPlay", label: "Played into dead cards", group: "Stud", what: "Played on when two or more of your first three cards' ranks were showing elsewhere", applies: stud },
  { id: "cbet", label: "Followed through", group: "Later streets", what: "The first-round raiser, first to bet on the next round: bet (a continuation bet)", applies: all },
  { id: "foldToCbet", label: "Folded to a follow-through", group: "Later streets", what: "Facing the first-round raiser's bet on the next round: folded", applies: all },
  { id: "aggression", label: "Aggression", group: "Later streets", what: "After the first round: bets and raises, of bets, raises, calls and folds", applies: all },
  { id: "wtsd", label: "Went to showdown", group: "Showdown", what: "Of hands that saw the second betting round: reached the showdown", applies: all },
  { id: "wsd", label: "Won at showdown", group: "Showdown", what: "Of showdowns: won chips", applies: all },
  { id: "wwsf", label: "Won after the first round", group: "Showdown", what: "Of hands that saw the second betting round: won chips, showdown or not", applies: all },
  { id: "valueBet", label: "Bet the strong hands", group: "Last street", what: "Last round, first in with a top-quarter hand (for this game, at that point): bet", applies: all },
  { id: "bluffShare", label: "Bets that were bluffs", group: "Last street", what: "Last round: bets and raises made with a bottom-40% hand, of all bets and raises", applies: all },
  { id: "lightCall", label: "Called with weak hands", group: "Last street", what: "Last round: calls made with a bottom-40% hand, of all calls", applies: all },
  { id: "pat", label: "Stood pat at the first draw", group: "The draw", what: "Drew no cards at the first draw", applies: draws },
  { id: "drawn", label: "Cards drawn at the first draw", group: "The draw", what: "Average cards drawn at the first draw", applies: draws, average: true },
];
export const MARKER_GROUPS: readonly MarkerGroup[] = ["First street", "Stud", "Later streets", "Showdown", "Last street", "The draw"];

/** Successes and chances (for an average: the sum and the count). */
export interface Tally {
  hits: number;
  chances: number;
}
export type Tallies = Record<string, Tally>;
const emptyTallies = (): Tallies => Object.fromEntries(MARKERS.map((m) => [m.id, { hits: 0, chances: 0 }]));
const add = (t: Tallies, id: string, hit: boolean | number) => {
  const x = t[id]!;
  x.chances++;
  x.hits += typeof hit === "number" ? hit : hit ? 1 : 0;
};

/** A name without the " #2" that tells two players of the same name apart. */
export const baseName = (name: string) => name.replace(/ #\d+$/, "");

const VOLUNTARY = new Set(["call", "bet", "raise"]);
const AGGRESSIVE = new Set(["bet", "raise"]);
const LATE = new Set(["CO", "BTN", "SB", "BTN/SB"]);
const rankOf = (card: string) => card[0]!;

/** Where hand strengths fall on a game's last round: the bottom 40% and top 25% marks. */
export interface Cuts {
  readonly low: number;
  readonly high: number;
}
function lastStreetCuts(logs: readonly HandLog[], last: Street): Cuts {
  const xs: number[] = [];
  for (const log of logs) for (const a of log.actions) if (a.street === last && a.action !== "draw") xs.push(a.handStrength);
  if (xs.length < 20) return { low: 0.4, high: 0.75 };
  xs.sort((a, b) => a - b);
  return { low: xs[Math.floor(xs.length * 0.4)]!, high: xs[Math.floor(xs.length * 0.75)]! };
}

/** Every marker for every player in one hand. */
function tallyHand(log: HandLog, game: GameKind, cuts: Cuts, into: (p: HandPlayerRow) => Tallies): void {
  const streets = streetsFor(game);
  const s1 = streets[0]!;
  const s2 = streets[1];
  const last = streets[streets.length - 1]!;
  const acts = log.actions.slice().sort((a, b) => a.actionIndex - b.actionIndex);
  const bet = acts.filter((a) => a.action !== "draw");
  const first = bet.filter((a) => a.street === s1);
  const later = s2 ? bet.filter((a) => streets.indexOf(a.street) >= 1) : [];
  const beyondFirst = later.length > 0 || log.players.some((p) => p.wentToShowdown);
  // The first round's last aggressor (for following through).
  const aggressor = [...first].reverse().find((a) => AGGRESSIVE.has(a.action))?.seat;
  const second = s2 ? bet.filter((a) => a.street === s2) : [];
  const firstBetOn2 = second.find((a) => AGGRESSIVE.has(a.action));
  // Stud: each player's door card (the third card), for dead cards.
  const doors = isStud(game) ? new Map(log.players.map((p) => [p.seat, p.holeCards.split(" ")[2] ?? ""])) : null;

  for (const p of log.players) {
    const t = into(p);
    const mine1 = first.filter((a) => a.seat === p.seat && a.action !== "bringIn");
    add(t, "vpip", mine1.some((a) => VOLUNTARY.has(a.action)));
    add(t, "raise1", mine1.some((a) => AGGRESSIVE.has(a.action)));
    const start = mine1[0];
    if (start) {
      const before = first.filter((a) => a.actionIndex < start.actionIndex && a.seat !== p.seat);
      const someoneIn = before.some((a) => VOLUNTARY.has(a.action));
      if (!someoneIn) {
        add(t, "open", AGGRESSIVE.has(start.action));
        if (positional(game) && LATE.has(p.position)) add(t, "steal", AGGRESSIVE.has(start.action));
      }
      const facing = mine1.find((a) => first.some((b) => b.actionIndex < a.actionIndex && b.seat !== p.seat && AGGRESSIVE.has(b.action)));
      if (facing && !mine1.some((a) => a.actionIndex < facing.actionIndex && AGGRESSIVE.has(a.action))) add(t, "reraise", facing.action === "raise");
      const myRaise = mine1.find((a) => AGGRESSIVE.has(a.action));
      if (myRaise) {
        const reply = mine1.find((a) => a.actionIndex > myRaise.actionIndex && first.some((b) => b.actionIndex > myRaise.actionIndex && b.actionIndex < a.actionIndex && b.seat !== p.seat && AGGRESSIVE.has(b.action)));
        if (reply) add(t, "foldToReraise", reply.action === "fold");
      }
    }
    if (doors) {
      const mine = p.holeCards.split(" ").slice(0, 3).map(rankOf);
      const showing = [...doors].filter(([seat]) => seat !== p.seat).map(([, c]) => (c ? rankOf(c) : ""));
      const dead = showing.filter((r) => r && mine.includes(r)).length;
      if (dead >= 2 && mine1.length) add(t, "deadPlay", mine1.some((a) => VOLUNTARY.has(a.action)));
    }
    // The next round.
    if (s2) {
      const mine2 = second.filter((a) => a.seat === p.seat);
      if (aggressor === p.seat && mine2[0] && mine2[0].toCall === 0) add(t, "cbet", AGGRESSIVE.has(mine2[0].action));
      if (firstBetOn2 && firstBetOn2.seat === aggressor && aggressor !== p.seat) {
        const reply = mine2.find((a) => a.actionIndex > firstBetOn2.actionIndex);
        if (reply) add(t, "foldToCbet", reply.action === "fold");
      }
      for (const a of later) if (a.seat === p.seat && a.action !== "check") add(t, "aggression", AGGRESSIVE.has(a.action));
    }
    // Showdown.
    const sawSecond = beyondFirst && p.foldedOn !== s1;
    if (sawSecond) {
      add(t, "wtsd", p.wentToShowdown);
      add(t, "wwsf", p.wonAPot);
    }
    if (p.wentToShowdown) add(t, "wsd", p.wonAPot);
    // The last round, by how strong the hand was there.
    if (streets.length > 1) {
      const mineLast = bet.filter((a) => a.street === last && a.seat === p.seat);
      const lead = mineLast[0];
      if (lead && lead.toCall === 0 && lead.handStrength >= cuts.high) add(t, "valueBet", AGGRESSIVE.has(lead.action));
      for (const a of mineLast) {
        if (AGGRESSIVE.has(a.action)) add(t, "bluffShare", a.handStrength < cuts.low);
        if (a.action === "call") add(t, "lightCall", a.handStrength < cuts.low);
      }
    }
    // The draw.
    if (isDrawGame(game)) {
      const d = acts.find((a) => a.seat === p.seat && a.action === "draw");
      if (d) {
        add(t, "pat", (d.drew ?? 0) === 0);
        add(t, "drawn", d.drew ?? 0);
      }
    }
  }
}

/** A rating for a player's name (the pool's Overall), or undefined when unknown. */
export type RatingOf = (name: string) => number | undefined;

export interface PlayerTallies {
  readonly name: string;
  readonly rating: number | undefined;
  readonly hands: number;
  readonly tallies: Tallies;
}

/** Every marker for you and for each opponent, over one game's hands. */
export function tallyPlayers(rows: readonly HandRow[], game: GameKind, ratingOf: RatingOf): { hero: Tallies; heroHands: number; opponents: PlayerTallies[] } {
  const logs = rows.filter((r) => r.log && baseGame(statGame(r)) === game).map((r) => r.log!);
  const streets = streetsFor(game);
  const cuts = lastStreetCuts(logs, streets[streets.length - 1]!);
  const hero = emptyTallies();
  let heroHands = 0;
  const opp = new Map<string, { hands: number; tallies: Tallies }>();
  for (const log of logs) {
    tallyHand(log, game, cuts, (p) => {
      if (p.isHero) {
        heroHands++;
        return hero;
      }
      const name = baseName(p.name);
      let o = opp.get(name);
      if (!o) opp.set(name, (o = { hands: 0, tallies: emptyTallies() }));
      o.hands++;
      return o.tallies;
    });
  }
  return { hero, heroHands, opponents: [...opp].map(([name, o]) => ({ name, rating: ratingOf(name), hands: o.hands, tallies: o.tallies })) };
}

/** A share with its 95% Wilson interval (an average: mean ± 1.96 standard errors, from a Poisson-ish spread). */
export interface Rate {
  readonly value: number;
  readonly low: number;
  readonly high: number;
  readonly n: number;
}
export function rateOf(t: Tally, average = false): Rate | null {
  if (!t.chances) return null;
  const n = t.chances;
  const p = t.hits / n;
  if (average) {
    const se = Math.sqrt(Math.max(p, 0.25) / n);
    return { value: p, low: Math.max(0, p - 1.96 * se), high: p + 1.96 * se, n };
  }
  const z = 1.96;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return { value: p, low: Math.max(0, c - h), high: Math.min(1, c + h), n };
}

const sumTallies = (list: readonly Tallies[], id: string): Tally => list.reduce((s, t) => ({ hits: s.hits + t[id]!.hits, chances: s.chances + t[id]!.chances }), { hits: 0, chances: 0 });

/** Skill bands for the trend charts, by the pool's Overall. */
export const BANDS = [
  { label: "Under 45", lo: 0, hi: 45 },
  { label: "45 to 55", lo: 45, hi: 55 },
  { label: "55 to 65", lo: 55, hi: 65 },
  { label: "65 to 75", lo: 65, hi: 75 },
  { label: "75 and up", lo: 75, hi: 101 },
] as const;

export interface MarkerResult {
  readonly def: MarkerDef;
  readonly you: Rate | null;
  readonly strong: Rate | null;
  readonly weak: Rate | null;
  /** The middle half of strong players' own rates (players with enough chances), for the range they play in. */
  readonly strongRange: readonly [number, number] | null;
  /** The rate in each skill band (null where too few chances). */
  readonly bands: readonly (Rate | null)[];
  /**
   * Where you sit between them: 0 plays it like the strong players, 1 like
   * the weak ones, above 1 further than the weak go; below 0, further than
   * the strong players go the other way. Null when strong and weak players
   * don't clearly differ.
   */
  readonly position: number | null;
  /** Whether strong and weak players clearly differ (their intervals apart). */
  readonly separates: boolean;
  /** Whether you clearly differ from the strong players (your interval clear of their rate). */
  readonly youDiffer: boolean;
}

export interface MarkerReport {
  readonly results: readonly MarkerResult[];
  readonly heroHands: number;
  readonly opponents: number;
  readonly rated: number;
  readonly strongCut: number | null;
  readonly weakCut: number | null;
  readonly strongPlayers: number;
  readonly weakPlayers: number;
  readonly opponentHands: number;
}

/** Enough chances for one player's own rate to count toward the strong players' range. */
const PLAYER_MIN = 15;

/** Every marker that applies to the game: you, the strong, the weak, and where you sit. */
export function markerReport(rows: readonly HandRow[], game: GameKind, ratingOf: RatingOf): MarkerReport {
  const { hero, heroHands, opponents } = tallyPlayers(rows, game, ratingOf);
  const rated = opponents.filter((o) => o.rating !== undefined).sort((a, b) => a.rating! - b.rating!);
  // Strong: the top fifth of rated opponents (by player, weighted by nothing); weak: the bottom two fifths.
  const strongCut = rated.length ? rated[Math.floor(rated.length * 0.8)]!.rating! : null;
  const weakCut = rated.length ? rated[Math.max(0, Math.floor(rated.length * 0.4) - 1)]!.rating! : null;
  const strong = rated.filter((o) => o.rating! >= strongCut!);
  const weak = rated.filter((o) => o.rating! <= weakCut! && o.rating! < strongCut!);
  const results = MARKERS.filter((m) => m.applies(game)).map((def): MarkerResult => {
    const avg = !!def.average;
    const you = rateOf(hero[def.id]!, avg);
    const s = rateOf(sumTallies(strong.map((o) => o.tallies), def.id), avg);
    const w = rateOf(sumTallies(weak.map((o) => o.tallies), def.id), avg);
    const own = strong.filter((o) => o.tallies[def.id]!.chances >= PLAYER_MIN).map((o) => o.tallies[def.id]!.hits / o.tallies[def.id]!.chances).sort((a, b) => a - b);
    const strongRange = own.length >= 4 ? ([own[Math.floor(own.length * 0.25)]!, own[Math.floor(own.length * 0.75)]!] as const) : null;
    const bands = BANDS.map((b) => {
      const r = rateOf(sumTallies(rated.filter((o) => o.rating! >= b.lo && o.rating! < b.hi).map((o) => o.tallies), def.id), avg);
      return r && r.n >= 20 ? r : null;
    });
    const separates = !!s && !!w && (s.low > w.high || s.high < w.low);
    const youDiffer = !!you && !!s && (you.low > s.value || you.high < s.value);
    const position = separates && you ? (you.value - s!.value) / (w!.value - s!.value) : null;
    return { def, you, strong: s, weak: w, strongRange, bands, position, separates, youDiffer };
  });
  return {
    results,
    heroHands,
    opponents: opponents.length,
    rated: rated.length,
    strongCut,
    weakCut,
    strongPlayers: strong.length,
    weakPlayers: weak.length,
    opponentHands: opponents.reduce((t, o) => t + o.hands, 0),
  };
}

/**
 * Where to improve: markers where you clearly play it the way weak players do
 * (or further), biggest first; and your strengths, where strong and weak
 * players differ and you play it like the strong ones.
 */
export function leaksAndStrengths(report: MarkerReport): { leaks: MarkerResult[]; strengths: MarkerResult[]; overshoots: MarkerResult[] } {
  const scored = report.results.filter((r) => r.position !== null && r.you && r.you.n >= 20);
  const leaks = scored.filter((r) => r.youDiffer && r.position! >= 0.5).sort((a, b) => b.position! - a.position!);
  const overshoots = scored.filter((r) => r.youDiffer && r.position! <= -0.75).sort((a, b) => a.position! - b.position!);
  const strengths = scored.filter((r) => Math.abs(r.position!) < 0.35 || (!r.youDiffer && r.position! < 0.5 && r.position! > -0.75)).sort((a, b) => Math.abs(a.position!) - Math.abs(b.position!));
  return { leaks, strengths, overshoots };
}

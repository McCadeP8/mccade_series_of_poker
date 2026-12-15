/**
 * A scouting report on you: the 22 skills and the Overall the bots carry,
 * estimated from your stats, each with a range.
 *
 * How, plainly:
 * - 14 skills show in a stat (Hands played in VPIP, Re-raise in 3-bet, and so
 *   on). Bots with random skills were played against each other to learn the
 *   typical stat at each skill level (`skillCalibration.ts`). Your stat is read
 *   back through that curve.
 * - Your stats are counts, so each is uncertain: 3 three-bets in 40 chances
 *   could come from a true rate anywhere from about 4% to 15%. We draw many
 *   plausible true rates (a Beta distribution on your counts), read each back
 *   to a skill, and report the middle 80% of the answers as the range.
 * - The other 8 (Accuracy, Adaptability, ICM awareness, Tilt, Bubble
 *   tightness, Shove point, Buy-in vs bankroll, Rebuy) don't show in any one
 *   stat. They are drawn from the whole player pool: we don't know them, so
 *   they could be anything a real player has. That widens the Overall's range.
 * - Overall is worked out exactly as the bots' is: your strength score
 *   (`strengthScore`) is placed among the 50,000 pool players, and you get the
 *   Overall of the player at that rank.
 */
import { SKILL_NAMES, type SkillName, type Skills } from "../bots/botInput";
import type { BotStats } from "../bots/skillStats";
import { createRng } from "../engine/rng";
import { STYLE_CENTRES, STYLE_SKILLS, strengthScore, type Player, type Style } from "../players/createPlayer";
import { CALIBRATION } from "./skillCalibration";
import { GAME_CALIBRATION } from "./gameCalibration";
import type { StatGame } from "./handRows";
import { CORRELATION, HISTORY_CALIBRATION } from "./historyCalibration";
import { MEASURES, type MeasureCounts, type MeasureName } from "./handMeasures";
import { RE_ENTRY, reEntryChance } from "../bots/skilledBot";
import type { ReEntryChoice } from "./career";

/** What your hand histories and career add: the measures, your buy-ins against your bankroll, and your re-entry choices. */
export interface History {
  readonly measures?: MeasureCounts;
  /** Each event's buy-in and your bankroll just before paying it. */
  readonly buyIns?: readonly { buyIn: number; bankrollBefore: number }[];
  readonly reEntries?: readonly ReEntryChoice[];
}

/** Skills read from hand histories, and the measure each comes from (Accuracy has two: the one that tells more is used). */
const HISTORY_SKILLS: Record<MeasureName, SkillName> = {
  equity: "accuracy",
  winRate: "accuracy",
  accuracy: "accuracy",
  tilt: "tilt",
  adaptability: "adaptability",
  bubbleTightness: "bubbleTightness",
  icmAwareness: "icmAwareness",
  shovePoint: "shovePoint",
};
/** A measure is only used if, in the bots, it follows its skill at least this closely (rank correlation). */
const MIN_CORRELATION = 0.2;
/** Fewest chances behind a measure before it's used. */
const MIN_CHANCES = 12;

/** A comfortable buy-in for you: a tenth of the bankroll you had (the usual bankroll advice is a twentieth to a tenth). */
const COMFORT_SHARE = 0.1;
/** Your Buy-in vs bankroll skill from the bankroll you had: the bots' own formula (`comfortableBuyIn`) read backwards. */
export function bankrollShareFor(bankroll: number): number {
  const comfortable = Math.max(1, bankroll * COMFORT_SHARE);
  return Math.max(1, Math.min(99, 44 - RE_ENTRY.pointsPerTenfold * Math.log10(comfortable / RE_ENTRY.comfortAtMedian)));
}


export interface SkillEstimate {
  /** Middle answer, 1-99. */
  readonly value: number;
  /** 80% range. */
  readonly low: number;
  readonly high: number;
  /** Read from your stats (true), or unknown and drawn from the pool (false). */
  readonly measured: boolean;
  /** Chances behind the stat (hands, spots), for "based on …". */
  readonly chances: number;
}

export interface Scouting {
  readonly skills: Record<SkillName, SkillEstimate>;
  readonly overall: SkillEstimate;
  readonly tier: string;
  readonly style: Style;
  readonly animal: Animal;
  readonly hands: number;
}

export interface Animal {
  readonly name: string;
  readonly icon: string;
  readonly blurb: string;
}

/** Gamma(k, 1) draw (Marsaglia and Tsang), for Beta draws. */
function gamma(k: number, rng: () => number): number {
  if (k < 1) return gamma(k + 1, rng) * Math.pow(rng() || 1e-12, 1 / k);
  const d = k - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x: number, v: number;
    do {
      const u1 = rng() || 1e-12;
      const u2 = rng();
      x = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = rng() || 1e-12;
    if (Math.log(u) < 0.5 * x * x + d - d * v + d * Math.log(v)) return d * v;
  }
}
const beta = (a: number, b: number, rng: () => number) => {
  const x = gamma(a, rng);
  return x / (x + gamma(b, rng));
};
/** A plausible true rate given `taken` of `chances` (uniform prior). */
const drawRate = (taken: number, chances: number, rng: () => number) => beta(taken + 1, Math.max(0, chances - taken) + 1, rng);
const normal = (rng: () => number) => Math.sqrt(-2 * Math.log(rng() || 1e-12)) * Math.cos(2 * Math.PI * rng());

/** A stat read back to a skill through the calibration curve (straight lines between points, extended at the ends). */
export function statToSkill(skill: SkillName, stat: number, game: StatGame = "holdem"): number | null {
  return readCurve(curveOf(game, skill), stat);
}

/** A game's curve for a skill: Hold'em's own calibration, or the game's (none where the skill doesn't show in that game). */
export function curveOf(game: StatGame, skill: SkillName): { skill: number[]; stat: number[] } | undefined {
  // A bomb pot has no preflop and no continuation bet: only what happens after the flop says anything, read as PLO.
  if (game === "omahaBomb") return BOMB_POT_SKILLS.includes(skill) ? GAME_CALIBRATION.omaha?.[skill] : undefined;
  return game === "holdem" ? CALIBRATION[skill] : GAME_CALIBRATION[game]?.[skill];
}
const BOMB_POT_SKILLS: readonly SkillName[] = ["foldToBets", "aggression", "bluff", "checkRaise", "showdown", "betSizing"];

/**
 * How much each game counts toward the all-games report, besides its number of
 * chances: Hold'em is the game the skills are built around (and most of what's
 * played), so it counts in full; every other game counts half as much per chance.
 */
export const GAME_WEIGHT: Record<StatGame, number> = {
  holdem: 1, omahaBomb: 0.5, omaha: 0.5, omaha8: 0.5, omaha5: 0.5, bigO: 0.5, stud: 0.5, stud8: 0.5, razz: 0.5, draw27: 0.5, triple27: 0.5, tripleA5: 0.5, badugi: 0.5,
  studHL: 0.5, razz27: 0.5, draw5: 0.5, badeucy: 0.5, badacey: 0.5,
  shortDeck: 0.5, pineapple: 0.5, fusion: 0.5, swap: 0.5, watermelon: 0.5,
};

/**
 * How clearly a game's stat shows a skill, against Hold'em's: a stat that barely
 * moves with the skill gives a much less certain reading (its uncertainty in
 * skill points grows with 1 / slope², so the weight is the slope ratio squared,
 * at most 1).
 */
export function clarity(game: StatGame, skill: SkillName): number {
  const c = curveOf(game, skill);
  const h = CALIBRATION[skill];
  if (!c || !h) return 0;
  const spread = (x: { stat: number[] }) => Math.abs(x.stat[x.stat.length - 1]! - x.stat[0]!);
  return Math.min(1, (spread(c) / Math.max(1e-9, spread(h))) ** 2);
}

/** One game's stats, for the all-games report. */
export interface GameStats {
  readonly game: StatGame;
  readonly stats: BotStats;
}

/** Reads a value back through a curve of typical values by skill, rising or falling. */
function readCurve(c: { skill: number[]; stat: number[] } | undefined, stat: number): number | null {
  if (!c || c.stat.length < 2 || !Number.isFinite(stat)) return null;
  const falling = c.stat[c.stat.length - 1]! < c.stat[0]!;
  const xs = c.skill;
  const ys = falling ? c.stat.map((y) => -y) : c.stat;
  if (falling) stat = -stat;
  let i = 0;
  while (i < ys.length - 2 && stat > ys[i + 1]!) i++;
  const t = (stat - ys[i]!) / (ys[i + 1]! - ys[i]! || 1e-9);
  const v = xs[i]! + t * (xs[i + 1]! - xs[i]!);
  return Math.max(1, Math.min(99, v));
}

/** Draws one plausible value of the stat each measured skill reads from. */
function drawStat(skill: SkillName, s: BotStats, rng: () => number): { value: number; chances: number } | null {
  const rate = (r: { taken: number; chances: number }) => ({ value: drawRate(r.taken, r.chances, rng), chances: r.chances });
  switch (skill) {
    case "handsPlayed":
      return rate(s.vpip);
    case "raiseVsCall":
      return rate({ taken: s.pfr.taken, chances: s.vpip.taken });
    case "reRaise":
      return rate(s.threeBet);
    case "foldToReRaise":
      return rate(s.foldToThreeBet);
    case "steal":
      return rate(s.steal);
    case "blindDefense":
      return rate(s.blindDefense);
    case "cBet":
      return rate(s.cBet);
    case "foldToBets":
      return rate(s.foldToBet);
    case "aggression":
      return rate(s.aggression);
    case "bluff":
      return rate(s.bluff);
    case "checkRaise":
      return rate(s.checkRaise);
    case "showdown":
      return rate(s.riverCall);
    case "betSizing": {
      if (!s.betCount) return { value: NaN, chances: 0 };
      // Bet sizes vary by about a quarter of the pot from bet to bet.
      return { value: s.betSizeSum / s.betCount + (0.25 / Math.sqrt(s.betCount)) * normal(rng), chances: s.betCount };
    }
    case "positionAwareness": {
      const late = drawRate(s.vpipLate.taken, s.vpipLate.chances, rng);
      const early = drawRate(s.vpipEarly.taken, s.vpipEarly.chances, rng);
      return { value: (late - early) / Math.max(0.01, late + early), chances: Math.min(s.vpipLate.chances, s.vpipEarly.chances) };
    }
    default:
      return null;
  }
}

const quantile = (sorted: readonly number[], q: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))]!;

/** Overall level names, from the bottom up. */
export const TIERS: { min: number; name: string }[] = [
  { min: 0, name: "Rookie" },
  { min: 40, name: "Grinder" },
  { min: 55, name: "Regular" },
  { min: 65, name: "Pro" },
  { min: 75, name: "All-Star" },
  { min: 85, name: "Legend" },
  { min: 92, name: "Hall of Famer" },
];
export const tierOf = (overall: number) => [...TIERS].reverse().find((t) => overall >= t.min)!.name;

/** Each style as an animal; tight-aggressive splits by strength (a strong one is a Shark). */
export function animalOf(style: Style, overall: number): Animal {
  switch (style) {
    case "tight-aggressive":
      return overall >= 65
        ? { name: "Shark", icon: "🦈", blurb: "Picks good spots, bets them hard, and gives little away." }
        : { name: "Wolf", icon: "🐺", blurb: "Tight and aggressive: patient, then pounces." };
    case "loose-aggressive":
      return { name: "Lion", icon: "🦁", blurb: "Plays lots of hands and attacks: rules the table when it works." };
    case "nit":
      return { name: "Turtle", icon: "🐢", blurb: "Very tight: waits in the shell for big hands." };
    case "weak-tight":
      return { name: "Mouse", icon: "🐭", blurb: "Tight and timid: folds too much once someone bets." };
    case "calling station":
      return { name: "Fish", icon: "🐟", blurb: "Calls far too much and rarely folds: everyone's favourite opponent." };
    case "loose-passive":
      return { name: "Panda", icon: "🐼", blurb: "Plays plenty of hands but lets others do the betting." };
    case "maniac":
      return { name: "Bull", icon: "🐂", blurb: "Raises, re-raises and charges at everything." };
  }
}

/** The style whose centre is nearest your style skills. */
export function nearestStyle(skills: Partial<Record<SkillName, number>>): Style {
  let best: Style = "tight-aggressive";
  let bestD = Infinity;
  for (const [style, centre] of Object.entries(STYLE_CENTRES) as [Style, readonly number[]][]) {
    let d = 0;
    STYLE_SKILLS.forEach((name, i) => {
      const v = skills[name];
      if (v !== undefined) d += (v - centre[i]!) ** 2;
    });
    if (d < bestD) {
      bestD = d;
      best = style;
    }
  }
  return best;
}

/** Strength scores and Overalls of the pool, both sorted, for placing a strength among real players. */
export function poolScale(pool: readonly Player[]): { strengths: number[]; overalls: number[] } {
  return { strengths: pool.map((p) => strengthScore(p.skills)).sort((a, b) => a - b), overalls: pool.map((p) => p.overall).sort((a, b) => a - b) };
}

function overallFor(strength: number, scale: { strengths: number[]; overalls: number[] }): number {
  const s = scale.strengths;
  let lo = 0;
  let hi = s.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (s[mid]! < strength) lo = mid + 1;
    else hi = mid;
  }
  return scale.overalls[Math.min(scale.overalls.length - 1, lo)]!;
}

/** Draws one plausible value of a hand-history measure from its counts. */
function drawMeasure(name: MeasureName, m: MeasureCounts, rng: () => number): number {
  const d = MEASURES[name];
  const draw = (c: { taken: number; chances: number }) => drawRate(c.taken, c.chances, rng);
  if (d.kind === "mean") {
    const { n, sum, sumSq } = m.winBb;
    if (!n) return NaN;
    const mean = sum / n;
    const sd = Math.sqrt(Math.max(0, sumSq / n - mean * mean));
    return mean + (sd / Math.sqrt(n)) * normal(rng);
  }
  if (d.kind === "rate") return draw(m[d.of]);
  const a = draw(m[d.num]);
  const b = draw(m[d.den]);
  return d.kind === "diff" ? a - b : b > 0 ? a / b : NaN;
}

/** Chances behind a measure: the smaller side. */
function chancesOf(name: MeasureName, m: MeasureCounts): number {
  const d = MEASURES[name];
  if (d.kind === "mean") return m.winBb.n;
  return d.kind === "rate" ? m[d.of].chances : Math.min(m[d.num].chances, m[d.den].chances);
}

/**
 * Rebuy from your re-entry choices: the bots' own chance formula (`reEntryChance`), with
 * your Bankroll share and Accuracy, scored at every Rebuy level against what you did.
 * Returns the chance of each level 1..99 (uniform start), or null with no choices.
 */
function rebuyPosterior(choices: readonly ReEntryChoice[], bankrollShare: number, accuracy: number): number[] | null {
  if (!choices.length) return null;
  const logs = Array.from({ length: 99 }, (_, i) => {
    const rebuy = i + 1;
    let ll = 0;
    for (const c of choices) {
      const p = Math.min(0.999, Math.max(0.001, reEntryChance({ rebuy, bankrollShare, accuracy }, { buyInDollars: c.buyIn, freshBigBlinds: c.freshBb, entriesUsed: c.entriesUsed })));
      ll += Math.log(c.took ? p : 1 - p);
    }
    return ll;
  });
  const top = Math.max(...logs);
  const w = logs.map((l) => Math.exp(l - top));
  const sum = w.reduce((a, b) => a + b, 0);
  return w.map((x) => x / sum);
}

function drawFrom(weights: readonly number[], rng: () => number): number {
  let u = rng();
  for (let i = 0; i < weights.length; i++) {
    u -= weights[i]!;
    if (u <= 0) return i + 1;
  }
  return weights.length;
}

export function scout(stats: BotStats, pool: readonly Player[], scale = poolScale(pool), draws = 400, seed = 7, history: History = {}): Scouting {
  return scoutGames([{ game: "holdem", stats }], pool, scale, draws, seed, history);
}

/**
 * The scouting report from every game you've played. Each skill is read from
 * each game's stat through that game's own curve (bots play Omaha, Stud and
 * draw differently from Hold'em: the same Hands played skill plays far fewer
 * hands of 2-7 Triple Draw), then the readings are averaged, each weighted by
 * its chances, its game's weight (Hold'em heaviest) and how clearly that game's
 * stat shows the skill. The ranges come from the same draws as before.
 */
export function scoutGames(games: readonly GameStats[], pool: readonly Player[], scale = poolScale(pool), draws = 400, seed = 7, history: History = {}): Scouting {
  const hands = games.reduce((t, g) => t + g.stats.hands, 0);
  const rng = createRng(seed);
  const samples: Record<string, number[]> = Object.fromEntries(SKILL_NAMES.map((n) => [n, []]));
  const chances: Partial<Record<SkillName, number>> = {};
  const overalls: number[] = [];
  for (let d = 0; d < draws; d++) {
    // Unmeasured skills: a random real player's.
    const other = pool[Math.floor(rng() * pool.length)]!.skills;
    const skills = { ...other } as Record<SkillName, number>;
    for (const name of SKILL_NAMES) {
      let sum = 0;
      let weight = 0;
      let n = 0;
      let shown = false;
      for (const g of games) {
        const drawn = drawStat(name, g.stats, rng);
        if (!drawn) continue;
        shown = true;
        const w = drawn.chances * GAME_WEIGHT[g.game] * clarity(g.game, name);
        const v = drawn.chances > 0 && w > 0 && Number.isFinite(drawn.value) ? statToSkill(name, drawn.value, g.game) : null;
        if (v === null) continue;
        sum += v * w;
        weight += w;
        n += drawn.chances;
      }
      if (shown) chances[name] = n;
      if (weight > 0) skills[name] = sum / weight;
    }
    // The hidden skills, from your hand histories.
    const m = history.measures;
    if (m) {
      for (const [measure, skill] of Object.entries(HISTORY_SKILLS) as [MeasureName, SkillName][]) {
        const n = chancesOf(measure, m);
        if (n < MIN_CHANCES || Math.abs(CORRELATION[measure] ?? 0) < MIN_CORRELATION) continue;
        // Two measures for one skill: only the one that tells more.
        const rival = (Object.entries(HISTORY_SKILLS) as [MeasureName, SkillName][]).find(([o, s]) => s === skill && o !== measure && Math.abs(CORRELATION[o] ?? 0) > Math.abs(CORRELATION[measure] ?? 0));
        if (rival) continue;
        const v = readCurve(HISTORY_CALIBRATION[measure], drawMeasure(measure, m, rng));
        if (v === null) continue;
        skills[skill] = v;
        chances[skill] = n;
      }
    }
    // Buy-in vs bankroll: from the bankroll you had at one of your events (each draw picks one).
    if (history.buyIns?.length) {
      const pick = history.buyIns[Math.floor(rng() * history.buyIns.length)]!;
      skills.bankrollShare = bankrollShareFor(pick.bankrollBefore);
      chances.bankrollShare = history.buyIns.length;
    }
    // Rebuy: from your re-entry choices, weighed with this draw's Bankroll share and Accuracy.
    if (history.reEntries?.length) {
      const post = rebuyPosterior(history.reEntries, skills.bankrollShare, skills.accuracy);
      if (post) {
        skills.rebuy = drawFrom(post, rng);
        chances.rebuy = history.reEntries.length;
      }
    }
    for (const name of SKILL_NAMES) samples[name]!.push(skills[name]);
    overalls.push(overallFor(strengthScore(skills as Skills), scale));
  }
  const est = (values: number[], measured: boolean, n: number): SkillEstimate => {
    const sorted = values.slice().sort((a, b) => a - b);
    return { value: Math.round(quantile(sorted, 0.5)), low: Math.round(quantile(sorted, 0.1)), high: Math.round(quantile(sorted, 0.9)), measured, chances: n };
  };
  const skills = Object.fromEntries(
    SKILL_NAMES.map((name) => {
      const fromHistory = (Object.values(HISTORY_SKILLS) as SkillName[]).includes(name) || name === "bankrollShare" || name === "rebuy";
      const measured = chances[name] !== undefined && chances[name]! > 0 && (CALIBRATION[name] !== undefined || fromHistory);
      return [name, est(samples[name]!, measured, chances[name] ?? 0)];
    }),
  ) as Record<SkillName, SkillEstimate>;
  const overall = est(overalls, true, hands);
  const style = nearestStyle(Object.fromEntries(STYLE_SKILLS.filter((n) => skills[n].measured).map((n) => [n, skills[n].value])));
  return { skills, overall, tier: tierOf(overall.value), style, animal: animalOf(style, overall.value), hands };
}

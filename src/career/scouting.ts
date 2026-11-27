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
export function statToSkill(skill: SkillName, stat: number): number | null {
  const c = CALIBRATION[skill];
  if (!c || c.stat.length < 2) return null;
  const { skill: xs, stat: ys } = c;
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

export function scout(stats: BotStats, pool: readonly Player[], scale = poolScale(pool), draws = 400, seed = 7): Scouting {
  const rng = createRng(seed);
  const samples: Record<string, number[]> = Object.fromEntries(SKILL_NAMES.map((n) => [n, []]));
  const chances: Partial<Record<SkillName, number>> = {};
  const overalls: number[] = [];
  for (let d = 0; d < draws; d++) {
    // Unmeasured skills: a random real player's.
    const other = pool[Math.floor(rng() * pool.length)]!.skills;
    const skills = { ...other } as Record<SkillName, number>;
    for (const name of SKILL_NAMES) {
      const drawn = drawStat(name, stats, rng);
      if (!drawn) continue;
      chances[name] = drawn.chances;
      const v = drawn.chances > 0 && Number.isFinite(drawn.value) ? statToSkill(name, drawn.value) : null;
      if (v !== null) skills[name] = v;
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
      const measured = chances[name] !== undefined && chances[name]! > 0 && CALIBRATION[name] !== undefined;
      return [name, est(samples[name]!, measured, chances[name] ?? 0)];
    }),
  ) as Record<SkillName, SkillEstimate>;
  const overall = est(overalls, true, stats.hands);
  const style = nearestStyle(Object.fromEntries(STYLE_SKILLS.filter((n) => skills[n].measured).map((n) => [n, skills[n].value])));
  return { skills, overall, tier: tierOf(overall.value), style, animal: animalOf(style, overall.value), hands: stats.hands };
}

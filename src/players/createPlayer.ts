/**
 * Player generator. Each player gets a hidden talent and a style (archetype);
 * the 22 skills are drawn around those, so skills hang together (a loose player
 * defends blinds and steals more, a talented one reads hands and tilts less),
 * while personal quirks and noise keep every player individual.
 *
 * Skills are on the scale the bots use: 50 is sensible play for style skills
 * (see CENTRE in skilledBot.ts); for Accuracy, Position awareness, Adaptability
 * and ICM awareness higher is better; for Tilt lower is better.
 */
import { SKILL_NAMES, type SkillName, type Skills } from "../bots/botInput";
import { GOOD_PLAY, GOOD_PLAY_DEEP, recentre } from "../bots/skilledBot";
import type { Rng } from "../engine/rng";
import { countryFor, displayLast, WOMEN_SHARE } from "./names";

export const STYLES = ["tight-aggressive", "loose-aggressive", "nit", "weak-tight", "calling station", "loose-passive", "maniac"] as const;
export type Style = (typeof STYLES)[number];

export type Gender = "man" | "woman";

/** A player's own colours, for their name plate: a deep main colour and a bright accent. */
export interface PlayerColors {
  readonly main: string;
  readonly accent: string;
}

export interface Player {
  readonly id: number;
  readonly firstName: string;
  readonly lastName: string;
  readonly gender: Gender;
  readonly country: string;
  readonly colors: PlayerColors;
  /** How the player tends to play. Hidden from the player in the game; kept for testing and flavour. */
  readonly style: Style;
  /** 1-99 summary of the skills. Display only: it changes nothing in play. */
  readonly overall: number;
  readonly skills: Skills;
  /**
   * The money they bring to the series before any world plays out: whole
   * dollars, unique in the pool (`bankroll.ts`). Each career's world moves it
   * with buy-ins and prizes (`worldBankrolls`). Set when the pool loads.
   */
  readonly bankroll?: number;
}

type StyleSkill =
  | "handsPlayed" | "raiseVsCall" | "reRaise" | "foldToReRaise" | "steal" | "blindDefense"
  | "cBet" | "foldToBets" | "aggression" | "bluff" | "checkRaise" | "showdown" | "betSizing";
export const STYLE_SKILLS: readonly StyleSkill[] = [
  "handsPlayed", "raiseVsCall", "reRaise", "foldToReRaise", "steal", "blindDefense",
  "cBet", "foldToBets", "aggression", "bluff", "checkRaise", "showdown", "betSizing",
];

/** Each style's centre for the 13 style skills, in STYLE_SKILLS order. */
export const STYLE_CENTRES: Record<Style, readonly number[]> = {
  //                  hands rvc  3bet f3b steal bdef cbet ftb  agg bluff cr  sd  size
  "tight-aggressive": [45, 65, 55, 50, 60, 50, 60, 50, 62, 50, 50, 45, 50],
  "loose-aggressive": [68, 70, 70, 40, 75, 62, 70, 40, 75, 68, 58, 50, 58],
  nit:                [22, 50, 30, 70, 30, 30, 45, 68, 40, 25, 30, 35, 45],
  "weak-tight":       [35, 35, 30, 65, 35, 40, 40, 62, 35, 30, 35, 40, 45],
  "calling station":  [72, 22, 25, 30, 35, 70, 35, 18, 25, 30, 30, 78, 40],
  "loose-passive":    [65, 35, 35, 45, 40, 60, 45, 35, 38, 40, 40, 62, 50],
  maniac:             [85, 80, 82, 25, 80, 70, 80, 30, 88, 85, 65, 55, 72],
};

/**
 * How likely each style is, for a weak player (talent 0) and a strong one
 * (talent 1); in between it blends. Strong players are mostly aggressive and
 * solid; weak ones are mostly passive or extreme.
 */
const STYLE_ODDS: Record<Style, [weak: number, strong: number]> = {
  "tight-aggressive": [8, 55],
  "loose-aggressive": [4, 30],
  nit: [16, 6],
  "weak-tight": [18, 3],
  "calling station": [22, 1],
  "loose-passive": [24, 3],
  maniac: [8, 2],
};

/** Personal leanings shared across skills: +1 means that skill goes up with the leaning. */
const LOOSE: Partial<Record<StyleSkill, number>> = { handsPlayed: 1, steal: 0.7, blindDefense: 0.8, foldToBets: -0.6, foldToReRaise: -0.5, showdown: 0.5 };
const AGGRESSIVE: Partial<Record<StyleSkill, number>> = { raiseVsCall: 1, reRaise: 0.8, aggression: 1, bluff: 0.8, cBet: 0.7, checkRaise: 0.6, betSizing: 0.5, foldToBets: -0.3 };

function normal(rng: Rng): number {
  const u = Math.max(1e-9, rng());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}
const clampSkill = (v: number) => Math.min(99, Math.max(1, Math.round(v)));

/**
 * Talent, 0..1, skewed low: most players are recreational, a thin top tier is
 * strong. Mean about 0.37; about 1 player in 12 is above 0.7.
 */
export function drawTalent(rng: Rng): number {
  return Math.pow((rng() + rng()) / 2, 1.45);
}

function pickStyle(talent: number, rng: Rng): Style {
  const weights = STYLES.map((s) => STYLE_ODDS[s][0] + (STYLE_ODDS[s][1] - STYLE_ODDS[s][0]) * talent);
  let left = rng() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < STYLES.length; i++) {
    left -= weights[i]!;
    if (left < 0) return STYLES[i]!;
  }
  return "tight-aggressive";
}

/** Skills for a player of this talent and style. */
export function drawSkills(talent: number, style: Style, rng: Rng): Skills {
  const skills = {} as Record<SkillName, number>;
  const loose = normal(rng) * 8;
  const aggressive = normal(rng) * 8;
  // Weaker players stray further from their style, and from sensible play.
  const spread = 6 + 6 * (1 - talent);
  STYLE_SKILLS.forEach((name, i) => {
    const centre = STYLE_CENTRES[style][i]!;
    // Talent smooths out the worst of a style's leaks.
    const smoothed = centre + (50 - centre) * talent * 0.35;
    skills[name] = clampSkill(smoothed + loose * (LOOSE[name] ?? 0) + aggressive * (AGGRESSIVE[name] ?? 0) + normal(rng) * spread);
  });

  // The thinking skills follow talent, each with its own variation.
  skills.accuracy = clampSkill(8 + 84 * talent + normal(rng) * 7);
  skills.positionAwareness = clampSkill(12 + 75 * talent + normal(rng) * 12);
  skills.adaptability = clampSkill(10 + 70 * talent + normal(rng) * 13);
  skills.icmAwareness = clampSkill(12 + 70 * talent + normal(rng) * 13);
  skills.tilt = clampSkill(62 - 45 * talent + normal(rng) * 15);

  // Tournament habits.
  const tight = style === "nit" || style === "weak-tight" ? 15 : style === "maniac" || style === "loose-aggressive" ? -12 : 0;
  skills.bubbleTightness = clampSkill(50 + tight + normal(rng) * (10 + 10 * (1 - talent)));
  skills.shovePoint = clampSkill(50 + normal(rng) * (6 + 14 * (1 - talent)));
  // Strong players tend to play for a living with a bankroll that covers the
  // buy-in; recreational players stretch for a big event.
  skills.bankrollShare = clampSkill(58 - 35 * talent + normal(rng) * 18);
  skills.rebuy = clampSkill(62 - 0.45 * skills.bankrollShare + (style === "maniac" ? 15 : 0) + normal(rng) * 16);

  for (const name of SKILL_NAMES) if (skills[name] === undefined) skills[name] = 50;
  return skills;
}

/** How much each skill counts toward Overall. Style skills count by closeness to sensible play. */
const OVERALL_WEIGHTS: Record<SkillName, number> = {
  accuracy: 30, positionAwareness: 9, adaptability: 7, icmAwareness: 5, tilt: 7,
  handsPlayed: 4, raiseVsCall: 3, reRaise: 2, foldToReRaise: 2, steal: 2, blindDefense: 2, cBet: 2,
  foldToBets: 4, aggression: 4, bluff: 3, checkRaise: 1, showdown: 3, betSizing: 1,
  bubbleTightness: 2, shovePoint: 3, bankrollShare: 0, rebuy: 0,
};
const HIGHER_BETTER = new Set<SkillName>(["accuracy", "positionAwareness", "adaptability", "icmAwareness"]);

/**
 * Overall, 1-99: a weighted score of the skills. Thinking skills count by how
 * high they are (Tilt by how low); style skills by how close to 50 they are.
 * Display only.
 */
export function overallOf(skills: Skills): number {
  let total = 0, weight = 0;
  for (const name of SKILL_NAMES) {
    const w = OVERALL_WEIGHTS[name];
    if (!w) continue;
    const v = skills[name];
    const score = HIGHER_BETTER.has(name) ? v : name === "tilt" ? 100 - v : 100 - 2 * Math.abs(v - 50);
    total += w * score;
    weight += w;
  }
  // Raw scores sit between about 25 and 90; stretch them over the 1-99 scale.
  return clampSkill(((total / weight - 25) / 65) * 98 + 1);
}

/**
 * How strong a player really is, for ranking (a higher score plays better).
 * Thinking skills count by how high they are (Tilt by how low), as in
 * `overallOf`; a style skill counts by how close the value it plays at sits to
 * what wins: midway between good play at sit-and-go depth (`GOOD_PLAY`) and at
 * deep stacks (`GOOD_PLAY_DEEP`), both measured in bot-only play. The old
 * formula scored style skills by closeness to 50, which isn't where they win.
 */
export function strengthScore(skills: Skills): number {
  let total = 0, weight = 0;
  for (const name of SKILL_NAMES) {
    const w = OVERALL_WEIGHTS[name];
    if (!w) continue;
    const v = skills[name];
    let score: number;
    if (HIGHER_BETTER.has(name)) score = v;
    else if (name === "tilt") score = 100 - v;
    else {
      const shallow = GOOD_PLAY[name];
      const deep = GOOD_PLAY_DEEP[name] ?? shallow;
      score = shallow === undefined ? 100 - 2 * Math.abs(v - 50) : 100 - 2 * Math.abs(recentre(name, v) - (shallow + deep!) / 2);
    }
    total += w * score;
    weight += w;
  }
  return total / weight;
}

function hsl(h: number, s: number, l: number): string {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255).toString(16).padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/**
 * Personal colours: a dark main colour (white text stays readable on it) and a
 * bright accent from a different part of the colour wheel.
 */
export function drawColors(rng: Rng): PlayerColors {
  const hue = rng() * 360;
  const accentHue = (hue + 60 + rng() * 240) % 360;
  return {
    main: hsl(hue, 35 + rng() * 40, 18 + rng() * 12),
    accent: hsl(accentHue, 70 + rng() * 25, 55 + rng() * 12),
  };
}

export interface NameSource {
  /** Full names already used, to keep names unique ("first last|country"). */
  readonly taken?: Set<string>;
}

/** One new player. Same rng state, same player. */
export function createPlayer(id: number, rng: Rng, source: NameSource = {}): Player {
  const talent = drawTalent(rng);
  const style = pickStyle(talent, rng);
  const skills = drawSkills(talent, style, rng);
  const home = countryFor(rng());
  let firstName = "", lastName = "", gender: Gender = "man";
  for (let tries = 0; tries < 60; tries++) {
    // Small countries run out of name pairs: late tries add a middle initial.
    const initial = tries >= 30 ? ` ${"ABCDEFGHJKLMNPRSTVW"[Math.floor(rng() * 19)]}.` : "";
    gender = rng() < WOMEN_SHARE ? "woman" : "man";
    const names = gender === "woman" ? home.women : home.men;
    firstName = names[Math.floor(rng() * names.length)]! + initial;
    lastName = displayLast(home.last[Math.floor(rng() * home.last.length)]!);
    const key = `${firstName} ${lastName}|${home.country}`;
    if (!source.taken?.has(key)) {
      source.taken?.add(key);
      break;
    }
  }
  return { id, firstName, lastName, gender, country: home.country, colors: drawColors(rng), style, overall: overallOf(skills), skills };
}

/** A whole pool of players with unique names, from one seed. */
export function createPlayers(count: number, rng: Rng): Player[] {
  const taken = new Set<string>();
  return Array.from({ length: count }, (_, i) => createPlayer(i + 1, rng, { taken }));
}

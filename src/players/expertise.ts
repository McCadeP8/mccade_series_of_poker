/**
 * Specialists: some players are known for one game. A "Hold'em expert",
 * "Omaha expert" (the high-only games: Pot-Limit Omaha, 5-card PLO) or
 * "Omaha Hi-Lo expert" (the split games: O8, PLO8, Big O) badge goes to a
 * small part of the pool, more often the better the player and the deeper
 * their bankroll (the regulars who travel the circuit and play the big
 * events). Experts enter more of their own game's events and play it better
 * than their everyday skills say. Many Hi-Lo experts are Omaha experts too.
 *
 * Everyone else has an Omaha feel too, from -1 to 1: some Hold'em players
 * pick up Omaha's four cards quickly, others misread hands all day. So a
 * player's Omaha game is their own, not a copy of their Hold'em game. An
 * expert in one kind of Omaha has a strong feel for the other.
 *
 * All of it comes from the player's id, overall and bankroll, so the frozen
 * pool and old saves need nothing new, and the same player is always the same.
 */
import type { Skills } from "../bots/botInput";
import { CENTRE, goodPlayTargets } from "../bots/skilledBot";
import { isHiLo, type GameKind } from "../engine/games";
import type { Player } from "./createPlayer";

export type Specialty = "holdem" | "omaha" | "omahaHiLo";

/** Each specialty's name on the badge. */
export const SPECIALTY_NAMES: Record<Specialty, string> = { holdem: "Hold'em", omaha: "Omaha", omahaHiLo: "Omaha Hi-Lo" };

export interface Expertise {
  readonly holdem: boolean;
  /** Pot-Limit Omaha and 5-card PLO. */
  readonly omaha: boolean;
  /** Omaha Hi-Lo (limit and pot-limit) and Big O. */
  readonly omahaHiLo: boolean;
  /** -1 (lost with four cards) to 1 (takes to Omaha naturally). Experts sit near the top. */
  readonly omahaFeel: number;
}

/** A steady number in [0, 1) from a player's id and a salt. */
function hash01(id: number, salt: number): number {
  let h = (id * 0x9e3779b1) ^ (salt * 0x85ebca77);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4_294_967_296;
}

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

/**
 * The badge odds: logistic in skill and bankroll, where skill is overall in
 * standard deviations above the pool's average (43.8, spread 18.4) and
 * bankroll is how far Bankroll share sits below its average (44.5, spread
 * 19.2; a low share means a deep bankroll). Hi-Lo comes easier to an Omaha
 * expert (`omahaBonus`). See npx tsx src/cli/expertStats.ts for the shares.
 */
export const EXPERT_ODDS = {
  holdem: { base: -4.4, skill: 1.55, bankroll: 0.7, omahaBonus: 0 },
  omaha: { base: -4.75, skill: 1.45, bankroll: 0.8, omahaBonus: 0 },
  omahaHiLo: { base: -5.6, skill: 1.4, bankroll: 0.75, omahaBonus: 1.6 },
} as const;

export function expertChance(p: Pick<Player, "overall" | "skills">, game: Specialty, omahaExpert = false): number {
  const odds = EXPERT_ODDS[game];
  const skill = (p.overall - 43.8) / 18.4;
  const bankroll = (44.5 - p.skills.bankrollShare) / 19.2;
  return sigmoid(odds.base + odds.skill * skill + odds.bankroll * bankroll + (omahaExpert ? odds.omahaBonus : 0));
}

const cache = new WeakMap<object, Expertise>();

export function expertiseOf(p: Pick<Player, "id" | "overall" | "skills">): Expertise {
  let e = cache.get(p);
  if (!e) {
    const holdem = hash01(p.id, 1) < expertChance(p, "holdem");
    const omaha = hash01(p.id, 2) < expertChance(p, "omaha");
    const omahaHiLo = hash01(p.id, 6) < expertChance(p, "omahaHiLo", omaha);
    // Feel: mostly luck of temperament, a little skill; experts in either Omaha are fluent.
    const raw = (hash01(p.id, 3) + hash01(p.id, 4)) - 1 + (p.overall - 43.8) / 18.4 * 0.15;
    const omahaFeel = omaha || omahaHiLo ? 0.85 + 0.15 * hash01(p.id, 5) : Math.max(-1, Math.min(1, raw));
    e = { holdem, omaha, omahaHiLo, omahaFeel };
    cache.set(p, e);
  }
  return e;
}

/** Which specialty a game belongs to. */
export const specialtyOf = (game: GameKind = "holdem"): Specialty => (game === "holdem" ? "holdem" : isHiLo(game) ? "omahaHiLo" : "omaha");

/** Whether the player is an expert in this game. */
export const isExpertIn = (p: Pick<Player, "id" | "overall" | "skills">, game: GameKind = "holdem") => expertiseOf(p)[specialtyOf(game)];

const clampSkill = (v: number) => Math.max(1, Math.min(99, Math.round(v)));

/** How much an expert's thinking skills rise in their own game. */
export const EXPERT_BOOST = { accuracy: 14, adaptability: 10, positionAwareness: 8, icmAwareness: 6, tilt: -10 } as const;
/** How far Omaha feel moves Accuracy in Omaha for everyone else (±). */
export const OMAHA_FEEL_ACCURACY = 9;
/** How far an expert's style skills move toward sound play in their own game (their leaks shrink). */
export const EXPERT_LEAK_FIX = 0.4;

/** A skill on the bot's internal scale back on the 0-100 scale players see (the inverse of `recentre`). */
function uncentre(name: keyof Skills, internal: number): number {
  const c = CENTRE[name];
  if (c === undefined) return internal;
  return internal <= c ? (internal * 50) / c : 50 + ((internal - c) * 50) / (100 - c);
}

/**
 * The skills a player brings to a game: their everyday skills, sharper in a
 * game they're an expert in, and in Omaha moved by their Omaha feel. An
 * expert is still the same person (a maniac expert is still loose), but in
 * their own game they read hands better, tilt less, and their leaks shrink:
 * each style skill moves part of the way toward sound play in that game
 * (`goodPlayTargets`: Hold'em's between its short- and deep-stack targets, Omaha's own).
 */
export function playSkills(p: Pick<Player, "id" | "overall" | "skills">, game: GameKind = "holdem"): Skills {
  const e = expertiseOf(p);
  const omaha = game !== "holdem";
  const expert = e[specialtyOf(game)];
  if (!expert && !omaha) return p.skills;
  const s = { ...p.skills };
  if (expert) {
    for (const [name, by] of Object.entries(EXPERT_BOOST) as [keyof typeof EXPERT_BOOST, number][]) {
      // Room to grow: a boost lands in full on an average skill, less near the top.
      const room = by > 0 ? (99 - s[name]) / 60 : s[name] / 60;
      s[name] = clampSkill(s[name] + by * Math.min(1, room));
    }
    for (const [name, target] of Object.entries(goodPlayTargets(game, 0.5)) as [keyof Skills, number][]) {
      const sound = uncentre(name, target);
      s[name] = clampSkill(s[name] + (sound - s[name]) * EXPERT_LEAK_FIX);
    }
  } else if (omaha) {
    // An expert in the other kind of Omaha has a strong feel (0.85 and up); everyone else their own.
    s.accuracy = clampSkill(s.accuracy + e.omahaFeel * OMAHA_FEEL_ACCURACY);
  }
  return s;
}

/**
 * How much more (or less) likely a player is to enter an event of this game,
 * as a weight on the field draw: experts favour their own game (and an
 * Omaha expert the other kind of Omaha a little), Hold'em experts mostly skip
 * Omaha, and players with a good Omaha feel try it more.
 */
export function entryWeight(p: Pick<Player, "id" | "overall" | "skills">, game: GameKind = "holdem"): number {
  const e = expertiseOf(p);
  const anyOmaha = e.omaha || e.omahaHiLo;
  if (game === "holdem") return e.holdem ? 1.4 : anyOmaha ? 0.8 : 1;
  if (e[specialtyOf(game)]) return 1.6;
  if (anyOmaha) return 1.15;
  return (e.holdem ? 0.55 : 1) * (1 + 0.35 * e.omahaFeel);
}

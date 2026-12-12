/**
 * How much of the series each player wants to play: their appetite, in events.
 *
 * Real volume is lopsided. Most of a WSOP's 250,000 entries come from people
 * who play a handful of events; the Player of the Year race is fought by about
 * a hundred pros who play nearly everything they can. In 2025 Shaun Deeb won it
 * after entering 59 live bracelet events (about 111 entries, $761,828 in
 * buy-ins, re-entries included) for 18 cashes; the rest of that top ten were
 * the same kind of high-stakes, every-game regulars. So players come in tiers
 * by standing (skill and bankroll together), each with an appetite:
 *
 * - POY chasers, the top 100: 45 to 65 events, the busiest near the top.
 * - Tour pros, the next 900: 22 to 40.
 * - Grinders, the next 4,000: 10 to 20.
 * - Regulars, the next 15,000: 4 to 9.
 * - Everyone else: 1 to 3.
 *
 * Appetite only says who fills a seat, never how many seats there are: each
 * event's entries come from the structure sheet. When a seat is drawn, a
 * player's weight is multiplied by what's left of their appetite (`volumeWeight`),
 * squared, so a chaser who is free gets pulled into almost every event, and someone who
 * has had their fill rarely turns up again. Pros also choose: they lean to the
 * events worth the most Player of the Year points (championships, mixed games,
 * high buy-ins) and mostly skip the $300 to $600 mega-fields (`chaseAppeal`).
 */
import type { Player } from "./createPlayer";

export type Tier = "chaser" | "tourPro" | "grinder" | "regular" | "casual";

/**
 * `minBankroll`: what a season at that pace costs (events × a typical buy-in ×
 * about 1.5 bullets). A strong player who can't afford it plays at the next tier
 * they can (with skill alone deciding, 13 short-rolled pros went broke in a season).
 */
export const TIERS: readonly { tier: Tier; upTo: number; low: number; high: number; minBankroll: number }[] = [
  { tier: "chaser", upTo: 100, low: 45, high: 65, minBankroll: 300_000 },
  { tier: "tourPro", upTo: 1_000, low: 22, high: 40, minBankroll: 150_000 },
  { tier: "grinder", upTo: 5_000, low: 10, high: 20, minBankroll: 50_000 },
  { tier: "regular", upTo: 20_000, low: 4, high: 9, minBankroll: 15_000 },
  { tier: "casual", upTo: Infinity, low: 1, high: 3, minBankroll: 0 },
];

export interface Appetite {
  readonly tier: Tier;
  /** Events they want to play over the series. */
  readonly events: number;
  /** Standing among the pool, 1 the top. */
  readonly rank: number;
}

/** A steady 0..1 from a player's id, for spreading appetites within a tier. */
function jitter(id: number): number {
  let h = Math.imul(id ^ 0x2c1b3c6d, 0x297a2d39);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

const cache = new WeakMap<readonly Player[], Map<number, Appetite>>();

/** How much standing is skill (the rest is bankroll): the POY race is the best players' race, not the richest's. */
export const SKILL_WEIGHT = 0.85;

const byIdCache = new WeakMap<ReadonlyMap<number, Player>, Map<number, Appetite>>();
/** The same, for a pool kept by id (`withDrawnNames` has only that): the same pool gives the same answers. */
export function appetitesById(byId: ReadonlyMap<number, Player>): Map<number, Appetite> {
  let a = byIdCache.get(byId);
  if (!a) byIdCache.set(byId, (a = appetites([...byId.values()].sort((x, y) => x.id - y.id))));
  return a;
}

/**
 * A chaser's skills for deciding to fire again: always willing, and the buy-in
 * is never money that hurts. The busiest real pros averaged about two entries an
 * event (Deeb, 2025: about 111 entries in 59 events), and firing freely is also
 * what makes them gamble as re-entry closes (`gambleFactor`).
 */
export const chaserReEntrySkills = <S extends { rebuy: number; bankrollShare: number }>(skills: S): S => ({ ...skills, rebuy: 100, bankrollShare: Math.min(skills.bankrollShare, 5) });

/**
 * How much more a chaser wants a seat the later it is in registration (0 at the
 * start, 1 at the close): they lean to coming late, on a short stack, between
 * busts elsewhere. Other players: 1.
 */
export function lateRegPull(tier: Tier, progress: number): number {
  if (tier !== "chaser") return 1;
  const x = Math.min(1, Math.max(0, progress));
  // Gently: a chaser who is free now would rather sit down than wait (a strong pull kept them idle: 38 events, not 46).
  return 0.35 + 0.65 * x;
}

/**
 * Every pool player's appetite, by id. Standing is skill and bankroll together
 * (Overall, and a low Bankroll share: the buy-ins don't hurt), with a little
 * of each player's own leaning, so a few wealthy recreational players chase
 * too and a few strong players stay home.
 */
export function appetites(pool: readonly Player[]): Map<number, Appetite> {
  const known = cache.get(pool);
  if (known) return known;
  const n = pool.length || 1;
  const mean = (f: (p: Player) => number) => pool.reduce((t, p) => t + f(p), 0) / n;
  const sd = (f: (p: Player) => number, m: number) => Math.sqrt(pool.reduce((t, p) => t + (f(p) - m) ** 2, 0) / n) || 1;
  const skill = (p: Player) => p.overall;
  const money = (p: Player) => -p.skills.bankrollShare;
  const ms = mean(skill);
  const mm = mean(money);
  const ss = sd(skill, ms);
  const sm = sd(money, mm);
  const score = (p: Player) => (SKILL_WEIGHT * (skill(p) - ms)) / ss + ((1 - SKILL_WEIGHT) * (money(p) - mm)) / sm + 0.2 * (jitter(p.id) - 0.5);
  const ranked = pool.map((p) => ({ p, s: score(p) })).sort((a, b) => b.s - a.s);
  const out = new Map<number, Appetite>();
  // Seats left in each tier: in standing order, each player takes the highest tier with room that they can afford
  // (a player with no bankroll set, as in a test pool, can afford anything).
  const room = TIERS.map((t, k) => t.upTo - (TIERS[k - 1]?.upTo ?? 0));
  ranked.forEach(({ p }, i) => {
    const k = TIERS.findIndex((t, j) => room[j]! > 0 && (p.bankroll ?? Infinity) >= t.minBankroll);
    const t = TIERS[k]!;
    const size = t.upTo - (TIERS[k - 1]?.upTo ?? 0);
    // Within a tier the busiest sit near its top, with some spread.
    const depth = Number.isFinite(size) ? (size - room[k]!) / size : 0.5 + 0.5 * jitter(p.id * 7 + 1);
    room[k]!--;
    const lean = 0.65 * (1 - depth) + 0.35 * jitter(p.id * 13 + 5);
    out.set(p.id, { tier: t.tier, events: Math.round(t.low + (t.high - t.low) * lean), rank: i + 1 });
  });
  cache.set(pool, out);
  return out;
}

/**
 * The weight a player's remaining appetite adds to a draw: what's left of it
 * (a sliver once it's used up: a casual player can still turn up again, rarely).
 */
export function volumeWeight(appetite: number, played: number): number {
  // Squared: a pro with a big appetite is all but sure to take a seat when free (a casual player rarely competes for it).
  return Math.max(0.04, appetite - played) ** VOLUME_POWER;
}
/** How sharply remaining appetite pulls a free player in. */
export const VOLUME_POWER = 2;

/** An event as a chaser sees it. */
export interface EventLook {
  readonly buyInDollars: number;
  /** Several games, or a game other than No-Limit Hold'em. */
  readonly mixedOrNonHoldem: boolean;
  readonly championship: boolean;
  /** Expected entries (bigger fields pay more points, but are long and crowded). */
  readonly entries: number;
}

/**
 * How much a pro wants an event, beyond whether they can afford it: Player of
 * the Year points come from cashing against a field, and the points per cash
 * are best in the $1,500 to $10,000 events, the championships and the mixed
 * games, where the fields are smaller and full of the same regulars. The $300
 * to $600 mega-fields take days for few points, and the pros mostly pass. A
 * casual player takes events as they come (1).
 */
export function chaseAppeal(tier: Tier, e: EventLook): number {
  if (tier === "casual" || tier === "regular") return 1;
  const strength = tier === "chaser" ? 1 : tier === "tourPro" ? 0.7 : 0.4;
  let appeal = 1;
  const b = e.buyInDollars;
  if (b < 1000) appeal *= 0.2;
  else if (b < 1500) appeal *= 0.6;
  else if (b <= 10_000) appeal *= 1.5;
  else appeal *= 1.3;
  if (e.championship) appeal *= 1.6;
  if (e.mixedOrNonHoldem) appeal *= 1.35;
  if (e.entries > 8000) appeal *= 0.6;
  // Squared for the pros: a mega-field wants nearly everyone who is free, so a mild dislike would barely show.
  return appeal ** (strength * 2);
}

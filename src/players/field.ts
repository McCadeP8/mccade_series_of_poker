/**
 * Field quality (step 12b): how tough an event's players are.
 *
 * Every event has a field character, a toughness number set from its buy-in
 * (bigger buy-ins draw better players). The opponent quality setting shifts it
 * up or down. Players are then drawn from the frozen pool with each player's
 * chance weighted by exp(toughness × z), where z is how many standard
 * deviations their overall sits above the pool average. That is exponential
 * tilting: for a bell-shaped pool, toughness +1 moves the field's average up by
 * about one standard deviation, -1 down by one, 0 draws everyone equally.
 *
 * Overall is display-only in play, but it summarises the skills (mostly
 * Accuracy and the other thinking skills, which follow talent), so tilting by
 * overall moves the whole skill mix: tough fields have more tight-aggressive,
 * accurate, tilt-proof players; soft fields more calling stations and maniacs.
 */
import { comfortableBuyIn } from "../bots/skilledBot";
import { createRng } from "../engine/rng";
import type { GameKind } from "../engine/games";
import type { Player } from "./createPlayer";
import { entryWeight, mixEntryWeight } from "./expertise";

/** The opponent quality setting, shifting the event's own field character. */
export const QUALITIES = ["very soft", "soft", "standard", "tough", "very tough"] as const;
export type Quality = (typeof QUALITIES)[number];

/** How far each quality setting shifts toughness. */
export const QUALITY_SHIFT: Record<Quality, number> = {
  "very soft": -1,
  soft: -0.5,
  standard: 0,
  tough: 0.5,
  "very tough": 1,
};

/** Toughness is kept within this range after the shift. */
export const MAX_TOUGHNESS = 2;

/**
 * An event's field character from its buy-in in dollars: 0 at $1,500 (an
 * ordinary WSOP open event), +0.35 for each doubling, -0.35 for each halving,
 * kept within -1 to +1.25. So $600 is about -0.46 (soft), $10,000 about +0.96
 * (tough), $50,000 and up +1.25.
 */
export function toughnessForBuyIn(dollars: number): number {
  const t = 0.35 * Math.log2(Math.max(1, dollars) / 1500);
  return Math.min(1.25, Math.max(-1, t));
}

/** The toughness actually used: the event's character shifted by the quality setting, within ±MAX_TOUGHNESS. */
export function fieldToughness(eventToughness: number, quality: Quality = "standard"): number {
  return Math.min(MAX_TOUGHNESS, Math.max(-MAX_TOUGHNESS, eventToughness + QUALITY_SHIFT[quality]));
}

const statsCache = new WeakMap<readonly Player[], { mean: number; sd: number }>();
function poolStats(pool: readonly Player[]): { mean: number; sd: number } {
  let s = statsCache.get(pool);
  if (!s) {
    const mean = pool.reduce((a, p) => a + p.overall, 0) / pool.length;
    const sd = Math.sqrt(pool.reduce((a, p) => a + (p.overall - mean) ** 2, 0) / pool.length) || 1;
    s = { mean, sd };
    statsCache.set(pool, s);
  }
  return s;
}

/** Each pool player's weight for an event (see `drawField`): skill by toughness, the buy-in against their bankroll, the game against their specialty. */
export function fieldWeights(pool: readonly Player[], toughness = 0, buyInDollars?: number, game?: GameKind | readonly GameKind[]): Float64Array {
  const { mean, sd } = poolStats(pool);
  const out = new Float64Array(pool.length);
  for (let i = 0; i < pool.length; i++) {
    const p = pool[i]!;
    let weight = Math.exp((toughness * (p.overall - mean)) / sd);
    if (buyInDollars !== undefined) weight /= 1 + (buyInDollars / comfortableBuyIn(p.skills.bankrollShare)) ** 2.5;
    if (game !== undefined) weight *= typeof game === "string" ? entryWeight(p, game) : mixEntryWeight(p, game);
    out[i] = weight;
  }
  return out;
}

/**
 * Draw `count` different players from the pool for an event of this toughness,
 * the same ones for the same seed. Weighted sampling without replacement
 * (Efraimidis–Spirakis: each player gets the key log(u) / weight; the biggest
 * keys are drawn).
 *
 * With `buyInDollars`, players also weigh whether they can afford to play:
 * each is weighted by 1 / (1 + (buy-in / their comfortable buy-in)^2.5), so a
 * $100,000 event draws players for whom that is money they can spend, and a
 * $400 event draws nearly anyone. Leave it out for the field by skill alone.
 *
 * With `game`, specialists weigh it too (`entryWeight`): Omaha experts flock
 * to Omaha events, Hold'em experts mostly skip them. A mixed event passes its
 * games: each player weighs them all (`mixEntryWeight`), so H.O.R.S.E. draws
 * the mixed-game crowd.
 */
export function drawField(pool: readonly Player[], count: number, seed: number, toughness = 0, buyInDollars?: number, game?: GameKind | readonly GameKind[]): Player[] {
  const n = Math.min(count, pool.length);
  if (n <= 0) return [];
  const rng = createRng(seed ^ 0x5bd1e995);
  const weights = fieldWeights(pool, toughness, buyInDollars, game);
  const keys = new Float64Array(pool.length);
  for (let i = 0; i < pool.length; i++) keys[i] = Math.log(rng() || Number.MIN_VALUE) / weights[i]!;
  const order = Array.from({ length: pool.length }, (_, i) => i);
  order.sort((a, b) => keys[b]! - keys[a]!);
  return order.slice(0, n).map((i) => pool[i]!);
}

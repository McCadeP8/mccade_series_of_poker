/**
 * Every pool player's starting bankroll: the money they bring to the series,
 * before any world (career) plays out. Each is different from every other.
 *
 * It follows the player's Buy-in vs bankroll skill (`bankrollShare`): the
 * buy-in they're comfortable with (`comfortableBuyIn`, the same number that
 * decides whether they fire another bullet) is about 2% of their roll, so
 * the median player brings about $75,000, the deepest pros tens of millions
 * and the shallowest a few thousand. A personal wobble by id (about ±40%)
 * keeps two players with the same skill apart. No one brings less than enough
 * for a couple of the cheapest buy-ins.
 *
 * Amounts are whole dollars. Any two that land on the same dollar are pulled
 * apart a dollar at a time (in id order), so every bankroll is unique.
 */
import { comfortableBuyIn } from "../bots/skilledBot";
import type { Player } from "./createPlayer";

/** The comfortable buy-in is this share of the roll: 50 buy-ins. */
export const BUY_INS_IN_ROLL = 50;
/** No one starts below this. */
export const MIN_BANKROLL = 2_500;

/** A steady 0-1 number from an id (the same every time). */
function unitOf(id: number, salt: number): number {
  let h = (Math.imul(id ^ salt, 0x9e3779b1) ^ 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** The bankroll before uniqueness: skill, then the player's own wobble. */
export function rawBankroll(p: Pick<Player, "id" | "skills">): number {
  const base = comfortableBuyIn(p.skills.bankrollShare) * BUY_INS_IN_ROLL;
  // A bell-ish wobble from three rolls: about ±40% either way at the extremes.
  const wobble = (unitOf(p.id, 0x51ed) + unitOf(p.id, 0x2b7) + unitOf(p.id, 0x93a1)) / 3 - 0.5;
  return Math.max(MIN_BANKROLL + unitOf(p.id, 0x77) * 2_500, base * Math.exp(wobble * 1.4));
}

/** Every player's starting bankroll, by id: whole dollars, no two the same. */
export function startingBankrolls(players: readonly Pick<Player, "id" | "skills">[]): Map<number, number> {
  const out = new Map<number, number>();
  const taken = new Set<number>();
  for (const p of [...players].sort((a, b) => a.id - b.id)) {
    let amount = Math.round(rawBankroll(p));
    while (taken.has(amount)) amount++;
    taken.add(amount);
    out.set(p.id, amount);
  }
  return out;
}

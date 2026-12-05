/**
 * Bounties: cash for knocking players out, paid on top of the prize pool.
 *
 * - Knockout ("bounty"): every entry carries the same bounty, say $500 at the
 *   WSOP's $1,500 Super Turbo Bounty. Whoever wins the busted player's last
 *   chips collects it; a chopped pot splits it. The winner keeps their own.
 * - Mystery bounty: part of each buy-in ($3,000 of the WSOP's $10,000) goes to
 *   a bounty pool. Nothing is paid for knockouts until Day 2 (and registration
 *   has closed); then every knockout draws a random envelope, from a few small
 *   ones up to one big top prize. The envelopes are made when bounties start, one
 *   for each player still in; the winner draws the last.
 *
 * Bounties are dollars, not chips, so the 10:1 chip scale doesn't touch them.
 */
import { createRng } from "../engine/rng";

export interface BountyRules {
  readonly kind: "knockout" | "mystery";
  /** Dollars from each buy-in: the bounty on every head, or what goes into the mystery pool. */
  readonly amount: number;
  /** Mystery bounties: knockouts pay from this day (WSOP: Day 2). */
  readonly fromDay?: number;
}

export interface BountyState {
  /** Dollars won from bounties, by player id (entry). */
  readonly won: Readonly<Record<number, number>>;
  /** Mystery bounties: envelopes still to be drawn (absent until bounties start). */
  readonly envelopes?: readonly number[];
  /** Every bounty paid: who won it, from whom, how much and when. */
  readonly log: readonly BountyPaid[];
}

export interface BountyPaid {
  readonly to: number;
  readonly from: number;
  readonly amount: number;
  readonly clockMs: number;
}

export const NO_BOUNTIES: BountyState = { won: {}, log: [] };

/**
 * The mystery envelopes for a pool and a number of players, biggest first, in
 * whole dollars that add up to the pool. Shaped on the WSOP's: the top envelope
 * about an eighth of the pool ($250,000 of $1.85 million in the 2025 $10,000),
 * a handful of big ones, a quarter at twice the floor, and the rest the floor
 * (the 2024 Mystery Millions: most envelopes the minimum, a few large).
 */
export function mysteryEnvelopes(pool: number, n: number): number[] {
  if (n <= 0) return [];
  if (n === 1) return [pool];
  // Top tiers as shares of the pool, fewer and smaller in small fields.
  const tiers: [count: number, share: number][] = [
    [1, 0.13],
    [1, 0.06],
    [2, 0.03],
    [4, 0.015],
  ];
  const out: number[] = [];
  let used = 0;
  for (const [count, share] of tiers) {
    for (let i = 0; i < count && out.length < Math.floor(n / 4); i++) {
      out.push(pool * share);
      used += pool * share;
    }
  }
  const rest = n - out.length;
  const doubles = Math.round(rest * 0.25);
  const floor = (pool - used) / (rest + doubles);
  for (let i = 0; i < rest; i++) out.push(floor * (i < doubles ? 2 : 1));
  // Whole dollars (round $100s for big pools), the remainder in the top envelope.
  const unit = pool >= 100_000 ? 100 : 1;
  const rounded = out.map((v) => Math.max(unit, Math.floor(v / unit) * unit));
  rounded[0]! += pool - rounded.reduce((a, b) => a + b, 0);
  return rounded.sort((a, b) => b - a);
}

/** Draws one envelope at random (repeatably from `seed`): the amount, and the envelopes left. */
export function drawEnvelope(envelopes: readonly number[], seed: number): { amount: number; left: number[] } {
  if (envelopes.length === 0) return { amount: 0, left: [] };
  const i = Math.floor(createRng(seed >>> 0)() * envelopes.length);
  return { amount: envelopes[i]!, left: [...envelopes.slice(0, i), ...envelopes.slice(i + 1)] };
}

/** Splits a bounty between the players who won a chopped pot: whole dollars, the odd ones to the first. */
export function splitBounty(amount: number, winners: number): number[] {
  if (winners <= 0) return [];
  const each = Math.floor(amount / winners);
  return Array.from({ length: winners }, (_, i) => each + (i === 0 ? amount - each * winners : 0));
}

/**
 * Who knocked a player out: the winners of the last pot they were in (the one
 * their final chips went into), by hand seat.
 */
export function knockedOutBy(pots: readonly { readonly eligible: readonly number[]; readonly winners: readonly number[]; readonly lowWinners?: readonly number[] }[], seat: number): number[] {
  for (let i = pots.length - 1; i >= 0; i--) {
    const p = pots[i]!;
    // Hi-lo: the high and low winners of that pot share the knockout.
    if (p.eligible.includes(seat)) return [...new Set([...p.winners, ...(p.lowWinners ?? [])])].filter((w) => w !== seat);
  }
  return [];
}

/** What one more knockout is worth on average right now, dollars (0 while mystery bounties haven't started). */
export function bountyValue(rules: BountyRules | undefined, state: BountyState | undefined): number {
  if (!rules) return 0;
  if (rules.kind === "knockout") return rules.amount;
  const env = state?.envelopes;
  if (!env || env.length === 0) return 0;
  return env.reduce((a, b) => a + b, 0) / env.length;
}

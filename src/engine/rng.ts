/**
 * Seeded random number generator.
 *
 * The engine never calls Math.random directly. Every shuffle takes an Rng, so a
 * hand can be replayed exactly from its seed (build plan steps 5 and 18).
 */
export type Rng = () => number;

/** mulberry32: small, fast, and good enough for shuffling. Returns values in [0, 1). */
export function createRng(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A seed for when no replay is needed. */
export function randomSeed(): number {
  return Math.floor(Math.random() * 0x100000000);
}

/**
 * ICM (the Independent Chip Model, Malmuth–Harville): what a tournament stack
 * is worth in prize money. Each player's chance of finishing 1st is their share
 * of the chips; given who finished 1st, the chance of 2nd is a share of the
 * chips that remain, and so on down the paid places.
 */

/**
 * Each player's expected prize. `stacks` may include zeros (busted players
 * get nothing). `payouts[0]` is the prize for 1st.
 */
export function icmEquities(stacks: readonly number[], payouts: readonly number[]): number[] {
  const n = stacks.length;
  // The exact sum doubles with every player: beyond a dozen, sample finishing orders instead.
  if (n > EXACT_UP_TO) return sampledEquities(stacks, payouts);
  const equity = new Array<number>(n).fill(0);
  const places = Math.min(payouts.length, stacks.filter((s) => s > 0).length);
  const memo = new Map<number, number[]>();

  // Expected prizes from place `place` down, given the players in `taken` (a bitmask) have already finished above.
  const fromPlace = (taken: number, place: number): number[] => {
    const key = taken * 16 + place;
    const cached = memo.get(key);
    if (cached) return cached;
    const result = new Array<number>(n).fill(0);
    if (place < places) {
      let remaining = 0;
      for (let i = 0; i < n; i++) if (!(taken & (1 << i))) remaining += stacks[i]!;
      if (remaining > 0) {
        for (let i = 0; i < n; i++) {
          if (taken & (1 << i) || stacks[i]! <= 0) continue;
          const p = stacks[i]! / remaining;
          result[i]! += p * payouts[place]!;
          const below = fromPlace(taken | (1 << i), place + 1);
          for (let j = 0; j < n; j++) result[j]! += p * below[j]!;
        }
      }
    }
    memo.set(key, result);
    return result;
  };

  const all = fromPlace(0, 0);
  for (let i = 0; i < n; i++) equity[i] = all[i]!;
  return equity;
}

/**
 * The share of the time a player must win an all-in call for it to be worth
 * as much as folding, in prize money (ICM), and the same figure in chips.
 *
 * `stacks` are everyone's chips behind (not yet in the pot), `pot` is every chip
 * already in the middle, and `me` calls `call` more against `opponent`, who
 * takes the pot if `me` folds or loses. The pot otherwise goes to `me`.
 */
export function icmCallNeed(
  stacks: readonly number[],
  pot: number,
  me: number,
  opponent: number,
  call: number,
  payouts: readonly number[],
): { icm: number; chips: number } {
  const risk = Math.min(call, stacks[me]!);
  const after = (myChange: number, theirChange: number) =>
    stacks.map((s, i) => (i === me ? s + myChange : i === opponent ? s + theirChange : s));
  const fold = icmEquities(after(0, pot), payouts)[me]!;
  const win = icmEquities(after(pot, 0), payouts)[me]!;
  // Losing everything still pays the place you bust in (2nd heads-up, for example).
  const lostStacks = after(-risk, pot + risk);
  const lose =
    lostStacks[me]! > 0
      ? icmEquities(lostStacks, payouts)[me]!
      : (payouts[lostStacks.filter((s, i) => i !== me && s > 0).length] ?? 0);
  const icm = win > lose ? (fold - lose) / (win - lose) : 1;
  const chips = risk / (pot + risk);
  return { icm: Math.min(1, Math.max(0, icm)), chips };
}

const EXACT_UP_TO = 12;

/**
 * ICM by sampling, for big fields: the same model (Malmuth–Harville), drawn as
 * a race. Each player gets a random finishing "time" -ln(u) / stack; sorting by
 * it, last time first, gives a finishing order with exactly Harville's chances
 * (1st with chance stack / chips left, and so on). Deterministic (fixed seed),
 * so the numbers don't flicker. About ±1% of a prize on a few thousand draws.
 */
function sampledEquities(stacks: readonly number[], payouts: readonly number[]): number[] {
  const live = stacks.flatMap((s, i) => (s > 0 ? [i] : []));
  const equity = new Array<number>(stacks.length).fill(0);
  const places = Math.min(payouts.length, live.length);
  if (places === 0) return equity;
  const trials = Math.max(300, Math.min(20_000, Math.floor(3_000_000 / (live.length * Math.max(1, Math.log2(live.length))))));
  let seed = 0x9e3779b9;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return (((x ^ (x >>> 14)) >>> 0) + 0.5) / 4294967296;
  };
  const times = new Float64Array(live.length);
  const order = live.map((_, k) => k);
  for (let trial = 0; trial < trials; trial++) {
    for (let k = 0; k < live.length; k++) times[k] = -Math.log(rand()) / stacks[live[k]!]!;
    // 1st is the smallest time; only the paid places matter.
    order.sort((a, b) => times[a]! - times[b]!);
    for (let place = 0; place < places; place++) equity[live[order[place]!]!]! += payouts[place]!;
  }
  for (let i = 0; i < equity.length; i++) equity[i]! /= trials;
  return live.length > 40 ? smoothed(stacks, live, equity) : equity;
}

/**
 * Sampling noise taken out: each player's value is read off a straight line fitted
 * through the players with the nearest stacks (so equal stacks get equal values),
 * then all are scaled so the prize pool still adds up.
 */
function smoothed(stacks: readonly number[], live: readonly number[], raw: readonly number[]): number[] {
  const byStack = [...live].sort((a, b) => stacks[a]! - stacks[b]!);
  const n = byStack.length;
  const half = Math.max(5, Math.round(n / 40));
  // Prefix sums of s, e, s², s·e for the window fits.
  const S = new Float64Array(n + 1), E = new Float64Array(n + 1), SS = new Float64Array(n + 1), SE = new Float64Array(n + 1);
  for (let k = 0; k < n; k++) {
    const st = stacks[byStack[k]!]!, e = raw[byStack[k]!]!;
    S[k + 1] = S[k]! + st; E[k + 1] = E[k]! + e; SS[k + 1] = SS[k]! + st * st; SE[k + 1] = SE[k]! + st * e;
  }
  const out = new Array<number>(stacks.length).fill(0);
  let total = 0, fitted = 0;
  for (let k = 0; k < n; k++) {
    // Widen the window over every player with the same stack.
    let lo = Math.max(0, k - half), hi = Math.min(n, k + half + 1);
    const st = stacks[byStack[k]!]!;
    while (lo > 0 && stacks[byStack[lo - 1]!] === st) lo--;
    while (hi < n && stacks[byStack[hi]!] === st) hi++;
    const m = hi - lo, ms = (S[hi]! - S[lo]!) / m, me = (E[hi]! - E[lo]!) / m;
    const varS = (SS[hi]! - SS[lo]!) / m - ms * ms;
    const slope = varS > 1e-9 ? ((SE[hi]! - SE[lo]!) / m - ms * me) / varS : 0;
    const v = Math.max(0, me + slope * (st - ms));
    out[byStack[k]!] = v;
    fitted += v;
    total += raw[byStack[k]!]!;
  }
  if (fitted > 0) for (const i of live) out[i]! *= total / fitted;
  return out;
}

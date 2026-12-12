/**
 * WSOP-style payouts, fitted to real WSOP prize lists (2025 $5,000 8-max with
 * 693 and 735 entries, 2025 $2,500 with 1,493, 2026 $5,000 8-max with 570):
 *
 * - 15% of the entries are paid.
 * - The min cash is twice the buy-in.
 * - Places 1 to 9 are paid one by one: 2nd gets about two thirds of 1st, and
 *   each step down after that keeps a little more (`TOP_RATIOS`).
 * - Then bands: 10-11, then (for a 9-handed event) 12-13 and 14-17, or (8-handed)
 *   12-15, then one table at a time, then three tables at a time from about
 *   place 11 tables down. Each band gets `BAND_FIRST_RATIO` of the one above,
 *   creeping up by `BAND_RATIO_STEP` a band.
 * - Once a band would pay less than the min cash, it and every place below get
 *   the min cash.
 * - The size of 1st place is whatever makes it all add up to the prize pool.
 */

/** Place k+1 ÷ place k for k = 1..8 (2nd/1st, 3rd/2nd, ... 9th/8th), averaged over the real events. */
export const TOP_RATIOS = [0.667, 0.705, 0.714, 0.724, 0.735, 0.746, 0.757, 0.77];
/** 10th-11th ÷ 9th, and how much each later band's ratio rises. */
export const BAND_FIRST_RATIO = 0.785;
export const BAND_RATIO_STEP = 0.0115;
/** The flattest a band step gets: fitted to the 2025 Main Event (9,735 entries: 1st $10M, 2nd $6M, about 450 places at the min cash; this gives $9.1M, $6.1M and 434). */
export const BAND_RATIO_MAX = 0.95;
/** Share of entries paid, and the min cash in buy-ins. */
export const PAID_SHARE = 0.15;
export const MIN_CASH_BUYINS = 2;

/** The places paid together below 9th, as [first, last] (from 1), for this table size. */
export function wsopBands(paid: number, tableMax = 9): [number, number][] {
  const bands: [number, number][] = [];
  if (paid <= 9) return bands;
  const sizes = tableMax >= 9 ? [2, 2, 4] : [2, 4];
  let at = 10;
  let k = 0;
  while (at <= paid) {
    const size = k < sizes.length ? sizes[k]! : at > 11 * tableMax ? 3 * tableMax : tableMax;
    const last = Math.min(paid, at + size - 1);
    bands.push([at, last]);
    at = last + 1;
    k++;
  }
  return bands;
}

/**
 * Prizes by place (1st first) for a pool shared by `paid` places. `minCash` is
 * the floor; `tableMax` shapes the bands. Rounded to whole dollars, with the
 * rounding left over added to 1st so the total is exactly the pool (`unit`: whole dollars, or tenths for the small test events played in buy-in units).
 */
export function wsopPrizes(pool: number, paid: number, minCash: number, tableMax = 9, unit = 1): number[] {
  const round = (x: number) => Math.round(x / unit) * unit;
  if (paid <= 0) return [];
  if (paid === 1) return [round(pool)];
  // Shape relative to 1st = 1.
  const shape: number[] = [1];
  for (let k = 1; k < Math.min(9, paid); k++) shape.push(shape[k - 1]! * TOP_RATIOS[k - 1]!);
  const bands = wsopBands(paid, tableMax);
  let level = shape[shape.length - 1]!;
  // The ratio creeps up toward flat, never past it: a deeper band never pays more than the one above. (Past
  // about 20 bands, in fields of several thousand, it went over 1; the deep bands then grew, the search for
  // 1st jumped past the pool, and 1st took the shortfall: $49 million of a $86 million Main Event.)
  const bandShape = bands.map((_, j) => (level *= Math.min(BAND_RATIO_MAX, BAND_FIRST_RATIO + BAND_RATIO_STEP * j)));

  // Find 1st so that the prizes (floored at the min cash from the first band that would fall below it) add up to the pool.
  const total = (first: number) => {
    let sum = 0;
    for (const s of shape) sum += Math.max(minCash, s * first);
    let floored = false;
    bands.forEach(([from, to], j) => {
      const v = bandShape[j]! * first;
      if (v <= minCash) floored = true;
      sum += (to - from + 1) * (floored ? minCash : v);
    });
    return sum;
  };
  // Not enough money for the floor everywhere: share it evenly by shape instead.
  const floorOnly = paid * minCash;
  const useFloor = floorOnly < pool * 0.9;
  const floor = useFloor ? minCash : 0;
  let lo = 0;
  let hi = pool;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    const t = useFloor ? total(mid) : shape.reduce((a, s) => a + s * mid, 0) + bands.reduce((a, [f, l], j) => a + (l - f + 1) * bandShape[j]! * mid, 0);
    if (t > pool) hi = mid;
    else lo = mid;
  }
  const first = lo;
  const prizes: number[] = shape.map((s) => Math.max(floor, round(s * first)));
  let floored = false;
  bands.forEach(([from, to], j) => {
    const v = bandShape[j]! * first;
    if (useFloor && v <= minCash) floored = true;
    for (let p = from; p <= to; p++) prizes.push(floored ? round(minCash) : round(v));
  });
  // Rounding: whatever is left over goes to 1st.
  prizes[0] = Math.round((prizes[0]! + pool - prizes.reduce((a, b) => a + b, 0)) / unit * 1e6) / 1e6 * unit;
  return prizes;
}

/** WSOP payouts for a field: 15% paid, min cash twice the buy-in, the pool from each entry's prize share. */
export function wsopPayouts(entries: number, buyIn: number, prizeShare: number, tableMax = 9, paidShare = PAID_SHARE): number[] {
  const paid = Math.max(1, Math.min(entries - 1, Math.round(entries * paidShare)));
  return wsopPrizes(entries * buyIn * prizeShare, paid, MIN_CASH_BUYINS * buyIn, tableMax, buyIn >= 100 ? 1 : 0.1);
}

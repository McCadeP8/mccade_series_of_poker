/**
 * Fits the Omaha starting-hand weights in src/engine/omahaStrength.ts: deals
 * random hands, measures each one's share of a three-way all-in pot by Monte
 * Carlo (both halves in hi-lo), and fits the features to it by least squares.
 *
 * Run: npx tsx src/cli/omahaFit.ts [game] [hands] [trials]
 */
import { createDeck, type Card } from "../engine/cards";
import { holeCardCount, isHiLo, type GameKind } from "../engine/games";
import { estimateEquity } from "../engine/handStrength";
import { FEATURES, omahaFeatures } from "../engine/omahaStrength";
import { createRng } from "../engine/rng";

const games = (process.argv[2] ? [process.argv[2]] : ["omaha", "omaha8", "omaha5", "bigO"]) as GameKind[];
const HANDS = Number(process.argv[3] ?? 3000);
const TRIALS = Number(process.argv[4] ?? 300);

/** Solves (XᵀX + λI) w = Xᵀy by Gaussian elimination. */
function fit(xs: number[][], ys: number[], lambda = 1e-3): number[] {
  const m = xs[0]!.length;
  const a = Array.from({ length: m }, () => new Array<number>(m + 1).fill(0));
  xs.forEach((x, n) => {
    for (let i = 0; i < m; i++) {
      for (let j = 0; j < m; j++) a[i]![j]! += x[i]! * x[j]!;
      a[i]![m]! += x[i]! * ys[n]!;
    }
  });
  for (let i = 1; i < m; i++) a[i]![i]! += lambda * xs.length;
  for (let c = 0; c < m; c++) {
    let p = c;
    for (let r = c + 1; r < m; r++) if (Math.abs(a[r]![c]!) > Math.abs(a[p]![c]!)) p = r;
    [a[c], a[p]] = [a[p]!, a[c]!];
    const d = a[c]![c]! || 1e-12;
    for (let r = 0; r < m; r++) {
      if (r === c) continue;
      const f = a[r]![c]! / d;
      for (let k = c; k <= m; k++) a[r]![k]! -= f * a[c]![k]!;
    }
  }
  return a.map((row, i) => row[m]! / (row[i]! || 1e-12));
}

const show = (h: readonly Card[]) => h.map((c) => `${"23456789TJQKA"[c.rank - 2]}${c.suit}`).join("");
const rankOf = (xs: number[]) => {
  const order = xs.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const r = new Array<number>(xs.length);
  order.forEach(([, i], k) => (r[i] = k));
  return r;
};

for (const game of games) {
  const rng = createRng(77);
  const deck = createDeck();
  const k = holeCardCount(game);
  const hands: Card[][] = [];
  const xs: number[][] = [];
  const ys: number[] = [];
  const started = Date.now();
  for (let n = 0; n < HANDS; n++) {
    for (let i = 0; i < k; i++) {
      const j = i + Math.floor(rng() * (deck.length - i));
      [deck[i], deck[j]] = [deck[j]!, deck[i]!];
    }
    const hole = deck.slice(0, k);
    hands.push(hole);
    xs.push(omahaFeatures(hole));
    // estimateEquity cuts Omaha's trials (10x, 16x for five cards); ask for that many more.
    ys.push(estimateEquity(hole, [], 2, TRIALS * (k > 4 ? 16 : 10), rng, isHiLo(game)));
  }
  const w = fit(xs, ys);
  const pred = xs.map((x) => x.reduce((s, v, i) => s + v * w[i]!, 0));
  const mean = ys.reduce((a, b) => a + b, 0) / ys.length;
  const ssTot = ys.reduce((s, y) => s + (y - mean) ** 2, 0);
  const ssRes = ys.reduce((s, y, i) => s + (y - pred[i]!) ** 2, 0);
  const ry = rankOf(ys);
  const rp = rankOf(pred);
  const nn = ys.length;
  const spearman = 1 - (6 * ry.reduce((s, r, i) => s + (r - rp[i]!) ** 2, 0)) / (nn * (nn * nn - 1));
  console.log(`\n${game}: ${HANDS} hands, ${((Date.now() - started) / 1000).toFixed(0)}s, mean share ${mean.toFixed(3)}, R² ${(1 - ssRes / ssTot).toFixed(3)}, rank correlation ${spearman.toFixed(3)}`);
  console.log(`  ${game}: [${w.map((v) => v.toFixed(4)).join(", ")}],`);
  FEATURES.forEach((f, i) => console.log(`    ${f.padEnd(14)} ${w[i]!.toFixed(4)}`));
  const order = pred.map((p, i) => i).sort((a, b) => pred[b]! - pred[a]!);
  console.log(`  Best: ${order.slice(0, 8).map((i) => `${show(hands[i]!)} ${ys[i]!.toFixed(2)}`).join(", ")}`);
  console.log(`  Worst: ${order.slice(-6).map((i) => `${show(hands[i]!)} ${ys[i]!.toFixed(2)}`).join(", ")}`);
}

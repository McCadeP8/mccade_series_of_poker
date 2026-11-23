/**
 * Does skill pay at deep stacks? Draws 8-handed tables from the field a buy-in
 * attracts and plays them at 250 big blinds (big blind ante, stacks reset each
 * hand). Each deal is replayed 8 times with the players rotated round the seats
 * (duplicate poker), so every player gets every seat's cards and card luck
 * cancels out. Reports big blinds won per 100 hands by overall band, with 95%
 * ranges, and how win rate tracks overall.
 *
 * Run: npm run band-matches -- [tables] [handsPerDeal] [buyIn] [stackBb]
 */
import { readFileSync } from "node:fs";
import { SKILL_NAMES } from "../bots/botInput";
import { rankCorrelation, simulateTable } from "../bots/skillStats";
import { drawField, toughnessForBuyIn } from "../players/field";
import { decodePool } from "../players/pool";

const TABLES = Number(process.argv[2] ?? 60);
const HANDS = Number(process.argv[3] ?? 100);
const BUY_IN = Number(process.argv[4] ?? 5000);
const STACK_BB = Number(process.argv[5] ?? 250);
const SEATS = 8;
const BB = 10;

const pool = decodePool(JSON.parse(readFileSync("public/players.json", "utf8")));
const BANDS = ["under 40", "40-54", "55-69", "70+"] as const;
const bandOf = (overall: number) => (overall < 40 ? 0 : overall < 55 ? 1 : overall < 70 ? 2 : 3);
/** Per band: each player's bb/100 over all their rotations (one number per player, for honest error bars). */
const perPlayer = BANDS.map(() => [] as number[]);
const overalls: number[] = [];
const skillRows: Record<string, number>[] = [];
const rates: number[] = [];
const started = Date.now();

for (let t = 0; t < TABLES; t++) {
  const players = drawField(pool, SEATS, 9100 + t, toughnessForBuyIn(BUY_IN), BUY_IN);
  const net = new Array<number>(SEATS).fill(0);
  for (let r = 0; r < SEATS; r++) {
    // Rotation r: player i sits in seat (i + r) % SEATS; same seed, so the same cards fall in each seat.
    const order = Array.from({ length: SEATS }, (_, seat) => players[(seat - r + SEATS) % SEATS]!);
    const stats = simulateTable(order.map((p) => p.skills), { hands: HANDS, seed: 7000 + t, stackBb: STACK_BB, equityTrials: 12 });
    stats.forEach((s, seat) => {
      const i = (seat - r + SEATS) % SEATS;
      net[i] = net[i]! + s.net;
    });
  }
  players.forEach((p, i) => {
    const rate = (net[i]! / BB / (HANDS * SEATS)) * 100;
    perPlayer[bandOf(p.overall)]!.push(rate);
    overalls.push(p.overall);
    skillRows.push({ ...p.skills });
    rates.push(rate);
  });
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const sd = (xs: number[]) => Math.sqrt(xs.reduce((a, x) => a + (x - mean(xs)) ** 2, 0) / Math.max(1, xs.length - 1));
console.log(`${TABLES} tables × ${SEATS} rotations × ${HANDS} hands, ${STACK_BB} BB deep, the $${BUY_IN.toLocaleString("en-US")} field (${((Date.now() - started) / 1000).toFixed(0)}s)`);
console.log("  band        players   bb/100   95% range");
BANDS.forEach((name, i) => {
  const xs = perPlayer[i]!;
  const m = mean(xs);
  const margin = (1.96 * sd(xs)) / Math.sqrt(Math.max(1, xs.length));
  console.log(`  ${name.padEnd(10)} ${String(xs.length).padStart(7)}   ${m.toFixed(1).padStart(6)}   ±${margin.toFixed(1)}`);
});
console.log(`Rank correlation of overall with win rate: ${rankCorrelation(overalls, rates).toFixed(2)} (0 = skill doesn't pay; clearly positive = it does)`);
console.log("Each skill's rank correlation with win rate (positive: more of it wins more, here):");
const corr = SKILL_NAMES.map((k) => [k, rankCorrelation(skillRows.map((r) => r[k]!), rates)] as const).sort((a, b) => b[1] - a[1]);
for (const [k, c] of corr) console.log(`  ${k.padEnd(20)} ${c >= 0 ? "+" : ""}${c.toFixed(2)}`);

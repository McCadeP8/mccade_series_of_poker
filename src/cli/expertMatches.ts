/**
 * Do specialists win more in their game? Draws 8-handed tables from the field
 * an event of that game attracts (experts favour their own game) and plays
 * them deep (stacks reset each hand). Each deal is replayed 8 times with the
 * players rotated round the seats (duplicate poker), so card luck cancels.
 * Everyone plays with the skills they bring to the game (`playSkills`).
 * Reports big blinds won per 100 hands for the game's experts and everyone
 * else by overall band, and in Omaha by Omaha feel.
 *
 * Run: npx tsx src/cli/expertMatches.ts [game] [tables] [handsPerDeal] [buyIn] [stackBb] [limit]
 */
import { readFileSync } from "node:fs";
import { simulateTable } from "../bots/skillStats";
import type { GameKind } from "../engine/games";
import { expertiseOf, isExpertIn, playSkills } from "../players/expertise";
import { drawField, toughnessForBuyIn } from "../players/field";
import { decodePool } from "../players/pool";
import { isStud } from "../engine/stud";

const GAME = (process.argv[2] ?? "omaha") as GameKind;
const TABLES = Number(process.argv[3] ?? 40);
const HANDS = Number(process.argv[4] ?? 60);
const BUY_IN = Number(process.argv[5] ?? 1500);
const STACK_BB = Number(process.argv[6] ?? 100);
const LIMIT = process.argv[7] === "limit";
const SEATS = 8;
const BB = 10;

/** Omaha feel in Omaha, Stud feel in Stud; 2 for an expert in a sister game. */
const feelOf = (p: (typeof pool)[number]) => {
  const e = expertiseOf(p);
  if (isStud(GAME)) return e.stud || e.studHiLo || e.razz ? 2 : e.studFeel;
  return e.omaha || e.omahaHiLo ? 2 : e.omahaFeel;
};
const pool = decodePool(JSON.parse(readFileSync("public/players.json", "utf8")));
const rows: { rate: number; expert: boolean; overall: number; feel: number }[] = [];
const started = Date.now();
for (let t = 0; t < TABLES; t++) {
  const players = drawField(pool, SEATS, 4100 + t, toughnessForBuyIn(BUY_IN), BUY_IN, GAME);
  const net = new Array<number>(SEATS).fill(0);
  for (let r = 0; r < SEATS; r++) {
    // Rotation r: player i sits in seat (i + r) % SEATS; same seed, so the same cards fall in each seat.
    const order = Array.from({ length: SEATS }, (_, seat) => players[(seat - r + SEATS) % SEATS]!);
    const stats = simulateTable(order.map((p) => playSkills(p, GAME)), { hands: HANDS, seed: 6000 + t, stackBb: STACK_BB, equityTrials: 12, game: GAME, limit: LIMIT });
    stats.forEach((s, seat) => {
      const i = (seat - r + SEATS) % SEATS;
      net[i] = net[i]! + s.net;
    });
  }
  players.forEach((p, i) => rows.push({ rate: (net[i]! / BB / (HANDS * SEATS)) * 100, expert: isExpertIn(p, GAME), overall: p.overall, feel: feelOf(p) }));
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const sd = (xs: number[]) => Math.sqrt(xs.reduce((a, x) => a + (x - mean(xs)) ** 2, 0) / Math.max(1, xs.length - 1));
const line = (name: string, xs: number[]) =>
  console.log(`  ${name.padEnd(30)} ${String(xs.length).padStart(5)}   ${mean(xs).toFixed(1).padStart(6)}   ±${((1.96 * sd(xs)) / Math.sqrt(Math.max(1, xs.length))).toFixed(1)}`);
console.log(`${GAME}${LIMIT ? " (limit)" : ""}: ${TABLES} tables × ${SEATS} rotations × ${HANDS} hands, ${STACK_BB} BB deep, the $${BUY_IN.toLocaleString("en-US")} field (${((Date.now() - started) / 1000).toFixed(0)}s)`);
console.log("  group                          players  bb/100   95% range");
line("experts", rows.filter((r) => r.expert).map((r) => r.rate));
line("experts, overall 60-75", rows.filter((r) => r.expert && r.overall >= 60 && r.overall < 75).map((r) => r.rate));
for (const [lo, hi] of [[0, 45], [45, 60], [60, 75], [75, 100]] as const) line(`others, overall ${lo}-${hi}`, rows.filter((r) => !r.expert && r.overall >= lo && r.overall < hi).map((r) => r.rate));
if (GAME !== "holdem") {
  const F = isStud(GAME) ? "Stud" : "Omaha";
  line(`others, ${F} feel below -0.3`, rows.filter((r) => !r.expert && r.feel < -0.3).map((r) => r.rate));
  line(`others, ${F} feel -0.3 to 0.3`, rows.filter((r) => !r.expert && r.feel >= -0.3 && r.feel <= 0.3).map((r) => r.rate));
  line(`others, ${F} feel above 0.3`, rows.filter((r) => !r.expert && r.feel > 0.3 && r.feel <= 1).map((r) => r.rate));
  line(`experts in a sister game`, rows.filter((r) => !r.expert && r.feel > 1).map((r) => r.rate));
}

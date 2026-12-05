/**
 * Deep-stack good play: for each style skill, which value wins most at 250 big
 * blinds against a real field?
 *
 * 8-handed tables, big blind ante, stacks reset each hand. Four seats are drawn
 * from the field a $5,000 event attracts. The other four are test bots: one
 * strong pool player (overall 65 to 85) copied four times, the copies differing
 * only in the skill under test, spread from low to high. Each bot's result is
 * plotted against the value the bot actually plays (`effectiveSkills`: the
 * skill re-centred and pulled toward good play by Accuracy), and a curve fitted
 * through them gives the best value: the deep-stack good-play target.
 *
 * Also for Omaha: pass a game (omaha, omaha8, omaha5, bigO; pot limit), a
 * stack depth and a buy-in; the field is the one that game's events draw.
 *
 * Run: npm run deep-peaks -- [tables] [hands per table] [skill,skill,...|all] [game] [stackBb] [buyIn]
 */
import { readFileSync } from "node:fs";
import type { SkillName, Skills } from "../bots/botInput";
import { simulateTable } from "../bots/skillStats";
import { effectiveSkills } from "../bots/skilledBot";
import type { GameKind } from "../engine/games";
import { createRng } from "../engine/rng";
import { drawField, toughnessForBuyIn } from "../players/field";
import { decodePool } from "../players/pool";

const TABLES = Number(process.argv[2] ?? 60);
const HANDS = Number(process.argv[3] ?? 1500);
export const STYLE_SKILLS: SkillName[] = [
  "handsPlayed", "raiseVsCall", "reRaise", "foldToReRaise", "steal", "blindDefense",
  "cBet", "foldToBets", "aggression", "bluff", "checkRaise", "showdown", "betSizing",
];
const ONLY = process.argv[4] && process.argv[4] !== "all" ? (process.argv[4].split(",") as SkillName[]) : STYLE_SKILLS;
const GAME = (process.argv[5] ?? "holdem") as GameKind;
const STACK_BB = Number(process.argv[6] ?? 250);
const BUY_IN = Number(process.argv[7] ?? 5000);
const BB = 10;
const TEST = 4;

const pool = decodePool(JSON.parse(readFileSync("public/players.json", "utf8")));
const strong = pool.filter((p) => p.overall >= 65 && p.overall <= 85);

function fitQuadratic(xs: number[], ys: number[]) {
  const s = (f: (x: number, y: number) => number) => xs.reduce((sum, x, i) => sum + f(x, ys[i]!), 0);
  const n = xs.length;
  const m = [
    [n, s((x) => x), s((x) => x * x), s((_, y) => y)],
    [s((x) => x), s((x) => x * x), s((x) => x ** 3), s((x, y) => x * y)],
    [s((x) => x * x), s((x) => x ** 3), s((x) => x ** 4), s((x, y) => x * x * y)],
  ];
  for (let col = 0; col < 3; col++)
    for (let row = col + 1; row < 3; row++) {
      const f = m[row]![col]! / m[col]![col]!;
      for (let k = col; k < 4; k++) m[row]![k]! -= f * m[col]![k]!;
    }
  const c = m[2]![3]! / m[2]![2]!;
  const b = (m[1]![3]! - m[1]![2]! * c) / m[1]![1]!;
  const a = (m[0]![3]! - m[0]![1]! * b - m[0]![2]! * c) / m[0]![0]!;
  return { a, b, c };
}

for (const skill of ONLY) {
  const started = Date.now();
  const rng = createRng(777);
  const xs: number[] = [];
  const ys: number[] = [];
  for (let t = 0; t < TABLES; t++) {
    const base = strong[Math.floor(rng() * strong.length)]!;
    const field = drawField(pool, TEST, 31000 + t, toughnessForBuyIn(BUY_IN), BUY_IN, GAME === "holdem" ? undefined : GAME);
    // Four copies spread over the range (one per quarter), seats shuffled with the field.
    const tests: Skills[] = Array.from({ length: TEST }, (_, i) => ({ ...base.skills, [skill]: Math.round(1 + (i + rng()) * (98 / TEST)) }));
    const seats = [...tests.map((s) => ({ s, test: true })), ...field.map((p) => ({ s: p.skills, test: false }))].sort(() => rng() - 0.5);
    const stats = simulateTable(seats.map((x) => x.s), { hands: HANDS, seed: 61000 + t, stackBb: STACK_BB, equityTrials: 12, game: GAME });
    stats.forEach((st, seat) => {
      if (!seats[seat]!.test) return;
      xs.push(effectiveSkills(seats[seat]!.s, undefined, 0, GAME)[skill]);
      ys.push((st.net / BB) * (100 / HANDS));
    });
  }
  const fit = fitQuadratic(xs, ys);
  const value = (x: number) => fit.a + fit.b * x + fit.c * x * x;
  const lo = Math.min(...xs);
  const hi = Math.max(...xs);
  let peak = lo;
  for (let x = Math.ceil(lo); x <= hi; x++) if (value(x) > value(peak)) peak = x;
  // Quarters of the played range, for a feel for the shape.
  const quarters = [0, 1, 2, 3].map((q) => {
    const from = lo + ((hi - lo) * q) / 4;
    const to = lo + ((hi - lo) * (q + 1)) / 4;
    const ys2 = ys.filter((_, i) => xs[i]! >= from && (q === 3 ? xs[i]! <= to : xs[i]! < to));
    return `${Math.round(from)}-${Math.round(to)}: ${(ys2.reduce((a, b) => a + b, 0) / Math.max(1, ys2.length)).toFixed(1)}`;
  });
  console.log(
    `${skill.padEnd(14)} best played value ${peak.toFixed(0).padStart(3)} (range played ${Math.round(lo)}-${Math.round(hi)}; curve ${fit.c < 0 ? "peaks" : "bends up"}) | bb/100 by quarter: ${quarters.join(" | ")} (${((Date.now() - started) / 1000).toFixed(0)}s)`,
  );
}

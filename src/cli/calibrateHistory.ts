/**
 * Calibrates reading the hidden skills from hand histories (`handMeasures.ts`):
 * bots with random skills play, their hands are logged, each measure is
 * counted from each bot's hands exactly as it is from yours, and the typical
 * measure at each skill level is written out.
 *
 * Each table of eight plays:
 * - 100 big blinds deep, tilt carried between hands, reads on each other (for
 *   Accuracy, Tilt, Adaptability);
 * - 30 big blinds away from the money, then the same on the bubble (Bubble
 *   tightness, ICM awareness: near against away);
 * - short: 8, 14 and 20 big blinds (Shove point).
 *
 * Run: npx tsx src/cli/calibrateHistory.ts [tables] [deep hands] > src/career/historyCalibration.ts
 */
import { SKILL_NAMES, type SkillName, type Skills, type TournamentInfo } from "../bots/botInput";
import { simulateTable, type SimOptions } from "../bots/skillStats";
import { buildHandLog } from "../engine/handLog";
import { createRng } from "../engine/rng";
import { MEASURES, measureHands, measureValue, moneyPressure, type MeasureName, type Observation } from "../career/handMeasures";

const TABLES = Number(process.argv[2] ?? 100);
const DEEP = Number(process.argv[3] ?? 1500);
const BUBBLE: TournamentInfo = { playersLeft: 46, placesPaid: 45, averageStack: 300, myRank: 20, nextPayJump: 0, chipsInPlay: 46 * 300, level: 8 };

const SKILL_OF: Record<MeasureName, SkillName> = {
  equity: "accuracy",
  winRate: "accuracy",
  accuracy: "accuracy",
  tilt: "tilt",
  adaptability: "adaptability",
  bubbleTightness: "bubbleTightness",
  icmAwareness: "icmAwareness",
  shovePoint: "shovePoint",
};

const rng = createRng(20261127);
const skillsAll: Skills[] = [];
const values: Record<MeasureName, number>[] = [];

for (let t = 0; t < TABLES; t++) {
  const bots = Array.from({ length: 8 }, () => Object.fromEntries(SKILL_NAMES.map((n) => [n, 1 + Math.round(rng() * 98)])) as unknown as Skills);
  const obs: Observation[][] = bots.map(() => []);
  const play = (options: Omit<SimOptions, "onHand">, pressure: number, tag: string) =>
    simulateTable(bots, {
      ...options,
      onHand: (hand, result, h) => {
        const log = buildHandLog(hand, result, { handId: `${tag}${h}`, players: bots.map((_, seat) => ({ name: `bot${seat}`, tableSeat: seat, isHero: false })) });
        // The sim keeps bots in their seats, so hand seat = bot.
        bots.forEach((_, seat) => obs[seat]!.push({ log, seat, pressure }));
      },
    });
  play({ hands: DEEP, seed: 3000 + t, tilt: true, equityTrials: 30 }, 0, "deep");
  play({ hands: Math.round(DEEP * 0.4), seed: 4000 + t, stackBb: 30, equityTrials: 30 }, 0, "away");
  play({ hands: Math.round(DEEP * 0.4), seed: 5000 + t, stackBb: 30, tournament: BUBBLE, equityTrials: 30 }, moneyPressure(BUBBLE.playersLeft, BUBBLE.placesPaid), "near");
  for (const bb of [8, 14, 20]) play({ hands: Math.round(DEEP * 0.15), seed: 6000 + t * 10 + bb, stackBb: bb, equityTrials: 20 }, 0, `s${bb}`);
  bots.forEach((b, seat) => {
    const m = measureHands(obs[seat]!);
    skillsAll.push(b);
    values.push(Object.fromEntries((Object.keys(MEASURES) as MeasureName[]).map((n) => [n, measureValue(n, m)])) as Record<MeasureName, number>);
  });
  process.stderr.write(`table ${t + 1}/${TABLES}\r`);
}

const out: Record<string, { skill: number[]; stat: number[] }> = {};
const strength: Record<string, number> = {};
for (const name of Object.keys(MEASURES) as MeasureName[]) {
  const skill = SKILL_OF[name];
  const xs: number[] = [];
  const ys: number[] = [];
  for (let lo = 0; lo < 100; lo += 10) {
    const vals = skillsAll
      .map((s, i) => ({ s: s[skill], v: values[i]![name] }))
      .filter((x) => x.s >= lo && x.s < lo + 10 && Number.isFinite(x.v))
      .map((x) => x.v)
      .sort((a, b) => a - b);
    if (vals.length < 5) continue;
    xs.push(lo + 5);
    ys.push(vals[Math.floor(vals.length / 2)]!);
  }
  // Rank correlation between skill and measure: how much the measure really says.
  const pairs = skillsAll.map((s, i) => [s[skill], values[i]![name]] as const).filter(([, v]) => Number.isFinite(v));
  const rank = (arr: number[]) => {
    const order = arr.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
    const r = new Array<number>(arr.length);
    order.forEach(([, i], k) => (r[i] = k));
    return r;
  };
  const rx = rank(pairs.map((p) => p[0]));
  const ry = rank(pairs.map((p) => p[1]));
  const n = pairs.length;
  const mean = (n - 1) / 2;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) {
    num += (rx[i]! - mean) * (ry[i]! - mean);
    dx += (rx[i]! - mean) ** 2;
    dy += (ry[i]! - mean) ** 2;
  }
  strength[name] = Number((num / Math.sqrt(dx * dy || 1)).toFixed(3));
  // One-to-one in the measure's own direction.
  const rising = strength[name]! >= 0;
  for (let i = 1; i < ys.length; i++) ys[i] = rising ? Math.max(ys[i]!, ys[i - 1]! + 1e-5) : Math.min(ys[i]!, ys[i - 1]! - 1e-5);
  out[name] = { skill: xs, stat: ys.map((y) => Number(y.toFixed(5))) };
}

process.stdout.write(
  [
    "/**",
    ` * Generated by \`npx tsx src/cli/calibrateHistory.ts ${TABLES} ${DEEP}\`: for each hand-history measure (\`handMeasures.ts\`),`,
    " * the typical value at skill levels 5, 15 ... 95, from bots with random skills. `CORRELATION` is the rank",
    " * correlation between skill and measure over every bot: how much the measure tells (near 0: little).",
    " * Do not edit by hand: run the script again.",
    " */",
    `export const CORRELATION: Record<string, number> = ${JSON.stringify(strength)};`,
    `export const HISTORY_CALIBRATION: Record<string, { skill: number[]; stat: number[] }> = ${JSON.stringify(out, null, 1)};`,
    "",
  ].join("\n"),
);

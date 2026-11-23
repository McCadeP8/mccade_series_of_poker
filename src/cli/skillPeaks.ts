/**
 * Skill peaks: where along 1-99 is each skill best?
 *
 * For one skill at a time, six-handed tables of bots that are identical (every
 * other skill 50) except for that skill. Each table's six bots get one value
 * from each sixth of the range (1-16, 17-33, ... 84-99) in random seats, so
 * every table spans low to high. Results are pooled by sixth, and a curve
 * (quadratic) fitted through every bot's result gives the peak.
 *
 * Run: npm run skill-peaks -- [tables] [hands per table] [skill,skill,...]
 */
import { SKILL_NAMES, type SkillName, type Skills, type TournamentInfo } from "../bots/botInput";
import { simulateTable } from "../bots/skillStats";
import { AVERAGE_SKILLS } from "../bots/skilledBot";
import { createRng } from "../engine/rng";

const TABLES = Number(process.argv[2] ?? 60);
const HANDS = Number(process.argv[3] ?? 2000);
const ONLY = process.argv[4]?.split(",") as SkillName[] | undefined;
const SEATS = 6;
const BB = 10;

const BUBBLE: TournamentInfo = { playersLeft: 46, placesPaid: 45, averageStack: 1000, myRank: 20, nextPayJump: 0, chipsInPlay: 46000, level: 8 };
const SETUP: Partial<Record<SkillName, { stackBb?: number; tournament?: TournamentInfo; tilt?: boolean }>> = {
  shovePoint: { stackBb: 20 },
  bubbleTightness: { tournament: BUBBLE },
  icmAwareness: { tournament: BUBBLE },
  tilt: { tilt: true },
};

/** Least-squares fit of y = a + b x + c x^2. */
function fitQuadratic(xs: number[], ys: number[]) {
  // Normal equations for [a, b, c].
  const s = (f: (x: number, y: number) => number) => xs.reduce((sum, x, i) => sum + f(x, ys[i]!), 0);
  const n = xs.length;
  const sx = s((x) => x), sx2 = s((x) => x * x), sx3 = s((x) => x ** 3), sx4 = s((x) => x ** 4);
  const sy = s((_, y) => y), sxy = s((x, y) => x * y), sx2y = s((x, y) => x * x * y);
  const m = [
    [n, sx, sx2, sy],
    [sx, sx2, sx3, sxy],
    [sx2, sx3, sx4, sx2y],
  ];
  for (let col = 0; col < 3; col++) {
    for (let row = col + 1; row < 3; row++) {
      const f = m[row]![col]! / m[col]![col]!;
      for (let k = col; k < 4; k++) m[row]![k]! -= f * m[col]![k]!;
    }
  }
  const c = m[2]![3]! / m[2]![2]!;
  const b = (m[1]![3]! - m[1]![2]! * c) / m[1]![1]!;
  const a = (m[0]![3]! - m[0]![1]! * b - m[0]![2]! * c) / m[0]![0]!;
  return { a, b, c };
}

export interface PeakResult {
  skill: SkillName;
  /** bb/100 by sixth of the range, low to high. */
  bands: { from: number; to: number; bbPer100: number; margin: number }[];
  /** Where the fitted curve is highest within 1-99, and what shape it is. */
  peak: number;
  shape: "peak in the middle" | "best at the top" | "best at the bottom" | "dip in the middle";
}

export function findPeak(skill: SkillName, tables = TABLES, hands = HANDS): PeakResult {
  const rng = createRng(4242);
  const setup = SETUP[skill] ?? {};
  const xs: number[] = [], ys: number[] = [];
  const bandResults: number[][] = Array.from({ length: SEATS }, () => []);
  for (let t = 0; t < tables; t++) {
    const bands = Array.from({ length: SEATS }, (_, i) => i).sort(() => rng() - 0.5);
    const values = bands.map((band) => Math.round(1 + (band + rng()) * (98 / SEATS)));
    const bots: Skills[] = values.map((value) => ({ ...AVERAGE_SKILLS, [skill]: value }));
    const stats = simulateTable(bots, {
      hands,
      seed: 50000 + t,
      stackBb: setup.stackBb,
      tournament: setup.tournament,
      tilt: setup.tilt,
      equityTrials: 30,
    });
    stats.forEach((st, seat) => {
      const result = (st.net / BB) * (100 / hands);
      xs.push(values[seat]!);
      ys.push(result);
      bandResults[bands[seat]!]!.push(result);
    });
  }
  const fit = fitQuadratic(xs, ys);
  const value = (x: number) => fit.a + fit.b * x + fit.c * x * x;
  let peak = 1;
  for (let x = 1; x <= 99; x++) if (value(x) > value(peak)) peak = x;
  const vertex = fit.c !== 0 ? -fit.b / (2 * fit.c) : NaN;
  const shape =
    fit.c < 0 && vertex > 5 && vertex < 95
      ? "peak in the middle"
      : fit.c > 0 && vertex > 5 && vertex < 95
        ? "dip in the middle"
        : value(99) > value(1)
          ? "best at the top"
          : "best at the bottom";
  return {
    skill,
    peak,
    shape,
    bands: bandResults.map((rs, i) => {
      const mean = rs.reduce((a, b) => a + b, 0) / rs.length;
      const sd = Math.sqrt(rs.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, rs.length - 1));
      return {
        from: Math.round(1 + (i * 98) / SEATS),
        to: Math.round(1 + ((i + 1) * 98) / SEATS),
        bbPer100: mean,
        margin: (1.96 * sd) / Math.sqrt(rs.length),
      };
    }),
  };
}

const isMain = process.argv[1]?.replace(/\\/g, "/").endsWith("cli/skillPeaks.ts");
if (isMain) {
  const skills = ONLY ?? SKILL_NAMES.filter((s) => s !== "rebuy");
  for (const skill of skills) {
    const started = Date.now();
    const r = findPeak(skill);
    const bands = r.bands.map((b) => `${(b.bbPer100 >= 0 ? "+" : "") + b.bbPer100.toFixed(0)}±${b.margin.toFixed(0)}`.padStart(9)).join(" ");
    console.log(`${skill.padEnd(18)} ${bands}   peak ${String(r.peak).padStart(2)}  ${r.shape}  (${((Date.now() - started) / 1000).toFixed(0)}s)`);
    console.log("JSON " + JSON.stringify(r));
  }
}

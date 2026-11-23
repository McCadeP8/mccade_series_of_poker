/**
 * Skill matches: for each of the 22 skills, a bot with that skill at 99 plays
 * heads-up against a bot with it at 1. Every other skill is 50 on both.
 *
 * Each match is played in blocks of hands. The two bots swap seats every other
 * block and replay the same cards, so card luck largely cancels out.
 *
 * Run: npm run skill-matches -- [hands per match] [block size] [hu|six] [skill,skill,...]
 */
import { SKILL_NAMES, type SkillName, type Skills, type TournamentInfo } from "../bots/botInput";
import { simulateTable } from "../bots/skillStats";
import { AVERAGE_SKILLS } from "../bots/skilledBot";

const HANDS = Number(process.argv[2] ?? 10000);
const BLOCK = Number(process.argv[3] ?? 100);
/** "hu" plays heads-up; "six" seats both bots at a six-handed table with four all-50 bots. */
const MODE = (process.argv[4] ?? "hu") as "hu" | "six";
const BB = 10;

/** Sitting on the bubble of a 500-player event: 46 left, 45 paid. */
const BUBBLE: TournamentInfo = { playersLeft: 46, placesPaid: 45, averageStack: 1000, myRank: 20, nextPayJump: 0, chipsInPlay: 46000, level: 8 };

/** Some skills only act in particular situations; their matches are set up for them. */
const SETUP: Partial<Record<SkillName, { stackBb?: number; tournament?: TournamentInfo; tilt?: boolean; note: string }>> = {
  shovePoint: { stackBb: 20, note: "20 big blind stacks" },
  bubbleTightness: { tournament: BUBBLE, note: "on the bubble" },
  icmAwareness: { tournament: BUBBLE, note: "on the bubble" },
  tilt: { tilt: true, note: "tilt carried between hands" },
  rebuy: { note: "no effect inside a hand: a control for luck" },
};

export interface MatchResult {
  skill: SkillName;
  note: string;
  hands: number;
  /** Big blinds won per 100 hands by the 99 bot. */
  bbPer100: number;
  /** 95% range for bbPer100. */
  margin: number;
  /** Share of blocks the 99 bot finished ahead. */
  blocksWon: number;
  /** Share of hands the 99 bot won chips in, and the 1 bot. */
  handsWonHigh: number;
  handsWonLow: number;
}

export function playMatch(skill: SkillName, hands = HANDS, block = BLOCK, mode = MODE): MatchResult {
  const high: Skills = { ...AVERAGE_SKILLS, [skill]: 99 };
  const low: Skills = { ...AVERAGE_SKILLS, [skill]: 1 };
  const setup = SETUP[skill] ?? { note: "" };
  const blocks = Math.max(2, Math.round(hands / block));
  const results: number[] = [];
  let wonHigh = 0, wonLow = 0, played = 0;
  for (let i = 0; i < blocks; i++) {
    // Pairs of blocks share a seed with the seats swapped.
    const seed = 1000 + Math.floor(i / 2);
    const highFirst = i % 2 === 0;
    // Six-handed: the two bots sit opposite each other among four average bots.
    const pair = highFirst ? [high, low] : [low, high];
    const table = mode === "six" ? [pair[0]!, AVERAGE_SKILLS, AVERAGE_SKILLS, pair[1]!, AVERAGE_SKILLS, AVERAGE_SKILLS] : pair;
    const highSeat = mode === "six" ? (highFirst ? 0 : 3) : highFirst ? 0 : 1;
    const lowSeat = mode === "six" ? (highFirst ? 3 : 0) : highFirst ? 1 : 0;
    const stats = simulateTable(table, {
      hands: block,
      seed,
      stackBb: setup.stackBb,
      tournament: setup.tournament,
      tilt: setup.tilt,
      equityTrials: 40,
    });
    const h = stats[highSeat]!, l = stats[lowSeat]!;
    // Heads-up the 99 bot's result is the gap; six-handed it is half the gap between them.
    results.push(mode === "six" ? (h.net - l.net) / 2 / BB : h.net / BB);
    wonHigh += h.handsWon;
    wonLow += l.handsWon;
    played += block;
  }
  const mean = results.reduce((a, b) => a + b, 0) / results.length; // big blinds per block
  const sd = Math.sqrt(results.reduce((a, b) => a + (b - mean) ** 2, 0) / (results.length - 1));
  const scale = 100 / block;
  return {
    skill,
    note: setup.note,
    hands: played,
    bbPer100: mean * scale,
    margin: (1.96 * sd * scale) / Math.sqrt(results.length),
    blocksWon: results.filter((r) => r > 0).length / results.length,
    handsWonHigh: wonHigh / played,
    handsWonLow: wonLow / played,
  };
}

const isMain = process.argv[1]?.replace(/\\/g, "/").endsWith("cli/skillMatches.ts");
if (isMain) {
  const started = Date.now();
  const rows: MatchResult[] = [];
  console.log(`skill                 99 vs 1: bb/100 (95% range)   blocks ahead   hands won 99 / 1   setup`);
  const only = process.argv[5]?.split(",");
  for (const skill of SKILL_NAMES.filter((name) => !only || only.includes(name))) {
    const r = playMatch(skill);
    rows.push(r);
    const sign = r.bbPer100 >= 0 ? "+" : "";
    console.log(
      `${skill.padEnd(20)} ${(sign + r.bbPer100.toFixed(1)).padStart(8)} ± ${r.margin.toFixed(1).padStart(5)}` +
        `      ${(r.blocksWon * 100).toFixed(0).padStart(3)}%` +
        `          ${(r.handsWonHigh * 100).toFixed(1)}% / ${(r.handsWonLow * 100).toFixed(1)}%   ${r.note}`,
    );
  }
  console.log(`\n${HANDS} hands per match (${MODE === "six" ? "six-handed" : "heads-up"}), blocks of ${BLOCK}; ${((Date.now() - started) / 1000).toFixed(0)}s`);
  console.log("JSON " + JSON.stringify(rows));
}

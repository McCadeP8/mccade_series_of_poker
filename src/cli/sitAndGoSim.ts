/**
 * Bot-only sit-and-gos with pool players: how long they last and who wins.
 *
 * Run: npm run sng-sim -- [games] [handsPerLevel] [field]
 *   field: "random" (8 random pool players + 1 more, the default),
 *          "one-strong" (one 80+ player among eight random), "mixed" (3 strong, 3 average, 3 weak),
 *          "tough-vs-soft" (4 or 5 from a toughness +1 field against the rest from a -1 field; step 12b)
 */
import { readFileSync } from "node:fs";
import { botView } from "../bots/botInput";
import { chooseSkilledAction } from "../bots/skilledBot";
import { legalActions } from "../engine/betting";
import { createRng } from "../engine/rng";
import { actInSession, DEFAULT_OPTIONS, dealNextHand, isSessionOver, newSession, placeOf, tournamentInfo, type Session } from "../game/session";
import type { Player } from "../players/createPlayer";
import { decodePool } from "../players/pool";
import { drawField } from "../players/field";
import { mergeStats, StatTracker, summarize } from "../bots/skillStats";
import { STYLES } from "../players/createPlayer";

const GAMES = Number(process.argv[2] ?? 200);
/** A number here plays levels by hands instead of by the clock; "clock" (the default) uses the 30-minute levels. */
const HANDS_PER_LEVEL = process.argv[3] && process.argv[3] !== "clock" ? Number(process.argv[3]) : null;
const FIELD = (process.argv[4] ?? "random") as "random" | "one-strong" | "mixed" | "tough-vs-soft";
/** --no-icm: bots are not told the payouts, to compare against ICM-aware play. */
const NO_ICM = process.argv.includes("--no-icm");
/** Units won for each finishing place (buy-in 1). */
const PRIZES = DEFAULT_OPTIONS.payouts ?? [];
const unitsFor = (place: number) => (PRIZES[place - 1] ?? 0) - (DEFAULT_OPTIONS.buyIn ?? 1);

const pool = decodePool(JSON.parse(readFileSync("public/players.json", "utf8")));
const strong = pool.filter((p) => p.overall >= 80);
const good = pool.filter((p) => p.overall >= 65);
const average = pool.filter((p) => p.overall >= 40 && p.overall <= 60);
const weak = pool.filter((p) => p.overall <= 35);

/** Pool ids of players drawn from the tough side (tough-vs-soft). */
const toughIds = new Set<number>();

function pickField(rng: () => number): Player[] {
  const any = (list: Player[]) => list[Math.floor(rng() * list.length)]!;
  if (FIELD === "one-strong") return [any(strong), ...Array.from({ length: 8 }, () => any(pool))];
  if (FIELD === "tough-vs-soft") {
    // Separate seeds for each side; a player drawn by both sides is redrawn from the tough side's spares.
    const toughCount = rng() < 0.5 ? 4 : 5;
    const seed = Math.floor(rng() * 2 ** 31);
    const soft = drawField(pool, 9 - toughCount, seed, -1);
    const tough = drawField(pool, 9 + toughCount, seed + 1, 1).filter((p) => !soft.includes(p)).slice(0, toughCount);
    tough.forEach((p) => toughIds.add(p.id));
    return [...tough, ...soft];
  }
  if (FIELD === "mixed") return [any(good), any(good), any(good), any(average), any(average), any(average), any(weak), any(weak), any(weak)];
  return Array.from({ length: 9 }, () => any(pool));
}

interface GameResult {
  hands: number;
  levelAtEnd: number;
  /** Tournament time to finish. */
  minutes: number;
  handTimes: { ms: number; players: number }[];
  /** All the chips in play, in big blinds of the final hand. */
  bbAtEnd: number;
  /** Hand number each place busted on, 9th first. */
  bustHands: number[];
  places: { player: Player; place: number }[];
}

/** Stats for every player across all games, by pool id. */
export const tracker = new StatTracker();

import { handOverhead } from "../game/session";
import { thinkTime, tempoFor } from "../bots/thinkTime";
import { bankAfter, TIME_BANK_MS, TURN_DELAY_MS } from "../game/clock";

export function playSitAndGo(players: Player[], seed: number, handsPerLevel: number | null): GameResult {
  const rng = createRng(seed ^ 0x1234567);
  let session: Session = dealNextHand(newSession({ ...DEFAULT_OPTIONS, seed, ...(handsPerLevel ? { handsPerLevel, levelMs: undefined } : {}), playerCount: players.length }));
  const banks = players.map(() => TIME_BANK_MS);
  /** Tournament time per hand, with how many were dealt in. */
  const handTimes: { ms: number; players: number }[] = [];
  let handStart = 0;
  const startTracking = (s: Session) => tracker.startHand(s.seats.map((t) => players[t]!.id));
  startTracking(session);
  const bustHands: number[] = [];
  let busted = 0;
  for (let guard = 0; guard < 200_000; guard++) {
    if (session.result) {
      const finished = session;
      handTimes.push({ ms: finished.clockMs - handStart + handOverhead(DEFAULT_OPTIONS as never, finished.seats.length), players: finished.seats.length });
      tracker.endHand(finished.hand!, finished.seats.map((t) => finished.startStacks[t]!), finished.seats.map((t) => finished.players[t]!.stack));
      while (session.bustOrder.length > busted) {
        bustHands.push(session.handNumber);
        busted++;
      }
      if (isSessionOver(session)) break;
      session = dealNextHand(session);
      handStart = session.clockMs;
      startTracking(session);
      continue;
    }
    const legal = legalActions(session.hand!.betting)!;
    const player = players[session.seats[legal.seat]!]!;
    // Bots see the payouts (so ICM applies) unless the sim runs with --no-icm.
    const tournament = NO_ICM ? undefined : tournamentInfo(session, session.seats[legal.seat]!);
    const action = chooseSkilledAction(botView(session.hand!, legal.seat), legal, player.skills, rng, { equityTrials: 40, tournament });
    tracker.action(session.hand!, legal.seat, action);
    const tableSeat = session.seats[legal.seat]!;
    const ms = thinkTime({ betting: session.hand!.betting, legal, action, tempo: tempoFor(player.id), bankLeft: banks[tableSeat]!, delay: TURN_DELAY_MS, rng });
    banks[tableSeat] = bankAfter(banks[tableSeat]!, ms);
    session = actInSession(session, action, ms);
  }
  return {
    hands: session.handNumber,
    levelAtEnd: session.levelIndex + 1,
    minutes: session.clockMs / 60_000,
    handTimes,
    bbAtEnd: (DEFAULT_OPTIONS.startingStack * players.length) / session.hand!.betting.bigBlind,
    bustHands,
    places: players.map((player, seat) => ({ player, place: placeOf(session, seat)! })),
  };
}

const isMain = process.argv[1]?.replace(/\\/g, "/").endsWith("cli/sitAndGoSim.ts");
if (isMain) {
  const rng = createRng(777);
  const results: GameResult[] = [];
  const started = Date.now();
  for (let g = 0; g < GAMES; g++) results.push(playSitAndGo(pickField(rng), 5000 + g, HANDS_PER_LEVEL));

  const hands = results.map((r) => r.hands).sort((a, b) => a - b);
  const at = (q: number) => hands[Math.min(hands.length - 1, Math.floor(q * hands.length))]!;
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  console.log(`${GAMES} sit-and-gos, ${HANDS_PER_LEVEL ? `${HANDS_PER_LEVEL} hands per level` : `${(DEFAULT_OPTIONS.levelMs ?? 0) / 60_000}-minute levels`}, field "${FIELD}" (${((Date.now() - started) / 1000).toFixed(0)}s)`);
  console.log(`Hands to finish: average ${mean(hands).toFixed(0)}, shortest ${hands[0]}, 10% ${at(0.1)}, median ${at(0.5)}, 90% ${at(0.9)}, longest ${hands[hands.length - 1]}`);
  console.log(`Level at the end: average ${mean(results.map((r) => r.levelAtEnd)).toFixed(1)}`);
  const mins = results.map((r) => r.minutes).sort((a, b) => a - b);
  console.log(`Tournament time: average ${mean(mins).toFixed(0)} min, 10% ${mins[Math.floor(mins.length * 0.1)]!.toFixed(0)}, median ${mins[Math.floor(mins.length / 2)]!.toFixed(0)}, 90% ${mins[Math.floor(mins.length * 0.9)]!.toFixed(0)}`);
  const times = results.flatMap((r) => r.handTimes);
  const perHour = (list: { ms: number }[]) => (list.length ? (3_600_000 * list.length) / list.reduce((s, t) => s + t.ms, 0) : 0);
  console.log(`Hands an hour: overall ${perHour(times).toFixed(1)}; by players dealt in: ${[9, 8, 7, 6, 5, 4, 3, 2].map((n) => `${n}: ${perHour(times.filter((t) => t.players === n)).toFixed(1)}`).join(", ")}`);
  const per = times.map((t) => t.ms / 1000).sort((a, b) => a - b);
  console.log(`Seconds per hand: 10% ${per[Math.floor(per.length * 0.1)]!.toFixed(0)}, median ${per[Math.floor(per.length / 2)]!.toFixed(0)}, 90% ${per[Math.floor(per.length * 0.9)]!.toFixed(0)}, 99% ${per[Math.floor(per.length * 0.99)]!.toFixed(0)}`);
  const bbs = results.map((r) => r.bbAtEnd).sort((a, b) => a - b);
  const bbAt = (q: number) => bbs[Math.min(bbs.length - 1, Math.floor(q * bbs.length))]!;
  console.log(`Chips in play at the end, in big blinds: average ${mean(bbs).toFixed(0)}, 10% ${bbAt(0.1).toFixed(0)}, median ${bbAt(0.5).toFixed(0)}, 90% ${bbAt(0.9).toFixed(0)}, most ${bbs[bbs.length - 1]!.toFixed(0)}; over 100: ${((bbs.filter((b) => b > 100).length / bbs.length) * 100).toFixed(0)}%`);
  const firstBust = results.map((r) => r.bustHands[0]!);
  console.log(`First player out: average hand ${mean(firstBust).toFixed(0)}, median ${firstBust.sort((a, b) => a - b)[Math.floor(firstBust.length / 2)]}`);
  const outBy = (hand: number) => mean(results.map((r) => r.bustHands.filter((h) => h <= hand).length));
  console.log(`Players out by hand 20: ${outBy(20).toFixed(1)}, by 40: ${outBy(40).toFixed(1)}, by 60: ${outBy(60).toFixed(1)}, by 80: ${outBy(80).toFixed(1)}`);

  // Who wins: average finishing place and win rate by overall band.
  const bands: [string, (o: number) => boolean][] = [
    ["80+", (o) => o >= 80], ["65-79", (o) => o >= 65 && o < 80], ["41-64", (o) => o > 40 && o < 65], ["36-40", (o) => o > 35 && o <= 40], ["35 and under", (o) => o <= 35],
  ];
  console.log(`Payouts ${PRIZES.join(" / ")} for a 1-unit buy-in; bots ${NO_ICM ? "are NOT" : "are"} told the payouts.`);
  console.log("By overall:            players   wins (chance 11.1%)   average place (chance 5.0)   units won per game");
  for (const [label, test] of bands) {
    const rows = results.flatMap((r) => r.places).filter((x) => test(x.player.overall));
    if (rows.length === 0) continue;
    const wins = rows.filter((x) => x.place === 1).length / rows.length;
    console.log(`  ${label.padEnd(20)} ${String(rows.length).padStart(6)}   ${(wins * 100).toFixed(1).padStart(6)}%              ${mean(rows.map((x) => x.place)).toFixed(2)}                ${mean(rows.map((x) => unitsFor(x.place))).toFixed(3)}`);
  }
  // ICM awareness: does understanding the payouts earn more?
  if (FIELD === "tough-vs-soft") {
    console.log("By side:               players   wins   average place   units won per game   average overall");
    for (const [label, tough] of [["tough field (+1)", true], ["soft field (-1)", false]] as const) {
      const rows = results.flatMap((r) => r.places).filter((x) => toughIds.has(x.player.id) === tough);
      const wins = rows.filter((x) => x.place === 1).length / rows.length;
      console.log(`  ${label.padEnd(20)} ${String(rows.length).padStart(6)}   ${(wins * 100).toFixed(1).padStart(5)}%   ${mean(rows.map((x) => x.place)).toFixed(2).padStart(6)}          ${mean(rows.map((x) => unitsFor(x.place))).toFixed(3).padStart(7)}              ${mean(rows.map((x) => x.player.overall)).toFixed(1)}`);
    }
  }
  console.log("By ICM awareness:      players   in the money   units won per game");
  for (const [label, low, high] of [["0-33", 0, 33], ["34-66", 34, 66], ["67-99", 67, 99]] as const) {
    const rows = results.flatMap((r) => r.places).filter((x) => x.player.skills.icmAwareness >= low && x.player.skills.icmAwareness <= high);
    if (rows.length === 0) continue;
    const itm = rows.filter((x) => x.place <= PRIZES.length).length / rows.length;
    console.log(`  ${label.padEnd(20)} ${String(rows.length).padStart(6)}   ${(itm * 100).toFixed(1).padStart(6)}%        ${mean(rows.map((x) => unitsFor(x.place))).toFixed(3)}`);
  }

  // Stats by style, as tracking software would show them.
  const pct = (x: number) => (x * 100).toFixed(0).padStart(5);
  const byId = new Map(results.flatMap((r) => r.places.map((x) => [x.player.id, x.player] as const)));
  console.log("\nStats by style (%):            VPIP  PFR  RFI 3Bet  F3B  ATS  FTS CBet  FCB   XR  FtB  Agg WWSF WTSD W$SD");
  for (const style of [...STYLES, "everyone"]) {
    const list = [...tracker.stats].filter(([id]) => style === "everyone" || byId.get(id as number)?.style === style).map(([, st]) => st);
    if (list.length === 0) continue;
    const x = summarize(mergeStats(list));
    console.log(
      `  ${style.padEnd(28)}` +
        [x.vpip, x.pfr, x.rfi, x.threeBet, x.foldToThreeBet, x.steal, 1 - x.blindDefense, x.cBet, x.foldToCBet, x.checkRaise, x.foldToBet, x.aggression, x.wwsf, x.wtsd, x.wonAtShowdown].map(pct).join(""),
    );
  }
}

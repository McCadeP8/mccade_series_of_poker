/**
 * How big the swings are: per-player standard deviation in big blinds per 100
 * hands, average pot, how often a player puts money in before the flop, and how
 * often a stack of 100 BB is lost in one hand. Real online figures for
 * comparison: full-ring NLH about 70-90 BB/100, PLO about 140-160.
 *
 * Run: npx tsx src/cli/swingStats.ts [game] [tables] [hands] [stackBb] [buyIn]
 */
import { readFileSync } from "node:fs";
import { simulateTable } from "../bots/skillStats";
import type { GameKind } from "../engine/games";
import { buildHandLog } from "../engine/handLog";
import { playSkills } from "../players/expertise";
import { drawField, toughnessForBuyIn } from "../players/field";
import { decodePool } from "../players/pool";

const GAME = (process.argv[2] ?? "omaha") as GameKind;
const TABLES = Number(process.argv[3] ?? 10);
const HANDS = Number(process.argv[4] ?? 300);
const STACK_BB = Number(process.argv[5] ?? 100);
const BUY_IN = Number(process.argv[6] ?? 1500);
const SEATS = 8;

const pool = decodePool(JSON.parse(readFileSync("public/players.json", "utf8")));
const nets: number[] = [];
let pots = 0;
let hands = 0;
let vpip = 0;
let seen = 0;
let stackOffs = 0;
let allIns = 0;
const seatVpip: number[] = [];
for (let t = 0; t < TABLES; t++) {
  const players = drawField(pool, SEATS, 900 + t, toughnessForBuyIn(BUY_IN), BUY_IN, GAME === "holdem" ? undefined : GAME);
  const mine = new Array<number>(SEATS).fill(0);
  simulateTable(players.map((p) => playSkills(p, GAME)), {
    hands: HANDS,
    seed: 7000 + t,
    stackBb: STACK_BB,
    equityTrials: 12,
    game: GAME,
    onHand: (hand, result, h) => {
      const log = buildHandLog(hand, result, { handId: String(h), players: players.map((p, i) => ({ name: String(i), tableSeat: i, isHero: false })) });
      const bb = log.hand.bigBlind;
      hands++;
      pots += log.hand.totalPot / bb;
      for (const p of log.players) {
        nets.push((p.finalStack - p.startingStack) / bb);
        seen++;
        if (log.actions.some((a) => a.seat === p.seat && a.street === "preflop" && (a.action === "call" || a.action === "raise"))) {
          vpip++;
          mine[log.players.indexOf(p)]!++;
        }
        if (p.finalStack === 0) stackOffs++;
      }
      if (log.actions.some((a) => a.allIn)) allIns++;
    },
  });
  for (const v of mine) seatVpip.push((v / HANDS) * 100);
}
const mean = nets.reduce((a, b) => a + b, 0) / nets.length;
const sd = Math.sqrt(nets.reduce((a, x) => a + (x - mean) ** 2, 0) / nets.length);
console.log(
  `${GAME} ${STACK_BB} BB, ${hands} hands: SD ${(sd * 10).toFixed(0)} BB/100, average pot ${(pots / hands).toFixed(1)} BB, VPIP ${((vpip / seen) * 100).toFixed(0)}%, ` +
    `a stack lost in ${((stackOffs / seen) * 100).toFixed(2)}% of player-hands (one per ${(hands / Math.max(1, stackOffs)).toFixed(0)} hands at the table), all-in in ${((allIns / hands) * 100).toFixed(1)}% of hands`,
);
seatVpip.sort((a, b) => a - b);
console.log(`  VPIP by player, deciles: ${[0.1, 0.25, 0.5, 0.75, 0.9, 0.97].map((q) => seatVpip[Math.floor(q * (seatVpip.length - 1))]!.toFixed(0)).join(" / ")} (10th, 25th, median, 75th, 90th, 97th)`);

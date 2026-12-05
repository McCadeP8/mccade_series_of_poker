/**
 * How a Stud field plays: share of hands played on third street (VPIP), raised,
 * reached seventh street, decisions a hand, by game, for the field a $1,500
 * event draws (everyone with the skills they bring to the game).
 *
 * Run: npx tsx src/cli/studStats.ts [game] [tables] [hands] [buyIn]
 */
import { readFileSync } from "node:fs";
import { simulateTable } from "../bots/skillStats";
import type { GameKind } from "../engine/games";
import { playSkills } from "../players/expertise";
import { drawField, toughnessForBuyIn } from "../players/field";
import { decodePool } from "../players/pool";

const GAME = (process.argv[2] ?? "stud") as GameKind;
const TABLES = Number(process.argv[3] ?? 20);
const HANDS = Number(process.argv[4] ?? 100);
const BUY_IN = Number(process.argv[5] ?? 1500);
const pool = decodePool(JSON.parse(readFileSync("public/players.json", "utf8")));

let hands = 0;
let decisions = 0;
let seventh = 0;
let showdowns = 0;
let thirdOnly = 0;
const vpips: number[] = [];
const pfrs: number[] = [];
for (let t = 0; t < TABLES; t++) {
  const players = drawField(pool, 8, 900 + t, toughnessForBuyIn(BUY_IN), BUY_IN, GAME);
  const stats = simulateTable(players.map((p) => playSkills(p, GAME)), {
    hands: HANDS, seed: 300 + t, stackBb: 80, equityTrials: 12, game: GAME,
    onHand: (hand) => {
      hands++;
      decisions += hand.betting.log.filter((r) => r.type !== "bringIn").length;
      const reached = hand.betting.log.some((r) => r.street === "seventh");
      if (reached) seventh++;
      if (hand.betting.status === "showdown") showdowns++;
      if (!hand.betting.log.some((r) => r.street !== "third")) thirdOnly++;
    },
  });
  for (const s of stats) {
    vpips.push(s.vpip.taken / Math.max(1, s.vpip.chances));
    pfrs.push(s.pfr.taken / Math.max(1, s.pfr.chances));
  }
}
const pct = (x: number) => `${(x * 100).toFixed(0)}%`;
const sorted = vpips.slice().sort((a, b) => a - b);
const q = (p: number) => sorted[Math.floor(p * (sorted.length - 1))]!;
console.log(
  `${GAME}: VPIP ${pct(vpips.reduce((a, b) => a + b, 0) / vpips.length)} (10th/50th/90th ${pct(q(0.1))} / ${pct(q(0.5))} / ${pct(q(0.9))}), ` +
    `completes or raises ${pct(pfrs.reduce((a, b) => a + b, 0) / pfrs.length)}; ` +
    `${(decisions / hands).toFixed(1)} decisions a hand; ${pct(thirdOnly / hands)} over on third street, ${pct(seventh / hands)} reach seventh, ${pct(showdowns / hands)} showdowns`,
);

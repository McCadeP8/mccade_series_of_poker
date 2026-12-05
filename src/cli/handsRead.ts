/**
 * Prints bot-only hands as short hand histories, to read how the bots play a
 * game: one 8-handed table from the field that game's events draw.
 *
 * Run: npx tsx src/cli/handsRead.ts [game] [hands] [stackBb] [seed] [big|all] [seats] [limit]
 */
import { readFileSync } from "node:fs";
import { simulateTable } from "../bots/skillStats";
import type { GameKind } from "../engine/games";
import { buildHandLog } from "../engine/handLog";
import { playSkills } from "../players/expertise";
import { drawField, toughnessForBuyIn } from "../players/field";
import { decodePool } from "../players/pool";

const GAME = (process.argv[2] ?? "omaha") as GameKind;
const HANDS = Number(process.argv[3] ?? 30);
const STACK_BB = Number(process.argv[4] ?? 100);
const SEED = Number(process.argv[5] ?? 1);
const BIG_ONLY = process.argv[6] === "big";
const SEATS = Number(process.argv[7] ?? 8);
const LIMIT = process.argv[8] === "limit";

const pool = decodePool(JSON.parse(readFileSync("public/players.json", "utf8")));
const players = drawField(pool, SEATS, 500 + SEED, toughnessForBuyIn(1500), 1500, GAME);
for (const p of players) console.log(`${p.firstName} ${p.lastName}: ${p.style}, overall ${p.overall}`);
simulateTable(players.map((p) => playSkills(p, GAME)), {
  hands: HANDS,
  seed: SEED,
  stackBb: STACK_BB,
  equityTrials: 40,
  game: GAME,
  limit: LIMIT,
  onHand: (hand, result, h) => {
    const log = buildHandLog(hand, result, { handId: String(h), players: players.map((p, i) => ({ name: `${p.firstName} ${p.lastName}`, tableSeat: i, isHero: false })) });
    const bb = log.hand.bigBlind;
    if (BIG_ONLY && log.hand.totalPot < 15 * bb) return;
    console.log(`\n#${h} pot ${(log.hand.totalPot / bb).toFixed(1)} BB, board ${log.hand.board || "-"} (${log.hand.ending})`);
    for (const a of log.actions) {
      if (a.action === "fold" && a.street === "preflop") continue;
      const who = log.players.find((p) => p.seat === a.seat)!;
      const size = a.action === "bet" || a.action === "raise" ? ` to ${(a.to / bb).toFixed(1)}` : a.action === "call" ? ` ${(a.amount / bb).toFixed(1)}` : "";
      console.log(`  ${a.street.padEnd(7)} ${who.position.padEnd(6)} ${who.holeCards.padEnd(12)} ${a.action}${size}${a.allIn ? " all-in" : ""}`);
    }
    for (const p of log.players.filter((x) => x.wentToShowdown || x.won > 0)) {
      console.log(`  -> ${p.position} ${p.holeCards} ${p.handDescription ?? ""} won ${(p.won / bb).toFixed(1)} BB`);
    }
  },
});

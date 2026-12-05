/**
 * Scale check: one bots-only event with a big field, played out off-screen,
 * timed, with chips counted at the end.
 *
 * Run: npm run big-sim -- [players] [--trials=N]
 *   players: field size (default 1000); --trials: equity trials per bot decision (default 8)
 */
import { readFileSync } from "node:fs";
import { botView } from "../bots/botInput";
import { chooseSkilledAction } from "../bots/skilledBot";
import { thinkTime, tempoFor } from "../bots/thinkTime";
import { createRng } from "../engine/rng";
import { bankAfter, TIME_BANK_MS, TURN_DELAY_MS } from "../game/clock";
import { EIGHTEEN_PLAYER, newTournament, placeIn, playerToAct, playOut, tourInfo, tournamentClock, type Decider } from "../game/tournament";
import { decodePool } from "../players/pool";

const PLAYERS = Number(process.argv[2] ?? 1000);
const trialsArg = process.argv.find((a) => a.startsWith("--trials="));
const TRIALS = trialsArg ? Number(trialsArg.split("=")[1]) : 8;

const pool = decodePool(JSON.parse(readFileSync("public/players.json", "utf8")));
const rng = createRng(4242);
const field = Array.from({ length: PLAYERS }, () => pool[Math.floor(rng() * pool.length)]!);
const banks = field.map(() => TIME_BANK_MS);
let decisions = 0;
const decide: Decider = (t, tableId, legal) => {
  decisions++;
  const id = playerToAct(t, tableId)!;
  const table = t.tables[tableId]!;
  const p = field[id]!;
  const action = chooseSkilledAction(botView(table.hand!, legal.seat), legal, p.skills, rng, { equityTrials: TRIALS, tournament: tourInfo(t, id) });
  const ms = thinkTime({ betting: table.hand!.betting, legal, action, tempo: tempoFor(p.id), bankLeft: banks[id]!, delay: TURN_DELAY_MS, rng, game: table.hand!.config.game });
  banks[id] = bankAfter(banks[id]!, ms);
  return { action, ms };
};

const started = Date.now();
const t = playOut(
  newTournament({
    ...EIGHTEEN_PLAYER,
    playerCount: PLAYERS,
    payouts: undefined,
    seed: 4242,
    heroId: null,
    historyPerTable: 1,
    names: field.map((p) => `${p.firstName} ${p.lastName}`),
  }),
  decide,
);
const secs = (Date.now() - started) / 1000;
const chips = t.players.reduce((a, p) => a + p.stack, 0);
const winner = t.players.find((p) => placeIn(t, p.id) === 1);
const mem = process.memoryUsage().heapUsed / 1e6;
console.log(`${PLAYERS} players on ${t.tables.length} tables, ${t.payouts.length} paid (min cash ${t.payouts[t.payouts.length - 1]}, 1st ${t.payouts[0]})`);
console.log(`Played out in ${secs.toFixed(1)}s: ${t.handsDealt} hands, ${decisions} decisions (${((secs * 1e6) / Math.max(1, decisions)).toFixed(0)} µs each)`);
console.log(`Tournament clock ${(tournamentClock(t) / 3_600_000).toFixed(1)} h; moves ${t.events.filter((e) => e.type === "move").length}, breaks ${t.events.filter((e) => e.type === "break").length}`);
console.log(`Chips: ${chips} of ${PLAYERS * EIGHTEEN_PLAYER.startingStack} ${chips === PLAYERS * EIGHTEEN_PLAYER.startingStack ? "(all accounted for)" : "(MISMATCH)"}; winner ${winner?.name ?? "none"}; heap ${mem.toFixed(0)} MB`);

/**
 * Bot-only 18-player, two-table tournaments with pool players: how long they
 * run, how often players move, when the final table forms, and who wins.
 *
 * Run: npm run mtt-sim -- [events] [--fixed] [--paid=N]
 *   default: the late-registration event (8 start, more join in the first hour)
 *   --fixed: a fixed 18-player field; --paid=N: N places paid (to try hand-for-hand)
 */
import { readFileSync } from "node:fs";
import { botView } from "../bots/botInput";
import { chooseSkilledAction } from "../bots/skilledBot";
import { thinkTime, tempoFor } from "../bots/thinkTime";
import { createRng } from "../engine/rng";
import { bankAfter, TIME_BANK_MS, TURN_DELAY_MS } from "../game/clock";
import { EIGHTEEN_PLAYER, LATE_REG_EVENT, totalEntries, newTournament, placeIn, playerToAct, playOut, tourInfo, tournamentClock, type Decider } from "../game/tournament";
import { decodePool } from "../players/pool";

const EVENTS = Number(process.argv[2] ?? 100);
const paidArg = process.argv.find((a) => a.startsWith("--paid="));
const PAID = paidArg ? Number(paidArg.split("=")[1]) : null;
const FIXED = process.argv.includes("--fixed") || PAID !== null;

const pool = decodePool(JSON.parse(readFileSync("public/players.json", "utf8")));
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const pct = (xs: number[], q: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))]!;

const rows: { entries: number; paid: number; tables: number; hands: number; minutes: number; moves: number; finalAt: number | null; h4hHands: number; bbAtEnd: number; overallWinner: number }[] = [];
const started = Date.now();
for (let e = 0; e < EVENTS; e++) {
  const rng = createRng(9000 + e);
  const base = FIXED ? EIGHTEEN_PLAYER : LATE_REG_EVENT;
  const entries = totalEntries({ ...base, seed: 9000 + e });
  const field = Array.from({ length: entries }, () => pool[Math.floor(rng() * pool.length)]!);
  const payouts = PAID ? Array.from({ length: PAID }, (_, i) => PAID - i) : base.payouts;
  const banks = field.map(() => TIME_BANK_MS);
  const decide: Decider = (t, tableId, legal) => {
    const id = playerToAct(t, tableId)!;
    const table = t.tables[tableId]!;
    const p = field[id]!;
    const action = chooseSkilledAction(botView(table.hand!, legal.seat), legal, p.skills, rng, { equityTrials: 30, tournament: tourInfo(t, id) });
    const ms = thinkTime({ betting: table.hand!.betting, legal, action, tempo: tempoFor(p.id), bankLeft: banks[id]!, delay: TURN_DELAY_MS, rng, game: table.hand!.config.game });
    banks[id] = bankAfter(banks[id]!, ms);
    return { action, ms };
  };
  const t = playOut(
    newTournament({ ...base, seed: 9000 + e, heroId: null, payouts, names: field.map((p) => `${p.firstName} ${p.lastName}`) }),
    decide,
  );
  const final = t.events.find((x) => x.type === "finalTable");
  const winner = t.players.find((p) => placeIn(t, p.id) === 1)!;
  const lastTable = t.tables.find((x) => !x.broken)!;
  rows.push({
    entries: t.players.length,
    paid: t.payouts.length,
    tables: t.tables.length,
    hands: t.handsDealt,
    minutes: tournamentClock(t) / 60_000,
    moves: t.events.filter((x) => x.type === "move").length,
    finalAt: final ? final.clockMs / 60_000 : null,
    // Hand-for-hand hands each cost exactly two minutes: count them from when it went on to when it went off.
    h4hHands: (() => {
      const on = t.events.find((x) => x.type === "handForHand" && x.on);
      const off = t.events.find((x) => x.type === "handForHand" && !x.on) ?? t.events.find((x) => x.type === "finalTable");
      return on && off ? Math.round((off.clockMs - on.clockMs) / 120_000) : 0;
    })(),
    bbAtEnd: (t.players.length * EIGHTEEN_PLAYER.startingStack) / lastTable.hand!.betting.bigBlind,
    overallWinner: field[winner.id]!.overall,
  });
}
console.log(`${EVENTS} events, ${FIXED ? "18 players" : "late registration"} (${((Date.now() - started) / 1000).toFixed(0)}s)${PAID ? `, ${PAID} paid` : ""}`);
const ents = rows.map((r) => r.entries);
if (!FIXED) {
  console.log(`Entries: average ${mean(ents).toFixed(1)}, 10% ${pct(ents, 0.1)}, median ${pct(ents, 0.5)}, 90% ${pct(ents, 0.9)}, fewest ${Math.min(...ents)}, most ${Math.max(...ents)}`);
  console.log(`Tables used: ${[1, 2, 3, 4].map((n) => `${n}: ${rows.filter((r) => r.tables === n).length}`).join(", ")}; places paid: average ${mean(rows.map((r) => r.paid)).toFixed(1)}`);
}
const hands = rows.map((r) => r.hands);
const mins = rows.map((r) => r.minutes);
console.log(`Hands dealt (all tables): average ${mean(hands).toFixed(0)}, 10% ${pct(hands, 0.1)}, median ${pct(hands, 0.5)}, 90% ${pct(hands, 0.9)}`);
console.log(`Tournament time: average ${mean(mins).toFixed(0)} min, 10% ${pct(mins, 0.1).toFixed(0)}, median ${pct(mins, 0.5).toFixed(0)}, 90% ${pct(mins, 0.9).toFixed(0)}`);
const finals = rows.flatMap((r) => (r.finalAt === null ? [] : [r.finalAt]));
console.log(`Final table formed: in ${finals.length} of ${EVENTS}, at a median ${pct(finals, 0.5).toFixed(0)} min`);
console.log(`Player moves per event: average ${mean(rows.map((r) => r.moves)).toFixed(1)}`);
if (PAID) console.log(`Hand-for-hand hands per event: average ${mean(rows.map((r) => r.h4hHands)).toFixed(1)}`);
const bbs = rows.map((r) => r.bbAtEnd);
console.log(`Chips in play at the end, in big blinds: median ${pct(bbs, 0.5).toFixed(0)}, 90% ${pct(bbs, 0.9).toFixed(0)}`);
console.log(`Winner's overall: average ${mean(rows.map((r) => r.overallWinner)).toFixed(1)} (field average ${mean(pool.slice(0, 5000).map((p) => p.overall)).toFixed(1)})`);

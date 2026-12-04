/**
 * Plays an event from the library bot-only, start to finish, and compares it
 * with the real event: entries (re-entries included), places paid, prize pool,
 * and how each day went.
 *
 * Run: npm run event-sim -- <event number> [runs]
 */
import { readFileSync } from "node:fs";
import { botView } from "../bots/botInput";
import { chooseSkilledAction } from "../bots/skilledBot";
import { tempoFor, thinkTime } from "../bots/thinkTime";
import { createRng } from "../engine/rng";
import { bankAfter, TIME_BANK_MS, TURN_DELAY_MS } from "../game/clock";
import { clockText, handLogSink, newTournament, playerToAct, playOut, totalEntries, tourInfo, type Decider } from "../game/tournament";
import { eventOptions, readLibrary } from "../events/library";
import { levelNumberAt } from "../game/session";
import { drawField } from "../players/field";
import { decodePool } from "../players/pool";

const NUMBER = Number(process.argv[2] ?? 2);
const RUNS = Number(process.argv[3] ?? 3);

const library = readLibrary(readFileSync("data/events/events.csv", "utf8"), readFileSync("data/events/structures.csv", "utf8"));
for (const p of library.problems) console.log(`! ${p}`);
const event = library.events.find((e) => e.number === NUMBER);
if (!event) throw new Error(`No event ${NUMBER} in the library`);
const pool = decodePool(JSON.parse(readFileSync("public/players.json", "utf8")));
const base = eventOptions(event);
const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

console.log(`\n${event.name}`);
console.log(`Real: ${event.expectedEntries} entries, ${event.placesPaid} paid, prize pool ${money(event.prizes)}${NUMBER === 2 ? "; Day 1: 142 left of 415 entries (34%); Day 2: 24 left; Day 3: 5; ended in level 32" : ""}`);
console.log(`Model: ${base.playerCount} start each flight, late registration to ${clockText(base.lateRegistration?.closeMs ?? 0)} on the clock`);

for (let run = 0; run < RUNS; run++) {
  const seed = 5000 + run;
  const started = Date.now();
  const people = drawField(pool, totalEntries({ ...base, seed }), seed, base.fieldToughness ?? 0, base.buyInDollars);
  const rng = createRng(seed);
  const banks: number[] = [];
  const decide: Decider = (t, tableId, legal) => {
    const id = playerToAct(t, tableId)!;
    const table = t.tables[tableId]!;
    const p = people[t.players[id]!.person]!;
    const bank = banks[id] ?? TIME_BANK_MS;
    const action = chooseSkilledAction(botView(table.hand!, legal.seat), legal, p.skills, rng, { equityTrials: 12, tournament: tourInfo(t, id) });
    const ms = thinkTime({ betting: table.hand!.betting, legal, action, tempo: tempoFor(p.id), bankLeft: bank, delay: TURN_DELAY_MS, rng });
    banks[id] = bankAfter(bank, ms);
    return { action, ms };
  };
  const lateBusts: { clockMs: number; bb: number; how: string; hole: string }[] = [];
  const stories: string[] = [];
  const bySize = new Map<number, [number, number]>();
  // Hand timings, for hands per hour at a full table.
  let fullHands = 0;
  let fullMs = 0;
  handLogSink.current = (log) => {
    // Late-game busts (30 or fewer left): how deep, and how the chips went in.
    for (const loser of log.players.filter((p) => p.finalStack === 0 && p.startingStack > 0)) {
      if ((log.hand.playersLeft ?? 99) > 30 && log.hand.playerCount > 0) {
        /* playersLeft in a tournament log is the table's count; use the bust order instead below */
      }
      const acts = log.actions.filter((a) => a.seat === loser.seat && a.amount > 0);
      const last = acts[acts.length - 1];
      // The whole preflop story for a preflop bust: who shoved what, who called with what.
      const pre = log.actions.filter((a) => a.street === "preflop" && a.amount > 0 && a.action !== "check");
      if (last?.street === "preflop") {
        const story = pre
          .filter((a) => a.allIn || a.action === "call" || a.action === "raise")
          .map((a) => {
            const who = log.players.find((q) => q.seat === a.seat)!;
            return `${who.seat === loser.seat ? "*" : ""}${who.position} ${who.holeCards} ${Math.round(who.startingStackBb)}BB ${a.action}${a.allIn ? " all-in" : ""}`;
          })
          .join(" | ");
        stories.push(story);
      }
      lateBusts.push({
        clockMs: log.hand.endClockMs ?? 0,
        bb: loser.startingStackBb,
        how: last ? `${last.street} ${last.action === "call" ? "call" : "bet/raise"}` : "blinds",
        hole: loser.holeCards,
      });
    }
    if (log.hand.startClockMs !== undefined && log.hand.endClockMs !== undefined) {
      const n = log.hand.playerCount;
      const ms = log.hand.endClockMs - log.hand.startClockMs + base.handOverheadMs + base.overheadPerPlayerMs * n;
      bySize.set(n, [(bySize.get(n)?.[0] ?? 0) + 1, (bySize.get(n)?.[1] ?? 0) + ms]);
    }
    if (log.hand.playerCount < base.seatsPerTable - 1 || log.hand.startClockMs === undefined || log.hand.endClockMs === undefined) return;
    fullHands++;
    fullMs += log.hand.endClockMs - log.hand.startClockMs + base.handOverheadMs + base.overheadPerPlayerMs * log.hand.playerCount;
  };
  const t = playOut(
    newTournament({
      ...base,
      seed,
      heroId: null,
      names: people.map((p) => `${p.firstName} ${p.lastName}`),
      reEntry: base.reEntry ? { ...base.reEntry, skills: people.map((p) => p.skills) } : undefined,
    }),
    decide,
  );
  handLogSink.current = null;
  const reEntries = t.players.filter((p) => p.entry > 1).length;
  const pool$ = t.payouts.reduce((a, b) => a + b, 0);
  console.log(`\nRun ${run + 1} (${((Date.now() - started) / 1000).toFixed(0)}s): ${t.players.length} entries (${reEntries} re-entries, ${t.players.length - reEntries} unique), ${t.payouts.length} paid, prize pool ${money(pool$)}, 1st ${money(t.payouts[0] ?? 0)}, min cash ${money(t.payouts[t.payouts.length - 1] ?? 0)}`);
  for (const e of t.events) {
    if (e.type === "registrationClosed") console.log(`  Registration closed at ${clockText(e.clockMs)} with ${e.entries} entries`);
    if (e.type === "dayEnd") {
      // Entries so far when the day ended (late registration may still be open).
      const soFar = base.playerCount * (base.flights ?? 1) + t.events.filter((x) => x.type === "register" && x.clockMs <= e.clockMs).length;
      console.log(`  Day ${e.day} ended at ${clockText(e.clockMs)}: ${e.playersLeft} left on ${e.tables} ${e.tables === 1 ? "table" : "tables"} of ${soFar} entries so far (${((e.playersLeft / soFar) * 100).toFixed(0)}%)${e.redrawn ? "" : " (same seats next day)"}`);
    }
    if (e.type === "money") console.log(`  In the money at ${clockText(e.clockMs)}`);
    if (e.type === "finalTable") console.log(`  Final table at ${clockText(e.clockMs)}`);
  }
  const endMs = Math.max(...t.tables.map((x) => x.clockMs));
  // Busts once 30 or fewer were left (the last 30 places), by depth and how.
  const last30 = lateBusts.slice(-30);
  const depth = (bb: number) => (bb < 10 ? "<10 BB" : bb < 20 ? "10-20 BB" : bb < 35 ? "20-35 BB" : "35+ BB");
  const tally = new Map<string, number>();
  for (const b of last30) tally.set(`${depth(b.bb)} ${b.how}`, (tally.get(`${depth(b.bb)} ${b.how}`) ?? 0) + 1);
  console.log(`  Last 30 busts: ${[...tally.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", ")}`);
  if (run === 0) for (const st of stories.slice(-14)) console.log(`    ${st}`);
  console.log(`  Hands an hour by players dealt: ${[...bySize.entries()].sort((x, y) => y[0] - x[0]).map(([n, [h, ms]]) => `${n}: ${(h / (ms / 3_600_000)).toFixed(0)}`).join(", ")}`);
  if (t.bounties) {
    const log = t.bounties.log;
    const total = log.reduce((s, b) => s + b.amount, 0);
    const top = [...log].sort((a, b) => b.amount - a.amount)[0];
    const most = Object.entries(t.bounties.won).sort((a, b) => b[1] - a[1])[0];
    console.log(`  Bounties: ${money(total)} paid in ${log.length} payments; biggest single ${money(top?.amount ?? 0)}; top earner ${most ? `${t.players[Number(most[0])]!.name} ${money(most[1])}` : "–"}`);
  }
  console.log(`  Finished at ${clockText(endMs)}, in level ${levelNumberAt(base, endMs) + 1}, after ${t.handsDealt} hands; ${(fullHands / (fullMs / 3_600_000)).toFixed(1)} hands an hour at a full table`);
  // Does skill show? Average overall of everyone who entered, of those who cashed, of the final table, and the winner.
  const overallOf = (id: number) => people[t.players[id]!.person]!.overall;
  const avg = (ids: number[]) => ids.reduce((a, id) => a + overallOf(id), 0) / Math.max(1, ids.length);
  const placeOf = (id: number) => {
    const i = t.bustOrder.indexOf(id);
    return i >= 0 ? t.players.length - i : 1;
  };
  const ids = t.players.map((p) => p.id);
  const cashed = ids.filter((id) => placeOf(id) <= t.payouts.length);
  const finalTable = ids.filter((id) => placeOf(id) <= base.seatsPerTable);
  const winner = ids.find((id) => placeOf(id) === 1)!;
  const day1 = t.events.find((e) => e.type === "dayEnd");
  console.log(
    `  Skill (overall): field ${avg(ids).toFixed(1)}, cashed ${avg(cashed).toFixed(1)}, final table ${avg(finalTable).toFixed(1)}, winner ${overallOf(winner)} (${people[t.players[winner]!.person]!.style})` +
      (day1 && day1.type === "dayEnd" ? `; Day 1 kept ${((day1.playersLeft / t.players.length) * 100).toFixed(0)}% of entries` : ""),
  );
}

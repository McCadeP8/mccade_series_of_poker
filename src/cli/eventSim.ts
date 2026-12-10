/**
 * Plays an event from the library bot-only, start to finish, and compares it
 * with the real event: entries (re-entries included), places paid, prize pool,
 * and how each day went.
 *
 * Run: npm run event-sim -- <event number> [runs] [first seed] [--scale=0.1] [--think=0.8]
 *   --scale: a smaller copy of the event (entries, places paid and prizes times this), for quick checks of big fields
 */
import { readFileSync } from "node:fs";
import { botView } from "../bots/botInput";
import { chooseSkilledAction } from "../bots/skilledBot";
import { tempoFor, thinkTime } from "../bots/thinkTime";
import { createRng } from "../engine/rng";
import { bankAfter, TIME_BANK_MS, TURN_DELAY_MS } from "../game/clock";
import { clockText, handLogSink, newTournament, playerToAct, seatedPerson, playOut, startingPlayers, totalEntries, tourInfo, type Decider } from "../game/tournament";
import { eventOptions, readLibrary } from "../events/library";
import { levelNumberAt } from "../game/session";
import { withChoicePrefs } from "../game/dealersChoice";
import { fieldGames } from "../game/mixed";
import { drawField } from "../players/field";
import { drawTeams, memberOf } from "../players/teams";
import { isExpertIn, playSkills, SPECIALTY_NAMES, specialtyOf } from "../players/expertise";
import { decodePool } from "../players/pool";

const NUMBER = Number(process.argv[2] ?? 2);
const RUNS = Number(process.argv[3] ?? 3);
const FIRST_SEED = Number(process.argv[4] ?? 5000);

const library = readLibrary(readFileSync("data/events/events.csv", "utf8"), readFileSync("data/events/structures.csv", "utf8"), readFileSync("data/events/heads_up.csv", "utf8"));
for (const p of library.problems) console.log(`! ${p}`);
const SCALE = Number(process.argv.find((a) => a.startsWith("--scale="))?.split("=")[1] ?? 1);
const found = library.events.find((e) => e.number === NUMBER);
if (!found) throw new Error(`No event ${NUMBER} in the library`);
const event =
  SCALE === 1
    ? found
    : {
        ...found,
        expectedEntries: Math.round(found.expectedEntries * SCALE),
        placesPaid: Math.max(9, Math.round(found.placesPaid * SCALE)),
        prizes: found.prizes * SCALE,
        // A day that ends at a count ("F715") shrinks with the field; final-table counts (10 or fewer) stay.
        days: found.days?.map((d) => (d.playersLeft !== undefined && d.playersLeft > 10 ? { ...d, playersLeft: Math.max(10, Math.round(d.playersLeft * SCALE)) } : d)),
      };
const pool = decodePool(JSON.parse(readFileSync("public/players.json", "utf8")));
// --think=0.8: try a pace (the event's think_scale) without editing events.csv.
const THINK = process.argv.find((a) => a.startsWith("--think="))?.split("=")[1];
const base = THINK ? { ...eventOptions(event), thinkScale: Number(THINK) } : eventOptions(event);
const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

console.log(`\n${event.name}`);
console.log(`Real: ${event.expectedEntries} entries, ${event.placesPaid} paid, prize pool ${money(event.prizes)}${NUMBER === 2 ? "; Day 1: 142 left of 415 entries (34%); Day 2: 24 left; Day 3: 5; ended in level 32" : ""}`);
console.log(`Model: ${base.flightStarters ? base.flightStarters.join(" / ") : base.playerCount} start each flight, late registration to ${clockText(base.lateRegistration?.closeMs ?? 0)} on the clock`);

for (let run = 0; run < RUNS; run++) {
  const seed = FIRST_SEED + run;
  const started = Date.now();
  const entries = totalEntries({ ...base, seed });
  // Tag Team: two people to an entry (persons 0..entries-1, then each one's partner).
  const people = base.tagTeam
    ? drawTeams(pool, entries, seed, base.fieldToughness ?? 0, base.buyInDollars, fieldGames(base))
    : drawField(pool, entries, seed, base.fieldToughness ?? 0, base.buyInDollars, fieldGames(base));
  const rng = createRng(seed);
  const banks: number[] = [];
  const decide: Decider = (t, tableId, legal) => {
    const id = playerToAct(t, tableId)!;
    const table = t.tables[tableId]!;
    const p = people[seatedPerson(t, id)]!;
    const bank = banks[id] ?? TIME_BANK_MS;
    const action = chooseSkilledAction(botView(table.hand!, legal.seat), legal, playSkills(p, table.hand!.config.game), rng, { equityTrials: 12, tournament: tourInfo(t, id) });
    const ms = thinkTime({ betting: table.hand!.betting, legal, action, tempo: tempoFor(p.id) * (t.options.thinkScale ?? 1), bankLeft: bank, delay: TURN_DELAY_MS, rng, game: table.hand!.config.game });
    banks[id] = bankAfter(bank, ms);
    const street = table.hand!.betting.street;
    const k = street === "preflop" ? 0 : 1;
    thinkMs[k] = thinkMs[k]! + ms;
    decisions[k] = decisions[k]! + 1;
    return { action, ms };
  };
  // Where the clock goes: decisions and think time before and after the flop.
  const thinkMs = [0, 0];
  const decisions = [0, 0];
  let flops = 0;
  let logged = 0;
  // Short-handed play (four or fewer dealt): pot sizes, raises after the flop, split pots.
  const short = { hands: 0, potBb: 0, postRaises: 0, showdowns: 0, splits: 0 };
  // Chips won per hand, in big blinds, for the game's experts and everyone else.
  const expertNames = new Set(people.filter((p) => isExpertIn(p, base.game)).map((p) => `${p.firstName} ${p.lastName}`));
  const net = { expert: [0, 0], other: [0, 0] };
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
    logged++;
    if (log.actions.some((a) => a.street === "flop")) flops++;
    for (const p of log.players) {
      const side = expertNames.has(p.name) ? net.expert : net.other;
      side[0] = side[0]! + (p.finalStack - p.startingStack) / log.hand.bigBlind;
      side[1] = side[1]! + 1;
    }
    if (log.hand.playerCount <= 4) {
      short.hands++;
      short.potBb += log.hand.totalPot / log.hand.bigBlind;
      short.postRaises += log.actions.filter((a) => a.street !== "preflop" && (a.action === "raise" || a.action === "bet")).length;
      if (log.hand.ending === "showdown") short.showdowns++;
      if (log.players.filter((p) => p.won > 0).length > 1) short.splits++;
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
  let day1Stacks: number[] | null = null;
  const t = playOut(
    newTournament(withChoicePrefs({
      ...base,
      seed,
      heroId: null,
      names: people.map((p) => `${p.firstName} ${p.lastName}`),
      reEntry: base.reEntry ? { ...base.reEntry, skills: people.map((p) => p.skills) } : undefined,
      ...(base.tagTeam ? { tagTeam: { offset: entries, members: people.map(memberOf) } } : {}),
    }, people)),
    decide,
    (now) => {
      // The end of Day 1: the bagged stacks, in big blinds of the last level played.
      if (day1Stacks || !now.events.some((e) => e.type === "dayEnd")) return;
      const end = now.events.find((e) => e.type === "dayEnd")!.clockMs;
      const lvl = base.levels[Math.min(base.levels.length - 1, Math.max(0, levelNumberAt(base, end - 1)))]!;
      day1Stacks = now.players.filter((p) => p.stack > 0).map((p) => p.stack / lvl.bigBlind).sort((x, y) => x - y);
    },
  );
  handLogSink.current = null;
  // A tournament that stopped before its winner: where it stuck.
  if (t.players.filter((p) => p.stack > 0).length > 1) {
    const live = t.tables.filter((x) => !x.broken);
    console.log("STALL (stopped before a winner)", JSON.stringify({ day: t.day, handForHand: t.handForHand, pending: t.pendingBusts.length, left: t.players.filter((p) => p.stack > 0).length, paid: t.payouts.length, registrationOpen: t.registrationOpen, arrivals: t.arrivals.length, events: t.events.slice(-6) }));
    for (const x of live) console.log("  table", x.id, "clock", clockText(x.clockMs), "seats", x.seats.length, "hand", !!x.hand, "result", !!x.result, "h4hHands", x.handForHandHands, "h4hFrom", x.handForHandFrom);
  }
  const reEntries = t.players.filter((p) => p.entry > 1).length;
  const pool$ = t.payouts.reduce((a, b) => a + b, 0);
  console.log(`\nRun ${run + 1} (${((Date.now() - started) / 1000).toFixed(0)}s): ${t.players.length} entries (${reEntries} re-entries, ${t.players.length - reEntries} unique), ${t.payouts.length} paid, prize pool ${money(pool$)}, 1st ${money(t.payouts[0] ?? 0)}, min cash ${money(t.payouts[t.payouts.length - 1] ?? 0)}`);
  for (const e of t.events) {
    if (e.type === "registrationClosed") console.log(`  Registration closed at ${clockText(e.clockMs)} with ${e.entries} entries`);
    if (e.type === "dayEnd") {
      // Entries so far when the day ended (late registration may still be open).
      const soFar = startingPlayers(base) + t.events.filter((x) => x.type === "register" && x.clockMs <= e.clockMs).length;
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
  // Day 1 busts, by depth and how, as shares of all Day 1 busts.
  const day1End = t.events.find((e) => e.type === "dayEnd")?.clockMs;
  if (day1End !== undefined) {
    const day1 = lateBusts.filter((b) => b.clockMs <= day1End);
    const d1 = new Map<string, number>();
    for (const b of day1) d1.set(`${depth(b.bb)} ${b.how}`, (d1.get(`${depth(b.bb)} ${b.how}`) ?? 0) + 1);
    const byDepth = ["<10 BB", "10-20 BB", "20-35 BB", "35+ BB"].map((d) => `${d} ${((day1.filter((b) => depth(b.bb) === d).length / Math.max(1, day1.length)) * 100).toFixed(0)}%`);
    const byThird = [0, 1, 2].map((q) => day1.filter((b) => b.clockMs > (day1End * q) / 3 && b.clockMs <= (day1End * (q + 1)) / 3).length);
    const bags = day1Stacks as number[] | null; // set in playOut's callback
    if (bags?.length) {
      const q = (f: number) => bags[Math.floor(f * (bags.length - 1))]!.toFixed(0);
      const avg = bags.reduce((x, y) => x + y, 0) / bags.length;
      console.log(`  Day 1 bags (BB): average ${avg.toFixed(0)}, leader ${q(1)} (${(bags[bags.length - 1]! / avg).toFixed(1)}× average); 10th/25th/median/75th/90th ${[0.1, 0.25, 0.5, 0.75, 0.9].map(q).join(" / ")}`);
    }
    console.log(`  Day 1 busts by depth: ${byDepth.join(", ")}; by third of the day: ${byThird.join(", ")}`);
    console.log(`  Day 1 busts (${day1.length}): ${[...d1.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${k} ${((v / day1.length) * 100).toFixed(0)}%`).join(", ")}`);
  }
  // Day 2 busts the same way, for deep multi-day events.
  const day2End = t.events.filter((e) => e.type === "dayEnd")[1]?.clockMs;
  if (day1End !== undefined && day2End !== undefined) {
    const day2 = lateBusts.filter((b) => b.clockMs > day1End && b.clockMs <= day2End);
    const d2 = new Map<string, number>();
    for (const b of day2) d2.set(`${depth(b.bb)} ${b.how}`, (d2.get(`${depth(b.bb)} ${b.how}`) ?? 0) + 1);
    console.log(`  Day 2 busts (${day2.length}): ${[...d2.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${k} ${((v / Math.max(1, day2.length)) * 100).toFixed(0)}%`).join(", ")}`);
  }
  console.log(`  Hands an hour by players dealt: ${[...bySize.entries()].sort((x, y) => y[0] - x[0]).map(([n, [h, ms]]) => `${n}: ${(h / (ms / 3_600_000)).toFixed(0)}`).join(", ")}`);
  if (t.bounties) {
    const log = t.bounties.log;
    const total = log.reduce((s, b) => s + b.amount, 0);
    const top = [...log].sort((a, b) => b.amount - a.amount)[0];
    const most = Object.entries(t.bounties.won).sort((a, b) => b[1] - a[1])[0];
    console.log(`  Bounties: ${money(total)} paid in ${log.length} payments; biggest single ${money(top?.amount ?? 0)}; top earner ${most ? `${t.players[Number(most[0])]!.name} ${money(most[1])}` : "–"}`);
  }
  console.log(
    `  Per hand: ${(decisions[0]! / logged).toFixed(1)} decisions preflop (${(thinkMs[0]! / Math.max(1, decisions[0]!) / 1000).toFixed(1)}s each), ` +
      `${(decisions[1]! / logged).toFixed(1)} after (${(thinkMs[1]! / Math.max(1, decisions[1]!) / 1000).toFixed(1)}s each); ${((flops / logged) * 100).toFixed(0)}% of hands see a flop`,
  );
  if (short.hands) console.log(`  Four or fewer dealt: ${short.hands} hands, pot ${(short.potBb / short.hands).toFixed(1)} BB, ${(short.postRaises / short.hands).toFixed(2)} bets and raises after the flop, ${((short.showdowns / short.hands) * 100).toFixed(0)}% showdowns, ${((short.splits / short.hands) * 100).toFixed(0)}% split`);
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
  // Specialists in this game: how many entered, and how they did against everyone else.
  const expert = (id: number) => isExpertIn(people[t.players[id]!.person]!, base.game);
  const experts = ids.filter(expert);
  const others = ids.filter((id) => !expert(id));
  const cashRate = (xs: number[]) => `${((xs.filter((id) => placeOf(id) <= t.payouts.length).length / Math.max(1, xs.length)) * 100).toFixed(0)}%`;
  console.log(
    `  ${SPECIALTY_NAMES[specialtyOf(base.game)]} experts: ${experts.length} entries (${((experts.length / ids.length) * 100).toFixed(1)}%), ` +
      `cashed ${cashRate(experts)} against ${cashRate(others)} for everyone else; ${finalTable.filter(expert).length} at the final table${expert(winner) ? ", the winner among them" : ""}; ` +
      `won ${((net.expert[0]! / Math.max(1, net.expert[1]!)) * 100).toFixed(1)} BB per 100 hands against ${((net.other[0]! / Math.max(1, net.other[1]!)) * 100).toFixed(1)}`,
  );
  console.log(
    `  Skill (overall): field ${avg(ids).toFixed(1)}, cashed ${avg(cashed).toFixed(1)}, final table ${avg(finalTable).toFixed(1)}, winner ${overallOf(winner)} (${people[t.players[winner]!.person]!.style})` +
      (day1 && day1.type === "dayEnd" ? `; Day 1 kept ${((day1.playersLeft / t.players.length) * 100).toFixed(0)}% of entries` : ""),
  );
}

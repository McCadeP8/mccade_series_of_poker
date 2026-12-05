/**
 * Why do players bust? Plays Day 1 of a library event bot-only and, for every
 * bust, reports the street the last chips went in, how deep the loser was, what
 * they held at that moment and whether they bet or called; plus the field's
 * overall style against live deep-stack norms.
 *
 * Run: npm run bust-sim -- [event] [runs]
 */
import { readFileSync } from "node:fs";
import { botView } from "../bots/botInput";
import { chooseSkilledAction } from "../bots/skilledBot";
import { mergeStats, StatTracker, summarize, trackFromLog } from "../bots/skillStats";
import { tempoFor, thinkTime } from "../bots/thinkTime";
import { cardFromString } from "../engine/cards";
import type { HandLog } from "../engine/handLog";
import { describeHand, rankHand } from "../engine/handRank";
import { createRng } from "../engine/rng";
import { bankAfter, TIME_BANK_MS, TURN_DELAY_MS } from "../game/clock";
import { advanceTables, dayEndMs, handLogSink, newTournament, playerToAct, totalEntries, tourInfo, type Decider } from "../game/tournament";
import { eventOptions, readLibrary } from "../events/library";
import { drawField } from "../players/field";
import { playSkills } from "../players/expertise";
import { decodePool } from "../players/pool";

const NUMBER = Number(process.argv[2] ?? 2);
const RUNS = Number(process.argv[3] ?? 2);
const library = readLibrary(readFileSync("data/events/events.csv", "utf8"), readFileSync("data/events/structures.csv", "utf8"), readFileSync("data/events/heads_up.csv", "utf8"));
const event = library.events.find((e) => e.number === NUMBER)!;
const pool = decodePool(JSON.parse(readFileSync("public/players.json", "utf8")));
const base = eventOptions(event);

const count = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
const byStreet = new Map<string, number>();
const byDepth = new Map<string, number>();
const byHolding = new Map<string, number>();
const byHow = new Map<string, number>();
const byCross = new Map<string, number>();
const examples: string[] = [];
const leak = new Map<string, number>();
let leakTotal = 0;
const stats = new StatTracker();
let busts = 0;
let entries = 0;
let left = 0;
let hands = 0;
// Skill: by overall band, chips won per 100 hands, Day 1 survival, and style.
const BANDS = ["under 40", "40-54", "55-69", "70+"] as const;
const bandOf = (overall: number) => (overall < 40 ? 0 : overall < 55 ? 1 : overall < 70 ? 2 : 3);
const band = BANDS.map(() => ({ hands: 0, netBb: 0, entries: 0, survived: 0, sdBb: 0, nonSdBb: 0 }));
const bandStats = new StatTracker();
/** Non-showdown results by how the hand ended for the player, per band (big blinds). */
const nonSd = BANDS.map(() => new Map<string, number>());

const BOARD_CARDS: Record<string, number> = { preflop: 0, flop: 3, turn: 4, river: 5 };

for (let run = 0; run < RUNS; run++) {
  const seed = 6100 + run;
  const people = drawField(pool, totalEntries({ ...base, seed }), seed, base.fieldToughness ?? 0, base.buyInDollars, base.game ?? "holdem");
  const rng = createRng(seed);
  const banks: number[] = [];
  const decide: Decider = (t, tableId, legal) => {
    const id = playerToAct(t, tableId)!;
    const table = t.tables[tableId]!;
    const p = people[t.players[id]!.person]!;
    const bank = banks[id] ?? TIME_BANK_MS;
    const action = chooseSkilledAction(botView(table.hand!, legal.seat), legal, playSkills(p, table.hand!.config.game), rng, { equityTrials: 12, tournament: tourInfo(t, id) });
    const ms = thinkTime({ betting: table.hand!.betting, legal, action, tempo: tempoFor(p.id), bankLeft: bank, delay: TURN_DELAY_MS, rng, game: table.hand!.config.game });
    banks[id] = bankAfter(bank, ms);
    return { action, ms };
  };
  const logs: HandLog[] = [];
  handLogSink.current = (log) => logs.push(log);
  let t = newTournament({
    ...base,
    seed,
    heroId: null,
    names: people.map((p) => `${p.firstName} ${p.lastName}`),
    reEntry: base.reEntry ? { ...base.reEntry, skills: people.map((p) => p.skills) } : undefined,
  });
  t = advanceTables(t, decide, dayEndMs(t), null, true);
  handLogSink.current = null;
  entries += t.players.length;
  left += t.players.filter((p) => p.stack > 0).length;
  hands += logs.length;
  const overallOf = (id: number) => people[t.players[id]!.person]!.overall;
  for (const p of t.players) {
    const b = band[bandOf(overallOf(p.id))]!;
    b.entries++;
    if (p.stack > 0) b.survived++;
  }
  for (const log of logs) {
    trackFromLog(bandStats, log, (id) => BANDS[bandOf(overallOf(id))]!);
    for (const pl of log.players) {
      const b = band[bandOf(overallOf(pl.tableSeat))]!;
      b.hands++;
      b.netBb += pl.net / log.hand.bigBlind;
      // Won or lost at a showdown (still in at the end, with others), or without one.
      const folded = log.actions.some((x) => x.seat === pl.seat && x.action === "fold");
      const stillIn = log.players.filter((q) => !log.actions.some((x) => x.seat === q.seat && x.action === "fold")).length;
      if (!folded && stillIn >= 2) b.sdBb += pl.net / log.hand.bigBlind;
      else {
        b.nonSdBb += pl.net / log.hand.bigBlind;
        const fold = log.actions.find((x) => x.seat === pl.seat && x.action === "fold");
        const mine = log.actions.filter((x) => x.seat === pl.seat);
        let key: string;
        if (!fold) key = "won without showdown";
        else {
          // What did they do before folding on that street? Bet or raised (and got raised), or just called/checked?
          const before = mine.filter((x) => x.street === fold.street && x.actionIndex < fold.actionIndex);
          const aggressed = before.some((x) => x.action === "bet" || x.action === "raise");
          const investedBefore = log.actions.some((x) => x.seat === pl.seat && x.street !== fold.street && x.amount > 0) || before.some((x) => x.amount > 0);
          key = fold.street === "preflop"
            ? (aggressed ? "preflop: raised, then folded" : investedBefore ? "preflop: called, then folded" : "preflop: folded (blinds/ante only)")
            : `${fold.street}: ${aggressed ? "bet/raised, then folded to a raise" : "folded to a bet"}`;
        }
        const m = nonSd[bandOf(overallOf(pl.tableSeat))]!;
        m.set(key, (m.get(key) ?? 0) + pl.net / log.hand.bigBlind);
      }
    }
  }

  for (const log of logs) {
    trackFromLog(stats, log);
    const board = (log.hand.fullBoard || log.hand.board || "").split(" ").filter(Boolean);
    // Where chips go: every losing hand, by how it ended, in big blinds.
    for (const pl of log.players) {
      if (pl.net >= 0) continue;
      const mine = log.actions.filter((x) => x.seat === pl.seat);
      const folded = mine.find((x) => x.action === "fold");
      const lostBb = -pl.net / log.hand.bigBlind;
      let key: string;
      if (folded) key = `folded ${folded.street}${folded.street === "preflop" ? (lostBb > 1.6 ? " (after raising/calling)" : " (blinds/ante)") : ""}`;
      else {
        const hole = pl.holeCards.split(" ").filter(Boolean);
        const cat = board.length >= 5 && hole.length === 2 ? describeHand(rankHand([...hole, ...board].map(cardFromString))).split(" ")[0]!.replace(/,$/, "") : "?";
        key = `lost at showdown: ${cat}`;
      }
      leak.set(key, (leak.get(key) ?? 0) + lostBb);
      leakTotal += lostBb;
    }
    for (const loser of log.players.filter((p) => p.finalStack === 0 && p.startingStack > 0)) {
      busts++;
      const acts = log.actions.filter((a) => a.seat === loser.seat && a.amount > 0);
      const last = acts[acts.length - 1];
      if (!last) continue;
      count(byStreet, last.street);
      const bb = loser.startingStackBb;
      count(byDepth, bb < 25 ? "under 25 BB" : bb < 60 ? "25-60 BB" : bb < 120 ? "60-120 BB" : bb < 200 ? "120-200 BB" : "200+ BB");
      // Was it their bet/raise that put them in, or a call of someone else's bet?
      count(byHow, `${last.street}: ${last.action === "call" ? "called" : "bet or raised"}`);
      const depth = bb < 40 ? "<40BB" : "40BB+";
      if (depth === "40BB+" && last.street === "preflop" && examples.length < 25) {
        const seq = log.actions.filter((x) => x.street === "preflop" && x.action !== "fold").map((x) => `${x.seat === loser.seat ? "*" : ""}${x.action}${x.amount ? " " + Math.round(x.to / log.hand.bigBlind) : ""}`).join(", ");
        examples.push(`${Math.round(bb)} BB, ${loser.holeCards}, ${loser.position}: ${seq}`);
      }
      count(byCross, `${depth} ${last.street}`);
      const seen = board.slice(0, BOARD_CARDS[last.street] ?? 0);
      const holeCards = loser.holeCards.split(" ").filter(Boolean);
      if (seen.length === 0) {
        const [a, b] = holeCards.map(cardFromString);
        const pair = a && b && a.rank === b.rank;
        count(byHolding, pair ? "preflop: pocket pair" : "preflop: unpaired");
      } else {
        const rank = rankHand([...holeCards, ...seen].map(cardFromString));
        count(byHolding, `${last.street}: ${describeHand(rank).split(" ")[0]!.replace(/,$/, "")}`);
      }
    }
  }
}

const show = (title: string, m: Map<string, number>) => {
  console.log(`\n${title}`);
  for (const [k, v] of [...m.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(28)} ${String(v).padStart(5)}  ${((v / busts) * 100).toFixed(1)}%`);
};
console.log(`${event.name}: Day 1 only, ${RUNS} runs`);
console.log(`Entries ${entries / RUNS} a run; left at the end of Day 1: ${left / RUNS} (${((left / entries) * 100).toFixed(0)}% of entries); ${busts / RUNS} busts and ${hands / RUNS} hands a run`);
show("Bust money went in on", byStreet);
show("How", byHow);
show("Depth x street", byCross);
show("Loser's stack at the start of the hand", byDepth);
show("Loser's hand when the last chips went in", byHolding);
const s = summarize(mergeStats([...stats.stats.values()]));
const pc = (x: number) => (x * 100).toFixed(1);
console.log(`\nField style (live deep-stack norms in brackets): VPIP ${pc(s.vpip)}% [20-28], PFR ${pc(s.pfr)}% [14-18], 3-bet ${pc(s.threeBet)}% [5-8], WTSD ${pc(s.wtsd)}% [25-30], W$SD ${pc(s.wonAtShowdown)}% [50-55], fold to bets ${pc(s.foldToBet)}% [about 40-50], aggression ${pc(s.aggression)}%`);
console.log("\nWhere chips are lost (big blinds lost in losing hands, share of all losses)");
for (const [k, v] of [...leak.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14)) console.log(`  ${k.padEnd(40)} ${((v / leakTotal) * 100).toFixed(1)}%`);
console.log("\nDeep preflop busts (bets in big blinds; * the loser)");
for (const e of examples) console.log("  " + e);
console.log("\nSkill by overall: share of entries, Day 1 survival, big blinds won per 100 hands, and style");
console.log("  band        entries  survived Day 1   bb/100    VPIP   PFR  3-bet  WTSD  fold to bets");
BANDS.forEach((name, i) => {
  const b = band[i]!;
  const st = summarize(bandStats.of(name));
  console.log(
    `  ${name.padEnd(10)} ${String(b.entries).padStart(7)}   ${((b.survived / Math.max(1, b.entries)) * 100).toFixed(0).padStart(6)}%      ${((b.netBb / Math.max(1, b.hands)) * 100).toFixed(1).padStart(6)}   ${pc(st.vpip).padStart(5)} ${pc(st.pfr).padStart(5)} ${pc(st.threeBet).padStart(5)} ${pc(st.wtsd).padStart(5)} ${pc(st.foldToBet).padStart(6)}`,
  );
});
console.log("\n  band        bb/100 at showdown   bb/100 without   W$SD   bluff  cbet  aggression");
BANDS.forEach((name, i) => {
  const b = band[i]!;
  const st = summarize(bandStats.of(name));
  console.log(`  ${name.padEnd(10)} ${((b.sdBb / Math.max(1, b.hands)) * 100).toFixed(1).padStart(10)}   ${((b.nonSdBb / Math.max(1, b.hands)) * 100).toFixed(1).padStart(14)}   ${pc(st.wonAtShowdown).padStart(5)} ${pc(st.bluff).padStart(5)} ${pc(st.cBet).padStart(5)} ${pc(st.aggression).padStart(6)}`);
});
console.log("\nWithout a showdown, bb/100 by how the hand ended: weakest vs strongest");
const keys = [...new Set([...nonSd[0]!.keys(), ...nonSd[3]!.keys()])].sort();
for (const k of keys) {
  const per = (i: number) => (((nonSd[i]!.get(k) ?? 0) / Math.max(1, band[i]!.hands)) * 100).toFixed(1).padStart(7);
  console.log(`  ${k.padEnd(42)} under 40 ${per(0)}   70+ ${per(3)}`);
}

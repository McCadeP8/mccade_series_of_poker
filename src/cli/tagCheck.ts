/** Scratch check: how Tag Team teams swap over Day 1 (counts by reason, per plan). */
import { readFileSync } from "node:fs";
import { readLibrary, eventOptions } from "../events/library";
import { decodePool } from "../players/pool";
import { drawTeams, memberOf } from "../players/teams";
import { newTournament, playOut, planOf, playerToAct, seatedPerson, totalEntries, tourInfo, type Decider } from "../game/tournament";
import { chooseSkilledAction } from "../bots/skilledBot";
import { botView } from "../bots/botInput";
import { thinkTime, tempoFor } from "../bots/thinkTime";
import { createRng } from "../engine/rng";
import { playSkills } from "../players/expertise";
import { TURN_DELAY_MS } from "../game/clock";

const lib = readLibrary(readFileSync("data/events/events.csv", "utf8"), readFileSync("data/events/structures.csv", "utf8"), readFileSync("data/events/heads_up.csv", "utf8"));
const e = lib.events.find((x) => x.number === 66)!;
const base = eventOptions(e);
const seed = Number(process.argv[2] ?? 1);
const scaled = { ...base, playerCount: Math.round(base.playerCount * 0.25), lateRegistration: base.lateRegistration && { ...base.lateRegistration, joinChance: base.lateRegistration.joinChance * 0.25 } };
const entries = totalEntries({ ...scaled, seed });
const pool = decodePool(JSON.parse(readFileSync("public/players.json", "utf8")));
const people = drawTeams(pool, entries, seed, base.fieldToughness ?? 0, base.buyInDollars, "holdem");
const sameCountry = people.slice(0, entries).filter((p, i) => p.country === people[entries + i]!.country).length;
console.log(`entries ${entries}; same-country teams ${(100 * sameCountry / entries).toFixed(0)}%`);
const rng = createRng(seed);
const decide: Decider = (t, tableId, legal) => {
  const id = playerToAct(t, tableId)!;
  const p = people[seatedPerson(t, id)]!;
  const table = t.tables[tableId]!;
  const action = chooseSkilledAction(botView(table.hand!, legal.seat), legal, playSkills(p, "holdem"), rng, { equityTrials: 12, tournament: tourInfo(t, id) });
  return { action, ms: thinkTime({ betting: table.hand!.betting, legal, action, tempo: tempoFor(p.id), bankLeft: 120000, delay: TURN_DELAY_MS, rng, game: "holdem" }) };
};
let t = newTournament({ ...scaled, seed, heroId: null, names: people.map((p) => `${p.firstName} ${p.lastName}`), tagTeam: { offset: entries, members: people.map(memberOf) } });
let snap: typeof t | null = null;
t = playOut(t, decide, (now) => { if (!snap && now.day === 2) snap = now; });
const d1 = snap ?? t;
const tags = d1.events.filter((x) => x.type === "tag") as { reason: string }[];
const by = new Map<string, number>();
for (const x of tags) by.set(x.reason, (by.get(x.reason) ?? 0) + 1);
console.log("Day 1 tags", tags.length, Object.fromEntries(by));
const plans = new Map<string, { n: number; tags: number; share: number }>();
for (const p of d1.players) {
  const plan = planOf(d1, p.person).kind;
  const s = p.team!;
  const total = s.hands[0] + s.hands[1];
  const r = plans.get(plan) ?? { n: 0, tags: 0, share: 0 };
  plans.set(plan, { n: r.n + 1, tags: r.tags + s.tags, share: r.share + (total ? Math.min(s.hands[0], s.hands[1]) / total : 0) });
}
for (const [k, v] of plans) console.log(`  ${k}: ${v.n} teams, ${(v.tags / v.n).toFixed(1)} tags each, smaller share of hands ${(100 * v.share / v.n).toFixed(0)}%`);
const alive = d1.players.filter((p) => p.stack > 0);
const missing = alive.filter((p) => p.team && (p.team.bigBlinds[0] === 0 || p.team.bigBlinds[1] === 0)).length;
console.log(`bagged teams where someone never posted a big blind: ${missing} of ${alive.length}`);
const hrs = alive.map((p) => { const s = p.team!; return (s.tags); });
console.log(`bagged teams' tags: mean ${(hrs.reduce((a, b) => a + b, 0) / hrs.length).toFixed(1)}, max ${Math.max(...hrs)}`);

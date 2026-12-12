/**
 * A quick look at who plays how much of the series, and the Player of the Year
 * race that follows, in seconds instead of hours: the real timetable and the
 * real draw weights (`weightsOf`, appetite and all), with the poker replaced by
 * a model of it. Each entrant gets a finishing place at once (better players
 * place better: a quantile u^s, s rising with Overall), busts on the day that
 * place falls on, and is free for the next event from then. Players are drawn
 * in half-hour batches as they arrive (start, or late registration).
 *
 *   npx tsx src/cli/volumeSim.ts [--seed=7]
 */
import { readFileSync } from "node:fs";
import { readLibrary, type EventDef } from "../events/library";
import { decodePool } from "../players/pool";
import { worldEvents } from "../series/store";
import { timesOf } from "../series/world";
import { weightsOf } from "../series/draw";
import { appetites, lateRegPull, volumeWeight, TIERS } from "../players/appetite";
import { poyEventInfo, pointsFor, poyEligible, POY_BEST } from "../series/poy";
import { createRng } from "../engine/rng";

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const rng = createRng(Number(arg("seed") ?? 7));
const library = readLibrary(readFileSync("data/events/events.csv", "utf8"), readFileSync("data/events/structures.csv", "utf8"), readFileSync("data/events/heads_up.csv", "utf8"));
const events = worldEvents(library.events);
const pool = decodePool(JSON.parse(readFileSync("public/players.json", "utf8")));
const app = appetites(pool);
const HOUR = 3_600_000;
/** How much skill moves a finish: about a 30% cash rate for the very best (real elite pros cash in a quarter to a third of events). */
const SKILL = Number(arg("skill") ?? 0.18);
const t0 = Date.now();

// Overall as a z-score, for placing.
const mean = pool.reduce((t, p) => t + p.overall, 0) / pool.length;
const sd = Math.sqrt(pool.reduce((t, p) => t + (p.overall - mean) ** 2, 0) / pool.length);

interface Slot {
  at: number;
  e: EventDef;
}
const slots: Slot[] = [];
for (const e of events) {
  const times = timesOf(e, 0);
  if (!times) continue;
  // People, not entries: re-entry events see about 1.3 entries a person.
  const people = Math.round(e.expectedEntries / (e.reEntries > 0 ? 1.3 : 1));
  const starts = times.flightStarts?.length ? times.flightStarts : [times.from];
  for (let k = 0; k < people; k++) {
    const start = starts[k % starts.length]!;
    // Most sit down at the start; late registration trickles in over about eight hours.
    slots.push({ at: start + (rng() < 0.55 ? 0 : rng() ** 1.4 * 8 * HOUR), e });
  }
}
slots.sort((a, b) => a.at - b.at);

const freeAt = new Float64Array(pool.length + 2).fill(-Infinity);
const played = new Map<number, number>();
const idx = new Map(pool.map((p, i) => [p.id, i]));
const results = new Map<number, { event: number; points: number; place: number }[]>();
const fieldOf = new Map<number, number>();
const BATCH = HOUR / 2;
const tiersIn = new Map<number, Map<string, number>>();
const inEvent = new Map<number, Set<number>>();

for (let i = 0; i < slots.length; ) {
  const from = slots[i]!.at;
  // A half-hour of arrivals, by event.
  const byEvent = new Map<number, { e: EventDef; n: number; at: number }>();
  let j = i;
  for (; j < slots.length && slots[j]!.at < from + BATCH; j++) {
    const s = slots[j]!;
    const b = byEvent.get(s.e.number) ?? { e: s.e, n: 0, at: s.at };
    b.n++;
    byEvent.set(s.e.number, b);
  }
  i = j;
  for (const { e, n, at } of byEvent.values()) {
    const w = weightsOf(pool, e);
    // Late registration runs about eight hours from the start.
    const progress = Math.min(1, (at - timesOf(e, 0)!.from) / (8 * HOUR));
    const keys: [number, number][] = [];
    const already = inEvent.get(e.number) ?? new Set<number>();
    inEvent.set(e.number, already);
    for (let k = 0; k < pool.length; k++) {
      const u = rng() || 1e-12;
      // Free by then, and not in this event already (a re-entry is the tournament's business, not a new draw).
      if (freeAt[k]! > at || already.has(k)) continue;
      const p = pool[k]!;
      const a = app.get(p.id)!;
      keys.push([Math.log(u) / (w[k]! * volumeWeight(a.events, played.get(p.id) ?? 0) * lateRegPull(a.tier, progress)), k]);
    }
    keys.sort((a, b) => b[0] - a[0]);
    const times = timesOf(e, 0)!;
    const people = Math.round(e.expectedEntries / (e.reEntries > 0 ? 1.3 : 1));
    const days = times.dayStarts.length;
    for (const [, k] of keys.slice(0, n)) {
      const p = pool[k]!;
      already.add(k);
      played.set(p.id, (played.get(p.id) ?? 0) + 1);
      fieldOf.set(e.number, (fieldOf.get(e.number) ?? 0) + 1);
      const tierCount = tiersIn.get(e.number) ?? new Map<string, number>();
      const tier = app.get(p.id)!.tier;
      tierCount.set(tier, (tierCount.get(tier) ?? 0) + 1);
      tiersIn.set(e.number, tierCount);
      const s = Math.exp((SKILL * (p.overall - mean)) / sd);
      const place = Math.max(1, Math.ceil(rng() ** s * people));
      // Which day the place falls on: about 15% of the field survives each day, the last day plays down to one.
      let day = 0;
      while (day < days - 1 && place <= people * 0.15 ** (day + 1)) day++;
      const dayStart = day === 0 ? at : times.dayStarts[day]!;
      freeAt[k] = dayStart + rng() * 10 * HOUR;
      if (place <= e.placesPaid && poyEligible(e)) {
        const pts = pointsFor(poyEventInfo(e), place, e.expectedEntries, e.placesPaid);
        const list = results.get(p.id) ?? [];
        list.push({ event: e.number, points: pts, place });
        results.set(p.id, list);
      }
    }
  }
}

// ---------------------------------------------------------------- report
const counts = [...played.entries()].sort((a, b) => b[1] - a[1]);
const share = (n: number) => counts.filter(([, c]) => c >= n).length;
console.log(`Volume sim: ${slots.length.toLocaleString()} seats, ${counts.length.toLocaleString()} players, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
console.log(`Played 5+: ${share(5)}, 10+: ${share(10)}, 20+: ${share(20)}, 30+: ${share(30)}, 40+: ${share(40)}, 50+: ${share(50)}; most: ${counts.slice(0, 8).map(([, c]) => c).join(", ")}`);
for (const t of TIERS) {
  const members = pool.filter((p) => app.get(p.id)!.tier === t.tier);
  const got = members.map((p) => played.get(p.id) ?? 0).sort((a, b) => a - b);
  const want = members.reduce((s, p) => s + app.get(p.id)!.events, 0) / members.length;
  const avg = got.reduce((a, b) => a + b, 0) / got.length;
  console.log(`  ${t.tier.padEnd(8)} ${String(members.length).padStart(6)} players: want ${want.toFixed(1)}, played avg ${avg.toFixed(1)} (median ${got[Math.floor(got.length / 2)]}, 10th pct ${got[Math.floor(got.length * 0.1)]}, 90th ${got[Math.floor(got.length * 0.9)]})`);
}
// Who fills the small, expensive and mixed fields.
const look = (n: number) => {
  const e = events.find((x) => x.number === n)!;
  return `#${n} ${e.name.slice(0, 34)}`;
};
const ranked = [...results.entries()]
  .map(([id, list]) => {
    const best = list.map((r) => r.points).sort((a, b) => b - a);
    return { id, pts: best.slice(0, POY_BEST).reduce((a, b) => a + b, 0), cashes: list.length, wins: list.filter((r) => r.place === 1).length, events: played.get(id) ?? 0 };
  })
  .sort((a, b) => b.pts - a.pts);
const byIdP = new Map(pool.map((p) => [p.id, p]));
console.log(`\nPlayer of the Year (model): best ${POY_BEST}`);
console.log("  #  points  events cashes wins  tier      overall  player");
ranked.slice(0, 15).forEach((r, i) => {
  const p = byIdP.get(r.id)!;
  console.log(`${String(i + 1).padStart(3)} ${Math.round(r.pts).toLocaleString().padStart(7)} ${String(r.events).padStart(6)} ${String(r.cashes).padStart(6)} ${String(r.wins).padStart(4)}  ${app.get(r.id)!.tier.padEnd(8)} ${String(p.overall).padStart(6)}  ${p.firstName} ${p.lastName}`);
});
const at = (n: number) => Math.round(ranked[n - 1]?.pts ?? 0);
console.log(`Points at 1st ${at(1)}, 4th ${at(4)}, 10th ${at(10)}, 25th ${at(25)}, 100th ${at(100)}`);
const top100 = ranked.slice(0, 100).map((r) => app.get(r.id)!.tier);
console.log(`Top 100 by tier: ${TIERS.map((t) => `${t.tier} ${top100.filter((x) => x === t.tier).length}`).join(", ")}`);
// Who fills a few fields: how many of the 100 chasers and 900 tour pros sat down.
console.log("");
console.log("Chasers and tour pros in a few fields:");
for (const n of [41, 36, 60, 54, 17, 6, 2, 13, 50, 34, 88, 82]) {
  const e = events.find((x) => x.number === n);
  const c = tiersIn.get(n);
  if (!e || !c) continue;
  void look;
  console.log(`  #${String(n).padEnd(3)} $${e.buyIn.toLocaleString().padEnd(8)} ${e.name.slice(0, 40).padEnd(40)} chasers ${String(c.get("chaser") ?? 0).padStart(3)}, tour pros ${String(c.get("tourPro") ?? 0).padStart(3)} of ${fieldOf.get(n)}`);
}

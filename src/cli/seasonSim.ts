/**
 * A whole series, bot-only, played the way the game plays it: one series clock,
 * an hour at a time, every event moved on with the one furthest behind first
 * (`series/drive.ts`, the code the game's catcher runs), players drawn into each
 * event as they come to sit down from those free then (`series/draw.ts`).
 *
 * Checks as it goes and at the end:
 * - Nobody is in two events at once: every hour, no player has chips (or a seat
 *   booked) in two events; and each player's stints (drawn → out) never overlap.
 * - Every event finishes, with a winner, its prize pool paid out in full and
 *   every chip accounted for.
 * - Entries, prize pools and the finishing level against the sheet.
 * - Player of the Year: the standings, set against the real 2026 race.
 *
 * Events in play in the same hour are played side by side on several cores
 * (`--workers`): each hour, the main process draws every one of them (so each
 * draw sees the players the others have booked), the helpers play the hour, and
 * the main process frees whoever went out. The rule that nobody is in two events
 * at once is kept by the main process alone.
 *
 * Run: npm run season-sim -- [--seed=N] [--scale=0.05] [--events=1-20] [--workers=N] [--out=file.json]
 *   --scale: smaller copies of the events (entries, places paid, prizes), for a quick check
 *   --events: only these events (a range or a list: 1-20, or 2,5,9)
 *   --out: write every finished event's summary and the stints (for re-reading the results)
 */
import { readFileSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { Worker } from "node:worker_threads";
import { parseCsv, readLibrary, type EventDef } from "../events/library";
import { decodePool } from "../players/pool";
import { eventSeed, HERO, seriesTimeOf, timesOf, type FinalSummary } from "../series/world";
import { newWorld, worldBankrolls, worldEvents, type World } from "../series/store";
import { behindIn, CHUNK_MS, finishStretch, planStretch } from "../series/drive";
import { poyEventInfo, poyStandings, POY_BEST, type PoyFinished } from "../series/poy";
import { isTournamentOver, type Tournament } from "../game/tournament";

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const CAREER_SEED = Number(arg("seed") ?? 20261211);
const SCALE = Number(arg("scale") ?? 1);
const OUT = arg("out");
const ONLY = (() => {
  const v = arg("events");
  if (!v) return null;
  const set = new Set<number>();
  for (const part of v.split(",")) {
    const [a, b] = part.split("-").map(Number);
    for (let n = a!; n <= (b ?? a!); n++) set.add(n);
  }
  return set;
})();

const library = readLibrary(readFileSync("data/events/events.csv", "utf8"), readFileSync("data/events/structures.csv", "utf8"), readFileSync("data/events/heads_up.csv", "utf8"));
for (const p of library.problems) console.log(`! ${p}`);
/** The real event's last level (the sheet's `end_level`), where known. */
const endLevel = new Map(parseCsv(readFileSync("data/events/events.csv", "utf8")).map((r) => [Number(r.event), Number(r.end_level) || 0]));
const scaled = (e: EventDef): EventDef =>
  SCALE === 1 || e.rounds
    ? e
    : {
        ...e,
        expectedEntries: Math.max(12, Math.round(e.expectedEntries * SCALE)),
        placesPaid: Math.max(3, Math.round(e.placesPaid * SCALE)),
        prizes: e.prizes * SCALE,
        flightEntries: e.flightEntries?.map((n) => Math.max(40, Math.round(n * SCALE))),
        days: e.days?.map((d) => (d.playersLeft !== undefined && d.playersLeft > 10 ? { ...d, playersLeft: Math.max(10, Math.round(d.playersLeft * SCALE)) } : d)),
      };
const events = worldEvents(library.events.filter((e) => !ONLY || ONLY.has(e.number)).map(scaled));
const defOf = new Map(events.map((e) => [e.number, e]));
const pool = decodePool(JSON.parse(readFileSync("public/players.json", "utf8")));
const byId = new Map(pool.map((p) => [p.id, p]));
const ctx = { pool, byId };
const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const when = (ms: number) => new Date(ms).toISOString().slice(5, 16).replace("T", " ");

let w: World = newWorld(events, pool, 0, CAREER_SEED, (n) => eventSeed(CAREER_SEED, 0, n));
const ends = events.map((e) => timesOf(e, 0)?.to ?? 0);
const lastEnd = Math.max(...ends);
const HOUR = 3_600_000;

/** Each player's stints: drawn into an event (the event's time then) → out of it for good. */
const stints = new Map<number, { e: number; from: number; to: number }[]>();
const open = new Map<string, number>();
const secs = new Map<number, number>();
const finishedAt = new Map<number, number>();
const snapshotClashes: string[] = [];
const chipProblems: string[] = [];
let stretches = 0;
const started = Date.now();
let lastReport = Date.now();
let mainMs = 0;
const lastMove = new Map<number, { at: number; clock: number }>();
const dumped = new Set<number>();
let waitMs = 0;

const eventTime = (wd: World, e: EventDef) => {
  const t = wd.events[e.number]?.tour;
  const times = timesOf(e, wd.season)!;
  return t ? Math.max(times.from, seriesTimeOf(t, times)) : times.from;
};

/** Every hour: nobody has chips, or a seat booked, in two events. */
function snapshot(wd: World, clock: number) {
  const where = new Map<number, number>();
  for (const e of events) {
    const t = wd.events[e.number]?.tour;
    if (!t || isTournamentOver(t)) continue;
    const field = wd.fields[e.number] ?? [];
    const offset = t.options.tagTeam ? (t.options.tagTeam.offset ?? 0) : 0;
    const persons = new Set<number>();
    for (const p of t.players) if (p.stack > 0) persons.add(p.person);
    for (const a of t.arrivals) persons.add(a.person);
    for (const person of [...persons]) if (offset) persons.add(person + offset);
    for (const person of persons) {
      if (person === HERO) continue;
      const id = field[person - 1];
      if (!id) continue;
      const other = where.get(id);
      if (other !== undefined && other !== e.number && snapshotClashes.length < 50) snapshotClashes.push(`${when(clock)}: player ${id} in #${other} and #${e.number}`);
      where.set(id, e.number);
    }
  }
}

function chipsCheck(e: EventDef, t: Tournament) {
  const chips = t.players.reduce((s, p) => s + p.stack, 0);
  const bought = t.players.length * t.options.startingStack;
  // A bracket resets stacks every round: there the check is one stack left over at the end.
  if (!t.bracket && chips !== bought) chipProblems.push(`#${e.number}: ${chips} chips at the end, ${bought} bought in`);
  const alive = t.players.filter((p) => p.stack > 0).length;
  if (alive !== 1) chipProblems.push(`#${e.number}: ${alive} players with chips at the end`);
}

// ---------------------------------------------------------------- helpers on other cores

const WORKERS = Math.max(1, Number(arg("workers") ?? Math.max(1, cpus().length - 2)));
// Each helper registers tsx (so it can load TypeScript) and then the helper's own file.
const bootstrap = `import { register } from ${JSON.stringify(import.meta.resolve("tsx/esm/api"))}; register(); await import(${JSON.stringify(new URL("./seasonWorker.ts", import.meta.url).href)});`;
const helpers = Array.from({ length: WORKERS }, () => new Worker(new URL(`data:text/javascript,${encodeURIComponent(bootstrap)}`)));
let jobId = 0;
const waiting = new Map<number, (r: { tour: Tournament; banks: number[]; secs: number }) => void>();
for (const h of helpers) h.on("message", (m) => waiting.get(m.id)?.(m));
const idle = [...helpers];
const queue: (() => void)[] = [];
/** Plays a stretch on the next free helper. */
function play(job: { tour: Tournament; times: unknown; goal: number; init: unknown; banks: number[]; seed: number }): Promise<{ tour: Tournament; banks: number[]; secs: number }> {
  return new Promise((resolve) => {
    const go = () => {
      const h = idle.pop()!;
      const id = ++jobId;
      waiting.set(id, (r) => {
        waiting.delete(id);
        idle.push(h);
        queue.shift()?.();
        resolve(r);
      });
      h.postMessage({ id, ...job });
    };
    if (idle.length) go();
    else queue.push(go);
  });
}

// ---------------------------------------------------------------- the series, an hour at a time

const firstStart = Math.min(...events.map((e) => timesOf(e, 0)?.from ?? Infinity));
for (let clock = firstStart; clock <= lastEnd + 3 * 24 * HOUR; clock += HOUR) {
  w = { ...w, clock };
  const stalled = new Set<number>();
  for (let guard = 0; guard < 1000; guard++) {
    const batch = behindIn(events, w, clock).filter((x) => !stalled.has(x.number));
    if (!batch.length) break;
    // Draw for every event in play this round first: each draw sees the players the ones before it booked.
    const tPlan = performance.now();
    const plans = [];
    for (const e of batch) {
      const plan = planStretch(w, e, clock, CHUNK_MS, ctx);
      if (!plan) continue;
      // Who was drawn this stretch: their stint starts at the event's time now.
      const was = new Set(w.fields[e.number] ?? []);
      const now = Math.max(plan.times.from, seriesTimeOf(plan.tour, plan.times));
      for (const id of plan.world.fields[e.number] ?? []) if (id > 0 && !was.has(id)) open.set(`${id}:${e.number}`, now);
      w = { ...w, fields: plan.world.fields, busy: plan.world.busy, played: plan.world.played };
      plans.push({ e, plan, before: w.events[e.number]?.tour ? eventTime(w, e) : -1 });
    }
    mainMs += performance.now() - tPlan;
    const tWait = performance.now();
    const results = await Promise.all(plans.map(({ plan }) => play({ tour: plan.tour, times: plan.times, goal: plan.goal, init: plan.init, banks: plan.banks, seed: plan.seed })));
    waitMs += performance.now() - tWait;
    const tFin = performance.now();
    plans.forEach(({ e, before }, k) => {
      const { tour, banks, secs: took } = results[k]!;
      secs.set(e.number, (secs.get(e.number) ?? 0) + took);
      stretches++;
      const busyBefore = w.busy ?? {};
      const next = finishStretch(w, e, tour, banks);
      // Who came out this stretch: their stint ends when they're free.
      for (const id of w.fields[e.number] ?? []) {
        if (!id || busyBefore[id] !== e.number || next.busy?.[id] !== undefined) continue;
        const key = `${id}:${e.number}`;
        const from = open.get(key);
        if (from === undefined) continue;
        open.delete(key);
        const list = stints.get(id) ?? [];
        list.push({ e: e.number, from, to: next.freeAt?.[id] ?? Infinity });
        stints.set(id, list);
      }
      if (isTournamentOver(tour)) {
        chipsCheck(e, tour);
        finishedAt.set(e.number, eventTime({ ...next, events: { ...next.events, [e.number]: { ...next.events[e.number]!, tour } } }, e));
      }
      w = next;
      if ((w.events[e.number]?.tour ? eventTime(w, e) : -1) === before && !w.events[e.number]?.final) stalled.add(e.number);
    });
    mainMs += performance.now() - tFin;
  }
  snapshot(w, clock);
  // An event whose time hasn't moved in two series days while the clock ran on: keep its state, to find out why.
  for (const e of events) {
    const t = w.events[e.number]?.tour;
    if (!t || isTournamentOver(t) || dumped.has(e.number)) continue;
    const at = eventTime(w, e);
    const last = lastMove.get(e.number);
    if (!last || last.at !== at) lastMove.set(e.number, { at, clock });
    // (Not an event waiting for its next day's date: the Main Event's final table comes weeks later.)
    else if (clock - last.clock > 48 * HOUR && at < clock) {
      dumped.add(e.number);
      const file = `${OUT ?? "season"}.stuck-${e.number}.json`;
      writeFileSync(file, JSON.stringify({ clock, at, field: w.fields[e.number], tour: t }));
      console.log(`! #${e.number} hasn't moved since ${when(at)} (clock ${when(clock)}): state written to ${file}`);
    }
  }
  if (Date.now() - lastReport > 30_000) {
    lastReport = Date.now();
    const done = events.filter((e) => w.events[e.number]?.final).length;
    const running = events.filter((e) => w.events[e.number]?.tour).map((e) => `#${e.number}`);
    console.log(`[${((Date.now() - started) / 60000).toFixed(1)} min] ${when(clock)}: ${done}/${events.length} finished; running ${running.join(" ")}; ${Object.keys(w.busy ?? {}).length} players busy; main ${(mainMs / 1000).toFixed(0)} s, waiting ${(waitMs / 1000).toFixed(0)} s`);
  }
  if (events.every((e) => w.events[e.number]?.final)) break;
}

for (const h of helpers) void h.terminate();

// ---------------------------------------------------------------- checks

const unfinished = events.filter((e) => !w.events[e.number]?.final);
let stintClashes = 0;
const clashSamples: string[] = [];
let stintsTotal = 0;
for (const [id, list] of stints) {
  stintsTotal += list.length;
  const sorted = [...list].sort((a, b) => a.from - b.from);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i]!.from < sorted[i - 1]!.to) {
      stintClashes++;
      if (clashSamples.length < 10) clashSamples.push(`player ${id}: #${sorted[i - 1]!.e} until ${when(sorted[i - 1]!.to)}, #${sorted[i]!.e} from ${when(sorted[i]!.from)}`);
    }
  }
}
const bankrolls = worldBankrolls(w, byId);
const broke = [...bankrolls.values()].filter((b) => b < 0).length;

console.log(`\n=== Season ${2026}: ${events.length} events${SCALE !== 1 ? ` at scale ${SCALE}` : ""}, career seed ${CAREER_SEED} ===`);
console.log(`Played in ${((Date.now() - started) / 60000).toFixed(1)} min, ${stretches} stretches`);
console.log(`\nChecks`);
console.log(`- Every event finished: ${unfinished.length === 0 ? "yes" : `NO: ${unfinished.map((e) => `#${e.number}`).join(" ")}`}`);
for (const e of unfinished) {
  const t = w.events[e.number]?.tour;
  if (!t) {
    console.log(`  #${e.number}: never started`);
    continue;
  }
  const field = w.fields[e.number] ?? [];
  const undrawn = t.arrivals.filter((a) => a.person !== HERO && !(field[a.person - 1]! > 0)).length;
  console.log(`  #${e.number}: day ${t.day}, at ${when(eventTime(w, e))}, ${t.players.filter((p) => p.stack > 0).length} with chips, ${t.arrivals.length} arrivals waiting (${undrawn} not drawn), registration ${t.registrationOpen ? "open" : "closed"}, tables ${t.tables.filter((x) => !x.broken).map((x) => `${x.flight}:${x.clockMs}`).slice(0, 8).join(" ")}`);
}
console.log(`- Nobody in two events at once (hourly snapshots): ${snapshotClashes.length === 0 ? "yes" : `NO, ${snapshotClashes.length}: ${snapshotClashes.slice(0, 5).join("; ")}`}`);
console.log(`- Nobody's stints overlap (${stintsTotal.toLocaleString()} stints, ${stints.size.toLocaleString()} players): ${stintClashes === 0 ? "yes" : `NO, ${stintClashes}: ${clashSamples.join("; ")}`}`);
console.log(`- Chips and winners: ${chipProblems.length === 0 ? "every event ends with one player holding every chip" : `NO: ${chipProblems.slice(0, 10).join("; ")}`}`);
console.log(`- Players whose bankroll went below zero: ${broke}`);

const finals: { e: EventDef; f: FinalSummary }[] = events.filter((e) => w.events[e.number]?.final).map((e) => ({ e, f: w.events[e.number]!.final! }));
let poolProblems = 0;
console.log(`\nEvents (entries and prize pool against the sheet; the level it ended in against the real end)`);
console.log(`  #   entries (sheet)       prize pool (sheet)              paid   ended          real end   took`);
for (const { e, f } of finals) {
  const paid = (f.prizes ?? []).reduce((a, b) => a + b, 0);
  if (Math.abs(paid - f.prizePool) > 1) poolProblems++;
  console.log(
    `${String(e.number).padStart(3)}  ${String(f.entries).padStart(6)} (${String(e.expectedEntries).padStart(6)})  ${money(f.prizePool).padStart(13)} (${money(e.prizes).padStart(13)})  ${String(f.placesPaid).padStart(5)}  day ${f.day} lvl ${String(f.level).padStart(2)}   ${endLevel.get(e.number) ? `lvl ${String(endLevel.get(e.number)).padStart(2)}` : "      "}   ${(secs.get(e.number) ?? 0).toFixed(0).padStart(4)} s  ${e.name.slice(0, 44)}`,
  );
}
console.log(`- Prize pools paid out in full: ${poolProblems === 0 ? "yes" : `NO in ${poolProblems} events`}`);

// ---------------------------------------------------------------- how much each player played

const played = new Map<number, number>();
for (const { e } of finals) for (const id of w.fields[e.number] ?? []) if (id > 0) played.set(id, (played.get(id) ?? 0) + 1);
const counts = [...played.values()].sort((a, b) => b - a);
const share = (min: number) => counts.filter((c) => c >= min).length;
console.log(`\nPlayers: ${counts.length.toLocaleString()} of ${pool.length.toLocaleString()} played at least one event; ${share(5).toLocaleString()} played 5+, ${share(10)} played 10+, ${share(20)} played 20+, ${share(40)} played 40+; most: ${counts.slice(0, 5).join(", ")}`);

// ---------------------------------------------------------------- Player of the Year

const finished: PoyFinished[] = finals.map(({ e, f }) => ({ info: poyEventInfo(e), final: f, field: w.fields[e.number] ?? [] }));
const standings = poyStandings(finished);
const nameOf = (id: number) => {
  const p = byId.get(id);
  return p ? `${p.firstName} ${p.lastName} (${p.country})` : `#${id}`;
};
console.log(`\nPlayer of the Year (2026 formula, best ${POY_BEST} results, ${standings.eventsCounted} eligible events)`);
console.log(`  #   points  events cashes FTs wins  earnings      overall  player`);
standings.rows.slice(0, 25).forEach((r, i) => {
  const p = byId.get(r.id);
  console.log(`${String(i + 1).padStart(3)}  ${Math.round(r.points).toLocaleString().padStart(6)}  ${String(r.events).padStart(6)} ${String(r.cashes).padStart(6)} ${String(r.finalTables).padStart(3)} ${String(r.wins).padStart(4)}  ${money(r.earnings).padStart(12)}  ${String(p?.overall ?? "").padStart(7)}  ${nameOf(r.id)}`);
});
const at = (k: number) => Math.round(standings.rows[k - 1]?.points ?? 0);
console.log(`Points at 1st ${at(1)}, 4th ${at(4)}, 10th ${at(10)}, 25th ${at(25)}, 50th ${at(50)}, 100th ${at(100)}`);
console.log(`Real 2026 race before WSOP Paradise (WSOP Europe + Las Vegas): 1st about 3,400 (Deeb 3,410, Kihara 3,388, Foxen 3,381), 4th 2,827 (Liberto).`);
const top = finished.flatMap(({ info, final }) => (final.places ? [{ info, pts: Math.round(6 * info.buyIn ** (1 / 4.5) * Math.log(final.entries) ** 1.7), entries: final.entries }] : [])).sort((a, b) => b.pts - a.pts);
console.log(`Biggest wins on offer: ${top.slice(0, 5).map((x) => `#${x.info.number} ${x.pts} (${x.entries} entries)`).join(", ")}`);

if (OUT) {
  writeFileSync(
    OUT,
    JSON.stringify({
      careerSeed: CAREER_SEED,
      scale: SCALE,
      events: finals.map(({ e, f }) => ({ number: e.number, name: e.name, buyIn: e.buyIn, expectedEntries: e.expectedEntries, sheetPrizes: e.prizes, endLevel: endLevel.get(e.number), secs: secs.get(e.number), finishedAt: finishedAt.get(e.number), final: f, field: w.fields[e.number] })),
      stints: Object.fromEntries(stints),
    }),
  );
  console.log(`\nWrote ${OUT}`);
}

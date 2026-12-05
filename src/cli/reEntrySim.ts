/**
 * Re-entry, measured: bot-only events with pool players, played until late
 * registration closes. How many entries are re-entries, how many busted players
 * buy in again, and whether players who'd happily re-enter gamble as it closes.
 *
 * Run: npm run reentry-sim -- [events] [--big] [--no-gamble] [--max=N]
 *   --big        the 1,000-player event (slow: about 10 s an event)
 *   --no-gamble  bots aren't told when re-entry closes (for comparison)
 *   --max=N      re-entries allowed each (default 1; "inf" for unlimited)
 *   --buyin=D    the buy-in in dollars (default 1500): the field it draws and what they'll pay again
 */
import { readFileSync } from "node:fs";
import { botView } from "../bots/botInput";
import { chooseSkilledAction, reEntryChance } from "../bots/skilledBot";
import { tempoFor, thinkTime } from "../bots/thinkTime";
import { createRng } from "../engine/rng";
import { bankAfter, TIME_BANK_MS, TURN_DELAY_MS } from "../game/clock";
import { advanceTables, BIG_EVENT, LATE_REG_EVENT, newTournament, playerToAct, totalEntries, tourInfo, type Decider } from "../game/tournament";
import { drawField, toughnessForBuyIn } from "../players/field";
import { decodePool } from "../players/pool";

const EVENTS = Number(process.argv[2] ?? 100);
const BIG = process.argv.includes("--big");
const NO_GAMBLE = process.argv.includes("--no-gamble");
const maxArg = process.argv.find((a) => a.startsWith("--max="))?.split("=")[1];
const MAX = maxArg === undefined ? 1 : maxArg === "inf" ? Infinity : Number(maxArg);
const BUY_IN = Number(process.argv.find((a) => a.startsWith("--buyin="))?.split("=")[1] ?? 1500);

const pool = decodePool(JSON.parse(readFileSync("public/players.json", "utf8")));
const base = BIG ? BIG_EVENT : LATE_REG_EVENT;
const close = base.lateRegistration!.closeMs;
/** Who'd gamble: likely to re-enter at this buy-in (deep fresh stack, first bullet). */
const gambler = (p: (typeof pool)[number]) => reEntryChance(p.skills, { buyInDollars: BUY_IN, freshBigBlinds: 50, entriesUsed: 1 });

let entries = 0;
let reEntries = 0;
let bustedInTime = 0;
let cameBack = 0;
let gamblerCount = 0;
// Busts by 20-minute window before the close, for likely gamblers and the rest, with the player-minutes at risk.
const windows = Math.ceil(close / (20 * 60_000));
const busts = { gamblers: new Array<number>(windows).fill(0), others: new Array<number>(windows).fill(0) };
const started = Date.now();

for (let e = 0; e < EVENTS; e++) {
  const seed = 7000 + e;
  const rng = createRng(seed);
  // The field this buy-in draws: toughness and who can afford it.
  const people = drawField(pool, totalEntries({ ...base, seed }), seed, toughnessForBuyIn(BUY_IN), BUY_IN);
  const banks: number[] = [];
  const decide: Decider = (t, tableId, legal) => {
    const id = playerToAct(t, tableId)!;
    const table = t.tables[tableId]!;
    const p = people[t.players[id]!.person]!;
    const info = tourInfo(t, id);
    const bank = banks[id] ?? TIME_BANK_MS;
    const action = chooseSkilledAction(botView(table.hand!, legal.seat), legal, p.skills, rng, {
      equityTrials: BIG ? 12 : 30,
      tournament: NO_GAMBLE ? { ...info, reEntryLeftMs: undefined } : info,
    });
    const ms = thinkTime({ betting: table.hand!.betting, legal, action, tempo: tempoFor(p.id), bankLeft: bank, delay: TURN_DELAY_MS, rng, game: table.hand!.config.game });
    banks[id] = bankAfter(bank, ms);
    return { action, ms };
  };
  let t = newTournament({
    ...base,
    seed,
    heroId: null,
    names: people.map((p) => `${p.firstName} ${p.lastName}`),
    buyInDollars: BUY_IN,
    reEntry: { ...base.reEntry!, maxReEntries: MAX, skills: people.map((p) => p.skills) },
  });
  t = advanceTables(t, decide, close + 1, null, true);
  gamblerCount += t.players.filter((p) => p.entry === 1 && gambler(people[p.person]!) >= 0.6).length;
  entries += t.players.length;
  reEntries += t.players.filter((p) => p.entry > 1).length;
  for (const ev of t.events) {
    if (ev.type !== "bust" || ev.clockMs >= close) continue;
    const who = t.players[ev.player]!;
    bustedInTime++;
    if (t.players.some((p) => p.person === who.person && p.entry === who.entry + 1)) cameBack++;
    const w = Math.min(windows - 1, Math.floor((close - ev.clockMs) / (20 * 60_000)));
    (gambler(people[who.person]!) >= 0.6 ? busts.gamblers : busts.others)[windows - 1 - w]!++;
  }
}

const pct = (a: number, b: number) => `${((a / Math.max(1, b)) * 100).toFixed(1)}%`;
console.log(`${EVENTS} ${BIG ? "big" : "standard"} events to the close of registration, ${MAX === Infinity ? "unlimited" : MAX} re-entr${MAX === 1 ? "y" : "ies"} each, gambling ${NO_GAMBLE ? "OFF" : "on"} (${((Date.now() - started) / 1000).toFixed(0)}s)`);
console.log(`Entries: ${entries} (${(entries / EVENTS).toFixed(1)} an event), of which re-entries ${reEntries} = ${pct(reEntries, entries)}`);
console.log(`Busted before the close: ${bustedInTime}; bought in again: ${cameBack} = ${pct(cameBack, bustedInTime)}`);
console.log(`Fields drawn for $${BUY_IN.toLocaleString("en-US")}: likely gamblers (re-entry chance at least 60% with a deep fresh stack) are ${pct(gamblerCount, entries - reEntries)} of first entries`);
const label = (i: number) => `${(i * 20).toString().padStart(3)}-${(i + 1) * 20} min`;
console.log("Busts by 20 minutes of registration:   likely gamblers   others");
for (let i = 0; i < windows; i++) console.log(`  ${label(i)}                       ${String(busts.gamblers[i]).padStart(6)}        ${String(busts.others[i]).padStart(6)}`);

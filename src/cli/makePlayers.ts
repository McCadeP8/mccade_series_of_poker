/**
 * Generate the frozen player pool and save it to public/players.json, then
 * print a summary of the field. Re-running overwrites the pool, which changes
 * every player: only do it on purpose.
 *
 * Run: npm run make-players -- [count] [seed] [--dry]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { SKILL_NAMES } from "../bots/botInput";
import { createRng } from "../engine/rng";
import { createPlayers, STYLES, type Player } from "../players/createPlayer";
import { encodePool, POOL_SEED, POOL_SIZE } from "../players/pool";

const count = Number(process.argv[2] ?? POOL_SIZE);
const seed = Number(process.argv[3] ?? POOL_SEED);
const dry = process.argv.includes("--dry");

const players = createPlayers(count, createRng(seed));

const pct = (n: number) => `${((n / players.length) * 100).toFixed(1)}%`;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

export function summary(ps: readonly Player[]): string {
  const lines: string[] = [];
  const buckets = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const p of ps) buckets[Math.min(9, Math.floor(p.overall / 10))]!++;
  lines.push("Overall:");
  buckets.forEach((n, i) => lines.push(`  ${String(i * 10).padStart(2)}-${i * 10 + 9}  ${"#".repeat(Math.round((n / ps.length) * 150)).padEnd(40)} ${pct(n)}`));
  lines.push("Styles:");
  for (const s of STYLES) {
    const of = ps.filter((p) => p.style === s);
    lines.push(`  ${s.padEnd(18)} ${pct(of.length).padStart(6)}   average overall ${mean(of.map((p) => p.overall)).toFixed(0)}`);
  }
  const countries = new Map<string, number>();
  for (const p of ps) countries.set(p.country, (countries.get(p.country) ?? 0) + 1);
  lines.push("Countries: " + [...countries].sort((a, b) => b[1] - a[1]).map(([c, n]) => `${c} ${pct(n)}`).join(", "));
  lines.push("Skill averages: " + SKILL_NAMES.map((s) => `${s} ${mean(ps.map((p) => p.skills[s])).toFixed(0)}`).join(", "));
  const names = new Set(ps.map((p) => `${p.firstName} ${p.lastName}|${p.country}`));
  lines.push(`Women: ${pct(ps.filter((p) => p.gender === "woman").length)}`);
  lines.push(`Unique names: ${names.size} of ${ps.length}`);
  return lines.join("\n");
}

console.log(summary(players));
console.log("\nSample:");
for (const p of players.slice(0, 12)) {
  console.log(`  #${p.id} ${`${p.firstName} ${p.lastName}`.padEnd(24)} ${p.country.padEnd(15)} ${p.style.padEnd(17)} overall ${p.overall}`);
}
if (!dry) {
  mkdirSync("public", { recursive: true });
  const json = JSON.stringify(encodePool(players, seed));
  writeFileSync("public/players.json", json);
  console.log(`\nSaved ${players.length} players to public/players.json (${(json.length / 1e6).toFixed(1)} MB)`);
}

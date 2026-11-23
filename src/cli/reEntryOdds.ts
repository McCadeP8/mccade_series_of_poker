/**
 * Re-entry odds by buy-in: for each buy-in, the field that event would draw
 * (field toughness from the buy-in, step 12b) and the average chance a busted
 * player buys in again, by how deep a fresh stack is and which bullet it'd be.
 * No poker is played: this is the decision model on its own (`reEntryChance`).
 *
 * Run: npm run reentry-odds
 */
import { readFileSync } from "node:fs";
import { reEntryChance } from "../bots/skilledBot";
import { drawField, toughnessForBuyIn } from "../players/field";
import { decodePool } from "../players/pool";

const pool = decodePool(JSON.parse(readFileSync("public/players.json", "utf8")));
const BUY_INS = [400, 600, 1000, 1500, 3000, 5000, 10_000, 25_000, 50_000, 100_000, 250_000];
const pct = (x: number) => `${(x * 100).toFixed(0)}%`.padStart(5);

console.log("Chance a busted player re-enters, averaged over the field each buy-in draws");
console.log("Buy-in      field avg overall / bankroll share   100 BB   40 BB   20 BB   10 BB   3rd bullet (40 BB)   never (<10%)   nearly always (>80%)");
for (const buyIn of BUY_INS) {
  const field = drawField(pool, 4000, 99, toughnessForBuyIn(buyIn), buyIn);
  const at = (freshBigBlinds: number, entriesUsed = 1) =>
    field.reduce((sum, p) => sum + reEntryChance(p.skills, { buyInDollars: buyIn, freshBigBlinds, entriesUsed }), 0) / field.length;
  const chances = field.map((p) => reEntryChance(p.skills, { buyInDollars: buyIn, freshBigBlinds: 40, entriesUsed: 1 }));
  const bankroll = field.reduce((s, p) => s + p.skills.bankrollShare, 0) / field.length;
  const overall = field.reduce((s, p) => s + p.overall, 0) / field.length;
  console.log(
    `$${buyIn.toLocaleString("en-US").padEnd(10)} ${overall.toFixed(0).padStart(8)} / ${bankroll.toFixed(0).padStart(2)}           ${pct(at(100))}   ${pct(at(40))}  ${pct(at(20))}  ${pct(at(10))}        ${pct(at(40, 2))}               ${pct(chances.filter((c) => c < 0.1).length / chances.length)}          ${pct(chances.filter((c) => c > 0.8).length / chances.length)}`,
  );
}

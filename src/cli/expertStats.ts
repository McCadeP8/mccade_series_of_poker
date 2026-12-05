/** Who holds the expert badges: how many, by overall band and bankroll. Run: npx tsx src/cli/expertStats.ts */
import { readFileSync } from "node:fs";
import { expertiseOf } from "../players/expertise";
import { decodePool } from "../players/pool";
const pool = decodePool(JSON.parse(readFileSync("public/players.json", "utf8")));
const ex = pool.map((p) => ({ p, e: expertiseOf(p) }));
const share = (f: (x: (typeof ex)[number]) => boolean, of = ex) => `${((of.filter(f).length / Math.max(1, of.length)) * 100).toFixed(1)}%`;
console.log(
  `Hold'em experts ${share((x) => x.e.holdem)} (${ex.filter((x) => x.e.holdem).length}), Omaha ${share((x) => x.e.omaha)} (${ex.filter((x) => x.e.omaha).length}), ` +
    `Omaha Hi-Lo ${share((x) => x.e.omahaHiLo)} (${ex.filter((x) => x.e.omahaHiLo).length}); both Omahas ${share((x) => x.e.omaha && x.e.omahaHiLo)}, Hold'em and an Omaha ${share((x) => x.e.holdem && (x.e.omaha || x.e.omahaHiLo))}`,
);
for (const [lo, hi] of [[0, 30], [30, 45], [45, 60], [60, 75], [75, 85], [85, 100]]) {
  const band = ex.filter((x) => x.p.overall >= lo! && x.p.overall < hi!);
  const rich = band.filter((x) => x.p.skills.bankrollShare < 30);
  console.log(`  overall ${lo}-${hi}: ${band.length} players, Hold'em ${share((x) => x.e.holdem, band)}, Omaha ${share((x) => x.e.omaha, band)}, Hi-Lo ${share((x) => x.e.omahaHiLo, band)}; deep bankroll: Hold'em ${share((x) => x.e.holdem, rich)}, Omaha ${share((x) => x.e.omaha, rich)}, Hi-Lo ${share((x) => x.e.omahaHiLo, rich)}`);
}
const plain = (x: (typeof ex)[number]) => !x.e.omaha && !x.e.omahaHiLo;
const feel = ex.filter(plain).map((x) => x.e.omahaFeel);
console.log(`Omaha feel (no Omaha badge): mean ${(feel.reduce((a, b) => a + b, 0) / feel.length).toFixed(2)}, below -0.5 ${share((x) => plain(x) && x.e.omahaFeel < -0.5)}, above 0.5 ${share((x) => plain(x) && x.e.omahaFeel > 0.5)}`);
const anyStud = (x: (typeof ex)[number]) => x.e.stud || x.e.studHiLo || x.e.razz;
console.log(
  `Stud experts ${share((x) => x.e.stud)}, Stud Hi-Lo ${share((x) => x.e.studHiLo)}, Razz ${share((x) => x.e.razz)}; any Stud ${share(anyStud)}, two or more ${share((x) => [x.e.stud, x.e.studHiLo, x.e.razz].filter(Boolean).length >= 2)}; ` +
    `average overall: Stud experts ${(ex.filter(anyStud).reduce((a, x) => a + x.p.overall, 0) / Math.max(1, ex.filter(anyStud).length)).toFixed(1)}, pool ${(ex.reduce((a, x) => a + x.p.overall, 0) / ex.length).toFixed(1)}`,
);

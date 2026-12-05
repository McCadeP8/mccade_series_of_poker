import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { entryWeight, expertiseOf, isExpertIn, playSkills } from "./expertise";
import { drawField, toughnessForBuyIn } from "./field";
import { decodePool } from "./pool";

const pool = decodePool(JSON.parse(readFileSync("public/players.json", "utf8")));

describe("expert badges", () => {
  it("go to about 5% of the pool for Hold'em, 3.5% for Omaha and 2.5% for Omaha Hi-Lo, mostly strong, well-off players", () => {
    const holdem = pool.filter((p) => expertiseOf(p).holdem);
    const omaha = pool.filter((p) => expertiseOf(p).omaha);
    const hiLo = pool.filter((p) => expertiseOf(p).omahaHiLo);
    expect(hiLo.length / pool.length).toBeGreaterThan(0.018);
    expect(hiLo.length / pool.length).toBeLessThan(0.03);
    // Many Hi-Lo experts know high-only Omaha too.
    expect(hiLo.filter((p) => expertiseOf(p).omaha).length / hiLo.length).toBeGreaterThan(0.3);
    expect(holdem.length / pool.length).toBeGreaterThan(0.04);
    expect(holdem.length / pool.length).toBeLessThan(0.06);
    expect(omaha.length / pool.length).toBeGreaterThan(0.03);
    expect(omaha.length / pool.length).toBeLessThan(0.045);
    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(avg(omaha.map((p) => p.overall))).toBeGreaterThan(avg(pool.map((p) => p.overall)) + 15);
    expect(avg(holdem.map((p) => p.skills.bankrollShare))).toBeLessThan(avg(pool.map((p) => p.skills.bankrollShare)));
  });

  it("are the same every time for the same player, a fresh copy included", () => {
    const p = pool[123]!;
    expect(expertiseOf({ ...p })).toEqual(expertiseOf(p));
  });

  it("sharpen an expert's thinking skills in their game only, never their style", () => {
    const expert = pool.find((p) => expertiseOf(p).omahaHiLo && !expertiseOf(p).omaha && !expertiseOf(p).holdem && p.skills.accuracy < 60)!;
    const omaha = playSkills(expert, "omaha8");
    // The Hi-Lo badge counts in Big O too, not in Pot-Limit Omaha (where only their strong Omaha feel helps).
    expect(playSkills(expert, "bigO")).toEqual(omaha);
    expect(playSkills(expert, "omaha").accuracy).toBeLessThan(omaha.accuracy);
    expect(playSkills(expert, "omaha").accuracy).toBeGreaterThan(expert.skills.accuracy);
    expect(omaha.accuracy).toBeGreaterThan(expert.skills.accuracy);
    expect(omaha.tilt).toBeLessThanOrEqual(expert.skills.tilt);
    // Style moves toward sound play but stays the player's own: Accuracy and the other thinking skills are not style.
    expect(Math.abs(omaha.handsPlayed - expert.skills.handsPlayed)).toBeLessThan(Math.abs(50 - expert.skills.handsPlayed) + 20);
    expect(playSkills(expert, "holdem")).toBe(expert.skills);
  });

  it("give everyone else an Omaha game of their own (Omaha feel moves Accuracy)", () => {
    const others = pool.filter((p) => !expertiseOf(p).omaha && !expertiseOf(p).omahaHiLo).slice(0, 400);
    const moved = others.filter((p) => playSkills(p, "omaha").accuracy !== p.skills.accuracy);
    expect(moved.length).toBeGreaterThan(300);
    const lost = others.find((p) => expertiseOf(p).omahaFeel < -0.6)!;
    expect(playSkills(lost, "omaha").accuracy).toBeLessThan(lost.skills.accuracy);
  });

  it("draw Omaha experts to Omaha events and keep Hold'em experts away", () => {
    const share = (game: "holdem" | "omaha", pick: (p: (typeof pool)[number]) => boolean) => {
      const field = drawField(pool, 2000, 7, toughnessForBuyIn(1500), 1500, game);
      return field.filter(pick).length / field.length;
    };
    const omahaIn = (p: (typeof pool)[number]) => isExpertIn(p, "omaha");
    const holdemIn = (p: (typeof pool)[number]) => isExpertIn(p, "holdem") && !isExpertIn(p, "omaha");
    expect(share("omaha", omahaIn)).toBeGreaterThan(share("holdem", omahaIn) * 1.4);
    const hiLoOnly = (p: (typeof pool)[number]) => expertiseOf(p).omahaHiLo && !expertiseOf(p).omaha;
    const hiLoField = drawField(pool, 2000, 7, toughnessForBuyIn(1500), 1500, "omaha8");
    const ploField = drawField(pool, 2000, 7, toughnessForBuyIn(1500), 1500, "omaha");
    expect(hiLoField.filter(hiLoOnly).length).toBeGreaterThan(ploField.filter(hiLoOnly).length);
    expect(share("omaha", holdemIn)).toBeLessThan(share("holdem", holdemIn));
    expect(entryWeight(pool.find(omahaIn)!, "omaha")).toBeGreaterThan(1);
  });
});

describe("Stud badges", () => {
  it("go to about 2% each for Stud, Stud Hi-Lo and Razz, often to the same players, and draw them to their events", () => {
    for (const k of ["stud", "studHiLo", "razz"] as const) {
      const share = pool.filter((p) => expertiseOf(p)[k]).length / pool.length;
      expect(share).toBeGreaterThan(0.012);
      expect(share).toBeLessThan(0.03);
    }
    const razz = pool.filter((p) => expertiseOf(p).razz);
    expect(razz.filter((p) => expertiseOf(p).stud || expertiseOf(p).studHiLo).length / razz.length).toBeGreaterThan(0.3);
    const expert = pool.find((p) => expertiseOf(p).razz && !expertiseOf(p).stud)!;
    expect(isExpertIn(expert, "razz")).toBe(true);
    expect(isExpertIn(expert, "stud")).toBe(false);
    expect(entryWeight(expert, "razz")).toBeGreaterThan(entryWeight(expert, "stud"));
    expect(playSkills(expert, "razz").accuracy).toBeGreaterThan(expert.skills.accuracy);
    // Everyone else brings a Stud feel of their own.
    const others = pool.filter((p) => !expertiseOf(p).stud && !expertiseOf(p).studHiLo && !expertiseOf(p).razz).slice(0, 300);
    expect(others.filter((p) => playSkills(p, "stud").accuracy !== p.skills.accuracy).length).toBeGreaterThan(200);
  });
});

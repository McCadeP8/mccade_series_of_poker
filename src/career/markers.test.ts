import { describe, expect, it } from "vitest";
import { demoPlayers, makeDemoRows } from "./demoHands";
import { baseName, leaksAndStrengths, MARKERS, markerReport, rateOf, tallyPlayers } from "./markers";

const opponents = demoPlayers(5, 60);
const rating = new Map(opponents.map((p) => [`${p.firstName} ${p.lastName}`, p.overall]));
const ratingOf = (name: string) => rating.get(name);
const holdem = makeDemoRows("holdem", 400, 5, opponents);
const stud = makeDemoRows("stud", 250, 6, opponents);
const triple = makeDemoRows("triple27", 200, 7, opponents);

describe("tallies", () => {
  it("counts a chance at playing every hand for every player dealt in", () => {
    const { hero, heroHands, opponents: opp } = tallyPlayers(holdem, "holdem", ratingOf);
    expect(heroHands).toBe(holdem.length);
    expect(hero.vpip!.chances).toBe(holdem.length);
    const seats = holdem.reduce((t, r) => t + r.log!.players.length, 0);
    expect(opp.reduce((t, o) => t + o.tallies.vpip!.chances, 0) + hero.vpip!.chances).toBe(seats);
  });
  it("never counts more successes than chances, and raising is part of playing", () => {
    const { hero, opponents: opp } = tallyPlayers(stud, "stud", ratingOf);
    for (const t of [hero, ...opp.map((o) => o.tallies)]) {
      for (const m of MARKERS.filter((x) => !x.average)) expect(t[m.id]!.hits).toBeLessThanOrEqual(t[m.id]!.chances);
      expect(t.raise1!.hits).toBeLessThanOrEqual(t.vpip!.hits);
    }
  });
  it("counts the draw only in draw games, and averages the cards drawn", () => {
    const { hero } = tallyPlayers(triple, "triple27", ratingOf);
    expect(hero.pat!.chances).toBeGreaterThan(0);
    expect(hero.drawn!.hits / hero.drawn!.chances).toBeGreaterThan(0);
    expect(hero.drawn!.hits / hero.drawn!.chances).toBeLessThanOrEqual(5);
    expect(tallyPlayers(holdem, "holdem", ratingOf).hero.pat!.chances).toBe(0);
  });
  it("tells two players of the same name apart only by the number it drops", () => {
    expect(baseName("Ana Ruiz #2")).toBe("Ana Ruiz");
    expect(baseName("Ana Ruiz")).toBe("Ana Ruiz");
  });
});

describe("rates", () => {
  it("gives a Wilson interval around the share", () => {
    const r = rateOf({ hits: 30, chances: 100 })!;
    expect(r.value).toBeCloseTo(0.3);
    expect(r.low).toBeGreaterThan(0.21);
    expect(r.high).toBeLessThan(0.4);
    expect(rateOf({ hits: 0, chances: 0 })).toBeNull();
  });
});

describe("the report", () => {
  it("splits rated opponents into strong and weak, and keeps only the markers that apply", () => {
    const r = markerReport(stud, "stud", ratingOf);
    expect(r.rated).toBe(r.opponents);
    expect(r.strongPlayers).toBeGreaterThan(0);
    expect(r.weakPlayers).toBeGreaterThan(0);
    expect(r.strongCut!).toBeGreaterThan(r.weakCut!);
    const ids = r.results.map((x) => x.def.id);
    expect(ids).toContain("deadPlay");
    expect(ids).not.toContain("steal");
    expect(ids).not.toContain("pat");
  });
  it("places you between strong (0) and weak (1) only where they clearly differ", () => {
    const r = markerReport(holdem, "holdem", ratingOf);
    for (const x of r.results) {
      if (x.position !== null) {
        expect(x.separates).toBe(true);
        expect(x.position).toBeCloseTo((x.you!.value - x.strong!.value) / (x.weak!.value - x.strong!.value));
      }
    }
    const { leaks, overshoots } = leaksAndStrengths(r);
    for (const l of leaks) expect(l.position!).toBeGreaterThanOrEqual(0.5);
    for (const o of overshoots) expect(o.position!).toBeLessThanOrEqual(-0.75);
  });
  it("finds weaker players playing more hands", () => {
    const r = markerReport(holdem, "holdem", ratingOf);
    const vpip = r.results.find((x) => x.def.id === "vpip")!;
    expect(vpip.weak!.value).toBeGreaterThan(vpip.strong!.value);
  });
  it("says nothing about strong and weak with no ratings", () => {
    const r = markerReport(holdem, "holdem", () => undefined);
    expect(r.rated).toBe(0);
    expect(r.results.every((x) => x.strong === null && x.position === null)).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { SKILL_NAMES } from "../bots/botInput";
import { rankCorrelation } from "../bots/skillStats";
import { createRng } from "../engine/rng";
import { createPlayer, createPlayers, overallOf } from "./createPlayer";
import { decodePool, encodePool, rerankOverall } from "./pool";

const players = createPlayers(5000, createRng(1));
const pick = (name: (typeof SKILL_NAMES)[number]) => players.map((p) => p.skills[name]);

describe("createPlayer", () => {
  it("is repeatable from a seed", () => {
    expect(createPlayer(1, createRng(42))).toEqual(createPlayer(1, createRng(42)));
    expect(createPlayer(1, createRng(42))).not.toEqual(createPlayer(1, createRng(43)));
  });

  it("gives every player a name, a country and 22 skills from 1 to 99", () => {
    for (const p of players) {
      expect(p.firstName.length).toBeGreaterThan(0);
      expect(p.lastName.length).toBeGreaterThan(0);
      expect(p.country.length).toBeGreaterThan(0);
      for (const name of SKILL_NAMES) {
        expect(p.skills[name]).toBeGreaterThanOrEqual(1);
        expect(p.skills[name]).toBeLessThanOrEqual(99);
      }
      expect(p.overall).toBe(overallOf(p.skills));
    }
  });

  it("makes more weak players than strong ones", () => {
    const weak = players.filter((p) => p.overall < 40).length;
    const strong = players.filter((p) => p.overall >= 70).length;
    expect(weak).toBeGreaterThan(strong * 3);
    expect(strong).toBeGreaterThan(players.length * 0.04); // but a real top tier exists
  });

  it("links skills that belong together", () => {
    expect(rankCorrelation(pick("accuracy"), pick("positionAwareness"))).toBeGreaterThan(0.5);
    expect(rankCorrelation(pick("accuracy"), pick("tilt"))).toBeLessThan(-0.4);
    expect(rankCorrelation(pick("handsPlayed"), pick("blindDefense"))).toBeGreaterThan(0.4);
    expect(rankCorrelation(pick("aggression"), pick("bluff"))).toBeGreaterThan(0.4);
    // But not lock-step: plenty of players buck each link.
    expect(rankCorrelation(pick("accuracy"), pick("positionAwareness"))).toBeLessThan(0.95);
  });

  it("makes every player different", () => {
    const profiles = new Set(players.map((p) => SKILL_NAMES.map((s) => p.skills[s]).join(",")));
    expect(profiles.size).toBe(players.length);
    const names = new Set(players.map((p) => `${p.firstName} ${p.lastName}|${p.country}`));
    expect(names.size).toBe(players.length);
  });

  it("records gender and gives each player their own colours", () => {
    const women = players.filter((p) => p.gender === "woman").length / players.length;
    expect(women).toBeGreaterThan(0.03);
    expect(women).toBeLessThan(0.12);
    for (const p of players.slice(0, 500)) {
      expect(p.colors.main).toMatch(/^#[0-9a-f]{6}$/);
      expect(p.colors.accent).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(new Set(players.map((p) => p.colors.main + p.colors.accent)).size).toBeGreaterThan(players.length * 0.99);
  });

  it("survives saving and loading", () => {
    const some = players.slice(0, 200);
    // Loading re-ranks Overall by real strength (same spread of numbers); everything else comes back as saved.
    const loaded = decodePool(JSON.parse(JSON.stringify(encodePool(some))));
    expect(loaded).toEqual(rerankOverall(some));
    expect(loaded.map((p) => p.overall).sort((a, b) => a - b)).toEqual(some.map((p) => p.overall).sort((a, b) => a - b));
  });
});

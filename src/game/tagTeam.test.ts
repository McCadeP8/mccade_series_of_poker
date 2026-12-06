import { describe, expect, it } from "vitest";
import { dealtTo, manualPlan, newTeamSeat, pairUp, partnerChoices, playedBlinds, tagged, tagNow, teamPlan, type TagContext, type TagPlan } from "./tagTeam";

const HOUR = 3_600_000;
const MIN = 60_000;
const ctx = (over: Partial<TagContext> = {}): TagContext => ({
  clockMs: 0,
  dayStartMs: 0,
  closeMs: 8 * HOUR,
  levelMs: HOUR,
  stackBb: 50,
  blindsJustPassed: false,
  bigMoment: false,
  dayLeftMs: 10 * HOUR,
  ...over,
});
const shifts: TagPlan = { kind: "shifts", stintMs: [HOUR, HOUR], afterBlinds: true };
/** A seat where both teammates have played their round of blinds. */
const bothPlayed = () => {
  let s = newTeamSeat(0);
  s = dealtTo(s, true, false);
  s = dealtTo(s, false, true);
  s = tagged(s, 0, "fatigue");
  s = dealtTo(s, true, false);
  s = dealtTo(s, false, true);
  return tagged(s, 0, "fatigue");
};

describe("tag team rules", () => {
  it("counts a round of blinds as a small and a big blind (or two bigs)", () => {
    let s = newTeamSeat(0);
    expect(playedBlinds(s, 0)).toBe(false);
    s = dealtTo(s, false, true);
    expect(playedBlinds(s, 0)).toBe(false);
    s = dealtTo(s, true, false);
    expect(playedBlinds(s, 0)).toBe(true);
    expect(playedBlinds(s, 1)).toBe(false);
  });

  it("keeps a player who still owes blinds in the seat", () => {
    const s = newTeamSeat(0);
    expect(tagNow(shifts, s, ctx({ clockMs: 3 * HOUR, blindsJustPassed: true }))).toBeNull();
  });

  it("sends the other teammate in to play blinds before registration closes", () => {
    let s = newTeamSeat(0);
    s = dealtTo(s, true, false);
    s = dealtTo(s, false, true);
    expect(tagNow(shifts, s, ctx({ clockMs: 8 * HOUR - 20 * MIN }))).toBe("blinds");
  });

  it("tags at the end of a stint, after the blinds when the team waits for them", () => {
    const s = bothPlayed();
    expect(tagNow(shifts, s, ctx({ clockMs: 30 * MIN }))).toBeNull();
    expect(tagNow(shifts, s, ctx({ clockMs: 70 * MIN }))).toBeNull();
    expect(tagNow(shifts, s, ctx({ clockMs: 70 * MIN, blindsJustPassed: true }))).toBe("fatigue");
    expect(tagNow(shifts, s, ctx({ clockMs: 90 * MIN }))).toBe("fatigue");
  });

  it("puts the short-stack specialist in when the stack gets short", () => {
    const plan: TagPlan = { kind: "specialist", stintMs: [HOUR, HOUR], afterBlinds: false, shortMember: 1, shortBb: 18 };
    const s = bothPlayed();
    expect(s.playing).toBe(0);
    expect(tagNow(plan, s, ctx({ clockMs: 9 * HOUR, closeMs: 0, stackBb: 12 }))).toBe("short");
    expect(tagNow(plan, s, ctx({ clockMs: 9 * HOUR, closeMs: 0, stackBb: 30 }))).toBeNull();
  });

  it("brings the closer in for big moments", () => {
    const plan: TagPlan = { ...shifts, closer: 1 };
    expect(tagNow(plan, bothPlayed(), ctx({ clockMs: 9 * HOUR, closeMs: 0, bigMoment: true }))).toBe("closer");
  });

  it("makes no swaps in the last minutes of a day", () => {
    expect(tagNow(shifts, bothPlayed(), ctx({ clockMs: 3 * HOUR, closeMs: 0, dayLeftMs: 5 * MIN }))).toBeNull();
  });

  it("answers a request at the next hand", () => {
    const s = { ...bothPlayed(), request: true };
    expect(tagNow(shifts, s, ctx({ clockMs: 5 * MIN }))).toBe("request");
  });

  it("never tags you out on its own: your partner hands the seat back after their stint", () => {
    const plan = manualPlan(3, { overall: 70, shovePoint: 12, tilt: 0.3 });
    let s = bothPlayed();
    expect(tagNow(plan, s, ctx({ clockMs: 20 * HOUR, closeMs: 0 }))).toBeNull();
    s = tagged(s, HOUR, "request");
    expect(s.playing).toBe(1);
    expect(tagNow(plan, s, ctx({ clockMs: HOUR + 2 * HOUR, closeMs: 0, blindsJustPassed: true }))).toBe("fatigue");
  });

  it("gives every team a plan with sensible stints", () => {
    for (let p = 0; p < 200; p++) {
      const plan = teamPlan(1, p, { overall: 40 + (p % 50), shovePoint: 10, tilt: 0.2 }, { overall: 60, shovePoint: 14, tilt: 0.4 });
      expect(plan.stintMs.every((ms) => ms >= 20 * MIN && ms <= 6 * HOUR)).toBe(true);
    }
  });
});

describe("pairing", () => {
  const people = (n: number, country: (i: number) => string) => Array.from({ length: n }, (_, i) => ({ id: i, country: country(i), overall: 30 + ((i * 37) % 60) }));

  it("gives every captain a different partner", () => {
    const caps = people(100, (i) => (i % 3 ? "United States" : "Brazil"));
    const others = people(100, (i) => (i % 2 ? "United States" : "Brazil")).map((p) => ({ ...p, id: p.id + 1000 }));
    const picks = pairUp(caps, others, 5);
    expect(new Set(picks).size).toBe(100);
    expect(picks.every((i) => i >= 0 && i < 100)).toBe(true);
  });

  it("pairs many teams from the same country", () => {
    const caps = people(200, (i) => ["United States", "Brazil", "Japan", "France"][i % 4]!);
    const others = people(200, (i) => ["United States", "Brazil", "Japan", "France"][(i * 7) % 4]!).map((p) => ({ ...p, id: p.id + 1000 }));
    const picks = pairUp(caps, others, 9);
    const same = picks.filter((j, i) => others[j]!.country === caps[i]!.country).length;
    expect(same / 200).toBeGreaterThan(0.4);
  });

  it("suggests partners from your country first, without repeats", () => {
    const pool = people(300, (i) => (i % 5 === 0 ? "Ireland" : "United States"));
    const groups = partnerChoices(pool, "Ireland", 2);
    expect(groups[0]!.label).toBe("From your country");
    expect(groups[0]!.ids.every((id) => pool[id]!.country === "Ireland")).toBe(true);
    const all = groups.flatMap((g) => g.ids);
    expect(new Set(all).size).toBe(all.length);
  });
});

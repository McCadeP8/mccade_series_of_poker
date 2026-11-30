import { describe, expect, it } from "vitest";
import { createRng } from "../engine/rng";
import type { HandLog } from "../engine/handLog";
import { EIGHTEEN_PLAYER, handLogSink, newTournament, playOut, type Decider } from "../game/tournament";
import { chooseRandomAction } from "../bots/randomBot";
import { highlightsFrom, timelineOf } from "./review";

const names = Array.from({ length: 40 }, (_, i) => `P${i}`);
const random = (seed: number): Decider => {
  const rng = createRng(seed);
  return (_t, _table, legal) => ({ action: chooseRandomAction(legal, rng), ms: 4000 });
};

describe("event review", () => {
  const logs: HandLog[] = [];
  handLogSink.current = (log) => logs.push(log);
  const t = playOut(newTournament({ ...EIGHTEEN_PLAYER, seed: 7, names, heroId: null }), random(7));
  handLogSink.current = null;

  it("reads the timeline from the tournament: everyone entered at the start, the field shrinks to one", () => {
    const tl = timelineOf(t);
    expect(tl.entriesByLevel[0]!.first).toBe(18);
    expect(tl.entriesByLevel.reduce((s, l) => s + l.first + l.reEntries, 0)).toBe(18);
    expect(tl.reEntries).toBe(0);
    expect(tl.points[0]!.playersLeft).toBeLessThanOrEqual(18);
    for (let i = 1; i < tl.points.length; i++) expect(tl.points[i]!.playersLeft).toBeLessThanOrEqual(tl.points[i - 1]!.playersLeft);
    // The average stack is the chips in play over the players left.
    const p = tl.points[tl.points.length - 1]!;
    expect(p.averageStack).toBeCloseTo((18 * EIGHTEEN_PLAYER.startingStack) / p.playersLeft);
    expect(tl.hands).toBe(t.handsDealt);
  });

  it("picks the biggest pots and keeps only a few", () => {
    const h = highlightsFrom(logs, undefined, createRng(1));
    expect(h.biggestPots.length).toBeGreaterThan(0);
    expect(h.biggestPots.length).toBeLessThanOrEqual(5);
    for (let i = 1; i < h.biggestPots.length; i++) expect(h.biggestPots[i]!.score).toBeLessThanOrEqual(h.biggestPots[i - 1]!.score);
    // Merging more hands in never loses a bigger pot.
    const again = highlightsFrom(logs.slice(0, 10), h, createRng(2));
    expect(again.biggestPots[0]!.score).toBe(h.biggestPots[0]!.score);
    // A bad beat's loser was a big favourite when the money went in.
    for (const b of h.badBeats) expect(b.players.some((p) => !p.won && (p.equity ?? 0) >= 0.7)).toBe(true);
  });
});

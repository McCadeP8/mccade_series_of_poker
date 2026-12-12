import { describe, expect, it } from "vitest";
import { pointsFor, poyMultiplier, poyPoints, poyStandings, sharedPlaces, POY_BEST, type PoyEventInfo, type PoyFinished } from "./poy";
import { bestPlaces, HERO, type FinalSummary } from "./world";

const info = (number: number, buyIn = 1500, over: Partial<PoyEventInfo> = {}): PoyEventInfo => ({ number, name: `#${number}`, buyIn, finalTable: 9, bracket: false, ...over });

/** A finished event: `places` by person (0 = you), prizes for the places paid. */
function finished(number: number, places: number[], field: number[], o: { buyIn?: number; paid?: number; entries?: number } = {}): PoyFinished {
  const entries = o.entries ?? Math.max(...places);
  const paid = o.paid ?? Math.max(1, Math.floor(entries * 0.15));
  const final: FinalSummary = {
    kind: "final",
    entries,
    prizePool: 0,
    placesPaid: paid,
    winner: "",
    firstPrize: 0,
    winningHand: null,
    day: 1,
    level: 1,
    yours: places[0] ? [{ entry: 0, place: places[0], prize: 0 }] : [],
    places,
    prizes: Array.from({ length: paid }, (_, i) => 1000 * (paid - i)),
  };
  return { info: info(number, o.buyIn), final, field };
}

describe("Player of the Year points", () => {
  it("matches a published result: the 2026 WSOP Europe Main Event winner's 1,392", () => {
    // €5,300 is about $6,100; 2,617 entries.
    expect(poyPoints(6100, 1, 2617, 300, 9)).toBeGreaterThan(1380);
    expect(poyPoints(6100, 1, 2617, 300, 9)).toBeLessThan(1400);
  });

  it("uses 6 for a win, 4 at the final table, 2 for a cash, 1 otherwise", () => {
    expect(poyMultiplier(1, 100, 9)).toBe(6);
    expect(poyMultiplier(9, 100, 9)).toBe(4);
    expect(poyMultiplier(10, 100, 9)).toBe(2);
    expect(poyMultiplier(100, 100, 9)).toBe(2);
    expect(poyMultiplier(101, 100, 9)).toBe(1);
    expect(poyMultiplier(6, 100, 6)).toBe(4);
    expect(poyMultiplier(7, 100, 6)).toBe(2);
  });

  it("grows with the buy-in by its 4.5th root, and with the field", () => {
    const ratio = poyPoints(10_000, 1, 1000, 150, 9) / poyPoints(1000, 1, 1000, 150, 9);
    expect(ratio).toBeCloseTo(10 ** (1 / 4.5), 6);
    expect(poyPoints(1500, 1, 5000, 750, 9)).toBeGreaterThan(poyPoints(1500, 1, 500, 75, 9));
  });

  it("gives next to nothing for an early bust, nothing for last", () => {
    expect(poyPoints(1500, 1000, 1000, 150, 9)).toBe(0);
    expect(poyPoints(1500, 990, 1000, 150, 9)).toBeLessThan(0.01);
  });

  it("shares a bracket round's points: everyone out in the same round scores the same", () => {
    expect(sharedPlaces(20, true)).toEqual([17, 32]);
    expect(sharedPlaces(3, true)).toEqual([3, 4]);
    expect(sharedPlaces(2, true)).toEqual([2, 2]);
    expect(sharedPlaces(20, false)).toEqual([20, 20]);
    const hu = info(7, 10_000, { bracket: true, finalTable: 8 });
    expect(pointsFor(hu, 17, 128, 16)).toBeCloseTo(pointsFor(hu, 32, 128, 16), 9);
    expect(pointsFor(hu, 17, 128, 16)).toBeLessThan(poyPoints(10_000, 17, 128, 16, 8));
  });
});

describe("Player of the Year standings", () => {
  it("counts each player's best place per event and only their best 15", () => {
    const events: PoyFinished[] = [];
    // Player 101 wins 20 small events; player 102 wins one big one. (Numbered past the events that don't count.)
    for (let n = 101; n <= 120; n++) events.push(finished(n, [0, 1, 50], [101, 102], { entries: 100 }));
    events.push(finished(121, [0, 500, 1], [101, 102], { entries: 2000, buyIn: 10_000 }));
    const s = poyStandings(events);
    const a = s.rows.find((r) => r.id === 101)!;
    expect(a.events).toBe(21);
    expect(a.results.filter((r) => r.counted)).toHaveLength(POY_BEST);
    expect(a.wins).toBe(20);
    expect(a.points).toBeCloseTo(POY_BEST * pointsFor(info(1), 1, 100, 15), 6);
    const b = s.rows.find((r) => r.id === 102)!;
    expect(b.wins).toBe(1);
    expect(s.rows[0]!.points).toBeGreaterThanOrEqual(s.rows[1]!.points);
  });

  it("counts every event but the Tag Team", () => {
    const s = poyStandings([finished(66, [0, 1, 2], [101, 102]), finished(3, [0, 1, 2], [101, 102]), finished(68, [0, 1, 2], [101, 102]), finished(2, [0, 2, 1], [101, 102])]);
    expect(s.eventsCounted).toBe(3);
    expect(s.rows.find((r) => r.id === 101)!.events).toBe(3);
  });

  it("puts you in by your own result, and from events finished before places were kept", () => {
    const old = finished(5, [], []);
    const legacy: PoyFinished = { ...old, final: { ...old.final, entries: 100, places: undefined, yours: [{ entry: 0, place: 4, prize: 0 }, { entry: 1, place: 30, prize: 0 }] } };
    const s = poyStandings([legacy, finished(6, [2, 1, 3], [101, 102])]);
    const me = s.rows.find((r) => r.hero)!;
    expect(me.id).toBe(HERO);
    expect(me.results.map((r) => r.place).sort((a, b) => a - b)).toEqual([2, 4]);
    expect(s.eventsWithoutPlaces).toBe(1);
  });

  it("keeps a re-entering player's best entry", () => {
    // Person 1 entered three times and finished 9th with the last.
    const places = bestPlaces([{ person: 0 }, { person: 1 }, { person: 1 }, { person: 2 }, { person: 1 }], (entry) => [5, 40, 30, 1, 9][entry]!);
    expect(places).toEqual([5, 9, 1]);
  });
});

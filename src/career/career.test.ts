import { describe, expect, it } from "vitest";
import { emptyStats } from "../bots/skillStats";
import { addStats, bankrollHistory, cantAfford, finishEvent, isBusto, newCareer, payEntry, summarize } from "./career";

const ev = (number: number, buyIn: number) => ({ number, name: `#${number}`, buyIn, date: "2026-05-26" });
const out = (place: number | null, prize: number) => ({ place, prize, fieldSize: 500, tableMax: 9 });

describe("career money", () => {
  it("a buy-in comes off the bankroll and a cash adds the prize", () => {
    let c = newCareer(25_000);
    c = payEntry(c, ev(2, 5_000), 1);
    expect(c.bankroll).toBe(20_000);
    expect(c.active?.entries).toBe(1);
    c = finishEvent(c, out(30, 41_200), 2);
    expect(c.bankroll).toBe(61_200);
    expect(c.active).toBeNull();
    expect(c.results[0]).toMatchObject({ cost: 5_000, prize: 41_200, place: 30, bankrollAfter: 61_200, finalTable: false, bracelet: false });
  });

  it("re-entries are charged as you fire them and count toward the event's cost", () => {
    let c = payEntry(newCareer(25_000), ev(2, 5_000));
    c = payEntry(c, ev(2, 5_000));
    expect(c.bankroll).toBe(15_000);
    c = finishEvent(c, out(200, 0));
    expect(c.results[0]!.entries).toBe(2);
    expect(c.results[0]!.cost).toBe(10_000);
  });

  it("an event you can't afford is refused, with the reason", () => {
    const c = newCareer(4_000);
    expect(cantAfford(c, 5_000)).toBe("Needs $5,000; your bankroll is $4,000");
    expect(cantAfford(c, 1_500)).toBeNull();
    expect(() => payEntry(c, ev(2, 5_000))).toThrow(/Needs/);
  });

  it("an event left unfinished pays nothing", () => {
    const c = finishEvent(payEntry(newCareer(10_000), ev(2, 5_000)), out(null, 99_999));
    expect(c.bankroll).toBe(5_000);
    expect(c.results[0]!.prize).toBe(0);
  });

  it("summary: cashes, profit, ROI, biggest score, final tables and bracelets", () => {
    let c = newCareer(50_000);
    c = finishEvent(payEntry(c, ev(2, 5_000)), out(1, 500_000));
    c = finishEvent(payEntry(c, ev(3, 1_500)), out(400, 0));
    c = finishEvent(payEntry(c, ev(4, 10_000)), out(8, 60_000));
    const s = summarize(c);
    expect(s).toMatchObject({ events: 3, cashes: 2, winnings: 560_000, spent: 16_500, profit: 543_500, finalTables: 2, bracelets: 1, entries: 3 });
    expect(s.roi).toBeCloseTo(543_500 / 16_500);
    expect(s.biggest?.eventNumber).toBe(2);
    expect(bankrollHistory(c).map((p) => p.bankroll)).toEqual([50_000, 545_000, 543_500, 593_500]);
  });

  it("busto: broke when the cheapest event costs more than the bankroll", () => {
    const c = newCareer(1_000);
    expect(isBusto(c, [1_500, 5_000])).toBe(true);
    expect(isBusto(c, [600, 5_000])).toBe(false);
  });

  it("lifetime stats add up event by event", () => {
    const a = { ...emptyStats(), hands: 10, net: 50, vpip: { chances: 10, taken: 3 } };
    const b = { ...emptyStats(), hands: 5, net: -20, vpip: { chances: 5, taken: 2 } };
    const t = addStats(a, b);
    expect(t.hands).toBe(15);
    expect(t.net).toBe(30);
    expect(t.vpip).toEqual({ chances: 15, taken: 5 });
  });
});

import { describe, expect, it } from "vitest";
import { emptyStats } from "../bots/skillStats";
import { pendingOf, addStats, advanceDay, bankrollHistory, buildSchedule, cantAfford, finishEvent, isBusto, newCareer, payEntry, seriesDate, summarize } from "./career";

const ev = (number: number, buyIn: number) => ({ number, name: `#${number}`, buyIn, date: "2026-05-26" });
const out = (place: number | null, prize: number) => ({ place, prize, fieldSize: 500, tableMax: 9 });

describe("career money", () => {
  it("a buy-in comes off the bankroll and a cash adds the prize", () => {
    let c = newCareer(25_000);
    c = payEntry(c, ev(2, 5_000), 1);
    expect(c.bankroll).toBe(20_000);
    expect(pendingOf(c)[0]?.entries).toBe(1);
    c = finishEvent(c, out(30, 41_200), 2);
    expect(c.bankroll).toBe(61_200);
    expect(pendingOf(c)).toHaveLength(0);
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

  it("each entry is its own result: its own place, prize and buy-in; the event counts once", () => {
    let c = payEntry(newCareer(25_000), ev(2, 5_000));
    c = payEntry(c, ev(2, 5_000));
    c = finishEvent(c, { place: 12, prize: 30_000, fieldSize: 500, tableMax: 8, perEntry: [{ place: 480, prize: 0 }, { place: 12, prize: 30_000 }] });
    expect(c.results.map((r) => [r.entry, r.ofEntries, r.place, r.prize, r.cost])).toEqual([
      [1, 2, 480, 0, 5_000],
      [2, 2, 12, 30_000, 5_000],
    ]);
    expect(c.bankroll).toBe(45_000);
    expect(c.results.map((r) => r.bankrollAfter)).toEqual([15_000, 45_000]);
    const s = summarize(c);
    expect(s).toMatchObject({ events: 1, entries: 2, cashes: 1, spent: 10_000, profit: 20_000 });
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

describe("series calendar", () => {
  const cal = [
    { number: 2, name: "#2 $5,000 NLH", buyIn: 5_000, dayStart: "26-May", playable: true },
    { number: 3, name: "#3 $1,500 Omaha", buyIn: 1_500, dayStart: "27-May", playable: false },
    { number: 4, name: "#4 $10,000 NLH", buyIn: 10_000, dayStart: "28-May", playable: true },
    { number: 5, name: "", buyIn: 0, dayStart: "", playable: false },
  ];

  it("reads the sheet's dates into this season", () => {
    expect(seriesDate("26-May", 0)).toBe("2026-05-26");
    // Later years keep the weekday: Friday July 3, 2026 is Friday July 2, 2027.
    expect(seriesDate("3-Jul", 1)).toBe("2027-07-02");
    expect(seriesDate("", 0)).toBe("");
  });

  it("starts on the first day: today's events, then what's coming, and events with no date as coming soon", () => {
    const s = buildSchedule(cal, newCareer(25_000));
    expect(s.today).toBe("2026-05-26");
    expect(s.todays.map((x) => [x.event.number, x.status])).toEqual([[2, "open"]]);
    expect(s.upcoming.map((x) => [x.event.number, x.status])).toEqual([[3, "unplayable"], [4, "open"]]);
    expect(s.comingSoon).toEqual([5]);
    expect(s.nextDay).toBe("2026-05-27");
  });

  it("greys out what you can't afford, and marks what you've played or missed", () => {
    let c = { ...newCareer(12_000), today: "2026-05-26" };
    c = finishEvent(payEntry(c, { number: 2, name: "#2", buyIn: 5_000, date: "2026-05-26" }), { place: 300, prize: 0, fieldSize: 500, tableMax: 8 });
    const s = buildSchedule(cal, c);
    expect(s.todays[0]!.status).toBe("played");
    expect(s.upcoming.find((x) => x.event.number === 4)).toMatchObject({ status: "broke", reason: "Needs $10,000; your bankroll is $7,000" });
    expect(s.played).toHaveLength(1);
    const later = buildSchedule(cal, { ...newCareer(25_000), today: "2026-05-28" });
    expect(later.missed.map((x) => x.event.number)).toEqual([2, 3]);
  });

  it("after the last day, the next summer's series starts", () => {
    const c = { ...newCareer(25_000), today: "2026-05-28" };
    const s = buildSchedule(cal, c);
    expect(s.nextDay).toBeNull();
    const next = advanceDay(c, s, (season) => seriesDate("26-May", season));
    expect(next).toMatchObject({ season: 1, today: "2027-05-25" });
    expect(buildSchedule(cal, next).todays[0]!.status).toBe("open");
  });
});

import { describe, expect, it } from "vitest";
import { eventTimes, isoDate, overlap, seasonDate } from "./timetable";

const weekday = (t: number) => new Date(t).getUTCDay();

describe("series dates", () => {
  it("later years keep the weekday, within three days of the sheet's date", () => {
    const first = seasonDate("26-May", 0)!;
    expect(isoDate(first)).toBe("2026-05-26");
    expect(weekday(first)).toBe(2); // Tuesday
    for (let s = 1; s <= 12; s++) {
      const t = seasonDate("26-May", s)!;
      expect(weekday(t)).toBe(2);
      const sameDate = Date.UTC(2026 + s, 4, 26);
      expect(Math.abs(t - sameDate)).toBeLessThanOrEqual(3 * 86_400_000);
    }
    expect(isoDate(seasonDate("26-May", 1)!)).toBe("2027-05-25");
  });

  it("an event's days start at its start time on consecutive dates; #2 and #3 overlap", () => {
    const two = eventTimes({ dayStart: "26-May", startTime: "11:00", dayCount: 4 }, 0)!;
    const three = eventTimes({ dayStart: "27-May", startTime: "11:00", dayCount: 2 }, 0)!;
    expect(two.dayStarts.map((t) => new Date(t).toISOString())).toEqual([
      "2026-05-26T11:00:00.000Z",
      "2026-05-27T11:00:00.000Z",
      "2026-05-28T11:00:00.000Z",
      "2026-05-29T11:00:00.000Z",
    ]);
    expect(overlap(two, three)).toBe(true);
    const later = eventTimes({ dayStart: "2-Jun", startTime: "15:00", dayCount: 2 }, 0)!;
    expect(overlap(two, later)).toBe(false);
  });
});

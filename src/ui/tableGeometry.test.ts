import { describe, expect, it } from "vitest";
import { buttonSpot, pointOnTable, seatAngle, tableGeometry, tableInsets, type TableGeometry } from "./tableGeometry";

/** How far inside the table's outer edge a point is (negative when outside). */
function insetOf(table: TableGeometry, x: number, y: number): number {
  const halfW = table.width / 2;
  const halfH = table.height / 2;
  const wide = halfW >= halfH;
  const along = Math.abs(wide ? x - table.cx : y - table.cy);
  const across = Math.abs(wide ? y - table.cy : x - table.cx);
  const straight = Math.abs(halfW - halfH);
  const fromSpine = Math.hypot(Math.max(along - straight, 0), across);
  return Math.min(halfW, halfH) - fromSpine;
}

describe("tableGeometry", () => {
  it("fits the table inside its area with room above and below", () => {
    const table = tableGeometry(1000, 600);
    expect(table.left).toBe(120);
    expect(table.width).toBe(760);
    expect(table.top).toBe(96);
    expect(table.height).toBe(384);
    expect(table.cx).toBe(500);
    expect(table.cy).toBe(288);
    // 15% of the table's height inside the rail.
    expect(table.ring).toBe(Math.round(0.15 * (384 - 32)));
  });
});

describe("seatAngle", () => {
  it("puts seat 0 at the bottom and spaces the rest evenly clockwise", () => {
    expect(seatAngle(0, 6)).toBe(90);
    expect(seatAngle(3, 6)).toBe(270);
    expect(seatAngle(1, 2)).toBe(270);
    expect(seatAngle(1, 9) - seatAngle(0, 9)).toBe(40);
  });
});

describe("pointOnTable", () => {
  const table = tableGeometry(1000, 600);

  it("finds the four edges", () => {
    expect(pointOnTable(table, 90, 0)).toEqual({ x: 500, y: expect.closeTo(480, 6) });
    expect(pointOnTable(table, 270, 0).y).toBeCloseTo(96, 6);
    expect(pointOnTable(table, 0, 0).x).toBeCloseTo(880, 6);
    expect(pointOnTable(table, 180, 0).x).toBeCloseTo(120, 6);
  });

  it("puts the bottom seat left of centre for clockwise angles past 90", () => {
    expect(pointOnTable(table, 100, 0).x).toBeLessThan(500);
    expect(pointOnTable(table, 100, 0).y).toBeCloseTo(480, 6);
  });

  it("keeps every point the asked distance from the edge, all the way round", () => {
    for (const area of [[1000, 600], [1400, 500], [500, 900], [700, 700]] as const) {
      const shaped = tableGeometry(area[0], area[1]);
      for (const inset of [-52, 0, 30, 81]) {
        for (let angle = 0; angle < 360; angle += 7) {
          const point = pointOnTable(shaped, angle, inset);
          expect(insetOf(shaped, point.x, point.y)).toBeCloseTo(inset, 6);
        }
      }
    }
  });

  it("returns the centre when the inset is deeper than the table", () => {
    expect(pointOnTable(table, 45, 5000)).toEqual({ x: 500, y: 288 });
  });
});

describe("tableInsets", () => {
  it("orders seat, chips, line and bet from the outside in", () => {
    const table = tableGeometry(1000, 600);
    const insets = tableInsets(table);
    expect(insets.seat).toBeLessThan(0);
    expect(insets.stack).toBeGreaterThan(table.rail);
    expect(insets.stack).toBeLessThan(table.rail + table.ring);
    expect(insets.insideLine).toBe(table.rail + table.ring + table.line);
    expect(insets.bet).toBeGreaterThan(insets.insideLine);
  });
});

describe("buttonSpot", () => {
  it("sets a player's buttons on the green, nearest their own plate and clear of every seat and stack", () => {
    for (const [w, h] of [[1000, 600], [1218, 666], [1500, 850]] as const)
      for (let seats = 2; seats <= 10; seats++) {
        const table = tableGeometry(w, h, seats);
        const insets = tableInsets(table);
        const spots = Array.from({ length: seats }, (_, i) => {
          const angle = seatAngle(i, seats);
          const seat = pointOnTable(table, angle, insets.seat);
          const halfHeight = i === 0 ? 84 : 67;
          return { angle, plate: { x: seat.x, y: seat.y + halfHeight - 34 }, boxes: [{ ...seat, halfWidth: 75, halfHeight }, { ...pointOnTable(table, angle, insets.stack), halfWidth: 33, halfHeight: 13 }] };
        });
        const boxes = spots.flatMap((s) => s.boxes);
        // One button, or two side by side (heads-up the dealer is the small blind).
        const size = { halfWidth: seats === 2 ? 32 : 15, halfHeight: 15 };
        spots.forEach((s, i) => {
          const where = `${seats} seats, ${w}x${h}, seat ${i}`;
          const others = spots.filter((o) => o !== s).map((o) => o.plate);
          const p = buttonSpot(table, s.angle, size, s.plate, others, boxes);
          const mine = Math.hypot(p.x - s.plate.x, p.y - s.plate.y);
          for (const o of others) expect(Math.hypot(p.x - o.x, p.y - o.y), where).toBeGreaterThan(mine);
          for (const b of boxes) expect(Math.abs(p.x - b.x) >= b.halfWidth + size.halfWidth || Math.abs(p.y - b.y) >= b.halfHeight + size.halfHeight, where).toBe(true);
        });
      }
  });
});

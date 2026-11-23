import { describe, expect, it } from "vitest";
import { pointOnTable, seatAngle, tableGeometry, tableInsets, type TableGeometry } from "./tableGeometry";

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

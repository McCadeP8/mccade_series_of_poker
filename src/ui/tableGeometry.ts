/**
 * Where things go on the table.
 *
 * The table is a stadium shape: a rectangle with a half circle on each end.
 * Everything on it (seats, chip stacks, bets) is placed by an angle round the
 * table and a distance in from the outer edge, so each item keeps its place
 * relative to the rail and the betting line whatever size the window is.
 */

export interface TableGeometry {
  /** The table's box inside the table area, in pixels. */
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  /** Centre of the table. */
  readonly cx: number;
  readonly cy: number;
  /** Width of the dark outer rail. */
  readonly rail: number;
  /** Width of the player area between the rail and the betting line. */
  readonly ring: number;
  /** Thickness of the betting line. */
  readonly line: number;
  /** Laid out for a phone held sideways. */
  readonly phone?: boolean;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

const RAIL = 16;
const LINE = 5;
/** The betting line sits this share of the table's height in from the rail. */
const RING_SHARE = 0.15;

/** Share of the area's width each table takes: fewer seats, a shorter table. */
const WIDTH_SHARE: Record<number, number> = { 10: 0.78, 9: 0.76, 8: 0.74, 7: 0.72, 6: 0.7, 5: 0.66, 4: 0.62, 3: 0.57, 2: 0.52 };

/** Phone mode: a thinner rail and line, and the table takes more of the area. */
const PHONE_RAIL = 8;
const PHONE_LINE = 3;

/**
 * Lays the table out inside an area of the given size, for a table of 2 to 10 seats (fewer seats: a shorter table).
 * `phone`: a phone held sideways, where seats are small and sit over the rail.
 */
export function tableGeometry(areaWidth: number, areaHeight: number, seats = 9, phone = false): TableGeometry {
  // Room is left above for the top player's cards and below for the human's.
  // On a phone the end seats need room beside the table, so it is a little shorter; but a
  // short-handed table stays wide enough for the board, which is no smaller with fewer players.
  const share = phone ? Math.max(0.66, (WIDTH_SHARE[seats] ?? 0.76) - 0.06) : (WIDTH_SHARE[seats] ?? 0.76);
  const left = areaWidth * (1 - share) / 2;
  const top = areaHeight * (phone ? 0.19 : 0.16);
  const width = areaWidth * share;
  // (On a short phone screen the table gives up a little height so your own cards and plate,
  // under it, still fit above the bottom edge.)
  const height = phone ? Math.min(areaHeight * 0.56, areaHeight - 76 - top) : areaHeight * 0.64;
  const rail = phone ? PHONE_RAIL : RAIL;
  return {
    left,
    top,
    width,
    height,
    cx: left + width / 2,
    cy: top + height / 2,
    rail,
    // (On a phone the chips are on the name plates, so the ring that holds them is half as wide
    // and the inside of the line, where the board, pot and bets go, gets the room.)
    ring: Math.max(0, Math.round(RING_SHARE * (height - 2 * rail) * (phone ? 0.5 : 1))),
    line: phone ? PHONE_LINE : LINE,
    phone,
  };
}

/** The angle, in degrees, of a seat. Seat 0 is bottom centre and seats run clockwise. */
export function seatAngle(seat: number, seatCount: number): number {
  return 90 + (seat * 360) / seatCount;
}

/**
 * The point at `angle` degrees round the table and `inset` pixels in from its
 * outer edge. A negative inset is outside the table. Angles run clockwise on
 * screen from 0 at the right, so 90 is the bottom.
 */
export function pointOnTable(table: TableGeometry, angle: number, inset: number): Point {
  const halfW = table.width / 2;
  const halfH = table.height / 2;
  const radians = (angle * Math.PI) / 180;
  const ux = Math.cos(radians);
  const uy = Math.sin(radians);

  // Work with the long side lying along x, then turn back if the table is tall.
  const wide = halfW >= halfH;
  const along = wide ? ux : uy;
  const across = wide ? uy : ux;
  const radius = Math.min(halfW, halfH) - inset;
  const straight = Math.abs(halfW - halfH);
  if (radius <= 0) return { x: table.cx, y: table.cy };

  // A ray from the centre meets either a straight side or one of the round ends.
  let distance = Math.abs(across) > 1e-9 ? radius / Math.abs(across) : Infinity;
  if (Math.abs(distance * along) > straight) {
    distance =
      straight * Math.abs(along) +
      Math.sqrt(Math.max(0, radius * radius - straight * straight * across * across));
  }
  return { x: table.cx + distance * ux, y: table.cy + distance * uy };
}

/** Something on the table: its centre and half its size. */
export interface Box extends Point {
  readonly halfWidth: number;
  readonly halfHeight: number;
}

/**
 * Where a player's dealer and blind buttons go on a big screen: on the player
 * area in front of them, beside their chips and as near their name plate as
 * fits, so it's plain whose they are. `plate` is their plate's centre, `others`
 * the other players' plates, `obstacles` everything to keep clear of (seats,
 * chips, bets, the board). Just inside the betting line only when the player
 * area has no room.
 */
export function buttonSpot(table: TableGeometry, angle: number, size: { readonly halfWidth: number; readonly halfHeight: number }, plate: Point, others: readonly Point[], obstacles: readonly Box[]): Point {
  const insets = tableInsets(table);
  const GAP = 3;
  let best: Point = pointOnTable(table, angle, insets.stack);
  let bestCost = Infinity;
  for (const [inset, extra] of [[insets.stack, 0], [insets.insideLine + size.halfHeight + GAP, 60]] as const) {
    for (let turn = -45; turn <= 45; turn++) {
      const p = pointOnTable(table, angle + turn, inset);
      const mine = Math.hypot(p.x - plate.x, p.y - plate.y);
      let covered = 0;
      for (const b of obstacles)
        covered += Math.max(0, b.halfWidth + size.halfWidth + GAP - Math.abs(p.x - b.x)) * Math.max(0, b.halfHeight + size.halfHeight + GAP - Math.abs(p.y - b.y));
      const nearerAnother = others.some((o) => Math.hypot(p.x - o.x, p.y - o.y) < mine);
      const cost = mine + extra + (covered > 0 ? 500 + covered : 0) + (nearerAnother ? 300 : 0);
      if (cost < bestCost) {
        bestCost = cost;
        best = p;
      }
    }
  }
  return best;
}

/** Distances in from the outer edge for the things placed on the table. */
export function tableInsets(table: TableGeometry) {
  return {
    /** Name plates and hole cards sit outside the rail (on a phone, over it). */
    seat: table.phone ? -22 : -52,
    /** A player's chips sit in the middle of the player area. */
    stack: table.rail + table.ring / 2,
    /** The inner edge of the betting line. */
    insideLine: table.rail + table.ring + table.line,
    /** A bet sits just over the line. */
    bet: table.rail + table.ring + table.line + (table.phone ? 18 : 20),
  };
}

/** Chip denominations, largest first, with the colour each one is drawn in. */
export const CHIP_DENOMINATIONS = [
  { value: 100_000, color: "gray" },
  { value: 25_000, color: "darkgreen" },
  { value: 5000, color: "orange" },
  { value: 1000, color: "yellow" },
  { value: 100, color: "black" },
  { value: 25, color: "green" },
  { value: 10, color: "blue" },
  { value: 5, color: "red" },
  { value: 1, color: "white" },
] as const;

export type ChipColor = (typeof CHIP_DENOMINATIONS)[number]["color"];

export interface ChipPile {
  readonly color: ChipColor;
  readonly value: number;
  readonly count: number;
}

/** Breaks an amount into the fewest chips, largest denomination first. */
export function chipsFor(amount: number): ChipPile[] {
  const piles: ChipPile[] = [];
  let remaining = Math.max(0, Math.floor(amount));
  for (const { value, color } of CHIP_DENOMINATIONS) {
    const count = Math.floor(remaining / value);
    if (count > 0) piles.push({ color, value, count });
    remaining -= count * value;
  }
  return piles;
}

/**
 * Breaks a player's stack into chips the way a stack looks at a table: mostly
 * working chips, with a big chip used only once there are at least five of it.
 * $1,000 is ten black chips, not one yellow.
 */
export function chipsForStack(amount: number): ChipPile[] {
  const piles: ChipPile[] = [];
  let remaining = Math.max(0, Math.floor(amount));
  const total = remaining;
  const smallest = CHIP_DENOMINATIONS[CHIP_DENOMINATIONS.length - 1]!.value;
  for (const { value, color } of CHIP_DENOMINATIONS) {
    if (value > smallest && total < value * 5 && piles.length === 0) continue;
    const count = Math.floor(remaining / value);
    if (count > 0) piles.push({ color, value, count });
    remaining -= count * value;
  }
  return piles;
}

/** Formats chips as money: 1500 -> "$1,500". */
export function money(amount: number): string {
  return `$${amount.toLocaleString("en-US")}`;
}

/** A chip worth a tenth of a big blind, used only in BB Mode for the part below one big blind. */
export const TENTH_CHIP = { color: "pink", value: 0.1 } as const;

/**
 * Chips in BB Mode: each chip counts big blinds, not dollars, so 100 BB is four
 * green (25 BB) chips. Anything under a whole big blind goes in pink tenth chips.
 */
export function chipsInBb(amountBb: number, asStack = false): { color: string; value: number; count: number }[] {
  const tenths = Math.round(amountBb * 10);
  const whole = Math.floor(tenths / 10);
  const piles: { color: string; value: number; count: number }[] = asStack ? chipsForStack(whole) : chipsFor(whole);
  if (tenths % 10 > 0) piles.push({ color: TENTH_CHIP.color, value: TENTH_CHIP.value, count: tenths % 10 });
  return piles;
}

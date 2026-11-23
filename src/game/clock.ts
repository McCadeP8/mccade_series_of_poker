/**
 * Player clocks, backgammon style. Every player has a time bank for the whole
 * tournament (10 minutes). On each turn the first 10 seconds are free (the
 * delay); only after that does the bank start to run. A player whose delay
 * and bank both run out is timed out: they check if they can, else fold.
 */

export const TURN_DELAY_MS = 10_000;
export const TIME_BANK_MS = 10 * 60_000;

export interface TurnClock {
  /** Free time left on this turn. */
  delayLeft: number;
  /** Bank left after this turn so far. */
  bankLeft: number;
  /** Both ran out. */
  timedOut: boolean;
}

/** Where a turn stands after `elapsed` ms, starting from `bank` ms in the bank. */
export function turnClock(bank: number, elapsed: number, delay = TURN_DELAY_MS): TurnClock {
  const overDelay = Math.max(0, elapsed - delay);
  return {
    delayLeft: Math.max(0, delay - elapsed),
    bankLeft: Math.max(0, bank - overDelay),
    timedOut: elapsed >= delay + bank,
  };
}

/** The bank after a turn that took `elapsed` ms. */
export const bankAfter = (bank: number, elapsed: number, delay = TURN_DELAY_MS) => turnClock(bank, elapsed, delay).bankLeft;

/** "9:58", or "0:07". */
export function formatBank(ms: number): string {
  const total = Math.ceil(ms / 1000);
  // Over an hour (late registration in a real event): h:mm:ss. A full hour still reads 60:00.
  if (total > 3600) return `${Math.floor(total / 3600)}:${String(Math.floor((total % 3600) / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

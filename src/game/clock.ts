/**
 * Player clocks, as the WSOP's shot-clock events run them. Each turn has 30
 * seconds free (the shot clock); past that, a time bank runs: 2 minutes a day
 * (the WSOP's four 30-second time-extension chips), refilled at the start of
 * every day, and 2 minutes more for everyone at the final table. A player
 * whose shot clock and bank both run out is timed out: they check if they can,
 * else fold.
 *
 * (Until November 27, 2026: 10 seconds free and a 10-minute bank for the whole
 * event, which was too short a turn and a bank that never refilled.)
 */

export const TURN_DELAY_MS = 30_000;
/** The time bank each day: four 30-second chips. */
export const TIME_BANK_MS = 2 * 60_000;
/** Added to everyone's bank when the final table forms. */
export const FINAL_TABLE_BANK_MS = 2 * 60_000;

/** A new day: every bank back to full (the extensions refill). Changes `banks` in place. */
export function refillBanks(banks: number[]): void {
  for (let i = 0; i < banks.length; i++) banks[i] = Math.max(banks[i] ?? 0, TIME_BANK_MS);
}

/** The final table: everyone left gets the extra time. Changes `banks` in place. */
export function finalTableBanks(banks: number[], ids: readonly number[]): void {
  for (const id of ids) banks[id] = (banks[id] ?? TIME_BANK_MS) + FINAL_TABLE_BANK_MS;
}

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

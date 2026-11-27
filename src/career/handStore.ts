/**
 * Each event's hand records, stored apart from the profile and gzipped: a hand
 * is about 400 bytes as JSON but about 30 once compressed, so a long career
 * stays well inside browser storage. Keyed by profile and result.
 */
import { gunzip, gzip } from "../game/save";
import type { HandRow } from "./handRows";

const PREFIX = "mcsop.hands.";
const keyOf = (profileId: string, result: string) => `${PREFIX}${profileId}.${result}`;

export async function saveEventHands(profileId: string, result: string, rows: readonly HandRow[]): Promise<boolean> {
  try {
    const text = typeof CompressionStream === "undefined" ? JSON.stringify(rows) : await gzip(JSON.stringify(rows));
    localStorage.setItem(keyOf(profileId, result), text);
    return true;
  } catch {
    return false;
  }
}

export async function loadEventHands(profileId: string, result: string): Promise<HandRow[]> {
  try {
    const raw = localStorage.getItem(keyOf(profileId, result));
    return raw ? (JSON.parse(await gunzip(raw)) as HandRow[]) : [];
  } catch {
    return [];
  }
}

/** Removes a profile's stored hands (deleted player, or a career started over). */
export function clearProfileHands(profileId: string): void {
  try {
    const mine = `${PREFIX}${profileId}.`;
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith(mine)) localStorage.removeItem(k);
    }
  } catch {
    /* fine */
  }
}

/**
 * Each event's hand records, stored apart from the profile and gzipped: a hand
 * is about 400 bytes as JSON but about 30 once compressed, so a long career
 * stays well inside browser storage. Keyed by profile and result.
 */
import { gunzip, gzip } from "../game/save";
import { bigGet, bigRemovePrefix, bigSet } from "../game/bigStore";
import { upgradeRow, type HandRow } from "./handRows";

const PREFIX = "mcsop.hands.";
const keyOf = (profileId: string, result: string) => `${PREFIX}${profileId}.${result}`;

export async function saveEventHands(profileId: string, result: string, rows: readonly HandRow[]): Promise<boolean> {
  try {
    const text = typeof CompressionStream === "undefined" ? JSON.stringify(rows) : await gzip(JSON.stringify(rows));
    return await bigSet(keyOf(profileId, result), text);
  } catch {
    return false;
  }
}

export async function loadEventHands(profileId: string, result: string): Promise<HandRow[]> {
  try {
    const raw = await bigGet(keyOf(profileId, result));
    return raw ? (JSON.parse(await gunzip(raw)) as HandRow[]).map(upgradeRow) : [];
  } catch {
    return [];
  }
}

/** Removes a profile's stored hands, every mode's (deleted player). */
export function clearProfileHands(profileId: string): void {
  void bigRemovePrefix(`${PREFIX}${profileId}.`);
}

/**
 * Removes only a profile's career hands (a career started over): career results
 * are keyed by season ("0-12-..."), Quick Tournament and Quick Game sessions by
 * "q-", and those are kept.
 */
export function clearCareerHands(profileId: string): void {
  for (let d = 0; d <= 9; d++) void bigRemovePrefix(`${PREFIX}${profileId}.${d}`);
}

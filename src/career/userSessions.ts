/**
 * User Stats: every hand you play, whatever the mode. Career Mode keeps its
 * own results (`career.ts`); Quick Tournaments and Quick Games are kept here,
 * one record per session, by profile. Each record holds your totals (stats and
 * starting hands); the hands themselves are stored apart and gzipped
 * (`handStore.ts`) under `sessionHandsKey`.
 *
 * A session is saved as you play (every few hands, and when you leave), so a
 * Quick Game you never "finish" is still kept.
 */
import type { BotStats } from "../bots/skillStats";
import type { GameKind } from "../engine/games";
import type { HandGrid } from "./analytics";
import { saveEventHands } from "./handStore";
import type { HandRow } from "./handRows";

/** Where hands come from. */
export type PlayMode = "career" | "quickTournament" | "quickGame";
export const PLAY_MODES: readonly PlayMode[] = ["career", "quickTournament", "quickGame"];
export const MODE_NAMES: Record<PlayMode, string> = { career: "Career Mode", quickTournament: "Quick Tournament", quickGame: "Quick Game" };

export interface QuickSession {
  /** Unique for the profile: the mode and the game's seed (a resumed Quick Tournament keeps its seed). */
  readonly id: string;
  readonly mode: "quickTournament" | "quickGame";
  /** The event's name, or the Quick Game's game ("Pot-Limit Omaha"). */
  readonly name: string;
  readonly eventNumber?: number;
  readonly game?: GameKind;
  readonly startedAt: number;
  readonly updatedAt: number;
  /** Your stats over the session, and how you did with each starting hand. */
  readonly stats: BotStats;
  readonly grid: HandGrid;
  readonly handCount: number;
  /** Quick Tournament: your finish once it's over (null while it isn't), of how many entries. */
  readonly place?: number | null;
  readonly fieldSize?: number;
}

const keyOf = (profileId: string) => `mcsop.sessions.${profileId}`;
/** Where a session's hands are stored (beside the career's, under the same profile). */
export const sessionHandsKey = (id: string) => `q-${id}`;

/** A profile's Quick Tournament and Quick Game sessions, oldest first. Empty if storage is blocked or unreadable. */
export function loadSessions(profileId: string): QuickSession[] {
  try {
    const list = JSON.parse(localStorage.getItem(keyOf(profileId)) ?? "[]") as QuickSession[];
    return Array.isArray(list) ? list.filter((s) => s && typeof s.id === "string").sort((a, b) => a.startedAt - b.startedAt) : [];
  } catch {
    return [];
  }
}

/** Saves a session (replacing the one with its id) and its hands. Sessions with no hands aren't kept. */
export async function saveSession(profileId: string, session: QuickSession, hands: readonly HandRow[]): Promise<void> {
  if (session.handCount === 0) return;
  try {
    const rest = loadSessions(profileId).filter((s) => s.id !== session.id);
    localStorage.setItem(keyOf(profileId), JSON.stringify([...rest, session]));
  } catch {
    return;
  }
  await saveEventHands(profileId, sessionHandsKey(session.id), hands);
}

/** Forgets a profile's sessions (deleted player); their hands go with the profile's other hands. */
export function deleteSessions(profileId: string): void {
  try {
    localStorage.removeItem(keyOf(profileId));
  } catch {
    /* fine */
  }
}

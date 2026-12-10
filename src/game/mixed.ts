/**
 * Mixed games: events that deal several games in turn (H.O.R.S.E., the Eight
 * and Nine Game mixes, the Poker Players Championship, Mixed Big Bet...).
 *
 * How the WSOP runs them (2026 structure sheets and the Poker TDA rules):
 * - The games come in a fixed order, each for a set number of hands at each
 *   table (the sheet's "games change every 6 / 7 / 8 hands"; a round, one hand
 *   per seat, where the sheet doesn't say), then the next.
 * - Each level has its own amounts for each kind of game: limit flop and draw
 *   games blinds and limits (no ante), stud games an ante, a bring-in and
 *   limits, pot-limit games blinds and a big blind ante equal to the big
 *   blind, no-limit games the same blinds and an ante of 1.5 big blinds. Mixed
 *   Big Bet has a row of its own for the big-bet draw games.
 * - Stud has no button. When the rotation goes from a flop or draw game to
 *   stud, the button moves on as if the next hand were a flop game and stays
 *   there through the stud games; the next flop game starts from it (TDA).
 */
import type { GameKind } from "../engine/games";
import { isDrawGame } from "../engine/games";
import { isStud } from "../engine/stud";
import type { BlindLevel } from "./session";

/** Which of a level's amounts a game uses. */
export type MixKind = "limit" | "stud" | "pl" | "nl" | "draw";
export const MIX_KINDS: readonly MixKind[] = ["limit", "stud", "pl", "nl", "draw"];

export interface Blinds {
  readonly smallBlind: number;
  readonly bigBlind: number;
  readonly ante: number;
}

/** One game in a mixed event's rotation: what's dealt and how it's bet. */
export interface RotationGame {
  /** The sheet's game code ("LHE", "STUD8", "27NL"...). */
  readonly code: string;
  readonly game: GameKind;
  readonly limit?: boolean;
  readonly potLimit?: boolean;
  /** Two boards, each pot split between them (double-board PLO). */
  readonly doubleBoard?: boolean;
}

/** The kind of amounts a game uses: stud, limit, a big-bet draw game, pot-limit or no-limit. */
export function kindOf(g: Pick<RotationGame, "game" | "limit" | "potLimit">): MixKind {
  if (isStud(g.game)) return "stud";
  if (g.limit) return "limit";
  if (isDrawGame(g.game)) return "draw";
  return g.potLimit ? "pl" : "nl";
}

/**
 * A level's amounts for one kind of game. Levels of a single game carry only
 * their own; a mixed level carries each kind's (`BlindLevel.mixed`). A big-bet
 * draw game falls back to the pot-limit or no-limit row where the sheet has no
 * row of its own, no-limit to pot-limit, and anything to the level itself.
 */
export function blindsFor(level: BlindLevel, kind: MixKind | null, potLimit = false): Blinds {
  const m = level.mixed;
  const pick = (b: Blinds | undefined): Blinds | null => (b ? { smallBlind: b.smallBlind, bigBlind: b.bigBlind, ante: b.ante } : null);
  if (m && kind) {
    const chain: MixKind[] = kind === "draw" ? ["draw", potLimit ? "pl" : "nl", potLimit ? "nl" : "pl"] : kind === "nl" ? ["nl", "pl"] : kind === "pl" ? ["pl", "nl"] : [kind];
    for (const k of chain) {
      const b = pick(m[k]);
      if (b) return b;
    }
  }
  return { smallBlind: level.smallBlind, bigBlind: level.bigBlind, ante: level.ante };
}

/** A rotation entry as saved: older saves (Mixed Triple Draw) kept only the game, all bet as the event's betting. */
export type RotationEntry = GameKind | RotationGame;

export function normalizeRotation(rotation: readonly RotationEntry[], betting: { limit?: boolean; potLimit?: boolean }): RotationGame[] {
  return rotation.map((r) =>
    typeof r === "string" ? { code: r, game: r, ...(betting.limit ? { limit: true } : {}), ...(betting.potLimit && !betting.limit ? { potLimit: true } : {}) } : r,
  );
}

/** How many hands each game is dealt for before the next: the event's own number, or a round (a hand per seat). */
export const handsPerGame = (o: { rotationHands?: number; seatsPerTable?: number }) => Math.max(1, o.rotationHands ?? Math.max(2, o.seatsPerTable ?? 6));

/** The game of a table's `handIndex`th hand (0 the first) in a rotation. */
export function rotationGameAt(
  o: { rotation?: readonly RotationEntry[]; rotationHands?: number; seatsPerTable?: number; limit?: boolean; potLimit?: boolean },
  handIndex: number,
): RotationGame | null {
  if (!o.rotation?.length) return null;
  const list = normalizeRotation(o.rotation, o);
  return list[Math.floor(Math.max(0, handIndex) / handsPerGame(o)) % list.length]!;
}

/** Hands left in the current game after this one, and the game that comes next. */
export function rotationNext(
  o: { rotation?: readonly RotationEntry[]; rotationHands?: number; seatsPerTable?: number; limit?: boolean; potLimit?: boolean },
  handIndex: number,
): { left: number; next: RotationGame } | null {
  if (!o.rotation?.length || o.rotation.length < 2) return null;
  const per = handsPerGame(o);
  const left = per - 1 - (Math.max(0, handIndex) % per);
  return { left, next: rotationGameAt(o, handIndex + left + 1)! };
}

/** Names players use for each game in a rotation. */
export const MIX_GAME_NAMES: Record<string, string> = {
  NLH: "No-Limit Hold'em",
  LHE: "Limit Hold'em",
  PLH: "Pot-Limit Hold'em",
  PLO: "Pot-Limit Omaha",
  PLO8: "Pot-Limit Omaha Hi-Lo",
  O8: "Omaha Hi-Lo",
  LO: "Limit Omaha",
  "BIG O": "Big O",
  PLO5: "5-Card PLO",
  "PLO DB": "Double-Board PLO",
  "PLO5 DB": "Double-Board 5-Card PLO",
  STUD: "Seven Card Stud",
  STUD8: "Stud Hi-Lo",
  STUDHL: "Stud Hi-Lo Regular",
  RAZZ: "Razz",
  RAZZ27: "2-7 Razz",
  "27NL": "No-Limit 2-7 Single Draw",
  "27TD": "2-7 Triple Draw",
  PL27TD: "Pot-Limit 2-7 Triple Draw",
  A5TD: "A-5 Triple Draw",
  BADUGI: "Badugi",
  BADEUCY: "Badeucy",
  BADACEY: "Badacey",
  "5CD": "Five-Card Double Draw",
};

export const mixGameName = (g: RotationGame) => MIX_GAME_NAMES[g.code] ?? g.code;

/** Short names for the felt's game tile ("Stud 8", "2-7 TD"). */
export const MIX_SHORT_NAMES: Record<string, string> = {
  NLH: "NL Hold'em",
  LHE: "Limit Hold'em",
  PLH: "PL Hold'em",
  PLO: "PLO",
  PLO8: "PLO Hi-Lo",
  O8: "Omaha 8",
  LO: "Limit Omaha",
  "BIG O": "Big O",
  PLO5: "PLO5",
  "PLO DB": "PLO 2 boards",
  "PLO5 DB": "PLO5 2 boards",
  STUD: "Stud",
  STUD8: "Stud 8",
  STUDHL: "Stud Hi-Lo",
  RAZZ: "Razz",
  RAZZ27: "2-7 Razz",
  "27NL": "NL 2-7",
  "27TD": "2-7 TD",
  PL27TD: "PL 2-7 TD",
  A5TD: "A-5 TD",
  BADUGI: "Badugi",
  BADEUCY: "Badeucy",
  BADACEY: "Badacey",
  "5CD": "PL 5CD",
};

export const mixShortName = (g: RotationGame) => MIX_SHORT_NAMES[g.code] ?? g.code;

/** Where a table's `handIndex`th hand falls in its game: hand `of` of `per`. */
export function rotationPosition(o: { rotationHands?: number; seatsPerTable?: number }, handIndex: number): { hand: number; per: number } {
  const per = handsPerGame(o);
  return { hand: (Math.max(0, handIndex) % per) + 1, per };
}

/** The games a field is drawn for: a mixed event's every game, else its one game. */
export function fieldGames(o: { game?: GameKind; rotation?: readonly RotationEntry[] }): GameKind | readonly GameKind[] {
  if (!o.rotation?.length) return o.game ?? "holdem";
  return o.rotation.map((r) => (typeof r === "string" ? r : r.game));
}

/** The rotation for the Structure screen: every game's name in order, the one a table's `handIndex`th hand deals, and which hand of it. */
export function rotationView(
  o: { rotation?: readonly RotationEntry[]; rotationHands?: number; seatsPerTable?: number; limit?: boolean; potLimit?: boolean },
  handIndex: number,
): { games: string[]; current: number; hand: number; per: number; kind: MixKind; potLimit: boolean } | undefined {
  if (!o.rotation?.length) return undefined;
  const list = normalizeRotation(o.rotation, o);
  const per = handsPerGame(o);
  const i = Math.max(0, handIndex);
  const current = Math.floor(i / per) % list.length;
  const now = list[current]!;
  return { games: list.map(mixGameName), current, hand: (i % per) + 1, per, kind: kindOf(now), potLimit: !!now.potLimit };
}

/** A rotation in words: "Limit Hold'em, Omaha Hi-Lo, Razz, Seven Card Stud, Stud Hi-Lo · 8 hands each". */
export function rotationText(o: { rotation?: readonly RotationEntry[]; rotationHands?: number; seatsPerTable?: number; limit?: boolean; potLimit?: boolean }): string {
  if (!o.rotation?.length) return "";
  return `${normalizeRotation(o.rotation, o).map(mixGameName).join(", ")} · ${handsPerGame(o)} hands each`;
}

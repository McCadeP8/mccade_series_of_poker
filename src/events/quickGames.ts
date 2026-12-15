/**
 * Quick Game: one table of any game the series plays, dealt for ever. Nobody
 * busts and the blinds never go up: before every hand everyone is set back to
 * 100 big blinds (as if they cashed out, or bought back in), while the button
 * and blinds move round as usual. No buy-in, no career, no world.
 *
 * Each game's blinds are its tournament's first level (the first event in the
 * sheet that deals it), so the betting looks like the series it comes from.
 * A game no event deals alone (A-5 Triple Draw, and the rest of the Dealer's
 * Choice list) borrows the level of the event closest to it: the Triple Draw
 * Mix for A-5, the No-Limit Hold'em level for Pot-Limit Hold'em, and so on.
 */
import { paceOf, type GameKind } from "../engine/games";
import type { BlindLevel } from "../game/session";
import type { TournamentOptions } from "../game/tournament";
import { PLAYABLE_GAMES, rulesOf, type EventDef } from "./library";

export interface QuickGameDef {
  /** The sheet's game code ("NLH", "27TD"...). */
  readonly code: string;
  readonly name: string;
  readonly family: "Hold'em" | "Omaha" | "Stud" | "Draw" | "Fun";
  /** Players at the table: the series' usual, and how many the game can deal to. */
  readonly seats: number;
  readonly maxSeats: number;
  /** The blinds (stud: bring-in, small bet and ante), from the game's first event. */
  readonly level: BlindLevel;
}

/** In the order the game picker shows them. */
const GAMES: readonly { code: string; name: string; family: QuickGameDef["family"]; max: number; levelFrom?: string }[] = [
  { code: "NLH", name: "No-Limit Hold'em", family: "Hold'em", max: 10 },
  { code: "LHE", name: "Limit Hold'em", family: "Hold'em", max: 10 },
  { code: "PLH", name: "Pot-Limit Hold'em", family: "Hold'em", max: 10, levelFrom: "NLH" },
  { code: "PLO", name: "Pot-Limit Omaha", family: "Omaha", max: 9 },
  { code: "PLO8", name: "Pot-Limit Omaha Hi-Lo", family: "Omaha", max: 9 },
  { code: "O8", name: "Limit Omaha Hi-Lo", family: "Omaha", max: 9 },
  { code: "LO", name: "Limit Omaha", family: "Omaha", max: 9, levelFrom: "O8" },
  { code: "PLO5", name: "5-Card Pot-Limit Omaha", family: "Omaha", max: 8 },
  { code: "BIG O", name: "Big O", family: "Omaha", max: 8 },
  { code: "PLO DB", name: "Double-Board PLO", family: "Omaha", max: 9, levelFrom: "PLO" },
  { code: "PLO5 DB", name: "Double-Board 5-Card PLO", family: "Omaha", max: 8, levelFrom: "PLO5" },
  { code: "PLO BOMB POT", name: "PLO Double Board Bomb Pot", family: "Omaha", max: 8 },
  { code: "STUD", name: "Seven Card Stud", family: "Stud", max: 8 },
  { code: "STUD8", name: "Seven Card Stud Hi-Lo", family: "Stud", max: 8 },
  { code: "STUDHL", name: "Stud Hi-Lo Regular (no qualifier)", family: "Stud", max: 8, levelFrom: "STUD8" },
  { code: "RAZZ", name: "Razz", family: "Stud", max: 8 },
  { code: "RAZZ27", name: "2-7 Razz", family: "Stud", max: 8, levelFrom: "RAZZ" },
  { code: "27NL", name: "No-Limit 2-7 Single Draw", family: "Draw", max: 7 },
  { code: "27TD", name: "Limit 2-7 Triple Draw", family: "Draw", max: 6 },
  { code: "PL27TD", name: "Pot-Limit 2-7 Triple Draw", family: "Draw", max: 6, levelFrom: "27TD" },
  { code: "A5TD", name: "Limit A-5 Triple Draw", family: "Draw", max: 6, levelFrom: "TRIPLE DRAW MIX" },
  { code: "BADUGI", name: "Badugi", family: "Draw", max: 6 },
  { code: "BADEUCY", name: "Badeucy", family: "Draw", max: 6, levelFrom: "BADUGI" },
  { code: "BADACEY", name: "Badacey", family: "Draw", max: 6, levelFrom: "BADUGI" },
  { code: "5CD", name: "Pot-Limit Five-Card Double Draw High", family: "Draw", max: 6, levelFrom: "27NL" },
  // Fun: Hold'em variants dealt only here, at No-Limit Hold'em's level (Fusion at Pot-Limit Omaha's).
  { code: "SHORTDECK", name: "Short Deck Hold'em", family: "Fun", max: 8, levelFrom: "NLH" },
  { code: "PINEAPPLE", name: "Crazy Pineapple", family: "Fun", max: 9, levelFrom: "NLH" },
  { code: "WATERMELON", name: "Watermelon", family: "Fun", max: 9, levelFrom: "NLH" },
  { code: "FUSION", name: "Pot-Limit Fusion", family: "Fun", max: 9, levelFrom: "PLO" },
  { code: "SWAP", name: "Swap Hold'em", family: "Fun", max: 9, levelFrom: "NLH" },
  { code: "SHOWTIME", name: "Showtime Hold'em", family: "Fun", max: 10, levelFrom: "NLH" },
  { code: "NLH DB", name: "Double Board Hold'em", family: "Fun", max: 10, levelFrom: "NLH" },
];

/**
 * Short Deck's level: everyone antes and the button posts one blind. From
 * Hold'em's level, the button blind is its big blind and the ante half of it.
 */
const shortDeckLevel = (l: BlindLevel): BlindLevel => ({ smallBlind: 0, bigBlind: l.bigBlind, ante: Math.max(1, Math.round(l.bigBlind / 2)) });

/**
 * Every game a Quick Game can deal: each playable game in the sheet, once.
 * Mixed games (a rotation, like the Triple Draw Mix) are tournaments only, not here.
 */
export function quickGames(events: readonly EventDef[]): QuickGameDef[] {
  return GAMES.flatMap((g) => {
    if (!PLAYABLE_GAMES.has(g.code)) return [];
    const first = events.find((e) => e.game === (g.levelFrom ?? g.code) && e.levels.length > 0);
    if (!first) return [];
    const { ms: _ms, estimated: _estimated, ...first1 } = first.levels[0]!;
    const level = g.code === "SHORTDECK" ? shortDeckLevel(first1) : first1;
    return [{ code: g.code, name: g.name, family: g.family, seats: Math.min(first.tableMax, g.max), maxSeats: g.max, level }];
  });
}

/** What you choose before a Quick Game. */
export interface QuickGameSetup {
  readonly code: string;
  readonly seats: number;
  /** A table colour (App's TABLE_COLORS), or null for a random one. */
  readonly tableColor: string | null;
  /** Antes on (where the game has them). */
  readonly antes: boolean;
  /** Everyone's stack before every hand, in big blinds (100: the usual). */
  readonly bigBlinds: number;
}

/** Whether a game has an ante you could turn off (a bomb pot is nothing but antes). */
export const hasOptionalAnte = (g: QuickGameDef) => g.level.ante > 0 && g.code !== "PLO BOMB POT" && g.code !== "SHORTDECK";

/** The table for a Quick Game: one table of `seats`, one level for ever, everyone reset every hand. */
export function quickGameOptions(g: QuickGameDef, s: QuickGameSetup): Omit<TournamentOptions, "seed" | "names" | "heroId"> {
  const rules = rulesOf(g.code);
  const pace = paceOf(rules.game as GameKind | undefined, rules.limit, rules.doubleBoard);
  const level: BlindLevel = { ...g.level, ante: s.antes || !hasOptionalAnte(g) ? g.level.ante : 0 };
  return {
    playerCount: s.seats,
    seatsPerTable: s.seats,
    startingStack: s.bigBlinds * level.bigBlind,
    levels: [level],
    // One level that never ends (a year on the clock).
    levelMs: 365 * 24 * 60 * 60_000,
    handOverheadMs: pace.handOverheadMs,
    overheadPerPlayerMs: pace.overheadPerPlayerMs,
    buyIn: 0,
    buyInDollars: 1500,
    fieldToughness: 0,
    cashGame: { bigBlinds: s.bigBlinds },
    ...(s.tableColor ? { tableColor: s.tableColor } : {}),
    ...rules,
  };
}

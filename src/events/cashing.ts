/**
 * When an event reaches the money, guessed from its structure: how much of the
 * field is left at the end of each level, from how deep the starting stack is
 * against that level's big blind.
 *
 * Fitted to the real Day 1 survival of 65 events (PokerNews, PLAN.md): the
 * average stack in big blinds at the end of a day (k) runs close to a straight
 * line in the share of the field still in (s), k = a + b·s. With R, the
 * starting stack in that level's big blinds, the average is R / s, so
 * s = (−a + √(a² + 4bR)) / 2b. Big-bet games fit a = 19.9, b = 149.8 (55
 * events, 1.8 points off on average); limit and stud games a = 11.9, b = 63.8
 * (10 events, 1.3 points). The money comes in the first level whose end would
 * leave no more than the places paid.
 */
import type { EventDef } from "./library";

/** Games bet in limits (stud and limit mixes too): their stacks run shallower in big blinds. */
const LIMIT_GAMES = new Set(["LHE", "STUD", "STUD8", "RAZZ", "O8", "O8/STUD8", "HORSE", "27TD", "BADUGI", "TRIPLE DRAW MIX", "8-GAME", "9-GAME", "TORSE"]);

/** The share of the field still in when the starting stack is `r` big blinds (more than 1 early on: everyone's in). */
export function shareLeft(r: number, limit: boolean): number {
  const [a, b] = limit ? [11.9, 63.8] : [19.9, 149.8];
  return (-a + Math.sqrt(a * a + 4 * b * Math.max(0, r))) / (2 * b);
}

/** The level (from 1) the money is guessed to come in, or null (a heads-up bracket, or not within the sheet). */
export function estimatedCashLevel(e: Pick<EventDef, "game" | "levels" | "startingStack" | "placesPaid" | "expectedEntries" | "rounds">): number | null {
  if (e.rounds || e.expectedEntries <= 0) return null;
  const paidShare = e.placesPaid / e.expectedEntries;
  const limit = LIMIT_GAMES.has(e.game);
  for (let i = 0; i < e.levels.length; i++) {
    const l = e.levels[i]!;
    // Bomb pots have no blinds: two and a half antes make a pot's start, as the bots size it.
    const unit = l.bigBlind > 0 ? l.bigBlind : l.ante * 2.5;
    if (unit <= 0) continue;
    if (shareLeft(e.startingStack / unit, limit) <= paidShare) return i + 1;
  }
  return null;
}

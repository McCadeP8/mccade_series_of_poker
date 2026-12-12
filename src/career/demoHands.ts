/**
 * Hand records made by bots, as if you'd played them: every game, at a
 * six-handed table, stacks from short to deep, with you (seat 0) played by a
 * bot of your own. For the analytics' tests, and for trying the stats pages
 * out with plenty of data (`makeDemoRows` from the browser console).
 */
import { legalActions } from "../engine/betting";
import { actInHand, dealHand, finishHand, isHandOver, type Hand } from "../engine/hand";
import { buildHandLog } from "../engine/handLog";
import type { GameKind } from "../engine/games";
import { isStud } from "../engine/stud";
import { createRng } from "../engine/rng";
import { botView } from "../bots/botInput";
import { chooseSkilledAction } from "../bots/skilledBot";
import { createPlayers, type Player } from "../players/createPlayer";
import { handRow, type HandRow } from "./handRows";

/** Limit games are dealt limit; Omaha pot-limit; the rest no-limit. */
const LIMIT = new Set<GameKind>(["stud", "stud8", "studHL", "razz", "razz27", "triple27", "tripleA5", "badugi", "badeucy", "badacey", "omaha8"]);

function deal(game: GameKind, stacks: number[], button: number, seed: number): Hand {
  if (isStud(game)) return dealHand({ stacks, button, smallBlind: 10, bigBlind: 40, ante: 8, bringIn: 10, anteType: "each", limit: true, game, seed });
  const limit = LIMIT.has(game);
  const omaha = game === "omaha" || game === "omaha5" || game === "bigO" || game === "omaha8";
  return dealHand({
    stacks,
    button,
    smallBlind: 20,
    bigBlind: 40,
    ante: limit ? 0 : 40,
    anteType: "bigBlind",
    game,
    seed,
    ...(limit ? { limit: true } : omaha ? { potLimit: true } : {}),
  });
}

/** The players the demo tables are drawn from (the same for a seed). */
export const demoPlayers = (seed = 1, count = 80): Player[] => createPlayers(count, createRng(seed ^ 0x5bd1e995));

/**
 * `count` hands of a game, from your seat. Stacks are drawn fresh each hand
 * (8 to 150 big blinds), so every depth turns up; the five opponents change
 * every 25 hands, drawn from `opponents` (the player pool, or `demoPlayers`).
 */
export function makeDemoRows(game: GameKind, count: number, seed = 1, opponents: readonly Player[] = demoPlayers(seed)): HandRow[] {
  const rng = createRng(seed);
  const you = createPlayers(1, createRng(seed ^ 0x2545f491))[0]!;
  let players: Player[] = [you];
  let names: string[] = [];
  const rows: HandRow[] = [];
  const bb = 40;
  for (let h = 0; h < count; h++) {
    if (h % 25 === 0) {
      const picked = new Set<number>();
      while (picked.size < Math.min(5, opponents.length)) picked.add(Math.floor(rng() * opponents.length));
      players = [you, ...[...picked].map((i) => opponents[i]!)];
      names = ["You", ...players.slice(1).map((p) => `${p.firstName} ${p.lastName}`)];
    }
    const stacks = names.map(() => Math.round((8 + rng() * rng() * 142) * bb));
    let hand = deal(game, stacks, h % 6, (seed * 7919 + h) >>> 0);
    for (let guard = 0; guard < 400 && !isHandOver(hand); guard++) {
      const legal = legalActions(hand.betting);
      if (!legal) break;
      const action = chooseSkilledAction(botView(hand, legal.seat), legal, players[legal.seat]!.skills, rng, { equityTrials: 12 });
      hand = actInHand(hand, action);
    }
    if (!isHandOver(hand)) continue;
    const result = finishHand(hand);
    const label = `1.${h + 1}`;
    const log = buildHandLog(hand, result, {
      handId: `demo-${game}-${seed}-${h}`,
      gameId: `demo-${game}`,
      handNumber: h + 1,
      level: 1 + Math.floor(h / 60),
      label,
      players: names.map((name, i) => ({ name, tableSeat: i, isHero: i === 0 })),
    });
    const startStack = stacks[0]!;
    rows.push(
      handRow(hand, result, 0, startStack, result.finalStacks[0]!, {
        label,
        clockMs: h * 90_000,
        level: 1 + Math.floor(h / 60),
        day: 1,
        entry: 1,
        playersLeft: 6,
        averageStack: stacks.reduce((a, b) => a + b, 0) / 6,
        icm: null,
        names,
        log,
      }),
    );
  }
  return rows;
}

/** Every game the analytics know, for a full demo. */
export const DEMO_GAMES: readonly GameKind[] = ["holdem", "omaha", "omaha8", "stud", "stud8", "razz", "triple27", "draw27", "badugi", "badeucy", "draw5"];

/**
 * How long a bot takes to act, in milliseconds. Real players are quick with
 * easy folds and slow with big decisions, so the time grows with what is at
 * stake: the street, the share of the stack it costs, and whether the action
 * itself is big (a raise or an all-in). Each player has their own tempo, and
 * now and then someone tanks into their time bank.
 */
import type { Action, BettingState, LegalActions } from "../engine/betting";
import { paceOf, type GameKind } from "../engine/games";

export interface ThinkInput {
  readonly betting: BettingState;
  readonly legal: LegalActions;
  readonly action: Action;
  /** The player's personal speed: 1 is average, 0.7 quick, 1.4 slow. */
  readonly tempo: number;
  /** Bank left, so a tank never runs a bot out of time. */
  readonly bankLeft: number;
  readonly delay: number;
  readonly rng: () => number;
  /** The game: Omaha's extra cards (and hi-lo's two halves) take longer to read. Hold'em if missing. */
  readonly game?: GameKind;
}

/** Overall speed of bot thinking, tuned so play runs about 30 hands an hour. */
const PACE = 1.8;

/** Stud: third street plays like preflop, fourth like the flop, and so on (seventh like the river). */
const STREET_FACTOR = { preflop: 1, flop: 1.25, turn: 1.45, river: 1.7, third: 1, fourth: 1.2, fifth: 1.35, sixth: 1.5, seventh: 1.7 } as const;

export function thinkTime({ betting, legal, action, tempo, bankLeft, delay, rng, game }: ThinkInput): number {
  // A draw: pick what to throw (a beat longer for a hard choice: break a made hand or not), and wait for the cards.
  if (action.type === "draw") {
    const n = action.discard.length;
    const seconds = n === 0 ? 2 : n === 1 ? 2.6 : 2.2;
    const ms = seconds * tempo * Math.exp(gaussian(rng) * 0.3) * PACE * 1000 * paceOf(game, betting.limit).think.postflop;
    return Math.round(Math.max(400, Math.min(ms, delay + bankLeft - 1000)));
  }
  const me = betting.players[legal.seat]!;
  const stack = Math.max(1, me.stack);
  const pot = betting.players.reduce((sum, p) => sum + p.totalCommitted, 0);
  const street = STREET_FACTOR[betting.street];
  // How much of the stack is on the line, 0 to 1.
  const stake = Math.min(1, Math.max(legal.callAmount, action.type === "raise" || action.type === "bet" ? action.to - me.committed : 0) / stack);
  const easyFold = action.type === "fold" && betting.street === "preflop" && stake < 0.15;

  let seconds = easyFold ? 1.5 : action.type === "check" ? 2 : 2.8;
  seconds *= street;
  const pace = paceOf(game, betting.limit).think;
  seconds *= betting.street === "preflop" || betting.street === "third" ? pace.preflop : pace.postflop;
  if (action.type === "raise" || action.type === "bet") seconds += 1.5;
  seconds += stake * 9; // a call for your tournament life is not instant
  if (pot > stack * 0.5 && !easyFold) seconds += 2;
  // Log-normal noise: mostly near the mean, sometimes a lot longer.
  const noise = Math.exp((gaussian(rng) * 0.35));
  let ms = seconds * tempo * noise * PACE * 1000;

  // A tank: a big decision, now and then, goes deep into the time bank.
  if (stake > 0.35 && rng() < 0.06) ms = delay + rng() * Math.min(45_000, bankLeft * 0.2);

  // Never time out: leave a second in hand.
  return Math.round(Math.max(400, Math.min(ms, delay + bankLeft - 1000)));
}

/** A player's tempo from their id: steady, so the same player is always quick or slow. */
export function tempoFor(id: number): number {
  const x = Math.sin(id * 12.9898 + 78.233) * 43758.5453;
  const u = x - Math.floor(x);
  return 0.7 + u * 0.7;
}

function gaussian(rng: () => number): number {
  const u = Math.max(1e-9, rng());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

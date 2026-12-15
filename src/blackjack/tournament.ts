/**
 * The Blackjack Tournament (a Quick Tournament): 10,122 players, $100 each,
 * ten rounds at tables of seven.
 *
 * - Every round is 29 hands with fresh chips (1,000 in round 1, up to 10,000
 *   at the final table). The button moves one seat every hand, so in a full
 *   table everyone bets first four times in the first 28 hands.
 * - Hands 1 to 28: the bets go down in order from the button, everyone seeing
 *   the bets before theirs, then the hand is dealt and played out in the same
 *   order, the dealer plays, and the hand is settled before the next.
 * - Hand 29 is played in the dark: everyone bets and plays without seeing
 *   anyone else's bet or cards. All is shown when the dealer is done.
 * - The top three at each table go on (or the last three with chips, if a
 *   table gets that far), plus a few wildcards to fill the next round's
 *   tables: the 4th-place finishers with the most chips.
 * - Players level in chips across 3rd place (or across the last wildcard, or
 *   for any place at the final table) play a sudden-death hand: blind bets,
 *   played in the dark, each from the tied chips. Most chips after it wins; level
 *   again, they play again.
 * - The final table plays for 1st to 7th; everyone knocked out from round 3 on is paid.
 *
 * Pure functions on plain data, like the game itself (`blackjack.ts`).
 */
import { createRng, type Rng } from "../engine/rng";
import type { Card } from "../engine/cards";
import type { Player } from "../players/createPlayer";
import {
  botInsurance,
  botMove,
  deal,
  decideInsurance,
  handValue,
  legalMoves,
  newShoe,
  play,
  SEATS,
  shoeAfter,
  type BjAction,
  type BjRound,
  type Shoe,
} from "./blackjack";

// ------------------------------------------------------------------ the structure

export interface BjtRound {
  readonly round: number;
  readonly tables: number;
  readonly players: number;
  /** Wildcards that go on to the next round besides each table's top three. */
  readonly wildcards: number;
  /** Everyone's chips at the start of the round. */
  readonly chips: number;
  readonly min: number;
  /** No most: you may bet all your chips. A computer player's bets are sized against this (half the starting chips). */
  readonly scale: number;
}

const ROWS = [
  [1, 1446, 10122, 2, 1000, 10],
  [2, 620, 4340, 2, 2000, 20],
  [3, 266, 1862, 0, 3000, 30],
  [4, 114, 798, 1, 4000, 40],
  [5, 49, 343, 0, 5000, 50],
  [6, 21, 147, 0, 6000, 60],
  [7, 9, 63, 1, 7000, 70],
  [8, 4, 28, 2, 8000, 80],
  [9, 2, 14, 1, 9000, 90],
  [10, 1, 7, 0, 10000, 100],
] as const;
/** The ten rounds. Bets are any multiple of the minimum, up to all your chips. */
export const BJT_ROUNDS: readonly BjtRound[] = ROWS.map(([round, tables, players, wildcards, chips, min]) => ({ round, tables, players, wildcards, chips, min, scale: chips / 2 }));
export const LAST_ROUND = BJT_ROUNDS.length;
export const FIELD = BJT_ROUNDS[0]!.players;
export const HANDS = 29;
/** Who go on from each table. */
export const ADVANCE = 3;
export const ENTRY = 100;
/** Paid to everyone knocked out in a round (by round, 1 to 9). */
export const LOSER_PRIZE = [0, 0, 150, 250, 400, 750, 1500, 3000, 6000] as const;
/** The final table, 1st to 7th. */
export const FINAL_PRIZE = [200_000, 90_000, 55_000, 38_000, 28_000, 21_000, 16_750] as const;

/** Players knocked out in a round (rounds 1 to 9): the round's field less those who go on. */
export const losersIn = (round: number) => BJT_ROUNDS[round - 1]!.players - BJT_ROUNDS[round]!.players;
export const PRIZE_POOL = BJT_ROUNDS.slice(0, -1).reduce((n, r) => n + losersIn(r.round) * LOSER_PRIZE[r.round - 1]!, 0) + FINAL_PRIZE.reduce((a, b) => a + b, 0);
export const PAID = BJT_ROUNDS[2]!.players;

/** What a finish pays: knocked out in `round` (1 to 9), or `place` at the final table. */
export const prizeFor = (round: number, place?: number) => (round >= LAST_ROUND ? FINAL_PRIZE[(place ?? 7) - 1]! : LOSER_PRIZE[round - 1]!);

// ------------------------------------------------------------------ how they play

export type Quirk = "none" | "neverBust" | "dealer" | "insurance" | "timid";

export interface BjtStyle {
  /** A word for how they play (on their plate). */
  readonly label: string;
  /** Their usual bet, as a share of half the round's starting chips. */
  readonly base: number;
  /** How far a bet strays from the usual (a share of it). */
  readonly swing: number;
  /** Bet up after a loss (chasing) or after a win (pressing): a share added. */
  readonly chase: number;
  readonly press: number;
  /** How often they bet (and double) for the standings late in a round. */
  readonly awareness: number;
  /** How often they slip on a close call (see `botMove`). */
  readonly mistakes: number;
  readonly quirk: Quirk;
}

const QUIRK_NOTE: Record<Quirk, string> = {
  none: "",
  neverBust: "never hits a stiff hand",
  dealer: "plays like the dealer: hits to 17",
  insurance: "always takes insurance",
  timid: "rarely doubles or splits",
};

/** A pool player's Blackjack: from their skills (bet size from aggression and bet sizing, mistakes from accuracy, the standings from ICM sense). */
export function styleOf(p: Player): BjtStyle {
  const k = (name: keyof Player["skills"]) => (p.skills[name] ?? 50) / 100;
  const h = mix(p.id, 77);
  const roll = (h % 1000) / 1000;
  const quirk: Quirk = roll < 0.07 ? "neverBust" : roll < 0.11 ? "dealer" : roll < 0.21 ? "insurance" : roll < 0.29 ? "timid" : "none";
  const agg = k("aggression") * 0.6 + k("betSizing") * 0.4;
  const wild = p.style === "maniac" ? 0.25 : p.style === "nit" || p.style === "weak-tight" ? -0.12 : 0;
  const base = Math.max(0.03, Math.min(0.95, 0.04 + agg * agg * 0.55 + wild));
  const chase = k("tilt") * 0.9;
  const press = p.style === "loose-aggressive" || p.style === "maniac" ? 0.5 : k("aggression") * 0.3;
  const awareness = 0.2 + (k("icmAwareness") * 0.6 + k("adaptability") * 0.4) * 0.75;
  const mistakes = 0.05 + (1 - k("accuracy")) * 0.4;
  const label =
    base >= 0.45 ? "Bomber"
    : base <= 0.1 ? "Grinder"
    : awareness >= 0.75 && mistakes <= 0.15 ? "Shark"
    : chase >= 0.55 ? "Chaser"
    : press >= 0.4 ? "Presser"
    : "Steady";
  return { label, base, swing: 0.25 + k("betSizing") * 0.45, chase, press, awareness, mistakes, quirk };
}

/** How they play, in a line (the plate's tooltip). */
export function styleNote(s: BjtStyle): string {
  const bets = s.base >= 0.45 ? "bets big" : s.base <= 0.1 ? "bets small" : s.base >= 0.25 ? "bets on the high side" : "bets middling";
  const moves = [s.chase >= 0.55 ? "chases losses" : "", s.press >= 0.4 ? "presses wins" : "", s.awareness >= 0.7 ? "watches the standings" : s.awareness <= 0.35 ? "ignores the standings" : ""].filter(Boolean);
  return [`${s.label}: ${bets}`, ...moves, QUIRK_NOTE[s.quirk]].filter(Boolean).join(", ");
}

/** What a player sees when it's their turn to bet. */
export interface BetView {
  /** Their chips before the bet. */
  readonly chips: number;
  readonly min: number;
  /** Half the round's starting chips: what bets are sized against. */
  readonly scale: number;
  /** Hands left in the round, this one included. */
  readonly handsLeft: number;
  /** Everyone else still in: chips before this hand, and the bet if they've bet already and it's on show. */
  readonly others: readonly { readonly chips: number; readonly bet: number | null }[];
  /** What they won or lost on their last hand. */
  readonly lastNet: number;
  /** The places that go on (3; 1 at the final table, where 1st is what counts). */
  readonly places: number;
}

/** The most a player may bet with these chips (all of them, to a multiple of the minimum), or 0 if they can't bet at all. */
export const betCap = (chips: number, min: number) => Math.floor(chips / min) * min;

/**
 * A computer player's bet. Mostly their usual size (more after a loss for a
 * chaser, after a win for a presser); in the last six hands, if they watch
 * the standings, a bet for the standings instead. Ahead: the minimum when
 * the lead is safe, a bet close to the chaser's (ahead whether both win or
 * both lose), and on the last hand in the dark enough to cover the chaser
 * going all in. Behind: enough to pass even if the leader wins too, or the
 * minimum when the leader has bet big and a loss would drop them behind;
 * all in on the last hand.
 */
export function chooseBet(s: BjtStyle, v: BetView, rng: Rng): number {
  const { min, scale } = v;
  const cap = betCap(v.chips, min);
  if (cap < min) return 0;
  const fit = (x: number, up = false) => Math.max(min, Math.min(cap, (up ? Math.ceil(x / min) : Math.round(x / min)) * min));
  if (v.handsLeft <= 6 && rng() < s.awareness) {
    const ranked = [...v.others].sort((a, b) => b.chips - a.chips);
    // The one to stay ahead of, or to pass: the first player outside the places, counting yourself in.
    const rival = ranked[v.places - 1];
    if (!rival || rival.chips === 0) return min; // through already
    const lead = v.chips - rival.chips;
    const last = v.handsLeft === 1;
    if (lead > 0) {
      if (last) {
        // In the dark, assume they bet everything. Out of reach even if they double up: the minimum.
        if (v.chips - min > rival.chips * 2) return min;
        // Otherwise cover it: still ahead if you both win (and if they lose all in, they're out).
        return fit(rival.chips * 2 - v.chips + min, true);
      }
      if (rival.bet !== null) {
        // Their bet is down: bet close enough to it that you stay ahead whether you both win or both lose
        // (the same dealer settles both hands, so that's what usually happens).
        return fit(Math.max(min, rival.bet - lead + min), true);
      }
      // They bet after you: what they could win back in the hands left, at about a big bet a hand.
      const threat = Math.min(rival.chips, scale) * (1 + v.handsLeft * 0.5);
      if (lead > threat) return min;
      // Keep it small and don't hand them a swing: never more than half your lead.
      return fit(Math.max(min, Math.min(s.base * scale, lead / 2)));
    }
    // Behind (or level).
    // The last hand, in the dark: everything. Only passing them counts, and the bigger the bet the more a win passes by.
    if (last) return cap;
    if (rival.bet !== null && v.handsLeft <= 3) {
      // They've bet big: go low. If they lose it, a minimum bet has you past them win or lose.
      if (rival.bet >= scale && rival.chips - rival.bet < v.chips - min) return min;
      // Otherwise bet to pass them even if they win theirs too.
      return fit(rival.chips + rival.bet - v.chips + min, true);
    }
    const need = rival.chips - v.chips + min;
    return fit(Math.max(need / Math.max(1, v.handsLeft - 1), s.base * scale), true);
  }
  let share = s.base * (1 + (rng() * 2 - 1) * s.swing);
  if (v.lastNet < 0) share *= 1 + s.chase;
  else if (v.lastNet > 0) share *= 1 + s.press;
  return fit(share * scale);
}

/**
 * A computer player's play: the book with their slips (`botMove`), their
 * quirk, and on the last hand, a double whenever only a double gets them
 * through (`mustDouble`).
 */
export function choosePlay(s: BjtStyle, hand: readonly Card[], up: Card, moves: readonly BjAction[], mustDouble: boolean, rng: Rng): BjAction {
  const { total, soft } = handValue(hand);
  if (mustDouble && moves.includes("double") && total <= 19) return "double";
  switch (s.quirk) {
    case "dealer":
      return total < 17 ? "hit" : "stand";
    case "neverBust": {
      const m = botMove(hand, up, moves, s.mistakes, rng);
      return !soft && total >= 12 && (m === "hit" || m === "double") ? "stand" : m;
    }
    case "timid": {
      const m = botMove(hand, up, moves.filter((x) => x !== "split" || handValue(hand.slice(0, 1)).total === 11), s.mistakes, rng);
      return m === "double" && total !== 11 ? "hit" : m;
    }
    default:
      return botMove(hand, up, moves, s.mistakes, rng);
  }
}

export const chooseInsurance = (s: BjtStyle, hand: readonly Card[], rng: Rng) => s.quirk === "insurance" || botInsurance(hand, s.mistakes, rng);

// ------------------------------------------------------------------ a table

export interface TableState {
  readonly round: number;
  /** Who sits where: field numbers by seat (null: an empty seat). */
  readonly ids: readonly (number | null)[];
  readonly chips: readonly number[];
  /** The hand each seat went out on (0: still in). */
  readonly outOn: readonly number[];
  /** Chips before the hand they went out on (ranks those out on the same hand). */
  readonly outChips: readonly number[];
  /** The hand to play next, 1 to 29 (30 once all are played). */
  readonly hand: number;
  /** The seat that bets and acts first this hand. */
  readonly button: number;
  readonly shoe: Shoe;
  readonly lastNet: readonly number[];
  /** A sudden-death table: one hand, blind bets, in the dark. */
  readonly tiebreak?: boolean;
}

export const roundOf = (t: TableState) => BJT_ROUNDS[t.round - 1]!;

export function newTable(round: number, ids: readonly (number | null)[], seed: number): TableState {
  const cfg = BJT_ROUNDS[round - 1]!;
  const seated = ids.flatMap((id, i) => (id === null ? [] : [i]));
  return {
    round,
    ids,
    chips: ids.map((id) => (id === null ? 0 : cfg.chips)),
    outOn: ids.map(() => 0),
    outChips: ids.map(() => 0),
    hand: 1,
    button: seated[mix(seed, 3) % seated.length]!,
    shoe: newShoe(mix(seed, 5)),
    lastNet: ids.map(() => 0),
  };
}

export const isIn = (t: TableState, seat: number) => t.ids[seat] !== null && t.ids[seat] !== undefined && t.outOn[seat] === 0;
export const activeSeats = (t: TableState) => t.ids.flatMap((_, i) => (isIn(t, i) ? [i] : []));
/** The places that go on from this table (1 at the final table: the winner). */
export const placesOf = (t: TableState) => (t.round >= LAST_ROUND ? 1 : ADVANCE);
export const isOver = (t: TableState) => (t.tiebreak ? t.hand > HANDS : t.hand > HANDS || activeSeats(t).length <= placesOf(t));
/** The last hand: bets and play in the dark. */
export const isSecret = (t: TableState) => t.hand === HANDS || !!t.tiebreak;
/** Everyone still in, from the button round. */
export const bettingOrder = (t: TableState) => Array.from({ length: SEATS }, (_, k) => (t.button + k) % SEATS).filter((i) => isIn(t, i));

export function betView(t: TableState, seat: number, bets: readonly (number | null)[]): BetView {
  const cfg = roundOf(t);
  const secret = isSecret(t);
  return {
    chips: t.chips[seat]!,
    min: cfg.min,
    scale: cfg.scale,
    // A sudden-death hand is bet by feel (the usual size), not for the standings.
    handsLeft: t.tiebreak ? HANDS : HANDS - t.hand + 1,
    others: activeSeats(t)
      .filter((i) => i !== seat)
      .map((i) => ({ chips: t.chips[i]!, bet: secret ? null : (bets[i] ?? null) })),
    lastNet: t.lastNet[seat]!,
    places: placesOf(t),
  };
}

/** On the last hand: this bet can't get them through with an even-money win, but a doubled win would. */
export function mustDouble(t: TableState, seat: number, bet: number): boolean {
  if (t.hand !== HANDS || t.tiebreak) return false;
  const rival = activeSeats(t)
    .filter((i) => i !== seat)
    .map((i) => t.chips[i]!)
    .sort((a, b) => b - a)[placesOf(t) - 1];
  if (rival === undefined) return false;
  const need = rival - t.chips[seat]! + 1;
  return need > bet && need <= bet * 2;
}

/** The table once a hand is settled: chips, who's out, and the button on to the next player still in. */
export function afterHand(t: TableState, r: BjRound): TableState {
  const cfg = roundOf(t);
  const chips = t.chips.map((c, i) => (r.seats[i] ? r.chips[i]! : c));
  const outOn = t.outOn.map((o, i) => (o === 0 && t.ids[i] !== null && chips[i]! < cfg.min ? t.hand : o));
  const outChips = t.outChips.map((o, i) => (outOn[i] === t.hand && t.outOn[i] === 0 ? t.chips[i]! : o));
  const lastNet = t.chips.map((c, i) => (r.seats[i] ? chips[i]! - c : 0));
  let button = t.button;
  for (let k = 1; k <= SEATS; k++) {
    const seat = (t.button + k) % SEATS;
    if (t.ids[seat] !== null && outOn[seat] === 0) {
      button = seat;
      break;
    }
  }
  return { ...t, chips, outOn, outChips, lastNet, button, hand: t.hand + 1, shoe: shoeAfter(r) };
}

/** Seats best first: those still in by chips, then those out, the later out first (the same hand: more chips first). */
export function standings(t: TableState): number[] {
  return t.ids
    .flatMap((id, i) => (id === null ? [] : [i]))
    .sort((a, b) => {
      const ia = t.outOn[a] === 0;
      const ib = t.outOn[b] === 0;
      if (ia !== ib) return ia ? -1 : 1;
      if (ia) return t.chips[b]! - t.chips[a]! || a - b;
      return t.outOn[b]! - t.outOn[a]! || t.outChips[b]! - t.outChips[a]! || a - b;
    });
}

/** The bets for a hand, computer players only (`styles` by seat; null for a seat they don't play). */
export function botBets(t: TableState, styles: readonly (BjtStyle | null)[], rng: Rng): (number | null)[] {
  const bets: (number | null)[] = t.ids.map(() => null);
  for (const seat of bettingOrder(t)) {
    const s = styles[seat];
    if (s) bets[seat] = chooseBet(s, betView(t, seat, bets), rng) || null;
  }
  return bets;
}

/** One move for the computer player whose turn it is. */
export function botStep(t: TableState, r: BjRound, s: BjtStyle, rng: Rng): BjRound {
  const seat = r.turn!.seat;
  if (r.phase === "insurance") return decideInsurance(r, chooseInsurance(s, r.seats[seat]!.hands[0]!.cards, rng));
  const h = r.seats[seat]!.hands[r.turn!.hand]!;
  const first = r.seats[seat]!.hands[0]!;
  return play(r, choosePlay(s, h.cards, r.dealer[0]!, legalMoves(r), mustDouble(t, seat, first.bet - (first.doubled ? first.bet / 2 : 0)), rng));
}

export const dealHand = (t: TableState, bets: readonly (number | null)[]) => {
  const cfg = roundOf(t);
  return deal(t.shoe, bets, t.chips, t.button, { min: cfg.min, max: Infinity });
};

/** A whole hand with computer players in every seat still in. */
export function playHandAuto(t: TableState, styles: readonly (BjtStyle | null)[], rng: Rng): TableState {
  const bets = botBets(t, styles, rng);
  if (!bets.some((b) => b)) return { ...t, hand: HANDS + 1 };
  let r = dealHand(t, bets);
  for (let guard = 0; r.phase !== "done" && guard < 500; guard++) r = botStep(t, r, styles[r.turn!.seat]!, rng);
  return afterHand(t, r);
}

/** Plays a table out to the end of the round. */
export function finishTable(t: TableState, styles: readonly (BjtStyle | null)[], rng: Rng): TableState {
  let s = t;
  while (!isOver(s)) s = playHandAuto(s, styles, rng);
  return s;
}

/** A table's result: field numbers best first, and their chips at the end (those out: 0). */
export interface TableResult {
  readonly ranking: readonly number[];
  readonly chips: readonly number[];
  /** Ties settled by sudden death, each as it finished. */
  readonly ties?: readonly (readonly number[])[];
}
export function resultOf(t: TableState): TableResult {
  const order = standings(t);
  return { ranking: order.map((i) => t.ids[i]!), chips: order.map((i) => (t.outOn[i] === 0 ? t.chips[i]! : 0)) };
}

// ------------------------------------------------------------------ the field

export interface Entrant {
  readonly name: string;
  readonly country: string;
  readonly colors: { readonly main: string; readonly accent: string };
  /** null for you. */
  readonly style: BjtStyle | null;
  /** Pool id (0: you). */
  readonly poolId: number;
}

/** A seed from several numbers. */
export function mix(...xs: number[]): number {
  let h = 0x811c9dc5;
  for (const x of xs) {
    h = Math.imul(h ^ (x >>> 0), 0x01000193);
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d);
    h ^= h >>> 12;
  }
  return h >>> 0;
}

function shuffled<T>(xs: readonly T[], rng: Rng): T[] {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/** The pool players in the field (10,121 of them, as pool ids), drawn by the tournament's seed. You are field number 0. */
export function drawFieldIds(poolIds: readonly number[], seed: number): number[] {
  return shuffled(poolIds, createRng(mix(seed, 1))).slice(0, FIELD - 1);
}

export function entrantsOf(pool: readonly Player[], fieldIds: readonly number[], hero: Omit<Entrant, "style" | "poolId">): Entrant[] {
  const byId = new Map(pool.map((p) => [p.id, p]));
  return [
    { ...hero, style: null, poolId: 0 },
    ...fieldIds.map((id) => {
      const p = byId.get(id)!;
      return { name: `${p.firstName} ${p.lastName}`, country: p.country, colors: p.colors, style: styleOf(p), poolId: id };
    }),
  ];
}

/** A round's tables: its players shuffled into tables of seven (field numbers by seat). */
export function seatTables(players: readonly number[], round: number, seed: number): number[][] {
  const order = shuffled(players, createRng(mix(seed, round, 11)));
  const tables: number[][] = [];
  for (let i = 0; i < order.length; i += SEATS) tables.push(order.slice(i, i + SEATS));
  return tables;
}

export const tableSeed = (seed: number, round: number, table: number) => mix(seed, round, table, 23);

/** Plays one table of computer players through a round. */
export function simulateTable(entrants: readonly Entrant[], round: number, ids: readonly number[], seed: number): TableResult {
  const t = newTable(round, ids, seed);
  const settled = settleTable(resultOf(finishTable(t, ids.map((id) => entrants[id]!.style), createRng(mix(seed, 9)))), { entrants, round, seed, played: {} });
  if ("need" in settled) throw new Error("A computer table can't need you");
  return settled.result;
}

/** Who go on from a round: each table's top three, then the wildcards (the 4th places with the most chips). */
export function whoGoesOn(round: number, results: readonly TableResult[], ctx: TieContext): GoesOn | { readonly need: TieNeed } {
  const cfg = BJT_ROUNDS[round - 1]!;
  const next = results.flatMap((r) => r.ranking.slice(0, ADVANCE));
  const rng = createRng(mix(ctx.seed, round, 31));
  let fourths = results
    .filter((r) => r.ranking.length > ADVANCE)
    .map((r) => ({ id: r.ranking[ADVANCE]!, chips: r.chips[ADVANCE]!, tie: rng() }))
    .sort((a, b) => b.chips - a.chips || a.tie - b.tie);
  // Level across the last wildcard (with chips to play for): sudden death among them.
  const w = cfg.wildcards;
  let wildTie: number[] | undefined;
  if (w > 0 && fourths.length > w && fourths[w - 1]!.chips > 0 && fourths[w]!.chips === fourths[w - 1]!.chips) {
    const level = fourths[w - 1]!.chips;
    const start = fourths.findIndex((f) => f.chips === level);
    const group = fourths.filter((f) => f.chips === level).map((f) => f.id);
    const settled = breakTie(group, level, [w - start], "wildcard", { ...ctx, round });
    if ("need" in settled) return settled;
    wildTie = settled.order;
    const byId = new Map(fourths.map((f) => [f.id, f]));
    fourths = [...fourths.slice(0, start), ...settled.order.map((id) => byId.get(id)!), ...fourths.slice(start + group.length)];
  }
  const wildcards = fourths.slice(0, w).map((f) => f.id);
  return { next: [...next, ...wildcards], wildcards, wildTie };
}

export interface GoesOn {
  readonly next: number[];
  readonly wildcards: number[];
  /** A wildcard tie settled by sudden death, as it finished. */
  readonly wildTie?: number[];
}

// ------------------------------------------------------------------ sudden death

/** Chips after each sudden-death hand played so far, by the hand's key: the ones you play are kept here. */
export type Played = Readonly<Record<string, Readonly<Record<number, number>>>>;

export interface TieContext {
  readonly entrants: readonly Entrant[];
  readonly round: number;
  readonly seed: number;
  readonly played: Played;
}

/** A sudden-death hand you're in that hasn't been played: its key, who's in it, and the chips each starts with. */
export interface TieNeed {
  readonly key: string;
  readonly ids: readonly number[];
  readonly chips: number;
  /** "place" (at a table) or "wildcard". */
  readonly what: string;
  /** How many of them go through (or, at the final table, 0: every place counts). */
  readonly spots: number;
}

export const tieKey = (round: number, what: string, ids: readonly number[], attempt: number) => `${round}|${what}|${attempt}|${[...ids].sort((a, b) => a - b).join(",")}`;
const hashText = (s: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
};

/** Seats at a sudden-death table, round the arc from the middle. */
const TIE_SEATS = [3, 1, 5, 0, 6, 2, 4];

/** The sudden-death tables for a tie (seven at most at each; yours, with you, first), everyone with the tied chips. */
export function tiebreakTables(ids: readonly number[], chips: number, round: number, key: string): TableState[] {
  const order = [...ids].sort((a, b) => (a === 0 ? -1 : b === 0 ? 1 : a - b));
  const tables: TableState[] = [];
  for (let i = 0; i < order.length; i += SEATS) {
    const seats: (number | null)[] = new Array(SEATS).fill(null);
    order.slice(i, i + SEATS).forEach((id, k) => (seats[TIE_SEATS[k]!] = id));
    const t = newTable(round, seats, mix(hashText(key), i));
    tables.push({ ...t, chips: seats.map((id) => (id === null ? 0 : chips)), hand: HANDS, tiebreak: true });
  }
  return tables;
}

/** Chips after a sudden-death hand, by field number: computer players' tables played here; yours (if any) given as played. */
export function tiebreakAfter(need: Pick<TieNeed, "key" | "ids" | "chips">, round: number, entrants: readonly Entrant[], yours?: TableState): Record<number, number> {
  const rng = createRng(hashText(need.key));
  const after: Record<number, number> = {};
  for (const t of tiebreakTables(need.ids, need.chips, round, need.key)) {
    const played = t.ids.includes(0) ? yours! : playHandAuto(t, t.ids.map((id) => (id === null ? null : entrants[id]!.style)), rng);
    played.ids.forEach((id, s) => {
      if (id !== null) after[id] = played.chips[s]!;
    });
  }
  return after;
}

/**
 * Orders tied players by sudden death: one hand (blind bets, in the dark),
 * each from the tied chips, most chips after it first. Any still level across
 * a cut that matters (`cuts`: the first c of the group go through) play again.
 * Needs you when you're in a hand not yet played.
 */
export function breakTie(ids: readonly number[], chips: number, cuts: readonly number[], what: string, ctx: TieContext, attempt = 0): { readonly order: number[] } | { readonly need: TieNeed } {
  const key = tieKey(ctx.round, what, ids, attempt);
  let after = ctx.played[key];
  if (!after) {
    if (ids.includes(0)) return { need: { key, ids, chips, what, spots: cuts.length === 1 ? cuts[0]! : 0 } };
    after = tiebreakAfter({ key, ids, chips }, ctx.round, ctx.entrants);
  }
  const got = after;
  const sorted = [...ids].sort((a, b) => got[b]! - got[a]! || a - b);
  const order: number[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && got[sorted[j + 1]!] === got[sorted[i]!]) j++;
    const inner = cuts.filter((c) => c > i && c <= j).map((c) => c - i);
    if (j > i && inner.length && attempt < 12) {
      const sub = breakTie(sorted.slice(i, j + 1), chips, inner, what, ctx, attempt + 1);
      if ("need" in sub) return sub;
      order.push(...sub.order);
    } else order.push(...sorted.slice(i, j + 1));
    i = j + 1;
  }
  return { order };
}

/** Ties that matter at the end of a table: players with chips, level across 3rd place (at the final table, level anywhere). */
export function tableTies(res: TableResult, round: number): { start: number; ids: number[]; chips: number; cuts: number[] }[] {
  const ties: { start: number; ids: number[]; chips: number; cuts: number[] }[] = [];
  for (let i = 0; i < res.ranking.length; ) {
    let j = i;
    while (j + 1 < res.ranking.length && res.chips[j + 1] === res.chips[i]) j++;
    if (j > i && res.chips[i]! > 0) {
      const ids = res.ranking.slice(i, j + 1);
      if (round >= LAST_ROUND) ties.push({ start: i, ids, chips: res.chips[i]!, cuts: ids.slice(1).map((_, k) => k + 1) });
      else if (i < ADVANCE && j >= ADVANCE) ties.push({ start: i, ids, chips: res.chips[i]!, cuts: [ADVANCE - i] });
    }
    i = j + 1;
  }
  return ties;
}

/** A table's result with its ties that matter settled by sudden death (or the hand you need to play). */
export function settleTable(res: TableResult, ctx: TieContext): { readonly result: TableResult } | { readonly need: TieNeed } {
  const ranking = [...res.ranking];
  const ties: number[][] = [];
  for (const tie of tableTies(res, ctx.round)) {
    const settled = breakTie(tie.ids, tie.chips, tie.cuts, "place", ctx);
    if ("need" in settled) return settled;
    ranking.splice(tie.start, tie.ids.length, ...settled.order);
    ties.push(settled.order);
  }
  return { result: ties.length ? { ...res, ranking, ties } : res };
}

// ------------------------------------------------------------------ your tournament, saved

export interface BjtSave {
  readonly v: 1;
  readonly seed: number;
  readonly started: number;
  /** The field's pool ids (field number k + 1 is fieldIds[k]). */
  readonly fieldIds: readonly number[];
  /** Each round's players, once known (round 1: everyone). */
  readonly players: readonly (readonly number[])[];
  /** Each finished round: every table's result, by table number (seatTables' order). */
  readonly results: readonly (readonly TableResult[])[];
  readonly wildcards: readonly (readonly number[])[];
  /** Your table now (null between rounds, or once you're out). */
  readonly table: TableState | null;
  /** Your finish: the round you went out in, and your place at the final table. */
  readonly out: { readonly round: number; readonly place?: number } | null;
  /** Sudden-death hands played this tournament (chips after, by key). */
  readonly played?: Played;
  /** Each finished round's wildcard tie settled by sudden death (null: none). */
  readonly wildTies?: readonly (readonly number[] | null)[];
  /** The sudden-death hand you're playing now. */
  readonly tiebreak?: { readonly need: TieNeed; readonly table: TableState } | null;
}

const SAVE_KEY = (profileId: string) => `mcsop.bjTournament.${profileId}`;
export function loadSave(profileId: string): BjtSave | null {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY(profileId)) ?? "null") as BjtSave | null;
    return s && s.v === 1 ? s : null;
  } catch {
    return null;
  }
}
export function writeSave(profileId: string, s: BjtSave | null): void {
  try {
    if (s) localStorage.setItem(SAVE_KEY(profileId), JSON.stringify(s));
    else localStorage.removeItem(SAVE_KEY(profileId));
  } catch {
    /* too big or no storage: this visit only */
  }
}

/** Your finished tournaments, newest last. */
export interface BjtFinish {
  readonly t: number;
  readonly round: number;
  readonly place?: number;
  readonly prize: number;
  readonly winner: string;
}
const HISTORY_KEY = (profileId: string) => `mcsop.bjTournaments.${profileId}`;
export function loadFinishes(profileId: string): BjtFinish[] {
  try {
    const list = JSON.parse(localStorage.getItem(HISTORY_KEY(profileId)) ?? "[]") as BjtFinish[];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
/** Records a finish (again for the same tournament: its winner, once known). */
export function saveFinish(profileId: string, f: BjtFinish): void {
  const list = loadFinishes(profileId).filter((x) => x.t !== f.t);
  list.push(f);
  try {
    localStorage.setItem(HISTORY_KEY(profileId), JSON.stringify(list.slice(-500)));
  } catch {
    /* this visit only */
  }
}

/** Where a field number finished: the round they went out in (10: the final table) and their place there. */
export function finishOf(save: BjtSave, id: number): { round: number; place?: number } | null {
  for (let r = 0; r < save.results.length; r++) {
    const res = save.results[r]!;
    const goesOn = save.players[r + 1];
    if (r + 1 === LAST_ROUND) {
      const place = res[0]!.ranking.indexOf(id);
      if (place >= 0) return { round: LAST_ROUND, place: place + 1 };
    } else if (goesOn && save.players[r]!.includes(id) && !goesOn.includes(id)) return { round: r + 1 };
  }
  return null;
}

/**
 * The Lab: deeper analytics from your hand records, every game in its own
 * terms. Each hand record carries its whole log (every player's cards, every
 * action with the actor's hand strength, the pot odds they faced, the draws),
 * so all of this is worked out from what's already stored: nothing new is
 * kept while you play.
 *
 * - Results and variance: the running total, win rate with its 95% interval,
 *   the spread, the shape of the results (skew, fat tails), and how many hands
 *   it takes to tell a winner from luck.
 * - All-in luck: for every all-in with cards to come, your share of the pot
 *   over many run-outs from the cards left in the deck (`allInEv`), against
 *   what you actually won.
 * - Streets: how far your hands go (dealt, each street, showdown, won), and
 *   where the chips are won and lost (by the street each hand ended on).
 * - Decisions: your hand strength behind each kind of action on each street,
 *   and every time you faced a bet: the price against your strength, and
 *   whether you carried on.
 * - Win rate by situation, with intervals: stack depth, table size, position,
 *   stage of the tournament, game.
 * - Made hands: what you showed down and how often it won.
 * - Stud: the door card, live cards (your ranks showing in others' up cards),
 *   the bring-in.
 * - Draw games: cards drawn each round against the table, and what drawing
 *   more or fewer won.
 * - Hi-lo: scoops, halves, quarters and losses.
 * - Rivals: who you played the most pots with, and how they went.
 */
import { STUD_STREETS, streetsOf, type Action, type Street } from "../engine/betting";
import { actInHand, dealHand, finishHand, isHandOver, type Hand } from "../engine/hand";
import { configFromLog, type ActionRow, type HandLog, type HandPlayerRow } from "../engine/handLog";
import { isDrawGame, isHiLo, type GameKind } from "../engine/games";
import { drawRounds, isSplitDraw, type DrawGame } from "../engine/draw";
import { isStud } from "../engine/stud";
import { createRng } from "../engine/rng";
import { cardFromString, type Card } from "../engine/cards";
import { baseGame, netBb, rowGame, stackBb, statGame, won, type HandRow, type StatGame } from "./handRows";


// ---------------------------------------------------------------- basics

export type Family = "board" | "stud" | "draw";
export const familyOf = (game: GameKind): Family => (isStud(game) ? "stud" : isDrawGame(game) ? "draw" : "board");
/** The unit results are counted in: Stud's small bet, everyone else's big blind. */
export const unitOf = (game: GameKind | null) => (game && isStud(game) ? "SB" : "BB");

/** Your row in a hand's log. */
export function heroIn(row: HandRow): HandPlayerRow | undefined {
  const log = row.log;
  return log?.players.find((p) => p.isHero) ?? log?.players.find((p) => p.holeCards === row.cards);
}

/** The betting rounds of a game, in order. */
export function streetsFor(game: GameKind): readonly Street[] {
  if (isStud(game)) return STUD_STREETS;
  if (isDrawGame(game)) return streetsOf({ stud: false, draws: drawRounds(game as DrawGame) } as never);
  return ["preflop", "flop", "turn", "river"];
}

/** What a betting round is called in a game: "Flop", "5th street", "After draw 2". */
export function streetName(game: GameKind, street: Street): string {
  if (isStud(game)) return { third: "3rd street", fourth: "4th street", fifth: "5th street", sixth: "6th street", seventh: "7th street" }[street as "third"] ?? street;
  if (isDrawGame(game)) {
    const i = streetsFor(game).indexOf(street);
    return i <= 0 ? "Before the draw" : streetsFor(game).length === 2 ? "After the draw" : `After draw ${i}`;
  }
  return { preflop: "Preflop", flop: "Flop", turn: "Turn", river: "River" }[street as "flop"] ?? street;
}

const sorted = (actions: readonly ActionRow[]) => actions.slice().sort((a, b) => a.actionIndex - b.actionIndex);

// ---------------------------------------------------------------- results and variance

export interface Spread {
  readonly n: number;
  /** Mean result a hand (big blinds, or Stud's small bets). */
  readonly mean: number;
  readonly sd: number;
  readonly median: number;
  /** Skew: above 0, a long tail of big wins; below 0, of big losses. */
  readonly skew: number;
  /** Excess kurtosis: above 0, fatter tails than a normal curve. */
  readonly kurtosis: number;
  /** Win rate a hundred hands, and its 95% interval's half-width. */
  readonly per100: number;
  readonly ci100: number;
  /** Spread over a hundred hands. */
  readonly sd100: number;
  /** Hands needed for the interval to clear zero at this win rate (null if not winning). */
  readonly handsToProve: number | null;
}

export function spreadOf(values: readonly number[]): Spread {
  const n = values.length;
  if (!n) return { n: 0, mean: 0, sd: 0, median: 0, skew: 0, kurtosis: 0, per100: 0, ci100: 0, sd100: 0, handsToProve: null };
  const mean = values.reduce((a, b) => a + b, 0) / n;
  let m2 = 0;
  let m3 = 0;
  let m4 = 0;
  for (const v of values) {
    const d = v - mean;
    m2 += d * d;
    m3 += d * d * d;
    m4 += d * d * d * d;
  }
  const variance = n > 1 ? m2 / (n - 1) : 0;
  const sd = Math.sqrt(variance);
  const pop = m2 / n;
  const skew = pop > 0 ? m3 / n / pop ** 1.5 : 0;
  const kurtosis = pop > 0 ? m4 / n / (pop * pop) - 3 : 0;
  const s = values.slice().sort((a, b) => a - b);
  const median = n % 2 ? s[(n - 1) / 2]! : (s[n / 2 - 1]! + s[n / 2]!) / 2;
  const se = n > 1 ? sd / Math.sqrt(n) : 0;
  return {
    n,
    mean,
    sd,
    median,
    skew,
    kurtosis,
    per100: mean * 100,
    ci100: 1.96 * se * 100,
    sd100: sd * 10,
    handsToProve: mean > 0 && sd > 0 ? Math.ceil(((1.96 * sd) / mean) ** 2) : null,
  };
}

/** Your result, hand by hand, added up (in each hand's own big blinds). */
export function runningTotal(rows: readonly HandRow[]): number[] {
  let t = 0;
  return rows.map((r) => (t += netBb(r)));
}

/**
 * Whether you were still in the hand after its first betting round: you saw the
 * flop (Stud's 4th street, a draw game's first draw), or were all in before it
 * with the cards run out. A fold before it, or a pot that ended there (blinds
 * walked, everyone folding to a raise) is false; so is a hand with no record.
 */
export function pastFirstStreet(r: HandRow): boolean {
  const log = r.log;
  const me = heroIn(r);
  if (!log || !me) return false;
  const streets = streetsFor(rowGame(r));
  if (me.foldedOn && streets.indexOf(me.foldedOn) <= 0) return false;
  return log.hand.ending === "showdown" || streets.indexOf(log.hand.street) > 0;
}

export interface Bin {
  readonly label: string;
  readonly from: number;
  readonly to: number;
  readonly count: number;
}
/** Where each hand's result fell, from big losses to big wins (most hands cost little or nothing). */
export function resultBins(rows: readonly HandRow[]): Bin[] {
  const edges = [-Infinity, -50, -20, -10, -5, -2, -0.5, 0.5, 2, 5, 10, 20, 50, Infinity];
  const label = (a: number, b: number) => (a === -Infinity ? `${b} or worse` : b === Infinity ? `+${a} or more` : a === -0.5 ? "About even" : a < 0 ? `${a} to ${b}` : `+${a} to +${b}`);
  const bins = edges.slice(0, -1).map((from, i) => ({ label: label(from, edges[i + 1]!), from, to: edges[i + 1]!, count: 0 }));
  for (const r of rows) {
    const v = netBb(r);
    const i = bins.findIndex((b) => v >= b.from && v < b.to);
    if (i >= 0) bins[i]!.count++;
  }
  return bins;
}

export interface GroupRate {
  readonly key: string;
  readonly spread: Spread;
}
/** Win rate (and its interval) in each group, in the order given; groups with no hands are left out. */
export function rateBy(rows: readonly HandRow[], keyOf: (r: HandRow) => string | null, order: readonly string[]): GroupRate[] {
  const groups = new Map<string, number[]>();
  for (const r of rows) {
    const k = keyOf(r);
    if (k === null) continue;
    let list = groups.get(k);
    if (!list) groups.set(k, (list = []));
    list.push(netBb(r));
  }
  const keys = [...order.filter((k) => groups.has(k)), ...[...groups.keys()].filter((k) => !order.includes(k))];
  return keys.map((key) => ({ key, spread: spreadOf(groups.get(key)!) }));
}

export const DEPTHS = ["Under 10", "10 to 20", "20 to 40", "40 to 80", "80 and up"] as const;
export const depthOf = (r: HandRow) => {
  const bb = stackBb(r);
  return bb < 10 ? DEPTHS[0] : bb < 20 ? DEPTHS[1] : bb < 40 ? DEPTHS[2] : bb < 80 ? DEPTHS[3] : DEPTHS[4];
};
export const TABLE_SIZES = ["Heads-up", "3 or 4", "5 or 6", "7 to 10"] as const;
export const tableSizeOf = (r: HandRow) => (r.players <= 2 ? TABLE_SIZES[0] : r.players <= 4 ? TABLE_SIZES[1] : r.players <= 6 ? TABLE_SIZES[2] : TABLE_SIZES[3]);
export const POSITIONS = ["UTG", "UTG+1", "UTG+2", "LJ", "HJ", "CO", "BTN", "SB", "BB", "BTN/SB"] as const;
export const STAGES = ["Early", "Near the bubble", "In the money", "Final table"] as const;
/** Where the event was: well before the money, near it, in it, or at the final table (tournaments only). */
export function stageOf(r: HandRow): string | null {
  if (!r.paid) return null;
  if (r.playersLeft <= 9) return STAGES[3];
  if (r.playersLeft <= r.paid) return STAGES[2];
  if (r.playersLeft <= r.paid * 1.3) return STAGES[1];
  return STAGES[0];
}

// ---------------------------------------------------------------- streets

export interface StreetStage {
  readonly label: string;
  /** Hands that got this far. */
  readonly reached: number;
}
export interface StreetExit {
  readonly label: string;
  readonly hands: number;
  /** Your result in the hands that ended here (big blinds). */
  readonly net: number;
}
export interface StreetFlow {
  readonly stages: StreetStage[];
  readonly exits: StreetExit[];
}

/**
 * How far your hands went (each street, the showdown, a showdown won), and
 * where each one ended: folded on a street, won it there unopposed, or at the
 * showdown, won or lost, with the chips that went with it.
 */
export function streetFlow(rows: readonly HandRow[], game: GameKind): StreetFlow {
  const streets = streetsFor(game);
  const reached = streets.map(() => 0);
  let showdowns = 0;
  let wonShowdowns = 0;
  const folded = streets.map(() => ({ hands: 0, net: 0 }));
  const unopposed = streets.map(() => ({ hands: 0, net: 0 }));
  const sdWon = { hands: 0, net: 0 };
  const sdLost = { hands: 0, net: 0 };
  for (const r of rows) {
    const log = r.log;
    const me = heroIn(r);
    if (!log || !me) continue;
    const last = Math.max(0, streets.indexOf(log.hand.street));
    const fold = me.foldedOn ? streets.indexOf(me.foldedOn) : -1;
    const ranOut = log.hand.ending === "showdown";
    const deepest = fold >= 0 ? fold : ranOut ? streets.length - 1 : last;
    for (let i = 0; i <= deepest; i++) reached[i]!++;
    const net = netBb(r);
    if (fold >= 0) {
      folded[fold]!.hands++;
      folded[fold]!.net += net;
    } else if (me.wentToShowdown) {
      showdowns++;
      const bucket = net > 0 ? sdWon : sdLost;
      if (net > 0) wonShowdowns++;
      bucket.hands++;
      bucket.net += net;
    } else {
      unopposed[last]!.hands++;
      unopposed[last]!.net += net;
    }
  }
  const stages: StreetStage[] = [
    ...streets.map((s, i) => ({ label: i === 0 ? `Dealt` : streetName(game, s), reached: reached[i]! })),
    { label: "Showdown", reached: showdowns },
    { label: "Won at showdown", reached: wonShowdowns },
  ];
  const exits: StreetExit[] = [];
  streets.forEach((s, i) => {
    if (folded[i]!.hands) exits.push({ label: `Folded: ${streetName(game, s).replace(" street", "")}`, ...folded[i]! });
  });
  streets.forEach((s, i) => {
    if (unopposed[i]!.hands) exits.push({ label: `Won unopposed: ${streetName(game, s).replace(" street", "")}`, ...unopposed[i]! });
  });
  if (sdWon.hands) exits.push({ label: "Showdown won", ...sdWon });
  if (sdLost.hands) exits.push({ label: "Showdown lost", ...sdLost });
  return { stages, exits };
}

// ---------------------------------------------------------------- decisions

export const ACTION_KINDS = ["fold", "check", "call", "bet", "raise"] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

/** Your actions with their hand strength, street by street (forced bets and draws left out). */
export function heroActions(row: HandRow): ActionRow[] {
  const me = heroIn(row);
  if (!row.log || !me) return [];
  return sorted(row.log.actions).filter((a) => a.seat === me.seat && (ACTION_KINDS as readonly string[]).includes(a.action));
}

export interface StreetActions {
  readonly street: Street;
  readonly label: string;
  /** How many of each action. */
  readonly counts: Record<ActionKind, number>;
  /** Hand strength behind each action: 20 bins from 0 to 1. */
  readonly strength: Record<ActionKind, number[]>;
}
const BINS = 20;
/** Each street: what you did, and how strong you were when you did it. */
export function actionsByStreet(rows: readonly HandRow[], game: GameKind): StreetActions[] {
  const streets = streetsFor(game);
  const out = streets.map((street) => ({
    street,
    label: streetName(game, street),
    counts: { fold: 0, check: 0, call: 0, bet: 0, raise: 0 } as Record<ActionKind, number>,
    strength: Object.fromEntries(ACTION_KINDS.map((k) => [k, new Array<number>(BINS).fill(0)])) as Record<ActionKind, number[]>,
  }));
  for (const r of rows) {
    for (const a of heroActions(r)) {
      const s = out[streets.indexOf(a.street)];
      if (!s) continue;
      const kind = a.action as ActionKind;
      s.counts[kind]++;
      s.strength[kind]![Math.min(BINS - 1, Math.max(0, Math.floor(a.handStrength * BINS)))]!++;
    }
  }
  return out.filter((s) => ACTION_KINDS.some((k) => s.counts[k] > 0));
}

export interface Decision {
  /** The share of the pot you'd put in to call (pot odds). */
  readonly price: number;
  readonly strength: number;
  readonly carriedOn: boolean;
  readonly street: string;
  readonly label: string;
  readonly net: number;
}
/** Every time you faced a bet: its price, your strength, and whether you called or raised. At most `cap`, spread evenly. */
export function decisions(rows: readonly HandRow[], game: GameKind, cap = 1200): Decision[] {
  const all: Decision[] = [];
  for (const r of rows) {
    for (const a of heroActions(r)) {
      if (a.toCall <= 0 || (a.action !== "fold" && a.action !== "call" && a.action !== "raise")) continue;
      all.push({ price: a.potOdds, strength: a.handStrength, carriedOn: a.action !== "fold", street: streetName(game, a.street), label: r.label, net: netBb(r) });
    }
  }
  if (all.length <= cap) return all;
  const step = all.length / cap;
  return Array.from({ length: cap }, (_, i) => all[Math.floor(i * step)]!);
}

/**
 * How well your calls fit the price: facing a bet with strength well above the
 * price, how often you carried on; well below it, how often you let go.
 */
export function priceDiscipline(rows: readonly HandRow[]): { strongCarried: number; strong: number; weakFolded: number; weak: number } {
  const t = { strongCarried: 0, strong: 0, weakFolded: 0, weak: 0 };
  for (const r of rows) {
    for (const a of heroActions(r)) {
      if (a.toCall <= 0 || (a.action !== "fold" && a.action !== "call" && a.action !== "raise")) continue;
      if (a.handStrength >= a.potOdds + 0.2) {
        t.strong++;
        if (a.action !== "fold") t.strongCarried++;
      } else if (a.handStrength <= a.potOdds - 0.1) {
        t.weak++;
        if (a.action === "fold") t.weakFolded++;
      }
    }
  }
  return t;
}

// ---------------------------------------------------------------- made hands

const HIGH = ["High card", "Pair", "Two pair", "Three of a kind", "Straight", "Flush", "Full house", "Four of a kind", "Straight flush"] as const;
function highCategory(text: string): string {
  const t = text.trim().toLowerCase();
  if (t.startsWith("straight flush") || t.startsWith("royal")) return "Straight flush";
  if (t.startsWith("four")) return "Four of a kind";
  if (t.startsWith("full")) return "Full house";
  if (t.startsWith("flush")) return "Flush";
  if (t.startsWith("straight")) return "Straight";
  if (t.startsWith("three")) return "Three of a kind";
  if (t.startsWith("two pair")) return "Two pair";
  if (t.startsWith("pair")) return "Pair";
  return "High card";
}
const LOW_TOPS = ["5", "6", "7", "8", "9", "T", "J", "Q", "K"] as const;
const LOW_ORDER = [...LOW_TOPS.map((t) => `${t === "T" ? "10" : t}-low`), "Paired or worse"];
function lowCategory(text: string, deuceToSeven = false): string {
  const head = text.trim().split(/\s/)[0] ?? "";
  const ranks = head.split("-").map((x) => (x === "10" ? "T" : x));
  if (ranks.length < 2 || !ranks.every((x) => /^[2-9TJQKA]$/.test(x))) return "Paired or worse";
  // A pair (or more) is no low at all, however low the top card.
  if (new Set(ranks).size < ranks.length) return "Paired or worse";
  const top = ranks[0]!;
  if (top === "A" && !deuceToSeven) return "Paired or worse";
  if (deuceToSeven) {
    // In deuce-to-seven a straight counts against you (aces are high): five in a row is no low.
    const v = ranks.map((x) => "23456789TJQKA".indexOf(x) + 2).sort((a, c) => c - a);
    if (v.length === 5 && v.every((x, i) => i === 0 || v[i - 1]! - x === 1)) return "Paired or worse";
    if (top === "A") return "Paired or worse";
  }
  return `${top === "T" ? "10" : top}-low`;
}
const BADUGI_ORDER = ["Badugi, 8 or better", "Badugi, 9 to J", "Badugi, Q or K", "Three-card", "Two-card", "One-card"];
function badugiCategory(text: string): string {
  const t = text.trim();
  if (t.startsWith("Badugi")) {
    const top = /Badugi\s+(10|[2-9TJQKA])/.exec(t)?.[1] ?? "K";
    const v = top === "A" ? 1 : top === "T" || top === "10" ? 10 : top === "J" ? 11 : top === "Q" ? 12 : top === "K" ? 13 : Number(top);
    return v <= 8 ? BADUGI_ORDER[0]! : v <= 11 ? BADUGI_ORDER[1]! : BADUGI_ORDER[2]!;
  }
  if (t.startsWith("Three")) return "Three-card";
  if (t.startsWith("Two")) return "Two-card";
  return "One-card";
}

/** How a game's showdown hands are grouped, best first, and which group a hand is in. */
export function madeScheme(game: GameKind): { order: readonly string[]; of: (made: string) => string; title: string } {
  if (game === "razz" || game === "tripleA5") return { order: LOW_ORDER, of: (m) => lowCategory(m), title: "Your low at showdown" };
  if (game === "razz27" || game === "triple27" || game === "draw27") return { order: LOW_ORDER, of: (m) => lowCategory(m, true), title: "Your low at showdown" };
  if (game === "badugi") return { order: BADUGI_ORDER, of: badugiCategory, title: "Your Badugi hand at showdown" };
  if (isSplitDraw(game)) return { order: LOW_ORDER, of: (m) => lowCategory(m.split(";")[0] ?? m, game === "badeucy"), title: "Your low half at showdown" };
  return { order: [...HIGH].reverse(), of: (m) => highCategory(m.split(";")[0] ?? m), title: isHiLo(game) ? "Your high hand at showdown" : "Your hand at showdown" };
}

export interface MadeGroup {
  readonly label: string;
  readonly hands: number;
  readonly won: number;
  readonly net: number;
}
/** Your showdown hands by group: how many, how often they won, what they won. */
export function madeHands(rows: readonly HandRow[], game: GameKind): MadeGroup[] {
  const scheme = madeScheme(game);
  const m = new Map<string, { hands: number; won: number; net: number }>();
  for (const r of rows) {
    if (!r.showdown || !r.made) continue;
    const k = scheme.of(r.made);
    const g = m.get(k) ?? { hands: 0, won: 0, net: 0 };
    g.hands++;
    if (won(r)) g.won++;
    g.net += netBb(r);
    m.set(k, g);
  }
  return scheme.order.filter((k) => m.has(k)).map((label) => ({ label, ...m.get(label)! }));
}

/** Hi-lo showdowns: how often you had a qualifying low. */
export function lowsMade(rows: readonly HandRow[]): { showdowns: number; lows: number } {
  let showdowns = 0;
  let lows = 0;
  for (const r of rows) {
    if (!r.showdown || !r.made) continue;
    showdowns++;
    if (/low/i.test(r.made) && !/no low/i.test(r.made)) lows++;
  }
  return { showdowns, lows };
}

// ---------------------------------------------------------------- Stud

const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "T", "J", "Q", "K", "A"] as const;
const rankText = (c: Card) => (c.rank === 14 ? "A" : c.rank === 13 ? "K" : c.rank === 12 ? "Q" : c.rank === 11 ? "J" : c.rank === 10 ? "T" : String(c.rank));
const cardsOf = (text: string) => text.split(" ").filter(Boolean).map(cardFromString);

export interface RankGroup {
  readonly label: string;
  readonly hands: number;
  readonly played: number;
  readonly won: number;
  readonly net: number;
}
/** Stud: by your door card (your first up card): how often you played it, and how it did. */
export function doorCards(rows: readonly HandRow[]): RankGroup[] {
  const m = new Map<string, { hands: number; played: number; won: number; net: number }>(RANKS.map((r) => [r, { hands: 0, played: 0, won: 0, net: 0 }]));
  for (const r of rows) {
    const me = heroIn(r);
    const door = me ? cardsOf(me.holeCards)[2] : undefined;
    if (!door) continue;
    const g = m.get(rankText(door))!;
    g.hands++;
    if (r.played) g.played++;
    if (won(r)) g.won++;
    g.net += netBb(r);
  }
  return RANKS.map((label) => ({ label: label === "T" ? "10" : label, ...m.get(label)! })).filter((g) => g.hands > 0);
}

export const LIVE = ["All live", "1 out", "2 out", "3 or more out"] as const;
/**
 * Stud: how live your cards were: of the other players' door cards, how many
 * matched a rank in your first three cards (each one is a card you can't catch).
 */
export function liveCards(rows: readonly HandRow[]): RankGroup[] {
  const m = new Map<string, { hands: number; played: number; won: number; net: number }>(LIVE.map((k) => [k, { hands: 0, played: 0, won: 0, net: 0 }]));
  for (const r of rows) {
    const me = heroIn(r);
    if (!me || !r.log) continue;
    const mine = new Set(cardsOf(me.holeCards).slice(0, 3).map((c) => c.rank));
    let out = 0;
    for (const p of r.log.players) {
      if (p.seat === me.seat) continue;
      const door = cardsOf(p.holeCards)[2];
      if (door && mine.has(door.rank)) out++;
    }
    const g = m.get(LIVE[Math.min(3, out)]!)!;
    g.hands++;
    if (r.played) g.played++;
    if (won(r)) g.won++;
    g.net += netBb(r);
  }
  return LIVE.map((label) => ({ label, ...m.get(label)! })).filter((g) => g.hands > 0);
}

export interface BringIns {
  /** Hands you were the bring-in (the forced first action on third street). */
  readonly hands: number;
  /** Of those: completed straight away instead of posting the bring-in. */
  readonly completedFirst: number;
  /** Posted the bring-in: then, when it was completed, called, folded or raised; or nobody completed (walked through). */
  readonly posted: number;
  readonly called: number;
  readonly folded: number;
  readonly reraised: number;
  readonly unopposed: number;
  readonly net: number;
  /** Of the other hands: your result, to compare. */
  readonly otherHands: number;
  readonly otherNet: number;
}
/** Stud: the hands you had the bring-in, what you did with it, and what it cost. */
export function bringIns(rows: readonly HandRow[]): BringIns {
  const t = { hands: 0, completedFirst: 0, posted: 0, called: 0, folded: 0, reraised: 0, unopposed: 0, net: 0, otherHands: 0, otherNet: 0 };
  for (const r of rows) {
    const me = heroIn(r);
    if (!me || !r.log) continue;
    const third = sorted(r.log.actions).filter((a) => a.street === "third");
    // The bring-in is whoever acts first on third street (forced: post it, or complete).
    if (third[0]?.seat !== me.seat) {
      t.otherHands++;
      t.otherNet += netBb(r);
      continue;
    }
    t.hands++;
    t.net += netBb(r);
    const first = third[0]!;
    if (first.action !== "bringIn") {
      t.completedFirst++;
      continue;
    }
    t.posted++;
    const next = third.slice(1).find((a) => a.seat === me.seat);
    if (!next) t.unopposed++;
    else if (next.action === "raise" || next.action === "bet") t.reraised++;
    else if (next.action === "call") t.called++;
    else if (next.action === "fold") t.folded++;
    else t.unopposed++;
  }
  return t;
}

// ---------------------------------------------------------------- draw games

export interface DrawRound {
  readonly label: string;
  /** Cards drawn (0 to 5): your hands, and everyone else's. */
  readonly you: number[];
  readonly field: number[];
}
/** Draw games: how many cards you drew at each draw, against everyone else at the table. */
export function drawRoundsOf(rows: readonly HandRow[], game: GameKind): DrawRound[] {
  const rounds = isDrawGame(game) ? drawRounds(game as DrawGame) : 0;
  const out = Array.from({ length: rounds }, (_, i) => ({ label: rounds === 1 ? "The draw" : `Draw ${i + 1}`, you: new Array<number>(6).fill(0), field: new Array<number>(6).fill(0) }));
  for (const r of rows) {
    const me = heroIn(r);
    if (!me || !r.log) continue;
    const seen = new Map<number, number>();
    for (const a of sorted(r.log.actions)) {
      if (a.action !== "draw") continue;
      const k = seen.get(a.seat) ?? 0;
      seen.set(a.seat, k + 1);
      const round = out[k];
      if (!round) continue;
      const n = Math.min(5, Math.max(0, a.drew ?? 0));
      (a.seat === me.seat ? round.you : round.field)[n]!++;
    }
  }
  return out;
}

/** Draw games: by how many cards you took at the first draw, what those hands won. */
export function firstDrawResults(rows: readonly HandRow[]): RankGroup[] {
  const m = new Map<number, { hands: number; played: number; won: number; net: number }>();
  for (const r of rows) {
    const me = heroIn(r);
    if (!me || !r.log) continue;
    const first = sorted(r.log.actions).find((a) => a.action === "draw" && a.seat === me.seat);
    if (!first) continue;
    const n = Math.min(5, first.drew ?? 0);
    const g = m.get(n) ?? { hands: 0, played: 0, won: 0, net: 0 };
    g.hands++;
    g.played++;
    if (won(r)) g.won++;
    g.net += netBb(r);
    m.set(n, g);
  }
  return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([n, g]) => ({ label: n === 0 ? "Stood pat" : `Drew ${n}`, ...g }));
}

// ---------------------------------------------------------------- hi-lo

export const SPLITS = ["Scooped", "High only", "Low only", "Shared", "Lost"] as const;
export type SplitOutcome = (typeof SPLITS)[number];

/** Plays a logged hand again from its seed and actions. Null if it no longer replays. */
export function replay(log: HandLog): Hand | null {
  try {
    let hand = dealHand(configFromLog(log));
    for (const a of sorted(log.actions)) {
      if (hand.betting.toAct !== a.seat) return null;
      hand = actInHand(hand, actionOf(a));
    }
    return isHandOver(hand) ? hand : null;
  } catch {
    return null;
  }
}
const actionOf = (a: ActionRow): Action =>
  a.action === "bet" || a.action === "raise"
    ? { type: a.action, to: a.to }
    : a.action === "bringIn"
      ? { type: "call" }
      : a.action === "draw"
        ? { type: "draw", discard: [0, 1, 2, 3, 4].filter((i) => (a.discard ?? 0) & (1 << i)) }
        : { type: a.action };

/**
 * Hi-lo showdowns, the main pot: scooped (both halves, alone), the high half
 * only, the low half only, shared (a half split with someone, or quartered), or
 * lost. (Badeucy and Badacey: "high" is the Badugi half.)
 */
export function splitOutcomes(rows: readonly HandRow[]): Record<SplitOutcome, number> {
  const t: Record<SplitOutcome, number> = { Scooped: 0, "High only": 0, "Low only": 0, Shared: 0, Lost: 0 };
  for (const r of rows) {
    const me = heroIn(r);
    if (!me || !r.log || !me.wentToShowdown) continue;
    const hand = replay(r.log);
    if (!hand) continue;
    const pot = finishHand(hand).pots[0];
    if (!pot) continue;
    const hi = pot.winners.includes(me.seat);
    const lo = pot.lowWinners?.includes(me.seat) ?? false;
    const alone = pot.winners.length === 1 && (pot.lowWinners?.length ?? 1) === 1;
    if (hi && (lo || !pot.lowWinners) && alone) t.Scooped++;
    else if (!hi && !lo) t.Lost++;
    else if ((hi && pot.winners.length > 1) || (lo && (pot.lowWinners?.length ?? 0) > 1)) t.Shared++;
    else if (hi) t["High only"]++;
    else t["Low only"]++;
  }
  return t;
}
export const splitGame = (game: GameKind) => isHiLo(game) || isSplitDraw(game);

// ---------------------------------------------------------------- all-in luck

/** Hands you saw to a showdown that ended its betting with cards still to come (board and Stud games). */
export function hasCardsToCome(row: HandRow): boolean {
  const log = row.log;
  const me = heroIn(row);
  if (!log || !me || !me.wentToShowdown || log.hand.ending !== "showdown") return false;
  const game = baseGame(statGame(row));
  if (isDrawGame(game)) return false;
  const streets = streetsFor(game);
  return streets.indexOf(log.hand.street) < streets.length - 1;
}

/**
 * Your expected result in an all-in with cards to come: the hand replayed to the
 * last action, then run out `trials` times from the cards left in the deck,
 * your average finish against where you started (big blinds). Null if the hand
 * no longer replays.
 */
export function allInEv(row: HandRow, trials = 80): number | null {
  const log = row.log;
  const me = heroIn(row);
  if (!log || !me) return null;
  try {
    const actions = sorted(log.actions);
    const last = actions[actions.length - 1];
    if (!last) return null;
    let hand = dealHand(configFromLog(log));
    for (const a of actions.slice(0, -1)) hand = actInHand(hand, actionOf(a));
    const rng = createRng((log.hand.seed ^ 0x2545f491) >>> 0);
    let total = 0;
    for (let t = 0; t < trials; t++) {
      const deck = hand.deck.slice();
      for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = deck[i]!;
        deck[i] = deck[j]!;
        deck[j] = tmp;
      }
      const after = actInHand({ ...hand, deck }, actionOf(last));
      if (!isHandOver(after)) return null;
      total += finishHand(after).finalStacks[me.seat]!;
    }
    return (total / trials - me.startingStack) / log.hand.bigBlind;
  } catch {
    return null;
  }
}

/**
 * The running total with the luck taken out of all-ins: each all-in with cards
 * to come counts its expected result (`ev`, by hand) instead of what happened.
 */
export function evTotal(rows: readonly HandRow[], ev: ReadonlyMap<HandRow, number>): number[] {
  let t = 0;
  return rows.map((r) => (t += ev.get(r) ?? netBb(r)));
}

// ---------------------------------------------------------------- rivals

export interface Rival {
  readonly name: string;
  /** Hands dealt together. */
  readonly together: number;
  /** Hands you both put chips in by choice. */
  readonly bothIn: number;
  /** Showdowns between you. */
  readonly showdowns: number;
  /** Of those, the ones you won chips in. */
  readonly showdownsWon: number;
  /** Your result in the hands you were both in (big blinds). */
  readonly net: number;
}
const VOLUNTARY = new Set(["call", "bet", "raise"]);
/** The players you've tangled with most: hands both in, showdowns between you, and how it went. */
export function rivals(rows: readonly HandRow[], top = 12): Rival[] {
  const m = new Map<string, { together: number; bothIn: number; showdowns: number; showdownsWon: number; net: number }>();
  for (const r of rows) {
    const me = heroIn(r);
    if (!me || !r.log) continue;
    const inBy = new Set(r.log.actions.filter((a) => VOLUNTARY.has(a.action)).map((a) => a.seat));
    const iAmIn = inBy.has(me.seat);
    for (const p of r.log.players) {
      if (p.seat === me.seat) continue;
      const name = p.name.replace(/ #\d+$/, "");
      const g = m.get(name) ?? { together: 0, bothIn: 0, showdowns: 0, showdownsWon: 0, net: 0 };
      g.together++;
      if (iAmIn && inBy.has(p.seat)) {
        g.bothIn++;
        g.net += netBb(r);
        if (me.wentToShowdown && p.wentToShowdown) {
          g.showdowns++;
          if (won(r)) g.showdownsWon++;
        }
      }
      m.set(name, g);
    }
  }
  return [...m.entries()]
    .map(([name, g]) => ({ name, ...g }))
    .filter((g) => g.bothIn > 0)
    .sort((a, b) => b.bothIn - a.bothIn || b.together - a.together)
    .slice(0, top);
}

/** The games the Lab compares side by side. */
export const gameKeyOf = (r: HandRow): StatGame => statGame(r);

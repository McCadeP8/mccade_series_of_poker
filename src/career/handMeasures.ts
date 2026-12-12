/**
 * Reading the skills no single stat shows from hand histories. Each measure is
 * a count (so its uncertainty is known) taken the same way from your hands and
 * from bots with known skills, and the bots' curves (`historyCalibration.ts`)
 * turn your number into a skill.
 *
 * - Accuracy: facing a bet after the flop, how often the decision fits the hand:
 *   carrying on with a pair or better, folding with no pair. (Hands in between
 *   are left out: either can be right.)
 * - Tilt: how much looser you play (VPIP) in the two hands after losing a
 *   quarter of your stack or more, against the rest.
 * - Adaptability: with a weak hand and the chance to bet first after the flop,
 *   how much more often you bet into players you've seen fold a lot than into
 *   players who don't.
 * - Bubble tightness: VPIP near the bubble against VPIP elsewhere.
 * - ICM awareness: how often you call bets of a third of your stack or more near
 *   the bubble, against elsewhere.
 * - Shove point: of your raises before the flop with 25 big blinds or fewer,
 *   the share that are all-in.
 */
import { isDrawGame, rankHole } from "../engine/games";
import { isStud } from "../engine/stud";
import { VARIANT_GAME } from "./studStarts";
import type { ActionRow, HandLog } from "../engine/handLog";
import { cardFromString, createDeck, type Card } from "../engine/cards";
import { rankHand } from "../engine/handRank";
import { createRng } from "../engine/rng";

const cardKey = (c: Card) => `${c.rank}${c.suit}`;

/**
 * Your chance of winning against the hands the others actually held (everything
 * still to come drawn at random, ties shared): the hindsight judge of a call.
 */
export function equityVsKnown(hole: readonly Card[], others: readonly (readonly Card[])[], board: readonly Card[], trials: number, rng: () => number): number {
  if (!others.length) return 1;
  const seen = new Set([...hole, ...others.flat(), ...board].map(cardKey));
  const deck = createDeck().filter((c) => !seen.has(cardKey(c)));
  const need = 5 - board.length;
  if (need === 0) trials = 1;
  let total = 0;
  for (let t = 0; t < trials; t++) {
    for (let i = 0; i < need; i++) {
      const j = i + Math.floor(rng() * (deck.length - i));
      const tmp = deck[i]!;
      deck[i] = deck[j]!;
      deck[j] = tmp;
    }
    const full = [...board, ...deck.slice(0, need)];
    const mine = rankHole(hole, full).score;
    let best = true;
    let ties = 1;
    for (const h of others) {
      const theirs = rankHole(h, full).score;
      if (theirs > mine) {
        best = false;
        break;
      }
      if (theirs === mine) ties++;
    }
    if (best) total += 1 / ties;
  }
  return total / trials;
}

const BOARD_AT = { preflop: 0, flop: 3, turn: 4, river: 5, third: 0, fourth: 0, fifth: 0, sixth: 0, seventh: 0 } as const;
/** Close calls (chance within this of the pot odds) are left out: either answer can be right. */
const CLOSE = 0.08;
const TRIALS = 120;
/** Each decision's chance, once worked out (by hand and action): kept, and saved between visits (`equityCache.ts`). */
const equityMemo = new Map<string, number | null>();
/** Past this many remembered decisions the oldest are dropped (a Map keeps insertion order). */
const MEMO_CAP = 400_000;

export interface Count {
  taken: number;
  chances: number;
}
const count = (): Count => ({ taken: 0, chances: 0 });

/** A running total for an average with a known spread (win rate in big blinds a hand). */
export interface Sum {
  n: number;
  sum: number;
  sumSq: number;
}

export interface MeasureCounts {
  /** Facing a bet: decisions where your chance against the hands actually held clearly beat the price, or clearly didn't, and you got it right. */
  equity: Count;
  /** Your result each hand in big blinds: the win rate. */
  winBb: Sum;
  accuracy: Count;
  tiltAfter: Count;
  tiltBase: Count;
  adaptFoldy: Count;
  adaptSticky: Count;
  bubbleNear: Count;
  bubbleAway: Count;
  icmNear: Count;
  icmAway: Count;
  shove: Count;
}

export const emptyMeasures = (): MeasureCounts => ({
  equity: count(),
  winBb: { n: 0, sum: 0, sumSq: 0 },
  accuracy: count(),
  tiltAfter: count(),
  tiltBase: count(),
  adaptFoldy: count(),
  adaptSticky: count(),
  bubbleNear: count(),
  bubbleAway: count(),
  icmNear: count(),
  icmAway: count(),
  shove: count(),
});

export function addMeasures(a: MeasureCounts, b: MeasureCounts): MeasureCounts {
  const out = emptyMeasures();
  for (const k of Object.keys(out) as (keyof MeasureCounts)[]) {
    if (k === "winBb") out.winBb = { n: a.winBb.n + b.winBb.n, sum: a.winBb.sum + b.winBb.sum, sumSq: a.winBb.sumSq + b.winBb.sumSq };
    else out[k] = { taken: (a[k] as Count).taken + (b[k] as Count).taken, chances: (a[k] as Count).chances + (b[k] as Count).chances };
  }
  return out;
}

/** One hand from one player's seat, in order. */
export interface Observation {
  readonly log: HandLog;
  /** The player's seat in this hand (`HandPlayerRow.seat`). */
  readonly seat: number;
  /** Money pressure as the hand was dealt: 0 far from the money, up to 1 on the bubble (as the bots feel it). */
  readonly pressure: number;
}

/** Near the money, as the bots feel it: 0 far away, rising to 1 on the bubble; 0.3 once in the money. */
export function moneyPressure(playersLeft: number, placesPaid: number): number {
  if (placesPaid <= 0) return 0;
  const away = playersLeft - placesPaid;
  if (away <= 0) return 0.3;
  return Math.max(0, Math.min(1, 1 - away / Math.max(3, placesPaid * 0.3)));
}

/** A stable seed from a hand id, so the same hand always gets the same runouts. */
function hashOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

const NEAR = 0.5;
const NO_PAIR = 0.12;
const PAIR = 0.2;

/** One decision to run out: your cards against the hands still in, on the board as it stood. */
export interface EquityJob {
  readonly key: string;
  readonly hole: string;
  readonly others: readonly string[];
  readonly board: string;
}
const keyOf = (log: HandLog, a: ActionRow) => `${log.hand.handId}:${a.actionIndex}`;

/** The run-out for a decision, or null when it can't be judged (nobody else's cards known, or the board isn't there). */
function jobFor(log: HandLog, seat: number, a: ActionRow): EquityJob | null {
  const me = log.players.find((p) => p.seat === seat);
  if (!me?.holeCards) return null;
  // Who was still in when you decided.
  const folded = new Set(log.actions.filter((x) => x.actionIndex < a.actionIndex && x.action === "fold").map((x) => x.seat));
  const others = log.players.filter((p) => p.seat !== seat && !folded.has(p.seat) && p.holeCards).map((p) => p.holeCards);
  const fullBoard = log.hand.board ? log.hand.board.split(" ") : [];
  const board = fullBoard.slice(0, BOARD_AT[a.street]);
  if (!others.length || board.length < BOARD_AT[a.street]) return null;
  return { key: keyOf(log, a), hole: me.holeCards, others, board: board.join(" ") };
}

/** Runs a decision out (the same seed every time, so a worker and the page get the same answer). */
export function runEquityJob(job: EquityJob): number {
  const rng = createRng(hashOf(job.key));
  return equityVsKnown(job.hole.split(" ").map(cardFromString), job.others.map((h) => h.split(" ").map(cardFromString)), job.board ? job.board.split(" ").map(cardFromString) : [], TRIALS, rng);
}

/** Remembers worked-out chances (from a worker, or loaded from storage). */
export function rememberChances(entries: Iterable<readonly [string, number | null]>): void {
  for (const [k, v] of entries) {
    equityMemo.delete(k);
    equityMemo.set(k, v);
  }
  if (equityMemo.size > MEMO_CAP) {
    let drop = equityMemo.size - MEMO_CAP;
    for (const k of equityMemo.keys()) {
      if (drop-- <= 0) break;
      equityMemo.delete(k);
    }
  }
}
/** Everything remembered, for saving. */
export const rememberedChances = (): [string, number | null][] => [...equityMemo];

/** Your chance of winning at a decision against the hands still in (null when it can't be judged), worked out once. */
function decisionChance(log: HandLog, seat: number, a: ActionRow): number | null {
  const key = keyOf(log, a);
  const known = equityMemo.get(key);
  if (known !== undefined) return known;
  const job = jobFor(log, seat, a);
  const chance = job ? runEquityJob(job) : null;
  rememberChances([[key, chance]]);
  return chance;
}

const measured = (log: HandLog) => {
  const game = VARIANT_GAME[log.hand.variant];
  return !(game && (isStud(game) || isDrawGame(game)));
};
const facingOf = (log: HandLog, seat: number) => log.actions.filter((a) => a.seat === seat && a.toCall > 0 && (a.action === "fold" || a.action === "call" || a.action === "raise"));

/**
 * The decisions `measureHands` still has to run out (every hand, none already
 * known): the costly part, for a worker to do off the page. Decisions that
 * can't be judged are remembered as such straight away.
 */
export function equityJobs(obs: readonly Observation[]): EquityJob[] {
  const jobs: EquityJob[] = [];
  const blank: [string, null][] = [];
  for (const { log, seat } of obs) {
    if (!measured(log)) continue;
    for (const a of facingOf(log, seat)) {
      const key = keyOf(log, a);
      if (equityMemo.has(key)) continue;
      const job = jobFor(log, seat, a);
      if (job) jobs.push(job);
      else blank.push([key, null]);
    }
  }
  rememberChances(blank);
  return jobs;
}

/**
 * Counts every measure over one player's hands, in the order played (tilt and
 * adaptability depend on what came before). Opponents are told apart by name.
 */
export function measureHands(obs: readonly Observation[]): MeasureCounts {
  const m = emptyMeasures();

  /** Hands since a big loss (Infinity: none lately). */
  let sinceLoss = Infinity;
  /** What you've seen each opponent do facing bets after the flop. */
  const seen = new Map<string, { faced: number; folded: number; hands: number }>();
  for (const { log, seat, pressure } of obs) {
    const me = log.players.find((p) => p.seat === seat);
    if (!me) continue;
    // Stud and the draw games aren't measured yet: these measures read a Hold'em or Omaha board.
    if (!measured(log)) continue;
    const mine = log.actions.filter((a) => a.seat === seat);
    const pre = mine.filter((a) => a.street === "preflop");
    const vpip = pre.some((a) => a.action === "call" || a.action === "raise" || a.action === "bet");
    const bb = log.hand.bigBlind;
    const near = pressure >= NEAR;
    // Accuracy against the cards: every time you faced a bet, with everyone's cards known from the log.
    const facing = mine.filter((a) => a.toCall > 0 && (a.action === "fold" || a.action === "call" || a.action === "raise"));
    if (facing.length && me.holeCards) {
      for (const a of facing) {
        const chance = decisionChance(log, seat, a);
        if (chance === null) continue;
        const price = a.potOdds;
        if (Math.abs(chance - price) < CLOSE) continue;
        m.equity.chances++;
        if ((a.action !== "fold") === chance > price) m.equity.taken++;
      }
    }

    // Win rate: this hand's result in its big blinds (capped at 100 either way, so one cooler doesn't swamp it).
    const net = Math.max(-100, Math.min(100, me.net / bb));
    m.winBb.n++;
    m.winBb.sum += net;
    m.winBb.sumSq += net * net;

    // Tilt: the two hands after a big loss, against the rest.
    const t = sinceLoss <= 2 ? m.tiltAfter : m.tiltBase;
    t.chances++;
    if (vpip) t.taken++;

    // Bubble: VPIP near the bubble against elsewhere.
    const b = near ? m.bubbleNear : m.bubbleAway;
    b.chances++;
    if (vpip) b.taken++;

    for (const a of mine) {
      // ICM: facing a bet of a third of the stack or more.
      if (a.toCall > 0 && a.stackBefore > 0 && a.toCall >= a.stackBefore / 3) {
        const c = near ? m.icmNear : m.icmAway;
        c.chances++;
        if (a.action === "call" || a.action === "raise") c.taken++;
      }
      // Accuracy: facing a bet after the flop, the clear-cut cases.
      if (a.street !== "preflop" && a.toCall > 0 && (a.handStrength >= PAIR || a.handStrength < NO_PAIR)) {
        m.accuracy.chances++;
        const goesOn = a.action !== "fold";
        if (goesOn === a.handStrength >= PAIR) m.accuracy.taken++;
      }
      // Adaptability: first to bet after the flop with a weak hand, by who's still in.
      if (a.street !== "preflop" && a.toCall === 0 && a.handStrength < NO_PAIR) {
        const before = log.actions.filter((x) => x.actionIndex < a.actionIndex);
        const out = new Set(before.filter((x) => x.action === "fold").map((x) => x.seat));
        const rivals = log.players.filter((p) => p.seat !== seat && !out.has(p.seat));
        const read = rivals.map((p) => seen.get(p.name)).filter((r): r is { faced: number; folded: number; hands: number } => !!r && r.hands >= 20 && r.faced >= 3);
        if (read.length === rivals.length && read.length > 0) {
          const foldy = read.reduce((s, r) => s + r.folded / r.faced, 0) / read.length >= 0.5;
          const c = foldy ? m.adaptFoldy : m.adaptSticky;
          c.chances++;
          if (a.action === "bet" || a.action === "raise") c.taken++;
        }
      }
    }

    // Shove point: raises before the flop at 25 big blinds or fewer.
    for (const a of pre) {
      if ((a.action === "raise" || a.action === "bet") && a.stackBefore / bb <= 25) {
        m.shove.chances++;
        if (a.allIn) m.shove.taken++;
      }
    }

    // What this hand showed about the others (for later hands).
    for (const p of log.players) {
      if (p.seat === seat) continue;
      const r = seen.get(p.name) ?? { faced: 0, folded: 0, hands: 0 };
      r.hands++;
      for (const a of log.actions) {
        if (a.seat !== p.seat || a.street === "preflop" || a.toCall <= 0) continue;
        r.faced++;
        if (a.action === "fold") r.folded++;
      }
      seen.set(p.name, r);
    }

    sinceLoss = me.startingStack > 0 && -me.net >= me.startingStack * 0.25 ? 1 : sinceLoss + 1;
  }
  return m;
}

/** How each measure becomes one number from its counts (rates, or a ratio or difference of two rates). */
export type MeasureName = "equity" | "winRate" | "accuracy" | "tilt" | "adaptability" | "bubbleTightness" | "icmAwareness" | "shovePoint";
type CountKey = Exclude<keyof MeasureCounts, "winBb">;
export const MEASURES: Record<MeasureName, { kind: "mean" } | { kind: "rate"; of: CountKey } | { kind: "ratio" | "diff"; num: CountKey; den: CountKey }> = {
  equity: { kind: "rate", of: "equity" },
  winRate: { kind: "mean" },
  accuracy: { kind: "rate", of: "accuracy" },
  tilt: { kind: "ratio", num: "tiltAfter", den: "tiltBase" },
  adaptability: { kind: "diff", num: "adaptFoldy", den: "adaptSticky" },
  bubbleTightness: { kind: "ratio", num: "bubbleNear", den: "bubbleAway" },
  icmAwareness: { kind: "ratio", num: "icmNear", den: "icmAway" },
  shovePoint: { kind: "rate", of: "shove" },
};

const rate = (c: Count) => (c.chances ? c.taken / c.chances : NaN);

/** A measure's value from counts (NaN when there's nothing to go on). */
export function measureValue(name: MeasureName, m: MeasureCounts): number {
  const d = MEASURES[name];
  if (d.kind === "mean") return m.winBb.n ? m.winBb.sum / m.winBb.n : NaN;
  if (d.kind === "rate") return rate(m[d.of]);
  const a = rate(m[d.num]);
  const b = rate(m[d.den]);
  return d.kind === "diff" ? a - b : b > 0 ? a / b : NaN;
}

/** The counts that limit how sure a measure can be (the smaller side). */
export function measureChances(name: MeasureName, m: MeasureCounts): number {
  const d = MEASURES[name];
  if (d.kind === "mean") return m.winBb.n;
  return d.kind === "rate" ? m[d.of].chances : Math.min(m[d.num].chances, m[d.den].chances);
}

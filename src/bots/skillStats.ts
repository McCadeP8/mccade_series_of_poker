/**
 * Plays bot-only hands and measures each bot the way poker tracking software
 * would (how often it plays a hand, raises, continuation bets, bluffs...), so
 * the stats can be checked against the skills that are meant to cause them.
 *
 * Stacks are reset to the same size every hand, so the stats measure style
 * rather than how a tournament happened to go.
 */
import { isDrawGame, rankHole, type GameKind } from "../engine/games";
import { legalActions, potTotal, type Action, type BettingState } from "../engine/betting";
import { actInHand, dealHand, finishHand, isHandOver, type Hand } from "../engine/hand";
import { rankHand } from "../engine/handRank";
import type { HandResult } from "../engine/pots";
import { createRng } from "../engine/rng";
import { isStud } from "../engine/stud";
import { configFromLog, type HandLog } from "../engine/handLog";
import { botView, type OpponentRead, type Skills, type TournamentInfo } from "./botInput";
import { CALM, chooseSkilledAction, positionScore, updateMemory, type BotMemory } from "./skilledBot";

/** A count of chances and how many were taken. */
export interface Rate {
  chances: number;
  taken: number;
}
const rate = (): Rate => ({ chances: 0, taken: 0 });
export const ratio = (r: Rate) => (r.chances ? r.taken / r.chances : 0);

export interface BotStats {
  hands: number;
  /** Put money in voluntarily before the flop. */
  vpip: Rate;
  /** Raised before the flop. */
  pfr: Rate;
  vpipLate: Rate;
  vpipEarly: Rate;
  /** Raise first in: everyone before folded, did it open with a raise? */
  rfi: Rate;
  threeBet: Rate;
  foldToThreeBet: Rate;
  steal: Rate;
  blindDefense: Rate;
  cBet: Rate;
  foldToBet: Rate;
  /** Postflop bets and raises out of bets, raises and calls. */
  aggression: Rate;
  /** With no pair and no draw postflop: how often it bet or raised. */
  bluff: Rate;
  checkRaise: Rate;
  /** Facing a river bet: how often it called or raised. */
  riverCall: Rate;
  /** Saw the flop: went to showdown? */
  wtsd: Rate;
  /** Went to showdown: won chips? */
  wonAtShowdown: Rate;
  /** Facing a continuation bet on the flop: folded? */
  foldToCBet: Rate;
  /** Saw the flop: won chips (with or without a showdown)? */
  wwsf: Rate;
  /** Sum of postflop opening bets as a share of the pot, and how many. */
  betSizeSum: number;
  betCount: number;
  /** Chips won or lost over all hands. */
  net: number;
  /** Sum of each hand's net squared, for the spread of results. */
  netSquares: number;
  /** Hands where it ended up with more chips than it started with. */
  handsWon: number;
}

export function emptyStats(): BotStats {
  return {
    hands: 0, vpip: rate(), pfr: rate(), vpipLate: rate(), vpipEarly: rate(), rfi: rate(), threeBet: rate(), wtsd: rate(), wonAtShowdown: rate(), foldToCBet: rate(), wwsf: rate(),
    foldToThreeBet: rate(), steal: rate(), blindDefense: rate(), cBet: rate(), foldToBet: rate(),
    aggression: rate(), bluff: rate(), checkRaise: rate(), riverCall: rate(), betSizeSum: 0, betCount: 0, net: 0, netSquares: 0, handsWon: 0,
  };
}

const STREETS = ["preflop", "flop", "turn", "river"] as const;
const aggressive = (a: Action) => a.type === "raise" || a.type === "bet";

/** Records one decision into the acting bot's stats. */
function record(stats: BotStats, hand: Hand, seat: number, action: Action, flags: SeatFlags) {
  const b = hand.betting;
  const legal = legalActions(b)!;
  const street = b.street;
  const n = b.players.length;
  const fromButton = (seat - b.button + n) % n;
  const pos = positionScore(fromButton, n);
  const preflopLog = b.log.filter((r) => r.street === "preflop");
  const raises = preflopLog.filter((r) => r.type === "raise");
  const isBlind = seat === b.smallBlindSeat || seat === b.bigBlindSeat;

  if (street === "preflop") {
    if (!flags.actedPreflop) {
      flags.actedPreflop = true;
      if (preflopLog.every((r) => r.type === "fold")) {
        stats.rfi.chances++;
        if (aggressive(action)) stats.rfi.taken++;
      }
      // Steal chance: first in from the cutoff, button or small blind.
      if (preflopLog.every((r) => r.type === "fold") && (pos >= 0.75 || seat === b.smallBlindSeat)) {
        stats.steal.chances++;
        if (aggressive(action)) stats.steal.taken++;
      }
      if (raises.length === 1) {
        stats.threeBet.chances++;
        if (aggressive(action)) stats.threeBet.taken++;
        const raiser = raises[0]!.seat;
        const raiserPos = positionScore((raiser - b.button + n) % n, n);
        if (isBlind && raiserPos >= 0.75 && !preflopLog.some((r) => r.type === "call")) {
          stats.blindDefense.chances++;
          if (action.type !== "fold") stats.blindDefense.taken++;
        }
      }
    }
    if (flags.raisedPreflop && legal.callAmount > 0 && !flags.facedThreeBet) {
      flags.facedThreeBet = true;
      stats.foldToThreeBet.chances++;
      if (action.type === "fold") stats.foldToThreeBet.taken++;
    }
    if (action.type === "call" || aggressive(action)) flags.vpip = true;
    if (aggressive(action)) flags.raisedPreflop = true;
    return;
  }

  // Stud: third street plays the part of preflop for VPIP and raising (a bring-in isn't voluntary).
  if (street === "third") {
    if ((action.type === "call" && !legal.mustBringIn) || aggressive(action)) flags.vpip = true;
    if (aggressive(action)) flags.raisedPreflop = true;
  }

  // After the flop.
  const streetLog = b.log.filter((r) => r.street === street);
  const facingBet = legal.callAmount > 0;
  if (street === "flop" && flags.lastPreflopRaiser && !facingBet && !streetLog.some((r) => r.type === "bet")) {
    if (!flags.cBetChance) {
      flags.cBetChance = true;
      stats.cBet.chances++;
      if (aggressive(action)) stats.cBet.taken++;
    }
  }
  // Fold to c-bet: the preflop raiser made the only bet on the flop, and this player faces it.
  if (street === "flop" && facingBet && !flags.facedCBet) {
    const lastRaise = [...b.log].reverse().find((r) => r.street === "preflop" && r.type === "raise");
    const flopAggression = streetLog.filter((r) => r.type === "bet" || r.type === "raise");
    if (lastRaise && lastRaise.seat !== seat && flopAggression.length === 1 && flopAggression[0]!.type === "bet" && flopAggression[0]!.seat === lastRaise.seat) {
      flags.facedCBet = true;
      stats.foldToCBet.chances++;
      if (action.type === "fold") stats.foldToCBet.taken++;
    }
  }
  if (facingBet) {
    stats.foldToBet.chances++;
    if (action.type === "fold") stats.foldToBet.taken++;
    if (streetLog.some((r) => r.seat === seat && r.type === "check")) {
      stats.checkRaise.chances++;
      if (aggressive(action)) stats.checkRaise.taken++;
    }
    if (street === "river") {
      stats.riverCall.chances++;
      if (action.type !== "fold") stats.riverCall.taken++;
    }
  }
  if (aggressive(action) || action.type === "call") {
    stats.aggression.chances++;
    if (aggressive(action)) stats.aggression.taken++;
  }
  // Stud's and the draw games' bluffs and bet sizes aren't measured yet (fixed limits; no board to pair).
  if (isStud(hand.config.game) || isDrawGame(hand.config.game)) return;
  // Bluff: no pair made with a hole card and no strong draw.
  const hole = hand.holeCards[seat]!;
  const made = rankHole(hole, hand.board);
  const boardOnly = hand.board.length >= 5 ? rankHand(hand.board).category : 0;
  if (made.category === 0 || (made.category <= boardOnly && made.category <= 2)) {
    const ranks = hole.map((c) => c.rank);
    const pairsBoard = hand.board.some((c) => ranks.includes(c.rank)) || ranks[0] === ranks[1];
    if (!pairsBoard) {
      stats.bluff.chances++;
      if (aggressive(action)) stats.bluff.taken++;
    }
  }
  if (aggressive(action) && !facingBet && action.type === "raise") {
    const pot = potTotal(b);
    stats.betSizeSum += (action.to - b.players[seat]!.committed) / pot;
    stats.betCount++;
  }
}

interface SeatFlags {
  actedPreflop: boolean;
  vpip: boolean;
  raisedPreflop: boolean;
  facedThreeBet: boolean;
  lastPreflopRaiser: boolean;
  cBetChance: boolean;
  facedCBet: boolean;
}

export interface SimOptions {
  readonly hands: number;
  readonly seed: number;
  /** Stack in big blinds, reset every hand. */
  readonly stackBb?: number;
  /** Pot-limit betting (Omaha is pot-limit unless `limit`; this makes Hold'em and the draw games pot-limit too). */
  readonly potLimit?: boolean;
  readonly equityTrials?: number;
  /** Tournament standing passed to every bot (for example, sitting on the bubble). */
  readonly tournament?: TournamentInfo;
  /** Carry tilt from hand to hand: big losses put a bot on tilt. */
  readonly tilt?: boolean;
  /** Give each bot reads on the others, built from what it has seen them do (default on). */
  readonly reads?: boolean;
  /** Called with every finished hand (for building hand logs in calibration runs). */
  readonly onHand?: (hand: Hand, result: HandResult, handIndex: number) => void;
  /** The game (Hold'em if missing); Omaha games are played pot-limit here unless `limit`. */
  readonly game?: GameKind;
  /** Fixed-limit betting (Limit Hold'em, Limit Omaha Hi-Lo). */
  readonly limit?: boolean;
}

const newFlags = (): SeatFlags => ({ actedPreflop: false, vpip: false, raisedPreflop: false, facedThreeBet: false, lastPreflopRaiser: false, cBetChance: false, facedCBet: false });

/** Adds up several players' stats (for example, everyone of one style). */
export function mergeStats(list: readonly BotStats[]): BotStats {
  const total = emptyStats();
  for (const st of list) {
    for (const key of Object.keys(total) as (keyof BotStats)[]) {
      const v = st[key];
      if (typeof v === "number") (total[key] as number) += v;
      else {
        (total[key] as Rate).chances += v.chances;
        (total[key] as Rate).taken += v.taken;
      }
    }
  }
  return total;
}

/**
 * Tracks stats during real play (a tournament or the game screen), keyed by a
 * player id that stays the same while hand seats change. Call `action` before
 * each action is applied and `endHand` once the hand is over.
 */
export class StatTracker {
  /** Pass another tracker's `stats` to count into the same totals with separate per-hand state. */
  constructor(readonly stats = new Map<string | number, BotStats>()) {}
  private flags: SeatFlags[] = [];
  private ids: readonly (string | number)[] = [];
  private lastStreet: BettingState["street"] = "preflop";

  of(id: string | number): BotStats {
    let st = this.stats.get(id);
    if (!st) this.stats.set(id, (st = emptyStats()));
    return st;
  }

  /** A new hand: `ids[handSeat]` is who sits in each hand seat. */
  startHand(ids: readonly (string | number)[]): void {
    this.ids = ids;
    this.flags = ids.map(newFlags);
    this.lastStreet = "preflop";
  }

  action(hand: Hand, seat: number, action: Action): void {
    const b = hand.betting;
    if (b.street !== this.lastStreet && this.lastStreet === "preflop") {
      const lastRaise = [...b.log].reverse().find((r) => r.street === "preflop" && r.type === "raise");
      if (lastRaise) this.flags[lastRaise.seat]!.lastPreflopRaiser = true;
    }
    this.lastStreet = b.street;
    record(this.of(this.ids[seat]!), hand, seat, action, this.flags[seat]!);
  }

  /** Once the hand is over. `startStacks` and `endStacks` are by hand seat. */
  endHand(hand: Hand, startStacks: readonly number[], endStacks: readonly number[]): void {
    const b = hand.betting;
    const n = this.ids.length;
    // Stud has no flop: reaching fourth street plays its part.
    const studHand = isStud(hand.config.game);
    // Draw games: staying in for the first draw plays its part.
    const sawFlop = studHand
      ? b.log.some((r) => r.street !== "third") || b.status === "showdown"
      : isDrawGame(hand.config.game)
        ? b.log.some((r) => r.street !== "preflop")
        : hand.board.length >= 3;
    const showdown = b.players.filter((p) => !p.folded).length >= 2;
    this.ids.forEach((id, seat) => {
      const st = this.of(id);
      const f = this.flags[seat]!;
      const net = endStacks[seat]! - startStacks[seat]!;
      st.hands++;
      st.net += net;
      st.netSquares += net * net;
      if (net > 0) st.handsWon++;
      st.vpip.chances++;
      st.pfr.chances++;
      if (f.vpip) st.vpip.taken++;
      if (f.raisedPreflop) st.pfr.taken++;
      const pos = positionScore((seat - b.button + n) % n, n);
      const isBlind = seat === b.smallBlindSeat || seat === b.bigBlindSeat;
      if (pos >= 0.75) {
        st.vpipLate.chances++;
        if (f.vpip) st.vpipLate.taken++;
      } else if (!isBlind && pos <= 0.3) {
        st.vpipEarly.chances++;
        if (f.vpip) st.vpipEarly.taken++;
      }
      // Saw the flop: did not fold before it.
      const foldedPreflop = b.log.some((r) => r.seat === seat && r.type === "fold" && r.street === (studHand ? "third" : "preflop"));
      if (sawFlop && !foldedPreflop) {
        st.wtsd.chances++;
        st.wwsf.chances++;
        if (net > 0) st.wwsf.taken++;
        if (showdown && !b.players[seat]!.folded) {
          st.wtsd.taken++;
          st.wonAtShowdown.chances++;
          if (net > 0) st.wonAtShowdown.taken++;
        }
      }
    });
  }
}

/** Plays `hands` hands with these bots at one table and returns each bot's stats. */
export function simulateTable(bots: readonly Skills[], options: SimOptions): BotStats[] {
  const rng = createRng(options.seed);
  const stats = bots.map(emptyStats);
  const n = bots.length;
  const bb = 10;
  const stack = (options.stackBb ?? 100) * bb;
  const memories: BotMemory[] = bots.map(() => CALM);
  for (let h = 0; h < options.hands; h++) {
    // Bots keep their seats; the button moves one seat each hand.
    const omaha = options.game !== undefined && options.game !== "holdem" && !isStud(options.game);
    // Stud: the WSOP's proportions, an ante and a bring-in each about a third of the small bet (`bb`).
    let hand = isStud(options.game) ? dealHand({
      stacks: bots.map(() => stack), button: h % n, smallBlind: 3, bigBlind: bb, ante: 3, bringIn: 3, anteType: "each", limit: true, game: options.game, seed: (options.seed * 7919 + h) >>> 0,
    }) : dealHand({
      stacks: bots.map(() => stack), button: h % n, smallBlind: bb / 2, bigBlind: bb, ante: bb, anteType: "bigBlind", seed: (options.seed * 7919 + h) >>> 0,
      // Omaha is pot-limit unless `limit`; draw games are no-limit unless `limit`.
      ...(omaha ? { game: options.game, potLimit: !options.limit && !isDrawGame(options.game) } : {}),
      ...(options.potLimit && !options.limit ? { potLimit: true } : {}),
      ...(options.limit ? { limit: true, ante: 0 } : {}),
    });
    const flags: SeatFlags[] = bots.map(() => ({ actedPreflop: false, vpip: false, raisedPreflop: false, facedThreeBet: false, lastPreflopRaiser: false, cBetChance: false, facedCBet: false }));
    let lastStreet: BettingState["street"] = "preflop";
    while (!isHandOver(hand)) {
      const b = hand.betting;
      if (b.street !== lastStreet && lastStreet === "preflop") {
        const lastRaise = [...b.log].reverse().find((r) => r.street === "preflop" && r.type === "raise");
        if (lastRaise) flags[lastRaise.seat]!.lastPreflopRaiser = true;
      }
      lastStreet = b.street;
      const legal = legalActions(b)!;
      const seat = legal.seat;
      // Reads come from public actions only: every bot sees the same table.
      const reads = options.reads === false ? undefined : stats.map(readOf);
      const action = chooseSkilledAction(botView(hand, seat), legal, bots[seat]!, rng, {
        reads,
        equityTrials: options.equityTrials ?? 40,
        tournament: options.tournament,
        memory: memories[seat],
      });
      record(stats[seat]!, hand, seat, action, flags[seat]!);
      hand = actInHand(hand, action);
    }
    const result = finishHand(hand);
    options.onHand?.(hand, result, h);
    bots.forEach((_, seat) => {
      const s = stats[seat]!;
      const handNet = result.finalStacks[seat]! - stack;
      s.net += handNet;
      s.netSquares += handNet * handNet;
      if (handNet > 0) s.handsWon++;
      if (options.tilt) memories[seat] = updateMemory(memories[seat]!, bots[seat]!, handNet, stack);
      s.hands++;
      s.vpip.chances++;
      s.pfr.chances++;
      if (flags[seat]!.vpip) s.vpip.taken++;
      if (flags[seat]!.raisedPreflop) s.pfr.taken++;
      const fromButton = (seat - (h % n) + n) % n;
      const pos = positionScore(fromButton, n);
      const isBlind = fromButton === 1 || fromButton === 2 || (n === 2 && fromButton === 1);
      if (pos >= 0.75) {
        s.vpipLate.chances++;
        if (flags[seat]!.vpip) s.vpipLate.taken++;
      } else if (!isBlind && pos <= 0.3) {
        s.vpipEarly.chances++;
        if (flags[seat]!.vpip) s.vpipEarly.taken++;
      }
    });
  }
  return stats;
}

/** What a watching player would have learned about a bot from its play so far. */
function readOf(s: BotStats): OpponentRead {
  return {
    looseness: ratio(s.vpip),
    aggression: ratio(s.aggression),
    foldsToBets: ratio(s.foldToBet),
    handsSeen: s.hands,
    showdownsSeen: 0,
  };
}

/** The headline numbers, as shares from 0 to 1 (bet size as a share of the pot). */
export function summarize(s: BotStats) {
  return {
    vpip: ratio(s.vpip),
    pfr: ratio(s.pfr),
    raiseShare: s.vpip.taken ? s.pfr.taken / s.vpip.taken : 0,
    rfi: ratio(s.rfi),
    wtsd: ratio(s.wtsd),
    wonAtShowdown: ratio(s.wonAtShowdown),
    foldToCBet: ratio(s.foldToCBet),
    wwsf: ratio(s.wwsf),
    // Late minus early, as a share of both: tight players have small gaps in absolute terms.
    positionGap: (ratio(s.vpipLate) - ratio(s.vpipEarly)) / Math.max(0.01, ratio(s.vpipLate) + ratio(s.vpipEarly)),
    threeBet: ratio(s.threeBet),
    foldToThreeBet: ratio(s.foldToThreeBet),
    steal: ratio(s.steal),
    blindDefense: ratio(s.blindDefense),
    cBet: ratio(s.cBet),
    foldToBet: ratio(s.foldToBet),
    aggression: ratio(s.aggression),
    bluff: ratio(s.bluff),
    checkRaise: ratio(s.checkRaise),
    riverCall: ratio(s.riverCall),
    betSize: s.betCount ? s.betSizeSum / s.betCount : 0,
  };
}

/** Spearman rank correlation: 1 when one list rises exactly as the other does. */
export function rankCorrelation(xs: readonly number[], ys: readonly number[]): number {
  const ranks = (v: readonly number[]) => {
    const order = v.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
    const r = new Array<number>(v.length);
    order.forEach(([, i], k) => (r[i] = k));
    return r;
  };
  const rx = ranks(xs), ry = ranks(ys);
  const n = xs.length;
  const mean = (n - 1) / 2;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) {
    num += (rx[i]! - mean) * (ry[i]! - mean);
    dx += (rx[i]! - mean) ** 2;
    dy += (ry[i]! - mean) ** 2;
  }
  return num / Math.sqrt(dx * dy);
}

export { STREETS };

/**
 * Counts a finished hand into a tracker from its log, replaying it action by
 * action, for hands nobody watched live (other tables).
 */
export function trackFromLog(into: StatTracker, log: HandLog, idOf: (tableSeat: number) => string | number = (s) => s): void {
  // A scratch tracker on the same totals, so a hand being counted live in `into` isn't disturbed.
  const tracker = new StatTracker(into.stats);
  let hand = dealHand(configFromLog(log));
  const bySeat = log.players.slice().sort((a, b) => a.seat - b.seat);
  tracker.startHand(bySeat.map((p) => idOf(p.tableSeat)));
  for (const row of log.actions.slice().sort((a, b) => a.actionIndex - b.actionIndex)) {
    const action: Action =
      row.action === "bet" || row.action === "raise"
        ? { type: row.action, to: row.to }
        : row.action === "bringIn"
          ? { type: "call" }
          : row.action === "draw"
            ? { type: "draw", discard: [0, 1, 2, 3, 4].filter((i) => (row.discard ?? 0) & (1 << i)) }
            : { type: row.action };
    tracker.action(hand, row.seat, action);
    hand = actInHand(hand, action);
  }
  tracker.endHand(hand, bySeat.map((p) => p.startingStack), bySeat.map((p) => p.finalStack));
}

/**
 * Hands, VPIP and PFR by person, for hands nobody kept a log of (a live series
 * event playing in the background): [hands, VPIP chances, VPIP taken, PFR
 * chances, PFR taken]. Small enough to keep for thousands of players.
 */
export type HandCounts = Readonly<Record<number, readonly number[]>>;

/** The counts of some finished hands, by person. */
export function countsFromLogs(logs: readonly HandLog[], personOf: (tableSeat: number) => number): HandCounts {
  const scratch = new StatTracker();
  for (const log of logs) trackFromLog(scratch, log, personOf);
  const out: Record<number, number[]> = {};
  for (const [person, s] of scratch.stats) out[Number(person)] = [s.hands, s.vpip.chances, s.vpip.taken, s.pfr.chances, s.pfr.taken];
  return out;
}

/** Two sets of counts added together. */
export function addCounts(a: HandCounts | undefined, b: HandCounts): HandCounts {
  if (!a) return b;
  const out: Record<number, readonly number[]> = { ...a };
  for (const [person, c] of Object.entries(b)) {
    const was = out[Number(person)];
    out[Number(person)] = was ? c.map((x, i) => x + (was[i] ?? 0)) : c;
  }
  return out;
}

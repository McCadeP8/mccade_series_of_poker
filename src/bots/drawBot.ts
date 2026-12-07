/**
 * How bots play the draw games (2-7 Single Draw, 2-7 and A-5 Triple Draw,
 * Badugi): what to keep, and how to bet, by their chance of winning against
 * the price, in their own style.
 *
 * What to keep (`keepPolicy`) is the standard play: stand pat on a good made
 * hand (how good depends on the draws left: an 8 with three to come, a 9
 * with two, a ten with the last), otherwise keep the low cards that fit
 * (no pairs; in Badugi, no two of a suit) and draw the rest, never more than
 * four kept short of a made hand. A sloppy player (low Accuracy) keeps a card
 * too high now and then, or stands pat too light or breaks too much; a
 * bluffer (Bluff) sometimes stands pat on nothing heads-up ("snowing").
 *
 * The chance of winning comes from dealing out the rest of the hand many
 * times: each opponent's hand as their draws say (stood pat: a made hand;
 * drew one: four good cards and one more; drew three: little), then every
 * draw still to come played by the same keep rules, and the hands compared.
 * Bets and raises from others make their hands better than that, which sharp
 * players weigh. Betting then works as the Stud bot's does (`studBot.ts`);
 * No-Limit Single Draw adds bet sizes and push-or-fold when short.
 */
import { isDrawing, type Action, type LegalActions } from "../engine/betting";
import { createDeck, type Card } from "../engine/cards";
import { acesHigh, drawCardCount, drawRounds, drawStrength, isSplitDraw, rankBadugiHalf, rankDraw, type DrawGame } from "../engine/draw";
import { rankHand } from "../engine/handRank";
import type { Rng } from "../engine/rng";
import type { BotView, Skills } from "./botInput";

const key = (c: Card) => c.rank * 4 + "cdhs".indexOf(c.suit);
/** A card's rank as the game counts it: aces high in 2-7 and Badeucy, low in A-5, Badugi and Badacey. */
const rankIn = (game: DrawGame, c: Card) => (acesHigh(game) ? c.rank : c.rank === 14 ? 1 : c.rank);
const is27 = (game: DrawGame) => game === "draw27" || game === "triple27" || game === "badeucy";

/** The worst made hand (its top card) worth standing pat on, by draws left. */
function patTop(game: DrawGame, drawsLeft: number): number {
  if (game === "badugi") return drawsLeft >= 3 ? 11 : drawsLeft === 2 ? 12 : 13;
  if (game === "draw27" || game === "draw5") return 10;
  return drawsLeft >= 3 ? 8 : drawsLeft === 2 ? 9 : 10;
}
/** The highest card worth keeping to draw to. */
function keepMax(game: DrawGame, drawsLeft: number): number {
  if (game === "badugi") return drawsLeft >= 3 ? 8 : drawsLeft === 2 ? 9 : 10;
  if (game === "draw27" || game === "draw5") return 8;
  return drawsLeft >= 2 ? 7 : 8;
}

/** Whether a five-card 2-7 hand is made (no pair, no straight, no flush), and its top card. */
function made27(hand: readonly Card[]): number | null {
  const ranks = hand.map((c) => c.rank).sort((a, b) => b - a);
  if (new Set(ranks).size < 5) return null;
  if (ranks[0]! - ranks[4]! === 4) return null;
  if (hand.every((c) => c.suit === hand[0]!.suit)) return null;
  return ranks[0]!;
}

export interface KeepStyle {
  /** Added to the top card worth keeping (a sloppy player keeps a 9). */
  readonly keepLoose?: number;
  /** Added to the worst hand worth standing pat on. */
  readonly patLoose?: number;
}

/**
 * The cards to throw away (indices), playing it straight: pat on a good
 * made hand, else keep the low cards that fit and draw the rest.
 */
export function keepPolicy(game: DrawGame, hand: readonly Card[], drawsLeft: number, style: KeepStyle = {}): number[] {
  if (game === "draw5") return keepHigh(hand, style);
  const pat = patTop(game, drawsLeft) + (style.patLoose ?? 0);
  const top = keepMax(game, drawsLeft) + (style.keepLoose ?? 0);
  const n = hand.length;
  if (game === "badugi") {
    const best = rankDraw(game, hand);
    if (best.ranks.length === 4 && best.ranks[0]! <= pat) return [];
    // Keep the best badugi cards that are low enough (break a high badugi's top card).
    let keep = best.cards.filter((c) => rankIn(game, c) <= top);
    if (best.ranks.length === 4 && keep.length === 4) keep = keep.sort((a, b) => rankIn(game, a) - rankIn(game, b)).slice(0, 3);
    return hand.flatMap((c, i) => (keep.includes(c) ? [] : [i]));
  }
  if (game === "tripleA5" || game === "badacey") {
    const ranks = hand.map((c) => rankIn(game, c));
    if (new Set(ranks).size === 5 && Math.max(...ranks) <= pat) return [];
  } else {
    const made = made27(hand);
    if (made !== null && made <= pat) return [];
  }
  // Keep the lowest card of each rank, up to four, no higher than `top`.
  const order = hand.map((c, i) => ({ c, i, r: rankIn(game, c) })).sort((a, b) => a.r - b.r);
  const keep: number[] = [];
  const seen = new Set<number>();
  for (const x of order) {
    if (keep.length >= 4 || x.r > top || seen.has(x.r)) continue;
    // 2-7: an ace is a high card, and a deuce-to-six run keeps a straight alive: keep it only if it isn't the fifth card of one.
    seen.add(x.r);
    keep.push(x.i);
  }
  return Array.from({ length: n }, (_, i) => i).filter((i) => !keep.includes(i));
}

/**
 * Five Card Draw (high): stand pat on a straight or better; keep trips (draw
 * two), two pair (draw one), a pair (draw three); four to a flush or an
 * open-ended straight draws one; otherwise keep an ace or king (and a second
 * big card of its suit) and draw the rest. A loose player (`keepLoose`) keeps a
 * kicker with a pair.
 */
function keepHigh(hand: readonly Card[], style: KeepStyle = {}): number[] {
  const all = hand.map((_, i) => i);
  const high = rankHand(hand);
  if (high.category >= 4) return [];
  const counts = new Map<number, number>();
  for (const c of hand) counts.set(c.rank, (counts.get(c.rank) ?? 0) + 1);
  const throwUnless = (keep: (c: Card, i: number) => boolean) => all.filter((i) => !keep(hand[i]!, i));
  if (high.category >= 1) {
    // Keep every card that pairs (trips, two pair, a pair); with one pair a loose player keeps an ace kicker too.
    const kicker = high.category === 1 && (style.keepLoose ?? 0) > 0 ? hand.find((c) => c.rank === 14 && counts.get(14) === 1) : undefined;
    return throwUnless((c) => counts.get(c.rank)! >= 2 || c === kicker);
  }
  const bySuit = new Map<string, number[]>();
  hand.forEach((c, i) => bySuit.set(c.suit, [...(bySuit.get(c.suit) ?? []), i]));
  const four = [...bySuit.values()].find((idx) => idx.length === 4);
  if (four) return all.filter((i) => !four.includes(i));
  // Four in a row (open-ended): ranks r..r+3, not A-K-Q-J or A-2-3-4 (those draw to one end).
  const ranks = new Set<number>(hand.map((c) => c.rank));
  for (let lo = 2; lo <= 10; lo++) {
    if ([0, 1, 2, 3].every((k) => ranks.has(lo + k)) && lo + 3 < 14) {
      const used = new Set<number>();
      return all.filter((i) => {
        const r = hand[i]!.rank;
        if (r >= lo && r <= lo + 3 && !used.has(r)) {
          used.add(r);
          return false;
        }
        return true;
      });
    }
  }
  const big = all.filter((i) => hand[i]!.rank >= 13).sort((a, b) => hand[b]!.rank - hand[a]!.rank).slice(0, 1);
  return all.filter((i) => !big.includes(i));
}

/** My share of the pot (0 to 1) when these hands are shown down: the first hand is mine. */
function shareOf(game: DrawGame, hands: readonly (readonly Card[])[]): number {
  const half = (scores: readonly number[]) => {
    const best = Math.min(...scores);
    return scores[0] === best ? 1 / scores.filter((s) => s === best).length : 0;
  };
  if (isSplitDraw(game)) return 0.5 * half(hands.map((h) => rankDraw(game, h).score)) + 0.5 * half(hands.map((h) => rankBadugiHalf(game, h).score));
  return half(hands.map((h) => rankDraw(game, h).score));
}

/** Draws still to come: before the next betting round, or this one if a draw is under way. */
export function drawsLeftIn(view: BotView, game: DrawGame): number {
  const b = view.betting;
  return drawRounds(game) - (b.drawsDone ?? 0);
}

/** How many cards each seat took at its last draw (null: no draw yet). Everyone sees this. */
function lastDraws(view: BotView): (number | null)[] {
  const out: (number | null)[] = view.betting.players.map(() => null);
  for (const r of view.betting.log) if (r.type === "draw") out[r.seat] = r.drew ?? 0;
  return out;
}

export interface DrawRead {
  /** 0 to 1: how much the player reads opponents' hands from how they drew and came in. */
  readonly ranges: number;
}

/**
 * My expected share of the pot (0 to 1): every unseen card dealt at random,
 * opponents' hands shaped by how they drew, then the rest of the draws played out.
 */
export function drawEquity(view: BotView, game: DrawGame, trials: number, rng: Rng, read: DrawRead = { ranges: 1 }): number {
  const players = view.betting.players;
  const me = view.seat;
  const opponents = players.filter((p) => !p.folded && p.seat !== me).map((p) => p.seat);
  if (opponents.length === 0) return 1;
  const n = drawCardCount(game);
  const mine = new Set(view.holeCards.map(key));
  const unseen = createDeck().filter((c) => !mine.has(key(c)));
  const last = lastDraws(view);
  // Draws to come after now: in a draw under way, mine counts (I haven't drawn yet if I'm to act).
  const left = drawsLeftIn(view, game);
  const raisedPre = new Set(view.betting.log.filter((r) => r.street === "preflop" && (r.type === "raise" || r.type === "bet")).map((r) => r.seat));
  let share = 0;
  for (let t = 0; t < trials; t++) {
    const deck = unseen.slice();
    let topIdx = 0;
    const next = () => {
      // Out of cards (seven players drawing twice can use more than a deck): the dealer reshuffles the discards; a random unseen card stands in.
      if (topIdx >= deck.length) return deck[Math.floor(rng() * deck.length)]!;
      const j = topIdx + Math.floor(rng() * (deck.length - topIdx));
      [deck[topIdx], deck[j]] = [deck[j]!, deck[topIdx]!];
      return deck[topIdx++]!;
    };
    /** Cards from the deck that fit a hand being kept: low enough, no pair (Badugi: no two of a suit). */
    const takeKeepers = (count: number, ceiling: number) => {
      const out: Card[] = [];
      const skipped: Card[] = [];
      while (out.length < count && topIdx < deck.length) {
        const c = next();
        const fits = rankIn(game, c) <= ceiling && !out.some((o) => rankIn(game, o) === rankIn(game, c) || (game === "badugi" && o.suit === c.suit));
        if (fits || rng() > read.ranges) out.push(c);
        else skipped.push(c);
      }
      // Put back what didn't fit, so it can still be drawn later.
      for (const c of skipped) {
        topIdx--;
        const at = deck.indexOf(c);
        [deck[at], deck[topIdx]] = [deck[topIdx]!, deck[at]!];
      }
      while (out.length < count) out.push(next());
      return out;
    };
    const hands: Card[][] = [view.holeCards.slice()];
    for (const seat of opponents) {
      const drew = last[seat] ?? null;
      if (game === "draw5") {
        // Five Card Draw: a hand that keeps what they kept. Deal five, and (a few tries) deal again until the
        // standard play would throw as many cards as they drew; then those cards are replaced at random.
        let hand = Array.from({ length: n }, next);
        if (drew !== null) {
          for (let tries = 0; tries < 8 && keepHigh(hand).length !== drew && rng() < read.ranges; tries++) {
            for (const c of hand) {
              topIdx--;
              const at = deck.indexOf(c);
              [deck[at], deck[topIdx]] = [deck[topIdx]!, deck[at]!];
            }
            hand = Array.from({ length: n }, next);
          }
          for (const i of keepHigh(hand).slice(0, drew)) hand[i] = next();
        }
        hands.push(hand);
        continue;
      }
      if (drew === null) {
        // Before any draw: a player who raised keeps a better start, sharp readers expect.
        const keepers = raisedPre.has(seat) ? 3 : 2;
        hands.push([...takeKeepers(keepers, keepMax(game, 3) + 1), ...Array.from({ length: n - keepers }, next)]);
      } else {
        // Stood pat: a made hand (no higher than they'd stand on). Drew k: n - k good cards and k random ones.
        const ceiling = drew === 0 ? patTop(game, left + 1) : keepMax(game, left + 1);
        hands.push([...takeKeepers(n - drew, ceiling), ...Array.from({ length: drew }, next)]);
      }
    }
    // The draws still to come, everyone playing straight.
    for (let d = left; d >= 1; d--) {
      for (let h = 0; h < hands.length; h++) {
        const throwAway = keepPolicy(game, hands[h]!, d);
        for (const i of throwAway) if (topIdx < deck.length) hands[h]![i] = next();
      }
    }
    share += shareOf(game, hands);
  }
  return share / trials;
}

/** Where an average player sits on each style skill (the bot's internal scale; as in `studBot.ts`). */
const MIDDLE: Partial<Record<keyof Skills, number>> = {
  handsPlayed: 25, raiseVsCall: 45, reRaise: 40, steal: 45, blindDefense: 40, foldToBets: 75, aggression: 68, bluff: 20, showdown: 32, checkRaise: 35,
};

export interface DrawContext {
  /** 0 to 1: how far the tournament situation says to protect the stack. */
  readonly caution?: number;
}

/** A draw: which cards to throw away. */
export function chooseDraw(view: BotView, skills: Skills, rng: Rng): Action {
  const game = view.game as DrawGame;
  const unit = (name: keyof Skills) => (skills[name] ?? 50) / 100;
  const d = (name: keyof Skills) => ((skills[name] ?? 50) - (MIDDLE[name] ?? 50)) / 50;
  const acc = unit("accuracy");
  const left = drawsLeftIn(view, game);
  const sloppy = 1 - acc;
  const style: KeepStyle = {
    keepLoose: rng() < sloppy * 0.35 ? 1 : 0,
    patLoose: rng() < sloppy * 0.3 ? (rng() < 0.5 ? 1 : -1) : 0,
  };
  const throwAway = keepPolicy(game, view.holeCards, left, style);
  // Snowing: heads-up, the other player drawing two or more, a bluffer stands pat on nothing (most often on the last draw).
  const live = view.betting.players.filter((p) => !p.folded && p.seat !== view.seat);
  const last = lastDraws(view);
  const theyDrewMany = live.length === 1 && (last[live[0]!.seat] ?? 3) >= 2;
  if (throwAway.length >= 3 && theyDrewMany && rng() < Math.max(0, (0.04 + 0.1 * d("bluff")) * (left === 1 ? 1.5 : 0.6))) return { type: "draw", discard: [] };
  return { type: "draw", discard: throwAway };
}

/**
 * A draw-game decision: the draw itself, or a bet. `skills` are as the bot
 * plays them (`effectiveSkills`).
 */
export function chooseDrawAction(view: BotView, legal: LegalActions, skills: Skills, rng: Rng, trials = 40, context: DrawContext = {}): Action {
  if (legal.draw || isDrawing(view.betting)) return chooseDraw(view, skills, rng);
  const game = view.game as DrawGame;
  const unit = (name: keyof Skills) => (skills[name] ?? 50) / 100;
  const d = (name: keyof Skills) => ((skills[name] ?? 50) - (MIDDLE[name] ?? 50)) / 50;
  const acc = unit("accuracy");
  const b = view.betting;
  const players = b.players;
  const me = players[view.seat]!;
  const street = b.street;
  const pot = players.reduce((sum, p) => sum + p.totalCommitted, b.deadMoney);
  const live = players.filter((p) => !p.folded);
  const opponents = live.length - 1;
  const fair = 1 / (opponents + 1);
  const streetLog = b.log.filter((r) => r.street === street && r.type !== "draw");
  const aggressionHere = streetLog.filter((r) => r.seat !== view.seat && (r.type === "raise" || r.type === "bet")).length;
  const othersAggression = b.log.filter((r) => r.seat !== view.seat && (r.type === "raise" || r.type === "bet")).length;
  const noLimit = !b.limit;
  const preflop = street === "preflop";
  const left = drawsLeftIn(view, game);

  // Before the first draw a full table plays against those who have come in (and one more to act).
  let equity = drawEquity(view, game, Math.max(24, trials), rng, { ranges: Math.max(0, Math.min(1, (acc - 0.15) / 0.6)) });
  equity *= Math.pow(0.88, Math.min(4, othersAggression) * (0.3 + 0.7 * acc));
  equity = Math.max(0, Math.min(1, equity * (1 + (rng() - 0.5) * 0.9 * (1 - acc))));
  // Preflop, everyone yet to act is not yet in the pot: judge against the field the way Stud's third street does.
  const facing = preflop ? Math.max(1, Math.min(opponents, 1 + streetLog.filter((r) => r.seat !== view.seat && r.type !== "fold").length)) : opponents;
  const fairNow = 1 / (facing + 1);
  const rel = preflop ? (equity / fair) * (fair / fairNow) ** 0.5 : equity / fair;

  const chance = (p: number) => rng() < Math.max(0, Math.min(1, p));
  const passive = (): Action => (legal.canCheck ? { type: "check" } : { type: "fold" });
  const committed = me.totalCommitted / Math.max(1, me.totalCommitted + me.stack);
  const caution = context.caution ?? 0;
  const bbs = (me.stack + me.committed) / Math.max(1, b.bigBlind);

  const raise = (size: "open" | "value" | "allIn" = "value"): Action => {
    if (!noLimit || size === "allIn") return { type: "raise", to: size === "allIn" ? legal.maxRaiseTo : legal.minRaiseTo };
    let to: number;
    if (preflop) {
      // Opens about 2.5 big blinds plus one per limper; re-raises about three times the raise.
      const limpers = streetLog.filter((r) => r.type === "call").length;
      to = b.currentBet <= b.bigBlind ? Math.round(b.bigBlind * (2.5 + limpers)) : Math.round(b.currentBet * 3);
    } else {
      to = me.committed + Math.round((pot + legal.callAmount) * (0.55 + 0.25 * rng())) + legal.callAmount;
    }
    to = Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, to));
    // Most of the stack: just move in.
    if (to >= (me.committed + me.stack) * 0.6) to = legal.maxRaiseTo;
    return { type: "raise", to };
  };

  // No-Limit short stacks: push or fold before the draw.
  if (noLimit && preflop && bbs <= 12 && legal.canRaise) {
    const bar = 1.05 - 0.04 * (12 - bbs) - 0.25 * d("aggression") + caution * 0.4;
    if (rel > bar) return raise("allIn");
    if (legal.callAmount === 0) return passive();
    if (rel > bar + 0.25 && legal.callAmount < me.stack * 0.5) return { type: "call" };
    return passive();
  }

  if (preflop) {
    const raises = streetLog.filter((r) => r.type === "raise" || r.type === "bet").length;
    const voluntary = streetLog.filter((r) => r.type === "call" || r.type === "raise").length;
    const seatsLeft = live.filter((p) => p.seat !== view.seat && !streetLog.some((r) => r.seat === p.seat)).length;
    // Opening: first in, looser late (few players left to act behind).
    if (legal.canRaise && raises === 0 && voluntary === 0) {
      const bar = 1.25 - 0.45 * d("steal") * (seatsLeft <= 2 ? 1 : 0.4) - 0.35 * d("handsPlayed") - (seatsLeft <= 2 ? 0.25 : 0) + caution * 0.3;
      if (rel > bar && chance(0.65 + 0.3 * d("raiseVsCall"))) return raise("open");
    }
    if (legal.canRaise && raises >= 1) {
      // No-Limit 2-7 players re-raise light: a pat hand or a smooth one-card draw is worth it deep.
      const bar = (noLimit ? 1.55 : 1.8) - 0.45 * d("reRaise") + 0.25 * (raises - 1) + caution * 0.3;
      if (rel > bar && chance(0.55 + 0.4 * d("aggression"))) return raise("value");
    }
    if (legal.callAmount === 0) return passive();
    const price = legal.callAmount / (pot + legal.callAmount);
    let need = 1.1 - 0.4 * d("handsPlayed") + 0.2 * Math.max(0, raises - 1) + caution * 0.35;
    // Defending the big blind against one raise.
    if (view.seat === b.bigBlindSeat && raises === 1) need -= 0.2 + 0.3 * d("blindDefense");
    // In No-Limit a call commits more of the stack.
    if (noLimit) need += Math.min(0.4, legal.callAmount / Math.max(1, me.stack + me.committed));
    if (rel >= need && equity >= price * 0.85) return { type: "call" };
    if (committed > 0.45) return { type: "call" };
    return passive();
  }

  // ---- After a draw ----
  const strengthNow = drawStrength(game, view.holeCards);
  if (legal.callAmount > 0) {
    const price = legal.callAmount / (pot + legal.callAmount);
    // More draws to come mean more bets to call (big bets from the turn in limit triple draw).
    const ahead = left >= 2 ? 1.35 : left === 1 ? 1.15 : 1;
    let need = price * ahead * (1 + 0.6 * d("foldToBets")) + 0.03 * Math.max(0, aggressionHere - 1);
    if (left === 0) need = price * (1 - 0.5 * d("showdown")) + 0.03 * Math.max(0, aggressionHere - 1);
    need += caution * 0.1;
    if (noLimit) need += 0.15 * Math.min(1, legal.callAmount / Math.max(1, me.stack + me.committed)) * (1 - 0.5 * d("showdown"));
    // No-Limit after the draw: a made hand that's likely best raises for value (and stacks get in).
    const raiseBar = (noLimit ? 1.45 : 1.75) - 0.5 * d("raiseVsCall");
    if (legal.canRaise && rel > raiseBar && equity > 0.4 && chance(0.5 + 0.4 * d("aggression"))) return raise("value");
    if (equity >= need || committed > 0.55) return { type: "call" };
    return passive();
  }
  if (legal.canRaise) {
    if (rel > 1.15 - 0.45 * d("aggression") && chance(0.7 + 0.3 * d("aggression"))) return raise("value");
    // A bluff: a pat hand (or a snow) against players who drew; more often heads-up.
    const last = lastDraws(view);
    const iStoodPat = last[view.seat] === 0;
    const theyDrew = live.filter((p) => p.seat !== view.seat).every((p) => (last[p.seat] ?? 1) >= 1);
    if (theyDrew && chance((0.05 + 0.14 * d("bluff")) * (iStoodPat ? 2 : 1) * (opponents <= 1 ? 1.4 : 0.5) * (1 - strengthNow * 0.3))) return raise("value");
  }
  return passive();
}

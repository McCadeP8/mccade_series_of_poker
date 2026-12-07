/**
 * How bots play Seven Card Stud, Stud Hi-Lo and Razz: by their chance of
 * winning against the price, in their own style.
 *
 * The chance comes from dealing the unseen cards at random many times. How
 * well a player judges it is a skill (Accuracy):
 *   - dead cards: a sharp player takes every up card already folded out of the
 *     deck; a weak one forgets some, and misjudges how live their hand is;
 *   - reading starts: a sharp player gives an opponent who came in on third
 *     street a hand worth coming in with, and stronger still for one who
 *     completed or raised; a weak one plays against random cards;
 *   - betting: each bet or raise from someone else says their hand is better
 *     than random, which a sharp player weighs and a weak one mostly ignores;
 *   - and the estimate itself is rougher the lower the Accuracy.
 *
 * Style skills arrive as the bot plays them (`effectiveSkills`: re-centred and
 * pulled toward good Stud play by Accuracy), so `d(name)` is 0 for an average
 * player and about ±1 at the ends: how many hands to play on third street,
 * stealing and defending the bring-in, raising for value, folding to bets,
 * calling at the end, bluffing.
 */
import type { Action, LegalActions } from "../engine/betting";
import { createDeck, type Card } from "../engine/cards";
import type { GameKind } from "../engine/games";
import { rankHand } from "../engine/handRank";
import type { Rng } from "../engine/rng";
import { fastLow8Score, fastRazz27Score, fastRazzScore, startQuality, studStrength } from "../engine/stud";
import type { BotView, Skills } from "./botInput";

const key = (c: Card) => c.rank * 4 + "cdhs".indexOf(c.suit);

/** One player's share of the pot (0 to 1) at the end of a dealt-out hand. */
function shares(game: GameKind, hands: readonly (readonly Card[])[]): number[] {
  const out = hands.map(() => 0);
  const award = (scores: number[], part: number) => {
    const best = Math.max(...scores);
    const winners = scores.flatMap((s, i) => (s === best ? [i] : []));
    for (const w of winners) out[w]! += part / winners.length;
  };
  if (game === "razz") {
    award(hands.map((h) => -fastRazzScore(h)), 1);
    return out;
  }
  if (game === "razz27") {
    award(hands.map((h) => -fastRazz27Score(h)), 1);
    return out;
  }
  const highs = hands.map((h) => rankHand(h.length > 7 ? h.slice(0, 7) : h).score);
  // Stud Hi-Lo Regular: no qualifier, so the best ace-to-five low always takes half.
  if (game === "studHL") {
    award(highs, 0.5);
    award(hands.map((h) => -fastRazzScore(h)), 0.5);
    return out;
  }
  if (game === "stud8") {
    const lows = hands.map(fastLow8Score);
    if (lows.some((l) => l < Infinity)) {
      award(highs, 0.5);
      award(lows.map((l) => -l), 0.5);
      return out;
    }
  }
  award(highs, 1);
  return out;
}

export interface EquityRead {
  /** 0 to 1: how much of the dead cards the player keeps track of. */
  readonly deadCards: number;
  /** 0 to 1: how much the player narrows the starts of opponents who came in. */
  readonly ranges: number;
  /** Seats to play against (all live opponents if missing). */
  readonly against?: readonly number[];
}

/** How good a start a player who came in this way should have (the least quality to accept). */
function entryBar(view: BotView, seat: number): number {
  const third = view.betting.log.filter((r) => r.street === "third" && r.seat === seat);
  if (third.some((r) => r.type === "raise" || r.type === "bet")) return 0.55;
  if (third.some((r) => r.type === "call")) return 0.35;
  return 0; // the bring-in: anything
}

/**
 * My expected share of the pot, dealing every unseen card at random: the
 * opponents' down cards and everyone's cards to come. `trials` deals.
 */
export function studEquity(view: BotView, game: GameKind, trials: number, rng: Rng, read: EquityRead = { deadCards: 1, ranges: 0 }): number {
  const players = view.betting.players;
  const me = view.seat;
  const ups = view.upCards ?? [];
  const live = players.filter((p) => !p.folded).map((p) => p.seat);
  const opponents = (read.against ?? live.filter((s) => s !== me)).filter((s) => s !== me && !players[s]!.folded);
  if (opponents.length === 0) return 1;
  const seats = [me, ...opponents];
  // Cards known to be out of the deck: mine, the board, live players' up cards, and the folded up cards the player remembers.
  const seen = new Set<number>([...view.holeCards, ...view.board].map(key));
  ups.forEach((cards, seat) => {
    if (!players[seat]!.folded || read.deadCards >= 1) for (const c of cards) seen.add(key(c));
    else for (const c of cards) if (rng() < read.deadCards) seen.add(key(c));
  });
  // A folded card the player has forgotten stays in the deck they imagine, so they misjudge how live their hand is.
  const unseen = createDeck().filter((c) => !seen.has(key(c)));
  const total = 7 - view.board.length;
  const bars = opponents.map((s) => (view.betting.street === "third" || ups[s]!.length <= 2 ? entryBar(view, s) : entryBar(view, s) * 0.7));
  let mine = 0;
  let counted = 0;
  for (let t = 0; t < trials; t++) {
    const deck = unseen.slice();
    let top = 0;
    const draw = () => {
      if (top >= deck.length) return null;
      const j = top + Math.floor(rng() * (deck.length - top));
      [deck[top], deck[j]] = [deck[j]!, deck[top]!];
      return deck[top++]!;
    };
    const hands: Card[][] = [];
    for (let i = 0; i < seats.length; i++) {
      const seat = seats[i]!;
      const known = seat === me ? view.holeCards : (ups[seat] ?? []);
      // An opponent's two down cards: drawn again (a few tries) when they don't make a start worth playing the way they played it.
      let downs: Card[] = [];
      if (seat !== me && read.ranges > 0 && bars[i - 1]! > 0 && known.length > 0) {
        const mark = top;
        for (let tries = 0; tries < 6; tries++) {
          top = mark;
          downs = [draw(), draw()].filter((c): c is Card => c !== null);
          if (downs.length < 2) break;
          const q = startQuality(game, [downs[0]!, downs[1]!, known[0]!]);
          if (q >= bars[i - 1]! || rng() > read.ranges) break;
        }
      }
      const cards = [...downs, ...known, ...view.board];
      while (cards.length < total + view.board.length) {
        const c = draw();
        if (!c) break;
        cards.push(c);
      }
      hands.push(cards);
    }
    // Too few cards for everyone (a full table to the end): skip the estimate's short hands.
    if (hands.some((h) => h.length < 5)) continue;
    mine += shares(game, hands)[0]!;
    counted++;
  }
  return counted ? mine / counted : 1 / seats.length;
}

/** Where an average player sits on each style skill (the bot's internal scale; `CENTRE` in skilledBot). */
const MIDDLE: Partial<Record<keyof Skills, number>> = {
  handsPlayed: 25, raiseVsCall: 45, reRaise: 40, steal: 45, blindDefense: 40, foldToBets: 75, aggression: 68, bluff: 20, showdown: 32, checkRaise: 35,
};

/** How much less Stud Hi-Lo asks of a hand on third street (an even share = 1). */
const HI_LO_LOOSER = 0.2;

export interface StudContext {
  /** 0 to 1: how far the tournament situation says to protect the stack (near the bubble, the pay ladder). */
  readonly caution?: number;
}

/**
 * A Stud decision. `skills` are as the bot plays them (`effectiveSkills`).
 */
export function chooseStudAction(view: BotView, legal: LegalActions, skills: Skills, rng: Rng, trials = 40, context: StudContext = {}): Action {
  const game = view.game ?? "stud";
  const unit = (name: keyof Skills) => (skills[name] ?? 50) / 100;
  const d = (name: keyof Skills) => ((skills[name] ?? 50) - (MIDDLE[name] ?? 50)) / 50;
  const acc = unit("accuracy");
  const b = view.betting;
  const players = b.players;
  const me = players[view.seat]!;
  const street = b.street;
  const pot = players.reduce((sum, p) => sum + p.totalCommitted, b.deadMoney);
  const ups = view.upCards ?? [];
  const live = players.filter((p) => !p.folded);
  const thirdLog = b.log.filter((r) => r.street === "third");
  const streetLog = b.log.filter((r) => r.street === street);
  const aggressionHere = streetLog.filter((r) => r.seat !== view.seat && (r.type === "raise" || r.type === "bet")).length;
  const othersAggression = b.log.filter((r) => r.seat !== view.seat && (r.type === "raise" || r.type === "bet")).length;

  // Who I'm really playing against. Third street: those who have come in, plus one more of those still to act
  // (the highest card showing), as later streets will find; then everyone still in.
  let against: number[] | undefined;
  if (street === "third") {
    const entered = new Set(thirdLog.filter((r) => r.seat !== view.seat && r.type !== "fold").map((r) => r.seat));
    const toAct = live.filter((p) => p.seat !== view.seat && !thirdLog.some((r) => r.seat === p.seat)).map((p) => p.seat);
    const best = toAct.sort((x, y) => (ups[y]?.[0]?.rank ?? 0) - (ups[x]?.[0]?.rank ?? 0))[0];
    against = [...entered];
    if (best !== undefined && entered.size < 3) against.push(best);
    if (against.length === 0) against = live.filter((p) => p.seat !== view.seat).map((p) => p.seat).slice(0, 1);
  }
  const opponents = against?.length ?? live.length - 1;
  const fair = 1 / (opponents + 1);

  const read: EquityRead = { deadCards: 0.25 + 0.75 * acc, ranges: Math.max(0, Math.min(1, (acc - 0.2) / 0.6)), against };
  let equity = studEquity(view, game, Math.max(24, trials), rng, read);
  // Bets and raises from others: their hands are better than random cards; sharp players weigh it, weak ones less.
  equity *= Math.pow(0.9, Math.min(4, othersAggression) * (0.3 + 0.7 * acc));
  // A rougher read the lower the Accuracy.
  equity = Math.max(0, Math.min(1, equity * (1 + (rng() - 0.5) * 0.9 * (1 - acc))));
  const rel = equity / fair; // 1 = an even share

  const raise = (): Action => {
    // Stud High's open pair: bet big with a real edge.
    const to = legal.maxRaiseTo > legal.minRaiseTo && rel > 1.6 ? legal.maxRaiseTo : legal.minRaiseTo;
    return { type: "raise", to };
  };
  const passive = (): Action => (legal.canCheck ? { type: "check" } : legal.mustBringIn ? { type: "call" } : { type: "fold" });
  const chance = (p: number) => rng() < Math.max(0, Math.min(1, p));

  // Chips already in: a short stack that has put in half of it plays the hand out.
  const committed = me.totalCommitted / Math.max(1, me.totalCommitted + me.stack);
  const caution = context.caution ?? 0;
  // A short stack (a few small bets) can't wait: the antes take it. It goes with more hands, as push-or-fold does.
  const smallBets = (me.totalCommitted + me.stack) / Math.max(1, b.bigBlind);
  const short = Math.max(0, Math.min(1, (8 - smallBets) / 6));

  // ---- Third street ----
  if (street === "third") {
    const voluntary = thirdLog.filter((r) => r.type === "call" || r.type === "raise" || r.type === "bet").length;
    const completed = b.currentBet >= b.bigBlind;
    if (legal.mustBringIn) {
      if (legal.canRaise && rel > 1.6 - 0.4 * d("raiseVsCall") && chance(0.5 + 0.4 * d("aggression"))) return raise();
      return { type: "call" };
    }
    // Stealing: nobody has come in, and few players with a higher card showing are still to act.
    const myDoor = ups[view.seat]?.[0]?.rank ?? 0;
    const behind = live.filter((p) => p.seat !== view.seat && !thirdLog.some((r) => r.seat === p.seat));
    const higherBehind = behind.filter((p) => (ups[p.seat]?.[0]?.rank ?? 0) > myDoor).length;
    if (!completed && voluntary === 0 && legal.canRaise && higherBehind === 0 && behind.length <= 3) {
      if (rel > 0.85 - 0.45 * d("steal") - short * 0.3 && chance(0.45 + 0.45 * d("steal"))) return raise();
    }
    if (legal.canRaise) {
      const bar = completed ? 1.9 - 0.5 * d("reRaise") : 1.45 - 0.5 * d("raiseVsCall");
      if (rel > bar && chance(0.55 + 0.4 * d("aggression"))) return raise();
    }
    if (legal.callAmount === 0) return passive();
    // How good a hand to play on: looser with Hands played; defending a bring-in against a lone steal, looser with Bring-in defense.
    // Calling a completion means playing a real pot: more so than limping behind a bring-in.
    let need = 1.15 - 0.45 * d("handsPlayed") + (completed ? 0.3 : 0) + 0.15 * Math.max(0, aggressionHere - 1);
    const bringInVsSteal = view.seat === b.bigBlindSeat && voluntary === 1 && completed;
    if (bringInVsSteal) need -= 0.15 + 0.3 * d("blindDefense");
    need -= short * 0.4;
    // Stud Hi-Lo: low draws play well in many-way pots, so its fields come in with more hands (#69, #75's Day 1s).
    if (game === "stud8" || game === "studHL") need -= HI_LO_LOOSER;
    need += caution * 0.3;
    const price = legal.callAmount / (pot + legal.callAmount);
    if (rel >= need && equity >= price * 0.9) return { type: "call" };
    if (committed > 0.5) return { type: "call" };
    return passive();
  }

  // ---- Fourth street on ----
  if (legal.callAmount > 0) {
    const price = legal.callAmount / (pot + legal.callAmount);
    // A call now is a call for the streets still to come too (bigger bets from fifth): the price is more than this bet.
    const ahead = (street === "fourth" ? 1.6 : street === "fifth" ? 1.4 : street === "sixth" ? 1.15 : 1) * (game === "stud8" || game === "studHL" ? 0.85 : 1);
    // Folding to bets: calling stations call too much, nits fold too much.
    let need = price * ahead * (1 + 0.6 * d("foldToBets")) + 0.03 * Math.max(0, aggressionHere - 1);
    // Seventh street: the last call (Showdown: some players can't let a hand go at the end).
    if (street === "seventh") need = price * (1 - 0.5 * d("showdown")) + 0.02 * Math.max(0, aggressionHere - 1);
    need += caution * 0.1;
    if (legal.canRaise && rel > 1.75 - 0.5 * d("raiseVsCall") && equity > 0.35 && chance(0.5 + 0.4 * d("aggression"))) return raise();
    if (equity >= need || committed > 0.55) return { type: "call" };
    return passive();
  }
  if (legal.canRaise) {
    // Nobody has bet: bet for value with an edge; bluff now and then, more with strong cards showing and few opponents.
    if (rel > 1.15 - 0.45 * d("aggression") && chance(0.7 + 0.3 * d("aggression"))) return raise();
    const showing = studStrength(game, ups[view.seat] ?? []);
    const theirs = Math.max(0, ...live.filter((p) => p.seat !== view.seat).map((p) => studStrength(game, ups[p.seat] ?? [])));
    const scare = Math.max(0, Math.min(1, 0.5 + (showing - theirs) * 2));
    if (chance((0.06 + 0.12 * d("bluff")) * scare * (opponents <= 2 ? 1.4 : 0.6))) return raise();
  }
  return passive();
}

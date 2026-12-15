/**
 * The skilled bot (build plan step 11): the rule-based bot's hand strength and
 * pot odds, bent by the 22 skills (PLAN.md section 5).
 *
 * Every skill is a tendency, not a fixed rule: in each spot the skill sets a
 * chance and the bot rolls for it, so the same bot plays a little differently
 * from hand to hand. Like every bot it sees only its `BotView`.
 */
import type { Action, LegalActions } from "../engine/betting";
import type { Card } from "../engine/cards";
import { isDrawGame, isHiLo, isHoldemVariant, type GameKind } from "../engine/games";
import { estimateEquity, estimateEquityVsRanges, preflopStrength, strengthNow } from "../engine/handStrength";
import { pineappleDiscard } from "../engine/hand";
import { rankHand } from "../engine/handRank";
import { beatenShare, holdsTheNuts, madeStrength, omahaPercentile } from "../engine/omahaStrength";
import { icmCallNeed } from "../engine/icm";
import type { Rng } from "../engine/rng";
import { createRng } from "../engine/rng";
import { isStud } from "../engine/stud";
import { chooseStudAction } from "./studBot";
import { chooseDrawAction } from "./drawBot";
import { buildBotInput, SKILL_NAMES, type BotInput, type BotView, type OpponentRead, type Skills, type TournamentInfo } from "./botInput";

/** What a bot carries from hand to hand. */
export interface BotMemory {
  /** 0 = calm, 1 = fully on tilt. Rises after big losses and fades each hand. */
  readonly tilt: number;
}
export const CALM: BotMemory = { tilt: 0 };

export interface SkilledBotContext {
  readonly tournament?: TournamentInfo;
  /** What this bot has seen of each opponent, by hand seat. */
  readonly reads?: readonly (OpponentRead | undefined)[];
  readonly memory?: BotMemory;
  /** Monte Carlo trials for postflop equity. */
  readonly equityTrials?: number;
}

export const AVERAGE_SKILLS: Skills = Object.fromEntries(SKILL_NAMES.map((name) => [name, 50])) as unknown as Skills;

const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
/** A skill as 0..1. */
const unit = (skills: Skills, name: keyof Skills) => clamp(skills[name] / 100);

// ---------- Preflop hand ranking ----------

/**
 * Every starting hand class ("AKs", "T9o", "77") ranked by its chance against
 * one random hand, as a percentile: 1 = aces, 0 = the worst hand. Weighted by
 * how many card combinations each class has, so "top 20%" means 20% of deals.
 */
const PREFLOP_PERCENTILE: ReadonlyMap<string, number> = (() => {
  const rng = createRng(20261119);
  const classes: { key: string; equity: number; combos: number }[] = [];
  for (let high = 14; high >= 2; high--) {
    for (let low = high; low >= 2; low--) {
      for (const suited of high === low ? [false] : [true, false]) {
        const a: Card = { rank: high as Card["rank"], suit: "s" };
        const b: Card = { rank: low as Card["rank"], suit: suited ? "s" : "h" };
        classes.push({
          key: handClass([a, b]),
          equity: estimateEquity([a, b], [], 1, 400, rng),
          combos: high === low ? 6 : suited ? 4 : 12,
        });
      }
    }
  }
  classes.sort((x, y) => x.equity - y.equity);
  const map = new Map<string, number>();
  let below = 0;
  for (const c of classes) {
    map.set(c.key, (below + c.combos / 2) / 1326);
    below += c.combos;
  }
  return map;
})();

function handClass(hole: readonly Card[]): string {
  const [a, b] = [...hole].sort((x, y) => y.rank - x.rank) as [Card, Card];
  if (a.rank === b.rank) return `${a.rank}-${b.rank}`;
  return `${a.rank}-${b.rank}${a.suit === b.suit ? "s" : "o"}`;
}

/** How good a starting hand is: the share of starting hands it beats, 0 to 1 (in Omaha, among that game's deals). */
export function preflopPercentile(hole: readonly Card[], game: GameKind = "holdem"): number {
  if (hole.length > 2) return omahaPercentile(hole, game === "holdem" ? "omaha" : game);
  return PREFLOP_PERCENTILE.get(handClass(hole))!;
}

// ---------- Situation helpers ----------

/** 1 on the button, about 0.8 in the cutoff, 0 under the gun; the blinds sit low. */
export function positionScore(seatsFromButton: number, players: number): number {
  if (seatsFromButton === 0) return 1;
  if (players === 2) return 0.4;
  if (seatsFromButton === 1) return 0.3;
  if (seatsFromButton === 2) return 0.4;
  const middle = players - 3;
  if (middle <= 1) return 0.8;
  return (0.8 * (seatsFromButton - 3)) / (middle - 1);
}

/** 0 far from the money, 1 right on the bubble or at a big pay jump. */
function moneyPressure(t: TournamentInfo | undefined): number {
  if (!t || t.placesPaid <= 0) return 0;
  const away = t.playersLeft - t.placesPaid;
  if (away <= 0) return 0.3; // in the money: only pay jumps matter
  return clamp(1 - away / Math.max(3, t.placesPaid * 0.3));
}

/**
 * Good play, on the internal scale (see CENTRE): where a strong player's style skills sit (tight-aggressive, the
 * style that wins in real poker). Accuracy pulls a bot's style part of the way
 * here, up to half way at 100, so skilled players keep their own style but
 * lose its worst leaks.
 */
export const GOOD_PLAY: Partial<Skills> = {
  handsPlayed: 28,
  raiseVsCall: 80,
  reRaise: 45,
  foldToReRaise: 50,
  steal: 60,
  blindDefense: 45,
  cBet: 60,
  foldToBets: 55,
  aggression: 75,
  bluff: 30,
  checkRaise: 30,
  showdown: 40,
  betSizing: 50,
  bubbleTightness: 50,
  shovePoint: 72,
};

/**
 * Good play at deep stacks (180 big blinds and more, with a big blind ante):
 * where each style skill wins most against a real $5,000 field, from
 * `npm run deep-peaks`. Between 60 and 180 big blinds the target blends from
 * `GOOD_PLAY` to this; below 60 it is `GOOD_PLAY` alone (sit-and-gos, short stacks).
 */
export const GOOD_PLAY_DEEP: Partial<Skills> = {
  ...GOOD_PLAY,
  // Measured at 250 BB (November 21, 2026); only clear signals moved, weaker ones part way.
  handsPlayed: 40,
  raiseVsCall: 55,
  foldToBets: 30,
  aggression: 85,
  bluff: 50,
  showdown: 65,
  betSizing: 30,
};

/**
 * Good play in Omaha (pot limit, about 100 big blinds, the field Omaha events
 * draw): where each style skill wins most, measured with `npm run deep-peaks
 * -- <tables> <hands> all omaha 100 1500`. Used for every Omaha game and depth.
 * Measured December 4, 2026 (100 tables × 500 hands a skill). The curves are
 * noisy (a quarter of the range moves ±10 BB/100), so only skills whose best
 * half clearly beat the rest moved, and part way: more aggression, fewer folds
 * to bets, more showdowns, re-raises, steals and bluffs, smaller bets. Hands
 * played, fold to re-raise, raise vs call, blind defense and check-raise had
 * no clear peak and keep Hold'em's values.
 */
export const GOOD_PLAY_OMAHA: Partial<Skills> = {
  ...GOOD_PLAY,
  reRaise: 60, // best 81; top quarter +16 BB/100 against about +7
  steal: 70, // best 86; top quarter +10, the rest about 0
  aggression: 80, // peaks at 81
  foldToBets: 45, // peaks at 43; top quarter -7
  bluff: 45, // best 76; upper half +17, lower half about 0
  showdown: 55, // best 79; top quarter +25
  betSizing: 35, // lower half +12, upper half -4 (pot limit: the pot is already a big bet)
};

/**
 * Good play in the Stud games (internal scale, as `effectiveSkills` uses it):
 * where each style skill wins most for the Stud bot (`studBot.ts`), measured
 * with `npm run deep-peaks -- <tables> <hands> all stud 80 1500`.
 */
export const GOOD_PLAY_STUD: Partial<Skills> = {
  // Measured December 5, 2026 (100 tables × 500 hands a skill, 80 BB); noisy, so only clear signals moved, part way.
  handsPlayed: 42, // looser kept winning in all three games (best quarter +5 to +16, to the end of the range); moved part way, so good players stay near 30% of hands
  raiseVsCall: 75, // best 87; top quarter +7, lowest -1
  reRaise: 60, // peaks at 60
  steal: 45, // no clear peak
  blindDefense: 60, // best quarter at the top (+3), the rest about +1
  foldToBets: 65, // peaks at 66
  aggression: 90, // best 94-95 in all three games; climbs all the way (-6 to +5)
  bluff: 45, // best 76; mild
  showdown: 50, // peaks at 54
};

/** The good-play target for each style skill in this game at this depth (0 shallow to 1 deep). */
export function goodPlayTargets(game: GameKind = "holdem", deep = 0): Partial<Skills> {
  // Draw games are played by the Stud bot's scale (`drawBot.ts` shares its centres).
  if (isStud(game) || isDrawGame(game)) return GOOD_PLAY_STUD;
  if (game !== "holdem") return GOOD_PLAY_OMAHA;
  const out: { -readonly [K in keyof Skills]?: number } = {};
  for (const [name, shallow] of Object.entries(GOOD_PLAY) as [keyof Skills, number][]) out[name] = shallow + ((GOOD_PLAY_DEEP[name] ?? shallow) - shallow) * deep;
  return out;
}

/** How deep a spot is, 0 (60 big blinds or less) to 1 (180 or more), from the effective stack. */
export function depthWeight(effectiveBb: number): number {
  return clamp((effectiveBb - 60) / 120);
}

/** The effective stack at the start of the hand, in big blinds: mine, or the biggest other still in if smaller. */
function effectiveBigBlinds(view: BotView): number {
  const bb = view.betting.bombPot ? view.betting.bigBlind * BOMB_POT_UNIT : view.smallBlind * 2;
  const mine = view.startingStacks[view.seat] ?? 0;
  let biggest = 0;
  view.betting.players.forEach((p, i) => {
    if (i !== view.seat && !p.folded) biggest = Math.max(biggest, view.startingStacks[i] ?? 0);
  });
  return Math.min(mine, biggest) / Math.max(1, bb);
}

/** Skills as the bot actually plays them: pulled toward good play by Accuracy (deep or shallow by `deep`, 0 to 1), then bent by tilt. */
/**
 * Where a skill of 50 sits on the bot's internal scale. Without this, an all-50
 * bot was passive and called too much, so extreme settings exploited it. Each
 * skill is stretched so 1 and 99 stay at the ends and 50 lands on a sensible
 * middle (chosen from peak sweeps: `npm run skill-peaks`).
 */
/**
 * The shove point's top in big blinds when the field is deep: a bot with
 * Shove point 100 plays all-in or fold from this many big blinds down. It was
 * 21, which had 10-20 BB stacks in deep fields jamming away: deep, low buy-in
 * Day 1s (#50, #61) kept 18% against a real 25-26%. 15 kept the calibrated
 * events where they were and moved those toward real (December 5, 2026).
 */
const SHOVE_TOP = 15;
/** Omaha keeps the old top: its events were fitted with it (#33, $10K PLO8, kept 45% on Day 1 with 15 against a real 39%). */
const OMAHA_SHOVE_TOP = 21;
export const CENTRE: Partial<Skills> = {
  handsPlayed: 25,
  raiseVsCall: 45,
  reRaise: 40,
  foldToReRaise: 40,
  steal: 45,
  blindDefense: 40,
  cBet: 40,
  foldToBets: 75,
  aggression: 68,
  bluff: 20,
  checkRaise: 35,
  showdown: 32,
  betSizing: 45,
  bubbleTightness: 60,
  shovePoint: 70,
};

/** A skill on the 0-100 scale players see, moved to the bot's internal scale. */
export function recentre(name: keyof Skills, value: number): number {
  const c = CENTRE[name];
  if (c === undefined) return value;
  return value <= 50 ? (value * c) / 50 : c + ((value - 50) * (100 - c)) / 50;
}

export function effectiveSkills(base: Skills, memory: BotMemory = CALM, deep = 0, game: GameKind = "holdem"): Skills {
  const pull = 0.5 * unit(base, "accuracy");
  const skills = { ...base };
  for (const name of Object.keys(CENTRE) as (keyof Skills)[]) skills[name] = recentre(name, base[name]);
  for (const [name, target] of Object.entries(goodPlayTargets(game, deep)) as [keyof Skills, number][]) {
    skills[name] = skills[name] + (target - skills[name]) * pull;
  }
  const t = clamp(memory.tilt) * unit(skills, "tilt");
  if (t === 0) return skills;
  const push = (name: keyof Skills, by: number) => clamp(skills[name] + by * t * 100, 0, 100);
  return {
    ...skills,
    handsPlayed: push("handsPlayed", 0.35),
    aggression: push("aggression", 0.3),
    bluff: push("bluff", 0.35),
    foldToBets: push("foldToBets", -0.3),
    showdown: push("showdown", 0.3),
    accuracy: push("accuracy", -0.4),
  };
}

/** After a hand: big losses raise tilt, and it fades by a third each hand. */
export function updateMemory(memory: BotMemory, skills: Skills, net: number, startingStack: number): BotMemory {
  let tilt = memory.tilt * 0.67;
  if (startingStack > 0 && net < 0) {
    const lostShare = -net / startingStack;
    if (lostShare >= 0.25) tilt += unit(skills, "tilt") * Math.min(1, lostShare * 1.5);
  }
  return { tilt: clamp(tilt) };
}

/** How long before re-entry closes a bot starts to gamble (see `gambleFactor`). */
export const GAMBLE_WINDOW_MS = 20 * 60_000;
/** The extra gamble at the close for a player certain to re-enter (none below a 95% chance). */
export const GAMBLE_FIRER = 0.6;

/**
 * How much a bot gambles as re-entry closes, 0 to about 0.6: busting costs it
 * only another buy-in it would happily pay, while a big stack at the close is
 * worth a lot. Grows over the last `GAMBLE_WINDOW_MS`, in proportion to how
 * likely the bot is to re-enter (`reEntryChance`: its Rebuy skill, whether the
 * buy-in is small money to it, how deep a fresh stack is, bullets fired).
 */
export function gambleFactor(_skills: Skills, tournament?: TournamentInfo): number {
  const left = tournament?.reEntryLeftMs;
  if (left === undefined || left >= GAMBLE_WINDOW_MS) return 0;
  const closeness = 1 - Math.max(0, left) / GAMBLE_WINDOW_MS;
  const chance = tournament?.reEntryChance ?? 0;
  // Those all but sure to fire again (the Player of the Year chasers, `chaserReEntrySkills`) shove far wider still:
  // a bust costs them a buy-in they'd pay anyway, and they want a stack worth having, or to be off to the next event.
  // (Above 95%: the chasers, at 100%, and the few heaviest re-buyers in the pool, about 4%.)
  const firer = GAMBLE_FIRER * Math.max(0, (chance - 0.95) / 0.05);
  return closeness * chance * (0.6 + firer);
}

/** Skills pushed toward gambling: wider, more aggressive, slower to fold, quicker to shove. */
function gambling(skills: Skills, g: number): Skills {
  if (g <= 0) return skills;
  const push = (name: keyof Skills, by: number) => clamp(skills[name] + by * g * 100, 0, 100);
  return {
    ...skills,
    handsPlayed: push("handsPlayed", 0.4),
    raiseVsCall: push("raiseVsCall", 0.3),
    reRaise: push("reRaise", 0.35),
    foldToReRaise: push("foldToReRaise", -0.45),
    steal: push("steal", 0.35),
    foldToBets: push("foldToBets", -0.45),
    aggression: push("aggression", 0.35),
    bluff: push("bluff", 0.3),
    showdown: push("showdown", 0.35),
    shovePoint: push("shovePoint", 0.35),
    bankrollShare: push("bankrollShare", -0.6),
  };
}

/** What a busted player weighs when deciding whether to buy in again. */
export interface ReEntrySituation {
  /** The event's buy-in, in dollars. */
  readonly buyInDollars: number;
  /** A fresh starting stack, in big blinds at the current level. */
  readonly freshBigBlinds: number;
  /** Entries they've already used, this one included (1 after busting a first entry). */
  readonly entriesUsed: number;
}

/** Tuning for `reEntryChance`; see `npm run reentry-sim -- calibrate`. */
export const RE_ENTRY = {
  /** The buy-in a median Bankroll share player (44) is comfortable entering (the field draw uses it). */
  comfortAtMedian: 1500,
  /** Bankroll share points per tenfold change in the comfortable buy-in. */
  pointsPerTenfold: 16,
  /**
   * Once in an event a player has already decided the buy-in is money they'll
   * spend: firing again is weighed against this many times their comfortable buy-in.
   */
  reEntryComfortMultiple: 8,
  /** Willingness at Rebuy 0 and at Rebuy 100. */
  willingAt0: 0.5,
  willingAt100: 1,
  /** A fresh stack is fully worth it at this many big blinds; worth `worthFloor` of that at none. */
  fullValueBigBlinds: 20,
  worthFloor: 0.7,
  /** Each entry already used makes another this much less likely. */
  perEntryUsed: 0.85,
  /** How sharply a buy-in above their comfortable level puts them off. */
  pricePower: 1.5,
  /** Extra willingness for strong players: × (1 + this × (Accuracy − 40%)). */
  proBonus: 0.6,
  /** Overall scale. */
  scale: 1,
};

/** The buy-in a player is comfortable paying again, in dollars, from their Bankroll share (high share: the buy-in hurts). */
export const comfortableBuyIn = (bankrollShare: number) =>
  RE_ENTRY.comfortAtMedian * 10 ** ((44 - bankrollShare) / RE_ENTRY.pointsPerTenfold);

/**
 * The chance a busted player buys in again. Temperament (Rebuy skill) times
 * whether they can afford it (the buy-in against the buy-in they're
 * comfortable with, from Bankroll share: half as likely at exactly that
 * level, less above it, nearly always below it) times whether a fresh stack is
 * still worth having (fewer big blinds as the blinds rise) times how many
 * entries they've already fired.
 */
export function reEntryChance(skills: Pick<Skills, "rebuy" | "bankrollShare" | "accuracy">, s: ReEntrySituation): number {
  const r = RE_ENTRY;
  // Pros (here, players with high Accuracy) fire bullets as a matter of course.
  const pro = 1 + r.proBonus * (unit(skills as Skills, "accuracy") - 0.4);
  const willing = (r.willingAt0 + (r.willingAt100 - r.willingAt0) * unit(skills as Skills, "rebuy")) * pro;
  const afford = 1 / (1 + (s.buyInDollars / (comfortableBuyIn(skills.bankrollShare) * r.reEntryComfortMultiple)) ** r.pricePower);
  const worth = r.worthFloor + (1 - r.worthFloor) * clamp(s.freshBigBlinds / r.fullValueBigBlinds);
  const fired = r.perEntryUsed ** Math.max(0, s.entriesUsed - 1);
  return clamp(r.scale * willing * afford * worth * fired);
}

/** The chance a busted player re-enters, while re-entry is open: their Rebuy skill as a share. */
export const rebuyChance = (skills: Skills) => unit(skills, "rebuy");

/** Whether a busted player re-enters, while re-entry is open. */
export function wantsRebuy(skills: Skills, rng: Rng): boolean {
  return rng() < rebuyChance(skills);
}

/** A bell-curve-ish wobble with the given spread: the average of three uniform rolls, centred. */
function noise(rng: Rng, spread: number): number {
  return ((rng() + rng() + rng()) / 3 - 0.5) * 2 * spread;
}

// ---------- The decision ----------

export function chooseSkilledAction(
  view: BotView,
  legal: LegalActions,
  baseSkills: Skills,
  rng: Rng,
  context: SkilledBotContext = {},
): Action {
  // Quick Game's Hold'em variants: a discard or swap when it's due, then played as the Hold'em (or Omaha) hand it looks like.
  if (isHoldemVariant(view.game)) {
    if (legal.draw) return { type: "draw", discard: [pineappleDiscard(view.holeCards, view.board)] };
    // A swap only when the bot is staying in cheaply (nothing to call, or a big blind before the flop): nobody swaps just to fold.
    const cheap = legal.callAmount <= (view.board.length === 0 ? view.betting.bigBlind : 0);
    const swap = legal.canSwap?.length && cheap ? swapChoice(view, legal.canSwap, rng) : null;
    if (swap) return swap;
    return chooseSkilledAction(classicView(view), { ...legal, canSwap: undefined }, baseSkills, rng, context);
  }
  // Stud games have their own play (`studBot.ts`).
  if (isStud(view.game)) {
    // Stud: skills as played (pulled toward good Stud play by Accuracy, bent by tilt), and the
    // tournament's caution: the bubble as far as the player understands ICM, and the pay ladder.
    const played = gambling(effectiveSkills(baseSkills, context.memory, 0, view.game), gambleFactor(baseSkills, context.tournament));
    const t = context.tournament;
    const ladder = t && t.placesPaid > 0 && t.playersLeft <= t.placesPaid && !t.payouts?.length ? clamp(1 - t.playersLeft / t.placesPaid) : 0;
    const caution = (moneyPressure(t) * unit(played, "bubbleTightness") * 0.6 + ladder * 0.15) * unit(played, "icmAwareness") * 2;
    return chooseStudAction(view, legal, played, rng, context.equityTrials ?? 40, { caution: clamp(caution) });
  }
  // Draw games have their own play (`drawBot.ts`), with the same tournament caution as Stud.
  if (isDrawGame(view.game)) {
    const played = gambling(effectiveSkills(baseSkills, context.memory, 0, view.game), gambleFactor(baseSkills, context.tournament));
    const t = context.tournament;
    const ladder = t && t.placesPaid > 0 && t.playersLeft <= t.placesPaid && !t.payouts?.length ? clamp(1 - t.playersLeft / t.placesPaid) : 0;
    const caution = (moneyPressure(t) * unit(played, "bubbleTightness") * 0.6 + ladder * 0.15) * unit(played, "icmAwareness") * 2;
    return chooseDrawAction(view, legal, played, rng, context.equityTrials ?? 40, { caution: clamp(caution) });
  }
  // Near the end of re-entry, players who would happily buy in again gamble for a big stack.
  const gamble = gambleFactor(baseSkills, context.tournament);
  // Good play depends on stack depth: deep stacks have their own targets.
  const skills = gambling(effectiveSkills(baseSkills, context.memory, depthWeight(effectiveBigBlinds(view)), view.game ?? "holdem"), gamble);
  const preflop = view.board.length === 0;
  const input = buildBotInput(view, {
    skills,
    tournament: context.tournament,
    reads: context.reads,
    equityTrials: 0, // equity is worked out below, against likely ranges
  });
  const s = (name: keyof Skills) => unit(skills, name);
  const game = view.game ?? "holdem";
  const omaha = view.holeCards.length > 2;
  // Accuracy: how far off the bot's sense of its own hand can be. Omaha's
  // extra cards (and hi-lo's two halves) give more to misjudge.
  const misread = noise(rng, (1 - s("accuracy")) * 0.35 * (omaha ? (isHiLo(game) ? 1.45 : 1.3) : 1));
  // Tournament worries. Bubble tightness and the buy-in tighten everything;
  // ICM awareness is handled where it matters (calling big bets, stealing).
  const pressure = moneyPressure(context.tournament);
  const fear = pressure * s("bubbleTightness") * 0.8 + (s("bankrollShare") - 0.5) * 0.6;

  const ctx: Ctx = {
    view, legal, input, skills, s, rng, misread, fear, pressure, gamble,
    reads: context.reads, tournament: context.tournament, equity: 0,
    game, omaha, hiLo: isHiLo(game),
  };
  if (!preflop) ctx.equity = rangeEquity(ctx, context.equityTrials ?? 60);

  // The nuts on the river, facing a bet: decided before anything else (even a blunder).
  const nuts = preflop ? null : riverNuts(ctx);
  if (nuts) return nuts;
  // A call that costs next to nothing against the pot: decided before anything else too.
  const cheap = preflop ? null : cheapCall(ctx);
  if (cheap) return cheap;

  // A sloppy player now and then simply makes a bad play.
  if (rng() < (1 - s("accuracy")) * 0.08) {
    const mistake = blunder(ctx);
    if (mistake) return mistake;
  }
  return preflop ? preflopAction(ctx) : postflopAction(ctx);
}

/**
 * A Hold'em variant as the bot plays it: Short Deck and Swap Hold'em as
 * Hold'em; Fusion's four cards as Omaha; any other hand of more than two cards
 * (Pineapple and Watermelon before their discards, Fusion's three on the turn)
 * as its best two.
 */
function classicView(view: BotView): BotView {
  const hole = view.holeCards;
  if (view.game === "fusion" && hole.length === 4) return { ...view, game: "omaha" };
  if (hole.length <= 2) return { ...view, game: "holdem" };
  let best: Card[] = [hole[0]!, hole[1]!];
  let bestScore = -Infinity;
  for (let i = 0; i < hole.length; i++)
    for (let j = i + 1; j < hole.length; j++) {
      const two = [hole[i]!, hole[j]!];
      const score = view.board.length >= 3 ? rankHand([...two, ...view.board]).score : preflopStrength(two);
      if (score > bestScore) {
        bestScore = score;
        best = two;
      }
    }
  return { ...view, game: "holdem", holeCards: best };
}

/**
 * Swap Hold'em: throw away a card that isn't doing anything (when it costs
 * little to stay in). Before the flop a weak hand swaps its low card; after it, a hand that's still nothing swaps the
 * card that plays least (about half the time on each street).
 */
function swapChoice(view: BotView, canSwap: readonly number[], rng: Rng): Action | null {
  const hole = view.holeCards;
  if (hole.length !== 2 || hole[0]!.rank === hole[1]!.rank || view.board.length >= 5) return null;
  const low = hole[0]!.rank < hole[1]!.rank ? 0 : 1;
  if (view.board.length === 0) {
    if (preflopStrength(hole) > 0.4 || hole[low]!.rank >= 10 || rng() < 0.4) return null;
  } else {
    // Something made with the hole cards (more than a pair the board shows everyone) is kept.
    const made = rankHand([...hole, ...view.board]).category;
    const boardPair = new Set(view.board.map((c) => c.rank)).size < view.board.length;
    if (made >= 2 || (made === 1 && !boardPair) || rng() < 0.5) return null;
  }
  return canSwap.includes(low) ? { type: "draw", discard: [low] } : null;
}

/**
 * Facing a bet on the river with a hand nobody can beat. The usual weighing of
 * equity against price adds up worries (big pot, stack at risk) that can pass
 * 100%, so the nuts is handled here instead:
 * - High-only games (Hold'em, Pot-Limit Omaha, five-card Omaha): always raise.
 *   It can't lose (a chop at worst), so every chip that goes in is won. With
 *   two boards that needs the nuts on both; the nuts on one is a call.
 * - Hi-lo (Omaha Hi-Lo, Big O): call. The best high can still be quartered, so
 *   raising isn't automatic, but it never folds: it wins at least half the
 *   pot, which is always more than the call costs.
 * null when it doesn't apply.
 */
function riverNuts(ctx: Ctx): Action | null {
  const { view, legal } = ctx;
  if (view.board.length < 5 || legal.callAmount <= 0) return null;
  const nutsOne = holdsTheNuts(view.holeCards, view.board);
  const nutsTwo = view.board2 !== undefined && holdsTheNuts(view.holeCards, view.board2);
  if (!nutsOne && !nutsTwo) return null;
  const scoops = view.board2 === undefined || (nutsOne && nutsTwo);
  if (!ctx.hiLo && scoops) {
    const pot = ctx.input.pot!;
    const sizing = 0.33 + ctx.s("betSizing") * 0.67;
    return raiseTo(ctx, legal.callAmount * 2.5 + committedNow(ctx) + pot * sizing * 0.5);
  }
  return { type: "call" };
}

/** Below this price (the call's share of the pot after calling) a call is all but free: 19 to 1 or better. */
const CHEAP_PRICE = 0.05;

/**
 * Facing a bet that costs almost nothing against the pot, such as a small
 * all-in raise over a big river bet. Nobody folds a hand with any chance there:
 * the usual weighing adds worries (big pot, stack in it) that can outweigh a
 * price this good, so it's handled here. Only a hand that can hardly win folds:
 * one whose equity is under half the price. null when it doesn't apply.
 */
function cheapCall(ctx: Ctx): Action | null {
  if (ctx.legal.callAmount <= 0) return null;
  const price = ctx.input.potOdds!;
  if (price >= CHEAP_PRICE) return null;
  return ctx.equity > price * 0.5 ? { type: "call" } : null;
}

/**
 * A typical weak-player mistake: a loose call or a small, pointless bet. Real
 * players rarely throw a whole stack away at random, so a blunder never puts
 * more than a small part of the stack in; bigger spots get the normal logic.
 */
function blunder(ctx: Ctx): Action | null {
  const { legal, rng, input } = ctx;
  const stack = Math.max(1, input.stack!);
  if (legal.callAmount > 0) return legal.callAmount <= stack * 0.12 && rng() < 0.7 ? { type: "call" } : null;
  if (legal.canRaise && rng() < 0.5) return raiseTo(ctx, Math.min(legal.minRaiseTo * (1 + rng()), legal.minRaiseTo + stack * 0.1));
  return null;
}

/**
 * Equity against what each opponent probably holds, judged from how they have
 * played this hand. Accuracy sets how well the bot narrows their ranges: at 0
 * it imagines random hands, at 100 it reads the betting fully.
 */
function rangeEquity(ctx: Ctx, trials: number): number {
  const { view, rng } = ctx;
  const a = ctx.s("accuracy");
  const log = view.betting.log;
  const accepts = view.betting.players
    .filter((p) => p.seat !== view.seat && !p.folded)
    .map((p) => {
      const theirs = log.filter((r) => r.seat === p.seat);
      const preRaises = theirs.filter((r) => r.street === "preflop" && r.type === "raise").length;
      const preCall = theirs.some((r) => r.street === "preflop" && r.type === "call");
      const post = theirs.filter((r) => r.street !== "preflop");
      const read = ctx.reads?.[p.seat];
      const loose = read && read.handsSeen >= 20 ? read.looseness : 0.3;
      // Before the flop: raisers hold strong hands, callers decent ones. Omaha
      // players play many more hands (the equities run close), so its ranges are wider.
      let minPreflop = ctx.omaha
        ? preRaises >= 2 ? 0.85 : preRaises === 1 ? 1 - Math.max(0.2, loose * 0.9) : preCall ? 1 - Math.max(0.4, loose * 1.3) : 0
        : preRaises >= 2 ? 0.9 : preRaises === 1 ? 1 - Math.max(0.12, loose * 0.7) : preCall ? 1 - Math.max(0.25, loose) : 0;
      // After the flop: bettors and raisers usually have something; some are bluffing.
      // A check on this street (with no bet since) usually means a weaker hand:
      // most strong hands bet. Reading that is the information acting last gives
      // you, so Position awareness sets how much the bot trusts it.
      const streetNow = view.betting.street;
      const thisStreet = post.filter((r) => r.street === streetNow);
      const checkedNow = thisStreet.length > 0 && thisStreet.every((r) => r.type === "check");
      // Every player reads a check somewhat; Position awareness reads it fully.
      const checkRead = 0.3 + 0.7 * ctx.s("positionAwareness");
      const weakCap = checkedNow ? 0.22 + (1 - checkRead) * 0.78 : 1;
      const trapShare = 0.2;
      const raised = post.some((r) => r.type === "raise");
      const bet = post.some((r) => r.type === "bet");
      const called = post.some((r) => r.type === "call");
      const bluffy = read && read.handsSeen >= 20 ? read.aggression : 0.4;
      // Later streets: bets come from stronger hands.
      const lateStreet = streetNow === "river" ? 0.04 : streetNow === "turn" ? 0.02 : 0;
      // In Omaha everyone has more cards, so a bet needs more: about two pair to
      // bet, a straight or better to raise (one pair rarely wins a big pot).
      let minMade = ctx.omaha
        ? raised ? 0.44 + lateStreet : bet ? 0.25 + lateStreet : called ? 0.2 : 0
        : raised ? 0.22 + lateStreet : bet ? 0.11 + lateStreet : called ? 0.11 : 0;
      let bluffShare = raised ? 0.1 + bluffy * 0.2 : bet ? 0.15 + bluffy * 0.35 : called ? 0.45 : 1;
      // Barrels: a player who keeps betting street after street has it more
      // often. Each street after the first they bet or raised on tightens the range.
      const barrels = new Set(post.filter((r) => r.type === "bet" || r.type === "raise").map((r) => r.street)).size;
      if (barrels > 1) {
        minMade += BARREL_MADE * (barrels - 1);
        bluffShare *= BARREL_BLUFF ** (barrels - 1);
      }
      // Every player knows a bet usually means a made hand; Accuracy reads it fully.
      const betRead = 0.5 + 0.5 * a;
      minPreflop *= a;
      minMade *= betRead;
      bluffShare = 1 - (1 - bluffShare) * betRead;
      const board = view.board;
      const board2 = view.board2;
      const game = ctx.game;
      return (cards: readonly Card[]) => {
        if (minPreflop > 0 && preflopPercentile(cards, game) < minPreflop) return false;
        // Two boards: a player bets on the board they're best on.
        const made = minMade > 0 || weakCap < 1 ? Math.max(madeStrength(cards, board, game), board2 ? madeStrength(cards, board2, game) : 0) : 0;
        if (weakCap < 1 && made > weakCap && rng() > trapShare) return false;
        return minMade === 0 || bluffShare >= 1 || made >= minMade || rng() < bluffShare;
      };
    });
  if (view.board2) {
    // Half the pot rides on each board.
    const half = Math.max(1, Math.round(trials / 2));
    return (
      (estimateEquityVsRanges(view.holeCards, view.board, accepts, half, rng, ctx.hiLo, view.board2) +
        estimateEquityVsRanges(view.holeCards, view.board2, accepts, half, rng, ctx.hiLo, view.board)) /
      2
    );
  }
  return estimateEquityVsRanges(view.holeCards, view.board, accepts, trials, rng, ctx.hiLo);
}

/** Preflop percentile needed to 4-bet (about QQ+ and AK) and to 5-bet (about KK+ and AKs), as live players do. */
const FOUR_BET_AT = 0.975;
const FIVE_BET_AT = 0.988;
/** Omaha re-raises: the top 3% (aces with good side cards, double-suited rundowns), then the top 1.2%. */
const OMAHA_FOUR_BET_AT = 0.97;
const OMAHA_FIVE_BET_AT = 0.988;
/**
 * How much wider Omaha players play before the flop than in Hold'em (WSOP PLO
 * tables see far more flops): this share of the hands outside a player's range,
 * weighted toward tight players. It was ×1.35 for everyone, which made the
 * loosest players play 70% of hands and bust Day 1 fields twice as fast as the
 * real events (December 4, 2026).
 */
const OMAHA_WIDEN = 0.1;
/** Six or fewer dealt: Omaha players don't widen on top of the short table's own widening (6-max PLO busted too fast). */
const SHORT_HANDED = 6;
/** Hi-lo: the share above a fair one that makes a hand strong, as a part of high-only margins. */
const HI_LO_MARGIN = 0.65;
/** How much of Hold'em's big-pot and stack caution carries over to Omaha. */
const OMAHA_BIG_POT = 0.8;

/** Each extra street bet: the made-hand floor rises this much, and the bluff share shrinks by this factor. */
const BARREL_MADE = 0.1;
const BARREL_BLUFF = 0.4;

/**
 * Big pots need big hands: 0 in a pot of 25 big blinds or less, rising to 1 at
 * about 200 (deep-stack pots). Calls, raises and thin value bets ask for more
 * equity by `BIG_POT` × this; calling stations (high Showdown) feel it least.
 */
const BIG_POT = 0.45;
/**
 * Deep stacks make big pots scarier still: `BIG_POT` grows by this share at full
 * depth (`depthWeight`: 0 at 60 BB effective, 1 at 180+). Real deep fields rarely
 * stack off early: the 2026 Main Event kept 76% of its Day 1 fields (2-hour
 * levels, 300 BB); the bots kept 63% without this, about 70% with it, while
 * events that also play shallow (#2, #26) stayed near their real Day 1s. Not
 * in hi-lo, where half the pot is often safe: deep $10K PLO8 and Big O (#33, #42)
 * then kept too many.
 */
const DEEP_POT = 1.5;
/**
 * Bomb pots: what a bot treats as a big blind, in antes. Everyone's ante makes
 * the flop pot (8 antes 8-handed) about what a raised pot is in Hold'em, and
 * the WSOP's 25,000 stack then starts about 100 of these deep. Measured in bare
 * antes, every bomb pot looked like a deep-stack monster and nobody stacked off early.
 */
const BOMB_POT_UNIT = 2.5;
const bigPotFactor = (potChips: number, bigBlind: number) => clamp(Math.log2(Math.max(1, potChips / Math.max(1, bigBlind)) / 25) / 3);

interface Ctx {
  view: BotView;
  legal: LegalActions;
  input: BotInput;
  skills: Skills;
  s: (name: keyof Skills) => number;
  rng: Rng;
  misread: number;
  fear: number;
  /** 0 far from the money, 1 on the bubble. */
  pressure: number;
  /** Gambling as re-entry closes (`gambleFactor`): calls all-ins with less. */
  gamble: number;
  /** Postflop: equity against the opponents' likely ranges. */
  equity: number;
  reads?: readonly (OpponentRead | undefined)[];
  tournament?: TournamentInfo;
  /** The game, and whether it deals four or five cards (Omaha) and splits pots (hi-lo). */
  game: GameKind;
  omaha: boolean;
  hiLo: boolean;
}

/**
 * 0 to 1: how short the whole field is, by its average stack in big blinds: 0
 * at 65 BB or more, 1 at 35 or less. Real fields stay patient when everyone is
 * short: late on a fast Day 1 (an average near 30 BB) a 15 BB stack is normal,
 * not desperate, and it folds and waits, so real $1,500 events keep about 16%
 * of their entries on Day 1 against 10% when bots played every short stack as
 * a push-or-fold emergency. Deep events (60-80 BB averages at the bag) barely
 * feel it, which is right: they already matched. Patience fades again in a
 * crammed field (`CRAMMED`).
 */
function shortField(ctx: Ctx): number {
  const t = ctx.tournament;
  const bb = ctx.input.bigBlind!;
  if (!t || !bb) return 0;
  const avg = t.averageStack / bb;
  return clamp((65 - avg) / 30) * (1 - CRAMMED * clamp((CRAMMED_AT - avg) / (CRAMMED_AT - 10)));
}
/**
 * A crammed field (average stack under `CRAMMED_AT` BB) can't wait: the blinds
 * take a stack faster than patience pays, so it fades, by `CRAMMED` at an average
 * of 10 BB. 22-level single Day 1s (#25, #81, #10) bagged twice the real share
 * with averages near 10 BB, everyone folding to the next level.
 */
const CRAMMED = 1;
const CRAMMED_AT = 26;

/**
 * Patience in a short field (`shortField`), by game, each at full strength: the
 * extra equity a call of a short all-in needs; the shove point's top in big
 * blinds (from `SHOVE_TOP`); and the tournament-life premium (`lifePremium`). Omaha needs
 * more: its short stacks bust mostly after the flop, where hands run close.
 * Fitted with `npm run event-sim` to real 2026 Day 1 survival (PLAN.md).
 */
const PATIENCE = { holdem: { callAllIn: 0.25, shoveTopBb: 11, life: 0.3 }, omaha: { callAllIn: 0.4, shoveTopBb: 6, life: 1 } };
const patience = (ctx: Ctx) => (ctx.omaha ? PATIENCE.omaha : PATIENCE.holdem);

function raiseTo(ctx: Ctx, target: number): Action {
  const { legal } = ctx;
  if (!legal.canRaise) return legal.canCheck ? { type: "check" } : { type: "call" };
  let to = Math.round(Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, target)));
  // Leaving almost nothing behind: just move in.
  if (to >= legal.maxRaiseTo * 0.75) to = legal.maxRaiseTo;
  return { type: "raise", to };
}
/**
 * Chips I already have in on this street. (Not the biggest raise minus my
 * stack: that is only true in no-limit, where the biggest raise is all-in. In
 * pot-limit the cap is the pot, and that sum made every bet after the flop a
 * minimum bet.)
 */
const committedNow = (ctx: Ctx) => ctx.view.betting.players[ctx.view.seat]!.committed;
const passive = (ctx: Ctx): Action => (ctx.legal.canCheck ? { type: "check" } : { type: "fold" });
const call = (ctx: Ctx): Action => (ctx.legal.canCheck ? { type: "check" } : { type: "call" });

/**
 * How good the bot thinks its starting hand is. In Hold'em, its percentile.
 * In Omaha, players who read hands less well (low Accuracy, so most players
 * who aren't Omaha experts and lack a feel for it) judge four cards the
 * Hold'em way, by the best two-card hand inside: they love aces with junk and
 * big cards, and in hi-lo miss what ace-deuce is worth. A sharp player sees
 * the hand for what it is.
 */
function omahaSense(ctx: Ctx): number {
  const hole = ctx.view.holeCards;
  const real = preflopPercentile(hole, ctx.game);
  if (!ctx.omaha) return real;
  let holdemView = 0;
  for (let i = 0; i < hole.length; i++) for (let j = i + 1; j < hole.length; j++) holdemView = Math.max(holdemView, preflopPercentile([hole[i]!, hole[j]!]));
  // The best two of four cards always looks good, so shift it down to a fair scale (about the 75th percentile is the average).
  const naive = clamp((holdemView - 0.5) * 2);
  const w = 0.6 * (1 - ctx.s("accuracy")) ** 1.5;
  return real + (naive - real) * w;
}

function preflopAction(ctx: Ctx): Action {
  const { input, s, rng, legal } = ctx;
  const players = input.playersDealt!;
  const pos = positionScore(input.seatsFromButton!, players);
  // Starting hands are easy to judge, so misreads are a third the size they are after the flop.
  const strength = clamp(omahaSense(ctx) + ctx.misread * 0.35);
  const bb = input.bigBlind!;
  // How much of the stack a call costs here, in big blinds. Big prices need much
  // better hands: calling 50 big blinds is not calling 3. Looser players (low
  // Fold to re-raise) stretch further, but everyone tightens.
  const callBb = legal.callAmount / bb;
  const stretch = 6 + 14 * (1 - s("foldToReRaise"));
  const priceFactor = 1 / (1 + Math.max(0, callBb - 2) / stretch);
  const raises = input.preflopRaises!;
  const iRaised = input.preflopMyRole === 2;

  // Share of hands it plays: about 8% at Hands played 0, all of them at 100.
  let range = 0.08 + 0.92 * Math.pow(s("handsPlayed"), 1.4);
  // Omaha: hands run close before the flop, so everyone plays more of them:
  // tight players most (a 15% Hold'em range becomes about 22%), loose players
  // little (they already play most hands; 50% becomes about 52%).
  if (ctx.omaha && players > SHORT_HANDED) range = Math.min(1, range + OMAHA_WIDEN * (1 - range) ** 2);
  // The bubble and how much the buy-in matters tighten everything.
  const fearFactor = 1 - clamp(ctx.fear, -0.3, 0.6) * 0.6;
  range *= fearFactor;
  const styleRange = clamp(range, 0.02, 1);
  // Position awareness: much tighter early, a little wider late. At 100 the
  // range is 45% of normal under the gun, 96% in the cutoff, 125% on the button.
  const seatShape = 0.45 + 0.8 * pos * pos;
  range *= 1 + s("positionAwareness") * (seatShape - 1);
  range = clamp(range, 0.02, 1);
  const inRange = strength >= 1 - range;

  // Facing an all-in, or a raise that would commit most of the stack: decide by
  // equity against the range the raiser is likely to hold, not by a fixed range.
  const bigCall = bigPreflopCall(ctx, strength);
  if (bigCall) return bigCall;

  // Short stack: below its shove point it plays all-in or fold.
  // In a short field it waits longer before going all-in or fold (`shortField`).
  const top = ctx.omaha ? OMAHA_SHOVE_TOP : SHOVE_TOP;
  const shoveBb = 4 + s("shovePoint") * (top - (top - patience(ctx).shoveTopBb) * shortField(ctx));
  if (input.stackBb! <= shoveBb && legal.canRaise) {
    const shoveRange = clamp(range * (raises === 0 ? 1.6 : 0.9) * (1 - clamp(ctx.fear, 0, 0.6) * 0.5));
    if (strength >= 1 - shoveRange) return { type: "raise", to: legal.maxRaiseTo };
    return passive(ctx);
  }

  // Pot-limit: the standard open is a raise of the pot, a little less for small sizers.
  const openSize = ctx.view.betting.potLimit ? legal.maxRaiseTo * (0.7 + 0.3 * s("betSizing")) : bb * (2.2 + s("betSizing") * 1.6);

  if (raises === 0) {
    // Nobody has raised. Was everyone before folding? Then it can steal.
    const limpers = ctx.view.betting.log.some((r) => r.street === "preflop" && r.type === "call");
    // A steal: first in from the cutoff, button or small blind. Here the Steal
    // skill sets how many hands it opens, and it opens with a raise.
    const stealSpot = !limpers && (pos >= 0.75 || input.seatsFromButton === 1);
    // Opening first in, Position awareness steers the range toward what pays from
    // this seat (measured in bot-only play), scaled by the player's own style.
    const firstIn = !limpers && !legal.canCheck;
    const pa = s("positionAwareness");
    const styleFactor = Math.sqrt(styleRange / 0.25);
    const seatTarget = openTarget(input.seatsFromButton!, players, pos) * styleFactor;
    const blend = (own: number, target = seatTarget) => (firstIn ? own + (clamp(target, 0.03, 1) - own) * pa : own);
    if (stealSpot) {
      // ICM: near the money, others fold more, so a good player steals more.
      const icmSteal = ctx.pressure * s("icmAwareness") * 0.15;
      const stealRange = clamp(0.05 + s("steal") * 0.85 + (styleRange - 0.3) * 0.25 + icmSteal);
      // An aware player steals from the seat's measured range, still scaled by Steal.
      const stealTarget = seatTarget * (0.4 + s("steal") * 1.2) * fearFactor + icmSteal;
      if (strength >= 1 - blend(stealRange, stealTarget)) {
        // Passive players (low Raise vs call) often just limp in instead.
        return rng() < clamp(0.5 + s("raiseVsCall") + (strength - 0.8)) ? raiseTo(ctx, openSize) : call(ctx);
      }
      return passive(ctx);
    }
    if (strength >= 1 - blend(firstIn ? styleRange : range, seatTarget * fearFactor)) {
      const raiseChance = clamp(s("raiseVsCall") + (strength - 0.75) * 0.8);
      if (rng() < raiseChance) return raiseTo(ctx, openSize + (limpers ? bb : 0));
      return call(ctx);
    }
    return passive(ctx);
  }

  // Facing a raise.
  const facingReRaise = iRaised && legal.callAmount > 0;
  if (facingReRaise) {
    // Premium hands never give up; others fold by skill. Raising again (a 4-bet,
    // or a 5-bet over a 4-bet) is for the very top: about QQ+ and AK, then KK+.
    const raiseAgainAt = ctx.omaha ? (raises >= 3 ? OMAHA_FIVE_BET_AT : OMAHA_FOUR_BET_AT) : raises >= 3 ? FIVE_BET_AT : FOUR_BET_AT;
    if (strength > raiseAgainAt) return rng() < 0.5 + s("reRaise") * 0.3 ? raiseTo(ctx, input.pot! + legal.callAmount * 2) : call(ctx);
    if (strength > 0.97) return call(ctx);
    const keep = 1 - s("foldToReRaise");
    // Only the top part of an opening range continues, less when it is expensive.
    // Omaha: an opening hand is rarely far behind a re-raise, so more of them continue.
    if (strength < 1 - (ctx.omaha ? 0.45 : 0.3) * priceFactor) return passive(ctx);
    return rng() < keep * (0.4 + strength * 0.6) * (0.4 + 0.6 * priceFactor) ? call(ctx) : passive(ctx);
  }

  // A steal from late position into my blind?
  const raiserPos = positionScore(
    (input.seatsFromButton! + (input.preflopLastAggressor as number)) % players,
    players,
  );
  const inBlind = input.isBlind === 1;
  // Omaha: calling a raise is cheaper in equity (hands run close), so more hands continue.
  let continueRange = range * (ctx.omaha ? 0.7 : 0.55);
  // Defending the blind against a late-position raise is the Blind defense skill's job.
  if (inBlind && raises === 1 && raiserPos >= 0.75) continueRange = 0.04 + s("blindDefense") * 0.8 + (range - 0.3) * 0.2;
  // Limit Omaha (Hi-Lo): a raise costs one more small bet into a pot laying 3 to 1
  // or better, and four-card hands run close, so most hands defend, the blinds
  // most of all, and more still short-handed. Folding them hands the raiser
  // every small pot, and a short-handed final table never moves.
  if (ctx.omaha && ctx.view.betting.limit && raises === 1) {
    const defend = (inBlind ? 0.45 + 0.4 * s("blindDefense") : 0.2 + 0.25 * s("handsPlayed")) * (players <= 3 ? 1.35 : players <= 5 ? 1.15 : 1);
    continueRange = Math.max(continueRange, defend);
  }
  // ICM: calling off a big part of the stack near the money needs a much better hand.
  continueRange *= 1 - icmCaution(ctx) * 0.7;
  // With the payouts known: every bit of extra equity ICM demands narrows the calling range.
  continueRange *= clamp(1 - icmTax(ctx) * s("icmAwareness") * 3, 0.15, 1);
  continueRange *= priceFactor;
  continueRange = clamp(continueRange, 0.01, 1);
  // Price: a cheap call (deep in the pot already) widens things a little.
  const cheap = input.potOdds! < 0.2 ? 0.05 : 0;
  if (strength < 1 - continueRange - cheap) return passive(ctx);

  // Re-raise: value with the top of the range, by skill.
  // Re-raising is for the stronger part of the continuing range; a re-re-raise needs a big hand.
  const topOfRange = clamp((strength - (1 - continueRange)) / Math.max(0.01, continueRange));
  const fourBetAt = ctx.omaha ? OMAHA_FOUR_BET_AT : FOUR_BET_AT;
  const fiveBetAt = ctx.omaha ? OMAHA_FIVE_BET_AT : FIVE_BET_AT;
  const reRaiseChance =
    raises >= 3 ? (strength > fiveBetAt ? 0.4 + s("reRaise") * 0.5 : 0)
    : raises === 2 ? (strength > fourBetAt ? s("reRaise") * 0.9 : 0)
    : clamp(s("reRaise") * (0.1 + topOfRange * 0.6));
  if (rng() < reRaiseChance) return raiseTo(ctx, legal.callAmount + input.pot! * (0.9 + s("betSizing") * 0.5) + committedNow(ctx));
  return call(ctx);
}

function postflopAction(ctx: Ctx): Action {
  const { input, s, rng, legal, view } = ctx;
  const rawEquity = clamp(ctx.equity + ctx.misread);
  const inHand = input.playersInHand!;
  const fair = 1 / inHand;
  const pot = input.pot!;
  const street = input.street!; // 1 flop, 2 turn, 3 river
  const committed = committedNow(ctx);
  const sizing = 0.33 + s("betSizing") * 0.67; // a third of the pot up to a full pot
  const betTo = (fraction: number) => committed + legal.callAmount + fraction * (pot + legal.callAmount);

  // Reads (Adaptability): who is still in, and how often they fold or bet.
  const readsIn = opponentReads(ctx);
  const adapt = s("adaptability");
  const foldy = readsIn.length ? avg(readsIn.map((r) => r.foldsToBets)) - 0.5 : 0;
  const aggressiveOpps = readsIn.length ? avg(readsIn.map((r) => r.aggression)) - 0.5 : 0;

  // Position after the flop. Acting last is worth a lot: you see what everyone
  // does first, control the size of the pot and reach showdown cheaply. Out of
  // position a hand is worth less than its raw equity, because it often can't be
  // played to the river profitably ("equity realization"). Position awareness is
  // how much the bot plays by this.
  const pa = s("positionAwareness");
  const ip = inPosition(view);
  const posEdge = ip ? pa : -pa;
  // Everyone's hand is worth a bit less out of position; aware players allow for it fully.
  const realized = ip ? 1 : 1 - (0.06 + 0.14 * pa);
  const equity = rawEquity * realized;
  // Hi-lo: shares bunch up (two players often split the pot, or chop a half), so
  // a share well above a fair one is worth more than the same margin in a high-only pot.
  const m = ctx.hiLo ? HI_LO_MARGIN : 1;
  const strong = equity >= fair + 0.22 * m;
  // Omaha draws are counted in outs: a flush draw (9) or a wrap (13 to 20).
  const draw = ctx.omaha ? input.outs! >= 9 : input.flushDraw === 1 || input.straightDraw === 2;
  // Omaha's nut check: how likely someone holds a better hand right now, from
  // the share of possible holdings that beat mine and how many cards each
  // opponent holds. Big Omaha pots go to the nuts; Accuracy is how much the bot plays by it.
  const danger = ctx.omaha ? nutDanger(view, inHand) : 0;
  const nutRead = ctx.omaha ? s("accuracy") : 0;
  // How big the pot would be after a call, in big blinds: big pots want big hands.
  // Omaha's equities run closer (a wrap or a nut draw is often a favourite against a
  // set), so big pots are played with more hands: stacks go in on the flop far more often.
  const bigPot = BIG_POT * (1 + (ctx.hiLo ? 0 : DEEP_POT) * depthWeight(effectiveBigBlinds(view))) * bigPotFactor(pot + legal.callAmount, input.bigBlind! * (view.betting.bombPot ? BOMB_POT_UNIT : 1)) * (1 - 0.6 * s("showdown")) * (ctx.omaha ? OMAHA_BIG_POT : 1);

  // How good a bluffing spot this is: few opponents, position, a scary board, draws.
  const scaryBoard = input.boardMaxSuit! >= 3 || input.boardPaired === 1 || input.boardHighCard! >= 13 ? 1.2 : 1;
  // Omaha: someone usually has a piece of a board, so bluffs work less, except
  // with a blocker: holding the ace of a three-flush board means no one has the nut flush.
  const blocker = ctx.omaha && holdsNutBlocker(view) ? 1 + 0.8 * nutRead : 1;
  const bluffSpot =
    (inHand === 2 ? 1 : inHand === 3 ? 0.5 : 0.2) * (1 + posEdge * 0.3) * scaryBoard * (draw ? 1.4 : 1) *
    (1 + adapt * foldy * 1.5) * (ctx.omaha ? 0.8 * blocker : 1);

  const streetName = (["preflop", "flop", "turn", "river"] as const)[street]!;
  const iCheckedThisStreet = view.betting.log.some(
    (r) => r.seat === view.seat && r.street === streetName && r.type === "check",
  );

  if (legal.canCheck) {
    // Continuation bet: I raised preflop and the flop is checked to me.
    const wasAggressor = input.preflopLastAggressor === 0;
    if (street === 1 && wasAggressor && input.flopBets === 0 && rng() < s("cBet") * 0.95) {
      return raiseTo(ctx, betTo(sizing * 0.85));
    }
    if (strong) {
      // Omaha: the nuts on the river bets big; a strong hand that is likely beaten checks more.
      if (ctx.omaha && danger === 0 && street === 3 && rng() < 0.6 + 0.4 * nutRead) return raiseTo(ctx, betTo(Math.max(sizing, 0.75)));
      const vulnerable = ctx.omaha ? nutRead * clamp(danger * 1.5) : 0;
      // Trap: check a strong hand hoping to raise, if someone is left to bet.
      if (input.leftToAct! > 0 && rng() < s("checkRaise") * 0.6 * (1 - vulnerable)) return { type: "check" };
      if (rng() < (0.1 + s("aggression") * 0.9) * (1 - vulnerable * 0.6)) return raiseTo(ctx, betTo(sizing));
      return { type: "check" };
    }
    // Medium hands: in position, bet thinner for value when checked to; out of
    // position, lead less and check instead.
    const thinValue = fair + (0.05 - (ip ? pa * 0.05 : 0)) * m + bigPot * 0.6;
    if (equity >= thinValue && rng() < s("aggression") * 0.95 * (1 - (ip ? 0 : 0.3 + 0.4 * pa))) {
      return raiseTo(ctx, betTo(sizing * (ip ? 0.6 : 0.8)));
    }
    // Bluff with a weak hand.
    if (equity < fair && rng() < s("bluff") * 0.55 * bluffSpot) return raiseTo(ctx, betTo(sizing));
    // A stab: everyone has checked to me and I act last, with few players in.
    // A small bet usually takes a pot nobody wants.
    const checkedToMe = input.leftToAct === 0 && view.betting.log.some((r) => r.street === streetName && r.type === "check");
    if (checkedToMe && inHand <= 3 && rng() < (0.2 + s("aggression") * 0.4) * (inHand === 2 ? 1 : 0.6)) {
      return raiseTo(ctx, betTo(0.33 + s("betSizing") * 0.2));
    }
    // Otherwise check: in position that means a free card or a cheap showdown.
    return { type: "check" };
  }

  // Facing a bet.
  let need = input.potOdds!;
  // Bounty events: a covered player's all-in also carries their bounty, so the price is lower.
  const bounty = bountyAtStake(ctx);
  if (bounty > 0 && need > 0) need = legal.callAmount / (legal.callAmount / need + bounty);
  // On the river, Showdown tendency leads; earlier, Fold to bets does.
  // Limit Omaha: one fixed bet into a pot that is already several bets big, from
  // a bettor who bets often; a fold gives up far more than the call costs.
  const limitOmaha = ctx.omaha && view.betting.limit ? 0.5 : 1;
  if (street === 3) need += (s("foldToBets") - 0.5) * 0.12 - (s("showdown") - 0.5) * 0.45;
  else need += (s("foldToBets") - 0.5) * 0.45 * limitOmaha;
  need += clamp(ctx.fear, -0.2, 0.6) * 0.15;
  need -= adapt * aggressiveOpps * 0.15; // call lighter against players who bet a lot
  need += icmCaution(ctx) * 0.2;
  // With the payouts known: add the extra equity ICM demands over chip odds, as far as the player understands it.
  need += icmTax(ctx) * s("icmAwareness");
  need += lifePremium(ctx);
  // More betting to come: on the flop and turn a weak hand will face more bets,
  // so it needs more than today's price. Draws are exempt (they are the hands
  // that improve). Players who love showdowns (calling stations) ignore this more.
  if (street < 3 && !draw) need += (street === 1 ? 0.09 : 0.05) * (1.2 - s("showdown")) * limitOmaha;
  // Big bets: a call that risks much of the stack needs more. Big bets mostly
  // come from strong hands, and in a tournament losing the stack costs more than
  // the same chips are worth winning. Calling stations (high Showdown) bend this least.
  const stackShare = Math.min(1, legal.callAmount / Math.max(1, input.stack!));
  need += stackShare * (0.2 - 0.1 * s("showdown")) * (ctx.omaha ? OMAHA_BIG_POT : 1);
  // In position the bot acts last on every later street too, so it gets the most
  // out of a call. (Out of position, `equity` is already discounted.)
  if (ip) need -= 0.02 + 0.04 * pa;
  need += bigPot;
  // Omaha: a big bet into a hand that is often beaten (the second-best flush,
  // the low straight) costs more than its equity says; draws to the nuts less.
  if (ctx.omaha && !draw) need += nutRead * danger * (0.08 + bigPot * 0.4);

  // Having checked, the Check-raise skill alone decides whether to raise now.
  if (iCheckedThisStreet) {
    const trapChance = strong ? s("checkRaise") * 0.9 : equity >= fair + 0.1 * m ? s("checkRaise") * 0.3 : 0;
    if (rng() < trapChance) return raiseTo(ctx, legal.callAmount * 3 + committed + pot * 0.5);
  }
  // Raise for value: strong hands by Aggression, good ones now and then.
  let raiseChance = iCheckedThisStreet ? 0 : equity >= fair + 0.3 * m + bigPot ? s("aggression") * 0.9 : equity >= fair + 0.15 * m + bigPot ? s("aggression") * 0.35 : 0;
  // Omaha: raising a bet with less than the nuts gets called by better and folds out worse.
  if (ctx.omaha) raiseChance *= 1 - nutRead * clamp(danger * 2.5);
  if (rng() < raiseChance) {
    return raiseTo(ctx, legal.callAmount * 2.5 + committed + pot * sizing * 0.5);
  }
  if (equity >= need) return { type: "call" };
  // A bluff raise, now and then.
  if (equity < fair && rng() < s("bluff") * 0.12 * bluffSpot) {
    return raiseTo(ctx, legal.callAmount * 3 + committed + pot * 0.3);
  }
  return { type: "fold" };
}

/**
 * Omaha, after the flop: the chance at least one opponent already holds a
 * better high hand, if each holds random cards. Each Omaha hand makes six
 * two-card holdings (ten with five cards), so a hand beaten by 2% of holdings
 * is beaten by someone in a three-way pot about a fifth of the time.
 */
function nutDanger(view: BotView, inHand: number): number {
  const share = beatenShare(view.holeCards, view.board);
  const k = view.holeCards.length;
  const holdings = ((k * (k - 1)) / 2) * Math.max(1, inHand - 1);
  return 1 - (1 - share) ** holdings;
}

/** Omaha: three or more of a suit on the board, no flush in hand, and the ace of that suit held (nobody else has the nut flush). */
function holdsNutBlocker(view: BotView): boolean {
  for (const suit of ["c", "d", "h", "s"] as const) {
    if (view.board.filter((c) => c.suit === suit).length < 3) continue;
    const mine = view.holeCards.filter((c) => c.suit === suit);
    if (mine.length === 1 && mine[0]!.rank === 14) return true;
  }
  return false;
}

/**
 * The share of hands that pays to open first in from each seat, measured in
 * bot-only play: about 10% under the gun, 24% in the cutoff, 32% on the
 * button and 70% in the small blind (against the big blind alone).
 */
export function openTarget(seatsFromButton: number, players: number, pos: number): number {
  if (players === 2 || (seatsFromButton === 1 && players > 2)) return 0.7;
  return 0.1 + 0.22 * pos * pos;
}

/** Whether the bot acts last after the flop among the players still able to act. */
export function inPosition(view: BotView): boolean {
  const { players, button } = view.betting;
  const n = players.length;
  // After the flop the seat left of the button acts first and the button last.
  const order = (seat: number) => ((seat - button - 1 + n) % n);
  const mine = order(view.seat);
  return players.every((p) => p.seat === view.seat || p.folded || p.allIn || order(p.seat) < mine);
}

/**
 * A call that would commit a third or more of the stack (often an all-in),
 * decided like a player who thinks it through: how wide is the raiser's range
 * at that stack depth, what is my hand's equity against it, and is that more
 * than the price (plus whatever ICM adds)? Returns null when the call is small.
 *
 * - The raiser's range: short stacks shove wide (about half their hands at 8
 *   big blinds), deep raisers much tighter (about a tenth). Reads of a loose
 *   player widen it. Low Accuracy blurs the judgement toward "any two cards".
 * - Style still matters: Fold to re-raise and Showdown shift the threshold a
 *   little, and calling stations call lighter.
 */
function bigPreflopCall(ctx: Ctx, strength: number): Action | null {
  const { legal, view, input, s, rng } = ctx;
  const me = view.seat;
  const players = view.betting.players;
  const myStack = players[me]!.stack;
  if (legal.callAmount <= 0 || myStack <= 0) return null;
  const last = [...view.betting.log].reverse().find((r) => r.type === "raise" || r.type === "bet");
  if (!last || last.seat === me) return null;
  const raiser = players[last.seat]!;
  const commits = legal.callAmount >= myStack / 3;
  if (!commits && !raiser.allIn) return null;
  if (!raiser.allIn && legal.callAmount < input.bigBlind! * 8) return null;

  const bb = input.bigBlind!;
  // How wide the raiser is, by how deep they were when they went in.
  const raiserBb = (raiser.totalCommitted + raiser.stack) / bb;
  let theirRange = raiserBb <= 8 ? 0.5 : raiserBb <= 12 ? 0.38 : raiserBb <= 18 ? 0.27 : raiserBb <= 30 ? 0.16 : raiserBb <= 50 ? 0.07 : 0.035;
  const raisesBefore = view.betting.log.filter((r) => r.street === "preflop" && r.type === "raise").length;
  // Each re-raise narrows it: a 3-bet all-in is strong, a 5-bet shove is about QQ+ and AK.
  theirRange *= RAISE_NARROWING[Math.min(raisesBefore, RAISE_NARROWING.length - 1)]!;
  const read = ctx.reads?.[last.seat];
  if (read && read.handsSeen >= 20) theirRange *= 0.6 + read.looseness * 1.6;
  const a = s("accuracy");
  // Low Accuracy overestimates how wide the raiser is, up to three times, never past 60%.
  theirRange = clamp(theirRange * a + Math.min(0.6, theirRange * 3) * (1 - a), 0.03, 1);
  const minPercentile = 1 - theirRange;

  // Anyone who has already called the raise has a strong hand too (a little
  // tighter than the raiser's range: they called knowing it was big).
  const raiseIndex = view.betting.log.lastIndexOf(last);
  const callers = view.betting.log.slice(raiseIndex + 1).filter((r) => r.type === "call" && r.seat !== me).map((r) => r.seat);
  const callerMin = 1 - theirRange * 0.8;
  // Anyone else who re-raised and is still in, yet to answer the all-in, holds a big hand too.
  const raisersBehind = new Set(
    view.betting.log
      .filter((r) => r.street === "preflop" && r.type === "raise" && r.seat !== me && r.seat !== last.seat && !callers.includes(r.seat))
      .map((r) => r.seat)
      .filter((seat) => !players[seat]!.folded),
  );
  const game = ctx.game;
  const equity = estimateEquityVsRanges(
    view.holeCards,
    [],
    [
      (cards) => preflopPercentile(cards, game) >= minPercentile,
      ...[...callers, ...raisersBehind].map(() => (cards: readonly Card[]) => preflopPercentile(cards, game) >= callerMin),
    ],
    BIG_CALL_TRIALS,
    rng,
    ctx.hiLo,
  );
  // Only what I can win: chips beyond what I can match (an overshove) aren't in my pot.
  const myMax = players[me]!.totalCommitted + myStack;
  const pot = players.reduce((sum, p) => sum + Math.min(p.totalCommitted, myMax), 0);
  const risk = Math.min(legal.callAmount, myStack);
  // Bounty events: calling an all-in from a player I cover can win their bounty too.
  let need = risk / (pot + risk + bountyAtStake(ctx));
  need += icmTax(ctx) * s("icmAwareness");
  need += icmCaution(ctx) * 0.2;
  const myRaise = view.betting.log.some((r) => r.seat === me && r.street === "preflop" && r.type === "raise");
  need += (s("foldToReRaise") - 0.5) * (myRaise ? 0.3 : 0.08) - (s("showdown") - 0.5) * 0.06;
  need += clamp(ctx.fear, -0.2, 0.6) * 0.08;
  // On the bubble everyone knows a bust (or a crippling loss) gets nothing: the more
  // of the stack at stake, the better the hand must be, by Bubble tightness.
  const t = ctx.tournament;
  if (t && t.playersLeft > t.placesPaid) {
    const share = risk / myStack;
    need += ctx.pressure * share * share * (BUBBLE_CALL + BUBBLE_CALL * 2 * s("bubbleTightness"));
  }
  // A bust now only costs another buy-in: take flips and worse.
  need -= ctx.gamble * 0.2;
  need += lifePremium(ctx);
  // A short field lets all-ins through more (`shortField`): the raiser all in, or
  // committed (more in the pot than behind, as a short pot-limit raise leaves them).
  if (raiser.allIn || raiser.stack <= raiser.totalCommitted) need += patience(ctx).callAllIn * shortField(ctx);
  const left = view.betting.players.filter((p, i) => i !== me && i !== last.seat && !p.folded && !p.allIn && p.actedAtBet === null).length;
  // A re-raiser still to answer can wake up with a bigger hand, or take the side pot.
  need += (left + raisersBehind.size) * 0.03;
  // A misread hand shifts the judgement the same way it does everywhere else.
  const felt = equity + (strength - preflopPercentile(view.holeCards, game)) * 0.3;
  if (felt < need) return { type: "fold" };
  // Comfortably ahead and able to raise: put it in (isolate) rather than flat.
  if (legal.canRaise && felt > need + 0.2 && rng() < 0.5 + s("aggression") * 0.5) return { type: "raise", to: legal.maxRaiseTo };
  return { type: "call" };
}

/**
 * Bounty events: the chips a call could win on top of the pot, when the last
 * player to bet is all in and I cover them (so a win knocks them out). Players
 * who misjudge spots (low Accuracy) value it a little off either way; 0 otherwise.
 */
function bountyAtStake(ctx: Ctx): number {
  const chips = ctx.tournament?.bountyChips ?? 0;
  if (chips <= 0 || ctx.legal.callAmount <= 0) return 0;
  const players = ctx.view.betting.players;
  const last = [...ctx.view.betting.log].reverse().find((r) => r.type === "raise" || r.type === "bet");
  if (!last || last.seat === ctx.view.seat) return 0;
  const them = players[last.seat]!;
  const me = players[ctx.view.seat]!;
  if (!them.allIn || me.totalCommitted + me.stack < them.totalCommitted) return 0;
  return chips * (0.85 + 0.3 * ctx.s("accuracy"));
}

/** How much each preflop raise (index: raises so far, the all-in included) narrows an all-in raiser's range. */
/** Equity trials for a stack-sized preflop call: 120 left about ±4 points of noise, enough to call off AJ against a 5-bet. */
const BIG_CALL_TRIALS = 400;
const RAISE_NARROWING = [1, 1, 0.6, 0.4, 0.3];
/** Extra equity a stack-sized call needs right on the bubble, at Bubble tightness 0 (triple at 100). */
const BUBBLE_CALL = 0.03;

/** The pay ladder's weight in `lifePremium`, at the final table's door (fitted to real Day 2 survivors). */
const LADDER = 0.6;

/**
 * Tournament life: a call that could bust the player (the bettor covers them)
 * needs more than chip odds, because a tournament can't be bought back into
 * forever: every chip lost ends the run, while chips won add less than they
 * cost. Real players protect their stack once the field is short (`shortField`)
 * and bag short rather than flip. Grows with the share of the stack at risk
 * (squared: small calls barely feel it); less for players who would happily
 * re-enter, and for calling stations; in the money, the pay ladder adds to it.
 * 0 at a final table, where ICM with the real payouts takes over, and outside
 * tournaments.
 */
function lifePremium(ctx: Ctx): number {
  const t = ctx.tournament;
  if (!t || t.payouts?.length || ctx.legal.callAmount <= 0) return 0;
  const players = ctx.view.betting.players;
  const me = players[ctx.view.seat]!;
  if (me.stack <= 0) return 0;
  const last = [...ctx.view.betting.log].reverse().find((r) => r.type === "raise" || r.type === "bet");
  if (!last || last.seat === ctx.view.seat) return 0;
  const bettor = players[last.seat]!;
  // Covering the bettor: losing leaves chips behind, so the tournament isn't at stake.
  if (bettor.totalCommitted + bettor.stack < me.totalCommitted + me.stack) return 0;
  const share = Math.min(1, ctx.legal.callAmount / me.stack);
  const reEnter = t.reEntryLeftMs !== undefined ? (t.reEntryChance ?? 0) : 0;
  // High-only Omaha protects its stack even deep, where its pots grow biggest and
  // hands run closest (#70, $10K PLO: Day 1 kept 27% of entries without this, 33% with, 37% real).
  const short = ctx.omaha && !ctx.hiLo ? 1 : shortField(ctx);
  // Never more than 0.2: the nuts still call.
  // In the money, the pay ladder: each place climbed pays more, the more so near the
  // final table, as far as the player understands ICM (real Day 2s kept nearly
  // twice the players bots did without it: #2, 24 left against 13-16).
  const ladder = t.placesPaid > 0 && t.playersLeft <= t.placesPaid ? clamp(1 - t.playersLeft / t.placesPaid) : 0;
  const climb = LADDER * ladder * ctx.s("icmAwareness");
  return Math.min(0.2, (patience(ctx).life * short * (1 - reEnter) * (1.2 - 0.4 * ctx.s("showdown")) + climb) * share * share);
}

/**
 * 0 to 1: a rough ICM caution (big share of the stack, near the money), used
 * only when the payouts are not known. With payouts, `icmTax` does the real sum.
 */
function icmCaution(ctx: Ctx): number {
  if (ctx.tournament?.payouts?.length) return 0;
  const stack = ctx.input.stack!;
  const share = stack > 0 ? Math.min(1, ctx.legal.callAmount / stack) : 1;
  return ctx.pressure * ctx.s("icmAwareness") * share;
}

/**
 * How much more often a call must win in prize money than in chips (ICM minus
 * chip odds), for calls that risk at least a sixth of the stack. Every stack is
 * on the table, so this is the real Malmuth-Harville figure. 0 when it doesn't apply.
 */
function icmTax(ctx: Ctx): number {
  const payouts = ctx.tournament?.payouts;
  const { legal, view } = ctx;
  if (!payouts?.length || legal.callAmount <= 0) return 0;
  const players = view.betting.players;
  const me = view.seat;
  const myStack = players[me]!.stack;
  if (myStack <= 0 || legal.callAmount < myStack / 6) return 0;
  // The player the call is against: whoever bet or raised last.
  const last = [...view.betting.log].reverse().find((r) => r.type === "raise" || r.type === "bet");
  if (!last || last.seat === me) return 0;
  const stacks = players.map((p) => p.stack);
  const pot = players.reduce((sum, p) => sum + p.totalCommitted, 0);
  const need = icmCallNeed(stacks, pot, me, last.seat, legal.callAmount, payouts);
  return Math.max(0, need.icm - need.chips);
}

function opponentReads(ctx: Ctx): OpponentRead[] {
  if (!ctx.reads) return [];
  const { betting, seat } = ctx.view;
  return betting.players
    .filter((p) => p.seat !== seat && !p.folded)
    .map((p) => ctx.reads![p.seat])
    .filter((r): r is OpponentRead => r !== undefined && r.handsSeen >= 20);
}
const avg = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

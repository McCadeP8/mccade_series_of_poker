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
import { estimateEquity, estimateEquityVsRanges, strengthNow } from "../engine/handStrength";
import { icmCallNeed } from "../engine/icm";
import type { Rng } from "../engine/rng";
import { createRng } from "../engine/rng";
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

/** How good a starting hand is: the share of starting hands it beats, 0 to 1. */
export function preflopPercentile(hole: readonly Card[]): number {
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

/** How deep a spot is, 0 (60 big blinds or less) to 1 (180 or more), from the effective stack. */
export function depthWeight(effectiveBb: number): number {
  return clamp((effectiveBb - 60) / 120);
}

/** The effective stack at the start of the hand, in big blinds: mine, or the biggest other still in if smaller. */
function effectiveBigBlinds(view: BotView): number {
  const bb = view.smallBlind * 2;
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

export function effectiveSkills(base: Skills, memory: BotMemory = CALM, deep = 0): Skills {
  const pull = 0.5 * unit(base, "accuracy");
  const skills = { ...base };
  for (const name of Object.keys(CENTRE) as (keyof Skills)[]) skills[name] = recentre(name, base[name]);
  for (const [name, shallow] of Object.entries(GOOD_PLAY) as [keyof Skills, number][]) {
    const target = shallow + ((GOOD_PLAY_DEEP[name] ?? shallow) - shallow) * deep;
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
  return closeness * (tournament?.reEntryChance ?? 0) * 0.6;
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
  // Near the end of re-entry, players who would happily buy in again gamble for a big stack.
  const gamble = gambleFactor(baseSkills, context.tournament);
  // Good play depends on stack depth: deep stacks have their own targets.
  const skills = gambling(effectiveSkills(baseSkills, context.memory, depthWeight(effectiveBigBlinds(view))), gamble);
  const preflop = view.board.length === 0;
  const input = buildBotInput(view, {
    skills,
    tournament: context.tournament,
    reads: context.reads,
    equityTrials: 0, // equity is worked out below, against likely ranges
  });
  const s = (name: keyof Skills) => unit(skills, name);
  // Accuracy: how far off the bot's sense of its own hand can be.
  const misread = noise(rng, (1 - s("accuracy")) * 0.35);
  // Tournament worries. Bubble tightness and the buy-in tighten everything;
  // ICM awareness is handled where it matters (calling big bets, stealing).
  const pressure = moneyPressure(context.tournament);
  const fear = pressure * s("bubbleTightness") * 0.8 + (s("bankrollShare") - 0.5) * 0.6;

  const ctx: Ctx = { view, legal, input, skills, s, rng, misread, fear, pressure, gamble, reads: context.reads, tournament: context.tournament, equity: 0 };
  if (!preflop) ctx.equity = rangeEquity(ctx, context.equityTrials ?? 60);

  // A sloppy player now and then simply makes a bad play.
  if (rng() < (1 - s("accuracy")) * 0.08) {
    const mistake = blunder(ctx);
    if (mistake) return mistake;
  }
  return preflop ? preflopAction(ctx) : postflopAction(ctx);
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
      // Before the flop: raisers hold strong hands, callers decent ones.
      let minPreflop = preRaises >= 2 ? 0.9 : preRaises === 1 ? 1 - Math.max(0.12, loose * 0.7) : preCall ? 1 - Math.max(0.25, loose) : 0;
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
      let minMade = raised ? 0.22 + lateStreet : bet ? 0.11 + lateStreet : called ? 0.11 : 0;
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
      return (cards: readonly Card[]) => {
        if (preflopPercentile(cards) < minPreflop) return false;
        const made = minMade > 0 || weakCap < 1 ? strengthNow(cards, board) : 0;
        if (weakCap < 1 && made > weakCap && rng() > trapShare) return false;
        return minMade === 0 || bluffShare >= 1 || made >= minMade || rng() < bluffShare;
      };
    });
  return estimateEquityVsRanges(view.holeCards, view.board, accepts, trials, rng);
}

/** Preflop percentile needed to 4-bet (about QQ+ and AK) and to 5-bet (about KK+ and AKs), as live players do. */
const FOUR_BET_AT = 0.975;
const FIVE_BET_AT = 0.988;

/** Each extra street bet: the made-hand floor rises this much, and the bluff share shrinks by this factor. */
const BARREL_MADE = 0.1;
const BARREL_BLUFF = 0.4;

/**
 * Big pots need big hands: 0 in a pot of 25 big blinds or less, rising to 1 at
 * about 200 (deep-stack pots). Calls, raises and thin value bets ask for more
 * equity by `BIG_POT` × this; calling stations (high Showdown) feel it least.
 */
const BIG_POT = 0.45;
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
}

function raiseTo(ctx: Ctx, target: number): Action {
  const { legal } = ctx;
  if (!legal.canRaise) return legal.canCheck ? { type: "check" } : { type: "call" };
  let to = Math.round(Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, target)));
  // Leaving almost nothing behind: just move in.
  if (to >= legal.maxRaiseTo * 0.75) to = legal.maxRaiseTo;
  return { type: "raise", to };
}
const passive = (ctx: Ctx): Action => (ctx.legal.canCheck ? { type: "check" } : { type: "fold" });
const call = (ctx: Ctx): Action => (ctx.legal.canCheck ? { type: "check" } : { type: "call" });

function preflopAction(ctx: Ctx): Action {
  const { input, s, rng, legal } = ctx;
  const players = input.playersDealt!;
  const pos = positionScore(input.seatsFromButton!, players);
  // Starting hands are easy to judge, so misreads are a third the size they are after the flop.
  const strength = clamp(preflopPercentile(ctx.view.holeCards) + ctx.misread * 0.35);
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
  const shoveBb = 4 + s("shovePoint") * 21;
  if (input.stackBb! <= shoveBb && legal.canRaise) {
    const shoveRange = clamp(range * (raises === 0 ? 1.6 : 0.9) * (1 - clamp(ctx.fear, 0, 0.6) * 0.5));
    if (strength >= 1 - shoveRange) return { type: "raise", to: legal.maxRaiseTo };
    return passive(ctx);
  }

  const openSize = bb * (2.2 + s("betSizing") * 1.6);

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
    const raiseAgainAt = raises >= 3 ? FIVE_BET_AT : FOUR_BET_AT;
    if (strength > raiseAgainAt) return rng() < 0.5 + s("reRaise") * 0.3 ? raiseTo(ctx, input.pot! + legal.callAmount * 2) : call(ctx);
    if (strength > 0.97) return call(ctx);
    const keep = 1 - s("foldToReRaise");
    // Only the top part of an opening range continues, less when it is expensive.
    if (strength < 1 - 0.3 * priceFactor) return passive(ctx);
    return rng() < keep * (0.4 + strength * 0.6) * (0.4 + 0.6 * priceFactor) ? call(ctx) : passive(ctx);
  }

  // A steal from late position into my blind?
  const raiserPos = positionScore(
    (input.seatsFromButton! + (input.preflopLastAggressor as number)) % players,
    players,
  );
  const inBlind = input.isBlind === 1;
  let continueRange = range * 0.55;
  // Defending the blind against a late-position raise is the Blind defense skill's job.
  if (inBlind && raises === 1 && raiserPos >= 0.75) continueRange = 0.04 + s("blindDefense") * 0.8 + (range - 0.3) * 0.2;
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
  const reRaiseChance =
    raises >= 3 ? (strength > FIVE_BET_AT ? 0.4 + s("reRaise") * 0.5 : 0)
    : raises === 2 ? (strength > FOUR_BET_AT ? s("reRaise") * 0.9 : 0)
    : clamp(s("reRaise") * (0.1 + topOfRange * 0.6));
  if (rng() < reRaiseChance) return raiseTo(ctx, legal.callAmount + input.pot! * (0.9 + s("betSizing") * 0.5) + (legal.maxRaiseTo - input.stack!));
  return call(ctx);
}

function postflopAction(ctx: Ctx): Action {
  const { input, s, rng, legal, view } = ctx;
  const rawEquity = clamp(ctx.equity + ctx.misread);
  const inHand = input.playersInHand!;
  const fair = 1 / inHand;
  const pot = input.pot!;
  const street = input.street!; // 1 flop, 2 turn, 3 river
  const committed = legal.maxRaiseTo - input.stack!;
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
  const strong = equity >= fair + 0.22;
  const draw = input.flushDraw === 1 || input.straightDraw === 2;
  // How big the pot would be after a call, in big blinds: big pots want big hands.
  const bigPot = BIG_POT * bigPotFactor(pot + legal.callAmount, input.bigBlind!) * (1 - 0.6 * s("showdown"));

  // How good a bluffing spot this is: few opponents, position, a scary board, draws.
  const scaryBoard = input.boardMaxSuit! >= 3 || input.boardPaired === 1 || input.boardHighCard! >= 13 ? 1.2 : 1;
  const bluffSpot =
    (inHand === 2 ? 1 : inHand === 3 ? 0.5 : 0.2) * (1 + posEdge * 0.3) * scaryBoard * (draw ? 1.4 : 1) *
    (1 + adapt * foldy * 1.5);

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
      // Trap: check a strong hand hoping to raise, if someone is left to bet.
      if (input.leftToAct! > 0 && rng() < s("checkRaise") * 0.6) return { type: "check" };
      if (rng() < 0.1 + s("aggression") * 0.9) return raiseTo(ctx, betTo(sizing));
      return { type: "check" };
    }
    // Medium hands: in position, bet thinner for value when checked to; out of
    // position, lead less and check instead.
    const thinValue = fair + 0.05 - (ip ? pa * 0.05 : 0) + bigPot * 0.6;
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
  if (street === 3) need += (s("foldToBets") - 0.5) * 0.12 - (s("showdown") - 0.5) * 0.45;
  else need += (s("foldToBets") - 0.5) * 0.45;
  need += clamp(ctx.fear, -0.2, 0.6) * 0.15;
  need -= adapt * aggressiveOpps * 0.15; // call lighter against players who bet a lot
  need += icmCaution(ctx) * 0.2;
  // With the payouts known: add the extra equity ICM demands over chip odds, as far as the player understands it.
  need += icmTax(ctx) * s("icmAwareness");
  // More betting to come: on the flop and turn a weak hand will face more bets,
  // so it needs more than today's price. Draws are exempt (they are the hands
  // that improve). Players who love showdowns (calling stations) ignore this more.
  if (street < 3 && !draw) need += (street === 1 ? 0.09 : 0.05) * (1.2 - s("showdown"));
  // Big bets: a call that risks much of the stack needs more. Big bets mostly
  // come from strong hands, and in a tournament losing the stack costs more than
  // the same chips are worth winning. Calling stations (high Showdown) bend this least.
  const stackShare = Math.min(1, legal.callAmount / Math.max(1, input.stack!));
  need += stackShare * (0.2 - 0.1 * s("showdown"));
  // In position the bot acts last on every later street too, so it gets the most
  // out of a call. (Out of position, `equity` is already discounted.)
  if (ip) need -= 0.02 + 0.04 * pa;
  need += bigPot;

  // Having checked, the Check-raise skill alone decides whether to raise now.
  if (iCheckedThisStreet) {
    const trapChance = strong ? s("checkRaise") * 0.9 : equity >= fair + 0.1 ? s("checkRaise") * 0.3 : 0;
    if (rng() < trapChance) return raiseTo(ctx, legal.callAmount * 3 + committed + pot * 0.5);
  }
  // Raise for value: strong hands by Aggression, good ones now and then.
  const raiseChance = iCheckedThisStreet ? 0 : equity >= fair + 0.3 + bigPot ? s("aggression") * 0.9 : equity >= fair + 0.15 + bigPot ? s("aggression") * 0.35 : 0;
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
  if (raisesBefore >= 2) theirRange *= 0.6; // a re-raise all-in is stronger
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
  const equity = estimateEquityVsRanges(
    view.holeCards,
    [],
    [(cards) => preflopPercentile(cards) >= minPercentile, ...callers.map(() => (cards: readonly Card[]) => preflopPercentile(cards) >= callerMin)],
    120,
    rng,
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
  // A bust now only costs another buy-in: take flips and worse.
  need -= ctx.gamble * 0.2;
  const left = view.betting.players.filter((p, i) => i !== me && i !== last.seat && !p.folded && !p.allIn && p.actedAtBet === null).length;
  need += left * 0.03;
  // A misread hand shifts the judgement the same way it does everywhere else.
  const felt = equity + (strength - preflopPercentile(view.holeCards)) * 0.3;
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

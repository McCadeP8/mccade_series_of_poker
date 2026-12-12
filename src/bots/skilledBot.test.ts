import { describe, expect, it } from "vitest";
import { legalActions } from "../engine/betting";
import { cardFromString } from "../engine/cards";
import { actInHand, dealHand, type Hand } from "../engine/hand";
import { createRng } from "../engine/rng";
import { botView, SKILL_NAMES, type OpponentRead, type Skills, type TournamentInfo } from "./botInput";
import { rankCorrelation, simulateTable, summarize } from "./skillStats";
import {
  AVERAGE_SKILLS,
  CALM,
  chooseSkilledAction,
  effectiveSkills,
  preflopPercentile,
  updateMemory,
  wantsRebuy,
  gambleFactor,
  reEntryChance,
  comfortableBuyIn,
  GAMBLE_WINDOW_MS,
  type SkilledBotContext,
} from "./skilledBot";

const cards = (text: string) => text.split(" ").map(cardFromString);
const withSkills = (changes: Partial<Skills>): Skills => ({ ...AVERAGE_SKILLS, ...changes });

/**
 * How often the first player to act (under the gun at a 6-handed table) does
 * something, over many random deals.
 */
function firstInRate(
  skills: Skills,
  pick: (type: string, to: number, allIn: number) => boolean,
  stackBb = 100,
  context: SkilledBotContext = {},
  deals = 1500,
): number {
  const rng = createRng(11);
  let count = 0;
  for (let i = 0; i < deals; i++) {
    const stacks = [1000, 1000, 1000, stackBb * 10, 1000, 1000];
    const hand = dealHand({ stacks, button: 0, smallBlind: 5, bigBlind: 10, ante: 10, anteType: "bigBlind", seed: i + 1 });
    const legal = legalActions(hand.betting)!; // seat 3 acts first
    const action = chooseSkilledAction(botView(hand, legal.seat), legal, skills, rng, context);
    if (pick(action.type, action.type === "raise" ? action.to : 0, legal.maxRaiseTo)) count++;
  }
  return count / deals;
}
const plays = (type: string) => type !== "fold";
const shoves = (type: string, to: number, allIn: number) => type === "raise" && to === allIn;

describe("preflopPercentile", () => {
  it("ranks starting hands sensibly", () => {
    expect(preflopPercentile(cards("As Ah"))).toBeGreaterThan(0.99);
    expect(preflopPercentile(cards("Ks Qs"))).toBeGreaterThan(preflopPercentile(cards("Kd 7c")));
    expect(preflopPercentile(cards("7c 2d"))).toBeLessThan(0.05);
  });
});

describe("skills seen in bot-only play", () => {
  // 36 bots with random skills at six tables. For each skill, the bots with more
  // of it should show more of its stat: a rank correlation near 1.
  const rng = createRng(7);
  const bots: Skills[] = [];
  const stats: ReturnType<typeof summarize>[] = [];
  for (let table = 0; table < 6; table++) {
    const players = Array.from(
      { length: 6 },
      () => Object.fromEntries(SKILL_NAMES.map((name) => [name, 5 + Math.round(rng() * 90)])) as unknown as Skills,
    );
    bots.push(...players);
    stats.push(...simulateTable(players, { hands: 2500, seed: 100 + table }).map(summarize));
  }

  const checks: [keyof Skills, keyof ReturnType<typeof summarize>][] = [
    ["handsPlayed", "vpip"],
    ["raiseVsCall", "raiseShare"],
    ["reRaise", "threeBet"],
    ["foldToReRaise", "foldToThreeBet"],
    ["steal", "steal"],
    ["blindDefense", "blindDefense"],
    ["cBet", "cBet"],
    ["foldToBets", "foldToBet"],
    ["aggression", "aggression"],
    ["bluff", "bluff"],
    ["checkRaise", "checkRaise"],
    ["showdown", "riverCall"],
    ["betSizing", "betSize"],
    ["positionAwareness", "positionGap"],
  ];
  for (const [skill, stat] of checks) {
    it(`${skill} drives ${stat}`, () => {
      // Compare with the skill as played: Accuracy pulls style toward good play.
      const played = bots.map((b) => effectiveSkills(b)[skill]);
      const correlation = rankCorrelation(played, stats.map((s) => s[stat]));
      expect(correlation).toBeGreaterThan(0.5);
    });
  }

  it("plays a realistic range of hands", () => {
    const vpips = stats.map((s) => s.vpip);
    expect(Math.min(...vpips)).toBeLessThan(0.25);
    expect(Math.max(...vpips)).toBeGreaterThan(0.4);
  });
}, 120_000);

describe("tournament skills", () => {
  it("shoves a short stack sooner with a higher shove point", () => {
    const early = firstInRate(withSkills({ shovePoint: 90 }), shoves, 15);
    const late = firstInRate(withSkills({ shovePoint: 10 }), shoves, 15);
    expect(early).toBeGreaterThan(0.1);
    expect(late).toBe(0); // 15 big blinds is above its shove point
  });

  it("tightens up on the bubble by Bubble tightness", () => {
    const bubble: TournamentInfo = { playersLeft: 46, placesPaid: 45, averageStack: 1000, nextPayJump: 0, chipsInPlay: 46000, level: 5 };
    const far: TournamentInfo = { ...bubble, playersLeft: 400 };
    const tight = withSkills({ bubbleTightness: 95, icmAwareness: 50, handsPlayed: 70 });
    const loose = withSkills({ bubbleTightness: 5, icmAwareness: 5, handsPlayed: 70 });
    const onBubble = firstInRate(tight, plays, 100, { tournament: bubble });
    expect(onBubble).toBeLessThan(firstInRate(tight, plays, 100, { tournament: far }) * 0.75);
    expect(firstInRate(loose, plays, 100, { tournament: bubble })).toBeGreaterThan(onBubble * 1.3);
  });

  it("plays tighter when the buy-in matters more", () => {
    expect(firstInRate(withSkills({ bankrollShare: 95 }), plays)).toBeLessThan(
      firstInRate(withSkills({ bankrollShare: 5 }), plays) * 0.85,
    );
  });

  it("re-enters by Rebuy probability", () => {
    const rng = createRng(3);
    const share = (rebuy: number) => {
      let yes = 0;
      for (let i = 0; i < 2000; i++) if (wantsRebuy(withSkills({ rebuy }), rng)) yes++;
      return yes / 2000;
    };
    expect(share(0)).toBe(0);
    expect(share(100)).toBe(1);
    expect(share(30)).toBeGreaterThan(0.25);
    expect(share(30)).toBeLessThan(0.35);
  });
});

describe("mental and skill group", () => {
  it("tilts after a big loss by the Tilt skill, and calms down over time", () => {
    const hothead = withSkills({ tilt: 90 });
    const steady = withSkills({ tilt: 10 });
    const angry = updateMemory(CALM, hothead, -800, 1000);
    expect(angry.tilt).toBeGreaterThan(0.7);
    expect(updateMemory(CALM, steady, -800, 1000).tilt).toBeLessThan(0.15);
    expect(updateMemory(CALM, hothead, -100, 1000).tilt).toBe(0); // a small loss is fine
    let later = angry;
    for (let i = 0; i < 6; i++) later = updateMemory(later, hothead, 0, 1000);
    expect(later.tilt).toBeLessThan(0.1);

    // On tilt it plays more hands.
    expect(effectiveSkills(hothead, angry).handsPlayed).toBeGreaterThan(effectiveSkills(hothead).handsPlayed + 20);
    expect(firstInRate(hothead, plays, 100, { memory: angry })).toBeGreaterThan(firstInRate(hothead, plays) * 1.3);
  });

  it("wins more with higher Accuracy", () => {
    // Same style, different accuracy, heads-up for many hands. One 2,500-hand
    // match swings by about 2,500 chips either way, so add up six.
    const sharp = withSkills({ accuracy: 95 });
    const sloppy = withSkills({ accuracy: 5 });
    let total = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const [a, b] = simulateTable([sharp, sloppy], { hands: 2500, seed, equityTrials: 30 });
      expect(a!.net).toBe(-b!.net);
      total += a!.net;
    }
    expect(total).toBeGreaterThan(0);
  }, 180_000);

  it("bluffs more into players who fold a lot, by Adaptability", () => {
    // A flop checked to the bot heads-up, holding nothing.
    const base = dealHand({ stacks: [1000, 1000], button: 0, smallBlind: 5, bigBlind: 10, seed: 1 });
    const flop: Hand = {
      ...base,
      holeCards: [cards("4c 5d"), cards("Ks Kh")],
      board: cards("Ah Jd 9s"),
      betting: { ...base.betting, street: "flop", currentBet: 0, toAct: 1, players: base.betting.players.map((p) => ({ ...p, committed: 0, actedAtBet: null })) },
    };
    // Seat 0 checks first postflop heads-up; build the spot for seat 0 instead.
    const spot: Hand = { ...flop, holeCards: [cards("4c 5d"), cards("Ks Kh")], betting: { ...flop.betting, toAct: 0 } };
    const legal = legalActions(spot.betting)!;
    const folder: OpponentRead = { looseness: 0.3, aggression: 0.3, foldsToBets: 0.9, handsSeen: 100, showdownsSeen: 5 };
    const reads = [undefined, folder];
    const bluffRate = (adaptability: number) => {
      const rng = createRng(9);
      let bets = 0;
      for (let i = 0; i < 2000; i++) {
        const action = chooseSkilledAction(botView(spot, 0), legal, withSkills({ adaptability, bluff: 60, cBet: 0 }), rng, { reads, equityTrials: 20 });
        if (action.type === "raise") bets++;
      }
      return bets / 2000;
    };
    expect(bluffRate(95)).toBeGreaterThan(bluffRate(5) * 1.3);
  });
});

describe("ICM with real payouts", () => {
  // Four left, three paid (5.5 / 2 / 1). A big stack shoves; a medium stack must decide,
  // with a 300-chip stack in the small blind about to bust. Calling and losing finishes 4th for nothing.
  const callRate = (icmAwareness: number, payouts?: number[]) => {
    const rng = createRng(21);
    let calls = 0;
    const deals = 1500;
    for (let i = 0; i < deals; i++) {
      let hand = dealHand({ stacks: [2000, 300, 3700, 3000], button: 0, smallBlind: 50, bigBlind: 100, ante: 100, anteType: "bigBlind", seed: i + 1 });
      // Seat 3 acts first and moves all-in; then it is seat 0's decision.
      const shove = legalActions(hand.betting)!;
      hand = actInHand(hand, { type: "raise", to: shove.maxRaiseTo });
      const legal = legalActions(hand.betting)!;
      expect(legal.seat).toBe(0);
      const tournament: TournamentInfo = { playersLeft: 4, placesPaid: 3, averageStack: 2250, nextPayJump: 1, chipsInPlay: 9000, level: 6, payouts };
      const action = chooseSkilledAction(botView(hand, legal.seat), legal, withSkills({ icmAwareness, bubbleTightness: 50 }), rng, { tournament });
      if (action.type !== "fold") calls++;
    }
    return calls / deals;
  };
  it("calls a bubble shove far less when it understands ICM", () => {
    const aware = callRate(95, [5.5, 2, 1]);
    const unaware = callRate(5, [5.5, 2, 1]);
    expect(aware).toBeLessThan(unaware * 0.75);
  });
});

describe("a 5-bet shove", () => {
  // A real hand: UTG+1 opens, UTG+3 3-bets, the button calls, UTG+1 4-bets and UTG+3
  // shoves 69 BB. The button called off with A-J on the bubble (93 left, 92 paid) and busted.
  const spot = (hole: string): Hand => {
    let hand: Hand = dealHand({ stacks: [8000, 12000, 8000, 7000, 8000, 8000, 9000, 8000, 8000], button: 6, smallBlind: 50, bigBlind: 100, ante: 100, anteType: "bigBlind", seed: 1 });
    const script = [{ type: "fold" }, { type: "raise", to: 290 }, { type: "fold" }, { type: "raise", to: 900 }, { type: "fold" }, { type: "fold" }, { type: "call" }, { type: "fold" }, { type: "fold" }, { type: "raise", to: 3570 }] as const;
    for (const action of script) hand = actInHand(hand, action);
    hand = actInHand(hand, { type: "raise", to: legalActions(hand.betting)!.maxRaiseTo });
    return { ...hand, holeCards: hand.holeCards.map((h, i) => (i === 6 ? cards(hole) : h)) };
  };
  const callRate = (hole: string, playersLeft: number) => {
    const hand = spot(hole);
    const legal = legalActions(hand.betting)!;
    expect(legal.seat).toBe(6);
    const tournament: TournamentInfo = { playersLeft, placesPaid: 92, averageStack: 8000, nextPayJump: 0, chipsInPlay: 8000 * playersLeft, level: 12 };
    const rng = createRng(3);
    let calls = 0;
    for (let i = 0; i < 200; i++) {
      const skills = Object.fromEntries(SKILL_NAMES.map((name) => [name, Math.round(5 + rng() * 90)])) as unknown as Skills;
      if (chooseSkilledAction(botView(hand, 6), legal, skills, rng, { tournament }).type !== "fold") calls++;
    }
    return calls / 200;
  };
  it("folds A-J almost always, never on the bubble; calls queens far from the money", () => {
    expect(callRate("Ad Jc", 93)).toBeLessThan(0.02);
    expect(callRate("Ad Jc", 500)).toBeLessThan(0.1);
    expect(callRate("Qd Qc", 500)).toBeGreaterThan(0.9);
    expect(callRate("Qd Qc", 93)).toBeLessThan(callRate("Qd Qc", 500));
  });
});

describe("re-entry decisions", () => {
  const at = (skills: Partial<Skills>, buyInDollars: number, freshBigBlinds = 50, entriesUsed = 1) =>
    reEntryChance(withSkills(skills), { buyInDollars, freshBigBlinds, entriesUsed });

  it("a median player is comfortable at $1,500; richer players at far more, poorer at far less", () => {
    expect(comfortableBuyIn(44)).toBeCloseTo(1500);
    expect(comfortableBuyIn(28)).toBeCloseTo(15_000);
    expect(comfortableBuyIn(60)).toBeCloseTo(150);
  });

  it("is less likely the more the buy-in hurts, the shallower a fresh stack, and the more bullets fired", () => {
    const keen = { rebuy: 80, bankrollShare: 30 };
    expect(at(keen, 400)).toBeGreaterThan(at(keen, 1500));
    expect(at(keen, 1500)).toBeGreaterThan(at(keen, 25_000));
    expect(at(keen, 1500, 50)).toBeGreaterThan(at(keen, 1500, 8));
    expect(at(keen, 1500, 100)).toBe(at(keen, 1500, 40));
    expect(at(keen, 1500, 50, 2)).toBeCloseTo(at(keen, 1500, 50, 1) * 0.85);
    // Temperament matters at any price.
    expect(at({ rebuy: 90, bankrollShare: 40 }, 10_000)).toBeGreaterThan(at({ rebuy: 10, bankrollShare: 40 }, 10_000) * 1.5);
    // Rich and keen: nearly always; poor and reluctant at a big buy-in: almost never.
    expect(at({ rebuy: 95, bankrollShare: 5 }, 1500)).toBeGreaterThan(0.85);
    expect(at({ rebuy: 10, bankrollShare: 80 }, 10_000)).toBeLessThan(0.02);
  });
});

describe("gambling as re-entry closes", () => {
  const info = (reEntryLeftMs: number | undefined, reEntryChance = 0.9) => ({ playersLeft: 20, placesPaid: 4, averageStack: 1000, nextPayJump: 0, chipsInPlay: 20000, level: 2, reEntryLeftMs, reEntryChance });
  it("only in the last 20 minutes, growing to the close, in proportion to how likely the player is to buy in again", () => {
    const skills = withSkills({});
    expect(gambleFactor(skills, info(undefined))).toBe(0);
    expect(gambleFactor(skills, info(GAMBLE_WINDOW_MS + 1))).toBe(0);
    const half = gambleFactor(skills, info(GAMBLE_WINDOW_MS / 2));
    const end = gambleFactor(skills, info(0));
    expect(half).toBeGreaterThan(0);
    expect(end).toBeCloseTo(2 * half);
    expect(end).toBeGreaterThan(0.5);
    expect(gambleFactor(skills, info(0, 0.1))).toBeLessThan(0.1);
  });
  it("goes much further for a player certain to fire again, and not at all further below a 95% chance", () => {
    const skills = withSkills({});
    expect(gambleFactor(skills, info(0, 1))).toBeCloseTo(1.2);
    expect(gambleFactor(skills, info(0, 0.95))).toBeCloseTo(0.57);
    expect(gambleFactor(skills, info(0, 0.5))).toBeCloseTo(0.3);
  });
});

describe("the nuts on the river", () => {
  it("always raises in Hold'em, however deep and whatever its skills (a real 300 BB hand: the nut flush folded to a check-raise)", () => {
    // Seats: 0 small blind, 3 opens, 6 and 8 call; checked to the river, 6 bets, 0 raises.
    let hand: Hand = dealHand({ stacks: Array(9).fill(30000), button: 8, smallBlind: 50, bigBlind: 100, seed: 1 });
    const check = { type: "check" } as const;
    const script = [
      { type: "fold" }, { type: "raise", to: 290 }, { type: "fold" }, { type: "fold" },
      { type: "call" }, { type: "fold" }, { type: "call" }, { type: "call" }, { type: "fold" },
      check, check, check, check, check, check, check, check,
      check, check, { type: "raise", to: 830 }, { type: "fold" }, { type: "raise", to: 3600 }, { type: "fold" },
    ] as const;
    for (const action of script) hand = actInHand(hand, action);
    hand = { ...hand, board: cards("4h 7h Qh 2d 9h"), holeCards: hand.holeCards.map((h, i) => (i === 6 ? cards("Qc Ah") : i === 0 ? cards("4s Th") : h)) };
    const legal = legalActions(hand.betting)!;
    expect(legal.seat).toBe(6);
    const rng = createRng(9);
    let raises = 0;
    for (let i = 0; i < 400; i++) {
      const skills = Object.fromEntries(SKILL_NAMES.map((name) => [name, Math.round(5 + rng() * 90)])) as unknown as Skills;
      const action = chooseSkilledAction(botView(hand, 6), legal, skills, rng, {});
      if (action.type === "raise" && action.to > legal.minRaiseTo - 1) raises++;
    }
    expect(raises).toBe(400);
  });

  it("never folds a full house that is the nuts (a real hand: A-K on A-K-K-Q-A folded to a river bet)", () => {
    // Seats: 0 small blind, 1 big blind, 2 UTG ... 7 button. UTG+1 opens, UTG+2, the button and the big blind call;
    // UTG+2 bets the flop and the turn, the button calls; UTG+2 checks the river and the button bets.
    let hand: Hand = dealHand({ stacks: Array(8).fill(10000), button: 7, smallBlind: 50, bigBlind: 100, ante: 100, anteType: "bigBlind", seed: 1 });
    const script = [
      { type: "fold" }, { type: "raise", to: 290 }, { type: "call" }, { type: "fold" }, { type: "fold" }, { type: "call" }, { type: "fold" }, { type: "call" },
      { type: "check" }, { type: "check" }, { type: "raise", to: 820 }, { type: "call" }, { type: "fold" }, { type: "fold" },
      { type: "raise", to: 1840 }, { type: "call" },
      { type: "check" }, { type: "raise", to: 5250 },
    ] as const;
    for (const action of script) hand = actInHand(hand, action);
    hand = { ...hand, board: cards("Ac Kc Kd Qs Ah"), holeCards: hand.holeCards.map((h, i) => (i === 4 ? cards("Ad Ks") : i === 7 ? cards("Kh 7h") : h)) };
    const legal = legalActions(hand.betting)!;
    expect(legal.seat).toBe(4);
    const rng = createRng(11);
    for (let i = 0; i < 300; i++) {
      const skills = Object.fromEntries(SKILL_NAMES.map((name) => [name, Math.round(5 + rng() * 90)])) as unknown as Skills;
      expect(chooseSkilledAction(botView(hand, 4), legal, skills, rng, {}).type).toBe("raise");
    }
  });

  it("never folds for a tiny price (a real hand: A-8 folded to a 4 BB all-in raise over its own 76 BB river bet)", () => {
    // Heads-up, called down to the river. Seat 0 (A-8, top pair) bets big; seat 1 raises all-in for a little more.
    let hand: Hand = dealHand({ stacks: [30000, 10500], button: 0, smallBlind: 50, bigBlind: 100, seed: 5 });
    while (hand.betting.street !== "river") {
      const legal = legalActions(hand.betting)!;
      hand = actInHand(hand, legal.callAmount > 0 ? { type: "call" } : { type: "check" });
    }
    if (hand.betting.toAct === 1) hand = actInHand(hand, { type: "check" });
    hand = actInHand(hand, { type: "raise", to: 10000 });
    hand = actInHand(hand, { type: "raise", to: 10400 });
    hand = { ...hand, board: cards("9d Ah 5d 4h Js"), holeCards: [cards("As 8c"), cards("Ac Qd")] };
    const legal = legalActions(hand.betting)!;
    expect(legal.seat).toBe(0);
    expect(legal.callAmount).toBe(400);
    const rng = createRng(8);
    for (let i = 0; i < 300; i++) {
      const skills = Object.fromEntries(SKILL_NAMES.map((name) => [name, Math.round(5 + rng() * 90)])) as unknown as Skills;
      expect(chooseSkilledAction(botView(hand, 0), legal, skills, rng, {}).type).toBe("call");
    }
  });

  it("always raises in Pot-Limit Omaha, and calls in Omaha Hi-Lo, where the best high can be quartered", () => {
    // Heads-up, checked to the river; the first to act there bets and the nut flush faces it.
    const riverSpot = (game: "omaha" | "omaha8") => {
      let hand: Hand = dealHand({ stacks: [20000, 20000], button: 0, smallBlind: 50, bigBlind: 100, seed: 3, game, potLimit: true });
      while (hand.betting.street !== "river") {
        const legal = legalActions(hand.betting)!;
        hand = actInHand(hand, legal.callAmount > 0 ? { type: "call" } : { type: "check" });
      }
      const bettor = hand.betting.toAct!;
      hand = actInHand(hand, { type: "raise", to: 150 });
      const hero = hand.betting.toAct!;
      const holeCards = hand.holeCards.map((h, i) => (i === hero ? cards("Ah Kh 3c 3d") : i === bettor ? cards("Th 8h Jc Js") : h));
      return { hand: { ...hand, board: cards("4h 7h Qh 2d 9h"), holeCards }, hero };
    };
    const actions = (game: "omaha" | "omaha8") => {
      const { hand, hero } = riverSpot(game);
      const legal = legalActions(hand.betting)!;
      const rng = createRng(4);
      const seen = new Set<string>();
      for (let i = 0; i < 200; i++) {
        const skills = Object.fromEntries(SKILL_NAMES.map((name) => [name, Math.round(5 + rng() * 90)])) as unknown as Skills;
        seen.add(chooseSkilledAction(botView(hand, hero), legal, skills, rng, {}).type);
      }
      return [...seen];
    };
    expect(actions("omaha")).toEqual(["raise"]);
    expect(actions("omaha8")).toEqual(["call"]);
  });
});

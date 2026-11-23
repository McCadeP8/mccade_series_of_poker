import { describe, expect, it } from "vitest";
import { legalActions } from "../engine/betting";
import { cardFromString, createDeck, type Card } from "../engine/cards";
import { actInHand, dealHand, finishHand, isHandOver, type Hand, type HandConfig } from "../engine/hand";
import { buildHandLog } from "../engine/handLog";
import { estimateEquity, findDraws, preflopStrength, strengthNow } from "../engine/handStrength";
import { createRng } from "../engine/rng";
import { chooseRandomAction } from "./randomBot";
import { BOT_INPUT_COLUMNS, botView, buildBotInput, type BotInput } from "./botInput";

const cards = (text: string): Card[] => text.split(" ").map(cardFromString);

function randomConfig(seed: number): HandConfig {
  const rng = createRng(seed * 7 + 3);
  const count = 2 + Math.floor(rng() * 8);
  return {
    stacks: Array.from({ length: count }, () => 200 + Math.floor(rng() * 3000)),
    button: Math.floor(rng() * count),
    smallBlind: 10,
    bigBlind: 20,
    ante: 20,
    anteType: "bigBlind",
    seed,
  };
}

/** Plays a random hand, building the input before every action. */
function playWithInputs(seed: number, equityTrials = 0) {
  const rng = createRng(seed);
  let hand = dealHand(randomConfig(seed));
  const inputs: { seat: number; input: BotInput; hand: Hand }[] = [];
  while (!isHandOver(hand)) {
    const seat = hand.betting.toAct!;
    inputs.push({ seat, hand, input: buildBotInput(botView(hand, seat), { equityTrials }) });
    hand = actInHand(hand, chooseRandomAction(legalActions(hand.betting)!, rng));
  }
  return { hand, inputs };
}

describe("hand strength", () => {
  it("orders preflop hands sensibly", () => {
    expect(preflopStrength(cards("As Ah"))).toBe(1);
    expect(preflopStrength(cards("7c 2d"))).toBe(0);
    expect(preflopStrength(cards("Ks Qs"))).toBeGreaterThan(preflopStrength(cards("Kd 7c")));
  });

  it("ranks made hands by category", () => {
    const board = cards("2c 7d 9h");
    expect(strengthNow(cards("9s 9d"), board)).toBeGreaterThan(strengthNow(cards("As 9c"), board));
    expect(strengthNow(cards("As 9c"), board)).toBeGreaterThan(strengthNow(cards("As Kc"), board));
  });

  it("finds draws and outs", () => {
    const flush = findDraws(cards("As Ks"), cards("2s 7s Td"));
    expect(flush.flushDraw).toBe(true);
    const openEnded = findDraws(cards("8c 9d"), cards("Ts Jh 2c"));
    expect(openEnded.straightDraw).toBe(2);
    const gutshot = findDraws(cards("8c 9d"), cards("Js Qh 2c"));
    expect(gutshot.straightDraw).toBe(1);
    expect(findDraws(cards("8c 9d"), cards("Js Qh 2c 3d 4h")).outs).toBe(0);
  });

  it("estimates equity close to known values", () => {
    const aces = estimateEquity(cards("As Ah"), [], 1, 4000, createRng(1));
    expect(aces).toBeGreaterThan(0.82);
    expect(aces).toBeLessThan(0.88);
    expect(estimateEquity(cards("As Ah"), cards("Ad Ac Kh Kd 2s"), 1, 200, createRng(1))).toBeGreaterThan(0.99);
  });
});

describe("buildBotInput", () => {
  it("has a fixed set of about 190 columns", () => {
    expect(BOT_INPUT_COLUMNS.length).toBeGreaterThanOrEqual(185);
    expect(BOT_INPUT_COLUMNS.length).toBeLessThanOrEqual(200);
    for (let seed = 1; seed <= 30; seed++) {
      for (const { input } of playWithInputs(seed).inputs) {
        expect(Object.keys(input)).toEqual(BOT_INPUT_COLUMNS);
        for (const value of Object.values(input)) expect(Number.isFinite(value)).toBe(true);
      }
    }
  });

  it("matches the hand log at every decision", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const { hand, inputs } = playWithInputs(seed);
      const log = buildHandLog(hand, finishHand(hand), { handId: `h${seed}` });
      expect(log.actions.length).toBe(inputs.length);
      log.actions.forEach((row, i) => {
        const { seat, input } = inputs[i]!;
        expect(row.seat).toBe(seat);
        expect(input.toCall).toBe(row.toCall);
        expect(input.pot).toBe(row.potBefore);
        expect(input.potOdds).toBe(row.potOdds);
        expect(input.stack).toBe(row.stackBefore);
        expect(input.strengthNow).toBe(row.handStrength);
        expect(input.street).toBe(["preflop", "flop", "turn", "river"].indexOf(row.street));
        expect(input.playersDealt).toBe(log.hand.playerCount);
        expect(input.bigBlind).toBe(log.hand.bigBlind);
        const holes = log.players[seat]!.holeCards.split(" ").map(cardFromString);
        expect([input.card1Rank, input.card2Rank]).toEqual(holes.map((c) => c.rank));
        // Board cards in the input are a prefix of the logged board.
        const board = log.hand.board ? log.hand.board.split(" ").map(cardFromString) : [];
        for (let b = 0; b < input.boardCards!; b++) expect(input[`board${b + 1}Rank`]).toBe(board[b]!.rank);
      });
    }
  });

  it("never changes when hidden cards change", () => {
    // Swap every opponent's hole cards and the rest of the deck for other unseen
    // cards: what the bot sees, and so its input, must be identical.
    for (let seed = 1; seed <= 100; seed++) {
      const { inputs } = playWithInputs(seed, 50);
      for (const { seat, hand, input } of inputs) {
        const visible = new Set([...hand.holeCards[seat]!, ...hand.board].map((c) => c.rank + c.suit));
        const unseen = createDeck().filter((c) => !visible.has(c.rank + c.suit));
        const shuffled = unseen.sort(() => 0).reverse();
        let k = 0;
        const holeCards = hand.holeCards.map((h, s) => (s === seat ? h : [shuffled[k++]!, shuffled[k++]!]));
        const altered: Hand = { ...hand, holeCards, deck: shuffled.slice(k), config: { ...hand.config, seed: hand.config.seed + 999 } };
        expect(buildBotInput(botView(altered, seat), { equityTrials: 50 })).toEqual(input);
      }
    }
  });

  it("shows no other player's cards in the view", () => {
    const hand = dealHand(randomConfig(5));
    const view = botView(hand, 0);
    const text = JSON.stringify(view);
    for (let s = 1; s < hand.holeCards.length; s++) {
      for (const card of hand.holeCards[s]!) expect(text).not.toContain(JSON.stringify(card));
    }
    expect(text).not.toContain('"seed"');
    expect(text).not.toContain('"deck"');
  });

  it("places opponents clockwise from the bot and pads short tables", () => {
    const hand = dealHand({ stacks: [100, 200, 300], button: 0, smallBlind: 1, bigBlind: 2, seed: 1 });
    const input = buildBotInput(botView(hand, 0), { equityTrials: 0 });
    expect(input.opp1Present).toBe(1);
    expect(input.opp1Stack).toBe(199); // small blind posted
    expect(input.opp2Stack).toBe(298); // big blind posted
    expect(input.opp3Present).toBe(0);
    expect(input.opp8Stack).toBe(0);
    expect(input.preflopLastAggressor).toBe(-1);
  });
});

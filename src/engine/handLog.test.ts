import { describe, expect, it } from "vitest";
import { chooseRandomAction } from "../bots/randomBot";
import { legalActions, type Action } from "./betting";
import { cardToString } from "./cards";
import { actInHand, dealHand, finishHand, isHandOver, type Hand, type HandConfig } from "./hand";
import { buildHandLog, combineLogs, positionNames, replayHand, toCsv, type HandLog } from "./handLog";
import { createRng } from "./rng";

const config = (extra: Partial<HandConfig> = {}): HandConfig => ({
  stacks: [1000, 1000, 1000],
  button: 0,
  smallBlind: 50,
  bigBlind: 100,
  seed: 1,
  ...extra,
});

const fold: Action = { type: "fold" };
const check: Action = { type: "check" };
const call: Action = { type: "call" };
const raise = (to: number): Action => ({ type: "raise", to });
const play = (hand: Hand, ...actions: Action[]) => actions.reduce(actInHand, hand);
const logOf = (hand: Hand, handId = "h1") => buildHandLog(hand, finishHand(hand), { handId });

describe("positionNames", () => {
  it("names seats by where they sit from the button", () => {
    expect(positionNames(2, 0)).toEqual(["BTN/SB", "BB"]);
    expect(positionNames(3, 0)).toEqual(["BTN", "SB", "BB"]);
    expect(positionNames(6, 0)).toEqual(["BTN", "SB", "BB", "UTG", "HJ", "CO"]);
    expect(positionNames(9, 0)).toEqual(["BTN", "SB", "BB", "UTG", "UTG+1", "UTG+2", "UTG+3", "HJ", "CO"]);
    expect(positionNames(6, 4)).toEqual(["BB", "UTG", "HJ", "CO", "BTN", "SB"]);
  });
});

describe("buildHandLog", () => {
  // Seat 0 raises to 300, seat 1 folds, seat 2 calls; flop checked through; seat 2 bets the
  // turn and is called; river checked through.
  const hand = play(
    dealHand(config({ ante: 100, anteType: "bigBlind" })),
    raise(300), fold, call,
    check, check,
    raise(200), call,
    check, check,
  );
  const log = logOf(hand);

  it("writes one hand row with the setup and outcome", () => {
    expect(log.hand).toMatchObject({
      handId: "h1",
      variant: "NLHE",
      seed: 1,
      playerCount: 3,
      buttonSeat: 0,
      smallBlind: 50,
      bigBlind: 100,
      ante: 100,
      anteType: "bigBlind",
      street: "river",
      ending: "showdown",
      totalPot: 1150,
      actionCount: 9,
    });
    expect(log.hand.board).toBe(hand.board.map(cardToString).join(" "));
    expect(log.hand.board.split(" ")).toHaveLength(5);
  });

  it("writes one row per player with cards, chips and result", () => {
    expect(log.players).toHaveLength(3);
    expect(log.players.map((p) => p.position)).toEqual(["BTN", "SB", "BB"]);
    expect(log.players.map((p) => p.committed)).toEqual([500, 50, 500]);
    expect(log.players[1]).toMatchObject({
      foldedOn: "preflop",
      wentToShowdown: false,
      won: 0,
      net: -50,
      handDescription: null,
      startingStackBb: 10,
    });
    expect(log.players[0]!.wentToShowdown).toBe(true);
    expect(log.players[0]!.handDescription).toBeTypeOf("string");
    expect(log.players.every((p) => p.holeCards.split(" ").length === 2)).toBe(true);
    // Chips are only moved between players.
    expect(log.players.reduce((sum, p) => sum + p.net, 0)).toBe(0);
    expect(log.players.filter((p) => p.wonAPot).length).toBeGreaterThan(0);
  });

  it("writes one row per action with the pot and stack around it", () => {
    expect(log.actions.map((a) => `${a.street} ${a.position} ${a.action}`)).toEqual([
      "preflop BTN raise",
      "preflop SB fold",
      "preflop BB call",
      "flop BB check",
      "flop BTN check",
      "turn BB bet",
      "turn BTN call",
      "river BB check",
      "river BTN check",
    ]);
    expect(log.actions[0]).toMatchObject({
      actionIndex: 0,
      amount: 300,
      to: 300,
      toCall: 100,
      potOdds: 0.2857, // 100 to call into 250
      potBefore: 250,
      potAfter: 550,
      stackBefore: 1000,
      stackAfter: 700,
      playersInHand: 3,
    });
    // The big blind posted 100 and an ante of 100, so it calls 200 more from 800.
    expect(log.actions[2]).toMatchObject({ amount: 200, toCall: 200, stackBefore: 800, stackAfter: 600, potAfter: 750 });
    // Turn bet of 200 into 750 with 600 behind: 400 left against a 950 pot.
    expect(log.actions[5]).toMatchObject({ action: "bet", potBefore: 750, potAfter: 950, sprAfter: 0.42 });
    expect(log.actions.at(-1)!.potAfter).toBe(log.hand.totalPot);
  });

  it("records a hand that ends without a showdown", () => {
    const walk = logOf(play(dealHand(config()), fold, fold));
    expect(walk.hand).toMatchObject({ ending: "uncontested", board: "", street: "preflop", anteType: "none", ante: 0 });
    expect(walk.players.map((p) => p.net)).toEqual([0, -50, 50]);
    expect(walk.players.every((p) => !p.wentToShowdown && p.handDescription === null)).toBe(true);
  });

  it("saves the full board a hand would have had, even when it ended early", () => {
    const walk = logOf(play(dealHand(config()), fold, fold));
    // The same deal checked down to the river shows the board the walk never dealt.
    const checkedDown = play(dealHand(config()), call, call, check, check, check, check, check, check, check, check, check, check);
    expect(isHandOver(checkedDown)).toBe(true);
    expect(walk.hand.fullBoard).toBe(checkedDown.board.map(cardToString).join(" "));
    expect(walk.hand.fullBoard.split(" ")).toHaveLength(5);
    expect(logOf(checkedDown).hand.fullBoard).toBe(logOf(checkedDown).hand.board);
  });

  it("uses the names and seats it is given", () => {
    const named = buildHandLog(hand, finishHand(hand), {
      handId: "g7-3",
      gameId: "g7",
      handNumber: 3,
      level: 2,
      playersLeft: 5,
      players: [
        { name: "You", tableSeat: 0, isHero: true },
        { name: "Bot 2", tableSeat: 2, isHero: false },
        { name: "Bot 5", tableSeat: 5, isHero: false, place: 4 },
      ],
    });
    expect(named.hand).toMatchObject({ gameId: "g7", handNumber: 3, level: 2, playersLeft: 5 });
    expect(named.players.map((p) => p.name)).toEqual(["You", "Bot 2", "Bot 5"]);
    expect(named.players.map((p) => p.tableSeat)).toEqual([0, 2, 5]);
    expect(named.players[2]!.place).toBe(4);
    expect(named.players[0]!.isHero).toBe(true);
  });
});

describe("replayHand", () => {
  it("gives the same hand back from a log that has been saved and loaded", () => {
    const rng = createRng(909);
    const pick = (max: number) => Math.floor(rng() * max);

    for (let number = 0; number < 2000; number++) {
      const playerCount = 2 + pick(8);
      let hand = dealHand(
        config({
          stacks: Array.from({ length: playerCount }, () => 100 + pick(8000)),
          button: pick(playerCount),
          seed: 5000 + number,
          ante: [0, 100, 10][pick(3)]!,
          anteType: (["none", "bigBlind", "each"] as const)[pick(3)]!,
          anteFirst: pick(2) === 0,
        }),
      );
      while (!isHandOver(hand)) {
        hand = actInHand(hand, chooseRandomAction(legalActions(hand.betting)!, rng));
      }
      const original = logOf(hand, `h${number}`);

      // Through JSON and back, as it would be from a file.
      const loaded = JSON.parse(JSON.stringify(original)) as HandLog;
      const replayed = replayHand(loaded);

      expect(replayed.hand.board).toEqual(hand.board);
      expect(replayed.hand.holeCards).toEqual(hand.holeCards);
      expect(replayed.result.finalStacks).toEqual(finishHand(hand).finalStacks);
      expect(buildHandLog(replayed.hand, replayed.result, { handId: `h${number}` })).toEqual(original);
    }
  }, 60_000);

  it("rejects a log whose actions do not fit the hand", () => {
    const log = logOf(play(dealHand(config()), raise(300), fold, fold));
    const wrongSeat = { ...log, actions: log.actions.map((a, i) => (i === 0 ? { ...a, seat: 1 } : a)) };
    expect(() => replayHand(wrongSeat)).toThrow();
    const cutShort = { ...log, actions: log.actions.slice(0, 1) };
    expect(() => replayHand(cutShort)).toThrow();
    const illegal = { ...log, actions: log.actions.map((a, i) => (i === 0 ? { ...a, to: 5000 } : a)) };
    expect(() => replayHand(illegal)).toThrow();
  });
});

describe("export", () => {
  const first = logOf(play(dealHand(config()), raise(300), fold, fold), "a");
  const second = logOf(play(dealHand(config({ seed: 2 })), fold, fold), "b");

  it("stacks many hands into the three tables", () => {
    const tables = combineLogs([first, second]);
    expect(tables.hands.map((h) => h.handId)).toEqual(["a", "b"]);
    expect(tables.players).toHaveLength(6);
    expect(tables.actions).toHaveLength(5);
  });

  it("writes CSV with a header, empty cells for null, and quoted commas", () => {
    const csv = toCsv(combineLogs([first]).players);
    const lines = csv.trimEnd().split("\n");
    expect(lines).toHaveLength(4);
    expect(lines[0]!.startsWith("handId,seat,tableSeat,name,isHero,position,startingStack")).toBe(true);
    expect(lines[1]!.split(",")).toHaveLength(lines[0]!.split(",").length);
    expect(lines[1]!.endsWith(",")).toBe(true); // place is null
    expect(toCsv([{ note: 'said "hi", twice', n: 1 }])).toBe('note,n\n"said ""hi"", twice",1\n');
    expect(toCsv([])).toBe("");
  });
});

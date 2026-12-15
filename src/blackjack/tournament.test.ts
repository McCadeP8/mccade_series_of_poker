import { describe, expect, it } from "vitest";
import { createRng } from "../engine/rng";
import {
  ADVANCE,
  afterHand,
  betView,
  BJT_ROUNDS,
  botBets,
  chooseBet,
  dealHand,
  FINAL_PRIZE,
  finishTable,
  HANDS,
  isOver,
  LOSER_PRIZE,
  losersIn,
  newTable,
  PAID,
  playHandAuto,
  PRIZE_POOL,
  resultOf,
  seatTables,
  standings,
  whoGoesOn,
  botStep,
  isSecret,
  settleTable,
  tableTies,
  tiebreakAfter,
  tiebreakTables,
  type BjtStyle,
  type Entrant,
  type TableResult,
} from "./tournament";

/** A field of computer players, all steady (field number 0, you, has no style). */
const field = (n: number): Entrant[] =>
  Array.from({ length: n + 1 }, (_, i) => ({ name: `P${i}`, country: "United States", colors: { main: "#000", accent: "#fff" }, style: i === 0 ? null : { ...steady, base: 0.05 + (i % 7) * 0.1 }, poolId: i }));

const steady: BjtStyle = { label: "Steady", base: 0.2, swing: 0.4, chase: 0.3, press: 0.2, awareness: 0.6, mistakes: 0.15, quirk: "none" };
const styles = (n = 7) => Array.from({ length: n }, (_, i): BjtStyle => ({ ...steady, base: 0.05 + i * 0.12, quirk: (["none", "neverBust", "dealer", "insurance", "timid", "none", "none"] as const)[i]! }));

describe("the structure", () => {
  it("fills every round's tables with the top three and the wildcards", () => {
    for (const r of BJT_ROUNDS.slice(0, -1)) expect(r.tables * ADVANCE + r.wildcards).toBe(BJT_ROUNDS[r.round]!.players);
    for (const r of BJT_ROUNDS) expect(r.tables * 7).toBe(r.players);
  });

  it("pays from round 3 on, a million dollars in all", () => {
    expect(PAID).toBe(1862);
    expect(PRIZE_POOL).toBe(1_000_000);
    expect(LOSER_PRIZE.slice(2).every((p, i, a) => i === 0 || p > a[i - 1]!)).toBe(true);
    expect(FINAL_PRIZE[6]).toBeGreaterThan(LOSER_PRIZE[8]);
    expect(losersIn(3)).toBe(1064);
  });
});

describe("a table", () => {
  it("moves the button a seat a hand: four turns first each in the first 28", () => {
    let t = newTable(1, [0, 1, 2, 3, 4, 5, 6], 3);
    // Everyone bets the minimum and nobody can go out in 28 hands of 10 from 1,000.
    const firsts = new Array(7).fill(0);
    for (let h = 1; h <= 28; h++) {
      firsts[t.button]++;
      let r = dealHand(t, t.ids.map(() => 10));
      const rng = createRng(h);
      while (r.phase !== "done") r = botStep(t, r, steady, rng);
      t = afterHand(t, r);
    }
    expect(firsts).toEqual([4, 4, 4, 4, 4, 4, 4]);
    expect(t.hand).toBe(29);
  });

  it("plays out 29 hands (or to the last three) and ranks everyone", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const t = finishTable(newTable(2, [10, 11, 12, 13, 14, 15, 16], seed), styles(), createRng(seed));
      expect(isOver(t)).toBe(true);
      const res = resultOf(t);
      expect([...res.ranking].sort((a, b) => a - b)).toEqual([10, 11, 12, 13, 14, 15, 16]);
      // Chips at the end only go down the ranking, and the top three still have chips.
      for (let i = 1; i < res.chips.length; i++) expect(res.chips[i]!).toBeLessThanOrEqual(res.chips[i - 1]!);
      // (Several can go out on the same hand, so fewer than three may have chips at the end.)
      if (t.hand <= HANDS) expect(t.outOn.filter((o) => o === 0).length).toBeLessThanOrEqual(3);
    }
  });

  it("ranks those out by when they went out", () => {
    const t = { ...newTable(1, [0, 1, 2, 3, 4, 5, 6], 1), chips: [500, 0, 0, 900, 0, 1200, 0], outOn: [0, 5, 9, 0, 9, 0, 2], outChips: [0, 40, 100, 0, 300, 0, 10] };
    expect(standings(t)).toEqual([5, 3, 0, 4, 2, 1, 6]);
  });
});

describe("bets", () => {
  it("are multiples of the minimum, up to all the chips (no max)", () => {
    const rng = createRng(9);
    for (let k = 0; k < 3000; k++) {
      const chips = 10 + Math.floor(rng() * 300) * 10;
      const s = styles()[k % 7]!;
      const v = { chips, min: 10, scale: 500, handsLeft: 1 + (k % 29), others: [{ chips: 1000, bet: null }, { chips: 700, bet: 50 }, { chips: 1400, bet: null }], lastNet: (k % 3) - 1, places: 3 };
      const b = chooseBet(s, v, rng);
      expect(b % 10).toBe(0);
      expect(b).toBeGreaterThanOrEqual(10);
      expect(b).toBeLessThanOrEqual(chips);
    }
  });

  it("on the last hand: behind goes all in, a safe leader bets the minimum, a close one covers", () => {
    const sharp = { ...steady, awareness: 1 };
    const rng = createRng(4);
    const others = [{ chips: 1500, bet: null }, { chips: 1300, bet: null }, { chips: 1200, bet: null }, { chips: 400, bet: null }];
    // Behind the 1,200 that's 4th: all in.
    expect(chooseBet(sharp, { chips: 1000, min: 10, scale: 500, handsLeft: 1, others, lastNet: 0, places: 3 }, rng)).toBe(1000);
    // Out of reach of 4th even if they double all they have: the minimum.
    expect(chooseBet(sharp, { chips: 4000, min: 10, scale: 500, handsLeft: 1, others, lastNet: 0, places: 3 }, rng)).toBe(10);
    // Ahead, but they'd pass by doubling up: cover 2,400 if you both win.
    expect(chooseBet(sharp, { chips: 2000, min: 10, scale: 500, handsLeft: 1, others, lastNet: 0, places: 3 }, rng)).toBe(410);
  });

  it("near the end: a leader bets near the chaser's bet, the chaser goes low against a big bet", () => {
    const sharp = { ...steady, awareness: 1 };
    const rng = createRng(4);
    // You lead 4th (1,200, who has bet 300) by 300: bet 10 more than their bet less your lead.
    const chased = [{ chips: 2000, bet: null }, { chips: 1800, bet: null }, { chips: 1200, bet: 300 }, { chips: 400, bet: null }];
    expect(chooseBet(sharp, { chips: 1500, min: 10, scale: 500, handsLeft: 3, others: chased, lastNet: 0, places: 3 }, rng)).toBe(10);
    expect(chooseBet(sharp, { chips: 1300, min: 10, scale: 500, handsLeft: 3, others: chased, lastNet: 0, places: 3 }, rng)).toBe(210);
    // You're 4th, 100 behind a 3rd who has bet 600: if they lose it, the minimum has you past.
    const leader = [{ chips: 3000, bet: null }, { chips: 2500, bet: null }, { chips: 1200, bet: 600 }, { chips: 400, bet: null }];
    expect(chooseBet(sharp, { chips: 1100, min: 10, scale: 500, handsLeft: 2, others: leader, lastNet: 0, places: 3 }, rng)).toBe(10);
    // They've bet small: bet to pass them even if they win theirs.
    const small = [{ chips: 3000, bet: null }, { chips: 2500, bet: null }, { chips: 1200, bet: 50 }, { chips: 400, bet: null }];
    expect(chooseBet(sharp, { chips: 1100, min: 10, scale: 500, handsLeft: 2, others: small, lastNet: 0, places: 3 }, rng)).toBe(160);
  });

  it("hide the others' bets on the hand in the dark", () => {
    let t = newTable(1, [0, 1, 2, 3, 4, 5, 6], 2);
    const bets = [50, 60, null, null, null, null, null];
    expect(betView(t, 3, bets).others.some((o) => o.bet === 50)).toBe(true);
    t = { ...t, hand: HANDS };
    expect(betView(t, 3, bets).others.every((o) => o.bet === null)).toBe(true);
    expect(botBets(t, styles(), createRng(1)).filter((b) => b !== null)).toHaveLength(7);
  });
});

describe("a round of the field", () => {
  it("seats everyone once and sends the right number on", () => {
    const players = Array.from({ length: 4340 }, (_, i) => i);
    const tables = seatTables(players, 2, 77);
    expect(tables).toHaveLength(620);
    expect(new Set(tables.flat()).size).toBe(4340);
    const rng = createRng(5);
    const results: TableResult[] = tables.map((ids) => {
      const order = [...ids].sort(() => rng() - 0.5);
      return { ranking: order, chips: order.map((_, i) => 3000 - i * 300 + Math.floor(rng() * 100)) };
    });
    const goes = whoGoesOn(2, results, { entrants: field(4340), round: 2, seed: 77, played: {} });
    if ("need" in goes) throw new Error("no hero here");
    const { next, wildcards } = goes;
    expect(next).toHaveLength(1862);
    expect(wildcards).toHaveLength(2);
    const fourths = results.map((r) => r.chips[3]!).sort((a, b) => b - a);
    for (const w of wildcards) {
      const r = results.find((x) => x.ranking[3] === w)!;
      expect(r.chips[3]!).toBeGreaterThanOrEqual(fourths[1]!);
    }
  });

  it("plays a hand with every quirk without trouble", () => {
    let t = newTable(10, [0, 1, 2, 3, 4, 5, 6], 8);
    const rng = createRng(8);
    for (let h = 0; h < 29 && !isOver(t); h++) t = playHandAuto(t, styles(), rng);
    expect(t.chips.every((c) => c >= 0)).toBe(true);
  });
});

describe("sudden death", () => {
  const res = (chips: number[]): TableResult => ({ ranking: chips.map((_, i) => i + 1), chips });

  it("is played only for ties across 3rd place (and any tie at the final table)", () => {
    expect(tableTies(res([3000, 2000, 1500, 1500, 900, 0, 0]), 1)).toEqual([{ start: 2, ids: [3, 4], chips: 1500, cuts: [1] }]);
    expect(tableTies(res([3000, 3000, 1500, 1200, 900, 0, 0]), 1)).toEqual([]);
    expect(tableTies(res([3000, 1500, 1500, 1500, 900, 0, 0]), 1)).toEqual([{ start: 1, ids: [2, 3, 4], chips: 1500, cuts: [2] }]);
    // Those out (0 chips) are ranked by when they went out, not by sudden death.
    expect(tableTies(res([3000, 2000, 0, 0, 0, 0, 0]), 1)).toEqual([]);
    expect(tableTies(res([9000, 9000, 4000, 4000, 4000, 100, 0]), 10)).toEqual([
      { start: 0, ids: [1, 2], chips: 9000, cuts: [1] },
      { start: 2, ids: [3, 4, 5], chips: 4000, cuts: [1, 2] },
    ]);
  });

  it("settles computer players' ties with a blind hand, the same way every time", () => {
    const ctx = { entrants: field(10), round: 3, seed: 5, played: {} };
    const a = settleTable(res([3000, 2000, 1500, 1500, 900, 0, 0]), ctx);
    const b = settleTable(res([3000, 2000, 1500, 1500, 900, 0, 0]), ctx);
    if ("need" in a || "need" in b) throw new Error("no hero here");
    expect(a.result.ranking).toEqual(b.result.ranking);
    expect(a.result.ranking.slice(0, 2)).toEqual([1, 2]);
    expect([...a.result.ranking.slice(2, 4)].sort()).toEqual([3, 4]);
    expect(a.result.ties).toEqual([a.result.ranking.slice(2, 4)]);
  });

  it("asks you to play when you're in the tie, then goes by your hand", () => {
    const ctx = { entrants: field(10), round: 1, seed: 8, played: {} };
    const tied = { ranking: [5, 6, 0, 7, 8, 9, 1], chips: [2000, 1800, 1200, 1200, 600, 0, 0] };
    const first = settleTable(tied, ctx);
    if (!("need" in first)) throw new Error("you're in this tie");
    expect([...first.need.ids].sort()).toEqual([0, 7]);
    expect(first.need.chips).toBe(1200);
    const table = tiebreakTables(first.need.ids, 1200, 1, first.need.key)[0]!;
    expect(table.tiebreak).toBe(true);
    expect(isSecret(table)).toBe(true);
    expect(betView(table, table.ids.indexOf(7), [100, 100, 100, 100, 100, 100, 100]).others.every((o) => o.bet === null)).toBe(true);
    // You won your sudden-death hand by more: through in 3rd.
    const yours = { ...table, chips: table.ids.map((id) => (id === 0 ? 1700 : id === null ? 0 : 1200)), hand: HANDS + 1 };
    expect(isOver(yours)).toBe(true);
    const after = tiebreakAfter(first.need, 1, ctx.entrants, yours);
    expect(after[0]).toBe(1700);
    const settled = settleTable(tied, { ...ctx, played: { [first.need.key]: { ...after, 7: 1200 } } });
    if ("need" in settled) throw new Error("settled now");
    expect(settled.result.ranking.slice(0, 4)).toEqual([5, 6, 0, 7]);
    // Level again: another hand.
    const again = settleTable(tied, { ...ctx, played: { [first.need.key]: { 0: 1300, 7: 1300 } } });
    expect("need" in again && again.need.key !== first.need.key).toBe(true);
  });

  it("settles a tie across the last wildcard", () => {
    const results: TableResult[] = Array.from({ length: 4 }, (_, k) => ({ ranking: [k * 7 + 1, k * 7 + 2, k * 7 + 3, k * 7 + 4, k * 7 + 5, k * 7 + 6, k * 7 + 7], chips: [5000, 4000, 3000, k === 0 ? 2500 : 2000, 1000, 0, 0] }));
    const goes = whoGoesOn(8, results, { entrants: field(40), round: 8, seed: 3, played: {} });
    if ("need" in goes) throw new Error("no hero here");
    // Two wildcards: the 2,500 for sure, then sudden death among the three on 2,000.
    expect(goes.wildcards[0]).toBe(4);
    expect([...goes.wildTie!].sort((a, b) => a - b)).toEqual([11, 18, 25]);
    expect(goes.wildcards[1]).toBe(goes.wildTie![0]);
    expect(goes.next).toHaveLength(14);
  });
});

import { describe, expect, it } from "vitest";
import { makeDemoRows } from "./demoHands";
import { netBb } from "./handRows";
import {
  actionsByStreet,
  allInEv,
  bringIns,
  decisions,
  doorCards,
  drawRoundsOf,
  firstDrawResults,
  hasCardsToCome,
  heroActions,
  liveCards,
  madeHands,
  madeScheme,
  rateBy,
  resultBins,
  rivals,
  runningTotal,
  splitOutcomes,
  spreadOf,
  streetFlow,
  tableSizeOf,
  TABLE_SIZES,
} from "./deepStats";

const holdem = makeDemoRows("holdem", 160, 5);
const stud = makeDemoRows("stud", 120, 6);
const razz = makeDemoRows("razz", 80, 7);
const triple = makeDemoRows("triple27", 90, 8);
const o8 = makeDemoRows("omaha8", 90, 9);
const badugi = makeDemoRows("badugi", 60, 10);
const total = (rows: typeof holdem) => rows.reduce((t, r) => t + netBb(r), 0);

describe("results and variance", () => {
  it("works out the mean, spread, interval and shape", () => {
    const s = spreadOf([1, 2, 3, 4, 100]);
    expect(s.mean).toBeCloseTo(22);
    expect(s.median).toBe(3);
    expect(s.sd).toBeCloseTo(43.6, 1);
    expect(s.skew).toBeGreaterThan(1);
    expect(s.per100).toBeCloseTo(2200);
    expect(s.ci100).toBeCloseTo(1.96 * (s.sd / Math.sqrt(5)) * 100);
    expect(s.handsToProve).toBe(Math.ceil(((1.96 * s.sd) / s.mean) ** 2));
    expect(spreadOf([]).n).toBe(0);
  });

  it("adds up the running total and puts every hand in one bin", () => {
    const run = runningTotal(holdem);
    expect(run.at(-1)).toBeCloseTo(total(holdem));
    expect(resultBins(holdem).reduce((t, b) => t + b.count, 0)).toBe(holdem.length);
  });

  it("splits the win rate by group, every hand in exactly one", () => {
    const groups = rateBy(holdem, tableSizeOf, TABLE_SIZES);
    expect(groups.reduce((t, g) => t + g.spread.n, 0)).toBe(holdem.length);
  });
});

describe.each([
  ["holdem", holdem],
  ["stud", stud],
  ["razz", razz],
  ["triple27", triple],
  ["omaha8", o8],
  ["badugi", badugi],
] as const)("%s", (game, rows) => {
  it("follows every hand down the streets, and accounts for every chip", () => {
    const flow = streetFlow(rows, game);
    expect(flow.stages[0]!.reached).toBe(rows.length);
    for (let i = 1; i < flow.stages.length; i++) expect(flow.stages[i]!.reached).toBeLessThanOrEqual(flow.stages[i - 1]!.reached);
    expect(flow.exits.reduce((t, e) => t + e.hands, 0)).toBe(rows.length);
    expect(flow.exits.reduce((t, e) => t + e.net, 0)).toBeCloseTo(total(rows));
  });

  it("counts each of your actions once, with its strength", () => {
    const streets = actionsByStreet(rows, game);
    const counted = streets.reduce((t, s) => t + Object.values(s.counts).reduce((a, b) => a + b, 0), 0);
    expect(counted).toBe(rows.reduce((t, r) => t + heroActions(r).length, 0));
    for (const s of streets) for (const [k, bins] of Object.entries(s.strength)) expect(bins.reduce((a, b) => a + b, 0)).toBe(s.counts[k as "fold"]);
    for (const d of decisions(rows, game)) {
      expect(d.price).toBeGreaterThan(0);
      expect(d.price).toBeLessThanOrEqual(1);
    }
  });

  it("groups every showdown hand, best first", () => {
    const made = madeHands(rows, game);
    expect(made.reduce((t, g) => t + g.hands, 0)).toBe(rows.filter((r) => r.showdown && r.made).length);
    const order = madeScheme(game).order;
    expect(made.map((g) => order.indexOf(g.label))).toEqual(made.map((g) => order.indexOf(g.label)).sort((a, b) => a - b));
  });

  it("knows who you played with", () => {
    for (const r of rivals(rows)) expect(r.bothIn).toBeLessThanOrEqual(r.together);
  });
});

describe("made-hand groups", () => {
  it("reads high, low and Badugi hands", () => {
    expect(madeScheme("holdem").of("Two pair, queens and threes")).toBe("Two pair");
    expect(madeScheme("holdem").of("Straight flush, nine high")).toBe("Straight flush");
    expect(madeScheme("stud8").of("Pair of nines; no low")).toBe("Pair");
    expect(madeScheme("razz").of("10-8-7-6-4 low")).toBe("10-low");
    expect(madeScheme("razz").of("7-6-5-4-A")).toBe("7-low");
    expect(madeScheme("triple27").of("Pair of sevens")).toBe("Paired or worse");
    expect(madeScheme("badugi").of("Badugi Q-8-6-4")).toBe("Badugi, Q or K");
    expect(madeScheme("badugi").of("Badugi 7-5-3-2")).toBe("Badugi, 8 or better");
    expect(madeScheme("badugi").of("Three-card 9-4-2")).toBe("Three-card");
    expect(madeScheme("badeucy").of("8-5-4-3-2; Three-card 9-4-2")).toBe("8-low");
  });
});

describe("Stud", () => {
  it("puts every hand under its door card, its live cards and the bring-in (or not)", () => {
    expect(doorCards(stud).reduce((t, g) => t + g.hands, 0)).toBe(stud.length);
    expect(liveCards(stud).reduce((t, g) => t + g.hands, 0)).toBe(stud.length);
    const b = bringIns(stud);
    expect(b.hands + b.otherHands).toBe(stud.length);
    expect(b.completedFirst + b.posted).toBe(b.hands);
    expect(b.called + b.folded + b.reraised + b.unopposed).toBe(b.posted);
    expect(b.hands).toBeGreaterThan(0);
  });
});

describe("draw games", () => {
  it("counts the cards drawn at each of Triple Draw's three draws", () => {
    const rounds = drawRoundsOf(triple, "triple27");
    expect(rounds.map((r) => r.label)).toEqual(["Draw 1", "Draw 2", "Draw 3"]);
    expect(rounds[0]!.you.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
    expect(rounds[0]!.field.reduce((a, b) => a + b, 0)).toBeGreaterThan(rounds[0]!.you.reduce((a, b) => a + b, 0));
    expect(firstDrawResults(triple).reduce((t, g) => t + g.hands, 0)).toBe(rounds[0]!.you.reduce((a, b) => a + b, 0));
  });
});

describe("hi-lo", () => {
  it("sorts every showdown into scooped, a half, shared or lost", () => {
    const t = splitOutcomes(o8);
    const showdowns = o8.filter((r) => r.log?.players.find((p) => p.isHero)?.wentToShowdown).length;
    expect(Object.values(t).reduce((a, b) => a + b, 0)).toBe(showdowns);
    expect(t.Scooped + t["High only"] + t["Low only"]).toBeGreaterThan(0);
  });
});

describe("all-in luck", () => {
  it("runs each all-in out from the deck: the same each time, and never more than the pot", () => {
    const allIns = [...holdem, ...stud].filter(hasCardsToCome);
    expect(allIns.length).toBeGreaterThan(0);
    for (const r of allIns) {
      const ev = allInEv(r, 40);
      expect(ev).not.toBeNull();
      expect(ev).toBe(allInEv(r, 40));
      expect(ev!).toBeGreaterThanOrEqual(-r.startStack / r.bigBlind - 1e-9);
      expect(ev!).toBeLessThanOrEqual(r.pot / r.bigBlind + 1e-9);
    }
  });
});

describe("low categories", () => {
  it("puts a paired low with the pairs, not under its top card", () => {
    const row = (made: string) => ({ ...razz[0]!, showdown: true, made });
    const groups = madeHands([row("5-5-9-8-3 low"), row("5-4-3-2-A low"), row("Pair of eights")], "razz");
    expect(groups.find((g) => g.label === "5-low")?.hands).toBe(1);
    expect(groups.find((g) => g.label === "Paired or worse")?.hands).toBe(2);
  });
  it("counts an ace and a straight against you in deuce-to-seven", () => {
    const row = (made: string) => ({ ...triple[0]!, showdown: true, made });
    const groups = madeHands([row("A-7-5-4-3"), row("Straight, six high"), row("7-5-4-3-2")], "triple27");
    expect(groups.find((g) => g.label === "7-low")?.hands).toBe(1);
    expect(groups.find((g) => g.label === "Paired or worse")?.hands).toBe(2);
  });
});

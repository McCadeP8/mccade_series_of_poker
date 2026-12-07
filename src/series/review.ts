/**
 * A finished event's review: what the dashboard shows once it's over.
 *
 * Highlights (biggest pots, best hands shown down, bad beats) are picked out of
 * hand logs as the event plays (background play keeps no logs, so the worker
 * picks them and keeps only the few best), and merged as more hands come in.
 * The timeline (entries by level, players left and the average stack over the
 * event, when the money and the final table came, the days) is read from the
 * tournament's own record of events when it ends.
 */
import { rankHole } from "../engine/games";
import type { Card } from "../engine/cards";
import { cardFromString, createDeck } from "../engine/cards";
import { describeHand, rankHand } from "../engine/handRank";
import type { HandLog } from "../engine/handLog";
import { levelNumberAt, levelStartMs } from "../game/session";
import type { Tournament } from "../game/tournament";

export interface HighlightPlayer {
  readonly name: string;
  readonly cards: string;
  /** What they made at showdown ("Full house, kings full of sevens"). */
  readonly made: string | null;
  readonly won: boolean;
  readonly allIn: boolean;
  /** Their chance of winning when the last chips went in (bad beats only). */
  readonly equity?: number;
  /** Finishing place, if this hand knocked them out. */
  readonly place?: number | null;
}

export interface HandHighlight {
  readonly label: string;
  readonly level: number;
  readonly clockMs: number | null;
  readonly board: string;
  readonly potChips: number;
  readonly bigBlind: number;
  readonly players: readonly HighlightPlayer[];
  /** For ordering: pot size, hand strength, or the loser's equity. */
  readonly score: number;
  /** The whole hand, to replay its action. */
  readonly log?: HandLog;
}

export interface Highlights {
  readonly biggestPots: readonly HandHighlight[];
  readonly bestHands: readonly HandHighlight[];
  /** Suck-outs: all in, the loser a big favourite when the money went in. */
  readonly badBeats: readonly HandHighlight[];
  /** Coolers: the strongest hands that lost at showdown. */
  readonly coolers?: readonly HandHighlight[];
}

export const NO_HIGHLIGHTS: Highlights = { biggestPots: [], bestHands: [], badBeats: [], coolers: [] };
const KEEP = 5;
/** A bad beat: the loser was at least this likely to win when the money went in. */
const BAD_BEAT_EQUITY = 0.7;

const cards = (s: string): Card[] => (s ? s.split(" ").filter(Boolean).map(cardFromString) : []);
const key = (c: Card) => `${c.rank}${c.suit}`;

/** Each player's chance to win from this board on (the rest dealt at random, ties shared). */
function equities(holes: readonly Card[][], board: readonly Card[], trials: number, rng: () => number): number[] {
  const seen = new Set([...holes.flat(), ...board].map(key));
  const deck = createDeck().filter((c) => !seen.has(key(c)));
  const need = 5 - board.length;
  const wins = holes.map(() => 0);
  const runs = need === 0 ? 1 : trials;
  for (let t = 0; t < runs; t++) {
    for (let i = 0; i < need; i++) {
      const j = i + Math.floor(rng() * (deck.length - i));
      [deck[i], deck[j]] = [deck[j]!, deck[i]!];
    }
    const full = [...board, ...deck.slice(0, need)];
    const scores = holes.map((h) => rankHole(h, full).score);
    const best = Math.max(...scores);
    const winners = scores.filter((s) => s === best).length;
    scores.forEach((s, i) => {
      if (s === best) wins[i]! += 1 / winners;
    });
  }
  return wins.map((w) => w / runs);
}

const BOARD_AT = { preflop: 0, flop: 3, turn: 4, river: 5 } as const;

/** The highlights in some hand logs, merged into what was kept before. */
/**
 * One of your hands as a hand card for the review: everyone who showed down or
 * won, and you (whatever you did), with the pot in chips.
 */
export function heroHighlight(log: HandLog): HandHighlight {
  const h = log.hand;
  const pot = log.players.reduce((s, p) => s + p.committed, 0) + (h.ante ?? 0);
  const board = cards(h.fullBoard || h.board);
  const players = log.players
    .filter((p) => p.wentToShowdown || p.wonAPot || p.isHero)
    .map((p) => {
      const r = p.wentToShowdown && p.holeCards && board.length === 5 ? rankHole(cards(p.holeCards), board) : null;
      return { name: p.name, cards: p.holeCards, made: r ? describeHand(r) : p.handDescription, won: p.wonAPot, allIn: p.allIn, place: p.place ?? null };
    });
  return { label: h.label ?? String(h.handNumber), level: h.level, clockMs: h.endClockMs ?? null, board: h.board, potChips: pot, bigBlind: h.bigBlind, players, score: pot / h.bigBlind, log };
}

export function highlightsFrom(logs: readonly HandLog[], prior: Highlights = NO_HIGHLIGHTS, rng: () => number = Math.random): Highlights {
  const pots: HandHighlight[] = [];
  const best: HandHighlight[] = [];
  const beats: HandHighlight[] = [];
  const coolers: HandHighlight[] = [];
  for (const log of logs) {
    const h = log.hand;
    const pot = log.players.reduce((s, p) => s + p.committed, 0) + (h.ante ?? 0);
    const shown = log.players.filter((p) => p.wentToShowdown && p.holeCards);
    const board = cards(h.fullBoard || h.board);
    const made = (p: (typeof log.players)[number]) => (p.wentToShowdown && p.holeCards && board.length === 5 ? rankHole(cards(p.holeCards), board) : null);
    const base = (score: number, players: HighlightPlayer[]): HandHighlight => ({
      label: h.label ?? String(h.handNumber),
      level: h.level,
      clockMs: h.endClockMs ?? null,
      board: h.board,
      potChips: pot,
      bigBlind: h.bigBlind,
      players,
      score,
      log,
    });
    const asPlayers = (eq?: number[]) =>
      log.players
        .filter((p) => p.wentToShowdown || p.wonAPot)
        .map((p, i) => {
          const r = made(p);
          return { name: p.name, cards: p.holeCards, made: r ? describeHand(r) : p.handDescription, won: p.wonAPot, allIn: p.allIn, equity: eq?.[i], place: p.place ?? null };
        });
    // Biggest pots, in big blinds (so early and late levels compare fairly).
    if (pot / h.bigBlind >= 40) pots.push(base(pot / h.bigBlind, asPlayers()));
    if (shown.length < 2 || board.length < 5) continue;
    // Best hands shown down.
    const top = shown.map((p) => made(p)!).reduce((a, b) => (b.score > a.score ? b : a));
    if (top.category >= 6) best.push(base(top.score, asPlayers()));
    // Coolers: the best hand that lost (a full house or better, beaten).
    const losing = shown.filter((p) => !p.wonAPot).map((p) => made(p)!);
    if (losing.length) {
      const second = losing.reduce((a, b) => (b.score > a.score ? b : a));
      if (second.category >= 6) coolers.push(base(second.score, asPlayers()));
    }
    // Bad beats: all in, and the loser was a big favourite when the last chips went in.
    const lastAllIn = [...log.actions].reverse().find((a) => a.allIn);
    if (!lastAllIn) continue;
    const at = cards(h.fullBoard || h.board).slice(0, BOARD_AT[lastAllIn.street as keyof typeof BOARD_AT] ?? 5);
    const eq = equities(shown.map((p) => cards(p.holeCards)), at, 300, rng);
    const loser = shown.findIndex((p, i) => !p.wonAPot && eq[i]! >= BAD_BEAT_EQUITY);
    if (loser < 0) continue;
    const players = shown.map((p, i) => {
      const r = made(p);
      return { name: p.name, cards: p.holeCards, made: r ? describeHand(r) : p.handDescription, won: p.wonAPot, allIn: p.allIn, equity: eq[i], place: p.place ?? null };
    });
    beats.push(base(eq[loser]! * 1e9 + pot / h.bigBlind, players));
  }
  const merge = (a: readonly HandHighlight[], b: readonly HandHighlight[]) => [...a, ...b].sort((x, y) => y.score - x.score).slice(0, KEEP);
  return { biggestPots: merge(prior.biggestPots, pots), bestHands: merge(prior.bestHands, best), badBeats: merge(prior.badBeats, beats), coolers: merge(prior.coolers ?? [], coolers) };
}

export function mergeHighlights(a: Highlights | undefined, b: Highlights | undefined): Highlights {
  return highlightsFrom([], {
    biggestPots: [...(a?.biggestPots ?? []), ...(b?.biggestPots ?? [])],
    bestHands: [...(a?.bestHands ?? []), ...(b?.bestHands ?? [])],
    badBeats: [...(a?.badBeats ?? []), ...(b?.badBeats ?? [])],
    coolers: [...(a?.coolers ?? []), ...(b?.coolers ?? [])],
  });
}

/** One point on the event's timeline: the end of a level. */
export interface TimelinePoint {
  readonly level: number;
  readonly day: number;
  readonly entries: number;
  readonly playersLeft: number;
  readonly averageStack: number;
  readonly bigBlind: number;
}

export interface Timeline {
  /** Entries made in each level (index 0: level 1), first entries and re-entries. */
  readonly entriesByLevel: readonly { level: number; first: number; reEntries: number }[];
  readonly points: readonly TimelinePoint[];
  readonly reEntries: number;
  readonly uniquePlayers: number;
  readonly startingStack: number;
  readonly moneyLevel: number | null;
  readonly finalTableLevel: number | null;
  readonly registrationClosedLevel: number | null;
  readonly days: readonly { day: number; endLevel: number; playersLeft: number }[];
  readonly hands: number;
  readonly levels: number;
  /** Final standings: every paid place, and your entries wherever they finished. */
  readonly standings?: readonly { place: number; name: string; prize: number; isHero: boolean }[];
  /** The hand that won it, every action. */
  readonly finalHand?: HandLog | null;
}

/** The event's timeline, from its tournament's record (call when it's over). */
export function timelineOf(t: Tournament): Timeline {
  const o = t.options;
  const levelAt = (ms: number) => levelNumberAt(o, ms) + 1;
  const registers = t.events.filter((e) => e.type === "register") as Extract<Tournament["events"][number], { type: "register" }>[];
  const initial = t.players.length - registers.length;
  const lastLevel = levelAt(Math.max(0, ...t.events.map((e) => e.clockMs)));
  const byLevel = Array.from({ length: lastLevel }, (_, i) => ({ level: i + 1, first: i === 0 ? initial : 0, reEntries: 0 }));
  for (const r of registers) {
    const slot = byLevel[Math.min(byLevel.length, levelAt(r.clockMs)) - 1];
    if (slot) r.entry > 1 ? slot.reEntries++ : slot.first++;
  }
  // Players left and the average stack at the end of each level: walk the entries and busts in clock order.
  const changes = t.events
    .filter((e) => e.type === "register" || e.type === "bust")
    .map((e) => ({ at: e.clockMs, d: e.type === "register" ? 1 : -1 }))
    .sort((a, b) => a.at - b.at);
  const dayOf = (ms: number) => 1 + t.events.filter((e) => e.type === "dayEnd" && e.clockMs <= ms).length;
  const points: TimelinePoint[] = [];
  let entries = initial;
  let left = initial;
  let k = 0;
  for (let level = 1; level <= lastLevel; level++) {
    const end = levelStartMs(o, level);
    while (k < changes.length && changes[k]!.at < end) {
      if (changes[k]!.d > 0) {
        entries++;
        left++;
      } else left--;
      k++;
    }
    if (left <= 0) break;
    const lv = o.levels[Math.min(level, o.levels.length) - 1]!;
    points.push({ level, day: dayOf(end - 1), entries, playersLeft: left, averageStack: (entries * o.startingStack) / left, bigBlind: lv.bigBlind });
  }
  const first = (type: string) => {
    const e = t.events.find((x) => x.type === type);
    return e ? levelAt(e.clockMs) : null;
  };
  const people = new Set(t.players.map((p) => p.person)).size;
  // A day that ends on its levels stops at the end of a level, but its last hands run on a few minutes into the next:
  // it ended after the level whose end is nearest. A day that ends on players left stops mid-level: that level.
  const dayEndLevel = (ms: number) => {
    const inLevel = levelNumberAt(o, ms);
    const start = levelStartMs(o, inLevel);
    return ms - start < 30 * 60_000 && inLevel > 0 ? inLevel : inLevel + 1;
  };
  return {
    entriesByLevel: byLevel,
    points,
    reEntries: t.players.length - people,
    uniquePlayers: people,
    startingStack: o.startingStack,
    moneyLevel: first("money"),
    finalTableLevel: first("finalTable"),
    registrationClosedLevel: first("registrationClosed"),
    days: (t.events.filter((e) => e.type === "dayEnd") as Extract<Tournament["events"][number], { type: "dayEnd" }>[]).map((e) => ({ day: e.day, endLevel: dayEndLevel(e.clockMs), playersLeft: e.playersLeft })),
    standings: standingsOf(t),
    finalHand: t.winningHand ?? null,
    hands: t.handsDealt,
    levels: lastLevel,
  };
}

/** Every paid place (1st first) and your entries, by finishing place. */
function standingsOf(t: Tournament): { place: number; name: string; prize: number; isHero: boolean }[] {
  const n = t.players.length;
  const paid = t.payouts.length;
  const out: { place: number; name: string; prize: number; isHero: boolean }[] = [];
  const winner = t.players.find((p) => p.stack > 0);
  if (winner) out.push({ place: 1, name: winner.name, prize: t.payouts[0] ?? 0, isHero: winner.isHero });
  // bustOrder: first out first, so the last busted is 2nd.
  for (let i = t.bustOrder.length - 1; i >= 0; i--) {
    const place = n - i;
    const p = t.players[t.bustOrder[i]!]!;
    if (place <= paid || p.isHero) out.push({ place, name: p.name, prize: t.payouts[place - 1] ?? 0, isHero: p.isHero });
  }
  return out.sort((a, b) => a.place - b.place);
}

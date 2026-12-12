/**
 * Moving the live series on, one stretch of one event at a time. Shared by the
 * catcher (the game, which plays the stretch on a worker) and the season
 * simulation (`npm run season-sim`, which plays it in place), so both run the
 * same series.
 *
 * Every event moves at most an hour of series time a stretch, always the event
 * furthest behind first, so the events stay within about an hour of each other:
 * players come free in one and are drawn into the next in order.
 */
import { gameOf, type EventDef } from "../events/library";
import type { FieldInit } from "../game/offscreen";
import type { Tournament } from "../game/tournament";
import { drawDue, releaseOut, type PoolCtx } from "./draw";
import { mergeHighlights, type Highlights } from "./review";
import { settle, type World, type WorldEvent } from "./store";
import type { EventTimes } from "./timetable";
import { fieldInit, seriesTimeOf, startEvent, timesOf } from "./world";

/** An hour of series time a stretch. */
export const CHUNK_MS = 3_600_000;

/** The events with play to catch up on before `until`, furthest behind first (not the one you're playing). */
export function behindIn(playable: readonly EventDef[], w: World, until: number, only?: readonly number[]): EventDef[] {
  const out: { e: EventDef; at: number }[] = [];
  for (const e of playable) {
    if (only && !only.includes(e.number)) continue;
    const times = timesOf(e, w.season);
    const ev = w.events[e.number];
    if (!times || !ev || ev.final || ev.heroAlive || times.from > until) continue;
    const at = ev.tour ? seriesTimeOf(ev.tour, times) : times.from;
    if (ev.tour && at >= until - 1000) continue;
    // Overnight: the next day hasn't started by then.
    const dayStart = ev.tour ? (times.dayStarts[Math.min(ev.tour.day, times.dayStarts.length) - 1] ?? times.from) : times.from;
    if (until < dayStart) continue;
    out.push({ e, at });
  }
  return out.sort((a, b) => a.at - b.at || a.e.number - b.e.number).map((x) => x.e);
}

/** A stretch about to be played: the world with this stretch's players drawn, and what to play. */
export interface Stretch {
  readonly world: World;
  readonly ev: WorldEvent;
  readonly tour: Tournament;
  readonly banks: number[];
  readonly times: EventTimes;
  /** The series time the stretch plays to. */
  readonly goal: number;
  readonly init: FieldInit;
  readonly seed: number;
}

/**
 * Gets an event ready to play on toward `until` (at most `chunk` further): starts
 * it if it hasn't, and draws everyone due to sit down by then.
 */
export function planStretch(w: World, e: EventDef, until: number, chunk: number, ctx: PoolCtx): Stretch | null {
  const times = timesOf(e, w.season);
  const ev = w.events[e.number];
  if (!times || !ev) return null;
  const tour0 = ev.tour ?? startEvent(e, ev.seed, "You", w.drawn ? [] : (w.fields[e.number] ?? []).map((id) => ctx.byId.get(id)!).filter(Boolean), !!w.drawn);
  const goal = Math.min(until, Math.max(seriesTimeOf(tour0, times), times.from) + chunk);
  const { world, tour } = drawDue(w, e, tour0, goal, ctx);
  const init = fieldInit(world.fields[e.number] ?? [], ctx.byId, gameOf(e));
  return { world, ev, tour, banks: (ev.banks ?? []).slice(), times, goal, init, seed: (ev.seed + Math.floor(goal / 60_000)) >>> 0 };
}

/** After a stretch: frees whoever is out for good, and keeps the event (its summary once it's over). */
export function finishStretch(w: World, e: EventDef, tour: Tournament, banks: number[], highlights?: Highlights): World {
  const ev = w.events[e.number];
  if (!ev) return w;
  const released = releaseOut(w, e, tour);
  const next = settle({ ...ev, tour: lighten(tour), banks, highlights: mergeHighlights(ev.highlights, highlights) });
  return { ...released, events: { ...released.events, [e.number]: next } };
}

/**
 * A background event as it's kept: only your own out-hands (series saved before
 * `outHandsHeroOnly` kept everyone's), and the option on, so it stays that way.
 */
export function lighten(t: Tournament): Tournament {
  if (t.options.outHandsHeroOnly) return t;
  const outHands = Object.fromEntries(Object.entries(t.outHands).filter(([id]) => t.players[Number(id)]?.isHero));
  return { ...t, outHands, options: { ...t.options, outHandsHeroOnly: true } };
}

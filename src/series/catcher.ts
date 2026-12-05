/**
 * The live series in memory, and the one thing that plays its events on.
 *
 * The world (`store.ts`) is kept here once it's loaded, so the series screen,
 * your table (handing an event back when you leave it) and the catcher all
 * change the same copy, each touching only its own events, and saves never
 * overwrite each other.
 *
 * The catcher plays the events you're not in toward the series clock on a
 * worker of its own (your table has another), an hour of series time at a time,
 * always the event furthest behind first. It works in the background whenever
 * there's something to do: while you look at the schedule, and while you play
 * (the clock then follows your table). A catch-up you asked for (a skip, or
 * getting your own event to the moment you sit down) goes ahead of it.
 */
import { gameOf, type EventDef } from "../events/library";
import type { Player } from "../players/createPlayer";
import { TourRunner } from "../game/tourRunner";
import type { Progress } from "../game/offscreen";
import { clockAt, fieldInit, seriesTimeOf, startEvent, timesOf } from "./world";
import { saveWorld, settle, type World, type WorldEvent } from "./store";
import { mergeHighlights } from "./review";
import { tournamentClock, type Tournament } from "../game/tournament";

// ---------------------------------------------------------------- the world in memory

type Listener = (w: World) => void;
let openKey: string | null = null;
let world: World | null = null;
const listeners = new Set<Listener>();
let saveTimer: ReturnType<typeof setTimeout> | null = null;
/** Saving a big series takes a moment on the page: the background's changes are saved at most this often. */
const SAVE_EVERY_MS = 30_000;

/** This career's world is the one in memory from now on. */
export function openWorld(careerKey: string, w: World): void {
  if (openKey !== careerKey) stopCatcher();
  openKey = careerKey;
  world = w;
  emit();
}

/** The world in memory for this career, or null if another (or none) is loaded. */
export const currentWorld = (careerKey: string): World | null => (openKey === careerKey ? world : null);

/** Changes the world in memory and saves it soon (or now). Returns the new world, or null if this career's isn't loaded. */
export function patchWorld(careerKey: string, change: (w: World) => World, saveNow = false): World | null {
  if (openKey !== careerKey || !world) return null;
  world = change(world);
  emit();
  if (saveNow) return void flushWorld(), world;
  if (!saveTimer) saveTimer = setTimeout(() => void flushWorld(), SAVE_EVERY_MS);
  return world;
}

/** One event changed: only that event (and nothing else) is replaced. */
export const patchEvent = (careerKey: string, ev: WorldEvent, saveNow = false) =>
  patchWorld(careerKey, (w) => ({ ...w, events: { ...w.events, [ev.number]: ev } }), saveNow);

/** Saves the world in memory now. */
export async function flushWorld(): Promise<void> {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  if (openKey && world) await saveWorld(openKey, world);
}

export function subscribeWorld(listener: Listener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function emit() {
  if (world) for (const l of listeners) l(world);
}

// ---------------------------------------------------------------- the catcher

interface Ctx {
  readonly careerKey: string;
  readonly playable: readonly EventDef[];
  readonly byId: ReadonlyMap<number, Player>;
}

/** What the catcher is doing right now, for the screen. */
export interface CatcherStatus {
  readonly eventNumber: number;
  readonly progress: Progress | null;
}

/** A catch-up you asked for: every event (or just `only`) brought to `until`. */
interface Request {
  readonly until: number;
  readonly only?: readonly number[];
  readonly onProgress?: (p: RequestProgress) => void;
  readonly resolve: () => void;
}

export interface RequestProgress {
  readonly step: number;
  readonly steps: number;
  readonly eventNumber: number;
  /** How far this event is through its catch-up, 0 to 1. */
  readonly frac: number;
  readonly progress: Progress | null;
}

let ctx: Ctx | null = null;
let runner: TourRunner | null = null;
let looping = false;
/** Paused from the developer handle: no background turns (asked-for catch-ups still run). */
let paused = false;
let wake: (() => void) | null = null;
/** The series time your table has reached while you play (the world clock waits for you). */
let heroClock = 0;
const requests: Request[] = [];
/** Events that made no progress on their last turn, by the goal then: left alone until the clock has moved on ten minutes. */
const stuck = new Map<number, number>();
const RETRY_AFTER_MS = 600_000;
let status: CatcherStatus | null = null;
const statusListeners = new Set<(s: CatcherStatus | null) => void>();

/** An hour of series time per turn, so no event hogs the worker and new requests get in quickly. */
const CHUNK_MS = 3_600_000;

/** Starts (or retargets) the catcher for this career's loaded world. */
export function startCatcher(next: Ctx): void {
  if (ctx && ctx.careerKey !== next.careerKey) heroClock = 0;
  ctx = next;
  runner ??= new TourRunner();
  kick();
}

export function stopCatcher(): void {
  ctx = null;
  heroClock = 0;
  kick();
}

/** While you play: the series time at your table. The background chases it. */
export function setHeroClock(ms: number): void {
  if (ms > heroClock) {
    heroClock = ms;
    kick();
  }
}

/** Something may have changed (the clock moved, an event came back): look for work. */
export function kick(): void {
  if (wake) {
    const w = wake;
    wake = null;
    w();
  }
  if (!looping) void loop();
}

/** Brings every event (or just `only`) to `until`, ahead of the background work. */
export function catchUpNow(until: number, only?: readonly number[], onProgress?: (p: RequestProgress) => void): Promise<void> {
  return new Promise((resolve) => {
    requests.push({ until, only, onProgress, resolve });
    kick();
  });
}

/** Whether any event you're not in is behind `until` (and could be brought up to it). */
export function anyBehind(careerKey: string, until: number): boolean {
  const w = currentWorld(careerKey);
  return !!ctx && !!w && ctx.careerKey === careerKey && behind(ctx, w, until).length > 0;
}

export function subscribeCatcher(listener: (s: CatcherStatus | null) => void): () => void {
  statusListeners.add(listener);
  listener(status);
  return () => void statusListeners.delete(listener);
}

function setStatus(s: CatcherStatus | null) {
  status = s;
  for (const l of statusListeners) l(s);
}

/** Where the world's events should be: the clock, or further if your table has got ahead of it. */
const goalOf = (w: World) => Math.max(w.clock, heroClock);

/** The events with play to catch up on before `until`, furthest behind first. */
function behind(c: Ctx, w: World, until: number, only?: readonly number[]): EventDef[] {
  const out: { e: EventDef; at: number }[] = [];
  for (const e of c.playable) {
    if (only && !only.includes(e.number)) continue;
    const times = timesOf(e, w.season);
    const ev = w.events[e.number];
    if (!times || !ev || ev.final || ev.heroAlive || times.from > until) continue;
    const at = ev.tour ? seriesTimeOf(ev.tour, times) : times.from;
    if (ev.tour && at >= until - 1000) continue;
    // Overnight: the next day hasn't started by then.
    const dayStart = ev.tour ? times.dayStarts[Math.min(ev.tour.day, times.dayStarts.length) - 1] ?? times.from : times.from;
    if (until < dayStart) continue;
    out.push({ e, at });
  }
  return out.sort((a, b) => a.at - b.at).map((x) => x.e);
}

/** Plays one event on to `until` (at most `chunk` of series time further) and stores it. */
async function step(c: Ctx, e: EventDef, until: number, chunk: number, onProgress?: (frac: number, p: Progress | null) => void): Promise<void> {
  const w = currentWorld(c.careerKey);
  if (!w) return;
  const times = timesOf(e, w.season)!;
  let ev: WorldEvent = w.events[e.number]!;
  if (!ev.tour) {
    const opponents = (w.fields[e.number] ?? []).map((id) => c.byId.get(id)!).filter(Boolean);
    ev = { ...ev, tour: startEvent(e, ev.seed, "You", opponents), banks: [] };
  }
  const goal = Math.min(until, Math.max(seriesTimeOf(ev.tour!, times), times.from) + chunk);
  const from = tournamentClock(ev.tour!);
  const to = Math.max(from + 1, clockAt(ev.tour!, times, goal));
  onProgress?.(0, null);
  setStatus({ eventNumber: e.number, progress: null });
  const init = fieldInit(w.fields[e.number] ?? [], c.byId, gameOf(e));
  const { tour, banks, highlights } = await runner!.run(
    { kind: "series", tour: ev.tour!, banks: ev.banks ?? [], init, times, untilMs: goal, seed: (ev.seed + Math.floor(goal / 60_000)) >>> 0 },
    (p) => {
      setStatus({ eventNumber: e.number, progress: p });
      onProgress?.(Math.min(1, Math.max(0, ((p.clockMs ?? from) - from) / (to - from))), p);
    },
  );
  // You may have registered for this event meanwhile: then your table has it, and this result is dropped.
  const now = currentWorld(c.careerKey)?.events[e.number];
  if (!now || now.heroAlive || now.final) return;
  patchEvent(c.careerKey, settle({ ...now, tour: lighten(tour), banks, highlights: mergeHighlights(now.highlights, highlights) }));
}

async function loop(): Promise<void> {
  looping = true;
  try {
    for (;;) {
      const c = ctx;
      const w = c ? currentWorld(c.careerKey) : null;
      if (!c || !w) break;
      const req = requests[0];
      if (req) {
        // Yours first: every event it covers, all the way.
        const todo = behind(c, w, req.until, req.only);
        let done = 0;
        for (const e of todo) {
          for (let guard = 0; guard < 1000; guard++) {
            const cur = currentWorld(c.careerKey)?.events[e.number];
            const times = timesOf(e, w.season)!;
            if (!cur || cur.final || cur.heroAlive || (cur.tour && seriesTimeOf(cur.tour, times) >= req.until - 1000)) break;
            const before = cur.tour ? seriesTimeOf(cur.tour, times) : -1;
            await step(c, e, req.until, Infinity, (frac, p) => req.onProgress?.({ step: done, steps: todo.length, eventNumber: e.number, frac, progress: p }));
            const after = currentWorld(c.careerKey)?.events[e.number];
            if (!after?.tour || seriesTimeOf(after.tour, times) === before) break; // overnight: nothing more until the next day
          }
          done++;
        }
        requests.shift();
        setStatus(null);
        await flushWorld();
        req.resolve();
        continue;
      }
      // The background: one turn for the event furthest behind.
      const goal = goalOf(w);
      const next = paused ? undefined : behind(c, w, goal).find((e) => goal - (stuck.get(e.number) ?? -Infinity) >= RETRY_AFTER_MS);
      if (!next) {
        setStatus(null);
        // Nothing to do: wait to be woken (the clock moves, a request comes in).
        await new Promise<void>((r) => (wake = r));
        continue;
      }
      const times = timesOf(next, w.season)!;
      const was = w.events[next.number]?.tour;
      const before = was ? seriesTimeOf(was, times) : -1;
      await step(c, next, goal, CHUNK_MS);
      const after = currentWorld(c.careerKey)?.events[next.number];
      // An event that can't move (its day is done, the next not started) waits for the clock.
      // (A safety net: the overnight check above should already leave those out.)
      if (after?.tour && seriesTimeOf(after.tour, times) === before) stuck.set(next.number, goal);
      else stuck.delete(next.number);
    }
  } finally {
    looping = false;
    setStatus(null);
  }
}

/**
 * A background event as it's kept: only your own out-hands (series saved before
 * `outHandsHeroOnly` kept everyone's), and the option on, so it stays that way.
 */
function lighten(t: Tournament): Tournament {
  if (t.options.outHandsHeroOnly) return t;
  const outHands = Object.fromEntries(Object.entries(t.outHands).filter(([id]) => t.players[Number(id)]?.isHero));
  return { ...t, outHands, options: { ...t.options, outHandsHeroOnly: true } };
}

// Developer handle (dev builds only): pause and resume the background from the console.
if (import.meta.env?.DEV && typeof window !== "undefined") {
  (window as unknown as Record<string, unknown>).__catcher = {
    pause: () => {
      paused = true;
    },
    resume: () => {
      paused = false;
      kick();
    },
    status: () => status,
  };
}

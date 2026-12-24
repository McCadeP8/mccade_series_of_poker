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
import type { EventDef } from "../events/library";
import type { Player } from "../players/createPlayer";
import { TourRunner } from "../game/tourRunner";
import type { Progress } from "../game/offscreen";
import { clockAt, seriesTimeOf, timesOf } from "./world";
import { saveWorld, type World, type WorldEvent } from "./store";
import { tournamentClock, type Tournament } from "../game/tournament";
import { behindIn, CHUNK_MS, finishStretch, planStretch } from "./drive";
import { drawDue, releaseOut } from "./draw";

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

/** Saves the world in memory now. False if it couldn't be stored. */
export async function flushWorld(): Promise<boolean> {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  return openKey && world ? saveWorld(openKey, world) : false;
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
  readonly pool: readonly Player[];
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
const behind = (c: Ctx, w: World, until: number, only?: readonly number[]) => behindIn(c.playable, w, until, only);

/**
 * Plays one event on to `until` (at most `chunk` of series time further) and stores it:
 * the players due to sit down are drawn first, and those out for good freed after.
 */
async function step(c: Ctx, e: EventDef, until: number, chunk: number, onProgress?: (frac: number, p: Progress | null) => void): Promise<void> {
  const w = currentWorld(c.careerKey);
  if (!w) return;
  const plan = planStretch(w, e, until, chunk, c);
  if (!plan) return;
  // The players drawn are booked now, so nothing else draws them while this stretch plays.
  if (plan.world !== w) patchWorld(c.careerKey, (x) => ({ ...x, fields: plan.world.fields, busy: plan.world.busy, played: plan.world.played }));
  const from = tournamentClock(plan.tour);
  const to = Math.max(from + 1, clockAt(plan.tour, plan.times, plan.goal));
  onProgress?.(0, null);
  setStatus({ eventNumber: e.number, progress: null });
  const { tour, banks, highlights } = await runner!.run(
    { kind: "series", tour: plan.tour, banks: plan.banks, init: plan.init, times: plan.times, untilMs: plan.goal, seed: plan.seed },
    (p) => {
      setStatus({ eventNumber: e.number, progress: p });
      onProgress?.(Math.min(1, Math.max(0, ((p.clockMs ?? from) - from) / (to - from))), p);
    },
  );
  // You may have registered for this event meanwhile: then your table has it, and this result is dropped.
  const now = currentWorld(c.careerKey)?.events[e.number];
  if (!now || now.heroAlive || now.final) return;
  patchWorld(c.careerKey, (x) => finishStretch(x, e, tour, banks, highlights));
}

/**
 * Your table's event: draws everyone due to sit down by `until` and frees those
 * out for good, in the world in memory. Returns the tournament with their names
 * and the field (pool ids by person), or null if nothing changed.
 */
export function drawForTable(careerKey: string, e: EventDef, t: Tournament, until: number, pool: readonly Player[], byId: ReadonlyMap<number, Player>): { tour: Tournament; field: readonly number[] } | null {
  const w = currentWorld(careerKey);
  if (!w?.drawn) return null;
  const released = releaseOut(w, e, t);
  const { world, tour } = drawDue(released, e, t, until, { pool, byId });
  if (world === w && tour === t) return null;
  patchWorld(careerKey, (x) => ({ ...x, fields: world.fields, busy: world.busy, freeAt: world.freeAt, played: world.played }));
  return { tour, field: world.fields[e.number] ?? [] };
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
        // Yours first: every event it covers, all the way, an hour at a time with the one furthest behind
        // always next, so the events keep together (players out of one are drawn into the next in order).
        const steps = behind(c, w, req.until, req.only).length;
        const stalled = new Map<number, number>();
        for (let guard = 0; guard < 100_000; guard++) {
          const cur = currentWorld(c.careerKey);
          if (!cur) break;
          const todo = behind(c, cur, req.until, req.only).filter((e) => !stalled.has(e.number));
          const e = todo[0];
          if (!e) break;
          const times = timesOf(e, cur.season)!;
          const was = cur.events[e.number]?.tour;
          const before = was ? seriesTimeOf(was, times) : -1;
          const done = Math.max(0, steps - todo.length);
          await step(c, e, req.until, CHUNK_MS, (frac, p) => req.onProgress?.({ step: done, steps: Math.max(steps, 1), eventNumber: e.number, frac, progress: p }));
          const after = currentWorld(c.careerKey)?.events[e.number];
          // Overnight (nothing more until the next day): left alone for the rest of this catch-up.
          if (after?.tour && seriesTimeOf(after.tour, times) === before) stalled.set(e.number, before);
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

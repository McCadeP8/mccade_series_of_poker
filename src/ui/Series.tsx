/**
 * The live series screen: every event by date on one page, a series clock
 * ticking in the corner, and each event as it stands: to come (projected),
 * under way (players left, level, average stack, the money), or over (entries,
 * prize pool, the winner and the winning hand, your results). Every entry,
 * re-entries included, is made here.
 *
 * The world plays on in the background worker: each running event is caught up
 * to the clock (a minute of series time at a time while you watch, all at once
 * when the clock jumps because you registered for something later).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { EventDef } from "../events/library";
import { levelLengthMs, levelStartMs } from "../game/session";
import type { Player } from "../players/createPlayer";
import { canReEnter, canRegister, entriesOf, latestEntry, pendingEntryMs, reEnter, registerLate, tournamentClock, type Tournament } from "../game/tournament";
import { tourRunner } from "../game/tourRunner";
import { cantAfford, finishEvent, isBusto, pendingEvent, pendingOf, resultKey, type CalendarEvent, type Career, type EntryOutcome, type ReEntryChoice } from "../career/career";
import { gridOf, type HandRow } from "../career/handRows";
import { saveEventHands } from "../career/handStore";
import { clockAt, fieldInit, HERO, liveSummary, seriesTimeOf, startEvent, timesOf, type FinalSummary, type LiveSummary } from "../series/world";
import { loadWorld, newWorld, saveWorld, seriesOver, settle, worldEvents, type World, type WorldEvent } from "../series/store";
import { clockParts, type EventTimes } from "../series/timetable";
import type { BotStats } from "../bots/skillStats";

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const count = (n: number) => Math.round(n).toLocaleString("en-US");
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
const title = (name: string) => name.replace(/^#\d+\s*/, "");
const clockOnly = (t: number) => clockParts(t).time.replace(/:\d\d (AM|PM)$/, " $1");
const dateOnly = (t: number) => clockParts(t).date;

/** How far a registration closes from now on the event's clock, as "1:24:10". */
function untilText(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}:${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/** What starting a table needs: the event, its tournament (you registered), banks, the field, and your part so far. */
export interface WorldStart {
  readonly event: EventDef;
  readonly tour: Tournament;
  readonly banks: number[];
  readonly opponents: Player[];
  readonly hero?: Record<string, unknown>;
}

export function SeriesScreen({
  careerKey,
  careerSeed,
  heroName,
  career,
  events,
  calendar,
  pool,
  alive,
  onPlay,
  onContinue,
  onCareer,
  changeCareer,
}: {
  careerKey: string;
  careerSeed: number;
  heroName: string;
  career: Career;
  events: readonly EventDef[];
  calendar: readonly CalendarEvent[];
  pool: readonly Player[];
  /** The event you're alive in (from its save), if any: the clock waits and you can't register elsewhere. */
  alive: { eventNumber: number | null; eventName: string } | null;
  onPlay: (start: WorldStart) => void;
  onContinue: () => void;
  onCareer: () => void;
  changeCareer: (change: (c: Career) => Career) => Career | null;
}) {
  const byId = useMemo(() => new Map(pool.map((p) => [p.id, p])), [pool]);
  const playable = useMemo(() => worldEvents(events), [events]);
  const defOf = (n: number) => events.find((e) => e.number === n);
  const [world, setWorld] = useState<World | null>(null);
  const worldRef = useRef<World | null>(null);
  const update = (w: World) => {
    worldRef.current = w;
    setWorld(w);
  };
  const [busy, setBusy] = useState<Busy | null>(null);
  const [picking, setPicking] = useState<number | null>(null);
  const season = career.season;

  // Load (or start) this career's series.
  useEffect(() => {
    let live = true;
    void loadWorld(careerKey).then((w) => {
      if (!live) return;
      const fresh = !w || w.season !== season ? newWorld(events, pool, season, careerSeed, (n) => eventSeedFor(careerSeed, season, n)) : w;
      update(fresh);
      if (fresh !== w) void saveWorld(careerKey, fresh);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [careerKey, season]);

  // The clock ticks a second a second, unless you're alive in an event or the world is catching up.
  useEffect(() => {
    if (!world || alive || busy) return;
    const timer = window.setInterval(() => {
      const w = worldRef.current;
      if (w) update({ ...w, clock: w.clock + 1000 });
    }, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!world, alive, busy]);

  // Save the clock now and then (each catch-up saves everything).
  useEffect(() => {
    if (!world) return;
    const timer = window.setInterval(() => worldRef.current && void saveWorld(careerKey, worldRef.current), 15_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!world, careerKey]);

  /** Plays every event on to `until` (one at a time in the worker); records your results as events end. */
  const running = useRef(false);
  const queue = useRef<Promise<void>>(Promise.resolve());
  /** The label of a run you asked for that is waiting: the run going on ahead of it shows its progress under it. */
  const waiting = useRef<string | null>(null);
  /**
   * The background top-up (no label) is skipped while a run is going; a run you
   * asked for (a skip or a registration) waits its turn behind it, with the popup up meanwhile.
   */
  const catchUp = (until: number, label?: string): Promise<void> => {
    if (!label && running.current) return Promise.resolve();
    if (label) {
      waiting.current = label;
      setBusy({ label, step: 0, steps: 1, frac: 0 });
    }
    const next = queue.current.then(() => runCatchUp(until, label));
    queue.current = next.catch(() => undefined);
    return next;
  };
  const runCatchUp = async (until: number, asked?: string) => {
    running.current = true;
    if (asked) waiting.current = null;
    // A background top-up borrows the label of a run waiting behind it, so the popup keeps moving.
    const shown = () => asked ?? waiting.current ?? undefined;
    try {
      let w = worldRef.current!;
      // The events that have play to catch up on, for the progress bar.
      const todo = playable.filter((e) => {
        const t = timesOf(e, w.season);
        const ev = w.events[e.number];
        return t && ev && !ev.final && !ev.heroAlive && t.from <= until && (!ev.tour || seriesTimeOf(ev.tour, t) < until - 1000);
      });
      let step = 0;
      if (shown() && todo.length > 0) setBusy({ label: shown()!, step: 0, steps: todo.length, frac: 0 });
      for (const e of playable) {
        const times = timesOf(e, w.season);
        let ev: WorldEvent | undefined = w.events[e.number];
        if (!times || !ev || ev.final || ev.heroAlive || times.from > until) continue;
        if (!ev.tour) {
          const opponents = (w.fields[e.number] ?? []).map((id) => byId.get(id)!).filter(Boolean);
          ev = { ...ev, tour: startEvent(e, ev.seed, "You", opponents), banks: [] };
        }
        if (seriesTimeOf(ev.tour!, times) < until - 1000) {
          const at = step++;
          const from = tournamentClock(ev.tour!);
          const to = Math.max(from + 1, clockAt(ev.tour!, times, until));
          const show = (detail: string, clockMs: number) =>
            shown() && setBusy({ label: shown()!, step: at, steps: Math.max(todo.length, at + 1), event: `#${e.number} ${title(e.name)}`, detail, frac: Math.min(1, Math.max(0, (clockMs - from) / (to - from))) });
          show("Shuffling up and dealing", from);
          const init = fieldInit(w.fields[e.number] ?? [], byId);
          const { tour, banks } = await tourRunner().run(
            { kind: "series", tour: ev.tour!, banks: ev.banks ?? [], init, times, untilMs: until, seed: (ev.seed + Math.floor(until / 60_000)) >>> 0 },
            (p) => show(`${count(p.playersLeft)} players left of ${count(p.entries)} entries · ${count(p.handsDealt)} hands dealt`, p.clockMs ?? from),
          );
          ev = { ...ev, tour, banks };
        }
        ev = settle(ev);
        w = { ...worldRef.current!, events: { ...worldRef.current!.events, [e.number]: ev } };
        update(w);
        if (ev.final && ev.hero && !ev.recorded) {
          recordResults(e, ev);
          w = { ...worldRef.current!, events: { ...worldRef.current!.events, [e.number]: { ...ev, recorded: true } } };
          update(w);
        }
      }
      void saveWorld(careerKey, worldRef.current!);
    } finally {
      running.current = false;
      // A background top-up leaves alone the popup of a run waiting behind it.
      if (asked) setBusy(null);
    }
  };

  // While you watch, the world keeps up with the clock: every minute of series time.
  const lastRun = useRef(0);
  useEffect(() => {
    if (!world || busy || running.current) return;
    if (world.clock - lastRun.current < 60_000) return;
    lastRun.current = world.clock;
    void catchUp(world.clock);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [world?.clock]);

  /** An event is over and you played it: each entry's result goes into your career. */
  const recordResults = (e: EventDef, ev: WorldEvent) => {
    const f = ev.final!;
    const hero = ev.hero as { entries?: Map<number, BotStats>; rows?: HandRow[]; reEntryChoices?: ReEntryChoice[]; tourPlayers?: { id: number; entry: number }[] } | undefined;
    const rows = hero?.rows ?? [];
    const perEntry: EntryOutcome[] = f.yours.map((y, i) => {
      const hands = rows.filter((r) => r.entry === y.entry);
      const entryId = hero?.tourPlayers?.find((p) => p.entry === y.entry)?.id;
      return {
        place: y.place,
        prize: y.prize,
        stats: entryId !== undefined ? hero?.entries?.get(entryId) : undefined,
        grid: hands.length ? gridOf(hands) : undefined,
        hands,
        reEntryChoices: i === f.yours.length - 1 ? hero?.reEntryChoices : undefined,
      };
    });
    if (!pendingEvent(career, e.number)) return;
    const updated = changeCareer((c) => finishEvent(c, { eventNumber: e.number, place: f.yours[f.yours.length - 1]?.place ?? null, prize: 0, fieldSize: f.entries, tableMax: e.tableMax, perEntry }));
    if (updated) {
      const fresh = updated.results.slice(-perEntry.length);
      fresh.forEach((r, i) => void saveEventHands(careerKey.split(":")[0]!, resultKey(r), perEntry[i]!.hands ?? []));
    }
  };

  /** Register (or re-enter): moves the clock to when you sit down, catches the world up, pays, and seats you. */
  const register = async (e: EventDef, entryMs: number | null) => {
    const w = worldRef.current!;
    const times = timesOf(e, w.season)!;
    const why = cantAfford(career, e.buyIn);
    if (why) return window.alert(why);
    const target = entryMs === null ? w.clock : Math.max(w.clock, times.dayStarts[0]! + entryMs);
    if (target > w.clock) update({ ...w, clock: target });
    await catchUp(target, `Getting you to #${e.number} ${title(e.name)}: ${dateOnly(target)}, ${clockOnly(target)}`);
    let ev = worldRef.current!.events[e.number]!;
    if (!ev.tour) {
      const opponents = (w.fields[e.number] ?? []).map((id) => byId.get(id)!);
      ev = { ...ev, tour: startEvent(e, ev.seed, "You", opponents), banks: [] };
    }
    const tour = ev.tour!;
    const at = clockAt(tour, times, target);
    const first = entriesOf(tour, HERO) === 0;
    if (first ? !canRegister(tour, HERO) : !canReEnter(tour, HERO)) return window.alert("Registration has closed for this event.");
    // The world started the event with a stand-in for your name: yours goes in as you register.
    const named: Tournament = { ...tour, options: { ...tour.options, names: [heroName, ...tour.options.names.slice(1)] }, players: tour.players.map((p) => (p.person === HERO ? { ...p, name: p.entry > 1 ? `${heroName} #${p.entry}` : heroName } : p)) };
    const seated = first ? registerLate(named, HERO, at) : reEnter(named, HERO, at);
    changeCareer((c) => {
      const pay = { number: e.number, name: e.name, buyIn: e.buyIn, date: new Date(times.from).toISOString().slice(0, 10) };
      const owe = c.bankroll - e.buyIn;
      if (owe < 0) return c;
      const list = pendingOf(c);
      const open = list.find((a) => a.eventNumber === e.number);
      const pending = open ? list.map((a) => (a === open ? { ...a, entries: a.entries + 1 } : a)) : [...list, { eventNumber: e.number, eventName: e.name, date: pay.date, buyIn: e.buyIn, entries: 1, startedAt: Date.now() }];
      return { ...c, bankroll: owe, pending, active: undefined };
    });
    const next: WorldEvent = { ...ev, tour: seated, heroAlive: true };
    update({ ...worldRef.current!, events: { ...worldRef.current!.events, [e.number]: next } });
    await saveWorld(careerKey, worldRef.current!);
    onPlay({ event: e, tour: seated, banks: (ev.banks ?? []).slice(), opponents: (w.fields[e.number] ?? []).map((id) => byId.get(id)!), hero: ev.hero });
  };

  /** Moves the clock on (when you choose to let time pass) and catches every event up. */
  const skipTo = async (to: number) => {
    const w = worldRef.current;
    if (!w || to <= w.clock) return;
    update({ ...w, clock: to });
    await catchUp(to, `Running the series to ${dateOnly(to)}, ${clockOnly(to)}`);
  };

  if (!world) return <div className="sched-loading">Setting up the {2026 + season} series…</div>;

  // Where the clock can jump to: an hour on, the next event's start, the next day's start (11:00 tomorrow), the end of the series.
  const HOUR = 3_600_000;
  const allStarts = playable.flatMap((e) => timesOf(e, world.season)?.dayStarts ?? []).filter((t) => t > world.clock).sort((a, b) => a - b);
  const nextEventStart = playable.map((e) => timesOf(e, world.season)?.from ?? Infinity).filter((t) => t > world.clock).sort((a, b) => a - b)[0];
  const lastEnd = Math.max(...playable.map((e) => timesOf(e, world.season)?.to ?? 0));
  const skips: { label: string; to: number }[] = [{ label: "+1 hour", to: world.clock + HOUR }];
  if (nextEventStart !== undefined && Number.isFinite(nextEventStart)) skips.push({ label: "Next event", to: nextEventStart });
  if (allStarts[0] !== undefined) skips.push({ label: "Next day's play", to: allStarts[0] });
  if (lastEnd > world.clock) skips.push({ label: "End of series", to: lastEnd });

  const clock = clockParts(world.clock);
  const cheapest = calendar.filter((c) => c.playable).map((c) => c.buyIn);
  const broke = isBusto(career, cheapest) && !alive && !Object.values(world.events).some((e) => e.tour && entriesOf(e.tour, HERO) > 0 && !e.final);
  const dated = calendar
    .map((c) => ({ c, def: defOf(c.number), times: defOf(c.number) ? timesOf(defOf(c.number)!, world.season) : null }))
    .sort((a, b) => (a.times?.from ?? Infinity) - (b.times?.from ?? Infinity) || a.c.number - b.c.number);

  return (
    <div className="series">
      <div className="series-head">
        <div>
          <div className="sched-series">{2026 + world.season} Series</div>
          <div className="series-clock" aria-live="off">
            <span className="series-clock-date">{clock.date}</span>
            <span className="series-clock-time">{clock.time}</span>
            {alive && <span className="series-clock-paused">paused: you're playing</span>}
          </div>
        </div>
        <div className="sched-actions">
          {!alive && (
            <span className="series-skip" aria-label="Skip ahead">
              <span>Skip ahead:</span>
              {skips.map((s) => (
                <button key={s.label} className="sit-chip" disabled={!!busy} onClick={() => void skipTo(s.to)} title={`${dateOnly(s.to)}, ${clockOnly(s.to)}`}>
                  {s.label}
                </button>
              ))}
            </span>
          )}
          <button className="menu-back" onClick={onCareer}>
            Career →
          </button>
          {seriesOver(world) && !pendingOf(career).length && !alive && (
            <button className="btn btn-raise" onClick={() => changeCareer((c) => ({ ...c, season: c.season + 1 }))}>
              Series over: on to {2027 + world.season} →
            </button>
          )}
        </div>
      </div>

      {alive && (
        <button className="series-alive" onClick={onContinue}>
          You're still in <b>{title(alive.eventName)}</b>: continue →<small>The clock waits while you're alive in an event; you can't register for another until you're out.</small>
        </button>
      )}
      {broke && <p className="sched-empty finish-down">Your bankroll doesn't cover any event: see your career for a fresh start.</p>}
      {busy && <BusyPopup busy={busy} />}

      <div className="series-list">
        {dated.map(({ c, def, times }) =>
          def && times && c.playable ? (
            <EventTile
              key={c.number}
              e={def}
              times={times}
              world={world}
              career={career}
              alive={alive}
              picking={picking === c.number}
              disabled={!!busy}
              onPick={() => setPicking(picking === c.number ? null : c.number)}
              onRegister={(ms) => {
                setPicking(null);
                void register(def, ms);
              }}
            />
          ) : (
            <div key={c.number} className="series-row soon">
              <span className="series-row-date">{times ? `${dateOnly(times.from)}` : "Date to come"}</span>
              <span>
                #{c.number} {c.name ? title(c.name) : "To be announced"}
              </span>
              <span className="series-row-note">Coming soon</span>
            </div>
          ),
        )}
      </div>
    </div>
  );
}

/** The same seed for an event every time in a career (`eventSeed` in world.ts). */
function eventSeedFor(careerSeed: number, season: number, n: number) {
  return ((careerSeed ^ Math.imul(season + 1, 0x9e3779b9) ^ Math.imul(n, 0x85ebca6b)) >>> 0) || 1;
}

function EventTile({
  e,
  times,
  world,
  career,
  alive,
  picking,
  disabled,
  onPick,
  onRegister,
}: {
  e: EventDef;
  times: EventTimes;
  world: World;
  career: Career;
  alive: { eventNumber: number | null } | null;
  picking: boolean;
  disabled: boolean;
  onPick: () => void;
  onRegister: (entryMs: number | null) => void;
}) {
  const ev = world.events[e.number];
  const tour = ev?.tour;
  const started = world.clock >= times.from && !!tour;
  const live: LiveSummary | null = tour && started ? liveSummary(tour, world.clock, times) : null;
  const final: FinalSummary | null = ev?.final ?? null;
  const mine = tour ? entriesOf(tour, HERO) : (ev?.final?.yours.length ?? 0);
  const maxEntries = (e.reEntries === Infinity ? Infinity : e.reEntries + 1);
  const left = maxEntries === Infinity ? Infinity : Math.max(0, maxEntries - mine);
  const heroSeated = tour ? (() => {
    const id = latestEntry(tour, HERO);
    return (id >= 0 && tour.players[id]!.stack > 0) || pendingEntryMs(tour, HERO) !== null;
  })() : false;
  const lateClose = tour?.options.lateRegistration?.closeMs ?? levelStartMs({ levels: e.levels }, e.lateRegCloseLevel);
  const regOpen = !final && (!tour || (tour.registrationOpen && tournamentClock(tour) < lateClose));
  const regLeft = tour && started ? lateClose - tournamentClock(tour) : null;
  const broke = cantAfford(career, e.buyIn);
  const blockedBy = alive && alive.eventNumber !== e.number ? "You're still in another event" : null;
  const canEnter = regOpen && left > 0 && !heroSeated && !blockedBy && !broke;
  const status = final ? "over" : live ? "live" : "soon";
  const buyInsLeft = maxEntries === Infinity ? "unlimited re-entries" : `${left} of ${maxEntries} buy-in${maxEntries === 1 ? "" : "s"} left`;

  return (
    <div className={`series-tile series-${status}${mine ? " series-mine" : ""}`}>
      <div className="series-tile-top">
        <span className="menu-event-number">Event #{e.number}</span>
        <span className="series-when">
          {status === "live" ? (
            <span className="series-live-dot">Live · Day {live!.day}</span>
          ) : status === "over" ? (
            "Finished"
          ) : (
            <>
              {dateOnly(times.from)} · {clockOnly(times.from)}
            </>
          )}
        </span>
      </div>
      <div className="menu-event-name">{title(e.name)}</div>
      <div className="menu-event-facts">
        <span>
          <b>{money(e.buyIn)}</b> buy-in
        </span>
        <span>
          <b>{e.tableMax}</b>-handed
        </span>
        <span>
          <b>{count(e.startingStack)}</b> chips
        </span>
        <span>
          <b>{times.dayStarts.length}</b> days, {dateOnly(times.dayStarts[0]!).replace(/, \d{4}$/, "")} to {dateOnly(times.dayStarts[times.dayStarts.length - 1]!).replace(/, \d{4}$/, "")}
        </span>
        <span>{e.reEntries === 0 ? "Freezeout" : e.reEntries === Infinity ? "Unlimited re-entry" : `${e.reEntries} re-entr${e.reEntries === 1 ? "y" : "ies"}`}</span>
      </div>

      {status === "soon" && (
        <div className="series-stats">
          <span>
            Projected <b>{count(e.expectedEntries)}</b> entries
          </span>
          <span>
            <b>{money(e.prizes)}</b> prize pool
          </span>
          <span>
            <b>{count(e.placesPaid)}</b> paid
          </span>
          <span>Late registration through level {e.lateRegCloseLevel}</span>
        </div>
      )}

      {live && (
        <div className="series-stats">
          <span>
            <b>{count(live.playersLeft)}</b> left of {count(live.entries)}
          </span>
          <span>
            Level <b>{live.level}</b>
            {live.bagged ? " (bagged for the night)" : ""}
          </span>
          <span>
            Average <b>{count(live.averageStack)}</b> ({live.bigBlind ? Math.round(live.averageStack / live.bigBlind) : 0} BB)
          </span>
          <span>
            <b>{money(live.prizePool)}</b> pool{live.registrationOpen ? " so far" : ""}
          </span>
          <span>
            {live.inTheMoney ? (
              <b className="finish-up">In the money</b>
            ) : (
              <>
                {count(live.playersLeft - live.placesPaid)} from the money ({count(live.placesPaid)} paid)
              </>
            )}
          </span>
          <span>
            Min cash {money(live.minCash)} · 1st {money(live.firstPrize)}
          </span>
          {regLeft !== null && live.registrationOpen && <span className="series-reg">Registration closes in {untilText(regLeft)}</span>}
        </div>
      )}

      {final && (
        <div className="series-stats">
          <span>
            <b>{count(final.entries)}</b> entries
          </span>
          <span>
            <b>{money(final.prizePool)}</b> prize pool
          </span>
          <span>
            Won by <b>{final.winner}</b> ({money(final.firstPrize)}) on Day {final.day}, level {final.level}
          </span>
          {final.winningHand && (
            <span className="series-win-hand">
              Hand {final.winningHand.label}: {final.winningHand.cards}
              {final.winningHand.made ? `, ${final.winningHand.made}` : ""}
              {final.winningHand.beat.length ? `, beating ${final.winningHand.beat.join(" and ")}` : ""}
            </span>
          )}
        </div>
      )}

      {mine > 0 && (
        <div className="series-yours">
          {final ? (
            final.yours.map((y) => (
              <span key={y.entry} className={y.prize ? "finish-up" : ""}>
                Entry {y.entry}: {ordinal(y.place)}
                {y.prize ? `, won ${money(y.prize)}` : ""}
              </span>
            ))
          ) : heroSeated ? (
            <span>You're in this event.</span>
          ) : (
            <span>
              You're out (entry {mine}){regOpen && left > 0 ? `: ${buyInsLeft}` : ""}.
            </span>
          )}
        </div>
      )}

      {!final && (
        <div className="series-actions">
          {canEnter ? (
            status === "soon" ? (
              <button className="btn btn-raise" disabled={disabled} onClick={onPick}>
                {picking ? "Choose when you sit down ↓" : `Register (${buyInsLeft})`}
              </button>
            ) : (
              <>
                <button className="btn btn-raise" disabled={disabled} onClick={() => onRegister(null)}>
                  {mine ? `Re-enter now (${buyInsLeft})` : `Register now (${buyInsLeft})`}
                </button>
                <button className="btn btn-call" disabled={disabled} onClick={onPick}>
                  Later…
                </button>
              </>
            )
          ) : (
            <span className="series-why">
              {heroSeated ? "" : !regOpen ? "Registration closed" : left <= 0 ? "No buy-ins left" : blockedBy ?? (broke ? `Can't afford: ${broke}` : "")}
            </span>
          )}
        </div>
      )}
      {picking && canEnter && <LaterPicker e={e} fromMs={tour && started ? tournamentClock(tour) : 0} onPick={(ms) => onRegister(ms)} />}
    </div>
  );
}

/** Pick a later time to sit down: a level (from now to the end of late registration) and how far into it. */
function LaterPicker({ e, fromMs, onPick }: { e: EventDef; fromMs: number; onPick: (ms: number) => void }) {
  const clockOf = { levels: e.levels };
  const last = Math.max(1, Math.min(e.lateRegCloseLevel, e.levels.length));
  const firstLevel = Math.max(1, levelNumber(e, fromMs));
  const [level, setLevel] = useState(firstLevel);
  const [minute, setMinute] = useState(0);
  const length = Math.round(levelLengthMs(clockOf, level - 1) / 60_000);
  const into = Math.min(minute, Math.max(0, length - 1));
  const ms = Math.max(fromMs, levelStartMs(clockOf, level - 1) + into * 60_000);
  return (
    <div className="entry-picker series-picker">
      <div className="entry-levels">
        {Array.from({ length: last - firstLevel + 1 }, (_, k) => firstLevel + k).map((lv) => (
          <button key={lv} className={`entry-level${lv === level ? " on" : ""}`} onClick={() => setLevel(lv)}>
            <span className="entry-level-n">Level {lv}</span>
            <span className="entry-level-b">
              {e.levels[lv - 1]!.smallBlind}/{e.levels[lv - 1]!.bigBlind}
            </span>
          </button>
        ))}
      </div>
      <input type="range" min={0} max={Math.max(0, length - 1)} value={into} onChange={(ev) => setMinute(Number(ev.target.value))} aria-label="Minutes into the level" />
      <button className="btn btn-raise entry-go" onClick={() => onPick(ms)}>
        {ms === 0 ? "Sit down at the start" : `Sit down ${into} min into level ${level}`}
        <span className="entry-go-detail">{Math.round(e.startingStack / e.levels[level - 1]!.bigBlind)} big blinds</span>
      </button>
    </div>
  );
}

function levelNumber(e: EventDef, clockMs: number): number {
  let lv = 1;
  while (lv < e.levels.length && levelStartMs({ levels: e.levels }, lv) <= clockMs) lv++;
  return lv;
}

/** What the series is busy simulating, for the progress popup. */
interface Busy {
  readonly label: string;
  /** The event being run (0-based) out of `steps`. */
  readonly step: number;
  readonly steps: number;
  readonly event?: string;
  readonly detail?: string;
  /** How far through this event's catch-up, 0 to 1. */
  readonly frac: number;
}

/** A popup over the schedule while the series runs on: which event, how far, and the whole job's bar. */
function BusyPopup({ busy }: { busy: Busy }) {
  const overall = Math.min(1, (busy.step + busy.frac) / Math.max(1, busy.steps));
  return (
    <div className="series-busy-back" role="status" aria-live="polite">
      <div className="series-busy-pop">
        <div className="series-busy-label">{busy.label}</div>
        <div className="series-busy-event">{busy.event ? <>Simulating <b>{busy.event}</b></> : "Getting the tables ready"}</div>
        <div className="series-busy-bar"><span style={{ width: `${Math.round(busy.frac * 100)}%` }} /></div>
        <div className="series-busy-detail">{busy.detail ?? " "}</div>
        <div className="series-busy-bar series-busy-total"><span style={{ width: `${Math.round(overall * 100)}%` }} /></div>
        <div className="series-busy-detail">Event {Math.min(busy.step + 1, busy.steps)} of {busy.steps} to catch up · {Math.round(overall * 100)}% overall</div>
      </div>
    </div>
  );
}

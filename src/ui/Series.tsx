/**
 * The live series screen: every event by date on one page, a series clock
 * ticking in the corner, and each event as it stands: to come (projected),
 * under way (players left, level, average stack, the money), or over (entries,
 * prize pool, the winner and the winning hand, your results). Every entry,
 * re-entries included, is made here.
 *
 * The world plays on in the background (series/catcher.ts): the events you're
 * not in are caught up to the clock on a worker of their own, while you watch
 * and while you play. Registering brings only your event to the moment you sit
 * down; a skip brings every event, with a progress popup.
 */
import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { EventDef } from "../events/library";
import { levelLengthMs, levelStartMs } from "../game/session";
import type { Player } from "../players/createPlayer";
import { bracketLateMs, payoutsFor, totalEntries, canReEnter, canRegister, entriesOf, flightLateReg, flightLetter, flightLevels, latestEntry, pendingEntryMs, reEnter, registerLate, tournamentClock, type Tournament } from "../game/tournament";
import { eventOptions } from "../events/library";
import { cantAfford, finishEvent, isBusto, pendingEvent, pendingOf, resultKey, type CalendarEvent, type Career, type EntryOutcome, type ReEntryChoice } from "../career/career";
import { gridOf, type HandRow } from "../career/handRows";
import { loadEventHands, saveEventHands } from "../career/handStore";
import { clockAt, fieldInit, HERO, heroFinishes, heroOutForGood, liveSummary, seriesTimeOf, startEvent, timesOf, withPartner, type FinalSummary, type LiveSummary } from "../series/world";
import { isTagTeam } from "../events/library";
import { overlap } from "../series/timetable";
import { PartnerPicker } from "./PartnerPicker";
import { dropTableLeftovers, loadWorld, newWorld, releaseLostSeats, seriesOver, withNewEvents, worldEvents, type World, type WorldEvent } from "../series/store";
import { anyBehind, catchUpNow, currentWorld, drawForTable, flushWorld, kick, openWorld, patchEvent, patchWorld, setHeroClock, startCatcher, subscribeCatcher, subscribeWorld, type CatcherStatus } from "../series/catcher";
import { isFree, standIn, tableHorizon } from "../series/draw";
import { poyEligible, poyFromWorld, poySeason } from "../series/poy";
import { PlayerOfYear } from "./PlayerOfYear";
import { PoyCeremony } from "./PoyCeremony";
import { clockParts, type EventTimes } from "../series/timetable";
import type { BotStats } from "../bots/skillStats";
import { EventDashboard, LiveEventView } from "./EventDashboard";
import { structureDays } from "../series/structureDays";
import { Structure } from "./Structure";
import { estimatedCashLevel } from "../events/cashing";
import { isStudGame } from "../engine/games";
import { createPortal } from "react-dom";

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const count = (n: number) => Math.round(n).toLocaleString("en-US");
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
const title = (name: string) => name.replace(/^#\d+\s*/, "");
const ordinalOf = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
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

/** The saved event you're seated in. `quick`: a Quick Tournament, which is not the series' own event of that number. */
interface Seat {
  readonly eventNumber: number | null;
  readonly eventName: string;
  readonly quick?: boolean;
}

export function SeriesScreen({
  careerKey,
  careerSeed,
  heroName,
  heroCountry,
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
  /** Your country (Tag Team partner suggestions). */
  heroCountry: string;
  career: Career;
  events: readonly EventDef[];
  calendar: readonly CalendarEvent[];
  pool: readonly Player[];
  /** The event you're alive in (from its save), if any: the clock waits and you can't register elsewhere. */
  alive: Seat | null;
  onPlay: (start: WorldStart) => void;
  onContinue: () => void;
  onCareer: () => void;
  changeCareer: (change: (c: Career) => Career) => Career | null;
}) {
  const byId = useMemo(() => new Map(pool.map((p) => [p.id, p])), [pool]);
  const playable = useMemo(() => worldEvents(events), [events]);
  const defOf = (n: number) => events.find((e) => e.number === n);
  const [world, setWorld] = useState<World | null>(() => currentWorld(careerKey));
  const worldRef = useRef<World | null>(world);
  useEffect(
    () =>
      subscribeWorld((w) => {
        worldRef.current = w;
        setWorld(w);
      }),
    [],
  );
  const [busy, setBusy] = useState<Busy | null>(null);
  /** The popup put away: the catch-up carries on, the schedule is usable meanwhile. */
  const [hidden, setHidden] = useState(false);
  const [picking, setPicking] = useState<number | null>(null);
  /** Tag Team: registering, waiting for you to pick your partner. */
  const [partnerFor, setPartnerFor] = useState<{ e: EventDef; entryMs: number | null; flight?: number } | null>(null);
  /** The finished event whose dashboard is open. */
  const [reviewing, setReviewing] = useState<number | null>(null);
  /** An event still to come whose structure is open. */
  const [structureOf, setStructureOf] = useState<number | null>(null);
  /** An event under way whose current state is open (it becomes its review once it's over). */
  const [watching, setWatching] = useState<number | null>(null);
  const [catching, setCatching] = useState<CatcherStatus | null>(null);
  /** The Player of the Year standings are open. */
  const [poyOpen, setPoyOpen] = useState(false);
  // The race, worked out again only when an event's state changes (not every tick of the clock).
  const poy = useMemo(() => (world ? poyFromWorld(world, playable) : null), [world?.events, playable]);
  const poyName = (r: { id: number; hero: boolean }) => {
    if (r.hero) return heroName;
    const p = byId.get(r.id);
    return p ? `${p.firstName} ${p.lastName}` : `Player ${r.id}`;
  };
  const poyWho = (r: { id: number; hero: boolean }) => (r.hero ? { name: heroName, country: heroCountry } : { name: poyName(r), country: byId.get(r.id)?.country });
  /** The Player of the Year ceremony is showing. */
  const [ceremony, setCeremony] = useState(false);
  const over = !!world && seriesOver(world);
  // When the series is over: the race goes into the career at once (your bracelet with it), and the ceremony plays, once.
  useEffect(() => {
    if (!over || !world || !poy?.rows.length) return;
    const year = poySeason(world.season, poy, (id) => poyWho({ id, hero: id === HERO }));
    if (year) changeCareer((c) => (c.poy?.some((y) => y.season === world.season && y.winnerPoints === year.winnerPoints && y.heroRank === year.heroRank) ? c : { ...c, poy: [...(c.poy ?? []).filter((y) => y.season !== world.season), year] }));
    const seen = `poy-ceremony:${careerKey}:${world.season}`;
    try {
      if (localStorage.getItem(seen)) return;
      localStorage.setItem(seen, "1");
    } catch {
      // No storage: it just shows each time.
    }
    setCeremony(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [over, world?.season, poy]);
  useEffect(() => subscribeCatcher(setCatching), []);
  const season = career.season;

  // Load (or start) this career's series; the catcher plays its events on from then on.
  useEffect(() => {
    let live = true;
    const begin = (found: World) => {
      // Events still marked as yours with no table to go back to play on without you.
      const w = releaseLostSeats(found, alive && !alive.quick ? alive.eventNumber : null);
      openWorld(careerKey, w);
      if (w !== found) void flushWorld();
      startCatcher({ careerKey, playable, pool, byId });
      void tidy();
      // Back from a table (or just opened): everything is brought up to now before you carry on.
      if (!alive && anyBehind(careerKey, w.clock)) void runWithPopup(w.clock, `Catching the series up to ${dateOnly(w.clock)}, ${clockOnly(w.clock)}`);
    };
    const inMemory = currentWorld(careerKey);
    if (inMemory && inMemory.season === season) begin(inMemory);
    else
      void loadWorld(careerKey).then((w) => {
        if (!live) return;
        const seedOf = (n: number) => eventSeedFor(careerSeed, season, n);
        const fresh = !w || w.season !== season ? newWorld(events, pool, season, careerSeed, seedOf) : withNewEvents(w, events, pool, careerSeed, seedOf);
        begin(fresh);
        if (fresh !== w) void flushWorld();
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [careerKey, season]);

  // The clock ticks a second a second, unless you're alive in an event or a catch-up you asked for is running.
  useEffect(() => {
    if (!world || alive || busy) return;
    const timer = window.setInterval(() => {
      patchWorld(careerKey, (w) => ({ ...w, clock: w.clock + 1000 }));
      kick();
    }, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!world, alive, busy]);

  // Leaving the schedule: save where things stand (the catcher carries on).
  useEffect(() => () => void flushWorld(), []);

  // Your results go into your career as soon as your finish is settled: out for good once
  // registration has closed (your place and prize are final then), not when the event ends.
  useEffect(() => {
    if (!world) return;
    for (const e of playable) {
      const ev = world.events[e.number];
      if (!ev?.hero || ev.recorded) continue;
      const settled = ev.final ? ev.final.yours : ev.tour && !ev.heroAlive && heroOutForGood(ev.tour) ? heroFinishes(ev.tour) : null;
      if (settled) {
        const stored = recordResults(e, ev, settled, ev.final?.entries ?? ev.tour!.players.length);
        patchEvent(careerKey, { ...ev, recorded: true }, true);
        void stored.then((ok) => ok && letGo(e.number, true));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [world]);

  /** Your result in event `n` is in your career: what the event kept from your table can go. */
  const letGo = (n: number, handsStored: boolean) =>
    patchWorld(careerKey, (w) => {
      const ev = w.events[n];
      const lighter = ev && dropTableLeftovers(ev, handsStored);
      return !ev || lighter === ev ? w : { ...w, events: { ...w.events, [n]: lighter! } };
    });

  /** Series saved before finished events let go of their table: done now, after making sure your hands are in your career's own storage. */
  const tidy = async () => {
    const w = currentWorld(careerKey);
    if (!w) return;
    const profileId = careerKey.split(":")[0]!;
    for (const ev of Object.values(w.events)) {
      if (!ev.hero || !ev.recorded || ev.heroAlive) continue;
      const rows = (ev.hero.rows as HandRow[] | undefined) ?? [];
      const results = career.results.filter((r) => r.season === w.season && r.eventNumber === ev.number);
      // Every hand needs a result to be stored under.
      let stored = rows.every((x) => results.some((r) => !r.entry || r.entry === x.entry));
      for (const r of results) {
        const mine = r.entry ? rows.filter((x) => x.entry === r.entry) : rows;
        if (!mine.length || (await loadEventHands(profileId, resultKey(r))).length >= mine.length) continue;
        stored = (await saveEventHands(profileId, resultKey(r), mine)) && stored;
      }
      letGo(ev.number, stored);
    }
  };

  /** A catch-up you asked for, with the popup. */
  const runWithPopup = async (until: number, label: string, only?: number[]) => {
    setBusy({ label, step: 0, steps: 1, frac: 0 });
    setHidden(false);
    try {
      await catchUpNow(until, only, (p) => {
        const def = defOf(p.eventNumber);
        setBusy({
          label,
          step: p.step,
          steps: p.steps,
          event: def ? `#${def.number} ${title(def.name)}` : undefined,
          detail: p.progress ? `${count(p.progress.playersLeft)} players left of ${count(p.progress.entries)} entries · ${count(p.progress.handsDealt)} hands dealt` : "Shuffling up and dealing",
          frac: p.frac,
        });
      });
    } finally {
      setBusy(null);
    }
  };

  /** An event is over and you played it: each entry's result goes into your career. True once its hands are stored there too. */
  const recordResults = async (e: EventDef, ev: WorldEvent, yours: FinalSummary["yours"], fieldSize: number): Promise<boolean> => {
    const hero = ev.hero as { entries?: Map<number, BotStats>; rows?: HandRow[]; reEntryChoices?: ReEntryChoice[]; tourPlayers?: { id: number; entry: number }[] } | undefined;
    const rows = hero?.rows ?? [];
    const perEntry: EntryOutcome[] = yours.map((y, i) => {
      const hands = rows.filter((r) => r.entry === y.entry);
      const entryId = hero?.tourPlayers?.find((p) => p.entry === y.entry)?.id;
      return {
        place: y.place,
        prize: y.prize,
        bounties: y.bounties,
        stats: entryId !== undefined ? hero?.entries?.get(entryId) : undefined,
        grid: hands.length ? gridOf(hands) : undefined,
        hands,
        reEntryChoices: i === yours.length - 1 ? hero?.reEntryChoices : undefined,
      };
    });
    if (!pendingEvent(career, e.number)) return false;
    const updated = changeCareer((c) => finishEvent(c, { eventNumber: e.number, place: yours[yours.length - 1]?.place ?? null, prize: 0, fieldSize, tableMax: e.tableMax, perEntry }));
    if (!updated) return false;
    const fresh = updated.results.slice(-perEntry.length);
    const saves = await Promise.all(fresh.map((r, i) => saveEventHands(careerKey.split(":")[0]!, resultKey(r), perEntry[i]!.hands ?? [])));
    return saves.every(Boolean);
  };

  /**
   * Register (or re-enter): moves the clock to when you sit down, brings your
   * event (only) to that moment, pays, and seats you. The other events catch up
   * in the background, while you play.
   */
  const register = async (e: EventDef, entryMs: number | null, chosenFlight?: number, partner?: Player) => {
    const w = worldRef.current!;
    const times = timesOf(e, w.season)!;
    // Tag Team: you pay half the buy-in (your partner pays the other half), and pick your partner first.
    const buyIn = e.buyIn * (isTagTeam(e) ? 0.5 : 1);
    const why = cantAfford(career, buyIn);
    if (why) return window.alert(why);
    if (isTagTeam(e) && !partner && entriesOf(w.events[e.number]?.tour ?? { players: [], arrivals: [] }, HERO) === 0) {
      setPartnerFor({ e, entryMs, flight: chosenFlight });
      return;
    }
    // Flights on their own dates: the one chosen, else the first still open (now, or the next to start).
    const flight = times.flightStarts ? (chosenFlight ?? openFlights(e, times, w.clock)[0] ?? 0) : undefined;
    const startOf = flight === undefined ? times.dayStarts[0]! : times.flightStarts![flight]!;
    const target = entryMs === null ? Math.max(w.clock, flight === undefined ? w.clock : startOf) : Math.max(w.clock, startOf + entryMs);
    if (target > w.clock) patchWorld(careerKey, (x) => ({ ...x, clock: Math.max(x.clock, target) }));
    await runWithPopup(target, `Getting you to #${e.number} ${title(e.name)}: ${dateOnly(target)}, ${clockOnly(target)}`, [e.number]);
    const now = worldRef.current!;
    let ev = now.events[e.number]!;
    if (!ev.tour) {
      const opponents = now.drawn ? [] : (now.fields[e.number] ?? []).map((id) => byId.get(id)!);
      ev = { ...ev, tour: startEvent(e, ev.seed, "You", opponents, !!now.drawn), banks: [] };
    }
    // Everyone due to sit down through the event's day is drawn now (your table runs that far between visits to the series).
    const tour = drawForTable(careerKey, e, ev.tour!, tableHorizon(ev.tour!, times), pool, byId)?.tour ?? ev.tour!;
    const at = flight === undefined ? clockAt(tour, times, target) : Math.max(0, target - startOf);
    const first = entriesOf(tour, HERO) === 0;
    if (first ? !canRegister(tour, HERO, flight) : !canReEnter(tour, HERO, flight)) return window.alert("Registration has closed for this event.");
    // The world started the event with a stand-in for your name: yours goes in as you register.
    let named: Tournament = { ...tour, options: { ...tour.options, names: [heroName, ...tour.options.names.slice(1)] }, players: tour.players.map((p) => (p.person === HERO ? { ...p, name: p.entry > 1 ? `${heroName} #${p.entry}` : heroName } : p)) };
    let field = worldRef.current!.fields[e.number] ?? [];
    if (partner && first) {
      // Your partner takes the seat kept for them in the field (and, drawing as players come free, is busy in this event from now).
      const joined = withPartner(named, field, partner, heroName);
      named = joined.tour;
      field = Array.from(joined.field, (id) => id ?? 0);
      patchWorld(careerKey, (x) => ({ ...x, fields: { ...x.fields, [e.number]: field }, ...(x.drawn ? { busy: { ...x.busy, [partner.id]: e.number } } : {}) }));
    }
    const seated = first ? registerLate(named, HERO, at, flight) : reEnter(named, HERO, at, flight);
    changeCareer((c) => {
      const pay = { number: e.number, name: e.name, buyIn, date: new Date(times.from).toISOString().slice(0, 10) };
      const owe = c.bankroll - buyIn;
      if (owe < 0) return c;
      const list = pendingOf(c);
      const open = list.find((a) => a.eventNumber === e.number);
      const pending = open ? list.map((a) => (a === open ? { ...a, entries: a.entries + 1 } : a)) : [...list, { eventNumber: e.number, eventName: e.name, date: pay.date, buyIn, entries: 1, startedAt: Date.now() }];
      return { ...c, bankroll: owe, pending, active: undefined };
    });
    const next: WorldEvent = { ...ev, tour: seated, heroAlive: true };
    patchEvent(careerKey, next);
    await flushWorld();
    setHeroClock(target);
    onPlay({ event: e, tour: seated, banks: (ev.banks ?? []).slice(), opponents: field.map((id) => byId.get(id) ?? standIn(pool[0]!)), hero: ev.hero?.feed ? ev.hero : undefined });
  };

  /** Moves the clock on (when you choose to let time pass) and catches every event up. */
  const skipTo = async (to: number) => {
    const w = worldRef.current;
    if (!w || to <= w.clock) return;
    patchWorld(careerKey, (x) => ({ ...x, clock: Math.max(x.clock, to) }));
    await runWithPopup(to, `Running the series to ${dateOnly(to)}, ${clockOnly(to)}`);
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
  // Running and coming events first, by date; the finished ones after them, in the same order.
  const finished = ({ c, times }: (typeof dated)[number]) => (c.playable ? !!world.events[c.number]?.final : !!times && times.to <= world.clock);
  dated.sort((a, b) => Number(finished(a)) - Number(finished(b)));
  const firstFinished = dated.findIndex(finished);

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
          {seriesOver(world) && !pendingOf(career).length && !alive && (
            <button
              className="btn btn-raise"
              onClick={() =>
                changeCareer((c) => {
                  // The race's final standings go into the career before the next series starts (it replaces this one).
                  const year = poy ? poySeason(world.season, poy, (id) => (id === HERO ? { name: heroName, country: heroCountry } : { name: poyName({ id, hero: false }), country: byId.get(id)?.country })) : null;
                  const kept = (c.poy ?? []).filter((y) => y.season !== world.season);
                  return { ...c, season: c.season + 1, ...(year ? { poy: [...kept, year] } : {}) };
                })
              }
            >
              Series over: on to {2027 + world.season} →
            </button>
          )}
        </div>
      </div>

      {poy && (
        <button className={`poy-strip${over && poy.rows[0] ? " poy-strip-over" : ""}`} onClick={() => (over && poy.rows[0] ? setCeremony(true) : setPoyOpen(true))}>
          <span>🏆 Player of the Year</span>
          {poy.rows[0] ? (
            <span>
              {seriesOver(world) ? "Winner" : "Leader"}: <b>{poyName(poy.rows[0])}</b> {Math.round(poy.rows[0].points).toLocaleString("en-US")}
            </span>
          ) : (
            <span className="poy-strip-you">starts when the first event ends</span>
          )}
          {(() => {
            const at = poy.rows.findIndex((r) => r.hero);
            return at >= 0 ? (
              <span className="poy-strip-you">
                You: {ordinalOf(at + 1)}, {Math.round(poy.rows[at]!.points).toLocaleString("en-US")} points
              </span>
            ) : null;
          })()}
          <span className="poy-strip-go">{over && poy.rows[0] ? "Watch the ceremony →" : "Standings →"}</span>
        </button>
      )}
      {poyOpen && poy && (
        <PlayerOfYear
          year={2026 + world.season}
          standings={poy}
          events={playable}
          eventsLeft={playable.filter((e) => poyEligible(e) && !world.events[e.number]?.final).length}
          byId={byId}
          heroName={heroName}
          heroCountry={heroCountry}
          onCeremony={over && poy.rows[0] ? () => (setPoyOpen(false), setCeremony(true)) : undefined}
          onClose={() => setPoyOpen(false)}
        />
      )}
      {ceremony && poy && (
        <PoyCeremony
          year={2026 + world.season}
          standings={poy}
          who={poyWho}
          onStandings={() => (setCeremony(false), setPoyOpen(true))}
          onClose={() => setCeremony(false)}
        />
      )}
      {alive && (
        <button className="series-alive" onClick={onContinue}>
          You're still in <b>{title(alive.eventName)}</b>: continue →<small>The clock waits while you're alive in an event; you can't register for another until you're out.</small>
        </button>
      )}
      {broke && <p className="sched-empty finish-down">Your bankroll doesn't cover any event: see your career for a fresh start.</p>}
      {reviewing !== null && world.events[reviewing]?.final && defOf(reviewing) && timesOf(defOf(reviewing)!, world.season) && (
        <EventDashboard e={defOf(reviewing)!} ev={world.events[reviewing]!} times={timesOf(defOf(reviewing)!, world.season)!} career={career} profileId={careerKey.split(":")[0]!} onClose={() => setReviewing(null)} />
      )}
      {watching !== null &&
        (() => {
          const ev = world.events[watching];
          const def = defOf(watching);
          const times = def ? timesOf(def, world.season) : null;
          if (!ev || !def || !times) return null;
          const close = () => setWatching(null);
          if (ev.final) return <EventDashboard e={def} ev={ev} times={times} career={career} profileId={careerKey.split(":")[0]!} onClose={close} />;
          if (!ev.tour) return null;
          return <LiveEventView e={def} ev={ev} live={liveSummary(ev.tour, world.clock, times)} times={times} onClose={close} />;
        })()}
      {structureOf !== null && defOf(structureOf) && <FutureStructure e={defOf(structureOf)!} times={timesOf(defOf(structureOf)!, world.season)} onClose={() => setStructureOf(null)} />}
      {busy && !hidden && <BusyPopup busy={busy} onHide={() => setHidden(true)} />}
      {partnerFor &&
        (() => {
          // Anyone not already playing this event (bar the seat kept for your partner) or one whose days overlap it.
          const times = timesOf(partnerFor.e, world.season);
          const field = world.fields[partnerFor.e.number] ?? [];
          const offset = totalEntries({ ...eventOptions(partnerFor.e), seed: world.events[partnerFor.e.number]?.seed ?? 1 });
          const busyIds = new Set<number>();
          for (const other of playable) {
            const ot = timesOf(other, world.season);
            if (!ot || !times || !overlap(ot, times)) continue;
            for (const id of world.fields[other.number] ?? []) busyIds.add(id);
          }
          const kept = field[Math.max(0, (world.events[partnerFor.e.number]?.tour?.options.tagTeam?.offset ?? offset) - 1)];
          if (kept !== undefined) busyIds.delete(kept);
          // Drawing as players come free: anyone not in an event now (and not already in this one).
          const inThis = new Set(field);
          const candidates = world.drawn ? pool.filter((p) => isFree(world, p.id, world.clock) && !inThis.has(p.id)) : pool.filter((p) => !busyIds.has(p.id));
          return (
            <PartnerPicker
              candidates={candidates}
              country={heroCountry}
              seed={careerSeed ^ partnerFor.e.number}
              seeSkill={false}
              eventName={partnerFor.e.name}
              onPick={(p) => {
                const pick = partnerFor;
                setPartnerFor(null);
                void register(pick.e, pick.entryMs, pick.flight, p);
              }}
              onCancel={() => setPartnerFor(null)}
            />
          );
        })()}
      {busy && hidden && (
        <button className="series-busy-mini" onClick={() => setHidden(false)}>
          {busy.event ? `Simulating ${busy.event}` : busy.label}… {Math.round(((busy.step + busy.frac) / Math.max(1, busy.steps)) * 100)}%
        </button>
      )}

      <div className="series-list">
        {dated.map(({ c, def, times }, i) => [
          i === firstFinished && (
            <div key="finished" className="series-divider">
              Finished events
            </div>
          ),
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
              simulating={catching?.eventNumber === c.number}
              onReview={() => setReviewing(c.number)}
              onWatch={() => setWatching(c.number)}
              onStructure={() => setStructureOf(c.number)}
              onReturn={onContinue}
              onPick={() => setPicking(picking === c.number ? null : c.number)}
              onRegister={(ms, flight) => {
                setPicking(null);
                void register(def, ms, flight);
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
        ])}
      </div>
    </div>
  );
}

/**
 * An event still to come: its structure as the sheet has it, with the payouts
 * projected on its expected entries, where each day ends, when registration
 * closes and when the money should come.
 */
function FutureStructure({ e, times, onClose }: { e: EventDef; times: EventTimes | null; onClose: () => void }) {
  const o = eventOptions(e);
  const payouts = payoutsFor(e.expectedEntries, e.buyIn, o);
  // Each day's end, from the sheet's levels per day (a day that ends at a player count says so).
  // `e.days` lists only the days that end (parseDays drops the closing "Winner"), so every one gets an end.
  const dayEnds: { day: number; afterLevel?: number; players?: number; done: boolean }[] = [];
  let at: number | null = 0;
  e.days.forEach((d, i) => {
    const afterLevel: number | undefined = at !== null && d.levels !== undefined ? at + d.levels : undefined;
    dayEnds.push({ day: i + 1, ...(afterLevel !== undefined ? { afterLevel } : {}), ...(d.playersLeft !== undefined ? { players: d.playersLeft } : {}), done: false });
    at = afterLevel ?? null;
  });
  const cash = estimatedCashLevel(e);
  const minutes = (e.levels[0]?.ms ?? 60 * 60_000) / 60_000;
  return createPortal(
    <Structure
      levels={e.levels}
      current={-1}
      levelMinutes={minutes}
      handsPerLevel={0}
      timeLeft={null}
      payouts={payouts}
      buyIn={e.buyIn}
      entries={e.expectedEntries}
      projected
      winners={[]}
      dayEnds={dayEnds}
      days={structureDays(o, dayEnds, times)}
      registrationEnd={e.lateRegCloseLevel > 0 ? { afterLevel: e.lateRegCloseLevel, done: false } : undefined}
      cashing={cash !== null ? { level: cash, done: false, paid: payouts.length } : undefined}
      limit={!!o.limit}
      stud={isStudGame(o.game)}
      note={`#${e.number} ${title(e.name)}${times ? ` · starts ${dateOnly(times.from)}, ${clockOnly(times.from)}` : ""} · ${count(e.startingStack)} chips · about ${count(e.expectedEntries)} entries expected`}
      blinds={(n) => count(n)}
      units={money}
      ordinal={ordinal}
      onClose={onClose}
    />,
    document.body,
  );
}

/** The same seed for an event every time in a career (`eventSeed` in world.ts). */
function eventSeedFor(careerSeed: number, season: number, n: number) {
  return ((careerSeed ^ Math.imul(season + 1, 0x9e3779b9) ^ Math.imul(n, 0x85ebca6b)) >>> 0) || 1;
}

/**
 * A tile is drawn again only when something it shows can have changed: its own
 * event, your career, the flags passed in, or (while the event is under way,
 * for the registration countdown) the clock. Forty-odd tiles redrawn every
 * second of the clock was most of the schedule's work.
 */
const EventTile = memo(EventTileView, (a, b) => {
  if (a.e !== b.e || a.career !== b.career || a.alive?.eventNumber !== b.alive?.eventNumber || a.alive?.quick !== b.alive?.quick || (a.alive === null) !== (b.alive === null)) return false;
  if (a.times.from !== b.times.from) return false;
  if (a.picking !== b.picking || a.disabled !== b.disabled || a.simulating !== b.simulating) return false;
  const n = a.e.number;
  const ev = b.world.events[n];
  if (a.world.events[n] !== ev || a.world.season !== b.world.season) return false;
  if (ev?.tour && !ev.final) return a.world.clock === b.world.clock;
  // Not started or over: only crossing the start matters.
  return a.world.clock >= a.times.from === b.world.clock >= b.times.from;
});

/** One of your entries' finish: "Entry 1: 24th out of 250 ($10,000)". */
function EntryFinish({ y, of, soFar = false }: { y: FinalSummary["yours"][number]; of: number; soFar?: boolean }) {
  const extras = [y.prize ? money(y.prize) : "", y.bounties ? `${money(y.bounties)} in bounties` : ""].filter(Boolean);
  return (
    <span className={y.prize ? "finish-up" : ""}>
      Entry {y.entry}: {ordinal(y.place)} out of {count(of)}
      {soFar ? " so far" : ""}
      {extras.length ? ` (${extras.join(", ")})` : ""}
    </span>
  );
}

function EventTileView({
  e,
  times,
  world,
  career,
  alive,
  picking,
  disabled,
  simulating,
  onPick,
  onRegister,
  onReview,
  onWatch,
  onStructure,
  onReturn,
}: {
  e: EventDef;
  times: EventTimes;
  world: World;
  career: Career;
  alive: Seat | null;
  picking: boolean;
  disabled: boolean;
  /** The background catcher is playing this event right now. */
  simulating: boolean;
  onPick: () => void;
  /** Open the finished event's dashboard. */
  onReview: () => void;
  /** Open the event's current state while it's under way. */
  onWatch: () => void;
  /** Open the structure of an event still to come. */
  onStructure: () => void;
  onRegister: (entryMs: number | null, flight?: number) => void;
  /** Back to your seat in this event. */
  onReturn: () => void;
}) {
  const ev = world.events[e.number];
  const tour = ev?.tour;
  const started = world.clock >= times.from && !!tour;
  const live: LiveSummary | null = tour && started ? liveSummary(tour, world.clock, times) : null;
  const final: FinalSummary | null = ev?.final ?? null;
  // Behind the series clock: the catcher is bringing it up (it shows where it has got to).
  const catchingUp = !!live && !live.bagged && !alive && world.clock - seriesTimeOf(tour!, times) > 120_000;
  const mine = tour ? entriesOf(tour, HERO) : (ev?.final?.yours.length ?? 0);
  const maxEntries = (e.reEntries === Infinity ? Infinity : e.reEntries + 1);
  const left = maxEntries === Infinity ? Infinity : Math.max(0, maxEntries - mine);
  const heroSeated = tour ? (() => {
    const id = latestEntry(tour, HERO);
    return (id >= 0 && tour.players[id]!.stack > 0) || pendingEntryMs(tour, HERO) !== null;
  })() : false;
  // Your table is there to go back to (a seat left behind has none: it folds until it's out).
  const hasTable = !!alive && !alive.quick && alive.eventNumber === e.number;
  const lateClose = tour?.options.lateRegistration?.closeMs ?? levelStartMs({ levels: e.levels }, e.lateRegCloseLevel);
  const flightsOpen = times.flightStarts ? openFlights(e, times, world.clock) : null;
  const regOpen = !final && (flightsOpen ? flightsOpen.length > 0 && (!tour || tour.registrationOpen) : !tour || (tour.registrationOpen && tournamentClock(tour) < lateClose));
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
            <span className="series-live-dot">Live · Day {live!.day}{live!.lane ?? ""}</span>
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
        {e.bounty && (
          <span className="series-bounty" title={e.bounty.kind === "knockout" ? "Paid in cash to whoever knocks a player out, on top of the prize pool" : "From Day 2, every knockout draws a random envelope from the bounty pool"}>
            {e.bounty.kind === "knockout" ? `${money(e.bounty.amount)} bounty on every player` : `${money(e.bounty.amount)} of each buy-in to mystery bounties (from Day ${e.bounty.fromDay ?? 2})`}
          </span>
        )}
      </div>

      {status === "soon" && (
        <div className="series-stats series-stats-open" onClick={onStructure} title="See the structure: blind levels, days, late registration, the money and projected payouts">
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
          <button className="sit-chip series-review" onClick={onStructure}>
            Structure →
          </button>
        </div>
      )}

      {live && (
        <div className="series-stats series-stats-open" onClick={onWatch} title="See where this event stands: chip counts, eliminations and hands so far">
          <span>
            <b>{count(live.playersLeft)}</b> left of {count(live.entries)}
          </span>
          <span>
            Level <b>{live.level}</b>
            {live.bagged ? " (bagged for the night)" : ""}
            {catchingUp && <span className="series-catching">{simulating ? " · simulating…" : " · catching up"}</span>}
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
          <button className="sit-chip series-review" onClick={onWatch}>
            Current state →
          </button>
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
          <button className="sit-chip series-review" onClick={onReview}>
            Event review →
          </button>
        </div>
      )}

      {mine > 0 && (
        <div className="series-yours">
          {final ? (
            final.yours.map((y) => <EntryFinish key={y.entry} y={y} of={final.entries} />)
          ) : (
            <>
              {/* Entries already out: the place counts the field so far while registration is open, and the prize waits for it to close. */}
              {tour &&
                heroFinishes(tour)
                  .filter((y) => tour.bustOrder.includes(tour.players.findIndex((p) => p.person === HERO && p.entry === y.entry)))
                  .map((y) => <EntryFinish key={y.entry} y={tour.registrationOpen ? { entry: y.entry, place: y.place, prize: 0, ...(y.bounties ? { bounties: y.bounties } : {}) } : y} of={live?.entries ?? tour.players.length} soFar={tour.registrationOpen} />)}
              {tour &&
                (() => {
                  // The entry still to play: in, with its chips and place, or booked to sit down later.
                  const id = latestEntry(tour, HERO);
                  const p = id >= 0 ? tour.players[id] : undefined;
                  if (p && p.stack > 0) {
                    const ahead = tour.players.filter((q) => q.stack > p.stack).length;
                    const bb = live?.bigBlind;
                    return (
                      <span>
                        Entry {p.entry}: <b>{count(p.stack)}</b> chips{bb ? ` (${Math.round(p.stack / bb)} BB)` : ""}, {ordinal(ahead + 1)} of {count(live?.playersLeft ?? tour.players.filter((q) => q.stack > 0).length)}
                      </span>
                    );
                  }
                  const due = pendingEntryMs(tour, HERO);
                  if (due === null) return null;
                  const wait = due - tournamentClock(tour);
                  return <span>Entry {entriesOf(tour, HERO)}: {wait > 0 ? `sits down in ${untilText(wait)}` : "sitting down now"}</span>;
                })()}
              {heroSeated && !hasTable ? (
                // (Just registered: your table is about to open.)
                !ev?.heroAlive && <span className="series-away">You left this seat: it folds until the blinds take its chips.</span>
              ) : heroSeated ? (
                <button className="btn btn-raise series-return" onClick={onReturn}>
                  {tour && tour.players[latestEntry(tour, HERO)]?.stack ? "Back to your table →" : "Wait for your seat →"}
                </button>
              ) : (
                regOpen && left > 0 && <span>{buyInsLeft[0]!.toUpperCase() + buyInsLeft.slice(1)}.</span>
              )}
            </>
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
      {picking && canEnter && <LaterPicker e={e} times={times} now={world.clock} fromMs={tour && started ? tournamentClock(tour) : 0} onPick={(ms, flight) => onRegister(ms, flight)} />}
    </div>
  );
}

/** Flights on their own dates whose late registration hasn't closed at series time `now`. */
function openFlights(e: EventDef, times: EventTimes, now: number): number[] {
  const o = eventOptions(e);
  // A heads-up bracket has no late registration, but each flight holds one seat open through level 1.
  const late = (f: number) => (o.bracket ? bracketLateMs(o.bracket.rounds[0]!) : (flightLateReg(o, f)?.closeMs ?? 0));
  return (times.flightStarts ?? []).flatMap((start, f) => (now < start + late(f) ? [f] : []));
}

/** Pick a later time to sit down: (a flight,) a level (from now to the end of late registration) and how far into it. */
function LaterPicker({ e, times, now, fromMs, onPick }: { e: EventDef; times: EventTimes; now: number; fromMs: number; onPick: (ms: number, flight?: number) => void }) {
  const flights = times.flightStarts ? openFlights(e, times, now) : null;
  const [flight, setFlight] = useState<number | undefined>(flights?.[0]);
  return (
    <div>
      {flights && (
        <div className="entry-levels series-flights">
          {flights.map((fl) => (
            <button key={fl} className={`entry-level${fl === flight ? " on" : ""}`} onClick={() => setFlight(fl)}>
              <span className="entry-level-n">Day 1{flightLetter(fl)}</span>
              <span className="entry-level-b">
                {dateOnly(times.flightStarts![fl]!).replace(/, \d{4}$/, "")} · {clockOnly(times.flightStarts![fl]!)}
              </span>
            </button>
          ))}
        </div>
      )}
      <LevelPicker
        key={flight ?? -1}
        e={e}
        clockOf={flight === undefined ? { levels: e.levels } : flightLevels(eventOptions(e), flight)}
        fromMs={flight === undefined ? fromMs : Math.max(0, now - times.flightStarts![flight]!)}
        onPick={(ms) => onPick(ms, flight)}
      />
    </div>
  );
}

function LevelPicker({ e, clockOf, fromMs, onPick }: { e: EventDef; clockOf: { levels: EventDef["levels"]; levelMs?: number }; fromMs: number; onPick: (ms: number) => void }) {
  const last = Math.max(1, Math.min(e.lateRegCloseLevel, e.levels.length));
  const firstLevel = Math.max(1, levelNumber(clockOf, fromMs));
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

function levelNumber(clockOf: { levels: EventDef["levels"]; levelMs?: number }, clockMs: number): number {
  let lv = 1;
  while (lv < clockOf.levels.length && levelStartMs(clockOf, lv) <= clockMs) lv++;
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
function BusyPopup({ busy, onHide }: { busy: Busy; onHide: () => void }) {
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
        <button className="sit-chip series-busy-hide" onClick={onHide}>Keep going in the background</button>
      </div>
    </div>
  );
}

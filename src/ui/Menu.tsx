/**
 * The front of the game. The main menu has four places to go:
 * - Career Mode: choose (or create) your player, then their own world: the
 *   live series, their bankroll, their results.
 * - Quick Tournament: any playable event, straight to the table, outside any
 *   career (no buy-in, no result).
 * - Quick Game: coming soon.
 * - Options: every setting in the game (the same panel opens at the table).
 * Continue sits on top when an event is saved.
 */
import { Rules } from "./Rules";
import { BlackjackStats } from "./BlackjackStats";
import type { BlackjackSetup } from "./Blackjack";
import { ENTRY, FIELD, PRIZE_POOL } from "../blackjack/tournament";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import type { EventDef } from "../events/library";
import { isLocalEvent, PLAYABLE_GAMES, rulesOf } from "../events/library";
import { levelLengthMs, levelStartMs } from "../game/session";
import type { SavedGame } from "./App";
import type { Player } from "../players/createPlayer";
import { finishEvent, isBusto, pendingOf, newCareer, type CalendarEvent, type Career } from "../career/career";
import { CareerScreen, GameOver } from "./Career";
import { UserStatsScreen } from "./UserStats";
import { SeriesScreen, type WorldStart } from "./Series";
import { careerNotesKey } from "./notes";
import { clearCareerHands } from "../career/handStore";
import { OptionsPanel } from "./OptionsPanel";
import { readOptions, readQuality, saveOption, saveQuality, type Options } from "./options";
import { QUALITIES, type Quality } from "../players/field";
import { hasOptionalAnte, quickGames, type QuickGameDef, type QuickGameSetup } from "../events/quickGames";
import { addProfile, BANKROLLS, careerOf, DEFAULT_BANKROLL, DEFAULT_PROFILE, deleteProfile, profileById, updateCareer, fullName, lastProfileId, loadProfiles, NATIONALITIES, nationalityCode, plateStyle, rememberLast, type Profile } from "./profiles";

type Screen = "title" | "profiles" | "create" | "events" | "entry" | "career" | "options" | "quick" | "quickGame" | "userStats";

/** Quick Tournament's game families, by the sheet's game code. */
const FAMILY: Record<string, string> = {
  NLH: "Hold'em", "NLH HU": "Hold'em", "NLH TAG TEAM": "Hold'em", LHE: "Hold'em",
  PLO: "Omaha", "PLO BOMB POT": "Omaha", "PLO DB": "Omaha", "PLO5 DB": "Omaha", PLO8: "Omaha", O8: "Omaha", "BIG O": "Omaha", PLO5: "Omaha",
  STUD: "Stud", STUD8: "Stud", RAZZ: "Stud",
  BADUGI: "Draw", "27NL": "Draw", "27TD": "Draw", A5TD: "Draw", "TRIPLE DRAW MIX": "Draw",
  HORSE: "Mixed", TORSE: "Mixed", "O8/STUD8": "Mixed", "MIXED OMAHA": "Mixed", "NLH/PLO": "Mixed", "PLO/NLH": "Mixed", "8-GAME": "Mixed", "9-GAME": "Mixed", PPC: "Mixed", "BIG BET MIX": "Mixed",
  "DEALERS CHOICE": "Mixed", "PICK YOUR PLO": "Mixed",
};
const FAMILIES = ["All", "Hold'em", "Omaha", "Stud", "Draw", "Mixed", "Casino"] as const;
const PRICES = [
  { label: "Any buy-in", ok: () => true },
  { label: "Under $1,500", ok: (b: number) => b < 1500 },
  { label: "$1,500 – $3,000", ok: (b: number) => b >= 1500 && b <= 3000 },
  { label: "$5,000 – $10,000", ok: (b: number) => b >= 5000 && b <= 10000 },
  { label: "$25,000 and up", ok: (b: number) => b >= 25000 },
] as const;
const quickPlayable = (e: EventDef) => e.levels.length > 0 && (e.game === "NLH HU" ? !!e.rounds : PLAYABLE_GAMES.has(e.game));

/** Ready-made plate colours: [primary, secondary]. */
const SWATCHES: [string, string][] = [
  ["#3f86e0", "#6fa6ee"], ["#b3261e", "#ffb4a8"], ["#1f7a4d", "#7fe0a8"], ["#6a3fbf", "#c9a7ff"], ["#d9a521", "#fff0a6"],
  ["#111317", "#c9ccd3"], ["#e0e3e8", "#3c4352"], ["#d4572a", "#ffd0b5"], ["#0f7c86", "#7fe5ee"], ["#8a1f5c", "#ff9fd4"],
];

const clock = (ms: number) => {
  const m = Math.round(ms / 60_000);
  return m < 60 ? `${m} min in` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m in`;
};

/** Pick a level (through late registration), then how far into it you sit down. */
function EntryPicker({ event: e, onPick }: { event: EventDef; onPick: (ms: number) => void }) {
  const clockOf = { levels: e.levels };
  const last = Math.max(1, Math.min(e.lateRegCloseLevel, e.levels.length));
  const [level, setLevel] = useState(1);
  const [minute, setMinute] = useState(0);
  const length = Math.round(levelLengthMs(clockOf, level - 1) / 60_000);
  // The last level closes at its end: the latest seat is a minute before.
  const maxMinute = Math.max(0, length - 1);
  const into = Math.min(minute, maxMinute);
  const ms = levelStartMs(clockOf, level - 1) + into * 60_000;
  const bb = e.levels[level - 1]!.bigBlind;
  const steps = [0, 5, 10, 15, 20, 30, 40, 45, 50, 55].filter((m) => m <= maxMinute);
  if (!steps.includes(maxMinute)) steps.push(maxMinute);
  return (
    <div className="entry-picker">
      <div className="entry-levels">
        {Array.from({ length: last }, (_, k) => k + 1).map((lv) => (
          <button key={lv} className={`entry-level${lv === level ? " on" : ""}`} onClick={() => setLevel(lv)}>
            <span className="entry-level-n">Level {lv}</span>
            <span className="entry-level-b">{blinds(e, lv - 1)}</span>
          </button>
        ))}
      </div>
      <div className="entry-minutes">
        <span className="entry-minutes-label">How far into level {level}?</span>
        <div className="entry-minute-steps">
          {steps.map((m) => (
            <button key={m} className={`entry-minute${m === into ? " on" : ""}`} onClick={() => setMinute(m)}>
              {m === 0 ? "Start" : m === maxMinute && level === last ? "Last call" : `${m} min`}
            </button>
          ))}
        </div>
        <input type="range" min={0} max={maxMinute} value={into} onChange={(ev) => setMinute(Number(ev.target.value))} />
      </div>
      <button className="btn btn-raise entry-go" onClick={() => onPick(ms)}>
        {ms === 0 ? "Sit down at the start" : `Register ${into} min into level ${level}`}
        <span className="entry-go-detail">
          {clock(ms)} · {Math.round(e.startingStack / bb)} big blinds
        </span>
      </button>
    </div>
  );
}

const blinds = (e: EventDef, i: number) => {
  const l = e.levels[i]!;
  return `${l.smallBlind.toLocaleString("en-US")}/${l.bigBlind.toLocaleString("en-US")}${l.ante ? ` (${l.ante.toLocaleString("en-US")})` : ""}`;
};

/** Where a saved event stands: "Day 1 · Level 4 · 312 left". */
function savedWhere(saved: SavedGame): string {
  const t = saved.tour;
  const left = t.players.filter((p) => p.stack > 0).length;
  const level = Math.max(0, ...t.tables.filter((x) => !x.broken).map((x) => x.levelIndex)) + 1;
  const days = (t.options.days?.length ?? t.options.dayLevels?.length ?? 0) > 0;
  return `${days ? `Day ${t.day} · ` : ""}Level ${level} · ${left.toLocaleString("en-US")} left`;
}

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const flag = (country: string) => nationalityCode(country) ?? "un";

/** A name plate as it looks at the table, in a profile's colours. */
function PlatePreview({ name, country, primary, secondary, line = " " }: { name: string; country: string; primary: string; secondary: string; line?: string }) {
  const style = plateStyle({ primary, secondary }) as CSSProperties;
  return (
    <div className="plate plate-hero menu-plate" style={style}>
      <div className="plate-name">
        <span className="plate-name-text">{name || "Your name"}</span>
        <span className={`fi fi-${flag(country)} flag`} title={country} />
      </div>
      <div className="plate-action">{line}</div>
    </div>
  );
}

/** Playing cards and chips drifting slowly behind the title. */
function Drift() {
  const items = useMemo(
    () =>
      Array.from({ length: 14 }, (_, i) => ({
        kind: i % 3 === 0 ? "chip" : "card",
        suit: ["♠", "♥", "♦", "♣"][i % 4]!,
        rank: ["A", "K", "Q", "J", "10", "9", "8"][i % 7]!,
        left: (i * 37) % 100,
        delay: -(i * 2.3),
        duration: 16 + (i % 5) * 3,
        rotate: ((i * 47) % 60) - 30,
        scale: 0.7 + ((i * 13) % 5) / 10,
        chip: ["#d42a2a", "#1848d6", "#2aa456", "#141518", "#f4cb1f"][i % 5]!,
      })),
    [],
  );
  return (
    <div className="menu-drift" aria-hidden="true">
      {items.map((it, i) =>
        it.kind === "card" ? (
          <div
            key={i}
            className={`menu-drift-card${it.suit === "♥" || it.suit === "♦" ? " red" : ""}`}
            style={{ left: `${it.left}%`, animationDelay: `${it.delay}s`, animationDuration: `${it.duration}s`, "--r": `${it.rotate}deg`, "--s": it.scale } as CSSProperties}
          >
            <span>{it.rank}</span>
            <span>{it.suit}</span>
          </div>
        ) : (
          <div
            key={i}
            className="menu-drift-chip"
            style={{ left: `${it.left}%`, animationDelay: `${it.delay}s`, animationDuration: `${it.duration}s`, "--c": it.chip, "--r": `${it.rotate}deg`, "--s": it.scale } as CSSProperties}
          />
        ),
      )}
    </div>
  );
}

function Logo({ small }: { small?: boolean }) {
  return (
    <div className={`menu-logo${small ? " small" : ""}`}>
      <div className="menu-logo-suits" aria-hidden="true">♠ ♥ ♦ ♣</div>
      <div className="menu-logo-name">McCade's</div>
      <div className="menu-logo-line">Series of Poker</div>
    </div>
  );
}

/** Someone has chosen a profile since the page loaded: later visits to the menu (back from a table) open on the main menu. */
let profileChosen = false;

export function Menu({
  events,
  localEvents = [],
  calendar,
  onStart,
  onQuickGame,
  onBlackjack,
  onBlackjackTournament,
  saved,
  savedReady,
  onContinue,
  initialScreen = "title",
  pool,
  onPlay,
}: {
  /** Registering from the live series: sit down at the table the world has ready. */
  onPlay?: (profile: Profile, start: WorldStart) => void;
  /** The player pool (for your scouting report); null while it loads. */
  pool?: readonly Player[] | null;
  /** Back from an event: open on the schedule (for the last player) rather than the title. */
  initialScreen?: "title" | "events" | "quick";
  events: readonly EventDef[];
  /** Quick Tournament's local events (a casino down the road): not in the series. */
  localEvents?: readonly EventDef[];
  /** Every event in the sheet, for the schedule (dated or not, playable or not). */
  calendar: readonly CalendarEvent[];
  /** Quick Tournament: `quick` plays outside the career (no buy-in, no result). */
  onStart: (profile: Profile, event: EventDef, entryMs: number, quick: boolean) => void;
  /** Quick Game: sit down at an endless table of the game you chose, against opponents of the quality you chose. */
  onQuickGame?: (profile: Profile, game: QuickGameDef, setup: QuickGameSetup, quality: Quality) => void;
  /** Blackjack (Quick Game): sit down at a Blackjack table. */
  onBlackjack?: (profile: Profile, setup: BlackjackSetup) => void;
  /** The Blackjack Tournament (Quick Tournament). */
  onBlackjackTournament?: (profile: Profile) => void;
  /** The save has been read (`saved` is known, there or not). */
  savedReady: boolean;
  /** An event in progress (saved at the end of your last hand). */
  saved?: SavedGame | null;
  onContinue?: (saved: SavedGame) => void;
}) {
  const [entering, setEntering] = useState<EventDef | null>(null);
  /** Choosing an entry time for a Quick Tournament (not a career event). */
  const [quickMode, setQuickMode] = useState(false);
  /** The Options screen's settings, saved as they change. */
  const [opts, setOpts] = useState<Options>(readOptions);
  const [quality, setQuality] = useState<Quality>(readQuality);
  const [profiles, setProfiles] = useState<Profile[]>(loadProfiles);
  const [chosen, setChosen] = useState<Profile | null>(() => profiles.find((p) => p.id === lastProfileId()) ?? null);
  // The game opens on Choose your profile; once one is chosen, the main menu.
  const [screen, setScreen] = useState<Screen>((initialScreen === "events" || initialScreen === "quick") && chosen ? initialScreen : profileChosen && chosen ? "title" : "profiles");
  const [rulesOpen, setRulesOpen] = useState(false);

  // Keyboard, as a game menu: arrow keys move between the main menu's choices; Escape goes back a screen.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (rulesOpen) {
        if (e.key === "Escape") setRulesOpen(false);
        return;
      }
      if (screen === "title" && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        const items = [...document.querySelectorAll<HTMLButtonElement>(".main-menu-who button, .main-menu button:not(:disabled)")];
        if (!items.length) return;
        e.preventDefault();
        const at = items.indexOf(document.activeElement as HTMLButtonElement);
        const n = items.length;
        items[at < 0 ? 0 : (at + (e.key === "ArrowDown" ? 1 : n - 1)) % n]!.focus();
      } else if (e.key === "Escape")
        setScreen((s) =>
          s === "career" ? "events" : s === "entry" ? (quickMode ? "quick" : "events") : s === "create" ? "profiles" : s === "profiles" && !chosen ? "profiles" : "title",
        );
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  /** Saves a change to the chosen player's career and shows it. */
  const changeCareer = (change: (c: Career) => Career): Career | null => {
    if (!chosen) return null;
    const updated = updateCareer(chosen.id, change);
    if (updated) {
      setChosen(updated);
      setProfiles(loadProfiles());
    }
    return updated?.career ?? null;
  };

  /** Choose your profile: who you are everywhere in the game. Then the main menu. */
  const pick = (p: Profile) => {
    setChosen(p);
    rememberLast(p.id);
    profileChosen = true;
    setScreen("title");
  };

  /** Career Mode: the chosen profile's schedule. */
  const openCareer = () => {
    if (!chosen) return setScreen("profiles");
    let p = chosen;
    // The career is saved the first time it's used, so its start (which keys the series and notes) stays put.
    if (!p.career) {
      p = updateCareer(p.id, (c) => c) ?? p;
      setProfiles(loadProfiles());
      setChosen(p);
    }
    setQuickMode(false);
    setScreen("events");
  };

  return (
    <div className="menu">
      <div className="menu-stage" aria-hidden="true" />
      <Drift />
      {screen === "title" && (
        <div className="menu-title menu-fade">
          <Logo />
          <div className="menu-tagline">Every event. Every table. Your shot at a bracelet.</div>
          {chosen && (
            <div className="main-menu-who">
              <PlatePreview name={fullName(chosen)} country={chosen.country} primary={chosen.primary} secondary={chosen.secondary} line={money(careerOf(chosen).bankroll)} />
              <button className="main-menu-change" onClick={() => setScreen("profiles")}>
                Change profile
              </button>
            </div>
          )}
          <nav className="main-menu" aria-label="Main menu">
            {saved && onContinue && (
              <button className="main-menu-item main-menu-continue" onClick={() => onContinue(saved)} autoFocus>
                <span className="main-menu-label">Continue</span>
                <span className="main-menu-detail">
                  {fullName(saved.profile)} · {saved.eventName.replace(/\s*\(.*\)$/, "")} · {savedWhere(saved)}
                  {saved.quick ? " · Quick Tournament" : ""}
                </span>
              </button>
            )}
            <button className="main-menu-item" onClick={openCareer} autoFocus={!saved}>
              <span className="main-menu-icon" aria-hidden="true">♠</span>
              <span className="main-menu-label">Career Mode</span>
              <span className="main-menu-detail">Your player, your bankroll, the whole series as it happens</span>
            </button>
            <button
              className="main-menu-item"
              onClick={() => {
                setQuickMode(true);
                setScreen("quick");
              }}
            >
              <span className="main-menu-icon red" aria-hidden="true">♥</span>
              <span className="main-menu-label">Quick Tournament</span>
              <span className="main-menu-detail">Any event, straight to the table. No buy-in, nothing on the line</span>
            </button>
            <button className="main-menu-item" onClick={() => setScreen("quickGame")}>
              <span className="main-menu-icon red" aria-hidden="true">♦</span>
              <span className="main-menu-label">Quick Game</span>
              <span className="main-menu-detail">Any game, your table, deal for ever. Everyone back to 100 big blinds every hand</span>
            </button>
            <button className="main-menu-item" onClick={() => setScreen("userStats")}>
              <span className="main-menu-icon" aria-hidden="true">★</span>
              <span className="main-menu-label">User Stats</span>
              <span className="main-menu-detail">Every hand you've played: career, Quick Tournaments and Quick Games</span>
            </button>
            <button className="main-menu-item" onClick={() => setRulesOpen(true)}>
              <span className="main-menu-icon" aria-hidden="true">?</span>
              <span className="main-menu-label">How to Play</span>
              <span className="main-menu-detail">The rules of every game in the series, from Hold'em to Badacey</span>
            </button>
            <button className="main-menu-item" onClick={() => setScreen("options")}>
              <span className="main-menu-icon" aria-hidden="true">♣</span>
              <span className="main-menu-label">Options</span>
              <span className="main-menu-detail">Table, gameplay and sound</span>
            </button>
          </nav>
          <div className="menu-hint">↑ ↓ to choose · Enter to select · Esc to go back</div>
        </div>
      )}

      {rulesOpen && <Rules start="rankings" onClose={() => setRulesOpen(false)} />}

      {screen === "options" && (
        <div className="menu-fade">
          <OptionsPanel
            values={opts}
            onToggle={(name) => {
              const next = { ...opts, [name]: !opts[name] };
              setOpts(next);
              saveOption(name, next[name]);
            }}
            quality={quality}
            onQuality={(q) => {
              setQuality(q);
              saveQuality(q);
            }}
            onClose={() => setScreen("title")}
          />
        </div>
      )}

      {screen === "quick" && (
        <QuickTournament
          events={events.filter(quickPlayable)}
          localEvents={localEvents.filter(quickPlayable)}
          chosen={chosen}
          onPick={(e) => {
            setEntering(e);
            setQuickMode(true);
            setScreen("entry");
          }}
          onBlackjack={() => onBlackjackTournament?.(chosen ?? DEFAULT_PROFILE)}
          onBack={() => setScreen("title")}
        />
      )}

      {screen === "userStats" && (() => {
        const who = chosen ?? DEFAULT_PROFILE;
        return (
          <div className="menu-panel menu-panel-wide menu-fade">
            <Logo small />
            <UserStatsScreen pool={pool ?? null} profileId={who.id} career={careerOf(who)} name={fullName(who)} plate={plateStyle(who) as CSSProperties} onBack={() => setScreen("title")} />
          </div>
        );
      })()}

      {screen === "quickGame" && (
        <QuickGameScreen
          games={quickGames(events)}
          chosen={chosen ?? DEFAULT_PROFILE}
          onPlay={(game, setup, q) => onQuickGame?.(chosen ?? DEFAULT_PROFILE, game, setup, q)}
          onBlackjack={(setup) => onBlackjack?.(chosen ?? DEFAULT_PROFILE, setup)}
          onBack={() => setScreen("title")}
        />
      )}

      {screen === "profiles" && (
        <div className="menu-panel menu-fade">
          <Logo small />
          <h2 className="menu-heading">Choose your profile</h2>
          <div className="menu-profiles">
            {profiles.map((p) => (
              <div key={p.id} className={`menu-profile${chosen?.id === p.id ? " last" : ""}`}>
                <button className="menu-profile-pick" onClick={() => pick(p)} aria-label={`Play as ${fullName(p)}`} autoFocus={chosen ? chosen.id === p.id : p === profiles[0]}>
                  <PlatePreview name={fullName(p)} country={p.country} primary={p.primary} secondary={p.secondary} line={money(careerOf(p).bankroll)} />
                  <span className="menu-profile-meta">
                    {p.country} · {p.gender === "M" ? "Male" : "Female"} · {money(careerOf(p).bankroll)} bankroll
                  </span>
                </button>
                <button
                  className="menu-profile-delete"
                  onClick={() => {
                    if (window.confirm(`Delete ${fullName(p)}? This can't be undone.`)) {
                      deleteProfile(p.id);
                      setProfiles(loadProfiles());
                      if (chosen?.id === p.id) setChosen(null);
                    }
                  }}
                  aria-label={`Delete ${fullName(p)}`}
                  title="Delete"
                >
                  ×
                </button>
              </div>
            ))}
            <button className="menu-profile menu-profile-new" onClick={() => setScreen("create")}>
              <span className="menu-plus">+</span>
              <span>New player</span>
            </button>
          </div>
          {chosen ? (
            <button className="menu-back" onClick={() => setScreen("title")}>
              ← Main menu
            </button>
          ) : (
            !profiles.length && <div className="menu-hint">Create a profile to start: your name, your colours, your bankroll.</div>
          )}
        </div>
      )}

      {screen === "create" && (
        <CreateProfile
          onCancel={() => setScreen("profiles")}
          onCreate={(p) => {
            const saved = addProfile(p);
            setProfiles(loadProfiles());
            pick(saved);
          }}
        />
      )}

      {screen === "events" && chosen && (
        <div className="menu-panel menu-panel-wide menu-fade">
          <div className="menu-topbar">
            <button className="menu-top-back" onClick={() => setScreen("title")}>
              ← Main menu
            </button>
            <button className="menu-top-career" onClick={() => setScreen("career")}>
              <span aria-hidden="true">📊</span> My career
            </button>
          </div>
          <Logo small />
          <div className="menu-playing-as">
            Playing as <PlatePreview name={fullName(chosen)} country={chosen.country} primary={chosen.primary} secondary={chosen.secondary} line={money(careerOf(chosen).bankroll)} />
            <span className="menu-bankroll" title="Buy-ins come off your bankroll; prizes go into it">
              Bankroll <b>{money(careerOf(chosen).bankroll)}</b>
            </span>
          </div>
          {(() => {
            const career = careerOf(chosen);
            const buyIns = calendar.filter((c) => c.playable).map((c) => c.buyIn);
            if (isBusto(career, buyIns) && !(saved && saved.profile.id === chosen.id))
              return (
                <GameOver
                  career={career}
                  cheapest={Math.min(...buyIns)}
                  onRestart={() => {
                    clearCareerHands(chosen.id);
                    changeCareer((c) => newCareer(c.startBankroll, "", c.restarts + 1));
                  }}
                  onCareer={() => setScreen("career")}
                />
              );
            // The saved seat is read before the series opens: it says which event is really yours to go back to.
            if (!savedReady) return <div className="sched-loading">Checking your seat…</div>;
            if (!pool) return <div className="sched-loading">Loading the players…</div>;
            return (
              <SeriesScreen
                careerKey={careerNotesKey(chosen.id, career.startedAt)}
                careerSeed={career.startedAt >>> 0}
                heroName={fullName(chosen)}
                heroCountry={chosen.country}
                career={career}
                events={events}
                calendar={calendar}
                pool={pool}
                alive={saved && saved.profile.id === chosen.id ? { eventNumber: saved.eventNumber, eventName: saved.eventName, quick: saved.quick } : null}
                onPlay={(start) => onPlay?.(profileById(chosen.id) ?? chosen, start)}
                onContinue={() => saved && onContinue?.(saved)}
                onCareer={() => setScreen("career")}
                changeCareer={changeCareer}
              />
            );
          })()}
        </div>
      )}

      {screen === "career" && chosen && (
        <div className="menu-panel menu-panel-wide menu-fade">
          <div className="menu-topbar">
            <button className="menu-top-back" onClick={() => setScreen("events")}>
              ← Schedule
            </button>
            <button className="menu-top-back" onClick={() => setScreen("title")}>
              Main menu
            </button>
          </div>
          <Logo small />
          <CareerScreen pool={pool ?? null} profileId={chosen.id} career={careerOf(chosen)} name={fullName(chosen)} plate={plateStyle(chosen) as CSSProperties} onBack={() => setScreen("events")} />
        </div>
      )}

      {screen === "entry" && entering && (quickMode || chosen) && (() => {
        const who = chosen ?? DEFAULT_PROFILE;
        return (
        <div className="menu-panel menu-fade">
          <Logo small />
          <h2 className="menu-heading">When do you register?</h2>
          <p className="menu-entry-note">
            Late registration runs through level {entering.lateRegCloseLevel}. Register late and the event plays on without you until you arrive with a
            fresh {entering.startingStack.toLocaleString("en-US")} stack.
          </p>
          {quickMode && (
            <p className="menu-entry-note">
              Quick Tournament: {entering.name.replace(/\s*\(.*\)$/, "")}, playing as {fullName(who)}. No buy-in comes off any bankroll, and the result stays out of your career.
            </p>
          )}
          <EntryPicker event={entering} onPick={(ms) => onStart(who, entering, ms, quickMode)} />
          <button className="menu-back" onClick={() => setScreen(quickMode ? "quick" : "events")}>
            ← Change event
          </button>
        </div>
        );
      })()}
    </div>
  );
}

/**
 * Quick Tournament: every playable event, to filter by game and buy-in or
 * search by name, and who you play as (your players, or McCade).
 */
/** The table colours (App's TABLE_COLORS), with a swatch for each. */
const TABLE_SWATCHES: readonly { readonly name: string; readonly felt: string }[] = [
  { name: "blue", felt: "#1d4f9c" },
  { name: "green", felt: "#1f7a46" },
  { name: "red", felt: "#9a2530" },
  { name: "purple", felt: "#5a3a9c" },
  { name: "yellow", felt: "#c9a227" },
  { name: "white", felt: "#ece5d3" },
  { name: "black", felt: "#1c1e24" },
];
const QUICK_GAME_KEY = "mcsop.quickGame";
/** Blackjack's players at the table (and, `.on`, whether Blackjack was the last Quick Game picked). */
const BLACKJACK_KEY = "mcsop.blackjack.players";
/** The Fun games' rules in a line, under the table summary. */
const FUN_RULES: Record<string, string> = {
  SHORTDECK: "The 2s to 5s are out. Everyone antes, only the button posts a blind. A flush beats a full house; A-6-7-8-9 is a straight.",
  PINEAPPLE: "Three hole cards. After the flop's betting, everyone throws one away.",
  WATERMELON: "Four hole cards. Throw one away after the flop's betting and another after the turn's: Hold'em by the river.",
  FUSION: "Starts as Hold'em: a third hole card after the flop's betting, a fourth after the turn's. The river is Omaha (exactly two).",
  SWAP: "On your turn, on any street, swap your left card, your right card or both for new ones: each once a hand.",
  SHOWTIME: "Folded hands go face up, not into the muck, for everyone still in to see.",
  "NLH DB": "No-Limit Hold'em on two boards: each pot split, half to the best hand on each.",
};
type QuickGameChoice = QuickGameSetup & { readonly quality: Quality };
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/** The last Quick Game you set up, so the next one starts there. */
function lastQuickGame(games: readonly QuickGameDef[]): QuickGameChoice {
  const fallback: QuickGameChoice = { code: games[0]?.code ?? "NLH", seats: games[0]?.seats ?? 9, tableColor: null, antes: true, bigBlinds: 100, quality: readQuality() };
  try {
    const saved = JSON.parse(localStorage.getItem(QUICK_GAME_KEY) ?? "null") as Partial<QuickGameChoice> | null;
    const game = games.find((g) => g.code === saved?.code);
    if (!saved || !game) return fallback;
    return {
      ...fallback,
      ...saved,
      code: game.code,
      seats: Math.max(2, Math.min(game.maxSeats, saved.seats ?? game.seats)),
      quality: (QUALITIES as readonly string[]).includes(saved.quality ?? "") ? saved.quality! : fallback.quality,
    };
  } catch {
    return fallback;
  }
}

/** Quick Game: pick a game, then the table: players, colour, opponents, antes, stacks. Then deal for ever. */
function QuickGameScreen({
  games,
  chosen,
  onPlay,
  onBlackjack,
  onBack,
}: {
  games: readonly QuickGameDef[];
  chosen: Profile;
  onPlay: (game: QuickGameDef, setup: QuickGameSetup, quality: Quality) => void;
  onBlackjack?: (setup: BlackjackSetup) => void;
  onBack: () => void;
}) {
  const [choice, setChoice] = useState<QuickGameChoice>(() => lastQuickGame(games));
  const game = games.find((g) => g.code === choice.code) ?? games[0]!;
  const set = (change: Partial<QuickGameChoice>) => setChoice((c) => ({ ...c, ...change }));
  /** Blackjack picked (it's no poker game: its own settings). */
  const [bj, setBj] = useState(() => localStorage.getItem(BLACKJACK_KEY) !== null && localStorage.getItem(`${BLACKJACK_KEY}.on`) === "1");
  const [bjPlayers, setBjPlayers] = useState(() => Math.max(1, Math.min(7, Number(localStorage.getItem(BLACKJACK_KEY)) || 5)));
  const [bjStats, setBjStats] = useState(false);
  const pickBlackjack = (on: boolean) => {
    setBj(on);
    localStorage.setItem(`${BLACKJACK_KEY}.on`, on ? "1" : "0");
  };
  const pickGame = (g: QuickGameDef) => {
    pickBlackjack(false);
    set({ code: g.code, seats: g.seats });
  };
  const stakes =
    game.family === "Stud"
      ? `Ante ${game.level.ante} · bring-in ${game.level.smallBlind} · limits ${game.level.bigBlind}/${game.level.bigBlind * 2}`
      : game.code === "PLO BOMB POT"
        ? `Everyone antes ${game.level.ante} · flop with no betting · two boards`
        : game.code === "SHORTDECK"
        ? `Everyone antes ${game.level.ante} · button blind ${game.level.bigBlind} · 6 to ace`
        : `Blinds ${game.level.smallBlind}/${game.level.bigBlind}${rulesOf(game.code).doubleBoard ? " · two boards" : ""}${rulesOf(game.code).limit ? ` · limits ${game.level.bigBlind}/${game.level.bigBlind * 2}` : ""}${hasOptionalAnte(game) && choice.antes ? ` · big blind ante ${game.level.ante}` : ""}`;
  const start = () => {
    try {
      localStorage.setItem(QUICK_GAME_KEY, JSON.stringify(choice));
    } catch {
      /* this visit only */
    }
    const { quality, ...setup } = choice;
    onPlay(game, setup, quality);
  };
  return (
    <div className="menu-panel menu-panel-wide menu-fade quick-panel qg-panel">
      <Logo small />
      <h2 className="menu-heading">Quick Game</h2>
      <div className="quick-who">
        Playing as
        <PlatePreview name={fullName(chosen)} country={chosen.country} primary={chosen.primary} secondary={chosen.secondary} line="Quick Game" />
      </div>

      <section className="qg-section">
        <h3>Game</h3>
        <div className="qg-families">
          {(["Hold'em", "Omaha", "Stud", "Draw", "Fun"] as const).map((family) => (
            <div key={family} className={`qg-family family-${family.replace("'", "").toLowerCase()}`}>
              <div className="qg-family-name">{family}</div>
              {games
                .filter((g) => g.family === family)
                .map((g) => (
                  <button key={g.code} className={`qg-game${!bj && g.code === game.code ? " on" : ""}`} onClick={() => pickGame(g)} aria-pressed={!bj && g.code === game.code}>
                    {g.name}
                  </button>
                ))}
            </div>
          ))}
          <div className="qg-family family-casino">
            <div className="qg-family-name">Casino</div>
            <button className={`qg-game${bj ? " on" : ""}`} onClick={() => pickBlackjack(true)} aria-pressed={bj}>
              Blackjack
            </button>
          </div>
        </div>
      </section>

      {bj ? (
        <>
          <div className="qg-settings">
            <section className="qg-section">
              <h3>Players at the table</h3>
              <div className="quick-chips" role="radiogroup" aria-label="Players at the table">
                {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                  <button
                    key={n}
                    role="radio"
                    aria-checked={bjPlayers === n}
                    className={bjPlayers === n ? "on" : ""}
                    onClick={() => {
                      setBjPlayers(n);
                      localStorage.setItem(BLACKJACK_KEY, String(n));
                    }}
                  >
                    {n === 1 ? "1 · just you" : n}
                  </button>
                ))}
              </div>
            </section>
            <section className="qg-section">
              <h3>Table colour</h3>
              <div className="qg-swatches" role="radiogroup" aria-label="Table colour">
                <button role="radio" aria-checked={choice.tableColor === null} className={`qg-swatch qg-swatch-random${choice.tableColor === null ? " on" : ""}`} onClick={() => set({ tableColor: null })} title="Random">
                  ?
                </button>
                {TABLE_SWATCHES.map((s) => (
                  <button
                    key={s.name}
                    role="radio"
                    aria-checked={choice.tableColor === s.name}
                    aria-label={cap(s.name)}
                    title={cap(s.name)}
                    className={`qg-swatch${choice.tableColor === s.name ? " on" : ""}`}
                    style={{ background: s.felt }}
                    onClick={() => set({ tableColor: s.name })}
                  />
                ))}
              </div>
            </section>
          </div>
          <div className="qg-summary">
            <div className="qg-rules">
              One deck · dealer stands on all 17s · blackjack pays 3 to 2 · double any two cards (after splits too) · split as often as you like · surrender · 5-card Charlie. Computer players play the book, and slip on close calls.
            </div>
            <b>Blackjack</b>, {bjPlayers === 1 ? "just you and the dealer" : `${bjPlayers} players`} · 100 bets every hand, one bet a hand
          </div>
          <button
            className="menu-big-button"
            onClick={() => {
              try {
                localStorage.setItem(QUICK_GAME_KEY, JSON.stringify(choice));
              } catch {
                /* this visit only */
              }
              onBlackjack?.({ players: bjPlayers, tableColor: choice.tableColor });
            }}
            autoFocus
          >
            Sit down
          </button>
          <button className="menu-back" onClick={() => setBjStats(true)}>
            Your Blackjack stats
          </button>
          {bjStats && (
            <div className="card-backdrop" onClick={() => setBjStats(false)}>
              <div className="bj-stats-modal" onClick={(e) => e.stopPropagation()}>
                <BlackjackStats profileId={chosen.id} name={fullName(chosen)} onClose={() => setBjStats(false)} />
              </div>
            </div>
          )}
        </>
      ) : (
      <>
      <div className="qg-settings">
        <section className="qg-section">
          <h3>Players at the table</h3>
          <div className="quick-chips" role="radiogroup" aria-label="Players at the table">
            {Array.from({ length: game.maxSeats - 1 }, (_, i) => i + 2).map((n) => (
              <button key={n} role="radio" aria-checked={choice.seats === n} className={choice.seats === n ? "on" : ""} onClick={() => set({ seats: n })}>
                {n === 2 ? "2 · heads-up" : n}
              </button>
            ))}
          </div>
        </section>

        <section className="qg-section">
          <h3>Table colour</h3>
          <div className="qg-swatches" role="radiogroup" aria-label="Table colour">
            <button role="radio" aria-checked={choice.tableColor === null} className={`qg-swatch qg-swatch-random${choice.tableColor === null ? " on" : ""}`} onClick={() => set({ tableColor: null })} title="Random">
              ?
            </button>
            {TABLE_SWATCHES.map((s) => (
              <button
                key={s.name}
                role="radio"
                aria-checked={choice.tableColor === s.name}
                aria-label={cap(s.name)}
                title={cap(s.name)}
                className={`qg-swatch${choice.tableColor === s.name ? " on" : ""}`}
                style={{ background: s.felt }}
                onClick={() => set({ tableColor: s.name })}
              />
            ))}
          </div>
        </section>

        <section className="qg-section">
          <h3>Opponents</h3>
          <div className="quick-chips" role="radiogroup" aria-label="Opponents">
            {QUALITIES.map((q) => (
              <button key={q} role="radio" aria-checked={choice.quality === q} className={choice.quality === q ? "on" : ""} onClick={() => set({ quality: q })}>
                {cap(q)}
              </button>
            ))}
          </div>
        </section>

        <section className="qg-section">
          <h3>Stack every hand</h3>
          <div className="quick-chips" role="radiogroup" aria-label="Stack every hand">
            {[50, 100, 200].map((bb) => (
              <button key={bb} role="radio" aria-checked={choice.bigBlinds === bb} className={choice.bigBlinds === bb ? "on" : ""} onClick={() => set({ bigBlinds: bb })}>
                {bb} big blinds
              </button>
            ))}
          </div>
        </section>

        {hasOptionalAnte(game) && (
          <section className="qg-section">
            <h3>{game.family === "Stud" ? "Antes" : "Big blind ante"}</h3>
            <div className="quick-chips" role="radiogroup" aria-label="Antes">
              {[true, false].map((on) => (
                <button key={String(on)} role="radio" aria-checked={choice.antes === on} className={choice.antes === on ? "on" : ""} onClick={() => set({ antes: on })}>
                  {on ? "On" : "Off"}
                </button>
              ))}
            </div>
          </section>
        )}
      </div>

      <div className="qg-summary">
        {FUN_RULES[game.code] && <div className="qg-rules">{FUN_RULES[game.code]}</div>}
        <b>{game.name}</b>, {choice.seats === 2 ? "heads-up" : `${choice.seats}-handed`} · {stakes} · everyone back to {choice.bigBlinds} big blinds before every hand
      </div>
      <button className="menu-big-button" onClick={start} autoFocus>
        Sit down
      </button>
      </>
      )}
      <button className="menu-back" onClick={onBack}>
        ← Main menu
      </button>
    </div>
  );
}

function QuickTournament({
  events,
  localEvents,
  chosen,
  onPick,
  onBlackjack,
  onBack,
}: {
  events: readonly EventDef[];
  localEvents: readonly EventDef[];
  chosen: Profile | null;
  onPick: (e: EventDef) => void;
  onBlackjack?: () => void;
  onBack: () => void;
}) {
  const [family, setFamily] = useState<(typeof FAMILIES)[number]>("All");
  const [price, setPrice] = useState(0);
  const [search, setSearch] = useState("");
  const who = chosen ?? DEFAULT_PROFILE;
  const q = search.trim().toLowerCase();
  // The Blackjack Tournament: a casino game, $100 to enter.
  const blackjack = (family === "All" || family === "Casino") && PRICES[price]!.ok(ENTRY) && (!q || "blackjack tournament casino".includes(q));
  const shown = [...localEvents, ...events].filter(
    (e) =>
      (family === "All" || FAMILY[e.game] === family) &&
      PRICES[price]!.ok(e.buyIn) &&
      (!q || e.name.toLowerCase().includes(q) || String(e.number) === q.replace(/^#/, "")),
  );
  return (
    <div className="menu-panel menu-panel-wide menu-fade quick-panel">
      <Logo small />
      <h2 className="menu-heading">Quick Tournament</h2>
      <div className="quick-who">
        Playing as
        <PlatePreview name={fullName(who)} country={who.country} primary={who.primary} secondary={who.secondary} line="Quick Tournament" />
      </div>
      <div className="quick-filters">
        <div className="quick-chips" role="radiogroup" aria-label="Game">
          {FAMILIES.map((f) => (
            <button key={f} role="radio" aria-checked={family === f} className={family === f ? "on" : ""} onClick={() => setFamily(f)}>
              {f}
            </button>
          ))}
        </div>
        <div className="quick-chips" role="radiogroup" aria-label="Buy-in">
          {PRICES.map((p, i) => (
            <button key={p.label} role="radio" aria-checked={price === i} className={price === i ? "on" : ""} onClick={() => setPrice(i)}>
              {p.label}
            </button>
          ))}
        </div>
        <input className="quick-search" placeholder="Search events or #number" value={search} onChange={(ev) => setSearch(ev.target.value)} aria-label="Search events" />
      </div>
      <div className="quick-count">
        {shown.length + (blackjack ? 1 : 0)} {shown.length + (blackjack ? 1 : 0) === 1 ? "event" : "events"}
      </div>
      <div className="quick-grid">
        {blackjack && (
          <button className="quick-tile quick-tile-local family-casino" onClick={onBlackjack}>
            <span className="quick-tile-top">
              <span className="quick-tile-num">Casino</span>
              <span className="quick-tile-family">Blackjack</span>
            </span>
            <span className="quick-tile-buyin">{money(ENTRY)}</span>
            <span className="quick-tile-name">Blackjack Tournament</span>
            <span className="quick-tile-meta">
              {FIELD.toLocaleString("en-US")} entries · 10 rounds · {money(PRIZE_POOL)} in prizes
            </span>
          </button>
        )}
        {shown.map((e) => {
          const name = e.name.replace(/^\$[\d,]+\s*/, "");
          return (
            <button key={e.number} className={`quick-tile${isLocalEvent(e) ? " quick-tile-local" : ""} family-${(FAMILY[e.game] ?? "other").replace("'", "").toLowerCase()}`} onClick={() => onPick(e)}>
              <span className="quick-tile-top">
                <span className="quick-tile-num">{isLocalEvent(e) ? "Local" : `#${e.number}`}</span>
                <span className="quick-tile-family">{FAMILY[e.game] ?? ""}</span>
              </span>
              <span className="quick-tile-buyin">{money(e.buyIn)}</span>
              <span className="quick-tile-name">{name}</span>
              <span className="quick-tile-meta">
                {e.expectedEntries.toLocaleString("en-US")} entries · {e.startingStack.toLocaleString("en-US")} chips · {e.tableMax}-handed
              </span>
            </button>
          );
        })}
        {!shown.length && !blackjack && <div className="quick-none">No events match. Try another game or buy-in.</div>}
      </div>
      <button className="menu-back" onClick={onBack}>
        ← Main menu
      </button>
    </div>
  );
}

function CreateProfile({ onCreate, onCancel }: { onCreate: (p: Omit<Profile, "id" | "created">) => void; onCancel: () => void }) {
  const [firstName, setFirst] = useState("");
  const [lastName, setLast] = useState("");
  const [gender, setGender] = useState<"M" | "F">("M");
  const [country, setCountry] = useState("United States");
  const [primary, setPrimary] = useState(SWATCHES[0]![0]);
  const [secondary, setSecondary] = useState(SWATCHES[0]![1]);
  const [bankroll, setBankroll] = useState(DEFAULT_BANKROLL);
  const ready = firstName.trim().length > 0 && lastName.trim().length > 0;
  const submit = () => ready && onCreate({ firstName: firstName.trim(), lastName: lastName.trim(), gender, country, primary, secondary, bankroll });

  return (
    <div className="menu-panel menu-fade">
      <Logo small />
      <h2 className="menu-heading">Create your player</h2>
      <form
        className="menu-form"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="menu-form-fields">
          <label className="menu-field">
            <span>First name</span>
            <input value={firstName} onChange={(e) => setFirst(e.target.value)} maxLength={20} autoFocus autoComplete="off" />
          </label>
          <label className="menu-field">
            <span>Last name</span>
            <input value={lastName} onChange={(e) => setLast(e.target.value)} maxLength={24} autoComplete="off" />
          </label>
          <div className="menu-field">
            <span>Gender</span>
            <div className="menu-toggle" role="radiogroup" aria-label="Gender">
              {(["M", "F"] as const).map((g) => (
                <button key={g} type="button" role="radio" aria-checked={gender === g} className={gender === g ? "on" : ""} onClick={() => setGender(g)}>
                  {g === "M" ? "Male" : "Female"}
                </button>
              ))}
            </div>
          </div>
          <label className="menu-field">
            <span>Nationality</span>
            <div className="menu-select">
              <span className={`fi fi-${flag(country)} flag`} />
              <select value={country} onChange={(e) => setCountry(e.target.value)}>
                {NATIONALITIES.map((n) => (
                  <option key={n.code} value={n.name}>
                    {n.name}
                  </option>
                ))}
              </select>
            </div>
          </label>
          <div className="menu-field">
            <span>Colours</span>
            <div className="menu-swatches">
              {SWATCHES.map(([p, s]) => (
                <button
                  key={p}
                  type="button"
                  className={`menu-swatch${primary === p && secondary === s ? " on" : ""}`}
                  style={{ background: `linear-gradient(135deg, ${p} 55%, ${s} 55%)` }}
                  onClick={() => {
                    setPrimary(p);
                    setSecondary(s);
                  }}
                  aria-label={`Colours ${p} and ${s}`}
                />
              ))}
            </div>
            <div className="menu-colors">
              <label>
                Primary <input type="color" value={primary} onChange={(e) => setPrimary(e.target.value)} />
              </label>
              <label>
                Secondary <input type="color" value={secondary} onChange={(e) => setSecondary(e.target.value)} />
              </label>
            </div>
          </div>
          <div className="menu-field menu-field-wide">
            <span>Starting bankroll</span>
            <div className="bankroll-options" role="radiogroup" aria-label="Starting bankroll">
              {BANKROLLS.map((b) => (
                <button
                  key={b.amount}
                  type="button"
                  role="radio"
                  aria-checked={bankroll === b.amount}
                  className={`bankroll-option${bankroll === b.amount ? " on" : ""}`}
                  onClick={() => setBankroll(b.amount)}
                >
                  <span className="bankroll-amount">{money(b.amount)}</span>
                  <span className="bankroll-label">{b.label}</span>
                  <span className="bankroll-note">{b.note}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="menu-form-preview">
          <span className="menu-preview-label">At the table</span>
          <PlatePreview name={`${firstName} ${lastName}`.trim()} country={country} primary={primary} secondary={secondary} />
        </div>
        <div className="menu-form-actions">
          <button type="button" className="menu-back" onClick={onCancel}>
            ← Back
          </button>
          <button type="submit" className="menu-big-button small" disabled={!ready}>
            Create player
          </button>
        </div>
      </form>
    </div>
  );
}

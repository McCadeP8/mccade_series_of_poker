/**
 * The front of the game: a title screen, choosing (or creating) who you play
 * as, then choosing the event. Starting the event hands over to the table.
 */
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import type { EventDef } from "../events/library";
import { PLAYABLE_GAMES } from "../events/library";
import { levelLengthMs, levelStartMs } from "../game/session";
import type { SavedGame } from "./App";
import type { Player } from "../players/createPlayer";
import { finishEvent, isBusto, pendingOf, newCareer, type CalendarEvent, type Career } from "../career/career";
import { CareerScreen, GameOver } from "./Career";
import { SeriesScreen, type WorldStart } from "./Series";
import { careerNotesKey } from "./notes";
import { clearProfileHands } from "../career/handStore";
import { addProfile, BANKROLLS, careerOf, DEFAULT_BANKROLL, deleteProfile, profileById, updateCareer, fullName, lastProfileId, loadProfiles, NATIONALITIES, nationalityCode, plateStyle, rememberLast, type Profile } from "./profiles";

type Screen = "title" | "profiles" | "create" | "events" | "entry" | "career";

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
function PlatePreview({ name, country, primary, secondary }: { name: string; country: string; primary: string; secondary: string }) {
  const style = plateStyle({ primary, secondary }) as CSSProperties;
  return (
    <div className="plate plate-hero menu-plate" style={style}>
      <div className="plate-name">
        <span className="plate-name-text">{name || "Your name"}</span>
        <span className={`fi fi-${flag(country)} flag`} title={country} />
      </div>
      <div className="plate-action">$5,000</div>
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

export function Menu({
  events,
  calendar,
  onStart,
  saved,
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
  initialScreen?: "title" | "events";
  events: readonly EventDef[];
  /** Every event in the sheet, for the schedule (dated or not, playable or not). */
  calendar: readonly CalendarEvent[];
  onStart: (profile: Profile, event: EventDef, entryMs: number) => void;
  /** An event in progress (saved at the end of your last hand). */
  saved?: SavedGame | null;
  onContinue?: (saved: SavedGame) => void;
}) {
  const [entering, setEntering] = useState<EventDef | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>(loadProfiles);
  const [chosen, setChosen] = useState<Profile | null>(() => profiles.find((p) => p.id === lastProfileId()) ?? null);
  const [screen, setScreen] = useState<Screen>(initialScreen === "events" && chosen ? "events" : "title");

  // Keyboard: Enter starts from the title; Escape goes back a screen.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (screen === "title" && (e.key === "Enter" || e.key === " ")) setScreen("profiles");
      else if (e.key === "Escape") setScreen((s) => (s === "entry" || s === "career" ? "events" : s === "events" ? "profiles" : s === "create" ? "profiles" : "title"));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [screen]);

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

  const pick = (picked: Profile) => {
    let p = picked;
    // The career is saved the first time it's used, so its start (which keys the series and notes) stays put.
    if (!p.career) {
      p = updateCareer(p.id, (c) => c) ?? p;
      setProfiles(loadProfiles());
    }
    setChosen(p);
    rememberLast(p.id);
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
          {saved && onContinue && (
            <button className="menu-big-button menu-continue" onClick={() => onContinue(saved)} autoFocus>
              Continue
              <span className="menu-continue-detail">
                {fullName(saved.profile)} · {saved.eventName.replace(/\s*\(.*\)$/, "")} · {savedWhere(saved)}
              </span>
            </button>
          )}
          <button className={`menu-big-button${saved ? " small" : ""}`} onClick={() => setScreen("profiles")} autoFocus={!saved}>
            {saved ? "New game" : "Play"}
          </button>
          <div className="menu-hint">Press Enter</div>
        </div>
      )}

      {screen === "profiles" && (
        <div className="menu-panel menu-fade">
          <Logo small />
          <h2 className="menu-heading">Choose your player</h2>
          <div className="menu-profiles">
            {profiles.map((p) => (
              <div key={p.id} className={`menu-profile${chosen?.id === p.id ? " last" : ""}`}>
                <button className="menu-profile-pick" onClick={() => pick(p)} aria-label={`Play as ${fullName(p)}`}>
                  <PlatePreview name={fullName(p)} country={p.country} primary={p.primary} secondary={p.secondary} />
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
          <button className="menu-back" onClick={() => setScreen("title")}>
            ← Back
          </button>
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
          <Logo small />
          <div className="menu-playing-as">
            Playing as <PlatePreview name={fullName(chosen)} country={chosen.country} primary={chosen.primary} secondary={chosen.secondary} />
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
                    clearProfileHands(chosen.id);
                    changeCareer((c) => newCareer(c.startBankroll, "", c.restarts + 1));
                  }}
                  onCareer={() => setScreen("career")}
                />
              );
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
                alive={saved && saved.profile.id === chosen.id ? { eventNumber: saved.eventNumber, eventName: saved.eventName } : null}
                onPlay={(start) => onPlay?.(profileById(chosen.id) ?? chosen, start)}
                onContinue={() => saved && onContinue?.(saved)}
                onCareer={() => setScreen("career")}
                changeCareer={changeCareer}
              />
            );
          })()}
          <button className="menu-back" onClick={() => setScreen("profiles")}>
            ← Change player
          </button>
        </div>
      )}

      {screen === "career" && chosen && (
        <div className="menu-panel menu-panel-wide menu-fade">
          <Logo small />
          <CareerScreen pool={pool ?? null} profileId={chosen.id} career={careerOf(chosen)} name={fullName(chosen)} plate={plateStyle(chosen) as CSSProperties} onBack={() => setScreen("events")} />
        </div>
      )}

      {screen === "entry" && chosen && entering && (
        <div className="menu-panel menu-fade">
          <Logo small />
          <h2 className="menu-heading">When do you register?</h2>
          <p className="menu-entry-note">
            Late registration runs through level {entering.lateRegCloseLevel}. Register late and the event plays on without you until you arrive with a
            fresh {entering.startingStack.toLocaleString("en-US")} stack.
          </p>
          <EntryPicker event={entering} onPick={(ms) => onStart(chosen, entering, ms)} />
          <button className="menu-back" onClick={() => setScreen("events")}>
            ← Change event
          </button>
        </div>
      )}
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

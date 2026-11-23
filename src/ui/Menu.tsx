/**
 * The front of the game: a title screen, choosing (or creating) who you play
 * as, then choosing the event. Starting the event hands over to the table.
 */
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import type { EventDef } from "../events/library";
import { PLAYABLE_GAMES } from "../events/library";
import { addProfile, deleteProfile, fullName, lastProfileId, loadProfiles, NATIONALITIES, nationalityCode, plateStyle, rememberLast, type Profile } from "./profiles";

type Screen = "title" | "profiles" | "create" | "events";

/** Ready-made plate colours: [primary, secondary]. */
const SWATCHES: [string, string][] = [
  ["#3f86e0", "#6fa6ee"], ["#b3261e", "#ffb4a8"], ["#1f7a4d", "#7fe0a8"], ["#6a3fbf", "#c9a7ff"], ["#d9a521", "#fff0a6"],
  ["#111317", "#c9ccd3"], ["#e0e3e8", "#3c4352"], ["#d4572a", "#ffd0b5"], ["#0f7c86", "#7fe5ee"], ["#8a1f5c", "#ff9fd4"],
];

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

export function Menu({ events, onStart }: { events: readonly EventDef[]; onStart: (profile: Profile, event: EventDef) => void }) {
  const [screen, setScreen] = useState<Screen>("title");
  const [profiles, setProfiles] = useState<Profile[]>(loadProfiles);
  const [chosen, setChosen] = useState<Profile | null>(() => profiles.find((p) => p.id === lastProfileId()) ?? null);

  // Keyboard: Enter starts from the title; Escape goes back a screen.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (screen === "title" && (e.key === "Enter" || e.key === " ")) setScreen("profiles");
      else if (e.key === "Escape") setScreen((s) => (s === "events" ? "profiles" : s === "create" ? "profiles" : "title"));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [screen]);

  const pick = (p: Profile) => {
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
          <button className="menu-big-button" onClick={() => setScreen("profiles")} autoFocus>
            Play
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
                    {p.country} · {p.gender === "M" ? "Male" : "Female"}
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
        <div className="menu-panel menu-fade">
          <Logo small />
          <div className="menu-playing-as">
            Playing as <PlatePreview name={fullName(chosen)} country={chosen.country} primary={chosen.primary} secondary={chosen.secondary} />
          </div>
          <h2 className="menu-heading">Choose your event</h2>
          <div className="menu-events">
            {events.map((e) => {
              const playable = PLAYABLE_GAMES.has(e.game) && e.levels.length > 0 && e.days.length >= 0;
              return (
                <button key={e.number} className="menu-event" disabled={!playable} onClick={() => onStart(chosen, e)}>
                  <div className="menu-event-top">
                    <span className="menu-event-number">Event #{e.number}</span>
                    {e.dayStart && <span className="menu-event-date">{e.dayStart}</span>}
                  </div>
                  <div className="menu-event-name">{e.name.replace(/^#\d+\s*/, "")}</div>
                  <div className="menu-event-facts">
                    <span><b>{money(e.buyIn)}</b> buy-in</span>
                    <span><b>{e.tableMax}</b>-handed</span>
                    <span><b>{e.startingStack.toLocaleString("en-US")}</b> chips</span>
                    <span><b>{e.days.length + 1}</b> days</span>
                    <span>{e.reEntries === 0 ? "Freezeout" : e.reEntries === Infinity ? "Unlimited re-entry" : `${e.reEntries} re-entr${e.reEntries === 1 ? "y" : "ies"}`}</span>
                  </div>
                  <div className="menu-event-last">
                    Last time: {e.expectedEntries.toLocaleString("en-US")} entries · {money(e.prizes)} prize pool · {e.placesPaid} paid
                  </div>
                  <div className="menu-event-go">{playable ? "Take your seat →" : "Coming soon"}</div>
                </button>
              );
            })}
          </div>
          <button className="menu-back" onClick={() => setScreen("profiles")}>
            ← Change player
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
  const ready = firstName.trim().length > 0 && lastName.trim().length > 0;
  const submit = () => ready && onCreate({ firstName: firstName.trim(), lastName: lastName.trim(), gender, country, primary, secondary });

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

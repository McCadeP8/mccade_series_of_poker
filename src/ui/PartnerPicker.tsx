/**
 * Tag Team: pick your partner. Suggestions in three groups (your country, strong
 * players, anyone), a name search over everyone free to play, and "Pick for me".
 * Each player shows their flag, country, a reputation from their overall
 * (shown as a number too when See Skill is on) and how they play.
 */
import { useMemo, useState } from "react";
import type { Player } from "../players/createPlayer";
import { countryCode } from "../players/names";
import { partnerChoices } from "../game/tagTeam";

/** How the rail rates a player, from their overall. */
export function reputation(overall: number): string {
  return overall >= 82 ? "Elite pro" : overall >= 72 ? "Pro" : overall >= 62 ? "Strong regular" : overall >= 50 ? "Solid" : "Recreational";
}

const STYLE_WORDS: Record<string, string> = {
  "tight-aggressive": "tight-aggressive",
  "loose-aggressive": "loose-aggressive",
  nit: "very tight",
  "weak-tight": "cautious",
  "calling station": "sticky",
  "loose-passive": "loose and friendly",
  maniac: "wild",
};

export function PartnerPicker({
  candidates,
  country,
  seed,
  seeSkill,
  eventName,
  onPick,
  onCancel,
}: {
  /** Everyone free to partner you. */
  candidates: readonly Player[];
  country: string;
  seed: number;
  seeSkill: boolean;
  eventName: string;
  onPick: (partner: Player) => void;
  onCancel: () => void;
}) {
  const byId = useMemo(() => new Map(candidates.map((p) => [p.id, p])), [candidates]);
  const groups = useMemo(() => partnerChoices(candidates, country, seed), [candidates, country, seed]);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<Player | null>(null);
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    return candidates.filter((p) => `${p.firstName} ${p.lastName}`.toLowerCase().includes(q) || p.country.toLowerCase().includes(q)).slice(0, 12);
  }, [query, candidates]);
  const pickForMe = () => {
    // Someone from your country if there is one, else anyone from the suggestions.
    const all = groups.flatMap((g) => g.ids);
    const id = all[Math.floor(Math.random() * Math.max(1, Math.min(all.length, 6)))];
    const p = id !== undefined ? byId.get(id) : undefined;
    if (p) setChosen(p);
  };
  const row = (p: Player) => (
    <button key={p.id} className={`partner-row${chosen?.id === p.id ? " chosen" : ""}`} onClick={() => setChosen(p)} style={{ "--main": p.colors.main, "--accent": p.colors.accent } as React.CSSProperties}>
      <span className={`fi fi-${countryCode(p.country)} flag`} title={p.country} />
      <span className="partner-name">
        {p.firstName} {p.lastName}
      </span>
      <span className="partner-meta">
        {p.country} · {reputation(p.overall)}
        {seeSkill ? ` (${p.overall})` : ""} · {STYLE_WORDS[p.style] ?? p.style}
      </span>
    </button>
  );
  return (
    <div className="card-backdrop" role="dialog" aria-label="Pick your partner">
      <div className="player-card partner-picker">
        <div className="moment-title">Pick your partner</div>
        <p className="moment-text">
          {eventName}: two players, one stack, one seat. Either of you can tag in between hands; you each play a round of blinds before registration closes, and you split
          the buy-in and any prize evenly.
        </p>
        <input className="partner-search" placeholder="Search by name or country" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search players" />
        {found.length > 0 && (
          <div className="partner-group">
            <div className="partner-group-label">Search</div>
            {found.map(row)}
          </div>
        )}
        {groups.map((g) => (
          <div key={g.label} className="partner-group">
            <div className="partner-group-label">{g.label}</div>
            {g.ids.map((id) => byId.get(id)).filter((p): p is Player => !!p).map(row)}
          </div>
        ))}
        <div className="partner-actions">
          <button className="btn btn-fold" onClick={onCancel}>
            Cancel
          </button>
          <button className="btn btn-call" onClick={pickForMe}>
            Pick for me
          </button>
          <button className="btn btn-raise" disabled={!chosen} onClick={() => chosen && onPick(chosen)}>
            {chosen ? `Team up with ${chosen.firstName}` : "Choose a partner"}
          </button>
        </div>
      </div>
    </div>
  );
}

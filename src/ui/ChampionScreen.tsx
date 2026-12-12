/**
 * You won the tournament: the whole screen, before the results. The lights
 * come up gold, the event's bracelet drops in with your name engraved on it,
 * CHAMPION in gold foil, the prize counting up, how many you beat, confetti
 * from above and from cannons, and the champion's fanfare. It should feel
 * elite. (The Player of the Year ceremony goes further still: fireworks, the
 * diamond bracelet and the biggest fanfare.)
 */
import { useEffect, useRef } from "react";
import { Confetti, useCountUp } from "./celebrate";
import { PoyBracelet } from "./PoyBracelet";
import { sound } from "./sound";

export function ChampionScreen({
  name,
  year,
  eventNumber,
  eventName,
  prize,
  entries,
  units,
  practice,
  onContinue,
}: {
  name: string;
  year: number;
  /** The event's number (null for a practice event: then no number on the bracelet). */
  eventNumber: number | null;
  eventName: string;
  prize: number;
  entries: number;
  units: (n: number) => string;
  /** A Quick Tournament: nothing on the line, said quietly. */
  practice?: boolean;
  onContinue: () => void;
}) {
  const shown = useCountUp(prize, true, 2600);
  const played = useRef(false);
  useEffect(() => {
    if (played.current) return;
    played.current = true;
    sound.champion();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Enter") onContinue();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onContinue]);
  const title = eventName.replace(/^#\d+\s*/, "");
  return (
    <div className="champion" role="dialog" aria-label="Champion">
      <div className="champion-lights" aria-hidden="true" />
      <Confetti kind="gold" count={160} bursts={3} every={1100} duration={8000} />
      <Confetti kind="gold" count={70} from="cannons" bursts={2} every={1600} duration={6000} />
      <div className="champion-inner">
        <div className="champion-kicker">{eventNumber !== null ? `Event #${eventNumber}` : "Tournament"} · {title}</div>
        <div className="champion-halo" aria-hidden="true" />
        <div className="champion-bracelet">
          <PoyBracelet year={year} event={eventNumber ?? 0} name={name} size={260} title={`${title} bracelet`} />
        </div>
        <h1 className="champion-title">Champion</h1>
        <div className="champion-name">{name}</div>
        <div className="champion-prize">{units(Math.round(shown))}</div>
        <div className="champion-field">
          First of {entries.toLocaleString("en-US")} {entries === 1 ? "entry" : "entries"}
          {practice ? " · Quick Tournament: not in your career" : ""}
        </div>
        <button className="btn btn-raise champion-go" onClick={onContinue} autoFocus>
          See your tournament
        </button>
      </div>
    </div>
  );
}

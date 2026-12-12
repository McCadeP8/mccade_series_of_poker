/**
 * The end of the series: the Player of the Year ceremony. The lights go down,
 * the top ten are counted down from tenth (third and second slower, with a
 * beat each), a drum roll, and the winner: their name in gold, the Player of
 * the Year bracelet dropping in and shining, fireworks and confetti, and the
 * grandest fanfare in the game. If it's you, it says so, louder and longer.
 * Skip jumps to the end; with reduced motion it opens there, without the show.
 */
import { useEffect, useRef, useState } from "react";
import { countryCode } from "../players/names";
import type { PoyRow, PoyStandings } from "../series/poy";
import { Confetti, Fireworks, reducedMotion, useCountUp } from "./celebrate";
import { PoyBracelet } from "./PoyBracelet";
import { sound } from "./sound";

export interface Who {
  name: string;
  country?: string;
}

const pts = (n: number) => Math.round(n).toLocaleString("en-US");
const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;

// The show's beats (ms after the one before): the title, then each of 10th to 4th, then 3rd and 2nd, then the drum roll.
const TITLE_MS = 2200;
const ROW_MS = 750;
const PODIUM_MS = 1600;
const DRUMROLL_MS = 2600;

export function PoyCeremony({
  year,
  standings,
  who,
  onStandings,
  onClose,
}: {
  year: number;
  standings: PoyStandings;
  who: (r: Pick<PoyRow, "id" | "hero">) => Who;
  onStandings: () => void;
  onClose: () => void;
}) {
  const top = standings.rows.slice(0, 10);
  const count = top.length;
  // Steps: 0 the title; 1..count-1 rows from the bottom up (all but the winner); count the drum roll; count+1 the winner.
  const end = count + 1;
  const [step, setStep] = useState(() => (reducedMotion() ? end : 0));
  const [run, setRun] = useState(0);
  const winner = top[0];
  const heroAt = standings.rows.findIndex((r) => r.hero);
  const heroWon = heroAt === 0;
  const revealed = (rank: number) => (rank === 1 ? step >= end : step >= count - rank + 1);
  const doneRef = useRef(false);

  // The timeline.
  useEffect(() => {
    if (step >= end) return;
    const ms = step === 0 ? TITLE_MS : step === count ? DRUMROLL_MS : count - step <= 2 ? PODIUM_MS : ROW_MS;
    const id = window.setTimeout(() => setStep((s) => s + 1), ms);
    return () => clearTimeout(id);
  }, [step, end, count, run]);

  // The sounds for each beat.
  useEffect(() => {
    if (step === 0 || reducedMotion()) return;
    if (step >= 1 && step < count) sound.reveal(count - step + 1 <= 3);
    else if (step === count) sound.drumroll(DRUMROLL_MS / 1000);
  }, [step, count]);
  useEffect(() => {
    if (step === end && !doneRef.current) {
      doneRef.current = true;
      sound.playerOfTheYear(heroWon);
    }
  }, [step, end, heroWon]);

  const skip = () => setStep(end);
  const replay = () => {
    doneRef.current = false;
    setStep(0);
    setRun((r) => r + 1);
  };

  // Escape skips, then closes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      if (step < end) skip();
      else onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const crowned = step >= end;
  const w = winner ? who(winner) : null;
  const points = useCountUp(winner?.points ?? 0, crowned, 1800);
  const stage =
    step === 0 ? "title" : step < count ? "countdown" : step === count ? "drumroll" : "winner";

  return (
    <div className={`poy-ceremony stage-${stage}${heroWon ? " hero-won" : ""}`} role="dialog" aria-label={`${year} Player of the Year`}>
      <div className="poy-ceremony-lights" aria-hidden="true" />
      {crowned && (
        <>
          <Fireworks shells={heroWon ? 16 : 9} duration={heroWon ? 9000 : 6500} />
          <Confetti kind="poy" count={heroWon ? 170 : 110} bursts={heroWon ? 4 : 2} every={1300} duration={heroWon ? 10000 : 7000} />
          <Confetti kind="poy" count={heroWon ? 80 : 40} from="cannons" bursts={heroWon ? 3 : 1} every={1800} duration={heroWon ? 8000 : 5000} />
        </>
      )}
      <div className="poy-ceremony-inner">
        <header className="poy-ceremony-head">
          <div className="poy-ceremony-kicker">The {year} series</div>
          <h1 className="poy-ceremony-title">Player of the Year</h1>
        </header>

        <div className="poy-ceremony-body">
          <section className="poy-ceremony-stage" aria-live="polite">
            {!crowned ? (
              <div className="poy-ceremony-waiting">
                <PoyBracelet year={year} size={200} />
                <p>{stage === "drumroll" ? "And the Player of the Year is…" : stage === "title" ? `${standings.eventsCounted} events. One Player of the Year.` : "The top ten…"}</p>
              </div>
            ) : (
              w &&
              winner && (
                <div className="poy-ceremony-winner">
                  <div className="poy-ceremony-halo" aria-hidden="true" />
                  <div className="poy-ceremony-bracelet">
                    <PoyBracelet year={year} name={w.name} size={280} />
                  </div>
                  {heroWon && <div className="poy-ceremony-you">That's you!</div>}
                  <div className="poy-ceremony-name">
                    {w.name} {w.country && <span className={`fi fi-${countryCode(w.country)} flag`} title={w.country} />}
                  </div>
                  <div className="poy-ceremony-points">{pts(points)} points</div>
                  <div className="poy-ceremony-stats">
                    <span>
                      <b>{winner.wins}</b> {winner.wins === 1 ? "win" : "wins"}
                    </span>
                    <span>
                      <b>{winner.finalTables}</b> final tables
                    </span>
                    <span>
                      <b>{winner.cashes}</b> cashes
                    </span>
                    <span>
                      <b>{money(winner.earnings)}</b> won
                    </span>
                  </div>
                  {heroWon ? (
                    <p className="poy-ceremony-note">The best player of {year}, ahead of {(standings.rows.length - 1).toLocaleString("en-US")} others. Your Player of the Year bracelet is in your bracelet case.</p>
                  ) : heroAt > 0 ? (
                    <p className="poy-ceremony-note">
                      You finished {ordinal(heroAt + 1)} of {standings.rows.length.toLocaleString("en-US")}, with {pts(standings.rows[heroAt]!.points)} points.
                    </p>
                  ) : null}
                </div>
              )
            )}
          </section>

          <ol className="poy-ceremony-board" aria-label="Top ten">
            {top.map((r, i) => {
              const rank = i + 1;
              const shown = revealed(rank);
              const p = who(r);
              return (
                <li key={r.id} className={`poy-ceremony-row rank-${rank}${shown ? " shown" : ""}${r.hero ? " hero" : ""}`}>
                  <span className="poy-ceremony-rank">{rank}</span>
                  {shown ? (
                    <>
                      <span className="poy-ceremony-row-name">
                        {p.name} {p.country && <span className={`fi fi-${countryCode(p.country)} flag`} />}
                      </span>
                      <span className="poy-ceremony-row-points">{pts(r.points)}</span>
                    </>
                  ) : (
                    <span className="poy-ceremony-row-hidden">{rank === 1 ? "?" : ""}</span>
                  )}
                </li>
              );
            })}
          </ol>
        </div>

        <footer className="poy-ceremony-foot">
          {!crowned ? (
            <button className="btn" onClick={skip}>
              Skip to the winner
            </button>
          ) : (
            <>
              <button className="btn" onClick={replay}>
                Watch again
              </button>
              <button className="btn" onClick={onStandings}>
                Full standings
              </button>
              <button className="btn btn-raise" onClick={onClose}>
                {heroWon ? "Take a bow" : "Close"}
              </button>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}

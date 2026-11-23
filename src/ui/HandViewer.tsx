/**
 * Looking back at a finished hand: every player's hole cards, the board as it
 * came, and the full board the deck held (cards never dealt are dimmed).
 */
import { cardFromString } from "../engine/cards";
import type { HandLog } from "../engine/handLog";

const SUIT_SYMBOL = { c: "♣", d: "♦", h: "♥", s: "♠" } as const;
const RANK_LABEL: Record<number, string> = { 10: "10", 11: "J", 12: "Q", 13: "K", 14: "A" };

function MiniCard({ text, dim }: { text: string; dim?: boolean }) {
  const card = cardFromString(text);
  const rank = RANK_LABEL[card.rank] ?? String(card.rank);
  return (
    <span className={`card card-small suit-${card.suit}${dim ? " card-unseen" : ""}`} aria-label={`${rank} of ${card.suit}${dim ? ", never dealt" : ""}`}>
      <span className="card-rank">{rank}</span>
      <span className="card-suit">{SUIT_SYMBOL[card.suit]}</span>
    </span>
  );
}

export function HandViewer({ log, money, onClose }: { log: HandLog; money: (amount: number) => string; onClose: () => void }) {
  const dealt = log.hand.board ? log.hand.board.split(" ").length : 0;
  const full = log.hand.fullBoard.split(" ");
  const players = log.players.slice().sort((a, b) => a.seat - b.seat);
  return (
    <div className="card-backdrop" onClick={onClose}>
      <div className="player-card hand-viewer" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Hand ${log.hand.label ?? log.hand.handNumber}`}>
        <header className="player-card-head">
          <div>
            <div className="player-card-name">Hand {log.hand.label ?? log.hand.handNumber}</div>
            {log.hand.startClockMs !== undefined && (
              <div className="player-card-sub">
                Dealt {clock(log.hand.startClockMs)} · ended {clock(log.hand.endClockMs ?? log.hand.startClockMs)} on the tournament clock
              </div>
            )}
            <div className="player-card-sub">
              Level {log.hand.level} · Blinds {money(log.hand.smallBlind)}/{money(log.hand.bigBlind)} · Pot {money(log.hand.totalPot)} ·{" "}
              {log.hand.ending === "showdown" ? "Showdown" : "No showdown"}
            </div>
          </div>
          <button className="player-card-close" onClick={onClose} aria-label="Close">×</button>
        </header>
        <div className="player-card-body">
          <section>
            <h3>Board<small> · dimmed cards were never dealt</small></h3>
            <div className="viewer-board">
              {full.map((text, i) => (
                <MiniCard key={i} text={text} dim={i >= dealt} />
              ))}
            </div>
          </section>
          <section>
            <h3>Players</h3>
            <table className="viewer-table">
              <tbody>
                {players.map((p) => (
                  <tr key={p.seat} className={p.wonAPot ? "viewer-winner" : p.foldedOn ? "viewer-folded" : ""}>
                    <td className="viewer-pos">{p.position}</td>
                    <td className="viewer-name">{p.name}</td>
                    <td className="viewer-cards">
                      {p.holeCards.split(" ").map((text, i) => (
                        <MiniCard key={i} text={text} />
                      ))}
                    </td>
                    <td className="viewer-what">
                      {p.handDescription ?? (p.foldedOn ? `Folded ${p.foldedOn}` : p.wonAPot ? "Won uncontested" : "")}
                    </td>
                    <td className={`viewer-net${p.net > 0 ? " up" : p.net < 0 ? " down" : ""}`}>
                      {p.net > 0 ? "+" : p.net < 0 ? "−" : ""}
                      {money(Math.abs(p.net))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      </div>
    </div>
  );
}

/** h:mm:ss */
function clock(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

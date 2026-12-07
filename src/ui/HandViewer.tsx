/**
 * Looking back at a finished hand: every player's hole cards, the board as it
 * came, and the full board the deck held (cards never dealt are dimmed), then
 * the betting street by street. Stud: each player's cards in the order dealt,
 * the down cards marked.
 */
import { cardFromString } from "../engine/cards";
import type { HandLog } from "../engine/handLog";
import { isUpCard } from "../engine/stud";

const STREET_NAMES: Record<string, string> = { preflop: "Preflop", flop: "Flop", turn: "Turn", river: "River", third: "Third street", fourth: "Fourth street", fifth: "Fifth street", sixth: "Sixth street", seventh: "Seventh street" };

/** One action in words: "Raise to 1,200", "Bring-in 100", "Call 300, all-in". */
function actionWords(a: HandLog["actions"][number], money: (n: number) => string): string {
  const allIn = a.allIn ? ", all-in" : "";
  switch (a.action) {
    case "fold":
      return "Folds";
    case "check":
      return "Checks";
    case "call":
      return `Calls ${money(a.amount)}${allIn}`;
    case "bringIn":
      return `Brings it in for ${money(a.amount)}${allIn}`;
    case "bet":
      return `${a.street === "third" ? "Completes to" : "Bets"} ${money(a.to)}${allIn}`;
    case "raise":
      return `Raises to ${money(a.to)}${allIn}`;
    case "draw":
      return a.drew ? `Draws ${a.drew}${a.cards ? ` (${a.cards})` : ""}` : "Stands pat";
  }
}

const SUIT_SYMBOL = { c: "♣", d: "♦", h: "♥", s: "♠" } as const;
const RANK_LABEL: Record<number, string> = { 10: "10", 11: "J", 12: "Q", 13: "K", 14: "A" };

function MiniCard({ text, dim, down }: { text: string; dim?: boolean; down?: boolean }) {
  const card = cardFromString(text);
  const rank = RANK_LABEL[card.rank] ?? String(card.rank);
  return (
    <span className={`card card-small suit-${card.suit}${dim ? " card-unseen" : ""}${down ? " card-down" : ""}`} aria-label={`${rank} of ${card.suit}${dim ? ", never dealt" : ""}${down ? ", face down" : ""}`}>
      <span className="card-rank">{rank}</span>
      <span className="card-suit">{SUIT_SYMBOL[card.suit]}</span>
    </span>
  );
}

export function HandViewer({ log, money, onClose }: { log: HandLog; money: (amount: number) => string; onClose: () => void }) {
  const dealt = log.hand.board ? log.hand.board.split(" ").length : 0;
  const full = log.hand.fullBoard ? log.hand.fullBoard.split(" ") : [];
  // Stud: no board (but the one community card when the deck ran short), a bring-in and limits.
  const stud = ["STUD", "STUD8", "RAZZ"].includes(log.hand.variant);
  // Draw games: no board; each betting round after the first follows a draw.
  const draw = ["27SD", "27TD", "PL27TD", "A5TD", "BADUGI", "5CD", "BADEUCY", "BADACEY"].includes(log.hand.variant);
  const streetName = (s: string) =>
    draw ? (log.hand.variant === "27SD" || log.hand.variant === "5CD" ? (s === "preflop" ? "Before the draw" : "After the draw") : ({ preflop: "Before the draw", flop: "First draw", turn: "Second draw", river: "Third draw" } as Record<string, string>)[s] ?? s) : STREET_NAMES[s] ?? s;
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
              Level {log.hand.level} ·{" "}
              {log.hand.bombPot
                ? `Bomb pot · Ante ${money(log.hand.ante ?? 0)} each`
                : stud
                ? `Ante ${money(log.hand.ante ?? 0)} · Bring-in ${money(log.hand.bringIn ?? 0)} · Limits ${money(log.hand.bigBlind)}/${money(log.hand.bigBlind * 2)}`
                : `Blinds ${money(log.hand.smallBlind)}/${money(log.hand.bigBlind)}`}{" "}
              · Pot {money(log.hand.totalPot)} ·{" "}
              {log.hand.ending === "showdown" ? "Showdown" : "No showdown"}
            </div>
          </div>
          <button className="player-card-close" onClick={onClose} aria-label="Close">×</button>
        </header>
        <div className="player-card-body">
          {full.length > 0 && !draw && <section>
            <h3>{stud ? "Community card" : log.hand.board2 ? "Boards" : "Board"}<small> · dimmed cards were never dealt</small></h3>
            <div className="viewer-board">
              {full.map((text, i) => (
                <MiniCard key={i} text={text} dim={i >= dealt} />
              ))}
            </div>
            {log.hand.board2 && (
              <div className="viewer-board">
                {log.hand.board2.split(" ").filter(Boolean).map((text, i) => (
                  <MiniCard key={i} text={text} />
                ))}
              </div>
            )}
          </section>}
          <section>
            <h3>Players</h3>
            <table className="viewer-table">
              <tbody>
                {players.map((p) => (
                  <tr key={p.seat} className={p.wonAPot ? "viewer-winner" : p.foldedOn ? "viewer-folded" : ""}>
                    <td className="viewer-pos">{stud ? "" : p.position}</td>
                    <td className="viewer-name">{p.name}</td>
                    <td className="viewer-cards">
                      {p.holeCards.split(" ").filter(Boolean).map((text, i) => (
                        <MiniCard key={i} text={text} down={stud && !isUpCard(i)} />
                      ))}
                    </td>
                    <td className="viewer-what">
                      {p.boardDescriptions ? (
                        // Two boards: one line each, the board's half they won marked.
                        <span className="viewer-boards">
                          {(["Top", "Bottom"] as const).map((label, b) => (
                            <span key={label} className={p.wonBoards?.[b] ? "viewer-board-won" : ""}>
                              <small>{label}</small> {p.boardDescriptions![b] ?? ""}
                              {p.wonBoards?.[b] ? " ✓" : ""}
                            </span>
                          ))}
                        </span>
                      ) : p.handDescription ?? (p.foldedOn ? (draw ? `Folded: ${streetName(p.foldedOn).toLowerCase()}` : `Folded ${p.foldedOn}`) : p.wonAPot ? "Won uncontested" : "")}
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
          {log.actions.length > 0 && (
            <section>
              <h3>Betting</h3>
              <div className="viewer-actions">
                {log.actions.map((a, i) => {
                  const who = log.players.find((p) => p.seat === a.seat);
                  const newStreet = i === 0 || log.actions[i - 1]!.street !== a.street;
                  return (
                    <div key={i}>
                      {newStreet && <div className="viewer-street">{streetName(a.street)} <small>pot {money(a.potBefore)}</small></div>}
                      <div className={`viewer-action${who?.isHero ? " viewer-hero" : ""}`}>
                        <span>{who?.name ?? `Seat ${a.seat + 1}`}</span>
                        <span>
                          {actionWords(a, money)}
                          {/* A draw: the hand it left them with. */}
                          {a.action === "draw" && a.cards && (
                            <span className="viewer-drawn">{a.cards.split(" ").map((text, k) => <MiniCard key={k} text={text} />)}</span>
                          )}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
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

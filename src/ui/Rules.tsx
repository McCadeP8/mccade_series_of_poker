/**
 * How to play: a page for every game the series deals (`rulesText.ts`), opened
 * on the game being dealt. The games down the side by family (a list to pick
 * from on a phone); the games of this event marked.
 */
import { Fragment, useState, type ReactNode } from "react";
import { RULE_FAMILIES, RULES, type RuleTopic } from "./rulesText";

const SUITS: Record<string, string> = { s: "♠", h: "♥", d: "♦", c: "♣" };

/** "As Kh" as cards: A♠ K♥ (T as 10). */
function Cards({ text }: { text: string }) {
  return (
    <span className="rules-cards">
      {text.split(" ").map((c, i) => (
        <span key={i} className={`rules-card${c[1] === "h" || c[1] === "d" ? " red" : ""}`}>
          {c[0] === "T" ? "10" : c[0]}
          {SUITS[c[1] ?? ""] ?? ""}
        </span>
      ))}
    </span>
  );
}

/** A paragraph with its [cards] drawn and **bold** kept plain. */
function Text({ text }: { text: string }): ReactNode {
  const parts = text.split(/\[([^\]]+)\]/);
  return parts.map((p, i) => (i % 2 ? <Cards key={i} text={p} /> : <Fragment key={i}>{p}</Fragment>));
}

function Page({ topic }: { topic: RuleTopic }) {
  return (
    <article className="rules-page">
      <h2>{topic.name}</h2>
      <p className="rules-short">{topic.short}</p>
      {topic.nuts && (
        <p className="rules-nuts">
          Best possible hand: <Cards text={topic.nuts} />
        </p>
      )}
      {topic.sections.map((s) => {
        // Bullets ("- ") gathered into lists between the paragraphs.
        const blocks: (string | string[])[] = [];
        for (const line of s.text) {
          if (line.startsWith("- ")) {
            const last = blocks[blocks.length - 1];
            if (Array.isArray(last)) last.push(line.slice(2));
            else blocks.push([line.slice(2)]);
          } else blocks.push(line);
        }
        return (
          <section key={s.title}>
            <h3>{s.title}</h3>
            {blocks.map((b, i) =>
              Array.isArray(b) ? (
                <ul key={i}>
                  {b.map((li, j) => (
                    <li key={j}>
                      <Text text={li} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p key={i}>
                  <Text text={b} />
                </p>
              ),
            )}
          </section>
        );
      })}
    </article>
  );
}

export function Rules({
  start,
  here = [],
  onClose,
}: {
  /** The page to open on (a topic id): the game being dealt. */
  start: string;
  /** This event's games (topic ids), marked in the list. */
  here?: readonly string[];
  onClose: () => void;
}) {
  const [id, setId] = useState(() => (RULES.some((r) => r.id === start) ? start : "holdem"));
  const topic = RULES.find((r) => r.id === id)!;
  const marked = new Set(here);
  return (
    <div className="card-backdrop" onClick={onClose}>
      <div className="player-card rules" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="How to play">
        <header className="player-card-head">
          <div>
            <div className="player-card-name">📖 How to play</div>
            <div className="player-card-sub">Every game in the series, as it's dealt here{marked.size ? " · ● this event's games" : ""}</div>
          </div>
          <button className="player-card-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
        <div className="rules-body">
          <nav className="rules-nav" aria-label="Games">
            {RULE_FAMILIES.map((f) => (
              <div key={f} className="rules-family">
                <div className="rules-family-name">{f}</div>
                {RULES.filter((r) => r.family === f).map((r) => (
                  <button key={r.id} className={`rules-link${r.id === id ? " on" : ""}`} onClick={() => setId(r.id)} aria-current={r.id === id}>
                    {r.name}
                    {marked.has(r.id) && <span className="rules-here" title="In this event"> ●</span>}
                  </button>
                ))}
              </div>
            ))}
          </nav>
          <select className="rules-pick" value={id} onChange={(e) => setId(e.target.value)} aria-label="Game">
            {RULE_FAMILIES.map((f) => (
              <optgroup key={f} label={f}>
                {RULES.filter((r) => r.family === f).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                    {marked.has(r.id) ? " ●" : ""}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <Page topic={topic} />
        </div>
      </div>
    </div>
  );
}

/**
 * The Options screen: every setting in the game, grouped. The same panel opens
 * from the main menu and, as an overlay, from the table.
 */
import { useEffect } from "react";
import { QUALITIES, type Quality } from "../players/field";
import { OPTION_GROUPS, OPTION_INFO, QUALITY_INFO, type OptionName, type Options } from "./options";

const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

export function OptionsPanel({
  values,
  onToggle,
  quality,
  onQuality,
  onClose,
  overlay,
}: {
  values: Options;
  onToggle: (name: OptionName) => void;
  quality: Quality;
  onQuality: (q: Quality) => void;
  onClose: () => void;
  /** At the table: shown over the game, with a note that opponent quality waits for the next event. */
  overlay?: boolean;
}) {
  // Over the table, Escape closes it (on the menu, Escape goes back a screen).
  useEffect(() => {
    if (!overlay) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [overlay, onClose]);
  const body = (
    <div className={`options-panel${overlay ? " options-overlay-panel" : ""}`} role="dialog" aria-label="Options" onClick={(e) => e.stopPropagation()}>
      <header className="options-head">
        <h2>Options</h2>
        <button className="options-close" onClick={onClose} aria-label="Close options">
          ×
        </button>
      </header>
      <div className="options-groups">
        {OPTION_GROUPS.map((group) => (
          <section key={group} className="options-group">
            <h3>{group}</h3>
            {OPTION_INFO.filter((o) => o.group === group).map((o) => (
              <button key={o.name} className={`option-row${values[o.name] ? " on" : ""}`} role="switch" aria-checked={values[o.name]} onClick={() => onToggle(o.name)}>
                <span className="option-text">
                  <span className="option-label">{o.label}</span>
                  <span className="option-about">{o.about}</span>
                </span>
                <span className="option-switch" aria-hidden="true">
                  <span className="option-knob" />
                </span>
              </button>
            ))}
            {group === "Gameplay" && (
              <div className="option-row option-row-choice">
                <span className="option-text">
                  <span className="option-label">Opponents</span>
                  <span className="option-about">
                    {QUALITY_INFO[quality]}
                    {overlay ? " Takes effect from your next event." : ""}
                  </span>
                </span>
                <div className="option-choices" role="radiogroup" aria-label="Opponent quality">
                  {QUALITIES.map((q) => (
                    <button key={q} role="radio" aria-checked={quality === q} className={quality === q ? "on" : ""} onClick={() => onQuality(q)}>
                      {cap(q)}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        ))}
      </div>
      <footer className="options-foot">
        <button className="menu-big-button small" onClick={onClose}>
          Done
        </button>
      </footer>
    </div>
  );
  return overlay ? (
    <div className="card-backdrop options-backdrop" onClick={onClose}>
      {body}
    </div>
  ) : (
    body
  );
}

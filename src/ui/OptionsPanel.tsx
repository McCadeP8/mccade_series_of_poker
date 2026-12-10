/**
 * The Options screen: every setting in the game, grouped. The same panel opens
 * from the main menu and, as an overlay, from the table.
 */
import { useEffect, useRef, useState } from "react";
import { describeBackup, exportBackup, readBackup, restoreBackup } from "../game/backup";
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
        {/* Backups: from the menu only (not mid-hand), since restoring replaces everything. */}
        {!overlay && <SavesSection />}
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

/** Back up every save on this device to a file, or restore one (moving to another device). */
function SavesSection() {
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  const backUp = async () => {
    setBusy(true);
    setNote(null);
    try {
      const how = await exportBackup();
      setNote(how === "cancelled" ? null : how === "shared" ? "Backup made." : "Backup downloaded.");
    } catch (e) {
      setNote(`Couldn't make the backup: ${String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const restore = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setNote(null);
    try {
      const backup = await readBackup(file);
      const ok = window.confirm(
        `Restore this backup (${describeBackup(backup)})?\n\nEverything saved on this device now (profiles, careers, events in progress, settings) is replaced by the backup.`,
      );
      if (!ok) return;
      await restoreBackup(backup);
      window.location.reload();
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      if (picker.current) picker.current.value = "";
    }
  };

  return (
    <section className="options-group">
      <h3>Your saves</h3>
      <div className="option-row option-row-choice">
        <span className="option-text">
          <span className="option-label">Backup</span>
          <span className="option-about">
            Saves stay on this device. A backup file holds all of them (profiles, careers, events in progress, settings), to keep safe or to move to another
            device and restore there.
          </span>
          {note && <span className="option-about options-saves-note">{note}</span>}
        </span>
        <div className="option-choices">
          <button disabled={busy} onClick={() => void backUp()}>
            Back up
          </button>
          <button disabled={busy} onClick={() => picker.current?.click()}>
            Restore
          </button>
          <input ref={picker} type="file" hidden onChange={(e) => void restore(e.target.files?.[0])} />
        </div>
      </div>
    </section>
  );
}

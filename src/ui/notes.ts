/**
 * Your notes on opponents, kept in this browser. Opponents come from the same
 * pool every event, so a note on someone is there the next time you meet them.
 * Each of your players keeps their own notes.
 */
const KEY = "mcsop.notes.v1";

type Notes = Record<string, Record<string, string>>;

function load(): Notes {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as Notes) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function noteOn(profileId: string, playerId: number): string {
  return load()[profileId]?.[String(playerId)] ?? "";
}

export function saveNote(profileId: string, playerId: number, text: string): void {
  const all = load();
  const mine = { ...(all[profileId] ?? {}) };
  if (text.trim()) mine[String(playerId)] = text;
  else delete mine[String(playerId)];
  all[profileId] = mine;
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* storage blocked: the note lasts for this visit only */
  }
}

/** Opponents you've written notes on (their pool ids). */
export function notedPlayers(profileId: string): Set<number> {
  return new Set(Object.keys(load()[profileId] ?? {}).map(Number));
}

export function deleteNotes(profileId: string): void {
  const all = load();
  delete all[profileId];
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* fine */
  }
}

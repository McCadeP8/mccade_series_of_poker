/**
 * Your notes on opponents, kept in this browser. Opponents come from the same
 * pool every event, so a note on someone is there the next time you meet them
 * in the same career. Notes belong to one career: starting a new career (after
 * going broke) starts with none.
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

/** Your notes in this career, by opponent pool id. */
export function notesFor(careerKey: string): Map<number, string> {
  return new Map(Object.entries(load()[careerKey] ?? {}).map(([id, text]) => [Number(id), text]));
}

/** Notes belong to one career: a player's key plus when that career started, so a new career starts with none. */
export const careerNotesKey = (profileId: string, careerStartedAt: number | undefined) => `${profileId}:${careerStartedAt ?? 0}`;

export function deleteNotes(profileId: string): void {
  const all = load();
  for (const key of Object.keys(all)) if (key === profileId || key.startsWith(`${profileId}:`)) delete all[key];
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* fine */
  }
}

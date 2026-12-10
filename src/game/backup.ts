/**
 * A backup of everything the game keeps on this device: profiles, careers,
 * the live series, your seat in an event, hand records, notes and settings.
 *
 * Saves live in the browser, one device at a time. A backup file carries them
 * to another device (computer to phone, or phone to phone), or keeps a copy in
 * case the browser clears its storage.
 */
import { bigAll, bigClear, bigSet } from "./bigStore";
import { gunzip, gzip } from "./save";
import { OPTION_INFO } from "../ui/options";

const APP = "mcsop";
const VERSION = 1;

interface Backup {
  app: typeof APP;
  version: number;
  savedAt: string;
  /** Small values from localStorage: profiles, settings, notes. */
  local: Record<string, string>;
  /** Big values from IndexedDB: careers, the series, saved events, hands. */
  big: Record<string, string>;
}

/** The localStorage keys that are the game's: everything under "mcsop.", and the settings. */
const optionKeys = new Set<string>(OPTION_INFO.map((o) => o.name));
const ours = (key: string) => key.startsWith(`${APP}.`) || optionKeys.has(key);

function localEntries(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && ours(key)) out[key] = localStorage.getItem(key) ?? "";
    }
  } catch {
    /* nothing to read */
  }
  return out;
}

/** The whole backup as a file, gzipped. */
export async function makeBackup(): Promise<File> {
  const backup: Backup = { app: APP, version: VERSION, savedAt: new Date().toISOString(), local: localEntries(), big: await bigAll() };
  const packed = await gzip(JSON.stringify(backup));
  const day = backup.savedAt.slice(0, 10);
  return new File([packed], `mcsop-backup-${day}.mcsop`, { type: "application/octet-stream" });
}

/**
 * Hands the backup over: the share sheet on a phone (save to Files, AirDrop,
 * send to yourself), otherwise a download.
 */
export async function exportBackup(): Promise<"shared" | "downloaded" | "cancelled"> {
  const file = await makeBackup();
  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
  if (nav.share && nav.canShare?.({ files: [file] }) && matchMedia("(pointer: coarse)").matches) {
    try {
      await nav.share({ files: [file], title: "McCade's Series of Poker backup" });
      return "shared";
    } catch (e) {
      if ((e as DOMException)?.name === "AbortError") return "cancelled";
      // Sharing failed: fall back to a download.
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return "downloaded";
}

/** Reads a backup file. Throws with a plain message if it isn't one. */
export async function readBackup(file: Blob): Promise<Backup> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await gunzip((await file.text()).trim()));
  } catch {
    throw new Error("That file isn't a McCade's Series of Poker backup.");
  }
  const b = parsed as Partial<Backup>;
  if (b?.app !== APP || typeof b.local !== "object" || typeof b.big !== "object" || !b.local || !b.big) {
    throw new Error("That file isn't a McCade's Series of Poker backup.");
  }
  if ((b.version ?? 0) > VERSION) throw new Error("That backup is from a newer version of the game. Update this one first.");
  return b as Backup;
}

/** What a backup holds, in a line, for the confirm question. */
export function describeBackup(b: Backup): string {
  let profiles = 0;
  try {
    profiles = (JSON.parse(b.local[`${APP}.profiles.v1`] ?? "[]") as unknown[]).length;
  } catch {
    /* unknown */
  }
  const when = new Date(b.savedAt);
  const date = isNaN(when.getTime()) ? "an unknown date" : when.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
  return `${profiles} ${profiles === 1 ? "profile" : "profiles"}, saved ${date}`;
}

/** Replaces everything on this device with the backup. */
export async function restoreBackup(b: Backup): Promise<void> {
  try {
    for (const key of Object.keys(localEntries())) localStorage.removeItem(key);
    for (const [key, value] of Object.entries(b.local)) if (ours(key)) localStorage.setItem(key, value);
  } catch (e) {
    throw new Error(`Couldn't restore the settings and profiles (${String(e)}).`);
  }
  await bigClear();
  for (const [key, value] of Object.entries(b.big)) {
    if (!(await bigSet(key, value))) throw new Error("This device ran out of room restoring the backup.");
  }
}

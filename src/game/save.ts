import { bigGet, bigRemove, bigSet } from "./bigStore";
/**
 * Save and resume (build step 18). The game saves the whole event at the end of
 * every hand: the tournament (tables, players, arrivals, clock, events), the
 * time banks, the stat trackers and the hand feed. Reloading the page and
 * pressing Continue rebuilds exactly that state.
 *
 * JSON can't hold everything the state uses (Infinity re-entries, Maps of
 * stats, Sets of hand numbers, `undefined` in arrays), so `encode` tags those
 * values and `decode` turns the tags back. Plain JSON stays plain.
 */

const TAG = "$t";

type Tagged =
  | { [TAG]: "num"; v: "Infinity" | "-Infinity" | "NaN" | "-0" }
  | { [TAG]: "undef" }
  | { [TAG]: "map"; v: [unknown, unknown][] }
  | { [TAG]: "set"; v: unknown[] }
  | { [TAG]: "i32"; v: number[] }
  | { [TAG]: "f64"; v: number[] };

function toPlain(value: unknown): unknown {
  if (typeof value === "number") {
    if (Number.isNaN(value)) return { [TAG]: "num", v: "NaN" };
    if (value === Infinity) return { [TAG]: "num", v: "Infinity" };
    if (value === -Infinity) return { [TAG]: "num", v: "-Infinity" };
    if (Object.is(value, -0)) return { [TAG]: "num", v: "-0" };
    return value;
  }
  if (value === undefined) return { [TAG]: "undef" };
  if (value === null || typeof value !== "object") return value;
  if (value instanceof Map) return { [TAG]: "map", v: [...value].map(([k, v]) => [toPlain(k), toPlain(v)]) };
  if (value instanceof Set) return { [TAG]: "set", v: [...value].map(toPlain) };
  if (value instanceof Int32Array) return { [TAG]: "i32", v: [...value] };
  if (value instanceof Float64Array) return { [TAG]: "f64", v: [...value] };
  if (Array.isArray(value)) return value.map(toPlain);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    // A missing optional field and one set to undefined read the same: leave it out.
    if (v !== undefined && typeof v !== "function") out[k] = toPlain(v);
  }
  return out;
}

function fromPlain(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(fromPlain);
  const obj = value as Record<string, unknown>;
  if (typeof obj[TAG] === "string") {
    const t = obj as Tagged;
    switch (t[TAG]) {
      case "num":
        return t.v === "NaN" ? NaN : t.v === "Infinity" ? Infinity : t.v === "-Infinity" ? -Infinity : -0;
      case "undef":
        return undefined;
      case "map":
        return new Map(t.v.map(([k, v]) => [fromPlain(k), fromPlain(v)]));
      case "set":
        return new Set(t.v.map(fromPlain));
      case "i32":
        return Int32Array.from(t.v);
      case "f64":
        return Float64Array.from(t.v);
    }
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) out[k] = fromPlain(v);
  return out;
}

/** Any game state as text. */
export const encode = (value: unknown): string => JSON.stringify(toPlain(value));
/** Text from `encode`, back to the state it came from. */
export const decode = <T>(text: string): T => fromPlain(JSON.parse(text)) as T;

const SAVE_KEY = "mcsop.save.v1";

/** Storage the save uses: the browser's localStorage, or a stand-in for tests. */
export interface SaveStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const browserStore = (): SaveStore | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

/**
 * Saves are gzipped, then stored as base64 text: a big event's state (every
 * bust hand is kept) is several MB of JSON, more than browser storage allows,
 * but hand logs shrink about tenfold.
 */
const GZ = "gz:";

export async function gzip(text: string): Promise<string> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return GZ + btoa(binary);
}

export async function gunzip(stored: string): Promise<string> {
  if (!stored.startsWith(GZ)) return stored;
  const binary = atob(stored.slice(GZ.length));
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
}

/** Bumped by every write and clear, so a slow write never lands after a newer one. */
let generation = 0;

/** Writes the save. False if storage refused it (full or blocked): the game plays on unsaved. */
/** With no store given, the save goes to IndexedDB (`bigStore.ts`): localStorage is too small for a big event. */
export async function writeSave(value: unknown, store?: SaveStore | null): Promise<boolean> {
  if (store === null) return false;
  const mine = ++generation;
  try {
    const text = typeof CompressionStream === "undefined" ? encode(value) : await gzip(encode(value));
    if (mine !== generation) return false;
    if (!store) return await bigSet(SAVE_KEY, text);
    store.setItem(SAVE_KEY, text);
    return true;
  } catch {
    return false;
  }
}

export async function readSave<T>(store?: SaveStore | null): Promise<T | null> {
  if (store === null) return null;
  try {
    const raw = store ? store.getItem(SAVE_KEY) : await bigGet(SAVE_KEY);
    return raw ? decode<T>(await gunzip(raw)) : null;
  } catch {
    return null;
  }
}

/** Whether a save exists, without reading it. */
export function hasSave(store: SaveStore | null = browserStore()): boolean {
  try {
    return !!store?.getItem(SAVE_KEY);
  } catch {
    return false;
  }
}

export function clearSave(store?: SaveStore | null): void {
  generation++;
  if (store === undefined) {
    void bigRemove(SAVE_KEY);
    return;
  }
  try {
    store?.removeItem(SAVE_KEY);
  } catch {
    /* fine */
  }
}

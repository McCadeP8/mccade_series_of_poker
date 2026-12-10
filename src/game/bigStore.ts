/**
 * Storage for the big saves (your seat in an event, the live series, hand
 * records): the browser's IndexedDB, which holds hundreds of MB, where
 * localStorage stops at about 5 MB for the whole site. A big field's event plus
 * a series' worth of reviews went past that, and a save that doesn't fit is
 * simply refused: then there was no seat to come back to.
 *
 * Values saved in localStorage by older versions are read from there once,
 * moved over and removed. Without IndexedDB (tests, old browsers) it falls
 * back to localStorage.
 */
const DB = "mcsop";
const STORE = "kv";

let opening: Promise<IDBDatabase | null> | null = null;
function db(): Promise<IDBDatabase | null> {
  if (opening) return opening;
  opening = new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return opening;
}

function run<T>(d: IDBDatabase, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

const ls = (): Storage | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

export async function bigGet(key: string): Promise<string | null> {
  const d = await db();
  if (d) {
    try {
      const v = await run<unknown>(d, "readonly", (s) => s.get(key));
      if (typeof v === "string") return v;
    } catch {
      /* fall through to localStorage */
    }
  }
  const old = ls()?.getItem(key) ?? null;
  // An older save: move it over (and free the space it took).
  if (old !== null && d) {
    try {
      await run(d, "readwrite", (s) => s.put(old, key));
      ls()?.removeItem(key);
    } catch {
      /* keep it where it is */
    }
  }
  return old;
}

/** Stores a value. False if it couldn't be stored anywhere. */
export async function bigSet(key: string, value: string): Promise<boolean> {
  const d = await db();
  if (d) {
    try {
      await run(d, "readwrite", (s) => s.put(value, key));
      try {
        ls()?.removeItem(key);
      } catch {
        /* fine */
      }
      return true;
    } catch (e) {
      console.warn("Couldn't save to IndexedDB", e);
    }
  }
  try {
    ls()?.setItem(key, value);
    return !!ls();
  } catch {
    return false;
  }
}

export async function bigRemove(key: string): Promise<void> {
  try {
    ls()?.removeItem(key);
  } catch {
    /* fine */
  }
  const d = await db();
  if (d) await run(d, "readwrite", (s) => s.delete(key)).catch(() => undefined);
}

/** Removes every key starting with `prefix`. */
export async function bigRemovePrefix(prefix: string): Promise<void> {
  const store = ls();
  try {
    if (store) for (let i = store.length - 1; i >= 0; i--) {
      const k = store.key(i);
      if (k?.startsWith(prefix)) store.removeItem(k);
    }
  } catch {
    /* fine */
  }
  const d = await db();
  if (d) await run(d, "readwrite", (s) => s.delete(IDBKeyRange.bound(prefix, prefix + "￿"))).catch(() => undefined);
}

/** Every key and value in the big store (for a backup). */
export async function bigAll(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const d = await db();
  if (d) {
    await new Promise<void>((resolve) => {
      try {
        const tx = d.transaction(STORE, "readonly");
        const req = tx.objectStore(STORE).openCursor();
        req.onsuccess = () => {
          const cursor = req.result;
          if (!cursor) return;
          if (typeof cursor.value === "string") out[String(cursor.key)] = cursor.value;
          cursor.continue();
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  return out;
}

/** Empties the big store (before a backup is restored). */
export async function bigClear(): Promise<void> {
  const d = await db();
  if (d) await run(d, "readwrite", (s) => s.clear()).catch(() => undefined);
}

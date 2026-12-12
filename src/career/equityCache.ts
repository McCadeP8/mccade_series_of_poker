/**
 * The accuracy measure's run-outs, saved between visits: each decision is
 * worked out once, ever (by a worker, off the page), however long the record
 * grows. Stored gzipped in the same big store as the hands.
 */
import { bigGet, bigSet } from "../game/bigStore";
import { gunzip, gzip } from "../game/save";
import { rememberChances, rememberedChances } from "./handMeasures";

const KEY = "mcsop.equityCache.v1";
let loaded: Promise<void> | null = null;

/** Loads what was saved (once a visit). */
export function loadEquityCache(): Promise<void> {
  loaded ??= (async () => {
    try {
      const raw = await bigGet(KEY);
      if (!raw) return;
      const pairs = JSON.parse(await gunzip(raw)) as [string, number][];
      // Saved to three places (plenty for comparing with a price), -1 for "can't be judged".
      rememberChances(pairs.map(([k, v]) => [k, v < 0 ? null : v] as const));
    } catch {
      /* A bad or missing cache only means working things out again. */
    }
  })();
  return loaded;
}

export async function saveEquityCache(): Promise<void> {
  try {
    const pairs = rememberedChances().map(([k, v]) => [k, v === null ? -1 : Math.round(v * 1000) / 1000]);
    const text = JSON.stringify(pairs);
    await bigSet(KEY, typeof CompressionStream === "undefined" ? text : await gzip(text));
  } catch {
    /* Not saved: worked out again next visit. */
  }
}

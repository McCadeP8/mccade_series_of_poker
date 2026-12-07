import { beforeEach, describe, expect, it } from "vitest";
import { emptyStats } from "../bots/skillStats";
import { deleteSessions, loadSessions, saveSession, type QuickSession } from "./userSessions";

// A plain in-memory localStorage (the tests run outside a browser).
beforeEach(() => {
  const store = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
});

const session = (id: string, startedAt: number, handCount = 10): QuickSession => ({
  id,
  mode: id.startsWith("quickGame") ? "quickGame" : "quickTournament",
  name: "No-Limit Hold'em",
  startedAt,
  updatedAt: startedAt,
  stats: emptyStats(),
  grid: {},
  handCount,
});

describe("User Stats sessions", () => {
  it("keeps each profile's sessions apart, oldest first, one record per session", async () => {
    await saveSession("p1", session("quickGame-2", 200), []);
    await saveSession("p1", session("quickTournament-1", 100), []);
    await saveSession("p2", session("quickGame-9", 50), []);
    // Saving the same session again replaces it (a Quick Game saved every few hands).
    await saveSession("p1", { ...session("quickGame-2", 200), handCount: 25 }, []);
    const mine = loadSessions("p1");
    expect(mine.map((s) => s.id)).toEqual(["quickTournament-1", "quickGame-2"]);
    expect(mine[1]!.handCount).toBe(25);
    expect(loadSessions("p2")).toHaveLength(1);
  });

  it("doesn't keep a session with no hands, and forgets a deleted profile's", async () => {
    await saveSession("p1", session("quickGame-3", 300, 0), []);
    expect(loadSessions("p1")).toHaveLength(0);
    await saveSession("p1", session("quickGame-4", 400), []);
    deleteSessions("p1");
    expect(loadSessions("p1")).toHaveLength(0);
  });
});

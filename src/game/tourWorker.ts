/**
 * The background worker: runs the tables you aren't watching (see
 * `offscreen.ts`) off the page's thread, so your table never waits on them.
 *
 * Messages in:  { type: "init", init, seed }  then  { type: "job", id, job }
 * Messages out: { type: "progress", id, progress }, { type: "done", id, result }, { type: "error", id, message }
 */
import { createRng } from "../engine/rng";
import { runJob, type FieldInit, type Job } from "./offscreen";

const ctx = self as unknown as { postMessage(message: unknown): void; onmessage: ((e: MessageEvent) => void) | null };

let init: FieldInit | null = null;
let rng = createRng(1);
const PROGRESS_EVERY_MS = 150;

ctx.onmessage = (e: MessageEvent) => {
  const msg = e.data as { type: "init"; init: FieldInit; seed: number } | { type: "job"; id: number; job: Job };
  if (msg.type === "init") {
    init = msg.init;
    rng = createRng((msg.seed ^ 0x51ed270b) >>> 0);
    return;
  }
  try {
    if (!init && msg.job.kind !== "series") throw new Error("The worker has no field yet");
    let last = 0;
    const result = runJob(init ?? { heroId: 0, field: [] }, msg.job, rng, (progress) => {
      const now = Date.now();
      if (now - last < PROGRESS_EVERY_MS) return;
      last = now;
      ctx.postMessage({ type: "progress", id: msg.id, progress });
    });
    ctx.postMessage({ type: "done", id: msg.id, result });
  } catch (error) {
    ctx.postMessage({ type: "error", id: msg.id, message: error instanceof Error ? error.message : String(error) });
  }
};

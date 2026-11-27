/**
 * The game screen's handle on the background worker: send a job, get a promise
 * of its result. Without workers (or if the worker fails) jobs run on the page
 * instead, with the same results, just not in the background.
 */
import { createRng } from "../engine/rng";
import { runJob, type FieldInit, type Job, type JobResult, type Progress } from "./offscreen";

interface Pending {
  readonly job: Job;
  readonly resolve: (result: JobResult) => void;
  readonly onProgress?: (p: Progress) => void;
}

export class TourRunner {
  private worker: Worker | null = null;
  private init: FieldInit | null = null;
  private seed = 1;
  private rng = createRng(1);
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();

  constructor() {
    try {
      this.worker = new Worker(new URL("./tourWorker.ts", import.meta.url), { type: "module" });
      this.worker.onmessage = (e: MessageEvent) => this.onMessage(e.data);
      this.worker.onerror = (e) => {
        e.preventDefault?.();
        this.fallBack(`worker failed: ${e.message}`);
      };
    } catch {
      this.worker = null;
    }
  }

  /** Whether jobs run in the background. */
  get inBackground(): boolean {
    return this.worker !== null;
  }

  /** A new event: who plays. Jobs sent after this use the new field. */
  setField(init: FieldInit, seed: number): void {
    this.init = init;
    this.seed = seed;
    this.rng = createRng((seed ^ 0x51ed270b) >>> 0);
    this.worker?.postMessage({ type: "init", init, seed });
  }

  run(job: Job, onProgress?: (p: Progress) => void): Promise<JobResult> {
    if (!this.worker) return Promise.resolve().then(() => this.runHere(job, onProgress));
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.pending.set(id, { job, resolve, onProgress });
      this.worker!.postMessage({ type: "job", id, job });
    });
  }

  private runHere(job: Job, onProgress?: (p: Progress) => void): JobResult {
    if (job.kind === "series") return runJob(job.init, job, this.rng, onProgress);
    if (!this.init) throw new Error("No field set");
    return runJob(this.init, job, this.rng, onProgress);
  }

  private onMessage(msg: { type: "progress"; id: number; progress: Progress } | { type: "done"; id: number; result: JobResult } | { type: "error"; id: number; message: string }) {
    const job = this.pending.get(msg.id);
    if (!job) return;
    if (msg.type === "progress") {
      job.onProgress?.(msg.progress);
      return;
    }
    this.pending.delete(msg.id);
    if (msg.type === "done") job.resolve(msg.result);
    else {
      console.error(`Background job failed (${msg.message}); running it on the page instead.`);
      job.resolve(this.runHere(job.job, job.onProgress));
    }
  }

  /** The worker is gone: run everything waiting (and everything after) on the page. */
  private fallBack(reason: string) {
    console.error(`Background tables: ${reason}; running them on the page instead.`);
    this.worker?.terminate();
    this.worker = null;
    if (this.init) this.setField(this.init, this.seed);
    const waiting = [...this.pending.values()];
    this.pending.clear();
    for (const p of waiting) p.resolve(this.runHere(p.job, p.onProgress));
  }
}

let shared: TourRunner | null = null;
/** The one runner for the page. */
export const tourRunner = () => (shared ??= new TourRunner());

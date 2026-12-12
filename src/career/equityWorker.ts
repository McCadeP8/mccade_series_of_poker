/// <reference lib="webworker" />
/** Runs the accuracy measure's decisions out off the page: a batch in, each decision's chance back. */
import { runEquityJob, type EquityJob } from "./handMeasures";

self.onmessage = (e: MessageEvent<{ jobs: EquityJob[] }>) => {
  const out = e.data.jobs.map((j) => [j.key, runEquityJob(j)] as const);
  (self as unknown as Worker).postMessage(out);
};

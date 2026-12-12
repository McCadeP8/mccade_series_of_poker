/**
 * The season simulation's helper (`seasonSim.ts`): plays one stretch of one event
 * (already drawn by the main process, which keeps who is where) and sends it back.
 */
import { parentPort } from "node:worker_threads";
import { createRng } from "../engine/rng";
import { advanceEvent } from "../series/world";

parentPort!.on("message", (m) => {
  const started = Date.now();
  const banks: number[] = m.banks.slice();
  const tour = advanceEvent(m.tour, m.times, m.goal, m.init, banks, createRng(m.seed));
  parentPort!.postMessage({ id: m.id, tour, banks, secs: (Date.now() - started) / 1000 });
});

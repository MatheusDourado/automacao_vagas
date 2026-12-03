import { parentPort, workerData } from "node:worker_threads";
import { claimTask, openDatabase } from "../src/index.ts";

const { filename, gate, now, leaseUntil } = workerData as {
  filename: string;
  gate: SharedArrayBuffer;
  now: string;
  leaseUntil: string;
};
const db = openDatabase(filename);
try {
  parentPort?.postMessage("ready");
  if (Atomics.wait(new Int32Array(gate), 0, 0, 5000) === "timed-out") {
    throw new Error("Concurrent claim test did not release both consumers");
  }
  parentPort?.postMessage(claimTask(db, { now, leaseUntil }));
} finally {
  db.$client.close();
}

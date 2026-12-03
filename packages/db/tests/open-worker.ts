import { parentPort, workerData } from "node:worker_threads";
import { openDatabase } from "../src/index.ts";

const { filename, gate } = workerData as { filename: string; gate: SharedArrayBuffer };
parentPort?.postMessage("ready");
if (Atomics.wait(new Int32Array(gate), 0, 0, 5000) === "timed-out") {
  throw new Error("Concurrent open test did not release all callers");
}
const db = openDatabase(filename);
try {
  parentPort?.postMessage("opened");
} finally {
  db.$client.close();
}

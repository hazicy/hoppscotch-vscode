import { parentPort, workerData } from "node:worker_threads";
import { runPreRequestScript, runTestScript } from "./node.js";

const { phase, options, script } = workerData;
const run = phase === "pre" ? runPreRequestScript : runTestScript;
const result = await run(script, {
  ...options,
  cookies: null,
  experimentalScriptingSandbox: true,
})();
parentPort.postMessage(result);

import { rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { buildSandbox } from "./build-sandbox.mjs";

const defaultOutdir = fileURLToPath(new URL("./dist/", import.meta.url));
export async function buildRuntime({ outdir = defaultOutdir } = {}) {
  await rm(outdir, { recursive: true, force: true });
  await buildSandbox(outdir);
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await buildRuntime();
}

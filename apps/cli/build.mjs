import { build } from "esbuild";
import { chmod } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { buildSandbox } from "../../packages/runtime/build-sandbox.mjs";
const outdir = fileURLToPath(new URL("./dist/", import.meta.url));
await buildSandbox(outdir);
await build({
  entryPoints: [fileURLToPath(new URL("./src/main.js", import.meta.url))],
  outfile: `${outdir}/onapi.js`,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  banner: {
    js: "#!/usr/bin/env node\nimport { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
});
await chmod(`${outdir}/onapi.js`, 0o755);

import { execFileSync } from "node:child_process";
import {
  cp,
  mkdir,
  mkdtemp,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const upstream = "https://github.com/hoppscotch/hoppscotch.git";
const revision = "f690151d3f262c97305f87ddf141c6c39699b21e";
const cache = fileURLToPath(
  new URL("../../artifacts/hoppscotch-sandbox/", import.meta.url),
);
const packageName = "@hoppscotch/js-sandbox";

function run(command, args, cwd) {
  execFileSync(command, args, { cwd, stdio: "inherit" });
}

async function isBuilt(directory) {
  return stat(join(directory, "node.js")).then(
    (file) => file.isFile(),
    () => false,
  );
}

async function buildUpstream(destination) {
  await mkdir(cache, { recursive: true });
  const temp = await mkdtemp(join(cache, ".build-"));
  try {
    const source = join(temp, "source");
    const output = join(temp, "package");
    await mkdir(source);
    run("git", ["init", "-q"], source);
    run(
      "git",
      [
        "fetch",
        "--depth=1",
        process.env.ONAPI_HOPPSCOTCH_SOURCE || upstream,
        revision,
      ],
      source,
    );
    run("git", ["checkout", "-q", "--detach", revision], source);
    run(
      "corepack",
      [
        "pnpm",
        "--filter",
        `${packageName}...`,
        "install",
        "--frozen-lockfile",
        "--ignore-scripts",
      ],
      source,
    );
    for (const task of ["build:code", "build:decl"]) {
      run("corepack", ["pnpm", "--filter", "@hoppscotch/data", task], source);
    }
    run("corepack", ["pnpm", "--filter", packageName, "build"], source);
    await cp(join(source, "packages/hoppscotch-js-sandbox/dist"), output, {
      recursive: true,
    });
    await cp(join(source, "LICENSE"), join(output, "LICENSE"));
    await writeFile(
      join(output, "package.json"),
      JSON.stringify({
        name: packageName,
        type: "module",
        revision,
        exports: { "./node": "./node.js" },
      }) + "\n",
    );
    try {
      await rename(output, destination);
    } catch (error) {
      if (!(await isBuilt(destination))) throw error;
    }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

export async function buildSandbox(outdir) {
  const artifact = join(cache, revision);
  if (!(await isBuilt(artifact))) {
    await buildUpstream(artifact);
  }
  const destination = join(outdir, "sandbox");
  await rm(destination, { recursive: true, force: true });
  await cp(artifact, destination, {
    recursive: true,
    filter: (source) => {
      const name = basename(source);
      return (
        source === artifact ||
        name === "package.json" ||
        name === "LICENSE" ||
        (name.endsWith(".js") && name !== "web.js")
      );
    },
  });
  await cp(
    new URL("./src/scripts/worker.mjs", import.meta.url),
    join(destination, "worker.mjs"),
  );
}

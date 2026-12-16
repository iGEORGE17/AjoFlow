import { spawn, spawnSync } from "node:child_process";
import path from "node:path";

const tscBin = path.resolve(import.meta.dirname, "../node_modules/.bin/tsc");

const initialBuild = spawnSync(tscBin, ["-p", "tsconfig.build.json"], {
  stdio: "inherit",
});

if (initialBuild.status !== 0) {
  process.exit(initialBuild.status ?? 1);
}

const tscWatch = spawn(
  tscBin,
  ["-p", "tsconfig.build.json", "--watch", "--preserveWatchOutput"],
  { stdio: "inherit" },
);

const serverProcess = spawn(process.execPath, ["--watch", "dist/bootstrap.js"], {
  stdio: "inherit",
});

function shutdown(signal) {
  tscWatch.kill(signal);
  serverProcess.kill(signal);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

serverProcess.on("exit", (code) => {
  tscWatch.kill("SIGTERM");
  process.exit(code ?? 0);
});

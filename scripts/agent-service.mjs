import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA = path.join(ROOT, "data");
const URL_FILE = path.join(DATA, "vercel-url.txt");
const LOG_FILE = path.join(DATA, "agent.log");

function getOrigin() {
  const value = fs.readFileSync(URL_FILE, "utf8").trim();
  const url = new URL(value);
  if (url.protocol !== "https:" || !/^\/?$/.test(url.pathname) || url.search || url.hash) {
    throw new Error("data/vercel-url.txt harus berisi origin HTTPS Vercel saja.");
  }
  return url.origin;
}

fs.mkdirSync(DATA, { recursive: true });
const origin = getOrigin();
const log = fs.createWriteStream(LOG_FILE, { flags: "a" });
const child = spawn(process.execPath, [path.join(ROOT, "scripts", "dev.mjs")], {
  cwd: ROOT,
  env: {
    ...process.env,
    SCAN_KEY: "",
    SCAN_FRONTEND_URL: origin,
    SCAN_ALLOWED_ORIGINS: origin,
  },
  stdio: ["ignore", "pipe", "pipe"],
});

child.stdout.pipe(log, { end: false });
child.stderr.pipe(log, { end: false });

let stopping = false;
function stop(signal) {
  if (stopping) return;
  stopping = true;
  child.kill(signal);
}

process.on("SIGINT", () => stop("SIGINT"));
process.on("SIGTERM", () => stop("SIGTERM"));
child.on("error", (error) => {
  log.write(`[agent-service] ${error.stack ?? error}\n`);
  process.exitCode = 1;
  log.end();
});
child.on("exit", (code, signal) => {
  if (signal) log.write(`[agent-service] stopped by ${signal}\n`);
  log.end();
  process.exitCode = code ?? 1;
});

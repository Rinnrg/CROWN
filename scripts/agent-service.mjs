import fs from "node:fs";
import net from "node:net";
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
let stopping = false;
let child;
function stop(signal) {
  if (stopping) return;
  stopping = true;
  child?.kill(signal);
}

process.on("SIGINT", () => stop("SIGINT"));
process.on("SIGTERM", () => stop("SIGTERM"));

function isPortInUse(port) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: "127.0.0.1", port });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", (error) => {
      socket.destroy();
      if (error.code === "ECONNREFUSED" || error.code === "EHOSTUNREACH") resolve(false);
      else reject(error);
    });
  });
}

const port = Number(process.env.PORT || 3000);
let waitingLogged = false;
while (!stopping && await isPortInUse(port)) {
  if (!waitingLogged) {
    log.write(`[agent-service] port ${port} sedang dipakai; menunggu sebelum menjalankan agent.\n`);
    waitingLogged = true;
  }
  await new Promise((resolve) => setTimeout(resolve, 3000));
}
if (stopping) {
  log.end();
  process.exit(0);
}

child = spawn(process.execPath, [path.join(ROOT, "scripts", "dev.mjs")], {
  cwd: ROOT,
  env: {
    ...process.env,
    PORT: String(port),
    SCAN_KEY: "",
    SCAN_FRONTEND_URL: origin,
    SCAN_ALLOWED_ORIGINS: origin,
  },
  stdio: ["ignore", "pipe", "pipe"],
});

child.stdout.pipe(log, { end: false });
child.stderr.pipe(log, { end: false });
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

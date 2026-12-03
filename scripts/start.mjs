// `npm start`: server produksi (HTTP). Taruh di belakang Cloudflare Tunnel / Tailscale Funnel untuk HTTPS publik.
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ROOT = process.cwd();
const PORT = process.env.PORT || "3000";
let key = process.env.SCAN_KEY;
if (!key) {
  const f = path.join(ROOT, ".scan_key");
  key = fs.existsSync(f) ? fs.readFileSync(f, "utf8").trim() : crypto.randomBytes(9).toString("base64url");
  fs.writeFileSync(f, key);
}
console.log(`\nServer produksi di http://localhost:${PORT}/?k=${key}\n(Untuk akses dari internet/HP lewat HTTPS, lihat README bagian "Deploy".)\n`);
const nextBin = require.resolve("next/dist/bin/next");
const child = spawn(process.execPath, [nextBin, "start", "-H", "0.0.0.0", "-p", PORT], { stdio: "inherit", env: { ...process.env, SCAN_KEY: key } });
child.on("exit", (c) => process.exit(c ?? 0));

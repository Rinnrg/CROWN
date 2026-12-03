// `npm run dev`: server Next.js dengan HTTPS (kamera HP butuh HTTPS) + kunci akses + alamat LAN.
import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const ROOT = process.cwd();
const PORT = process.env.PORT || "3000";
const require = createRequire(import.meta.url);

const SKIP = /^(utun|awdl|llw|bridge|vmnet|vboxnet|docker|veth|br-|ap\d|anpi|gif|stf|lo)/i;
const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
function lanAll() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    if (SKIP.test(name)) continue;
    for (const i of list ?? []) {
      if (i.family !== "IPv4" || i.internal || i.address.startsWith("169.254.")) continue;
      out.push({ address: i.address, score: (name === "en0" ? 100 : /^en\d/.test(name) ? 80 : 50) + (PRIVATE.test(i.address) ? 10 : 0) });
    }
  }
  return out.sort((a, b) => b.score - a.score).map((x) => x.address);
}
const lanList = lanAll();
const lanIp = () => lanList[0] ?? "127.0.0.1";

function getKey() {
  if (process.env.SCAN_KEY) return process.env.SCAN_KEY;
  const f = path.join(ROOT, ".scan_key");
  if (fs.existsSync(f)) return fs.readFileSync(f, "utf8").trim();
  const k = crypto.randomBytes(9).toString("base64url");
  fs.writeFileSync(f, k);
  return k;
}

function ensureCert(ip) {
  const ips = [...new Set([ip, ...lanList])];
  const stampValue = ips.join(",");
  const dir = path.join(ROOT, ".certs");
  fs.mkdirSync(dir, { recursive: true });
  const [cert, key, stamp] = ["cert.pem", "key.pem", "ip.txt"].map((n) => path.join(dir, n));
  if ([cert, key, stamp].every(fs.existsSync) && fs.readFileSync(stamp, "utf8").trim() === stampValue) return { cert, key };
  const cnf = path.join(dir, "openssl.cnf");
  fs.writeFileSync(cnf, `[req]\ndistinguished_name=dn\nx509_extensions=v3\nprompt=no\n[dn]\nCN=scan-indexing\n[v3]\nsubjectAltName=DNS:localhost,IP:127.0.0.1,${ips.map((x) => `IP:${x}`).join(",")}\n`);
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "825", "-config", cnf], { stdio: "ignore" });
  fs.writeFileSync(stamp, stampValue);
  return { cert, key };
}

try {
  execFileSync(process.execPath, [path.join(ROOT, "scripts", "copy-assets.mjs")], { stdio: "inherit" });
} catch {
  /* aset visi hanya diperlukan untuk baca foto */
}

const ip = lanIp();
const key = getKey();
const { cert, key: keyFile } = ensureCert(ip);
const desktop = `https://localhost:${PORT}/?k=${key}`;
const phone = `https://${ip}:${PORT}/phone`;

console.log("\n" + "=".repeat(64));
console.log("Buka di LAPTOP (otomatis terbuka di browser):\n\n   " + desktop + "\n");
console.log("Sambungkan HP: di web laptop tekan Scan -> Buat kode, lalu ketik kode 6 digit di HP.");
console.log("Halaman HP: " + phone + "   (QR-nya juga ada di web laptop)");
if (lanList.length > 1) console.log("Alamat lain bila HP tidak bisa membuka: " + lanList.slice(1).map((x) => `https://${x}:${PORT}/phone`).join("  "));
console.log("");
console.log("Kunci laptop: " + key + "   (hanya diminta bila web laptop dibuka tanpa ?k=...)");
console.log("Browser akan memperingatkan sertifikat (dibuat lokal): pilih Lanjutkan.");
console.log("=".repeat(64) + "\n");

const nextBin = require.resolve("next/dist/bin/next");
const child = spawn(
  process.execPath,
  [nextBin, "dev", "-H", "0.0.0.0", "-p", PORT, "--experimental-https", "--experimental-https-key", keyFile, "--experimental-https-cert", cert],
  { stdio: "inherit", env: { ...process.env, SCAN_KEY: key } },
);
if (process.platform === "darwin" && !process.env.NO_OPEN) setTimeout(() => { try { spawn("open", [desktop], { stdio: "ignore", detached: true }).unref(); } catch {} }, 4000);
child.on("exit", (c) => process.exit(c ?? 0));

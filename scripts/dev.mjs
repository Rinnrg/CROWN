// `npm run dev`: server Next.js dengan HTTPS (kamera HP butuh HTTPS) + kunci akses + alamat LAN.
import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const ROOT = process.cwd();
const PORT = process.env.PORT || "3000";
const require = createRequire(import.meta.url);

const SKIP = /^(utun|awdl|llw|bridge|vmnet|vboxnet|docker|veth|br-|ap\d|anpi|gif|stf|lo|vEthernet|VirtualBox|VMware|Bluetooth|TAP|TUN|Tailscale|WireGuard|ZeroTier|OpenVPN)/i;
const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
function lanAll() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    if (SKIP.test(name)) continue;
    for (const i of list ?? []) {
      if ((i.family !== "IPv4" && i.family !== 4) || i.internal || i.address.startsWith("169.254.")) continue;
      const score =
        (name === "en0" || /^wi-?fi/i.test(name) ? 100 : /^en\d|^ethernet/i.test(name) ? 80 : 50) +
        (PRIVATE.test(i.address) ? 10 : 0);
      out.push({ address: i.address, score });
    }
  }
  return out.sort((a, b) => b.score - a.score).map((x) => x.address);
}
const lanList = lanAll();
const lanIp = () => lanList[0] ?? "127.0.0.1";
function macLocalHost() {
  const name = execFileSync("scutil", ["--get", "LocalHostName"], { encoding: "utf8" }).trim();
  if (!name) throw new Error("Nama Bonjour Mac tidak tersedia.");
  return `${name.toLowerCase()}.local`;
}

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
  const macHost = process.platform === "darwin" ? macLocalHost() : "";
  const dnsNames = ["localhost", ...(macHost ? [macHost] : [])];
  const stampValue = `${dnsNames.join(",")};${ips.join(",")}`;
  const dir = path.join(ROOT, ".certs");
  fs.mkdirSync(dir, { recursive: true });
  const [cert, key, stamp] = ["cert.pem", "key.pem", "ip.txt"].map((n) => path.join(dir, n));
  if ([cert, key, stamp].every(fs.existsSync) && fs.readFileSync(stamp, "utf8").trim() === stampValue) return { cert, key };
  const cnf = path.join(dir, "openssl.cnf");
  fs.writeFileSync(cnf, `[req]\ndistinguished_name=dn\nx509_extensions=v3\nprompt=no\n[dn]\nCN=scan-indexing\n[v3]\nsubjectAltName=${dnsNames.map((x) => `DNS:${x}`).join(",")},IP:127.0.0.1,${ips.map((x) => `IP:${x}`).join(",")}\n`);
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
const isWindows = process.platform === "win32";
const certFiles = isWindows ? null : ensureCert(ip);
const desktopHost = isWindows ? ip : "localhost";
const phoneHost = isWindows ? ip : macLocalHost();
const desktop = `https://${desktopHost}:${PORT}/?k=${key}`;
const phone = `https://${phoneHost}:${PORT}/phone`;
let frontendLink = "";
if (process.env.SCAN_FRONTEND_URL) {
  try {
    const frontend = new URL(process.env.SCAN_FRONTEND_URL);
    if (frontend.protocol !== "https:") throw new Error("URL website harus HTTPS.");
    frontend.searchParams.set("agent", `https://${desktopHost}:${PORT}`);
    frontend.searchParams.delete("k");
    frontend.hash = new URLSearchParams({ k: key }).toString();
    frontendLink = frontend.toString();
  } catch (error) {
    console.error(`SCAN_FRONTEND_URL tidak valid: ${error.message}`);
    process.exit(1);
  }
}

console.log("\n" + "=".repeat(64));
if (frontendLink) console.log("Alamat agent untuk browser laptop: https://" + desktopHost + ":" + PORT);
else console.log("Alamat web LAPTOP (buka di browser):\n\n   " + desktop + "\n");
console.log("Sambungkan HP: di web laptop tekan Scan -> Buat kode, lalu ketik kode 6 digit di HP.");
console.log("Alamat agent HP: https://" + phoneHost + ":" + PORT + "   ·   halaman HP: " + phone);
if (lanList.length > 1) console.log("Alamat lain bila HP tidak bisa membuka: " + lanList.slice(1).map((x) => `https://${x}:${PORT}/phone`).join("  "));
console.log("");
if (frontendLink) console.log("Key unik tersimpan lokal dan akan dibawa langsung ke browser; tidak dicatat di log.");
else console.log("Kunci laptop: " + key + "   (hanya diminta bila web laptop dibuka tanpa ?k=...)");
console.log(isWindows
  ? "HTTPS dibuat oleh Next.js saat pertama kali berjalan; pada HP, lanjutkan melewati peringatan sertifikat lokal."
  : "Browser akan memperingatkan sertifikat (dibuat lokal): pilih Lanjutkan.");
console.log("=".repeat(64) + "\n");

const nextBin = require.resolve("next/dist/bin/next");
const nextArgs = [nextBin, "dev", "-H", isWindows ? ip : "0.0.0.0", "-p", PORT, "--experimental-https"];
if (certFiles) nextArgs.push("--experimental-https-key", certFiles.key, "--experimental-https-cert", certFiles.cert);
const child = spawn(
  process.execPath,
  nextArgs,
  { stdio: "inherit", env: { ...process.env, SCAN_KEY: key } },
);
function openUrl(url) {
  const command = process.platform === "win32" ? "rundll32.exe" : "open";
  const args = process.platform === "win32" ? ["url.dll,FileProtocolHandler", url] : [url];
  try { spawn(command, args, { stdio: "ignore", detached: true }).unref(); } catch {}
}

function waitForAgent() {
  return new Promise((resolve) => {
    let attempts = 0;
    const check = () => {
      if (child.exitCode !== null || attempts++ >= 120) return resolve(false);
      const req = https.request(`https://${ip}:${PORT}/api/action`, {
        method: "POST",
        rejectUnauthorized: false,
        timeout: 1500,
        headers: { "Content-Type": "application/json" },
      }, (res) => {
        res.resume();
        resolve(res.statusCode === 401);
      });
      req.on("error", () => setTimeout(check, 500));
      req.on("timeout", () => req.destroy());
      req.end(JSON.stringify({ action: "state" }));
    };
    check();
  });
}

if (frontendLink) {
  void waitForAgent().then((ready) => {
    if (ready) openUrl(frontendLink);
    else console.error("Agent tidak siap; lihat pesan error di atas lalu jalankan ulang launcher.");
  });
} else if (process.platform === "darwin" && !process.env.NO_OPEN) {
  setTimeout(() => openUrl(desktop), 4000);
}
child.on("exit", (c) => process.exit(c ?? 0));

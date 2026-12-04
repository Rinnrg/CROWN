import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA = path.join(ROOT, "data");
const URL_FILE = path.join(DATA, "vercel-url.txt");
const TASK_NAME = "ScanIndexingAgent";
const LABEL = "com.rinnrg.scan-indexing.agent";

function fail(message) {
  console.error(message);
  process.exit(1);
}

function xml(value) {
  return value.replace(/[<>&'"]/g, (char) => ({
    "<": "&lt;",
    ">": "&gt;",
    "&": "&amp;",
    "'": "&apos;",
    '"': "&quot;",
  })[char]);
}

function validateOrigin(value) {
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    fail("Masukkan URL HTTPS Vercel yang valid.");
  }
  if (url.protocol !== "https:" || !/^\/?$/.test(url.pathname) || url.search || url.hash) {
    fail("Gunakan origin HTTPS saja, contoh: https://nama-project.vercel.app");
  }
  return url.origin;
}

function ensureDependencies() {
  if (fs.existsSync(path.join(ROOT, "node_modules", "next"))) return;
  console.log("Memasang dependency aplikasi...");
  const result = spawnSync("npm", ["install"], {
    cwd: ROOT,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.error) fail(`Tidak dapat menjalankan npm install: ${result.error.message}`);
  if (result.status !== 0) fail("Pemasangan dependency gagal.");
}

function installMac(origin) {
  const uid = process.getuid?.();
  if (!uid) fail("Tidak dapat menentukan sesi pengguna macOS.");
  const domain = `gui/${uid}`;
  const folder = path.join(os.homedir(), "Library", "LaunchAgents");
  const plist = path.join(folder, `${LABEL}.plist`);
  const log = path.join(DATA, "agent.log");
  fs.mkdirSync(folder, { recursive: true });

  const content = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xml(process.execPath)}</string>
    <string>${xml(path.join(ROOT, "scripts", "agent-service.mjs"))}</string>
  </array>
  <key>WorkingDirectory</key><string>${xml(ROOT)}</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>${xml(log)}</string>
  <key>StandardErrorPath</key><string>${xml(log)}</string>
</dict>
</plist>
`;
  fs.writeFileSync(plist, content, { mode: 0o600 });

  try {
    execFileSync("launchctl", ["bootout", domain, plist], { stdio: "ignore" });
  } catch {
    // Not loaded yet.
  }
  execFileSync("launchctl", ["enable", `${domain}/${LABEL}`], { stdio: "inherit" });
  execFileSync("launchctl", ["bootstrap", domain, plist], { stdio: "inherit" });
  console.log(`Agent terpasang dan dijalankan saat login. Vercel: ${origin}`);
  console.log(`Log: ${log}`);
}

function installWindows(origin) {
  const who = execFileSync("whoami.exe", ["/user", "/fo", "csv", "/nh"], { encoding: "utf8" });
  const sid = who.match(/S-1-\d+(?:-\d+)+/)?.[0];
  if (!sid) fail("Tidak dapat menentukan SID pengguna Windows untuk Task Scheduler.");

  const nodeFile = path.join(DATA, "node-path.txt");
  fs.writeFileSync(nodeFile, process.execPath, "utf8");
  const taskFile = path.join(DATA, "agent-task.xml");
  const wscript = path.join(process.env.WINDIR || "C:\\Windows", "System32", "wscript.exe");
  const vbs = path.join(ROOT, "scripts", "agent-hidden.vbs");
  const content = `<?xml version="1.0" encoding="UTF-8"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Author>Scan Indexing</Author><Description>Menjalankan agent Excel lokal saat pengguna login.</Description></RegistrationInfo>
  <Triggers><LogonTrigger><Enabled>true</Enabled></LogonTrigger></Triggers>
  <Principals><Principal id="Author"><UserId>${xml(sid)}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <StartWhenAvailable>true</StartWhenAvailable>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>true</Hidden>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <RestartOnFailure><Interval>PT1M</Interval><Count>5</Count></RestartOnFailure>
  </Settings>
  <Actions Context="Author"><Exec>
    <Command>${xml(wscript)}</Command>
    <Arguments>//B //NoLogo &quot;${xml(vbs)}&quot;</Arguments>
    <WorkingDirectory>${xml(ROOT)}</WorkingDirectory>
  </Exec></Actions>
</Task>
`;
  fs.writeFileSync(taskFile, content, "utf8");
  try {
    execFileSync("schtasks.exe", ["/Create", "/TN", TASK_NAME, "/XML", taskFile, "/F"], { stdio: "inherit" });
    execFileSync("schtasks.exe", ["/Run", "/TN", TASK_NAME], { stdio: "inherit" });
  } finally {
    fs.rmSync(taskFile, { force: true });
  }
  console.log(`Agent terpasang dan dijalankan saat login. Vercel: ${origin}`);
  console.log(`Log: ${path.join(DATA, "agent.log")}`);
}

if (Number(process.versions.node.split(".")[0]) < 20 ||
    (Number(process.versions.node.split(".")[0]) === 20 && Number(process.versions.node.split(".")[1]) < 9)) {
  fail("Agent memerlukan Node.js 20.9 atau lebih baru.");
}

const existingUrl = fs.existsSync(URL_FILE) ? fs.readFileSync(URL_FILE, "utf8") : "";
const origin = validateOrigin(process.env.SCAN_FRONTEND_URL || existingUrl);
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(URL_FILE, origin, "utf8");
ensureDependencies();

try {
  if (process.platform === "darwin") installMac(origin);
  else if (process.platform === "win32") installWindows(origin);
  else fail("Installer otomatis hanya mendukung macOS dan Windows.");
} catch (error) {
  fail(`Gagal memasang agent otomatis: ${error.message}`);
}

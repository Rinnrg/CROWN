import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

const LABEL = "com.rinnrg.scan-indexing.agent";
const TASK_NAME = "ScanIndexingAgent";

function run(command, args) {
  const result = spawnSync(command, args, { stdio: "inherit" });
  if (result.error) throw result.error;
  return result.status === 0;
}

if (process.platform === "darwin") {
  const domain = `gui/${process.getuid()}`;
  const plist = path.join(os.homedir(), "Library", "LaunchAgents", `${LABEL}.plist`);
  try {
    execFileSync("launchctl", ["bootout", domain, plist], { stdio: "ignore" });
  } catch {
    // The job may already be stopped.
  }
  if (fs.existsSync(plist)) fs.unlinkSync(plist);
  console.log("Agent otomatis dihentikan dan dihapus dari login Mac.");
} else if (process.platform === "win32") {
  const exists = run("schtasks.exe", ["/Query", "/TN", TASK_NAME]);
  if (!exists) {
    console.log("Task agent otomatis tidak ditemukan.");
  } else {
    run("schtasks.exe", ["/End", "/TN", TASK_NAME]);
    if (!run("schtasks.exe", ["/Delete", "/TN", TASK_NAME, "/F"])) {
      throw new Error("Tidak dapat menghapus task agent otomatis.");
    }
    console.log("Agent otomatis dihentikan dan dihapus dari Task Scheduler.");
  }
} else {
  throw new Error("Uninstaller otomatis hanya mendukung macOS dan Windows.");
}

console.log("Key lokal dan data di folder data/ tidak dihapus.");

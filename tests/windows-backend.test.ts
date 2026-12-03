import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadConfig } from "../src/lib/config";
import { Session } from "../src/lib/session";
import type { CellWrite } from "../src/lib/engine";

async function main() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "scan-windows-test-"));
  const fakeExe = path.join(temp, "powershell.exe");
  const log = path.join(temp, "calls.jsonl");
  const previousPath = process.env.PATH;
  const previousBackend = process.env.SCAN_BACKEND;
  const previousLog = process.env.WINDOWS_FAKE_LOG;

  fs.writeFileSync(
    fakeExe,
    `#!/usr/bin/env node
const fs = require("node:fs");
const [operation, raw] = process.argv.slice(-2);
const payload = JSON.parse(raw);
fs.appendFileSync(process.env.WINDOWS_FAKE_LOG, JSON.stringify({ operation, payload }) + "\\n");
const results = {
  running: true,
  version: "16.0",
  list: ["Indexing HSBC.xlsb"],
  path: "C:\\\\Users\\\\test\\\\Indexing HSBC.xlsb",
  range: payload.address === "REFF" ? [] : [[null]],
  formulas: [["", "", "=A1"]],
  evaluate: "1|Test Customer",
  formula: "=A1",
  batch: "ok",
  select: "ok",
  save: "ok",
  calculation: -4105
};
process.stdout.write(JSON.stringify(results[operation]));
`,
    { mode: 0o755 },
  );

  try {
    process.env.PATH = `${temp}${path.delimiter}${previousPath ?? ""}`;
    process.env.SCAN_BACKEND = "windows";
    process.env.WINDOWS_FAKE_LOG = log;

    const session = new Session();
    assert.equal(session.kind, "excel-windows");
    await session.connect();
    assert.equal(session.filePath, "C:\\Users\\test\\Indexing HSBC.xlsb");
    assert.deepEqual(await session.backend.lookupCif("018-110973"), { inCif: true, name: "Test Customer" });

    const writes: CellWrite[] = [{ addr: "I5", mode: "value", value: "Test Customer" }];
    await session.backend.writeBatch(writes);
    await session.backend.save();

    const calls = fs.readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    assert(calls.some((call) => call.operation === "batch" && call.payload.writes[0].addr === "I5"));
    assert(calls.some((call) => call.operation === "save"));
    console.log("windows backend adapter OK");
  } finally {
    if (previousPath === undefined) delete process.env.PATH;
    else process.env.PATH = previousPath;
    if (previousBackend === undefined) delete process.env.SCAN_BACKEND;
    else process.env.SCAN_BACKEND = previousBackend;
    if (previousLog === undefined) delete process.env.WINDOWS_FAKE_LOG;
    else process.env.WINDOWS_FAKE_LOG = previousLog;
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

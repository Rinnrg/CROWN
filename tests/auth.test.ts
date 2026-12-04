import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

async function main() {
  const originalCwd = process.cwd();
  const originalKey = process.env.SCAN_KEY;
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "scan-auth-test-"));
  try {
    process.chdir(temp);
    process.env.SCAN_KEY = "admin-key-for-test";
    const { authLevel } = await import("../src/lib/auth");
    const { createCode, redeem, revokeAll } = await import("../src/lib/pairing");

    const code = createCode();
    const result = redeem(code.code);
    assert.equal(result.ok, true);
    if (!result.ok) throw new Error("Pairing test setup failed.");

    const request = (headers: Record<string, string>) =>
      new Request("https://agent.example/api/action", { headers });
    assert.equal(authLevel(request({ "x-phone": result.token })), "phone");
    assert.equal(authLevel(request({ "x-key": "admin-key-for-test", "x-phone": result.token })), "admin");
    assert.equal(authLevel(request({ "x-key": "stale-key", "x-phone": result.token })), null);
    revokeAll();
    console.log("admin key does not downgrade to phone token");
  } finally {
    process.chdir(originalCwd);
    if (originalKey === undefined) delete process.env.SCAN_KEY;
    else process.env.SCAN_KEY = originalKey;
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

import assert from "node:assert/strict";
import { buildAllowedOrigins, corsOptions, corsResponse, isAllowedRequestOrigin } from "../src/lib/cors";

async function main() {
  assert.equal(buildAllowedOrigins(undefined, "https://crownindonesia.vercel.app").has("https://crownindonesia.vercel.app"), true);
  assert.throws(() => buildAllowedOrigins(undefined, "http://crownindonesia.vercel.app"));

  process.env.SCAN_ALLOWED_ORIGINS = "https://crown.vercel.app, https://preview.crown.example";
  const allowed = new Request("https://192.168.1.25:3000/api/action", {
    method: "OPTIONS",
    headers: {
      Origin: "https://crown.vercel.app",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "content-type,x-key",
    },
  });
  assert.equal(isAllowedRequestOrigin(allowed), true);
  const preflight = corsOptions(allowed);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), "https://crown.vercel.app");
  assert.match(preflight.headers.get("Access-Control-Allow-Headers") ?? "", /X-Key/);

  const localPhone = new Request("http://localhost:3000/api/action", {
    method: "OPTIONS",
    headers: {
      Host: "macbook-pro-rino.local:3000",
      Origin: "https://macbook-pro-rino.local:3000",
      "X-Forwarded-Proto": "https",
    },
  });
  assert.equal(isAllowedRequestOrigin(localPhone), true);
  const localPreflight = corsOptions(localPhone);
  assert.equal(localPreflight.status, 204);
  assert.equal(localPreflight.headers.get("Access-Control-Allow-Origin"), "https://macbook-pro-rino.local:3000");

  const untrusted = new Request("https://192.168.1.25:3000/api/action", {
    method: "POST",
    headers: { Origin: "https://attacker.example" },
  });
  assert.equal(isAllowedRequestOrigin(untrusted), false);
  assert.equal(corsOptions(untrusted).status, 403);
  assert.equal(corsResponse(untrusted, Response.json({ ok: true })).headers.get("Access-Control-Allow-Origin"), null);

  delete process.env.SCAN_ALLOWED_ORIGINS;
  console.log("agent CORS allowlist OK");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

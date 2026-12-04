import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./config";

export function buildAllowedOrigins(envOrigins: string | undefined, configuredOrigin?: string) {
  const origins = new Set((envOrigins ?? "").split(",").map((origin) => origin.trim()).filter(Boolean));
  if (configuredOrigin) {
    const url = new URL(configuredOrigin);
    if (url.protocol !== "https:" || !/^\/?$/.test(url.pathname) || url.search || url.hash) {
      throw new Error("data/vercel-url.txt harus berisi origin HTTPS Vercel saja.");
    }
    origins.add(url.origin);
  }
  return origins;
}

const allowedOrigins = () =>
  buildAllowedOrigins(
    process.env.SCAN_ALLOWED_ORIGINS,
    fs.existsSync(path.join(DATA_DIR, "vercel-url.txt"))
      ? fs.readFileSync(path.join(DATA_DIR, "vercel-url.txt"), "utf8").trim() || undefined
      : undefined,
  );

function requestOrigin(req: Request) {
  const requestUrl = new URL(req.url);
  const forwardedHost = req.headers.get("x-forwarded-host")?.split(",")[0].trim();
  const host = forwardedHost || req.headers.get("host");
  if (!host) return requestUrl.origin;
  const forwardedProto = req.headers.get("x-forwarded-proto")?.split(",")[0].trim();
  const proto = forwardedProto || requestUrl.protocol.slice(0, -1);
  try {
    return new URL(`${proto}://${host}`).origin;
  } catch {
    return "";
  }
}

export function isAllowedRequestOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  if (origin === requestOrigin(req)) return true;
  return allowedOrigins().has(origin);
}

export function corsResponse(req: Request, response: Response): Response {
  const origin = req.headers.get("origin");
  const headers = new Headers(response.headers);
  headers.append("Vary", "Origin");
  if (origin && isAllowedRequestOrigin(req)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type, X-Key, X-Phone");
    headers.set("Access-Control-Max-Age", "600");
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export function corsOptions(req: Request) {
  if (!isAllowedRequestOrigin(req)) {
    return corsResponse(req, Response.json({ error: "Origin tidak diizinkan." }, { status: 403 }));
  }
  return corsResponse(req, new Response(null, { status: 204 }));
}

export function corsJson(req: Request, body: unknown, init?: ResponseInit) {
  return corsResponse(req, Response.json(body, init));
}

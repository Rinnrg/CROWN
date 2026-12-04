import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./config";
import { isPhoneToken } from "./pairing";

let cached: string | null = null;

/** Kunci admin (laptop): env SCAN_KEY, atau file .scan_key (dibuat otomatis). */
export function getKey(): string {
  if (cached) return cached;
  if (process.env.SCAN_KEY) return (cached = process.env.SCAN_KEY);
  const f = path.join(ROOT, ".scan_key");
  try {
    cached = fs.readFileSync(f, "utf8").trim();
  } catch {
    cached = crypto.randomBytes(9).toString("base64url");
    fs.writeFileSync(f, cached);
  }
  return cached;
}

export type Level = "admin" | "phone" | null;

/** admin = kunci laptop (semua aksi); phone = token hasil pairing kode (hanya scan/input). */
export function authLevel(req: Request): Level {
  const url = new URL(req.url);
  const given = req.headers.get("x-key") ?? url.searchParams.get("k") ?? "";
  const a = Buffer.from(given);
  const b = Buffer.from(getKey());
  if (given) return a.length === b.length && crypto.timingSafeEqual(a, b) ? "admin" : null;
  if (isPhoneToken(req.headers.get("x-phone"))) return "phone";
  return null;
}

export const isAuthorized = (req: Request) => authLevel(req) === "admin";

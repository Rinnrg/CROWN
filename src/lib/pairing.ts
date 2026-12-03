/**
 * Pairing HP: laptop membuat KODE 6 digit (berlaku 10 menit, sekali pakai).
 * HP memasukkan kode -> server memberi TOKEN sesi HP (disimpan di HP). Token hanya boleh
 * menjalankan aksi scan/input, tidak bisa upload/unduh file atau membuat kode baru.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./config";

const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_FAILS = 5; // salah berturut-turut sebelum dikunci
const LOCK_MS = 60 * 1000;

interface State {
  code: { value: string; exp: number } | null;
  tokens: Set<string>; // sha256 dari token
  fails: number;
  lockUntil: number;
}

const g = globalThis as unknown as { __pairing?: State; __pairClock?: () => number };
let clock = () => g.__pairClock?.() ?? Date.now();
export function _setClockForTest(fn: (() => number) | null) {
  g.__pairClock = fn ?? undefined;
  clock = () => g.__pairClock?.() ?? Date.now();
}

const FILE = () => path.join(DATA_DIR, "paired.json");
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

function st(): State {
  if (!g.__pairing) {
    let tokens = new Set<string>();
    try {
      tokens = new Set(JSON.parse(fs.readFileSync(FILE(), "utf8")) as string[]);
    } catch {
      /* belum ada */
    }
    g.__pairing = { code: null, tokens, fails: 0, lockUntil: 0 };
  }
  return g.__pairing;
}

function persist() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(FILE(), JSON.stringify([...st().tokens]), { mode: 0o600 });
  } catch {
    /* hanya agar HP tidak perlu pairing ulang setelah restart */
  }
}

/** Buat kode baru (kode lama otomatis hangus). */
export function createCode(): { code: string; expiresAt: number } {
  const s = st();
  const value = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  s.code = { value, exp: clock() + CODE_TTL_MS };
  s.fails = 0;
  s.lockUntil = 0;
  return { code: value, expiresAt: s.code.exp };
}

export type Redeem = { ok: true; token: string } | { ok: false; error: string; retryAfter?: number; status: number };

export function redeem(input: string): Redeem {
  const s = st();
  const now = clock();
  if (now < s.lockUntil) {
    const retryAfter = Math.ceil((s.lockUntil - now) / 1000);
    return { ok: false, error: `Terlalu banyak percobaan salah. Tunggu ${retryAfter} detik.`, retryAfter, status: 429 };
  }
  const code = input.replace(/\D/g, "");
  if (!s.code) return { ok: false, error: "Belum ada kode. Tekan 'Buat kode' di layar laptop.", status: 400 };
  if (now > s.code.exp) {
    s.code = null;
    return { ok: false, error: "Kode kedaluwarsa. Buat kode baru di layar laptop.", status: 400 };
  }
  const a = Buffer.from(code.padEnd(6, "x"));
  const b = Buffer.from(s.code.value);
  if (code.length !== 6 || !crypto.timingSafeEqual(a, b)) {
    s.fails += 1;
    if (s.fails >= MAX_FAILS) {
      s.lockUntil = now + LOCK_MS;
      s.fails = 0;
      return { ok: false, error: `Kode salah terlalu sering. Dikunci ${LOCK_MS / 1000} detik.`, retryAfter: LOCK_MS / 1000, status: 429 };
    }
    return { ok: false, error: `Kode salah (${MAX_FAILS - s.fails} percobaan lagi).`, status: 400 };
  }
  // benar: kode sekali pakai
  s.code = null;
  s.fails = 0;
  const token = crypto.randomBytes(24).toString("base64url");
  s.tokens.add(sha(token));
  persist();
  return { ok: true, token };
}

export function isPhoneToken(token: string | null): boolean {
  return !!token && st().tokens.has(sha(token));
}

export function revokeAll() {
  const s = st();
  s.tokens.clear();
  s.code = null;
  persist();
}

export const pairedCount = () => st().tokens.size;
export const activeCode = () => {
  const c = st().code;
  return c && clock() <= c.exp ? { code: c.value, expiresAt: c.exp } : null;
};

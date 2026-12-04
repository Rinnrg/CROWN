import type { CategoryInfo } from "./engine";
import type { TableRow } from "./session";
import type { WizardView } from "./wizard";

export type { CategoryInfo, TableRow, WizardView };
export type Level = "ok" | "info" | "warn" | "err";
export interface Msg { id: number; t: string; level: Level; msg: string }
export interface AppState {
  connected: boolean; workbook: string; file: string; mode: string; done: number; operator: string;
  dataVersion: number; phoneOnline: boolean; paired: number; patterns: { folder: string; boxLama: string; boxA: string; boxB: string; cif: string }; cats: CategoryInfo[]; wizard: WizardView; msgs: Msg[]; lastId: number;
}

export const getKey = () => (typeof localStorage === "undefined" ? "" : (localStorage.getItem("k") ?? ""));
export const getToken = () => (typeof localStorage === "undefined" ? "" : (localStorage.getItem("phoneToken") ?? ""));
export const getAgentUrl = () => (typeof localStorage === "undefined" ? "" : (localStorage.getItem("agentUrl") ?? ""));

export function saveAgentConnection(url: string, key: string) {
  const normalized = new URL(url.trim()).origin;
  if (!["https:", "http:"].includes(new URL(normalized).protocol)) throw new Error("Alamat agent harus memakai HTTP atau HTTPS.");
  if (getAgentUrl() !== normalized) localStorage.removeItem("phoneToken");
  localStorage.setItem("agentUrl", normalized);
  localStorage.setItem("k", key.trim());
}

export function captureAgent() {
  const url = new URL(location.href);
  const agent = url.searchParams.get("agent");
  if (!agent) return;
  try {
    localStorage.setItem("agentUrl", new URL(agent).origin);
    url.searchParams.delete("agent");
    history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  } catch {
    throw new Error("Alamat agent pada tautan tidak valid.");
  }
}

export const apiUrl = (path: string) => `${getAgentUrl()}${path}`;

async function fetchAgent(path: string, init: RequestInit) {
  try {
    return await fetch(apiUrl(path), init);
  } catch (error) {
    const detail = error instanceof Error ? ` (${error.message})` : "";
    const agentUrl = getAgentUrl();
    const certificateHelp = agentUrl
      ? ` Jika belum pernah dipakai di perangkat ini, buka ${agentUrl}/api/action langsung dan setujui sertifikat HTTPS.`
      : "";
    throw new Error(
      `Tidak dapat menghubungi agent ${agentUrl || "lokal"}${detail}. Pastikan agent berjalan, perangkat berada di Wi-Fi yang sama, izin jaringan lokal aktif, dan sertifikat HTTPS agent sudah dipercaya pada perangkat ini.${certificateHelp}`,
    );
  }
}

/** 401 = belum terautentikasi (laptop: kunci salah; HP: belum pairing / sesi dicabut). */
export class AuthError extends Error {}

/** Ambil key dari query lama atau fragmen launcher, simpan, lalu hapus dari address bar. */
export function captureKey() {
  const url = new URL(location.href);
  const fragment = new URLSearchParams(url.hash.slice(1));
  const k = url.searchParams.get("k") ?? fragment.get("k");
  if (!k) return;
  localStorage.setItem("k", k);
  url.searchParams.delete("k");
  fragment.delete("k");
  url.hash = fragment.toString();
  history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
}

export async function post<T = AppState>(body: Record<string, unknown>): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (body.client === "phone") {
    if (getToken()) headers["X-Phone"] = getToken();
  } else if (getKey()) {
    headers["X-Key"] = getKey();
  }
  const r = await fetchAgent("/api/action", { method: "POST", headers, body: JSON.stringify(body) });
  if (r.status === 401) {
    throw new AuthError(getAgentUrl()
      ? "Kunci agent tidak cocok. Hubungkan ulang memakai key dari laptop yang menjalankan agent."
      : "Kunci akses salah atau sesi HP perlu pairing ulang.");
  }
  if (r.status === 403) {
    const result = await r.json().catch(() => ({})) as { error?: string };
    if (result.error === "tidak diizinkan untuk HP") throw new Error("Sesi HP mencoba aksi khusus laptop. Hubungkan ulang dari layar laptop.");
    throw new Error(result.error ?? "Permintaan ditolak oleh server.");
  }
  if (!r.ok) {
    const result = await r.json().catch(() => ({})) as { error?: string };
    throw new Error(result.error ?? `Server error ${r.status}`);
  }
  return (await r.json()) as T;
}

/** HP: tukar kode 6 digit dari layar laptop dengan token sesi. */
export async function pair(code: string): Promise<void> {
  const r = await fetchAgent("/api/pair", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
  const j = (await r.json().catch(() => ({}))) as { token?: string; error?: string };
  if (!r.ok || !j.token) throw new Error(j.error ?? `Gagal (HTTP ${r.status})`);
  localStorage.setItem("phoneToken", j.token);
}

export function beep(ok: boolean) {
  try {
    const AC = window.AudioContext || (window as never as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const c = new AC(), o = c.createOscillator(), g = c.createGain();
    o.frequency.value = ok ? 880 : 220; g.gain.value = 0.08; o.connect(g); g.connect(c.destination);
    o.start(); o.stop(c.currentTime + (ok ? 0.08 : 0.3));
  } catch { /* tanpa audio */ }
  if (navigator.vibrate) navigator.vibrate(ok ? 40 : [80, 60, 80]);
}

export const maskCif = (v: string) => {
  const d = v.replace(/\D/g, "").slice(0, 9);
  return d.length > 3 ? `${d.slice(0, 3)}-${d.slice(3)}` : d;
};
export const maskDate = (v: string) => {
  const d = v.replace(/\D/g, "").slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join("/");
};

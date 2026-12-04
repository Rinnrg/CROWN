import { corsJson, corsOptions, isAllowedRequestOrigin } from "@/lib/cors";
import { authLevel } from "@/lib/auth";
import { lanCandidates, lanHost } from "@/lib/net";
import { activeCode, createCode, pairedCount, revokeAll } from "@/lib/pairing";
import { getSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };
/** Aksi yang boleh dijalankan HP (token pairing). Selain ini hanya untuk laptop (admin). */
const PHONE_ACTIONS = new Set(["state", "operator", "wiz_start", "wiz_input", "wiz_reuse", "wiz_skip", "wiz_none", "wiz_back", "wiz_cancel", "wiz_copy", "undo"]);

/** Alamat halaman HP (tanpa kunci): localhost diganti IP LAN; domain tunnel dipakai apa adanya. */
function phoneUrls(req: Request): { url: string; alternatives: string[] } {
  const u = new URL(req.url);
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? u.host;
  const proto = req.headers.get("x-forwarded-proto") ?? u.protocol.replace(":", "");
  const [h, port] = host.split(":");
  const local = ["localhost", "127.0.0.1", "[::1]", "::1"].includes(h);
  const mk = (ip: string) => `${proto}://${ip}${port ? `:${port}` : ""}/phone`;
  if (!local) return { url: `${proto}://${host}/phone`, alternatives: [] };
  const main = mk(lanHost());
  return { url: main, alternatives: lanCandidates().map((c) => mk(c.address)).filter((u) => u !== main) };
}

export async function POST(req: Request) {
  if (!isAllowedRequestOrigin(req)) return corsJson(req, { error: "Origin tidak diizinkan." }, { status: 403, headers: NO_STORE });
  const level = authLevel(req);
  if (!level) return corsJson(req, { error: "belum terautentikasi" }, { status: 401, headers: NO_STORE });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action ?? "state");
  if (level === "phone" && !PHONE_ACTIONS.has(action)) return corsJson(req, { error: "tidak diizinkan untuk HP" }, { status: 403, headers: NO_STORE });
  if (level === "phone") body.client = "phone";
  const s = getSession();

  if (action === "link") return corsJson(req, phoneUrls(req), { headers: NO_STORE });
  if (action === "pair_create") return corsJson(req, { ...createCode(), paired: pairedCount() }, { headers: NO_STORE });
  if (action === "pair_status") return corsJson(req, { active: activeCode(), paired: pairedCount() }, { headers: NO_STORE });
  if (action === "pair_revoke") {
    revokeAll();
    return corsJson(req, { ok: true, paired: 0 }, { headers: NO_STORE });
  }
  if (action === "diagnose") return corsJson(req, { checks: await s.run(() => s.diagnose()) }, { headers: NO_STORE });
  if (action === "delete_row") {
    const row = body.row;
    if (typeof row !== "number" || !Number.isSafeInteger(row)) {
      return corsJson(req, { error: "Nomor baris tidak valid." }, { status: 400, headers: NO_STORE });
    }
    try {
      await s.run(() => s.deleteRow(row));
      return corsJson(req, { ok: true }, { headers: NO_STORE });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Gagal menghapus data.";
      return corsJson(req, { error: message }, { status: 400, headers: NO_STORE });
    }
  }
  if (action === "table") {
    const rows = await s.run(() => s.tableRows(true).catch(() => []));
    return corsJson(req, { rows, total: rows.filter((row) => !row.empty).length, version: s.dataVersion }, { headers: NO_STORE });
  }
  return corsJson(req, await s.act(action, body), { headers: NO_STORE });
}

export function OPTIONS(req: Request) {
  return corsOptions(req);
}

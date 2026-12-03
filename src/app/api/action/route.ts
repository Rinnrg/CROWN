import { NextResponse } from "next/server";
import { authLevel } from "@/lib/auth";
import { lanCandidates, lanIp } from "@/lib/net";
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
  const main = mk(lanIp());
  return { url: main, alternatives: lanCandidates().map((c) => mk(c.address)).filter((u) => u !== main) };
}

export async function POST(req: Request) {
  const level = authLevel(req);
  if (!level) return NextResponse.json({ error: "belum terautentikasi" }, { status: 401, headers: NO_STORE });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action ?? "state");
  if (level === "phone" && !PHONE_ACTIONS.has(action)) return NextResponse.json({ error: "tidak diizinkan untuk HP" }, { status: 403, headers: NO_STORE });
  if (level === "phone") body.client = "phone";
  const s = getSession();

  if (action === "link") return NextResponse.json(phoneUrls(req), { headers: NO_STORE });
  if (action === "pair_create") return NextResponse.json({ ...createCode(), paired: pairedCount() }, { headers: NO_STORE });
  if (action === "pair_status") return NextResponse.json({ active: activeCode(), paired: pairedCount() }, { headers: NO_STORE });
  if (action === "pair_revoke") {
    revokeAll();
    return NextResponse.json({ ok: true, paired: 0 }, { headers: NO_STORE });
  }
  if (action === "diagnose") return NextResponse.json({ checks: await s.run(() => s.diagnose()) }, { headers: NO_STORE });
  if (action === "table") {
    const rows = await s.run(() => s.tableRows().catch(() => []));
    return NextResponse.json({ rows: rows.slice(0, 300), total: rows.length, version: s.dataVersion }, { headers: NO_STORE });
  }
  return NextResponse.json(await s.act(action, body), { headers: NO_STORE });
}

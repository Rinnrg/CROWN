import { NextResponse } from "next/server";
import { redeem } from "@/lib/pairing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** HP menukar kode 6 digit (dari layar laptop) dengan token sesi. Tanpa autentikasi lain. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { code?: unknown };
  const r = redeem(String(body.code ?? ""));
  if (r.ok) return NextResponse.json({ token: r.token }, { headers: { "Cache-Control": "no-store" } });
  return NextResponse.json({ error: r.error, retryAfter: r.retryAfter }, { status: r.status, headers: { "Cache-Control": "no-store" } });
}

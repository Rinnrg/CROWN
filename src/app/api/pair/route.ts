import { corsJson, corsOptions, isAllowedRequestOrigin } from "@/lib/cors";
import { redeem } from "@/lib/pairing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** HP menukar kode 6 digit (dari layar laptop) dengan token sesi. Tanpa autentikasi lain. */
export async function POST(req: Request) {
  if (!isAllowedRequestOrigin(req)) return corsJson(req, { error: "Origin tidak diizinkan." }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as { code?: unknown };
  const r = redeem(String(body.code ?? ""));
  if (r.ok) return corsJson(req, { token: r.token }, { headers: { "Cache-Control": "no-store" } });
  return corsJson(req, { error: r.error, retryAfter: r.retryAfter }, { status: r.status, headers: { "Cache-Control": "no-store" } });
}

export function OPTIONS(req: Request) {
  return corsOptions(req);
}

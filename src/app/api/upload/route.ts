import { corsJson, corsOptions, isAllowedRequestOrigin } from "@/lib/cors";
import { isAuthorized } from "@/lib/auth";
import { getSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 600;

const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(req: Request) {
  try {
    if (!isAllowedRequestOrigin(req)) return corsJson(req, { error: "Origin tidak diizinkan." }, { status: 403, headers: NO_STORE });
    if (!isAuthorized(req)) return corsJson(req, { error: "kunci akses kosong/salah" }, { status: 401, headers: NO_STORE });
    const url = new URL(req.url);
    const name = url.searchParams.get("name") ?? "file.xlsb";
    const fresh = url.searchParams.get("fresh") === "1";
    const since = Number(url.searchParams.get("since") ?? 0);
    if (!req.body) return corsJson(req, { error: "isi file tidak terbaca oleh server" }, { status: 400, headers: NO_STORE });
    const s = getSession();
    const body = req.body;
    // Upload + buka file masuk antrian Excel, supaya tidak bentrok dengan scan.
    await s.run(async () => {
      try {
        await s.receiveUpload(name, body, fresh);
      } catch (e) {
        s.say("err", `Upload gagal: ${(e as Error).message}`);
      }
    });
    return corsJson(req, await s.run(() => s.state(since)), { headers: NO_STORE });
  } catch (e) {
    console.error("[upload]", e);
    return corsJson(req, { error: `server error: ${(e as Error).message}` }, { status: 500, headers: NO_STORE });
  }
}

export function OPTIONS(req: Request) {
  return corsOptions(req);
}

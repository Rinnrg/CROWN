import { NextResponse } from "next/server";
import { isAuthorized } from "@/lib/auth";
import { getSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 600;

const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(req: Request) {
  try {
    if (!isAuthorized(req)) return NextResponse.json({ error: "kunci akses kosong/salah" }, { status: 401, headers: NO_STORE });
    const url = new URL(req.url);
    const name = url.searchParams.get("name") ?? "file.xlsb";
    const fresh = url.searchParams.get("fresh") === "1";
    const since = Number(url.searchParams.get("since") ?? 0);
    if (!req.body) return NextResponse.json({ error: "isi file tidak terbaca oleh server" }, { status: 400, headers: NO_STORE });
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
    return NextResponse.json(await s.run(() => s.state(since)), { headers: NO_STORE });
  } catch (e) {
    console.error("[upload]", e);
    return NextResponse.json({ error: `server error: ${(e as Error).message}` }, { status: 500, headers: NO_STORE });
  }
}

import fs from "node:fs";
import { Readable } from "node:stream";
import { corsJson, corsOptions, corsResponse, isAllowedRequestOrigin } from "@/lib/cors";
import { isAuthorized } from "@/lib/auth";
import { getSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!isAllowedRequestOrigin(req)) return corsJson(req, { error: "Origin tidak diizinkan." }, { status: 403 });
  if (!isAuthorized(req)) return corsJson(req, { error: "kunci salah" }, { status: 401 });
  const s = getSession();
  // Simpan dulu agar file di disk = isi terbaru di Excel.
  await s.run(async () => {
    try {
      if (s.backend.connected) await s.save();
    } catch (e) {
      s.say("err", `Gagal menyimpan sebelum unduh: ${(e as Error).message}`);
    }
  });
  const fp = s.filePath;
  if (!fp || !fs.existsSync(fp)) return corsJson(req, { error: "file belum ada / jalurnya tidak diketahui" }, { status: 404 });
  const name = encodeURIComponent(s.origName || fp.split("/").pop() || "indexing.xlsb");
  const stream = Readable.toWeb(fs.createReadStream(fp)) as ReadableStream;
  return corsResponse(req, new Response(stream, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(fs.statSync(fp).size),
      "Content-Disposition": `attachment; filename*=UTF-8''${name}`,
      "Cache-Control": "no-store",
    },
  }));
}

export function OPTIONS(req: Request) {
  return corsOptions(req);
}

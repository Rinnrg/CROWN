const allowedOrigins = () =>
  new Set((process.env.SCAN_ALLOWED_ORIGINS ?? "").split(",").map((origin) => origin.trim()).filter(Boolean));

export function isAllowedRequestOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  if (origin === new URL(req.url).origin) return true;
  return allowedOrigins().has(origin);
}

export function corsResponse(req: Request, response: Response): Response {
  const origin = req.headers.get("origin");
  const headers = new Headers(response.headers);
  headers.append("Vary", "Origin");
  if (origin && isAllowedRequestOrigin(req)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type, X-Key, X-Phone");
    headers.set("Access-Control-Max-Age", "600");
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export function corsOptions(req: Request) {
  if (!isAllowedRequestOrigin(req)) {
    return corsResponse(req, Response.json({ error: "Origin tidak diizinkan." }, { status: 403 }));
  }
  return corsResponse(req, new Response(null, { status: 204 }));
}

export function corsJson(req: Request, body: unknown, init?: ResponseInit) {
  return corsResponse(req, Response.json(body, init));
}

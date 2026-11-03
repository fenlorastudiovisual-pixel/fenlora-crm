import type { Env } from "./env";

export function nowIso(): string {
  return new Date().toISOString();
}

export function meta(env: Env) {
  return { source: env.APP_SOURCE, at: nowIso() };
}

function baseHeaders(env: Env, contentType: string, extra?: Record<string, string>): Record<string, string> {
  return {
    "content-type": contentType,
    "cache-control": "no-store",
    "x-app-version": env.APP_VERSION,
    "x-content-type-options": "nosniff",
    ...extra,
  };
}

export function json(env: Env, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: baseHeaders(env, "application/json; charset=utf-8") });
}

export function read(env: Env, body: Record<string, unknown>, status = 200): Response {
  return json(env, { ...body, meta: meta(env) }, status);
}

export function readError(env: Env, code: string, status = 400): Response {
  return json(env, { ok: false, error: code }, status);
}

export function problem(env: Env, status: number, title: string, detail?: string): Response {
  const body = { type: "about:blank", title, status, detail: detail ?? null };
  return new Response(JSON.stringify(body), {
    status,
    headers: baseHeaders(env, "application/problem+json; charset=utf-8"),
  });
}

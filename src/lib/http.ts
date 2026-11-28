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

export type Cuerpo = { ok: true; valor: Record<string, unknown> } | { ok: false; error: string };

// Cuerpo acotado y validado: ni arrays, ni JSON escalar, ni cuerpo desproporcionado. El límite evita que un
// request enorme se convierta en un gasto antes de saber si el token es válido.
export async function jsonBody(request: Request, maxBytes = 16_384): Promise<Cuerpo> {
  const crudo = await request.text();
  if (crudo.length > maxBytes) return { ok: false, error: "cuerpo_demasiado_grande" };
  const longitud = request.headers.get("content-length");
  if (longitud && Number(longitud) > maxBytes) return { ok: false, error: "cuerpo_demasiado_grande" };
  let valor: unknown;
  try {
    valor = JSON.parse(crudo);
  } catch {
    return { ok: false, error: "json_invalido" };
  }
  if (typeof valor !== "object" || valor === null || Array.isArray(valor)) {
    return { ok: false, error: "cuerpo_debe_ser_objeto" };
  }
  return { ok: true, valor: valor as Record<string, unknown> };
}

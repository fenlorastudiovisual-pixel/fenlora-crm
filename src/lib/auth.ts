import type { Env } from "./env";
import { readError } from "./http";
import type { Rol } from "./rbac";

export const READ_SCOPE = /^[a-z0-9][a-z0-9-]*:read$/;
export const WRITE_SCOPE = /^[a-z0-9][a-z0-9-]*:(write|delete|admin)$/;

export type TokenKind = "service" | "user";

export type TokenRecord = {
  id: string;
  name: string;
  kind: TokenKind;
  scopes: string[];
  // Null en el token de plataforma (Ultra Admin). Las rutas de negocio lo exigen no nulo.
  tenantId: string | null;
  // Enlace opcional con `users`. El guard resuelve aquí el rol efectivo; sin él, fail closed.
  userId?: string | null;
  role?: Rol | null;
};

export async function tokenHash(env: Env, raw: string): Promise<string> {
  const data = new TextEncoder().encode(`${env.TOKEN_PEPPER}:${raw}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function isReadOnly(scopeSet: string[]): boolean {
  return scopeSet.length > 0 && scopeSet.every((s) => READ_SCOPE.test(s));
}

export function accepts(token: TokenRecord, needed: string): boolean {
  if (token.kind === "service" && !isReadOnly(token.scopes)) return false;
  return token.scopes.includes(needed);
}

export function bearer(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  return match?.[1] ?? null;
}

export const SESSION_COOKIE = "fenlora_sesion";

export function cookieValor(request: Request, nombre: string): string | null {
  const cruda = request.headers.get("cookie") ?? "";
  for (const parte of cruda.split(";")) {
    const [clave, ...resto] = parte.trim().split("=");
    if (clave !== nombre) continue;
    const valor = resto.join("=");
    try {
      return decodeURIComponent(valor) || null;
    } catch {
      return valor || null;
    }
  }
  return null;
}

export function unauthorized(env: Env): Response {
  return readError(env, "token_invalido", 401);
}

export function forbidden(env: Env): Response {
  return readError(env, "alcance_insuficiente", 403);
}

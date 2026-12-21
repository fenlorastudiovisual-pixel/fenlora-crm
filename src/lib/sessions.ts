import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { sesiones } from "../db/schema";
import { cookieValor, SESSION_COOKIE, tokenHash, type TokenRecord } from "./auth";
import { codigoDb, filaPlataforma, type Database } from "./db";
import type { Env } from "./env";
import { conTenant } from "./tenancy";

// La sesión del navegador no ve una clave: solo una cookie HttpOnly. Internamente se mapea a un
// TokenRecord con los scopes del tablero, para que el guard existente siga siendo la única puerta.
export const SCOPES_SESION = [
  "negocios:read",
  "negocios:write",
  "contactos:read",
  "contactos:write",
  "contacto:write",
  "actividades:read",
  "actividades:write",
  // Fase 1 de mensajería: configuración, consentimiento y vista previa. No hay `mensajeria:send`.
  "mensajeria:read",
  "mensajeria:write",
  // Super Admin: listar tenants y alta guiada. El RBAC (`tenants:*`) solo lo concede a `dueno`
  // del tenant de login de la plataforma; el handler lo verifica además. Nunca `tenant:admin`.
  "tenants:read",
  "tenants:write",
  // Equipo del tenant. El RBAC limita a dueño y admin; los demás roles reciben 403.
  "users:read",
  "users:write",
];

const DIAS = 7;
const SEGUNDOS = DIAS * 24 * 60 * 60;

export type Sesion = {
  id: string;
  tenantId: string;
  userId: string;
  expiresAt: Date;
};

export function sessionToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binario = "";
  for (const byte of bytes) binario += String.fromCharCode(byte);
  return `ses_${btoa(binario).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}

type SesionPlataforma = { id: string; tenant_id: string; user_id: string; expires_at: string };

export async function sesionDesdeRequest(request: Request, env: Env, db: Database): Promise<Sesion | null> {
  const raw = cookieValor(request, SESSION_COOKIE);
  if (!raw) return null;
  const hash = await tokenHash(env, raw);
  try {
    // Login multi-tenant (migración 0011): la sesión se resuelve por su huella en cualquier
    // tenant. Si la función aún no existe (42883), se cae a la búsqueda fijada a LOGIN_TENANT_ID.
    const fila = await filaPlataforma<{ resultado: SesionPlataforma | null }>(
      db,
      sql`select crm_sesion_por_hash(${hash}::text) as resultado`,
    );
    const resultado = fila?.resultado;
    if (!resultado) return null;
    return {
      id: String(resultado.id),
      tenantId: String(resultado.tenant_id),
      userId: String(resultado.user_id),
      expiresAt: new Date(resultado.expires_at),
    };
  } catch (error) {
    if (codigoDb(error) !== "42883" || !env.LOGIN_TENANT_ID) throw error;
    return findActiveSession(db, env.LOGIN_TENANT_ID, hash);
  }
}

export async function findActiveSession(db: Database, tenantId: string, hash: string): Promise<Sesion | null> {
  const filas = await conTenant<Sesion[]>(
    db,
    tenantId,
    db
      .select({
        id: sesiones.id,
        tenantId: sesiones.tenantId,
        userId: sesiones.userId,
        expiresAt: sesiones.expiresAt,
      })
      .from(sesiones)
      .where(and(eq(sesiones.tokenHash, hash), isNull(sesiones.revokedAt), gt(sesiones.expiresAt, new Date())))
      .limit(1),
  );
  return filas[0] ?? null;
}

export async function crearSesion(db: Database, tenantId: string, userId: string, hash: string): Promise<Sesion> {
  const expiresAt = new Date(Date.now() + SEGUNDOS * 1000);
  const filas = await conTenant<Array<{ id: string }>>(
    db,
    tenantId,
    db
      .insert(sesiones)
      .values({ tenantId, userId, tokenHash: hash, expiresAt })
      .returning({ id: sesiones.id }),
  );
  const id = filas[0]?.id;
  if (!id) throw new Error("sesion_sin_id");
  return { id, tenantId, userId, expiresAt };
}

export async function touchSesion(db: Database, sesion: Sesion): Promise<void> {
  await conTenant(db, sesion.tenantId, db.update(sesiones).set({ lastUsedAt: new Date() }).where(eq(sesiones.id, sesion.id)));
}

export async function revocarSesion(db: Database, tenantId: string, hash: string): Promise<void> {
  await conTenant(
    db,
    tenantId,
    db.update(sesiones).set({ revokedAt: new Date() }).where(and(eq(sesiones.tokenHash, hash), isNull(sesiones.revokedAt))),
  );
}

export function tokenDeSesion(sesion: Sesion): TokenRecord {
  return {
    id: sesion.id,
    name: "Sesión web",
    kind: "user",
    scopes: [...SCOPES_SESION],
    tenantId: sesion.tenantId,
    userId: sesion.userId,
  };
}

function conCookie(response: Response, valor: string): Response {
  const headers = new Headers(response.headers);
  headers.append("set-cookie", valor);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export function ponerCookieSesion(response: Response, request: Request, raw: string): Response {
  const seguro = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return conCookie(
    response,
    `${SESSION_COOKIE}=${encodeURIComponent(raw)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SEGUNDOS}${seguro}`,
  );
}

export function quitarCookieSesion(response: Response, request: Request): Response {
  const seguro = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return conCookie(response, `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${seguro}`);
}

export { SESSION_COOKIE };

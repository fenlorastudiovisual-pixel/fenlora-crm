import { and, eq } from "drizzle-orm";
import { users } from "../db/schema";
import { readError } from "./http";
import type { Env } from "./env";
import type { Database } from "./db";
import { accepts, bearer, forbidden, tokenHash, unauthorized, type TokenRecord } from "./auth";
import { findActiveToken, touchToken } from "./tokens";
import { sesionDesdeRequest, tokenDeSesion, touchSesion, type Sesion } from "./sessions";
import { conTenant, estadoDelTenant } from "./tenancy";
import { esRol, type Rol } from "./rbac";

export type Guard = { ok: true; token: TokenRecord } | { ok: false; response: Response };

// El rol no se toma del token: se resuelve en `users` dentro del tenant del token, con RLS activo.
// Un token de usuario huérfano, inactivo o con rol desconocido queda sin rol efectivo y se rechaza.
// Los tokens de servicio conservan su autoridad de plataforma exclusivamente por scopes.
async function rolEfectivo(db: Database, token: TokenRecord): Promise<Rol | null> {
  if (!token.userId || !token.tenantId) return token.kind === "service" ? "dueno" : null;
  const filas = await conTenant<Array<{ rol: string; estado: string }>>(
    db,
    token.tenantId,
    db
      .select({ rol: users.rol, estado: users.estado })
      .from(users)
      .where(and(eq(users.id, token.userId), eq(users.tenantId, token.tenantId)))
      .limit(1),
  );
  const usuario = filas[0];
  return usuario?.estado === "activo" && esRol(usuario.rol) ? usuario.rol : null;
}

export async function guard(request: Request, env: Env, db: Database, needed: string): Promise<Guard> {
  const raw = bearer(request);
  let found: TokenRecord | null = null;
  let sesion: Sesion | null = null;

  if (raw) {
    try {
      found = await findActiveToken(db, await tokenHash(env, raw));
    } catch {
      return { ok: false, response: readError(env, "base_inaccesible", 503) };
    }
  } else {
    sesion = await sesionDesdeRequest(request, env, db).catch(() => null);
    if (sesion) found = tokenDeSesion(sesion);
  }

  if (!found) return { ok: false, response: unauthorized(env) };
  if (!accepts(found, needed)) return { ok: false, response: forbidden(env) };

  // Un negocio suspendido no consulta nada. La excepción es el propio worker de suscripciones,
  // que necesita poder llamar a /resume. Token sin tenant (Ultra Admin) no se ve afectado.
  if (found.tenantId && needed !== "tenant:admin") {
    const estado = await estadoDelTenant(db, found.tenantId).catch(() => null);
    if (estado !== "activo") {
      return { ok: false, response: readError(env, "negocio_suspendido", 403) };
    }
  }

  const rol = await rolEfectivo(db, found);
  if (!rol) return { ok: false, response: forbidden(env) };

  // El error se sigue tragando aquí a propósito: la auditoría de acceso no debe romper una lectura.
  if (sesion) {
    await touchSesion(db, sesion).catch(() => undefined);
  } else {
    await touchToken(db, found.id).catch(() => undefined);
  }
  return { ok: true, token: { ...found, role: rol } };
}

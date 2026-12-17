import { and, eq, sql } from "drizzle-orm";
import { users } from "../db/schema";
import { cookieValor, SESSION_COOKIE, tokenHash } from "../lib/auth";
import { codigoDb, filaPlataforma, type Database } from "../lib/db";
import type { Env } from "../lib/env";
import { jsonBody, read, readError } from "../lib/http";
import { verificarPassword } from "../lib/passwords";
import { esRol } from "../lib/rbac";
import {
  crearSesion,
  ponerCookieSesion,
  quitarCookieSesion,
  revocarSesion,
  sesionDesdeRequest,
  sessionToken,
} from "../lib/sessions";
import { conTenant, estadoDelTenant } from "../lib/tenancy";

function texto(valor: unknown, max: number): string | null {
  if (typeof valor !== "string") return null;
  const limpio = valor.trim();
  return limpio.length > 0 && limpio.length <= max ? limpio : null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type Candidato = {
  tenant_id: string;
  tenant_nombre: string;
  tenant_estado: string;
  user_id: string;
  nombre: string;
  rol: string;
  password_hash: string | null;
};

// Login multi-tenant (migración 0011): se buscan los usuarios activos con ese correo en todos
// los tenants, se verifica la contraseña contra cada uno y, si coincide en más de uno, se pide
// elegir negocio (409 con la lista, sin crear sesión). Si la función SQL aún no existe (42883),
// se cae al login fijo histórico de LOGIN_TENANT_ID para no romper el acceso actual.
export async function login(env: Env, db: Database, request: Request): Promise<Response> {
  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);

  const email = texto(cuerpo.valor.email, 160)?.toLowerCase() ?? null;
  const password = typeof cuerpo.valor.password === "string" ? cuerpo.valor.password : "";
  if (!email || !password || password.length > 200) return readError(env, "credenciales_invalidas", 401);

  const tenantSolicitadoRaw = cuerpo.valor.tenant_id;
  const tenantSolicitado =
    typeof tenantSolicitadoRaw === "string" && UUID_RE.test(tenantSolicitadoRaw) ? tenantSolicitadoRaw : null;

  let candidatos: Candidato[];
  try {
    const fila = await filaPlataforma<{ resultado: Candidato[] }>(
      db,
      sql`select crm_login_candidatos(${email}::text) as resultado`,
    );
    candidatos = fila?.resultado ?? [];
  } catch (error) {
    if (codigoDb(error) === "42883") return loginFijo(env, db, request, email, password);
    return readError(env, "base_inaccesible", 503);
  }

  const coincidencias: Candidato[] = [];
  for (const candidato of candidatos) {
    if (esRol(candidato.rol) && (await verificarPassword(password, candidato.password_hash))) {
      coincidencias.push(candidato);
    }
  }
  if (coincidencias.length === 0) return readError(env, "credenciales_invalidas", 401);

  let elegido = coincidencias[0]!;
  if (tenantSolicitado) {
    const filtrado = coincidencias.find((c) => c.tenant_id === tenantSolicitado);
    if (!filtrado) return readError(env, "credenciales_invalidas", 401);
    elegido = filtrado;
  } else if (coincidencias.length > 1) {
    return read(
      env,
      {
        ok: false,
        error: "negocio_requerido",
        negocios: coincidencias.map((c) => ({ tenant_id: c.tenant_id, nombre: c.tenant_nombre })),
      },
      409,
    );
  }

  if (elegido.tenant_estado !== "activo") return readError(env, "negocio_suspendido", 403);

  const raw = sessionToken();
  const hash = await tokenHash(env, raw);
  try {
    await crearSesion(db, elegido.tenant_id, elegido.user_id, hash);
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
  const respuesta = read(env, { ok: true, nombre: elegido.nombre, rol: elegido.rol }, 200);
  return ponerCookieSesion(respuesta, request, raw);
}

async function loginFijo(env: Env, db: Database, request: Request, email: string, password: string): Promise<Response> {
  const tenantId = env.LOGIN_TENANT_ID ?? null;
  if (!tenantId) return readError(env, "acceso_no_configurado", 503);

  let usuario: { id: string; nombre: string; rol: string; estado: string; passwordHash: string | null } | null = null;
  try {
    const filas = await conTenant<Array<{ id: string; nombre: string; rol: string; estado: string; passwordHash: string | null }>>(
      db,
      tenantId,
      db
        .select({
          id: users.id,
          nombre: users.nombre,
          rol: users.rol,
          estado: users.estado,
          passwordHash: users.passwordHash,
        })
        .from(users)
        .where(and(eq(users.email, email), eq(users.estado, "activo")))
        .limit(1),
    );
    usuario = filas[0] ?? null;
  } catch {
    return readError(env, "base_inaccesible", 503);
  }

  if (!usuario || !esRol(usuario.rol) || !(await verificarPassword(password, usuario.passwordHash))) {
    return readError(env, "credenciales_invalidas", 401);
  }

  const estado = await estadoDelTenant(db, tenantId).catch(() => null);
  if (estado !== "activo") return readError(env, "negocio_suspendido", 403);

  const raw = sessionToken();
  const hash = await tokenHash(env, raw);
  try {
    await crearSesion(db, tenantId, usuario.id, hash);
  } catch {
    return readError(env, "base_inaccesible", 503);
  }

  const respuesta = read(env, { ok: true, nombre: usuario.nombre, rol: usuario.rol }, 200);
  return ponerCookieSesion(respuesta, request, raw);
}

export async function logout(env: Env, db: Database, request: Request): Promise<Response> {
  const raw = cookieValor(request, SESSION_COOKIE);
  if (raw) {
    const sesion = await sesionDesdeRequest(request, env, db).catch(() => null);
    if (sesion) {
      const hash = await tokenHash(env, raw);
      await revocarSesion(db, sesion.tenantId, hash).catch(() => undefined);
    }
  }
  return quitarCookieSesion(read(env, { ok: true }), request);
}

export async function sesionActual(env: Env, db: Database, request: Request): Promise<Response> {
  const sesion = await sesionDesdeRequest(request, env, db).catch(() => null);
  if (!sesion) return readError(env, "sesion_invalida", 401);

  let usuario: { nombre: string; rol: string; estado: string } | null = null;
  try {
    const filas = await conTenant<Array<{ nombre: string; rol: string; estado: string }>>(
      db,
      sesion.tenantId,
      db
        .select({ nombre: users.nombre, rol: users.rol, estado: users.estado })
        .from(users)
        .where(and(eq(users.id, sesion.userId), eq(users.tenantId, sesion.tenantId)))
        .limit(1),
    );
    usuario = filas[0] ?? null;
  } catch {
    return readError(env, "base_inaccesible", 503);
  }

  if (!usuario || usuario.estado !== "activo" || !esRol(usuario.rol)) {
    return readError(env, "sesion_invalida", 401);
  }
  // `plataforma` indica si esta sesión pertenece al tenant de login de la plataforma, el único
  // que puede ver la consola Super Admin. No es un permiso: la API lo vuelve a comprobar.
  const plataforma = Boolean(env.LOGIN_TENANT_ID && sesion.tenantId === env.LOGIN_TENANT_ID);
  return read(env, { ok: true, nombre: usuario.nombre, rol: usuario.rol, plataforma }, 200);
}

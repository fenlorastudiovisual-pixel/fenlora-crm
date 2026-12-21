import { and, desc, eq, sql } from "drizzle-orm";
import { users } from "../db/schema";
import { codigoDb, type Database } from "../lib/db";
import type { Env } from "../lib/env";
import type { TokenRecord } from "../lib/auth";
import { jsonBody, read, readError } from "../lib/http";
import { huellaPassword } from "../lib/passwords";
import { esRol } from "../lib/rbac";
import { conTenant } from "../lib/tenancy";

// Equipo del tenant: listar y crear usuarios. El RBAC decide quién puede (dueño y admin);
// aquí solo se aplica. Nunca se devuelve `password_hash` ni se permite crear otro `dueno`.

const CORREO_OK = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLES_INVITABLES = ["admin", "vendedor", "agente", "lector"] as const;

function texto(valor: unknown, max = 160): string | null {
  if (typeof valor !== "string") return null;
  const limpio = valor.trim();
  return limpio.length > 0 && limpio.length <= max ? limpio : null;
}

export async function listarUsuarios(env: Env, db: Database, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  try {
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db
        .select({
          id: users.id,
          email: users.email,
          nombre: users.nombre,
          rol: users.rol,
          estado: users.estado,
          created_at: users.createdAt,
        })
        .from(users)
        .where(eq(users.tenantId, token.tenantId))
        .orderBy(desc(users.createdAt))
        .limit(200),
    );
    return read(env, { ok: true, usuarios: filas });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function crearUsuario(
  env: Env,
  db: Database,
  request: Request,
  token: TokenRecord,
): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const cuerpo = await jsonBody(request, 4_096);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  const valor = cuerpo.valor;

  const nombre = texto(valor.nombre);
  const email = texto(valor.email)?.toLowerCase() ?? null;
  const rol = texto(valor.rol, 20);
  const password = typeof valor.password === "string" ? valor.password : "";
  const clienteCrea = valor.cliente_crea_password === true;

  if (!nombre || !email || !CORREO_OK.test(email)) return readError(env, "parametros_invalidos", 400);
  if (!rol || !(ROLES_INVITABLES as readonly string[]).includes(rol) || !esRol(rol)) {
    return readError(env, "rol_invalido", 400);
  }
  if ((!clienteCrea && (password.length < 8 || password.length > 200)) || password.length > 200) {
    return readError(env, "parametros_invalidos", 400);
  }

  try {
    const existentes = await conTenant<Array<{ id: string }>>(
      db,
      token.tenantId,
      db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.tenantId, token.tenantId), sql`lower(${users.email}) = ${email}`))
        .limit(1),
    );
    if (existentes[0]) return readError(env, "usuario_duplicado", 409);

    const passwordHash = clienteCrea ? null : await huellaPassword(password);
    const filas = await conTenant<Array<{ id: string; email: string; nombre: string; rol: string; estado: string }>>(
      db,
      token.tenantId,
      db
        .insert(users)
        .values({
          tenantId: token.tenantId,
          email,
          nombre,
          rol: rol as "admin" | "vendedor" | "agente" | "lector",
          estado: "activo",
          passwordHash,
          passwordUpdatedAt: clienteCrea ? null : new Date(),
        })
        .returning({ id: users.id, email: users.email, nombre: users.nombre, rol: users.rol, estado: users.estado }),
    );
    return read(env, {
      ok: true,
      usuario: filas[0] ?? null,
      password_inicial: clienteCrea ? "cliente" : "admin",
    }, 201);
  } catch (error) {
    if (codigoDb(error) === "23505") return readError(env, "usuario_duplicado", 409);
    return readError(env, "base_inaccesible", 503);
  }
}

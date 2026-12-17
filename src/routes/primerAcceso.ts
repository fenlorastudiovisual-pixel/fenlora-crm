import { and, eq, sql } from "drizzle-orm";
import { users } from "../db/schema";
import { correoDeAccess, type MotivoAccess } from "../lib/access";
import type { Database } from "../lib/db";
import { filaPlataforma } from "../lib/db";
import type { Env } from "../lib/env";
import { jsonBody, read, readError } from "../lib/http";
import { huellaPassword } from "../lib/passwords";
import { conTenant } from "../lib/tenancy";

// Primer acceso por Cloudflare Access: el correo lo prueba el JWT de Access y solo se puede fijar
// contraseña para un usuario que aún no tiene ninguna. Nunca se puede cambiar la contraseña de otro.

type Candidato = {
  tenant_id: string;
  tenant_nombre: string;
  tenant_estado: string;
  user_id: string;
  nombre: string;
  rol: string;
  password_hash: string | null;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function falloAccess(env: Env, motivo: MotivoAccess): Response {
  if (motivo === "no_configurado") return readError(env, "acceso_no_configurado", 503);
  // El motivo es un código técnico (audiencia, emisor, firma…), nunca el token ni datos personales.
  return read(env, { ok: false, error: "access_invalido", motivo }, 401);
}

async function pendientes(db: Database, email: string): Promise<Candidato[]> {
  const fila = await filaPlataforma<{ resultado: Candidato[] }>(
    db,
    sql`select crm_login_candidatos(${email}::text) as resultado`,
  );
  return (fila?.resultado ?? []).filter((c) => !c.password_hash);
}

export async function primerAccesoInfo(env: Env, db: Database, request: Request): Promise<Response> {
  const access = await correoDeAccess(request, env);
  if (!access.ok) return falloAccess(env, access.motivo);
  try {
    const candidatos = await pendientes(db, access.email);
    return read(env, {
      ok: true,
      email: access.email,
      negocios: candidatos.map((c) => ({
        tenant_id: c.tenant_id,
        nombre: c.tenant_nombre,
        estado: c.tenant_estado,
      })),
    });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function fijarPasswordInicial(env: Env, db: Database, request: Request): Promise<Response> {
  const access = await correoDeAccess(request, env);
  if (!access.ok) return falloAccess(env, access.motivo);

  const cuerpo = await jsonBody(request, 2_048);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  const password = typeof cuerpo.valor.password === "string" ? cuerpo.valor.password : "";
  if (password.length < 8 || password.length > 200) return readError(env, "parametros_invalidos", 400);
  const tenantSolicitado = cuerpo.valor.tenant_id === undefined || cuerpo.valor.tenant_id === null
    ? null
    : String(cuerpo.valor.tenant_id);
  if (tenantSolicitado !== null && !UUID_RE.test(tenantSolicitado)) return readError(env, "parametros_invalidos", 400);

  try {
    const candidatos = await pendientes(db, access.email);
    if (!candidatos.length) return readError(env, "sin_acceso_pendiente", 404);

    let elegido = candidatos[0]!;
    if (tenantSolicitado) {
      const filtrado = candidatos.find((c) => c.tenant_id === tenantSolicitado);
      if (!filtrado) return readError(env, "sin_acceso_pendiente", 404);
      elegido = filtrado;
    } else if (candidatos.length > 1) {
      return read(
        env,
        {
          ok: false,
          error: "negocio_requerido",
          negocios: candidatos.map((c) => ({ tenant_id: c.tenant_id, nombre: c.tenant_nombre })),
        },
        409,
      );
    }

    if (elegido.tenant_estado !== "activo") return readError(env, "negocio_suspendido", 403);

    const passwordHash = await huellaPassword(password);
    await conTenant(
      db,
      elegido.tenant_id,
      db
        .update(users)
        .set({ passwordHash, passwordUpdatedAt: new Date() })
        .where(and(eq(users.id, elegido.user_id), eq(users.tenantId, elegido.tenant_id))),
    );
    return read(env, { ok: true, email: access.email, tenant_id: elegido.tenant_id });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

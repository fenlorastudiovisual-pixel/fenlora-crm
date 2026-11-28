import { auditLog, contactos } from "../db/schema";
import type { Database } from "../lib/db";
import type { Env } from "../lib/env";
import { codigoDb } from "../lib/db";
import type { TokenRecord } from "../lib/auth";
import { jsonBody, read, readError } from "../lib/http";
import { conTenant } from "../lib/tenancy";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function texto(valor: unknown, max = 200): string | null {
  if (typeof valor !== "string") return null;
  const limpio = valor.trim();
  return limpio.length > 0 && limpio.length <= max ? limpio : null;
}

// Primera escritura de negocio del repo. Sirve para enforcementar RBAC, idempotencia, rate limiting
// y auditoría en una sola ruta; el resto del dominio llega en las oleadas siguientes.
export async function crearContacto(
  env: Env,
  db: Database,
  request: Request,
  token: TokenRecord,
  trace: string,
): Promise<Response> {
  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);

  const tenantId = token.tenantId;
  if (!tenantId) return readError(env, "tenant_requerido", 403);

  const nombre = texto(cuerpo.valor.nombre, 160);
  if (!nombre) return readError(env, "parametros_invalidos", 400);

  const empresaId = cuerpo.valor.empresa_id === undefined || cuerpo.valor.empresa_id === null
    ? null
    : texto(cuerpo.valor.empresa_id, 36);
  if (empresaId && !UUID.test(empresaId)) return readError(env, "parametros_invalidos", 400);

  const externo = cuerpo.valor.external_ref === undefined || cuerpo.valor.external_ref === null
    ? null
    : texto(cuerpo.valor.external_ref, 120);
  const email = cuerpo.valor.email === undefined || cuerpo.valor.email === null
    ? null
    : texto(cuerpo.valor.email, 160);
  const telefono = cuerpo.valor.telefono === undefined || cuerpo.valor.telefono === null
    ? null
    : texto(cuerpo.valor.telefono, 40);
  const origen = cuerpo.valor.origen === undefined || cuerpo.valor.origen === null
    ? null
    : texto(cuerpo.valor.origen, 80);

  const consentimiento = cuerpo.valor.consentimiento;
  if (consentimiento !== undefined && consentimiento !== null &&
      (typeof consentimiento !== "object" || Array.isArray(consentimiento))) {
    return readError(env, "parametros_invalidos", 400);
  }

  try {
    const filas = await conTenant<
      Array<{
        id: string;
        tenant_id: string;
        nombre: string;
        email: string | null;
        telefono: string | null;
        external_ref: string | null;
      }>
    >(
      db,
      tenantId,
      db
        .insert(contactos)
        .values({
          tenantId,
          nombre,
          email,
          telefono,
          origen,
          empresaId,
          externalRef: externo,
          consentimiento: consentimiento as never ?? null,
        })
        .returning({
          id: contactos.id,
          tenant_id: contactos.tenantId,
          nombre: contactos.nombre,
          email: contactos.email,
          telefono: contactos.telefono,
          external_ref: contactos.externalRef,
        }),
    );
    const contacto = filas[0];
    if (!contacto) return readError(env, "alta_sin_resultado", 503);

    await conTenant(
      db,
      tenantId,
      db.insert(auditLog).values({
        tenantId,
        actor: token.id,
        action: "contacto_creado",
        target: contacto.id,
        detail: { origen: origen ?? null, external_ref: externo ?? null },
        traceId: trace,
      }),
    );

    return read(env, { ok: true, contacto }, 201);
  } catch (error) {
    if (codigoDb(error) === "23505") return readError(env, "external_ref_duplicado", 409);
    return readError(env, "base_inaccesible", 503);
  }
}

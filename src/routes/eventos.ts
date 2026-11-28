import { sql } from "drizzle-orm";
import type { Database } from "../lib/db";
import { codigoDb } from "../lib/db";
import type { Env } from "../lib/env";
import { esEvento, recibirYPublicar, type TipoEvento } from "../lib/events";
import { flagActivo } from "../lib/flags";
import { jsonBody, read, readError } from "../lib/http";
import { metricas, procesarLote } from "../lib/relay";
import type { TokenRecord } from "../lib/auth";
import { urlValida, verificar } from "../lib/webhooks";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function texto(valor: unknown, max = 200): string | null {
  if (typeof valor !== "string") return null;
  const limpio = valor.trim();
  return limpio.length > 0 && limpio.length <= max ? limpio : null;
}

export async function registrarEndpoint(
  env: Env,
  db: Database,
  request: Request,
  token: TokenRecord,
): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  if (!urlValida(cuerpo.valor.url)) return readError(env, "url_invalida", 400);

  const tipos = cuerpo.valor.event_types;
  if (!Array.isArray(tipos) || tipos.length === 0 || tipos.length > 20 || !tipos.every(esEvento)) {
    return readError(env, "event_types_invalidos", 400);
  }

  try {
    const filas = await db.execute<{ resultado: string }>(
      sql`select crm_webhook_endpoint(${token.tenantId}::uuid, ${cuerpo.valor.url}::text, ${JSON.stringify(tipos)}::jsonb) as resultado`,
    );
    const id = filas.rows[0]?.resultado;
    if (!id) return readError(env, "endpoint_sin_resultado", 503);
    return read(env, { ok: true, endpoint: { id, url: cuerpo.valor.url, event_types: tipos } }, 201);
  } catch (error) {
    if (codigoDb(error) === "22023") return readError(env, "url_invalida", 400);
    return readError(env, "base_inaccesible", 503);
  }
}

// Recepción firmada. No exige token del CRM: la identidad del negocio viaja dentro del cuerpo
// firmado con HMAC, con el timestamp dentro del material firmado. Sin flag, no se procesa nada.
export async function webhookEntrante(env: Env, db: Database, request: Request): Promise<Response> {
  if (!flagActivo(env, "webhooks_entrantes")) return readError(env, "funcion_desactivada", 403);

  const crudo = await request.text();
  if (crudo.length > 16_384) return readError(env, "cuerpo_demasiado_grande", 400);

  const verificacion = await verificar({
    env,
    cuerpo: crudo,
    firma: request.headers.get("x-fenlora-signature"),
    timestamp: request.headers.get("x-fenlora-timestamp"),
    kid: request.headers.get("x-fenlora-kid"),
    entrante: true,
  });
  if (!verificacion.ok) return readError(env, verificacion.razon, 401);

  let valor: Record<string, unknown>;
  try {
    const parseado: unknown = JSON.parse(crudo);
    if (typeof parseado !== "object" || parseado === null || Array.isArray(parseado)) throw new Error("forma");
    valor = parseado as Record<string, unknown>;
  } catch {
    return readError(env, "cuerpo_debe_ser_objeto", 400);
  }

  const tenantId = texto(valor.tenant_id, 36);
  const eventId = texto(valor.event_id, 36);
  const tipo = valor.tipo;
  const payload = valor.payload;
  if (!tenantId || !UUID.test(tenantId) || !eventId || !UUID.test(eventId) || !esEvento(tipo)) {
    return readError(env, "parametros_invalidos", 400);
  }
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return readError(env, "parametros_invalidos", 400);
  }

  const traceId = texto(valor.trace_id, 200);
  const recepcion = await recibirYPublicar(
    db, tenantId, eventId, tipo as TipoEvento, payload, traceId,
  ).catch(() => null);
  if (!recepcion) return readError(env, "base_inaccesible", 503);
  return read(
    env,
    {
      ok: true,
      duplicado: !recepcion.nuevo,
      event_id: eventId,
      publicado: recepcion.publicado,
    },
    recepcion.nuevo && recepcion.publicado ? 202 : 200,
  );
}

export async function correrRelay(env: Env, db: Database, request: Request): Promise<Response> {
  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  const limite = Number(cuerpo.valor.limite ?? 10);
  if (!Number.isInteger(limite) || limite < 1 || limite > 100) return readError(env, "parametros_invalidos", 400);

  const resumen = await procesarLote(env, db, limite);
  if (resumen.razon === "desactivado") return readError(env, "funcion_desactivada", 403);
  if (resumen.razon === "sin_secreto") return readError(env, "secreto_no_configurado", 503);
  return read(env, { ok: true, relay: resumen });
}

export async function metricasOutbox(env: Env, db: Database): Promise<Response> {
  const dato = await metricas(db).catch(() => null);
  if (!dato) return readError(env, "base_inaccesible", 503);
  return read(env, { ok: true, outbox: dato });
}

import { and, count, desc, eq, gte, ilike, isNull, lte, sql } from "drizzle-orm";
import {
  actividades,
  auditLog,
  contactos,
  embudos,
  etapasEmbudo,
  eventosOutbox,
  motivosPerdida,
  negocioMovimientos,
  negocios,
  secuenciaInscripciones,
  secuenciaPasos,
  secuencias,
} from "../db/schema";
import type { Database } from "../lib/db";
import { codigoDb } from "../lib/db";
import type { Env } from "../lib/env";
import type { TokenRecord } from "../lib/auth";
import { jsonBody, read, readError } from "../lib/http";
import { conTenant, conTenantVarias } from "../lib/tenancy";
import { construirEnvelope, llaveEvento, schemaUrl, EVENT_VERSION, type TipoEvento } from "../lib/events";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const TIPOS_ACTIVIDAD = ["tarea", "llamada", "reunion", "recordatorio"] as const;
type TipoActividad = (typeof TIPOS_ACTIVIDAD)[number];

function texto(valor: unknown, max = 160): string | null {
  if (typeof valor !== "string") return null;
  const limpio = valor.trim();
  return limpio.length > 0 && limpio.length <= max ? limpio : null;
}

function uuid(valor: unknown): string | null {
  return typeof valor === "string" && UUID.test(valor) ? valor : null;
}

function entero(valor: unknown, defecto: number, max: number): number {
  const n = valor === undefined || valor === null ? defecto : Number(valor);
  return Number.isInteger(n) && n >= 0 && n <= max ? n : defecto;
}

function fechaIso(valor: string | null): Date | null {
  if (!valor) return null;
  const fecha = new Date(valor);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

function dia(valor: string | null): Date | null {
  if (!valor || !FECHA.test(valor)) return null;
  const fecha = new Date(`${valor}T00:00:00Z`);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

function actorDe(token: TokenRecord): string {
  return token.id || token.role || "sistema";
}

async function existe(
  db: Database,
  tenantId: string,
  tabla: "embudos" | "negocios" | "secuencias" | "etapas_embudo",
  id: string,
): Promise<boolean> {
  let consulta;
  switch (tabla) {
    case "embudos":
      consulta = db.select({ id: embudos.id }).from(embudos)
        .where(and(eq(embudos.id, id), eq(embudos.tenantId, tenantId))).limit(1);
      break;
    case "negocios":
      consulta = db.select({ id: negocios.id }).from(negocios)
        .where(and(eq(negocios.id, id), eq(negocios.tenantId, tenantId))).limit(1);
      break;
    case "secuencias":
      consulta = db.select({ id: secuencias.id }).from(secuencias)
        .where(and(eq(secuencias.id, id), eq(secuencias.tenantId, tenantId))).limit(1);
      break;
    case "etapas_embudo":
      consulta = db.select({ id: etapasEmbudo.id }).from(etapasEmbudo)
        .where(and(eq(etapasEmbudo.id, id), eq(etapasEmbudo.tenantId, tenantId))).limit(1);
      break;
  }
  const filas = await conTenant<Array<{ id: string }>>(db, tenantId, consulta);
  return filas.length > 0;
}

// ---------------------------------------------------------------------------
// Embudos, etapas y motivos de pérdida
// ---------------------------------------------------------------------------

export async function listarEmbudos(env: Env, db: Database, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  try {
    const [filas, etapas] = await Promise.all([
      conTenant<Array<Record<string, unknown>>>(
        db,
        token.tenantId,
        db.select().from(embudos).where(eq(embudos.tenantId, token.tenantId)).orderBy(desc(embudos.createdAt)),
      ),
      conTenant<Array<Record<string, unknown>>>(
        db,
        token.tenantId,
        db.select().from(etapasEmbudo).where(eq(etapasEmbudo.tenantId, token.tenantId)).orderBy(etapasEmbudo.embudoId, etapasEmbudo.orden),
      ),
    ]);
    const porEmbudo = new Map<string, Array<Record<string, unknown>>>();
    for (const etapa of etapas) {
      const clave = String(etapa.embudo_id ?? etapa.embudoId ?? "");
      porEmbudo.set(clave, [...(porEmbudo.get(clave) ?? []), etapa]);
    }
    return read(env, {
      ok: true,
      embudos: filas.map((f) => ({ ...f, etapas: porEmbudo.get(String(f.id)) ?? [] })),
    });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function crearEmbudo(env: Env, db: Database, request: Request, token: TokenRecord): Promise<Response> {
  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const nombre = texto(cuerpo.valor.nombre, 120);
  if (!nombre) return readError(env, "parametros_invalidos", 400);
  try {
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db.insert(embudos).values({ tenantId: token.tenantId, nombre }).returning(),
    );
    return read(env, { ok: true, embudo: filas[0] ?? null }, 201);
  } catch (error) {
    const code = codigoDb(error);
    return readError(env, code === "23505" ? "embudo_duplicado" : "base_inaccesible", code === "23505" ? 409 : 503);
  }
}

export async function fichaEmbudo(env: Env, db: Database, id: string, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const embudoId = uuid(id);
  if (!embudoId) return readError(env, "parametros_invalidos", 400);
  try {
    const [filas, etapas] = await Promise.all([
      conTenant<Array<Record<string, unknown>>>(
        db,
        token.tenantId,
        db.select().from(embudos).where(and(eq(embudos.id, embudoId), eq(embudos.tenantId, token.tenantId))).limit(1),
      ),
      conTenant<Array<Record<string, unknown>>>(
        db,
        token.tenantId,
        db.select().from(etapasEmbudo)
          .where(and(eq(etapasEmbudo.embudoId, embudoId), eq(etapasEmbudo.tenantId, token.tenantId)))
          .orderBy(etapasEmbudo.orden),
      ),
    ]);
    const embudo = filas[0];
    if (!embudo) return readError(env, "embudo_no_existe", 404);
    return read(env, { ok: true, embudo, etapas });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function crearEtapa(env: Env, db: Database, request: Request, id: string, token: TokenRecord): Promise<Response> {
  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const embudoId = uuid(id);
  if (!embudoId) return readError(env, "parametros_invalidos", 400);
  const nombre = texto(cuerpo.valor.nombre, 120);
  const orden = entero(cuerpo.valor.orden, -1, 10_000);
  const probabilidad = entero(cuerpo.valor.probabilidad, -1, 100);
  if (!nombre || orden < 0 || probabilidad < 0) return readError(env, "parametros_invalidos", 400);
  const esCierre = cuerpo.valor.es_cierre === true;
  try {
    if (!(await existe(db, token.tenantId, "embudos", embudoId))) return readError(env, "embudo_no_existe", 404);
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db.insert(etapasEmbudo).values({
        tenantId: token.tenantId, embudoId, nombre, orden, probabilidad, esCierre,
      }).returning(),
    );
    return read(env, { ok: true, etapa: filas[0] ?? null }, 201);
  } catch (error) {
    const code = codigoDb(error);
    return readError(env, code === "23505" ? "etapa_duplicada" : "base_inaccesible", code === "23505" ? 409 : 503);
  }
}

export async function actualizarEtapa(
  env: Env, db: Database, request: Request, id: string, etapaId: string, token: TokenRecord,
): Promise<Response> {
  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const embudoId = uuid(id);
  const etapa = uuid(etapaId);
  if (!embudoId || !etapa) return readError(env, "parametros_invalidos", 400);
  const cambios: Record<string, unknown> = {};
  const nombre = texto(cuerpo.valor.nombre, 120);
  if (cuerpo.valor.nombre !== undefined) {
    if (!nombre) return readError(env, "parametros_invalidos", 400);
    cambios.nombre = nombre;
  }
  if (cuerpo.valor.orden !== undefined) {
    const orden = entero(cuerpo.valor.orden, -1, 10_000);
    if (orden < 0) return readError(env, "parametros_invalidos", 400);
    cambios.orden = orden;
  }
  if (cuerpo.valor.probabilidad !== undefined) {
    const probabilidad = entero(cuerpo.valor.probabilidad, -1, 100);
    if (probabilidad < 0) return readError(env, "parametros_invalidos", 400);
    cambios.probabilidad = probabilidad;
  }
  if (cuerpo.valor.es_cierre !== undefined) {
    if (typeof cuerpo.valor.es_cierre !== "boolean") return readError(env, "parametros_invalidos", 400);
    cambios.es_cierre = cuerpo.valor.es_cierre;
  }
  if (Object.keys(cambios).length === 0) return readError(env, "parametros_invalidos", 400);
  try {
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db.update(etapasEmbudo).set(cambios)
        .where(and(
          eq(etapasEmbudo.id, etapa), eq(etapasEmbudo.embudoId, embudoId), eq(etapasEmbudo.tenantId, token.tenantId),
        ))
        .returning(),
    );
    if (!filas[0]) return readError(env, "etapa_no_existe", 404);
    return read(env, { ok: true, etapa: filas[0] });
  } catch (error) {
    const code = codigoDb(error);
    return readError(env, code === "23505" ? "etapa_duplicada" : "base_inaccesible", code === "23505" ? 409 : 503);
  }
}

export async function listarMotivos(env: Env, db: Database, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  try {
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db.select().from(motivosPerdida).where(eq(motivosPerdida.tenantId, token.tenantId)).orderBy(motivosPerdida.nombre),
    );
    return read(env, { ok: true, motivos: filas });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function crearMotivo(env: Env, db: Database, request: Request, token: TokenRecord): Promise<Response> {
  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const nombre = texto(cuerpo.valor.nombre, 120);
  if (!nombre) return readError(env, "parametros_invalidos", 400);
  try {
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db.insert(motivosPerdida).values({ tenantId: token.tenantId, nombre }).returning(),
    );
    return read(env, { ok: true, motivo: filas[0] ?? null }, 201);
  } catch (error) {
    const code = codigoDb(error);
    return readError(env, code === "23505" ? "motivo_duplicado" : "base_inaccesible", code === "23505" ? 409 : 503);
  }
}

// ---------------------------------------------------------------------------
// Negocios: kanban, movimientos, cierre y reapertura
// ---------------------------------------------------------------------------

export async function crearNegocio(env: Env, db: Database, request: Request, token: TokenRecord): Promise<Response> {
  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const titulo = texto(cuerpo.valor.titulo, 200);
  const embudoId = uuid(cuerpo.valor.embudo_id);
  const contactoId = cuerpo.valor.contacto_id === undefined || cuerpo.valor.contacto_id === null
    ? null : uuid(cuerpo.valor.contacto_id);
  const empresaId = cuerpo.valor.empresa_id === undefined || cuerpo.valor.empresa_id === null
    ? null : uuid(cuerpo.valor.empresa_id);
  if (!titulo || !embudoId || (cuerpo.valor.contacto_id != null && !contactoId) || (cuerpo.valor.empresa_id != null && !empresaId)) {
    return readError(env, "parametros_invalidos", 400);
  }
  const valorCents = cuerpo.valor.valor_cents === undefined || cuerpo.valor.valor_cents === null
    ? null : entero(cuerpo.valor.valor_cents, -1, Number.MAX_SAFE_INTEGER);
  if (valorCents === -1) return readError(env, "parametros_invalidos", 400);
  const moneda = cuerpo.valor.moneda === undefined || cuerpo.valor.moneda === null || cuerpo.valor.moneda === ""
    ? "COP" : texto(cuerpo.valor.moneda, 10);
  if (!moneda || !/^[A-Z]{3}$/.test(moneda)) return readError(env, "parametros_invalidos", 400);
  try {
    const etapas = await conTenant<Array<{ id: string; probabilidad: number }>>(
      db,
      token.tenantId,
      db.select({ id: etapasEmbudo.id, probabilidad: etapasEmbudo.probabilidad })
        .from(etapasEmbudo)
        .where(and(eq(etapasEmbudo.embudoId, embudoId), eq(etapasEmbudo.tenantId, token.tenantId)))
        .orderBy(etapasEmbudo.orden),
    );
    if (etapas.length === 0) return readError(env, "embudo_sin_etapas", 400);
    const etapaId = cuerpo.valor.etapa_id === undefined || cuerpo.valor.etapa_id === null
      ? etapas[0]!.id : uuid(cuerpo.valor.etapa_id);
    const etapa = etapas.find((e) => e.id === etapaId);
    if (!etapa || etapaId === null) return readError(env, "etapa_no_pertenece", 400);
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db.insert(negocios).values({
        tenantId: token.tenantId, titulo, embudoId, etapaId,
        contactoId, empresaId, valorCents, moneda, probabilidad: etapa.probabilidad,
      }).returning(),
    );
    return read(env, { ok: true, negocio: filas[0] ?? null }, 201);
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function listarNegocios(env: Env, db: Database, url: URL, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const embudoId = url.searchParams.get("embudo_id");
  const etapaId = url.searchParams.get("etapa_id");
  if ((embudoId && !uuid(embudoId)) || (etapaId && !uuid(etapaId))) {
    return readError(env, "parametros_invalidos", 400);
  }
  const limite = entero(url.searchParams.get("limite"), 100, 500);
  const offset = entero(url.searchParams.get("offset"), 0, 100_000);
  const q = texto(url.searchParams.get("q"), 120);
  const cerrados = url.searchParams.get("cerrados") === "1";

  const condiciones = [eq(negocios.tenantId, token.tenantId)];
  if (embudoId) condiciones.push(eq(negocios.embudoId, embudoId));
  if (etapaId) condiciones.push(eq(negocios.etapaId, etapaId));
  if (q) condiciones.push(ilike(negocios.titulo, `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`));
  if (!cerrados) condiciones.push(and(eq(negocios.ganado, false), eq(negocios.perdido, false))!);
  const where = and(...condiciones);

  try {
    const [filas, total, resumen] = await Promise.all([
      conTenant<Array<Record<string, unknown>>>(
        db,
        token.tenantId,
        db.select({
          id: negocios.id, titulo: negocios.titulo, embudo_id: negocios.embudoId,
          etapa_id: negocios.etapaId, valor_cents: negocios.valorCents,
          probabilidad: negocios.probabilidad, ganado: negocios.ganado, perdido: negocios.perdido,
          moneda: negocios.moneda, created_at: negocios.createdAt,
          contacto_id: negocios.contactoId, contacto_nombre: contactos.nombre,
          contacto_telefono: contactos.telefono,
        }).from(negocios)
          .leftJoin(contactos, eq(negocios.contactoId, contactos.id))
          .where(where).orderBy(desc(negocios.createdAt)).limit(limite).offset(offset),
      ),
      conTenant<Array<{ total: number }>>(
        db,
        token.tenantId,
        db.select({ total: count() }).from(negocios).where(where),
      ),
      conTenant<Array<Record<string, unknown>>>(
        db,
        token.tenantId,
        db.select({
          etapa_id: negocios.etapaId,
          etapa: etapasEmbudo.nombre,
          probabilidad: etapasEmbudo.probabilidad,
          negocios: count(),
          valor_cents: sql<number>`coalesce(sum(${negocios.valorCents}), 0)`,
          // Redondeo contable: (valor * probabilidad + 50) / 100 con división entera.
          valor_ponderado_cents: sql<number>`coalesce(sum((${negocios.valorCents} * ${etapasEmbudo.probabilidad} + 50) / 100), 0)`,
        })
          .from(negocios)
          .leftJoin(etapasEmbudo, eq(negocios.etapaId, etapasEmbudo.id))
          .where(where)
          .groupBy(negocios.etapaId, etapasEmbudo.nombre, etapasEmbudo.probabilidad),
      ),
    ]);
    return read(env, {
      ok: true,
      negocios: filas,
      pagina: { limite, offset, total: Number(total[0]?.total ?? 0) },
      resumen: resumen.map((r) => ({ ...r, valor_cents: Number(r.valor_cents), valor_ponderado_cents: Number(r.valor_ponderado_cents) })),
    });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function fichaNegocio(env: Env, db: Database, id: string, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const negocioId = uuid(id);
  if (!negocioId) return readError(env, "parametros_invalidos", 400);
  try {
    const [filas, movimientos, inscripciones] = await Promise.all([
      conTenant<Array<Record<string, unknown>>>(
        db,
        token.tenantId,
        db.select().from(negocios).where(and(eq(negocios.id, negocioId), eq(negocios.tenantId, token.tenantId))).limit(1),
      ),
      conTenant<Array<Record<string, unknown>>>(
        db,
        token.tenantId,
        db.select().from(negocioMovimientos)
          .where(and(eq(negocioMovimientos.negocioId, negocioId), eq(negocioMovimientos.tenantId, token.tenantId)))
          .orderBy(desc(negocioMovimientos.at)).limit(100),
      ),
      conTenant<Array<Record<string, unknown>>>(
        db,
        token.tenantId,
        db.select().from(secuenciaInscripciones)
          .where(and(eq(secuenciaInscripciones.negocioId, negocioId), eq(secuenciaInscripciones.tenantId, token.tenantId)))
          .orderBy(desc(secuenciaInscripciones.createdAt)),
      ),
    ]);
    const negocio = filas[0];
    if (!negocio) return readError(env, "negocio_no_existe", 404);
    return read(env, { ok: true, negocio, movimientos, inscripciones });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function moverNegocio(
  env: Env, db: Database, request: Request, id: string, token: TokenRecord, trace: string,
): Promise<Response> {
  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const negocioId = uuid(id);
  const etapaId = uuid(cuerpo.valor.etapa_id);
  if (!negocioId || !etapaId) return readError(env, "parametros_invalidos", 400);
  try {
    const valida = await conTenant<Array<{ id: string }>>(
      db,
      token.tenantId,
      db.select({ id: etapasEmbudo.id })
        .from(etapasEmbudo)
        .innerJoin(negocios, eq(negocios.embudoId, etapasEmbudo.embudoId))
        .where(and(
          eq(etapasEmbudo.id, etapaId), eq(etapasEmbudo.tenantId, token.tenantId),
          eq(negocios.id, negocioId), eq(negocios.tenantId, token.tenantId),
        ))
        .limit(1),
    );
    if (!valida[0]) return readError(env, "etapa_no_pertenece", 400);
    const resultados = await conTenant<{ rows: Array<{ resultado: Record<string, unknown> }> }>(
      db,
      token.tenantId,
      db.execute(sql`select crm_mover_negocio(
        ${token.tenantId}::uuid, ${negocioId}::uuid, ${etapaId}::uuid, ${actorDe(token)}::text, ${trace}::text
      ) as resultado`),
    );
    return read(env, { ok: true, movimiento: resultados.rows[0]?.resultado ?? null });
  } catch (error) {
    const code = codigoDb(error);
    return readError(env, code === "22023" ? "parametros_invalidos" : "base_inaccesible", code === "22023" ? 400 : 503);
  }
}

export async function movimientosNegocio(env: Env, db: Database, id: string, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const negocioId = uuid(id);
  if (!negocioId) return readError(env, "parametros_invalidos", 400);
  try {
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db.select().from(negocioMovimientos)
        .where(and(eq(negocioMovimientos.negocioId, negocioId), eq(negocioMovimientos.tenantId, token.tenantId)))
        .orderBy(desc(negocioMovimientos.at)).limit(200),
    );
    return read(env, { ok: true, movimientos: filas });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

// El cierre y su evento versionado viajan en el mismo lote: no queda un negocio cerrado sin deal.won
// o deal.lost en la outbox. La dedupe key incluye tenant y versión del esquema.
async function cerrar(
  env: Env, db: Database, request: Request, id: string, token: TokenRecord, trace: string, gana: boolean,
): Promise<Response> {
  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const negocioId = uuid(id);
  if (!negocioId) return readError(env, "parametros_invalidos", 400);
  let valorCents: number | null = null;
  let moneda: string | null = null;
  let motivo: string | null = null;
  if (gana) {
    valorCents = cuerpo.valor.valor_cents === null || cuerpo.valor.valor_cents === undefined
      ? null : entero(cuerpo.valor.valor_cents, -1, Number.MAX_SAFE_INTEGER);
    if (valorCents !== null && valorCents < 0) return readError(env, "parametros_invalidos", 400);
    if (valorCents === null || valorCents < 0) return readError(env, "valor_final_requerido", 400);
    moneda = texto(cuerpo.valor.moneda, 10);
  } else {
    motivo = texto(cuerpo.valor.motivo, 160);
    if (!motivo) return readError(env, "motivo_requerido", 400);
  }

  const tipo: TipoEvento = gana ? "deal.won" : "deal.lost";
  const payload = gana
    ? { negocio_id: negocioId, valor_cents: valorCents, moneda: moneda ?? "COP" }
    : { negocio_id: negocioId, motivo };
  const envelope = construirEnvelope({ tenantId: token.tenantId, tipo, payload, traceId: trace });
  const dedupeKey = await llaveEvento(tipo, payload, token.tenantId);

  try {
    const resultados = await conTenantVarias<unknown>(db, token.tenantId, [
      db.execute(sql`select crm_cerrar_negocio(
        ${token.tenantId}::uuid, ${negocioId}::uuid, ${gana}, ${motivo}::text,
        ${valorCents}::bigint, ${moneda}::text, ${actorDe(token)}::text, ${trace}::text
      ) as resultado`),
      db.insert(eventosOutbox).values({
        tenantId: token.tenantId,
        tipo,
        payload: envelope,
        traceId: trace,
        dedupeKey,
        eventId: envelope.event_id,
        eventVersion: EVENT_VERSION,
        schemaUrl: schemaUrl(tipo),
        occurredAt: new Date(envelope.occurred_at),
      }).onConflictDoNothing().returning({ id: eventosOutbox.id }),
    ]);
    const cierre = (resultados[0] as { rows: Array<{ resultado: Record<string, unknown> }> }).rows[0]?.resultado;
    if (!cierre) return readError(env, "negocio_no_existe", 404);
    const evento = (resultados[1] as Array<{ id: string }>)[0] ?? null;
    return read(env, { ok: true, cierre, evento: evento ? { id: evento.id, tipo } : null });
  } catch (error) {
    const code = codigoDb(error);
    if (code === "22023") return readError(env, gana ? "valor_final_requerido" : "motivo_requerido", 400);
    return readError(env, "base_inaccesible", 503);
  }
}

export function ganarNegocio(env: Env, db: Database, request: Request, id: string, token: TokenRecord, trace: string): Promise<Response> {
  return cerrar(env, db, request, id, token, trace, true);
}

export function perderNegocio(env: Env, db: Database, request: Request, id: string, token: TokenRecord, trace: string): Promise<Response> {
  return cerrar(env, db, request, id, token, trace, false);
}

export async function reabrirNegocio(
  env: Env, db: Database, request: Request, id: string, token: TokenRecord, trace: string,
): Promise<Response> {
  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const negocioId = uuid(id);
  const etapaId = uuid(cuerpo.valor.etapa_id);
  if (!negocioId || !etapaId) return readError(env, "parametros_invalidos", 400);
  try {
    const actual = await conTenant<Array<{ etapa: string | null; ganado: boolean; perdido: boolean }>>(
      db,
      token.tenantId,
      db.select({ etapa: etapasEmbudo.nombre, ganado: negocios.ganado, perdido: negocios.perdido })
        .from(negocios)
        .leftJoin(etapasEmbudo, eq(negocios.etapaId, etapasEmbudo.id))
        .where(and(eq(negocios.id, negocioId), eq(negocios.tenantId, token.tenantId)))
        .limit(1),
    );
    const fila = actual[0];
    if (!fila) return readError(env, "negocio_no_existe", 404);
    const etapa = await conTenant<Array<{ id: string; probabilidad: number; nombre: string }>>(
      db,
      token.tenantId,
      db.select({ id: etapasEmbudo.id, probabilidad: etapasEmbudo.probabilidad, nombre: etapasEmbudo.nombre })
        .from(etapasEmbudo)
        .where(and(eq(etapasEmbudo.id, etapaId), eq(etapasEmbudo.tenantId, token.tenantId)))
        .limit(1),
    );
    const destino = etapa[0];
    if (!destino) return readError(env, "etapa_no_pertenece", 400);
    const resultados = await conTenantVarias<unknown>(db, token.tenantId, [
      db.update(negocios).set({
        ganado: false, perdido: false, motivoPerdida: null,
        etapaId, probabilidad: destino.probabilidad, updatedAt: new Date(),
      }).where(and(eq(negocios.id, negocioId), eq(negocios.tenantId, token.tenantId))).returning({ id: negocios.id }),
      db.insert(negocioMovimientos).values({
        tenantId: token.tenantId, negocioId, desdeEtapa: fila.etapa, hastaEtapa: destino.nombre,
        actor: actorDe(token), detalle: { reapertura: true } as never, traceId: trace,
      }).returning({ id: negocioMovimientos.id }),
    ]);
    if (!(resultados[0] as Array<{ id: string }>)[0]) return readError(env, "negocio_no_existe", 404);
    return read(env, { ok: true, negocio_id: negocioId, etapa: destino.nombre, aviso: "efecto_en_metas_no_medido" });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

// ---------------------------------------------------------------------------
// Actividades, calendario y secuencias
// ---------------------------------------------------------------------------

export function actividadPublica(fila: Record<string, unknown>): Record<string, unknown> {
  const valorDue = fila.due_at ?? fila.dueAt;
  const valorDone = fila.done_at ?? fila.doneAt;
  const due = valorDue instanceof Date ? valorDue : null;
  const done = valorDone instanceof Date ? valorDone : null;
  return {
    ...fila,
    vencida: due !== null && due.getTime() < Date.now() && done === null,
    fecha: due ? due.toISOString().slice(0, 10) : null,
  };
}

export async function listarActividades(env: Env, db: Database, url: URL, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const negocioId = url.searchParams.get("negocio_id");
  const responsableId = url.searchParams.get("responsable_id");
  if ((negocioId && !uuid(negocioId)) || (responsableId && !uuid(responsableId))) {
    return readError(env, "parametros_invalidos", 400);
  }
  const desde = fechaIso(url.searchParams.get("desde"));
  const hasta = fechaIso(url.searchParams.get("hasta"));
  const limite = entero(url.searchParams.get("limite"), 100, 500);
  const condiciones = [eq(actividades.tenantId, token.tenantId)];
  if (negocioId) condiciones.push(eq(actividades.negocioId, negocioId));
  if (responsableId) condiciones.push(eq(actividades.responsableId, responsableId));
  else if (url.searchParams.get("dia") === "mis") condiciones.push(eq(actividades.responsableId, token.userId ?? ""));
  else if (url.searchParams.get("dia") === "hoy") {
    const inicio = new Date();
    inicio.setUTCHours(0, 0, 0, 0);
    const fin = new Date(inicio.getTime() + 86_400_000);
    condiciones.push(gte(actividades.dueAt, inicio), lte(actividades.dueAt, fin));
  }
  if (desde) condiciones.push(gte(actividades.dueAt, desde));
  if (hasta) condiciones.push(lte(actividades.dueAt, hasta));
  if (url.searchParams.get("vencidas") === "1") condiciones.push(isNull(actividades.doneAt));
  try {
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db.select().from(actividades).where(and(...condiciones)).orderBy(actividades.dueAt).limit(limite),
    );
    const publicas = filas.map(actividadPublica);
    return read(env, {
      ok: true,
      actividades: url.searchParams.get("vencidas") === "1" ? publicas.filter((a) => a.vencida === true) : publicas,
    });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function crearActividad(
  env: Env, db: Database, request: Request, token: TokenRecord,
): Promise<Response> {
  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const tipo = texto(cuerpo.valor.tipo, 20);
  const descripcion = texto(cuerpo.valor.descripcion, 500);
  if (!tipo || !(TIPOS_ACTIVIDAD as readonly string[]).includes(tipo) || !descripcion) {
    return readError(env, "parametros_invalidos", 400);
  }
  const negocioId = cuerpo.valor.negocio_id === undefined || cuerpo.valor.negocio_id === null
    ? null : uuid(cuerpo.valor.negocio_id);
  const contactoId = cuerpo.valor.contacto_id === undefined || cuerpo.valor.contacto_id === null
    ? null : uuid(cuerpo.valor.contacto_id);
  const responsableId = cuerpo.valor.responsable_id === undefined || cuerpo.valor.responsable_id === null
    ? token.userId : uuid(cuerpo.valor.responsable_id);
  if ((cuerpo.valor.negocio_id != null && !negocioId) || (cuerpo.valor.contacto_id != null && !contactoId)
      || (cuerpo.valor.responsable_id != null && !responsableId)) {
    return readError(env, "parametros_invalidos", 400);
  }
  const dueAt = cuerpo.valor.due_at === undefined || cuerpo.valor.due_at === null
    ? null : fechaIso(typeof cuerpo.valor.due_at === "string" ? cuerpo.valor.due_at : null);
  if (cuerpo.valor.due_at != null && !dueAt) return readError(env, "parametros_invalidos", 400);
  try {
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db.insert(actividades).values({
        tenantId: token.tenantId, negocioId, contactoId, responsableId,
        tipo: tipo as TipoActividad, descripcion, dueAt,
      }).returning(),
    );
    return read(env, { ok: true, actividad: actividadPublica(filas[0] ?? {}) }, 201);
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function completarActividad(
  env: Env, db: Database, id: string, token: TokenRecord,
): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const actividadId = uuid(id);
  if (!actividadId) return readError(env, "parametros_invalidos", 400);
  try {
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db.update(actividades).set({ doneAt: new Date() })
        .where(and(eq(actividades.id, actividadId), eq(actividades.tenantId, token.tenantId)))
        .returning(),
    );
    if (!filas[0]) return readError(env, "actividad_no_existe", 404);
    return read(env, { ok: true, actividad: actividadPublica(filas[0]) });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function calendario(env: Env, db: Database, url: URL, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const inicio = dia(url.searchParams.get("desde"));
  const fin = dia(url.searchParams.get("hasta"));
  if (!inicio || !fin || inicio.getTime() > fin.getTime()) return readError(env, "parametros_invalidos", 400);
  const finInclusivo = new Date(fin.getTime() + 86_400_000 - 1);
  try {
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db.select().from(actividades)
        .where(and(
          eq(actividades.tenantId, token.tenantId),
          gte(actividades.dueAt, inicio), lte(actividades.dueAt, finInclusivo),
        ))
        .orderBy(actividades.dueAt).limit(1000),
    );
    const porDia = new Map<string, Array<Record<string, unknown>>>();
    for (const fila of filas) {
      const publica = actividadPublica(fila);
      const clave = String(publica.fecha ?? "");
      porDia.set(clave, [...(porDia.get(clave) ?? []), publica]);
    }
    return read(env, {
      ok: true,
      desde: inicio.toISOString().slice(0, 10),
      hasta: fin.toISOString().slice(0, 10),
      dias: Object.fromEntries(porDia),
      sincronizacion_externa: "no_implementada",
    });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function listarSecuencias(env: Env, db: Database, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  try {
    const [filas, pasos] = await Promise.all([
      conTenant<Array<Record<string, unknown>>>(
        db,
        token.tenantId,
        db.select().from(secuencias).where(eq(secuencias.tenantId, token.tenantId)).orderBy(desc(secuencias.createdAt)),
      ),
      conTenant<Array<Record<string, unknown>>>(
        db,
        token.tenantId,
        db.select().from(secuenciaPasos).where(eq(secuenciaPasos.tenantId, token.tenantId)).orderBy(secuenciaPasos.secuenciaId, secuenciaPasos.numero),
      ),
    ]);
    const porSecuencia = new Map<string, Array<Record<string, unknown>>>();
    for (const paso of pasos) {
      const clave = String(paso.secuencia_id ?? paso.secuenciaId ?? "");
      porSecuencia.set(clave, [...(porSecuencia.get(clave) ?? []), paso]);
    }
    return read(env, {
      ok: true,
      secuencias: filas.map((f) => ({ ...f, pasos: porSecuencia.get(String(f.id)) ?? [] })),
    });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function crearSecuencia(env: Env, db: Database, request: Request, token: TokenRecord): Promise<Response> {
  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const nombre = texto(cuerpo.valor.nombre, 120);
  if (!nombre) return readError(env, "parametros_invalidos", 400);
  try {
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db.insert(secuencias).values({ tenantId: token.tenantId, nombre }).returning(),
    );
    return read(env, { ok: true, secuencia: filas[0] ?? null }, 201);
  } catch (error) {
    const code = codigoDb(error);
    return readError(env, code === "23505" ? "secuencia_duplicada" : "base_inaccesible", code === "23505" ? 409 : 503);
  }
}

export async function crearPasoSecuencia(
  env: Env, db: Database, request: Request, id: string, token: TokenRecord,
): Promise<Response> {
  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const secuenciaId = uuid(id);
  const numero = entero(cuerpo.valor.numero, -1, 1000);
  const dias = entero(cuerpo.valor.dias, 0, 3650);
  const tipo = texto(cuerpo.valor.tipo, 20);
  const descripcion = texto(cuerpo.valor.descripcion, 500);
  if (!secuenciaId || numero < 1 || !tipo || !(TIPOS_ACTIVIDAD as readonly string[]).includes(tipo) || !descripcion) {
    return readError(env, "parametros_invalidos", 400);
  }
  try {
    if (!(await existe(db, token.tenantId, "secuencias", secuenciaId))) {
      return readError(env, "secuencia_no_existe", 404);
    }
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db.insert(secuenciaPasos).values({
        tenantId: token.tenantId, secuenciaId, numero, dias,
        tipo: tipo as TipoActividad, descripcion,
      }).returning(),
    );
    return read(env, { ok: true, paso: filas[0] ?? null }, 201);
  } catch (error) {
    const code = codigoDb(error);
    return readError(env, code === "23505" ? "paso_duplicado" : "base_inaccesible", code === "23505" ? 409 : 503);
  }
}

export async function inscribirSecuencia(
  env: Env, db: Database, request: Request, id: string, token: TokenRecord, trace: string,
): Promise<Response> {
  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const secuenciaId = uuid(id);
  const negocioId = uuid(cuerpo.valor.negocio_id);
  if (!secuenciaId || !negocioId) return readError(env, "parametros_invalidos", 400);
  try {
    const respuesta = await conTenant<{
      rows: Array<{ id: string | null; resultado: Record<string, unknown> | null }>;
    }>(
      db,
      token.tenantId,
      db.execute(sql`
        with ins as (
          insert into secuencia_inscripciones (tenant_id, secuencia_id, negocio_id)
          select ${token.tenantId}::uuid, s.id, n.id
            from secuencias s join negocios n on n.tenant_id = s.tenant_id
           where s.id = ${secuenciaId}::uuid and s.tenant_id = ${token.tenantId}::uuid
             and n.id = ${negocioId}::uuid and n.tenant_id = ${token.tenantId}::uuid
             and s.activa = true
          on conflict (secuencia_id, negocio_id) do nothing
          returning id
        )
        select (select id from ins) as id,
               case when (select id from ins) is null then null else
                 crm_materializar_secuencia(${token.tenantId}::uuid, (select id from ins), ${trace}::text)
               end as resultado
      `),
    );
    const fila = respuesta.rows[0];
    if (!fila || fila.id === null || fila.id === undefined) return readError(env, "inscripcion_no_posible", 409);
    return read(env, { ok: true, inscripcion: { id: fila.id, ...(fila.resultado ?? {}) } }, 201);
  } catch (error) {
    const code = codigoDb(error);
    return readError(env, code === "22023" ? "parametros_invalidos" : "base_inaccesible", code === "22023" ? 400 : 503);
  }
}

export async function listarInscripciones(env: Env, db: Database, id: string, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const secuenciaId = uuid(id);
  if (!secuenciaId) return readError(env, "parametros_invalidos", 400);
  try {
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db.select().from(secuenciaInscripciones)
        .where(and(eq(secuenciaInscripciones.secuenciaId, secuenciaId), eq(secuenciaInscripciones.tenantId, token.tenantId)))
        .orderBy(desc(secuenciaInscripciones.createdAt)).limit(500),
    );
    return read(env, { ok: true, inscripciones: filas });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function detenerInscripcion(
  env: Env, db: Database, request: Request, id: string, token: TokenRecord,
): Promise<Response> {
  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const inscripcionId = uuid(id);
  const motivo = texto(cuerpo.valor.motivo, 160);
  if (!inscripcionId || !motivo) return readError(env, "parametros_invalidos", 400);
  try {
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db.update(secuenciaInscripciones)
        .set({ estado: "detenida", motivoDetencion: motivo, updatedAt: new Date() })
        .where(and(
          eq(secuenciaInscripciones.id, inscripcionId), eq(secuenciaInscripciones.tenantId, token.tenantId),
          eq(secuenciaInscripciones.estado, "activa"),
        ))
        .returning(),
    );
    if (!filas[0]) return readError(env, "inscripcion_no_activa", 409);
    await conTenant(
      db,
      token.tenantId,
      db.insert(auditLog).values({
        tenantId: token.tenantId, actor: actorDe(token), action: "secuencia.detenida",
        target: inscripcionId, detail: { motivo } as never,
      }),
    ).catch(() => undefined);
    return read(env, { ok: true, inscripcion: filas[0] });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

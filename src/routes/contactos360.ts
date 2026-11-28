import { and, count, desc, eq, ilike, isNull, or, sql } from "drizzle-orm";
import {
  auditLog,
  campos,
  campoValores,
  contactoEtiquetas,
  contactoFusiones,
  contactoHistorial,
  contactos,
  empresas,
  etiquetas,
} from "../db/schema";
import type { Database } from "../lib/db";
import { codigoDb } from "../lib/db";
import type { Env } from "../lib/env";
import type { TokenRecord } from "../lib/auth";
import { json, jsonBody, meta, read, readError } from "../lib/http";
import { conTenant } from "../lib/tenancy";
import { publicar } from "../lib/events";
import { esEventoConEsquema, esquemaDe } from "../lib/event-schemas";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type Filas<T> = { rows: T[] };

function texto(valor: unknown, max = 160): string | null {
  if (typeof valor !== "string") return null;
  const limpio = valor.trim();
  return limpio.length > 0 && limpio.length <= max ? limpio : null;
}

function uuid(valor: unknown): string | null {
  return typeof valor === "string" && UUID.test(valor) ? valor : null;
}

function entero(valor: string | null, defecto: number, max: number): number {
  const n = valor === null ? defecto : Number(valor);
  return Number.isInteger(n) && n >= 0 && n <= max ? n : defecto;
}

function patron(valor: string): string {
  return `%${valor.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

async function registrarHistorial(
  db: Database,
  tenantId: string,
  contactoId: string,
  accion: string,
  detalle: unknown,
  trace: string,
): Promise<void> {
  await conTenant(
    db,
    tenantId,
    db.insert(contactoHistorial).values({ tenantId, contactoId, accion, detalle: detalle as never, traceId: trace }),
  ).catch(() => undefined);
}

// ---------------------------------------------------------------------------
// Contactos: listado, ficha 360, edición e historial
// ---------------------------------------------------------------------------

export async function listarContactos(env: Env, db: Database, url: URL, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const tenantId = token.tenantId;
  const q = texto(url.searchParams.get("q"), 120);
  const empresaId = url.searchParams.get("empresa_id");
  if (empresaId !== null && !uuid(empresaId)) return readError(env, "parametros_invalidos", 400);
  const limite = entero(url.searchParams.get("limite"), 25, 100);
  const offset = entero(url.searchParams.get("offset"), 0, 100_000);

  const condiciones = [isNull(contactos.duplicadoDe)];
  if (q) {
    condiciones.push(
      or(ilike(contactos.nombre, patron(q)), ilike(contactos.email, patron(q)), ilike(contactos.telefono, patron(q)))!,
    );
  }
  if (empresaId) condiciones.push(eq(contactos.empresaId, empresaId));
  const where = and(...condiciones);

  try {
    const [filas, totales] = await Promise.all([
      conTenant<Array<Record<string, unknown>>>(
        db,
        tenantId,
        db
          .select({
            id: contactos.id,
            nombre: contactos.nombre,
            email: contactos.email,
            telefono: contactos.telefono,
            empresa_id: contactos.empresaId,
            external_ref: contactos.externalRef,
            created_at: contactos.createdAt,
          })
          .from(contactos)
          .where(where)
          .orderBy(desc(contactos.createdAt))
          .limit(limite)
          .offset(offset),
      ),
      conTenant<Array<{ total: number }>>(
        db,
        tenantId,
        db.select({ total: count() }).from(contactos).where(where),
      ),
    ]);
    return read(env, {
      ok: true,
      contactos: filas,
      pagina: { limite, offset, total: Number(totales[0]?.total ?? 0) },
    });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function fichaContacto(
  env: Env,
  db: Database,
  id: string,
  token: TokenRecord,
): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const tenantId = token.tenantId;
  const contactoId = uuid(id);
  if (!contactoId) return readError(env, "parametros_invalidos", 400);

  try {
    const [filasContacto, etiquetasAsignadas, camposFijados, historial, fusionados, fusiones] = await Promise.all([
      conTenant<Array<Record<string, unknown>>>(
        db,
        tenantId,
        db.select().from(contactos).where(and(eq(contactos.id, contactoId), eq(contactos.tenantId, tenantId))).limit(1),
      ),
      conTenant<Array<Record<string, unknown>>>(
        db,
        tenantId,
        db
          .select({ id: etiquetas.id, nombre: etiquetas.nombre, color: etiquetas.color })
          .from(contactoEtiquetas)
          .innerJoin(etiquetas, eq(contactoEtiquetas.etiquetaId, etiquetas.id))
          .where(and(eq(contactoEtiquetas.contactoId, contactoId), eq(contactoEtiquetas.activo, true)))
          .orderBy(etiquetas.nombre),
      ),
      conTenant<Array<Record<string, unknown>>>(
        db,
        tenantId,
        db
          .select({
            clave: campos.clave,
            etiqueta: campos.etiqueta,
            tipo: campos.tipo,
            valor_texto: campoValores.valorTexto,
            valor_numero: campoValores.valorNumero,
            valor_booleano: campoValores.valorBooleano,
            valor_fecha: campoValores.valorFecha,
          })
          .from(campoValores)
          .innerJoin(campos, eq(campoValores.campoId, campos.id))
          .where(eq(campoValores.contactoId, contactoId))
          .orderBy(campos.clave),
      ),
      conTenant<Array<Record<string, unknown>>>(
        db,
        tenantId,
        db
          .select()
          .from(contactoHistorial)
          .where(eq(contactoHistorial.contactoId, contactoId))
          .orderBy(desc(contactoHistorial.at))
          .limit(50),
      ),
      conTenant<Array<Record<string, unknown>>>(
        db,
        tenantId,
        db
          .select({ id: contactos.id, nombre: contactos.nombre, email: contactos.email, telefono: contactos.telefono })
          .from(contactos)
          .where(eq(contactos.duplicadoDe, contactoId))
          .orderBy(contactos.nombre),
      ),
      conTenant<Array<Record<string, unknown>>>(
        db,
        tenantId,
        db
          .select({
            id: contactoFusiones.id,
            ganador_id: contactoFusiones.ganadorId,
            duplicado_id: contactoFusiones.duplicadoId,
            revertida_at: contactoFusiones.revertidaAt,
            created_at: contactoFusiones.createdAt,
          })
          .from(contactoFusiones)
          .where(
            and(
              eq(contactoFusiones.tenantId, tenantId),
              or(eq(contactoFusiones.ganadorId, contactoId), eq(contactoFusiones.duplicadoId, contactoId))!,
            ),
          )
          .orderBy(desc(contactoFusiones.createdAt))
          .limit(50),
      ),
    ]);
    const contacto = filasContacto[0];
    if (!contacto) return readError(env, "contacto_no_existe", 404);
    return read(env, {
      ok: true,
      contacto,
      etiquetas: etiquetasAsignadas,
      campos: camposFijados,
      historial,
      fusionados,
      fusiones,
    });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function actualizarContacto(
  env: Env,
  db: Database,
  request: Request,
  id: string,
  token: TokenRecord,
  trace: string,
): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const tenantId = token.tenantId;
  const contactoId = uuid(id);
  if (!contactoId) return readError(env, "parametros_invalidos", 400);
  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);

  const set: Record<string, unknown> = { updatedAt: new Date() };
  const columnas: Record<string, string> = {
    nombre: "nombre", email: "email", telefono: "telefono", origen: "origen", external_ref: "externalRef",
  };
  for (const clave of Object.keys(columnas)) {
    if (cuerpo.valor[clave] === undefined) continue;
    const limite = clave === "nombre" ? 160 : clave === "external_ref" ? 120 : clave === "origen" ? 80 : 160;
    const valor = texto(cuerpo.valor[clave], limite);
    if (!valor && cuerpo.valor[clave] !== null && cuerpo.valor[clave] !== "") {
      return readError(env, "parametros_invalidos", 400);
    }
    set[columnas[clave]!] = valor;
  }
  if (cuerpo.valor.empresa_id !== undefined) {
    const empresaId = cuerpo.valor.empresa_id === null ? null : uuid(cuerpo.valor.empresa_id);
    if (empresaId === null && cuerpo.valor.empresa_id !== null) return readError(env, "parametros_invalidos", 400);
    set.empresaId = empresaId;
  }
  if (Object.keys(set).length === 1) return readError(env, "parametros_invalidos", 400);

  try {
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      tenantId,
      db
        .update(contactos)
        .set(set)
        .where(and(eq(contactos.id, contactoId), eq(contactos.tenantId, tenantId)))
        .returning({ id: contactos.id, nombre: contactos.nombre, email: contactos.email }),
    );
    const contacto = filas[0];
    if (!contacto) return readError(env, "contacto_no_existe", 404);

    await registrarHistorial(db, tenantId, contactoId, "contacto_actualizado", { claves: Object.keys(set) }, trace);
    const evento = await publicar(db, tenantId, "contact.updated", { contacto_id: contactoId, campos: Object.keys(set) }, trace)
      .catch(() => null);

    return read(env, { ok: true, contacto, evento_publicado: evento?.publicado ?? false });
  } catch (error) {
    if (codigoDb(error) === "23505") return readError(env, "external_ref_duplicado", 409);
    return readError(env, "base_inaccesible", 503);
  }
}

export async function historialContacto(
  env: Env,
  db: Database,
  id: string,
  token: TokenRecord,
): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const contactoId = uuid(id);
  if (!contactoId) return readError(env, "parametros_invalidos", 400);
  try {
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db
        .select()
        .from(contactoHistorial)
        .where(and(eq(contactoHistorial.contactoId, contactoId), eq(contactoHistorial.tenantId, token.tenantId)))
        .orderBy(desc(contactoHistorial.at))
        .limit(100),
    );
    return read(env, { ok: true, historial: filas });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

// ---------------------------------------------------------------------------
// Etiquetas y campos tipados
// ---------------------------------------------------------------------------

export async function listarEtiquetas(env: Env, db: Database, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  try {
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db.select().from(etiquetas).where(eq(etiquetas.tenantId, token.tenantId)).orderBy(etiquetas.nombre).limit(500),
    );
    return read(env, { ok: true, etiquetas: filas });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function crearEtiqueta(env: Env, db: Database, request: Request, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  const nombre = texto(cuerpo.valor.nombre, 80);
  if (!nombre) return readError(env, "parametros_invalidos", 400);
  const color = cuerpo.valor.color === undefined ? null : texto(cuerpo.valor.color, 20);
  if (cuerpo.valor.color !== undefined && !color) return readError(env, "parametros_invalidos", 400);
  try {
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db.insert(etiquetas).values({ tenantId: token.tenantId, nombre, color }).returning(),
    );
    return read(env, { ok: true, etiqueta: filas[0] }, 201);
  } catch (error) {
    if (codigoDb(error) === "23505") return readError(env, "etiqueta_duplicada", 409);
    return readError(env, "base_inaccesible", 503);
  }
}

export async function asignarEtiqueta(
  env: Env,
  db: Database,
  request: Request,
  id: string,
  token: TokenRecord,
  trace: string,
): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const contactoId = uuid(id);
  const etiquetaId = uuid(request.headers.get("x-etiqueta-id"));
  if (!contactoId || !etiquetaId) return readError(env, "parametros_invalidos", 400);
  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  const quitar = cuerpo.valor.quitar === true;
  try {
    const existe = await conTenant<Array<{ id: string }>>(
      db,
      token.tenantId,
      db.select({ id: etiquetas.id }).from(etiquetas).where(and(eq(etiquetas.id, etiquetaId), eq(etiquetas.tenantId, token.tenantId))).limit(1),
    );
    if (!existe[0]) return readError(env, "etiqueta_no_existe", 404);
    await conTenant(
      db,
      token.tenantId,
      db
        .insert(contactoEtiquetas)
        .values({ tenantId: token.tenantId, contactoId, etiquetaId, activo: !quitar })
        .onConflictDoUpdate({
          target: [contactoEtiquetas.tenantId, contactoEtiquetas.contactoId, contactoEtiquetas.etiquetaId],
          set: { activo: !quitar },
        }),
    );
    await registrarHistorial(db, token.tenantId, contactoId, quitar ? "etiqueta_quitada" : "etiqueta_asignada", { etiqueta_id: etiquetaId }, trace);
    return read(env, { ok: true, contacto_id: contactoId, etiqueta_id: etiquetaId, activo: !quitar });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function listarCampos(env: Env, db: Database, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  try {
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db.select().from(campos).where(and(eq(campos.tenantId, token.tenantId), eq(campos.activo, true))).orderBy(campos.clave).limit(500),
    );
    return read(env, { ok: true, campos: filas });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function crearCampo(env: Env, db: Database, request: Request, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  const clave = texto(cuerpo.valor.clave, 60);
  const etiqueta = texto(cuerpo.valor.etiqueta, 120);
  const tipo = cuerpo.valor.tipo;
  const tipos = ["texto", "numero", "booleano", "fecha", "lista"];
  if (!clave || !etiqueta || typeof tipo !== "string" || !tipos.includes(tipo)) {
    return readError(env, "parametros_invalidos", 400);
  }
  const opciones = cuerpo.valor.opciones;
  if (tipo === "lista") {
    if (!Array.isArray(opciones) || opciones.length === 0 || opciones.some((o) => typeof o !== "string" || o.length > 120)) {
      return readError(env, "parametros_invalidos", 400);
    }
  } else if (opciones !== undefined) {
    return readError(env, "parametros_invalidos", 400);
  }
  try {
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db
        .insert(campos)
        .values({
          tenantId: token.tenantId,
          clave,
          etiqueta,
          tipo: tipo as "texto" | "numero" | "booleano" | "fecha" | "lista",
          opciones: (opciones ?? null) as never,
        })
        .returning(),
    );
    return read(env, { ok: true, campo: filas[0] }, 201);
  } catch (error) {
    if (codigoDb(error) === "23505") return readError(env, "campo_duplicado", 409);
    return readError(env, "base_inaccesible", 503);
  }
}

export async function fijarCampo(
  env: Env,
  db: Database,
  request: Request,
  id: string,
  token: TokenRecord,
  trace: string,
): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const contactoId = uuid(id);
  if (!contactoId) return readError(env, "parametros_invalidos", 400);
  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  const clave = texto(cuerpo.valor.clave, 60);
  if (!clave) return readError(env, "parametros_invalidos", 400);
  const valor = cuerpo.valor.valor;

  try {
    const definiciones = await conTenant<Array<{ id: string; tipo: string; opciones: string[] | null }>>(
      db,
      token.tenantId,
      db
        .select({ id: campos.id, tipo: campos.tipo, opciones: campos.opciones })
        .from(campos)
        .where(and(eq(campos.tenantId, token.tenantId), eq(campos.clave, clave), eq(campos.activo, true)))
        .limit(1),
    );
    const campo = definiciones[0];
    if (!campo) return readError(env, "campo_no_existe", 404);

    const values: Record<string, unknown> = {};
    if (valor === null) {
      values.valorTexto = null;
      values.valorNumero = null;
      values.valorBooleano = null;
      values.valorFecha = null;
    } else if (campo.tipo === "texto" && typeof valor === "string" && valor.length <= 2000) {
      values.valorTexto = valor;
    } else if (campo.tipo === "numero" && typeof valor === "number" && Number.isFinite(valor)) {
      values.valorNumero = String(valor);
    } else if (campo.tipo === "booleano" && typeof valor === "boolean") {
      values.valorBooleano = valor;
    } else if (campo.tipo === "fecha" && typeof valor === "string" && !Number.isNaN(Date.parse(valor))) {
      values.valorFecha = new Date(valor);
    } else if (campo.tipo === "lista" && typeof valor === "string" && (campo.opciones ?? []).includes(valor)) {
      values.valorTexto = valor;
    } else {
      return readError(env, "valor_incompatible", 400);
    }

    await conTenant(
      db,
      token.tenantId,
      db
        .insert(campoValores)
        .values({ tenantId: token.tenantId, contactoId, campoId: campo.id, ...values, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: [campoValores.tenantId, campoValores.contactoId, campoValores.campoId],
          set: { ...values, updatedAt: new Date() },
        }),
    );
    await registrarHistorial(db, token.tenantId, contactoId, "campo_fijado", { clave }, trace);
    return read(env, { ok: true, contacto_id: contactoId, clave, tipo: campo.tipo });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

// ---------------------------------------------------------------------------
// Duplicados y fusión lógica reversible
// ---------------------------------------------------------------------------

export async function duplicadosContactos(env: Env, db: Database, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  try {
    const res = await conTenant<Filas<Record<string, unknown>>>(
      db,
      token.tenantId,
      db.execute(sql`
        select a.id as "id_a", b.id as "id_b", a.nombre as "nombre_a", b.nombre as "nombre_b",
               a.email as "email_a", b.email as "email_b",
               case when a.email is not null and b.email is not null and lower(a.email) = lower(b.email)
                    then 'email' else 'telefono' end as motivo
          from contactos a
          join contactos b on b.tenant_id = a.tenant_id and b.id <> a.id
         where a.tenant_id = ${token.tenantId}::uuid
           and a.duplicado_de is null and b.duplicado_de is null
           and ((a.email is not null and b.email is not null and lower(a.email) = lower(b.email))
             or (a.telefono is not null and b.telefono is not null and lower(a.telefono) = lower(b.telefono)))
         order by a.nombre
         limit 100
      `),
    );
    return read(env, { ok: true, duplicados: res.rows });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function fusionarContactos(
  env: Env,
  db: Database,
  request: Request,
  token: TokenRecord,
  trace: string,
): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  const ganadorId = uuid(cuerpo.valor.ganador_id);
  const duplicadoId = uuid(cuerpo.valor.duplicado_id);
  if (!ganadorId || !duplicadoId || ganadorId === duplicadoId) return readError(env, "parametros_invalidos", 400);

  try {
    const res = await conTenant<Filas<{ fusion_id: string | null; marcado: string | null }>>(
      db,
      token.tenantId,
      db.execute(sql`
        with duplicado as (
          select to_jsonb(c) as snap from contactos c
           where c.id = ${duplicadoId}::uuid and c.tenant_id = ${token.tenantId}::uuid
        ), ganador as (
          select 1 from contactos g where g.id = ${ganadorId}::uuid and g.tenant_id = ${token.tenantId}::uuid
        ), ins as (
          insert into contacto_fusiones (tenant_id, ganador_id, duplicado_id, snapshot)
          select ${token.tenantId}::uuid, ${ganadorId}::uuid, ${duplicadoId}::uuid, duplicado.snap
            from duplicado, ganador
          on conflict (tenant_id, duplicado_id) do nothing
          returning id
        ), marcado as (
          update contactos
             set duplicado_de = ${ganadorId}::uuid, updated_at = now()
           where id = ${duplicadoId}::uuid and tenant_id = ${token.tenantId}::uuid
             and duplicado_de is null and exists (select 1 from ins)
          returning id
        )
        select (select id from ins) as fusion_id, (select id from marcado) as marcado
      `),
    );
    const fila = res.rows[0];
    if (!fila?.fusion_id) return readError(env, "fusion_no_posible", 409);
    await registrarHistorial(db, token.tenantId, ganadorId, "contacto_fusionado", { duplicado_id: duplicadoId }, trace);
    const evento = await publicar(db, token.tenantId, "contact.updated", { contacto_id: ganadorId, campos: ["fusion"] }, trace)
      .catch(() => null);
    return read(env, { ok: true, fusion_id: fila.fusion_id, ganador_id: ganadorId, duplicado_id: duplicadoId, evento_publicado: evento?.publicado ?? false });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function revertirFusion(
  env: Env,
  db: Database,
  request: Request,
  token: TokenRecord,
  trace: string,
): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  const fusionId = uuid(cuerpo.valor.fusion_id);
  if (!fusionId) return readError(env, "parametros_invalidos", 400);

  try {
    const res = await conTenant<Filas<{ fusion_id: string | null; restaurado: string | null }>>(
      db,
      token.tenantId,
      db.execute(sql`
        with fusion as (
          select id, ganador_id, duplicado_id from contacto_fusiones
           where id = ${fusionId}::uuid and tenant_id = ${token.tenantId}::uuid and revertida_at is null
        ), restaurado as (
          update contactos set duplicado_de = null, updated_at = now()
           where id in (select duplicado_id from fusion) and tenant_id = ${token.tenantId}::uuid
          returning id
        ), marcada as (
          update contacto_fusiones set revertida_at = now()
           where id in (select id from fusion)
          returning id
        )
        select (select id from marcada) as fusion_id, (select id from restaurado) as restaurado
      `),
    );
    const fila = res.rows[0];
    if (!fila?.fusion_id) return readError(env, "fusion_no_existe", 404);
    await registrarHistorial(db, token.tenantId, fila.restaurado ?? fusionId, "fusion_revertida", { fusion_id: fusionId }, trace);
    return read(env, { ok: true, fusion_id: fila.fusion_id, restaurado: fila.restaurado !== null });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

// ---------------------------------------------------------------------------
// Importación acotada y exportación
// ---------------------------------------------------------------------------

export async function importarContactos(
  env: Env,
  db: Database,
  request: Request,
  token: TokenRecord,
  trace: string,
): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const cuerpo = await jsonBody(request, 262_144);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  const filas = cuerpo.valor.contactos;
  if (!Array.isArray(filas) || filas.length === 0 || filas.length > 500) {
    return readError(env, "lote_invalido", 400);
  }
  if (filas.some((f) => typeof f !== "object" || f === null || Array.isArray(f))) {
    return readError(env, "lote_invalido", 400);
  }
  const normalizadas = filas.map((f) => {
    const fila = f as Record<string, unknown>;
    return {
      nombre: texto(fila.nombre, 160),
      email: texto(fila.email, 160),
      telefono: texto(fila.telefono, 40),
      origen: texto(fila.origen, 80),
      external_ref: texto(fila.external_ref, 120),
    };
  });
  try {
    const res = await db.execute<{ resultado: { insertadas: number; omitidas: number; recibidas: number } }>(
      sql`select crm_importar_contactos(${token.tenantId}::uuid, ${JSON.stringify(normalizadas)}::jsonb, ${trace}::text) as resultado`,
    );
    return read(env, { ok: true, importacion: res.rows[0]?.resultado ?? null });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function exportarContactos(env: Env, db: Database, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  try {
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db
        .select()
        .from(contactos)
        .where(and(eq(contactos.tenantId, token.tenantId), isNull(contactos.duplicadoDe)))
        .orderBy(contactos.nombre)
        .limit(5000),
    );
    return json(env, { ok: true, contactos: filas, meta: meta(env) });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

// ---------------------------------------------------------------------------
// Empresas
// ---------------------------------------------------------------------------

export async function listarEmpresas(env: Env, db: Database, url: URL, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const q = texto(url.searchParams.get("q"), 120);
  const limite = entero(url.searchParams.get("limite"), 25, 100);
  const offset = entero(url.searchParams.get("offset"), 0, 100_000);
  try {
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db
        .select()
        .from(empresas)
        .where(and(eq(empresas.tenantId, token.tenantId), q ? ilike(empresas.nombre, patron(q)) : undefined))
        .orderBy(empresas.nombre)
        .limit(limite)
        .offset(offset),
    );
    return read(env, { ok: true, empresas: filas, pagina: { limite, offset } });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function crearEmpresa(env: Env, db: Database, request: Request, token: TokenRecord, trace: string): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  const nombre = texto(cuerpo.valor.nombre, 160);
  if (!nombre) return readError(env, "parametros_invalidos", 400);
  const nit = cuerpo.valor.nit === undefined ? null : texto(cuerpo.valor.nit, 40);
  const externo = cuerpo.valor.external_ref === undefined ? null : texto(cuerpo.valor.external_ref, 120);
  if ((cuerpo.valor.nit !== undefined && !nit) || (cuerpo.valor.external_ref !== undefined && !externo)) {
    return readError(env, "parametros_invalidos", 400);
  }
  try {
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db.insert(empresas).values({ tenantId: token.tenantId, nombre, nit, externalRef: externo }).returning(),
    );
    await conTenant(
      db,
      token.tenantId,
      db.insert(auditLog).values({
        tenantId: token.tenantId,
        actor: token.id,
        action: "empresa_creada",
        target: String(filas[0]?.id ?? ""),
        detail: { external_ref: externo },
        traceId: trace,
      }),
    );
    return read(env, { ok: true, empresa: filas[0] }, 201);
  } catch (error) {
    if (codigoDb(error) === "23505") return readError(env, "external_ref_duplicado", 409);
    return readError(env, "base_inaccesible", 503);
  }
}

export async function fichaEmpresa(env: Env, db: Database, id: string, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const empresaId = uuid(id);
  if (!empresaId) return readError(env, "parametros_invalidos", 400);
  try {
    const [empresa, contactosDe] = await Promise.all([
      conTenant<Array<Record<string, unknown>>>(
        db,
        token.tenantId,
        db.select().from(empresas).where(and(eq(empresas.id, empresaId), eq(empresas.tenantId, token.tenantId))).limit(1),
      ),
      conTenant<Array<Record<string, unknown>>>(
        db,
        token.tenantId,
        db
          .select({ id: contactos.id, nombre: contactos.nombre, email: contactos.email })
          .from(contactos)
          .where(and(eq(contactos.empresaId, empresaId), isNull(contactos.duplicadoDe)))
          .orderBy(contactos.nombre)
          .limit(200),
      ),
    ]);
    if (!empresa[0]) return readError(env, "empresa_no_existe", 404);
    return read(env, { ok: true, empresa: empresa[0], contactos: contactosDe });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function actualizarEmpresa(
  env: Env,
  db: Database,
  request: Request,
  id: string,
  token: TokenRecord,
  trace: string,
): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  const empresaId = uuid(id);
  if (!empresaId) return readError(env, "parametros_invalidos", 400);
  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  const cambios: Record<string, unknown> = { updatedAt: new Date() };
  for (const [clave, destino, max] of [
    ["nombre", "nombre", 160],
    ["nit", "nit", 40],
    ["external_ref", "externalRef", 120],
  ] as const) {
    if (cuerpo.valor[clave] === undefined) continue;
    const valor = texto(cuerpo.valor[clave], max);
    if (!valor && cuerpo.valor[clave] !== null && cuerpo.valor[clave] !== "") return readError(env, "parametros_invalidos", 400);
    cambios[destino] = valor;
  }
  if (Object.keys(cambios).length === 1) return readError(env, "parametros_invalidos", 400);
  try {
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db.update(empresas).set(cambios).where(and(eq(empresas.id, empresaId), eq(empresas.tenantId, token.tenantId))).returning(),
    );
    if (!filas[0]) return readError(env, "empresa_no_existe", 404);
    await registrarHistorial(db, token.tenantId, empresaId, "empresa_actualizada", { claves: Object.keys(cambios) }, trace);
    return read(env, { ok: true, empresa: filas[0] });
  } catch (error) {
    if (codigoDb(error) === "23505") return readError(env, "external_ref_duplicado", 409);
    return readError(env, "base_inaccesible", 503);
  }
}

// ---------------------------------------------------------------------------
// Esquemas públicos de eventos
// ---------------------------------------------------------------------------

export function esquemaEvento(env: Env, tipo: string): Response {
  if (!esEventoConEsquema(tipo)) return readError(env, "esquema_no_existe", 404);
  return json(env, esquemaDe(tipo));
}

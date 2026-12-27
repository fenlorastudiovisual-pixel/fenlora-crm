import { and, count, desc, eq, inArray, isNull } from "drizzle-orm";
import {
  contactoConsentimientos,
  contactos,
  mensajeriaAudiencias,
  mensajeriaCampanas,
  mensajeriaPlantillas,
  negocios,
} from "../db/schema";
import { codigoDb, type Database } from "../lib/db";
import type { Env } from "../lib/env";
import type { TokenRecord } from "../lib/auth";
import { jsonBody, read, readError } from "../lib/http";
import { conTenant } from "../lib/tenancy";

// Fase 1: solo configuración, consentimiento, audiencias y campañas en borrador. No existe ninguna
// ruta de envío, ni siquiera para una prueba. El disparador de la base es la última barrera.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CANALES = ["whatsapp", "meta_ads"] as const;
type Canal = (typeof CANALES)[number];
const ESTADOS_PLANTILLA = ["borrador", "enviada", "aprobada", "rechazada", "expirada"] as const;
type EstadoPlantilla = (typeof ESTADOS_PLANTILLA)[number];
const ESTADOS_CONSENTIMIENTO = ["sin_confirmar", "opt_in", "opt_out"] as const;

export type ReglaAudiencia = {
  canal?: Canal;
  etapas?: string[];
  con_telefono?: boolean;
  con_consentimiento?: boolean;
};

export function esCanal(valor: unknown): valor is Canal {
  return typeof valor === "string" && (CANALES as readonly string[]).includes(valor);
}

export function texto(valor: unknown, max = 160): string | null {
  if (typeof valor !== "string") return null;
  const limpio = valor.trim();
  return limpio.length > 0 && limpio.length <= max ? limpio : null;
}

export function uuid(valor: unknown): string | null {
  return typeof valor === "string" && UUID.test(valor) ? valor : null;
}

// El dueño declaró dos variables permitidas: nombre del cliente y nombre del negocio. Texto libre
// sí se admite; cualquier otro marcador `{{...}}` se rechaza antes de guardar la plantilla.
const VARIABLES = new Set(["{{nombre_cliente}}", "{{nombre_negocio}}"]);

export function componentesValidos(valor: unknown): valor is unknown[] {
  if (!Array.isArray(valor) || valor.length > 20) return false;
  return valor.every((pieza) => {
    if (typeof pieza !== "object" || pieza === null || Array.isArray(pieza)) return false;
    return Object.values(pieza as Record<string, unknown>).every((campo) => {
      if (typeof campo !== "string") return false;
      const marcadores = campo.match(/\{\{[^{}]+\}\}/g) ?? [];
      return marcadores.every((marcador) => VARIABLES.has(marcador));
    });
  });
}

function entero(valor: string | null, defecto: number, max: number): number {
  if (valor === null) return defecto;
  const n = Number(valor);
  return Number.isInteger(n) && n >= 0 && n <= max ? n : defecto;
}

// La aprobación la da Meta; el CRM solo registra el estado. No se puede saltar el paso de envío ni
// marcar "aprobada" al crear: eso impediría usar una plantilla nunca revisada por el proveedor.
const TRANSICIONES: Readonly<Record<EstadoPlantilla, readonly EstadoPlantilla[]>> = {
  borrador: ["enviada"],
  enviada: ["aprobada", "rechazada"],
  rechazada: ["enviada"],
  aprobada: ["expirada"],
  expirada: [],
};

export function transicionValida(desde: string, hasta: string): boolean {
  return TRANSICIONES[desde as EstadoPlantilla]?.includes(hasta as EstadoPlantilla) ?? false;
}

// Regla cerrada: solo estas cuatro claves. Un JSON arbitrario no se guarda ni se evalúa.
export function reglaValida(valor: unknown): valor is ReglaAudiencia {
  if (typeof valor !== "object" || valor === null || Array.isArray(valor)) return false;
  const regla = valor as Record<string, unknown>;
  const permitidas = ["canal", "etapas", "con_telefono", "con_consentimiento"];
  if (Object.keys(regla).some((k) => !permitidas.includes(k))) return false;
  if (regla.canal !== undefined && !esCanal(regla.canal)) return false;
  if (regla.con_telefono !== undefined && typeof regla.con_telefono !== "boolean") return false;
  if (regla.con_consentimiento !== undefined && typeof regla.con_consentimiento !== "boolean") return false;
  if (regla.etapas !== undefined) {
    if (!Array.isArray(regla.etapas) || regla.etapas.length > 20) return false;
    if (regla.etapas.some((e) => typeof e !== "string" || e.trim().length === 0 || e.trim().length > 60)) return false;
  }
  return true;
}

function sinTenant<T extends Env>(env: T) {
  return readError(env, "tenant_requerido", 403);
}

// ---------------------------------------------------------------------------
// Plantillas
// ---------------------------------------------------------------------------

export async function listarPlantillas(env: Env, db: Database, url: URL, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return sinTenant(env);
  const tenantId = token.tenantId;
  const canal = url.searchParams.get("canal");
  const estado = url.searchParams.get("estado");
  if (canal !== null && !esCanal(canal)) return readError(env, "parametros_invalidos", 400);
  if (estado !== null && !(ESTADOS_PLANTILLA as readonly string[]).includes(estado)) {
    return readError(env, "parametros_invalidos", 400);
  }
  const limite = entero(url.searchParams.get("limite"), 25, 100);
  const offset = entero(url.searchParams.get("offset"), 0, 100_000);
  const condiciones = [eq(mensajeriaPlantillas.tenantId, tenantId)];
  if (canal) condiciones.push(eq(mensajeriaPlantillas.canal, canal as Canal));
  if (estado) condiciones.push(eq(mensajeriaPlantillas.estado, estado as EstadoPlantilla));
  const where = and(...condiciones);

  try {
    const [filas, totales] = await Promise.all([
      conTenant<Array<Record<string, unknown>>>(
        db,
        tenantId,
        db
          .select({
            id: mensajeriaPlantillas.id,
            canal: mensajeriaPlantillas.canal,
            nombre: mensajeriaPlantillas.nombre,
            referencia_meta: mensajeriaPlantillas.referenciaMeta,
            idioma: mensajeriaPlantillas.idioma,
            componentes: mensajeriaPlantillas.componentes,
            estado: mensajeriaPlantillas.estado,
            aprobada_at: mensajeriaPlantillas.aprobadaAt,
            created_at: mensajeriaPlantillas.createdAt,
          })
          .from(mensajeriaPlantillas)
          .where(where)
          .orderBy(desc(mensajeriaPlantillas.createdAt))
          .limit(limite)
          .offset(offset),
      ),
      conTenant<Array<{ total: number }>>(
        db,
        tenantId,
        db.select({ total: count() }).from(mensajeriaPlantillas).where(where),
      ),
    ]);
    return read(env, {
      ok: true,
      plantillas: filas,
      pagina: { limite, offset, total: totales[0]?.total ?? 0 },
    });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function crearPlantilla(env: Env, db: Database, request: Request, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return sinTenant(env);
  const cuerpo = await jsonBody(request, 8_192);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  const valor = cuerpo.valor;
  const canal = valor.canal;
  const nombre = texto(valor.nombre, 160);
  const referenciaMeta = valor.referenciaMeta === undefined ? null : texto(valor.referenciaMeta, 160);
  const idioma = valor.idioma === undefined ? "es" : texto(valor.idioma, 12);
  const componentes = valor.componentes ?? [];
  if (!esCanal(canal)) return readError(env, "canal_invalido", 400);
  if (!nombre) return readError(env, "nombre_invalido", 400);
  if (valor.referenciaMeta !== undefined && referenciaMeta === null) return readError(env, "referencia_invalida", 400);
  if (!idioma) return readError(env, "idioma_invalido", 400);
  if (!componentesValidos(componentes)) return readError(env, "variables_no_permitidas", 400);
  // Crear ya aprobada está prohibido: la aprobación real la registra Meta más adelante.
  if (valor.estado !== undefined && valor.estado !== "borrador") {
    return readError(env, "estado_no_permitido", 400);
  }

  try {
    const filas = await conTenant<Array<{ id: string; estado: string }>>(
      db,
      token.tenantId,
      db
        .insert(mensajeriaPlantillas)
        .values({
          tenantId: token.tenantId,
          canal,
          nombre,
          referenciaMeta,
          idioma,
          componentes,
          estado: "borrador",
        })
        .returning({ id: mensajeriaPlantillas.id, estado: mensajeriaPlantillas.estado }),
    );
    return read(env, { ok: true, plantilla: filas[0] ?? null, aprobada: false });
  } catch (error) {
    if (codigoDb(error) === "23505") return readError(env, "plantilla_duplicada", 409);
    return readError(env, "base_inaccesible", 503);
  }
}

export async function cambiarEstadoPlantilla(
  env: Env,
  db: Database,
  request: Request,
  idCrudo: string,
  token: TokenRecord,
): Promise<Response> {
  if (!token.tenantId) return sinTenant(env);
  const id = uuid(idCrudo);
  if (!id) return readError(env, "parametros_invalidos", 400);
  const cuerpo = await jsonBody(request, 4_096);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  const estado = texto(cuerpo.valor.estado, 30);
  if (!estado || !(ESTADOS_PLANTILLA as readonly string[]).includes(estado)) {
    return readError(env, "estado_invalido", 400);
  }

  try {
    const actuales = await conTenant<Array<{ estado: EstadoPlantilla }>>(
      db,
      token.tenantId,
      db
        .select({ estado: mensajeriaPlantillas.estado })
        .from(mensajeriaPlantillas)
        .where(and(eq(mensajeriaPlantillas.id, id), eq(mensajeriaPlantillas.tenantId, token.tenantId)))
        .limit(1),
    );
    const actual = actuales[0];
    if (!actual) return readError(env, "plantilla_inexistente", 404);
    if (!transicionValida(actual.estado, estado)) return readError(env, "transicion_invalida", 400);

    await conTenant(
      db,
      token.tenantId,
      db
        .update(mensajeriaPlantillas)
        .set({
          estado: estado as EstadoPlantilla,
          updatedAt: new Date(),
          ...(estado === "aprobada" ? { aprobadaAt: new Date() } : {}),
        })
        .where(and(eq(mensajeriaPlantillas.id, id), eq(mensajeriaPlantillas.tenantId, token.tenantId))),
    );
    return read(env, { ok: true, plantilla: { id, estado } });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

// ---------------------------------------------------------------------------
// Consentimiento
// ---------------------------------------------------------------------------

export async function listarConsentimientos(env: Env, db: Database, url: URL, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return sinTenant(env);
  const contactoId = url.searchParams.get("contacto_id");
  const canal = url.searchParams.get("canal");
  if (contactoId !== null && !uuid(contactoId)) return readError(env, "parametros_invalidos", 400);
  if (canal !== null && !esCanal(canal)) return readError(env, "parametros_invalidos", 400);
  const limite = entero(url.searchParams.get("limite"), 25, 100);
  const condiciones = [eq(contactoConsentimientos.tenantId, token.tenantId)];
  if (contactoId) condiciones.push(eq(contactoConsentimientos.contactoId, contactoId));
  if (canal) condiciones.push(eq(contactoConsentimientos.canal, canal as Canal));

  try {
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db
        .select({
          id: contactoConsentimientos.id,
          contacto_id: contactoConsentimientos.contactoId,
          canal: contactoConsentimientos.canal,
          estado: contactoConsentimientos.estado,
          fuente: contactoConsentimientos.fuente,
          at: contactoConsentimientos.at,
          revoked_at: contactoConsentimientos.revokedAt,
        })
        .from(contactoConsentimientos)
        .where(and(...condiciones))
        .orderBy(desc(contactoConsentimientos.at))
        .limit(limite),
    );
    // `evidencia` no se devuelve: es metadata interna y la auditoría guarda solo referencias.
    return read(env, { ok: true, consentimientos: filas });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function fijarConsentimiento(
  env: Env,
  db: Database,
  request: Request,
  token: TokenRecord,
): Promise<Response> {
  if (!token.tenantId) return sinTenant(env);
  const cuerpo = await jsonBody(request, 4_096);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  const valor = cuerpo.valor;
  const contactoId = uuid(valor.contacto_id);
  const canal = valor.canal;
  const estado = valor.estado;
  const fuente = texto(valor.fuente, 120);
  const evidencia = valor.evidencia === undefined ? null : texto(valor.evidencia, 200);
  if (!contactoId) return readError(env, "contacto_invalido", 400);
  if (!esCanal(canal)) return readError(env, "canal_invalido", 400);
  if (typeof estado !== "string" || !(ESTADOS_CONSENTIMIENTO as readonly string[]).includes(estado)) {
    return readError(env, "estado_invalido", 400);
  }
  if (!fuente) return readError(env, "fuente_invalida", 400);
  if (valor.evidencia !== undefined && evidencia === null) return readError(env, "evidencia_invalida", 400);

  const ahora = new Date();
  try {
    const filas = await conTenant<Array<{ id: string }>>(
      db,
      token.tenantId,
      db
        .insert(contactoConsentimientos)
        .values({
          tenantId: token.tenantId,
          contactoId,
          canal,
          estado: estado as (typeof ESTADOS_CONSENTIMIENTO)[number],
          fuente,
          evidencia,
          at: ahora,
          revokedAt: estado === "opt_out" ? ahora : null,
        })
        .onConflictDoUpdate({
          target: [
            contactoConsentimientos.tenantId,
            contactoConsentimientos.contactoId,
            contactoConsentimientos.canal,
          ],
          set: {
            estado: estado as (typeof ESTADOS_CONSENTIMIENTO)[number],
            fuente,
            evidencia,
            at: ahora,
            revokedAt: estado === "opt_out" ? ahora : null,
          },
        })
        .returning({ id: contactoConsentimientos.id }),
    );
    return read(env, { ok: true, consentimiento: filas[0] ?? null });
  } catch (error) {
    if (codigoDb(error) === "23503") return readError(env, "contacto_inexistente", 400);
    return readError(env, "base_inaccesible", 503);
  }
}

// ---------------------------------------------------------------------------
// Audiencias y vista previa (solo lectura, sin materializar filas)
// ---------------------------------------------------------------------------

export async function listarAudiencias(env: Env, db: Database, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return sinTenant(env);
  try {
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db
        .select({
          id: mensajeriaAudiencias.id,
          nombre: mensajeriaAudiencias.nombre,
          regla: mensajeriaAudiencias.regla,
          estado: mensajeriaAudiencias.estado,
          total_contactos: mensajeriaAudiencias.totalContactos,
          created_at: mensajeriaAudiencias.createdAt,
        })
        .from(mensajeriaAudiencias)
        .where(eq(mensajeriaAudiencias.tenantId, token.tenantId))
        .orderBy(desc(mensajeriaAudiencias.createdAt))
        .limit(100),
    );
    return read(env, { ok: true, audiencias: filas });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function crearAudiencia(env: Env, db: Database, request: Request, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return sinTenant(env);
  const cuerpo = await jsonBody(request, 4_096);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  const nombre = texto(cuerpo.valor.nombre, 120);
  const regla = cuerpo.valor.regla;
  if (!nombre) return readError(env, "nombre_invalido", 400);
  if (!reglaValida(regla)) return readError(env, "regla_invalida", 400);

  try {
    const filas = await conTenant<Array<{ id: string; estado: string }>>(
      db,
      token.tenantId,
      db
        .insert(mensajeriaAudiencias)
        .values({ tenantId: token.tenantId, nombre, regla, estado: "borrador", totalContactos: 0 })
        .returning({ id: mensajeriaAudiencias.id, estado: mensajeriaAudiencias.estado }),
    );
    return read(env, { ok: true, audiencia: filas[0] ?? null, materializada: false });
  } catch (error) {
    if (codigoDb(error) === "23505") return readError(env, "audiencia_duplicada", 409);
    return readError(env, "base_inaccesible", 503);
  }
}

export type AudienciaResuelta = {
  audiencia: { id: string; nombre: string; estado: string; regla: ReglaAudiencia };
  contactos: Array<{ id: string; nombre: string; telefono: string | null }>;
};

export type ResultadoAudiencia =
  | { ok: true; valor: AudienciaResuelta }
  | { ok: false; respuesta: Response };

// La vista previa y el preflight de WhatsApp comparten la misma resolución: una sola regla, una
// sola lectura con RLS, ninguna materialización de filas. Así no pueden divergir.
export async function resolverAudiencia(
  env: Env,
  db: Database,
  idCrudo: string,
  token: TokenRecord,
): Promise<ResultadoAudiencia> {
  if (!token.tenantId) return { ok: false, respuesta: sinTenant(env) };
  const id = uuid(idCrudo);
  if (!id) return { ok: false, respuesta: readError(env, "parametros_invalidos", 400) };
  try {
    const audiencias = await conTenant<Array<{ id: string; nombre: string; estado: string; regla: unknown }>>(
      db,
      token.tenantId,
      db
        .select({
          id: mensajeriaAudiencias.id,
          nombre: mensajeriaAudiencias.nombre,
          estado: mensajeriaAudiencias.estado,
          regla: mensajeriaAudiencias.regla,
        })
        .from(mensajeriaAudiencias)
        .where(and(eq(mensajeriaAudiencias.id, id), eq(mensajeriaAudiencias.tenantId, token.tenantId)))
        .limit(1),
    );
    const audiencia = audiencias[0];
    if (!audiencia) return { ok: false, respuesta: readError(env, "audiencia_inexistente", 404) };
    if (!reglaValida(audiencia.regla)) return { ok: false, respuesta: readError(env, "regla_invalida", 400) };
    const regla = audiencia.regla;

    const contactosFilas = await conTenant<Array<{ id: string; nombre: string; telefono: string | null }>>(
      db,
      token.tenantId,
      db
        .select({ id: contactos.id, nombre: contactos.nombre, telefono: contactos.telefono })
        .from(contactos)
        .where(eq(contactos.tenantId, token.tenantId))
        .orderBy(contactos.nombre)
        .limit(5_000),
    );

    let consentidos: Set<string> | null = null;
    if (regla.con_consentimiento) {
      const canal = regla.canal ?? "whatsapp";
      const filas = await conTenant<Array<{ contacto_id: string }>>(
        db,
        token.tenantId,
        db
          .select({ contacto_id: contactoConsentimientos.contactoId })
          .from(contactoConsentimientos)
          .where(
            and(
              eq(contactoConsentimientos.tenantId, token.tenantId),
              eq(contactoConsentimientos.canal, canal),
              eq(contactoConsentimientos.estado, "opt_in"),
              isNull(contactoConsentimientos.revokedAt),
            ),
          )
          .limit(5_000),
      );
      consentidos = new Set(filas.map((f) => f.contacto_id));
    }

    let enEtapas: Set<string> | null = null;
    if (regla.etapas && regla.etapas.length > 0) {
      const filas = await conTenant<Array<{ contacto_id: string | null }>>(
        db,
        token.tenantId,
        db
          .select({ contacto_id: negocios.contactoId })
          .from(negocios)
          .where(and(eq(negocios.tenantId, token.tenantId), inArray(negocios.etapa, regla.etapas)))
          .limit(5_000),
      );
      enEtapas = new Set(filas.map((f) => f.contacto_id).filter((v): v is string => v !== null));
    }

    const coincidentes = contactosFilas.filter((c) => {
      if (regla.con_telefono && !c.telefono) return false;
      if (consentidos && !consentidos.has(c.id)) return false;
      if (enEtapas && !enEtapas.has(c.id)) return false;
      return true;
    });

    return {
      ok: true,
      valor: {
        audiencia: {
          id: audiencia.id,
          nombre: audiencia.nombre,
          estado: audiencia.estado,
          regla,
        },
        contactos: coincidentes,
      },
    };
  } catch {
    return { ok: false, respuesta: readError(env, "base_inaccesible", 503) };
  }
}

export async function vistaPreviaAudiencia(
  env: Env,
  db: Database,
  idCrudo: string,
  token: TokenRecord,
): Promise<Response> {
  const resultado = await resolverAudiencia(env, db, idCrudo, token);
  if (!resultado.ok) return resultado.respuesta;
  const { audiencia, contactos } = resultado.valor;
  return read(env, {
    ok: true,
    audiencia: { id: audiencia.id, nombre: audiencia.nombre, estado: audiencia.estado },
    vista_previa: {
      total: contactos.length,
      muestra: contactos.slice(0, 20).map((c) => ({ contacto_id: c.id, nombre: c.nombre })),
    },
  });
}

// ---------------------------------------------------------------------------
// Campañas en borrador. Ninguna de estas rutas crea envíos ni activa gasto.
// ---------------------------------------------------------------------------

export async function listarCampanas(env: Env, db: Database, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return sinTenant(env);
  try {
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db
        .select({
          id: mensajeriaCampanas.id,
          canal: mensajeriaCampanas.canal,
          nombre: mensajeriaCampanas.nombre,
          audiencia_id: mensajeriaCampanas.audienciaId,
          plantilla_id: mensajeriaCampanas.plantillaId,
          estado: mensajeriaCampanas.estado,
          created_at: mensajeriaCampanas.createdAt,
        })
        .from(mensajeriaCampanas)
        .where(eq(mensajeriaCampanas.tenantId, token.tenantId))
        .orderBy(desc(mensajeriaCampanas.createdAt))
        .limit(100),
    );
    return read(env, { ok: true, campanas: filas, envios_habilitados: false });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function crearCampana(env: Env, db: Database, request: Request, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return sinTenant(env);
  const cuerpo = await jsonBody(request, 4_096);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  const valor = cuerpo.valor;
  const canal = valor.canal;
  const nombre = texto(valor.nombre, 120);
  const audienciaId = valor.audiencia_id === undefined ? null : uuid(valor.audiencia_id);
  const plantillaId = valor.plantilla_id === undefined ? null : uuid(valor.plantilla_id);
  if (!esCanal(canal)) return readError(env, "canal_invalido", 400);
  if (!nombre) return readError(env, "nombre_invalido", 400);
  if (valor.audiencia_id !== undefined && !audienciaId) return readError(env, "audiencia_invalida", 400);
  if (valor.plantilla_id !== undefined && !plantillaId) return readError(env, "plantilla_invalida", 400);

  try {
    if (plantillaId) {
      const plantillas = await conTenant<Array<{ estado: string }>>(
        db,
        token.tenantId,
        db
          .select({ estado: mensajeriaPlantillas.estado })
          .from(mensajeriaPlantillas)
          .where(and(eq(mensajeriaPlantillas.id, plantillaId), eq(mensajeriaPlantillas.tenantId, token.tenantId)))
          .limit(1),
      );
      const plantilla = plantillas[0];
      if (!plantilla) return readError(env, "plantilla_inexistente", 400);
      if (plantilla.estado !== "aprobada") return readError(env, "plantilla_no_aprobada", 400);
    }
    if (audienciaId) {
      const audiencias = await conTenant<Array<{ id: string }>>(
        db,
        token.tenantId,
        db
          .select({ id: mensajeriaAudiencias.id })
          .from(mensajeriaAudiencias)
          .where(and(eq(mensajeriaAudiencias.id, audienciaId), eq(mensajeriaAudiencias.tenantId, token.tenantId)))
          .limit(1),
      );
      if (!audiencias[0]) return readError(env, "audiencia_inexistente", 400);
    }

    const filas = await conTenant<Array<{ id: string; estado: string }>>(
      db,
      token.tenantId,
      db
        .insert(mensajeriaCampanas)
        .values({
          tenantId: token.tenantId,
          canal,
          nombre,
          audienciaId,
          plantillaId,
          estado: "borrador",
          creadoPor: token.userId ?? null,
        })
        .returning({ id: mensajeriaCampanas.id, estado: mensajeriaCampanas.estado }),
    );
    return read(env, {
      ok: true,
      campana: filas[0] ?? null,
      envios_habilitados: false,
    });
  } catch (error) {
    if (codigoDb(error) === "23505") return readError(env, "campana_duplicada", 409);
    return readError(env, "base_inaccesible", 503);
  }
}

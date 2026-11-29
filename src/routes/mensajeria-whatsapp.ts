import { and, eq, isNull } from "drizzle-orm";
import {
  contactoConsentimientos,
  mensajeriaCampanas,
  mensajeriaCanales,
  mensajeriaPlantillas,
} from "../db/schema";
import { componentesValidos, esCanal, resolverAudiencia, texto, uuid } from "./mensajeria";
import { codigoDb, type Database } from "../lib/db";
import type { Env } from "../lib/env";
import type { TokenRecord } from "../lib/auth";
import { jsonBody, read, readError } from "../lib/http";
import { conTenant } from "../lib/tenancy";

// Fase 2 del canal de WhatsApp: registrar la referencia pública de la cuenta y validar, sin enviar,
// que una campaña podría pasar las compuertas. No hay token de API, no hay envíos y no se activa gasto.
export const SECRETO_EN_CLAVE = /token|secret|clave|password|app_secret|phone_number_id/i;
const CANAL = "whatsapp" as const;

function sinTenant<T extends Env>(env: T) {
  return readError(env, "tenant_requerido", 403);
}

export async function listarCanales(env: Env, db: Database, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return sinTenant(env);
  try {
    const filas = await conTenant<Array<Record<string, unknown>>>(
      db,
      token.tenantId,
      db
        .select({
          id: mensajeriaCanales.id,
          canal: mensajeriaCanales.canal,
          cuenta_ref: mensajeriaCanales.cuentaRef,
          estado: mensajeriaCanales.estado,
          created_at: mensajeriaCanales.createdAt,
        })
        .from(mensajeriaCanales)
        .where(eq(mensajeriaCanales.tenantId, token.tenantId))
        .orderBy(mensajeriaCanales.createdAt)
        .limit(100),
    );
    return read(env, { ok: true, canales: filas, secretos_en_crm: false });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

export async function registrarCanal(
  env: Env,
  db: Database,
  request: Request,
  token: TokenRecord,
): Promise<Response> {
  if (!token.tenantId) return sinTenant(env);
  const cuerpo = await jsonBody(request, 4_096);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  const valor = cuerpo.valor;
  // La cuenta se identifica por una referencia pública. Cualquier campo con pinta de secreto se
  // rechaza antes de tocar la base: el CRM no guarda credenciales de Meta.
  if (Object.keys(valor).some((clave) => SECRETO_EN_CLAVE.test(clave))) {
    return readError(env, "secreto_no_aceptado", 400);
  }
  if (!esCanal(valor.canal)) return readError(env, "canal_invalido", 400);
  const cuentaRef = texto(valor.cuenta_ref, 160);
  if (!cuentaRef) return readError(env, "cuenta_ref_invalida", 400);
  // Activar un canal sin credenciales cargadas sería un falso verde.
  if (valor.estado !== undefined && valor.estado !== "inactivo") {
    return readError(env, "estado_no_permitido", 400);
  }

  try {
    const filas = await conTenant<Array<{ id: string; canal: string; cuenta_ref: string; estado: string }>>(
      db,
      token.tenantId,
      db
        .insert(mensajeriaCanales)
        .values({
          tenantId: token.tenantId,
          canal: valor.canal,
          cuentaRef,
          estado: "inactivo",
        })
        .returning({
          id: mensajeriaCanales.id,
          canal: mensajeriaCanales.canal,
          cuenta_ref: mensajeriaCanales.cuentaRef,
          estado: mensajeriaCanales.estado,
        }),
    );
    return read(env, {
      ok: true,
      canal: filas[0] ?? null,
      activo: false,
      secretos_en_crm: false,
    });
  } catch (error) {
    if (codigoDb(error) === "23505") return readError(env, "canal_duplicado", 409);
    return readError(env, "base_inaccesible", 503);
  }
}

// Preflight de solo lectura: comprueba las compuertas que el disparador exigirá en Fase 3. No crea
// `mensajeria_envios`, no llama a Meta y no devuelve cuerpos de mensaje ni datos de contacto.
export async function preflightWhatsapp(
  env: Env,
  db: Database,
  request: Request,
  token: TokenRecord,
): Promise<Response> {
  if (!token.tenantId) return sinTenant(env);
  const cuerpo = await jsonBody(request, 4_096);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  const valor = cuerpo.valor;
  const campanaId = uuid(valor.campana_id);
  if (!campanaId) return readError(env, "campana_invalida", 400);

  try {
    const campanas = await conTenant<
      Array<{ canal: string; plantilla_id: string | null; audiencia_id: string | null }>
    >(
      db,
      token.tenantId,
      db
        .select({
          canal: mensajeriaCampanas.canal,
          plantilla_id: mensajeriaCampanas.plantillaId,
          audiencia_id: mensajeriaCampanas.audienciaId,
        })
        .from(mensajeriaCampanas)
        .where(and(eq(mensajeriaCampanas.id, campanaId), eq(mensajeriaCampanas.tenantId, token.tenantId)))
        .limit(1),
    );
    const campana = campanas[0];
    if (!campana) return readError(env, "campana_inexistente", 404);
    if (campana.canal !== CANAL) return readError(env, "canal_incorrecto", 400);

    const plantillaId = valor.plantilla_id === undefined ? campana.plantilla_id : uuid(valor.plantilla_id);
    if (!plantillaId) return readError(env, "plantilla_requerida", 400);
    const plantillas = await conTenant<
      Array<{ estado: string; canal: string; componentes: unknown }>
    >(
      db,
      token.tenantId,
      db
        .select({
          estado: mensajeriaPlantillas.estado,
          canal: mensajeriaPlantillas.canal,
          componentes: mensajeriaPlantillas.componentes,
        })
        .from(mensajeriaPlantillas)
        .where(and(eq(mensajeriaPlantillas.id, plantillaId), eq(mensajeriaPlantillas.tenantId, token.tenantId)))
        .limit(1),
    );
    const plantilla = plantillas[0];
    if (!plantilla) return readError(env, "plantilla_inexistente", 400);
    if (plantilla.canal !== CANAL) return readError(env, "canal_incorrecto", 400);
    if (plantilla.estado !== "aprobada") return readError(env, "plantilla_no_aprobada", 400);
    if (!componentesValidos(plantilla.componentes)) return readError(env, "variables_no_permitidas", 400);

    const audienciaId = valor.audiencia_id === undefined ? campana.audiencia_id : uuid(valor.audiencia_id);
    if (!audienciaId) return readError(env, "audiencia_requerida", 400);
    const audiencia = await resolverAudiencia(env, db, audienciaId, token);
    if (!audiencia.ok) return audiencia.respuesta;

    const canales = await conTenant<Array<{ estado: string }>>(
      db,
      token.tenantId,
      db
        .select({ estado: mensajeriaCanales.estado })
        .from(mensajeriaCanales)
        .where(and(eq(mensajeriaCanales.tenantId, token.tenantId), eq(mensajeriaCanales.canal, CANAL)))
        .limit(1),
    );

    const optIn = await conTenant<Array<{ contacto_id: string }>>(
      db,
      token.tenantId,
      db
        .select({ contacto_id: contactoConsentimientos.contactoId })
        .from(contactoConsentimientos)
        .where(
          and(
            eq(contactoConsentimientos.tenantId, token.tenantId),
            eq(contactoConsentimientos.canal, CANAL),
            eq(contactoConsentimientos.estado, "opt_in"),
            isNull(contactoConsentimientos.revokedAt),
          ),
        )
        .limit(5_000),
    );
    const optOut = await conTenant<Array<{ contacto_id: string }>>(
      db,
      token.tenantId,
      db
        .select({ contacto_id: contactoConsentimientos.contactoId })
        .from(contactoConsentimientos)
        .where(
          and(
            eq(contactoConsentimientos.tenantId, token.tenantId),
            eq(contactoConsentimientos.canal, CANAL),
            eq(contactoConsentimientos.estado, "opt_out"),
            isNull(contactoConsentimientos.revokedAt),
          ),
        )
        .limit(5_000),
    );

    const consentidos = new Set(optIn.map((f) => f.contacto_id));
    const excluidos = new Set(optOut.map((f) => f.contacto_id));
    let destinatarios = 0;
    let sinConsentimiento = 0;
    let sinTelefono = 0;
    for (const contacto of audiencia.valor.contactos) {
      if (excluidos.has(contacto.id)) continue;
      if (!consentidos.has(contacto.id)) {
        sinConsentimiento += 1;
        continue;
      }
      if (!contacto.telefono) {
        sinTelefono += 1;
        continue;
      }
      destinatarios += 1;
    }

    return read(env, {
      ok: true,
      preflight: {
        campana_id: campanaId,
        canal: CANAL,
        plantilla_aprobada: true,
        destinatarios,
        excluidos: {
          opt_out: excluidos.size,
          sin_consentimiento: sinConsentimiento,
          sin_telefono: sinTelefono,
        },
        estado_canal: canales[0]?.estado ?? "inexistente",
        envios_habilitados: false,
        fase3_requerida: true,
        motivo: "fase_2_sin_envio",
      },
      compuertas: {
        plantilla_aprobada: true,
        consentimiento: sinConsentimiento === 0,
        canal_activo: canales[0]?.estado === "activo",
      },
    });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

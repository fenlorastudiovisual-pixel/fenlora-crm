import { and, eq, isNull } from "drizzle-orm";
import {
  contactoConsentimientos,
  mensajeriaCampanas,
  mensajeriaCanales,
  mensajeriaPlantillas,
} from "../db/schema";
import { componentesValidos, resolverAudiencia, uuid } from "./mensajeria";
import { SECRETO_EN_CLAVE } from "./mensajeria-whatsapp";
import type { Database } from "../lib/db";
import type { Env } from "../lib/env";
import type { TokenRecord } from "../lib/auth";
import { jsonBody, read, readError } from "../lib/http";
import { conTenant } from "../lib/tenancy";

// Fase 2 del canal de Meta Ads: validar que un remarketing podría pasar las compuertas. No hay
// token de API, no hay gasto, no se crean audiencias en Meta y no se envía mensaje alguno.
const CANAL = "meta_ads" as const;

function sinTenant<T extends Env>(env: T) {
  return readError(env, "tenant_requerido", 403);
}

// Preflight de solo lectura. El registro de la cuenta se hace en `/api/v1/mensajeria/canales`, que
// comparte la regla de secretos y fuerza el canal a inactivo. Aquí solo se cuentan compuertas.
export async function preflightMetaAds(
  env: Env,
  db: Database,
  request: Request,
  token: TokenRecord,
): Promise<Response> {
  if (!token.tenantId) return sinTenant(env);
  const cuerpo = await jsonBody(request, 4_096);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  const valor = cuerpo.valor;
  if (Object.keys(valor).some((clave) => SECRETO_EN_CLAVE.test(clave))) {
    return readError(env, "secreto_no_aceptado", 400);
  }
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

    // La plantilla es opcional en remarketing: si la campaña la declara, debe estar aprobada y usar
    // únicamente las dos variables permitidas.
    const plantillaId = valor.plantilla_id === undefined ? campana.plantilla_id : uuid(valor.plantilla_id);
    if (valor.plantilla_id !== undefined && !plantillaId) return readError(env, "plantilla_requerida", 400);
    if (plantillaId) {
      const plantillas = await conTenant<Array<{ estado: string; canal: string; componentes: unknown }>>(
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
    }

    const audienciaId = valor.audiencia_id === undefined ? campana.audiencia_id : uuid(valor.audiencia_id);
    if (!audienciaId) return readError(env, "audiencia_requerida", 400);
    const audiencia = await resolverAudiencia(env, db, audienciaId, token);
    if (!audiencia.ok) return audiencia.respuesta;
    if (audiencia.valor.audiencia.regla.canal && audiencia.valor.audiencia.regla.canal !== CANAL) {
      return readError(env, "canal_incorrecto", 400);
    }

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
        plantilla_aprobada: plantillaId !== null,
        destinatarios,
        excluidos: {
          opt_out: excluidos.size,
          sin_consentimiento: sinConsentimiento,
          sin_telefono: sinTelefono,
        },
        estado_canal: canales[0]?.estado ?? "inexistente",
        envios_habilitados: false,
        gasto_habilitado: false,
        fase3_requerida: true,
        motivo: "fase_2_sin_gasto",
      },
      compuertas: {
        plantilla_aprobada: plantillaId === null ? null : true,
        consentimiento: sinConsentimiento === 0,
        canal_activo: canales[0]?.estado === "activo",
      },
    });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

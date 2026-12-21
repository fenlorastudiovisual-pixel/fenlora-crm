import { count, desc, eq } from "drizzle-orm";
import { mensajeriaEnvios } from "../db/schema";
import type { Database } from "../lib/db";
import type { Env } from "../lib/env";
import type { TokenRecord } from "../lib/auth";
import { read, readError } from "../lib/http";
import { conTenant } from "../lib/tenancy";

// Módulo separado a propósito: el registro de envíos solo se LEE para el panel. Los adaptadores
// de mensajería (mensajeria.ts, mensajeria-whatsapp.ts, mensajeria-meta-ads.ts) siguen sin tocar
// esta tabla. Aquí no hay inserción, actualización ni envío alguno.
export async function listarEnvios(env: Env, db: Database, token: TokenRecord): Promise<Response> {
  if (!token.tenantId) return readError(env, "tenant_requerido", 403);
  try {
    const [filas, porEstado] = await Promise.all([
      conTenant<Array<Record<string, unknown>>>(
        db,
        token.tenantId,
        db
          .select({
            id: mensajeriaEnvios.id,
            campana_id: mensajeriaEnvios.campanaId,
            contacto_id: mensajeriaEnvios.contactoId,
            estado: mensajeriaEnvios.estado,
            intentos: mensajeriaEnvios.intentos,
            error_codigo: mensajeriaEnvios.errorCodigo,
            created_at: mensajeriaEnvios.createdAt,
            enviado_at: mensajeriaEnvios.enviadoAt,
          })
          .from(mensajeriaEnvios)
          .where(eq(mensajeriaEnvios.tenantId, token.tenantId))
          .orderBy(desc(mensajeriaEnvios.createdAt))
          .limit(200),
      ),
      conTenant<Array<{ estado: string; total: number }>>(
        db,
        token.tenantId,
        db
          .select({ estado: mensajeriaEnvios.estado, total: count() })
          .from(mensajeriaEnvios)
          .where(eq(mensajeriaEnvios.tenantId, token.tenantId))
          .groupBy(mensajeriaEnvios.estado),
      ),
    ]);
    return read(env, {
      ok: true,
      envios: filas,
      por_estado: porEstado.map((f) => ({ estado: f.estado, total: Number(f.total) })),
      envios_habilitados: false,
    });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

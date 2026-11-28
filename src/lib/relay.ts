import { and, eq, sql } from "drizzle-orm";
import { webhookDeliveries, webhookEndpoints } from "../db/schema";
import type { Database } from "./db";
import type { Env } from "./env";
import type { Envelope, TipoEvento } from "./events";
import { flagActivo } from "./flags";
import { conTenant } from "./tenancy";
import { firmar, secretosFirma } from "./webhooks";

export const LEASE_SEGUNDOS = 120;
export const MAX_INTENTOS = 10;
export const BACKOFF_MAX_SEGUNDOS = 86_400;
export const TIMEOUT_ENTREGA_MS = 5_000;

export function backoffSegundos(intentos: number): number {
  const n = Math.max(0, Math.floor(intentos));
  return Math.min(BACKOFF_MAX_SEGUNDOS, Math.max(1, 2 ** n));
}

export function debeIrDLQ(intentos: number): boolean {
  return intentos >= MAX_INTENTOS;
}

export type EventoReclamado = {
  id: string;
  tenant_id: string;
  tipo: TipoEvento;
  payload: Envelope;
  event_id: string;
  event_version: number;
  schema_url: string | null;
  occurred_at: string | null;
  trace_id: string | null;
  causation_id: string | null;
  correlation_id: string | null;
  attempts: number;
  dedupe_key: string;
};

export type ResumenRelay = {
  procesados: number;
  entregados: number;
  reintentos: number;
  dlq: number;
  razon?: "desactivado" | "sin_secreto";
};

export async function reclamar(db: Database, limite: number, ahora: Date): Promise<EventoReclamado[]> {
  const filas = await db.execute<{ resultado: EventoReclamado[] }>(
    sql`select crm_outbox_claim(${limite}::integer, ${ahora}::timestamptz) as resultado`,
  );
  return filas.rows[0]?.resultado ?? [];
}

export async function finalizar(
  db: Database,
  id: string,
  resultado: "ok" | "reintentando" | "dlq",
  error: string | null,
  intentos: number,
  siguiente: Date | null,
  ahora: Date,
): Promise<boolean> {
  const filas = await db.execute<{ resultado: boolean }>(
    sql`select crm_outbox_finish(
      ${id}::uuid, ${resultado}::text, ${error}::text, ${intentos}::integer,
      ${siguiente}::timestamptz, ${ahora}::timestamptz
    ) as resultado`,
  );
  return filas.rows[0]?.resultado === true;
}

export async function liberal(db: Database, ahora: Date): Promise<number> {
  const filas = await db.execute<{ resultado: number }>(
    sql`select crm_outbox_liberal(${ahora}::timestamptz) as resultado`,
  );
  return Number(filas.rows[0]?.resultado ?? 0);
}

export type MetricasOutbox = {
  por_estado: Record<string, number>;
  dlq_depth: number;
  pendientes: number;
  en_proceso: number;
};

export async function metricas(db: Database): Promise<MetricasOutbox | null> {
  const filas = await db.execute<{ resultado: MetricasOutbox }>(
    sql`select crm_outbox_metrics() as resultado`,
  );
  return filas.rows[0]?.resultado ?? null;
}

async function registrarEntrega(
  db: Database,
  tenantId: string,
  endpointId: string,
  eventId: string,
  status: "ok" | "reintentando" | "dlq",
  responseCode: number | null,
  kid: string,
): Promise<void> {
  await conTenant(
    db,
    tenantId,
    db.insert(webhookDeliveries).values({
      tenantId,
      endpointId,
      eventId,
      status,
      responseCode,
      signatureKid: kid,
    }),
  );
}

// Procesa un lote. El relay está apagado por defecto: nadie publica nada hasta que el dueño
// activa `FEATURE_OUTBOX_RELAY=on` y existe un secreto de firma en `wrangler secret`.
export async function procesarLote(env: Env, db: Database, limite = 10): Promise<ResumenRelay> {
  const resumen: ResumenRelay = { procesados: 0, entregados: 0, reintentos: 0, dlq: 0 };
  if (!flagActivo(env, "outbox_relay")) return { ...resumen, razon: "desactivado" };
  if (secretosFirma(env).length === 0) return { ...resumen, razon: "sin_secreto" };

  const ahora = new Date();
  await liberal(db, ahora);
  const eventos = await reclamar(db, Math.min(Math.max(limite, 1), 100), ahora);

  for (const evento of eventos) {
    const endpoints = await conTenant<Array<{ id: string; url: string; event_types: string[] }>>(
      db,
      evento.tenant_id,
      db
        .select({ id: webhookEndpoints.id, url: webhookEndpoints.url, event_types: webhookEndpoints.eventTypes })
        .from(webhookEndpoints)
        .where(and(eq(webhookEndpoints.tenantId, evento.tenant_id), eq(webhookEndpoints.activo, true))),
    );
    const aplicables = endpoints.filter((e) => e.event_types.includes(evento.tipo));
    const cuerpo = JSON.stringify(evento.payload);
    const timestamp = String(Math.floor(ahora.getTime() / 1000));
    const firma = await firmar(env, cuerpo, timestamp);

    let fallos = 0;
    for (const endpoint of aplicables) {
      if (!firma) {
        fallos += 1;
        continue;
      }
      try {
        const respuesta = await fetch(endpoint.url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-fenlora-signature": `v1=${firma.firma}`,
            "x-fenlora-timestamp": timestamp,
            "x-fenlora-kid": firma.kid,
            "x-fenlora-event-id": evento.event_id,
          },
          body: cuerpo,
          signal: AbortSignal.timeout(TIMEOUT_ENTREGA_MS),
        });
        await registrarEntrega(
          db, evento.tenant_id, endpoint.id, evento.event_id,
          respuesta.ok ? "ok" : "reintentando", respuesta.status, firma.kid,
        ).catch(() => undefined);
        if (respuesta.ok) resumen.entregados += 1;
        else fallos += 1;
      } catch {
        await registrarEntrega(
          db, evento.tenant_id, endpoint.id, evento.event_id,
          "reintentando", null, firma.kid,
        ).catch(() => undefined);
        fallos += 1;
      }
    }

    const intentos = evento.attempts + 1;
    if (fallos === 0) {
      await finalizar(db, evento.id, "ok", null, evento.attempts, null, ahora);
    } else if (debeIrDLQ(intentos)) {
      await finalizar(db, evento.id, "dlq", `entregas_fallidas:${fallos}`, intentos, null, ahora);
      resumen.dlq += 1;
    } else {
      const siguiente = new Date(ahora.getTime() + backoffSegundos(intentos) * 1000);
      await finalizar(db, evento.id, "reintentando", `entregas_fallidas:${fallos}`, intentos, siguiente, ahora);
      resumen.reintentos += 1;
    }
    resumen.procesados += 1;
  }
  return resumen;
}

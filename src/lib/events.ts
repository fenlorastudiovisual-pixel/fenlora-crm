import { sql } from "drizzle-orm";
import { eventosOutbox } from "../db/schema";
import type { Database } from "./db";
import { conTenant } from "./tenancy";

export const EVENTOS = [
  "lead.created",
  "lead.qualified",
  "deal.won",
  "deal.lost",
  "contact.updated",
  "quote.sent",
  "quote.accepted",
  "campaign.completed",
  "ticket.resolved",
  "demo.created",
  "demo.opened",
  "demo.engaged",
  "demo.expired",
  "alert.raised",
  // Integración ERP → CRM (INTEGRACION-ERP-CRM.md). El ERP los emite; el CRM los recibe por
  // POST /api/v1/webhooks/inbound con firma HMAC.
  "invoice.issued",
  "order.delivered",
  "payment.received",
] as const;
export type TipoEvento = (typeof EVENTOS)[number];

export const EVENT_VERSION = 1;
export const SCHEMA_BASE = "/schemas/events";

export function esEvento(valor: unknown): valor is TipoEvento {
  return typeof valor === "string" && (EVENTOS as readonly string[]).includes(valor);
}

export function schemaUrl(tipo: TipoEvento, version = EVENT_VERSION): string {
  return `${SCHEMA_BASE}/v${version}/${tipo}.json`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function uuidValido(valor: string | null): string | null {
  return valor && UUID.test(valor) ? valor : null;
}

// Serialización canónica: el mismo payload con distinto orden de llaves da la misma llave.
export function canonico(valor: unknown): string {
  if (valor === null || typeof valor !== "object") return JSON.stringify(valor) ?? "null";
  if (Array.isArray(valor)) return `[${valor.map(canonico).join(",")}]`;
  const obj = valor as Record<string, unknown>;
  const pares = Object.keys(obj)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonico(obj[k])}`);
  return `{${pares.join(",")}}`;
}

async function sha256(texto: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// La llave incluye tenant y versión: el mismo payload en dos negocios, o en dos versiones del
// esquema, son eventos distintos. La canonización evita que el orden de llaves cambie la llave.
export async function llaveEvento(
  tipo: TipoEvento,
  payload: unknown,
  tenantId: string,
  version = EVENT_VERSION,
): Promise<string> {
  return sha256(`${tenantId}:${version}:${tipo}:${canonico(payload)}`);
}

export type Envelope = {
  event_id: string;
  event_version: number;
  tenant_id: string;
  type: TipoEvento;
  occurred_at: string;
  schema_url: string;
  data: unknown;
  trace_id: string | null;
  causation_id: string | null;
  correlation_id: string | null;
};

export function construirEnvelope(opciones: {
  tenantId: string;
  tipo: TipoEvento;
  payload: unknown;
  eventId?: string;
  occurredAt?: string;
  traceId?: string | null;
  causationId?: string | null;
  correlationId?: string | null;
  version?: number;
}): Envelope {
  const version = opciones.version ?? EVENT_VERSION;
  return {
    event_id: opciones.eventId ?? crypto.randomUUID(),
    event_version: version,
    tenant_id: opciones.tenantId,
    type: opciones.tipo,
    occurred_at: opciones.occurredAt ?? new Date().toISOString(),
    schema_url: schemaUrl(opciones.tipo, version),
    data: opciones.payload,
    trace_id: opciones.traceId ?? null,
    causation_id: opciones.causationId ?? null,
    correlation_id: opciones.correlationId ?? null,
  };
}

// INSERT y decisión de duplicado ocurren en la misma función: un event_id repetido no ejecuta dos
// veces el efecto, aunque llegue por dos réplicas del Worker a la vez.
export async function registrarRecibido(
  db: Database,
  tenantId: string,
  eventId: string,
  tipo: TipoEvento,
  traceId: string | null,
): Promise<boolean> {
  const filas = await db.execute<{ resultado: boolean }>(
    sql`select crm_recibido(${tenantId}::uuid, ${eventId}::uuid, ${tipo}::text, ${traceId}::text) as resultado`,
  );
  return filas.rows[0]?.resultado === true;
}

export type Recepcion = {
  nuevo: boolean;
  publicado: boolean;
  outbox_id: string | null;
};

// Un solo viaje a la base: marcar el evento como recibido y publicarlo en la outbox ocurre dentro de
// `crm_recibir_evento`. Si algo falla, no queda un evento recibido sin publicar.
export async function recibirYPublicar(
  db: Database,
  tenantId: string,
  eventId: string,
  tipo: TipoEvento,
  payload: unknown,
  traceId: string | null,
): Promise<Recepcion> {
  if (!esEvento(tipo)) throw new Error("evento_desconocido");
  const envelope = construirEnvelope({ tenantId, tipo, payload, eventId, traceId });
  const dedupeKey = await llaveEvento(tipo, { event_id: eventId, payload }, tenantId, envelope.event_version);
  const filas = await db.execute<{ resultado: Recepcion }>(
    sql`select crm_recibir_evento(
      ${tenantId}::uuid, ${eventId}::uuid, ${tipo}::text, ${JSON.stringify(payload)}::jsonb,
      ${traceId}::text, ${envelope.schema_url}::text, ${envelope.occurred_at}::timestamptz,
      ${envelope.causation_id}::uuid, ${envelope.correlation_id}::text, ${dedupeKey}::text
    ) as resultado`,
  );
  return filas.rows[0]?.resultado ?? { nuevo: false, publicado: false, outbox_id: null };
}

export type Publicacion =
  | { publicado: true; id: string; eventId: string; tipo: TipoEvento; dedupeKey: string; eventVersion: number }
  | { publicado: false; tipo: TipoEvento; dedupeKey: string; eventVersion: number; razon: "duplicado" };

export async function publicar(
  db: Database,
  tenantId: string,
  tipo: TipoEvento,
  payload: unknown,
  traceId?: string | null,
): Promise<Publicacion> {
  if (!esEvento(tipo)) throw new Error("evento_desconocido");
  const envelope = construirEnvelope({ tenantId, tipo, payload, traceId });
  const dedupeKey = await llaveEvento(tipo, payload, tenantId, envelope.event_version);
  const filas = await conTenant<{ id: string }[]>(
    db,
    tenantId,
    db
      .insert(eventosOutbox)
      .values({
        tenantId,
        tipo,
        payload: envelope,
        traceId: traceId ?? null,
        dedupeKey,
        eventId: envelope.event_id,
        eventVersion: envelope.event_version,
        schemaUrl: envelope.schema_url,
        occurredAt: new Date(envelope.occurred_at),
        causationId: uuidValido(envelope.causation_id),
        correlationId: envelope.correlation_id,
      })
      .onConflictDoNothing()
      .returning({ id: eventosOutbox.id }),
  );
  const fila = filas[0];
  if (!fila) {
    return { publicado: false, tipo, dedupeKey, eventVersion: envelope.event_version, razon: "duplicado" };
  }
  return {
    publicado: true,
    id: fila.id,
    eventId: envelope.event_id,
    tipo,
    dedupeKey,
    eventVersion: envelope.event_version,
  };
}

// Replay: nuevo event_id, el original queda como causal. Nunca se reutiliza el event_id anterior.
export async function republicar(
  db: Database,
  tenantId: string,
  tipo: TipoEvento,
  payload: unknown,
  causationId: string,
  traceId?: string | null,
): Promise<Publicacion> {
  if (!esEvento(tipo)) throw new Error("evento_desconocido");
  const envelope = construirEnvelope({
    tenantId,
    tipo,
    payload,
    traceId,
    causationId,
    correlationId: causationId,
  });
  const dedupeKey = await llaveEvento(tipo, { payload, replay_de: causationId }, tenantId);
  const filas = await conTenant<{ id: string }[]>(
    db,
    tenantId,
    db
      .insert(eventosOutbox)
      .values({
        tenantId,
        tipo,
        payload: envelope,
        traceId: traceId ?? null,
        dedupeKey,
        eventId: envelope.event_id,
        eventVersion: envelope.event_version,
        schemaUrl: envelope.schema_url,
        occurredAt: new Date(envelope.occurred_at),
        causationId: uuidValido(causationId),
        correlationId: envelope.correlation_id,
      })
      .onConflictDoNothing()
      .returning({ id: eventosOutbox.id }),
  );
  const fila = filas[0];
  if (!fila) {
    return { publicado: false, tipo, dedupeKey, eventVersion: envelope.event_version, razon: "duplicado" };
  }
  return {
    publicado: true,
    id: fila.id,
    eventId: envelope.event_id,
    tipo,
    dedupeKey,
    eventVersion: envelope.event_version,
  };
}

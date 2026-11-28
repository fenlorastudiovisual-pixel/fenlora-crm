import { sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { Database } from "./db";

// El driver HTTP de Neon no tiene transacciones interactivas. batch() sí abre una transacción:
// el set_config con `true` vive solo dentro de ese lote y no se filtra a otro request. Sin tenant,
// current_setting devuelve NULL y las políticas RLS no devuelven ninguna fila (fail closed).
export async function conTenant<T>(db: Database, tenantId: string, query: BatchItem<"pg">): Promise<T> {
  const resultados = await db.batch([
    db.execute(sql`select set_config('app.tenant_id', ${tenantId}, true)`),
    query,
  ]);
  return resultados[1] as T;
}

// Varias escrituras que deben compartir el mismo tenant y la misma transaccion (cierre + outbox,
// inscripcion + materializacion). El set_config sigue siendo local al lote.
export async function conTenantVarias<T>(db: Database, tenantId: string, consultas: BatchItem<"pg">[]): Promise<T[]> {
  const resultados = await db.batch([
    db.execute(sql`select set_config('app.tenant_id', ${tenantId}, true)`),
    ...consultas,
  ]);
  return resultados.slice(1) as T[];
}

// Función de plataforma: lee el estado del negocio sin depender de que el llamador conozca RLS.
export async function estadoDelTenant(db: Database, tenantId: string): Promise<string | null> {
  const filas = await db.execute<{ crm_tenant_estado: string | null }>(
    sql`select crm_tenant_estado(${tenantId}::uuid) as crm_tenant_estado`,
  );
  return filas.rows[0]?.crm_tenant_estado ?? null;
}

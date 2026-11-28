import { and, eq, isNull, sql } from "drizzle-orm";
import { apiTokens } from "../db/schema";
import type { Database } from "./db";
import type { TokenRecord } from "./auth";

export async function findActiveToken(db: Database, hash: string): Promise<TokenRecord | null> {
  const rows = await db
    .select({
      id: apiTokens.id,
      name: apiTokens.name,
      kind: apiTokens.kind,
      scopes: apiTokens.scopes,
      tenantId: apiTokens.tenantId,
      userId: apiTokens.userId,
    })
    .from(apiTokens)
    .where(and(eq(apiTokens.tokenHash, hash), isNull(apiTokens.revokedAt)))
    .limit(1);
  const row = rows[0];
  return row ? { ...row, scopes: row.scopes ?? [] } : null;
}

// Antes se hacía un UPDATE directo: el GRANT lo prohíbe y el guard tragaba el error, así que
// last_used_at nunca se actualizaba. La función SECURITY DEFINER tiene firma nominal y search_path
// fijo; el rol del Worker no gana UPDATE sobre api_tokens.
export function touchToken(db: Database, id: string): Promise<unknown> {
  return db.execute(sql`select crm_touch_token(${id}::uuid)`);
}

// La clave se genera en el servidor y se muestra una sola vez. No se guarda en claro: el hash con
// pepper es lo único que vive en api_tokens.
export function tokenCrudo(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  let binario = "";
  for (const b of bytes) binario += String.fromCharCode(b);
  return `crm_${btoa(binario).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}

export type ResultadoRotacion = {
  id: string;
  anterior: string;
  nombre: string;
  tenant_id: string | null;
};

// La revocación del anterior y la inserción del nuevo ocurren dentro de la función: no hay ventana
// en la que ambas credenciales queden activas ni una transacción a medias desde el Worker.
export async function rotarToken(
  db: Database,
  hashActual: string,
  hashNuevo: string,
  nombre: string | null,
  trace: string,
): Promise<ResultadoRotacion | null> {
  const filas = await db.execute<{ resultado: ResultadoRotacion }>(
    sql`select crm_rotate_api_token(${hashActual}::text, ${hashNuevo}::text, ${nombre}::text, ${trace}::text) as resultado`,
  );
  return filas.rows[0]?.resultado ?? null;
}

export type ResultadoRevocacion = { revocado: boolean; id?: string; nombre?: string };

export async function revocarToken(
  db: Database,
  id: string,
  tenantId: string | null,
  currentId: string,
  trace: string,
): Promise<ResultadoRevocacion | null> {
  const filas = await db.execute<{ resultado: ResultadoRevocacion }>(
    sql`select crm_revoke_api_token(${id}::uuid, ${tenantId}::uuid, ${currentId}::uuid, ${trace}::text) as resultado`,
  );
  return filas.rows[0]?.resultado ?? null;
}

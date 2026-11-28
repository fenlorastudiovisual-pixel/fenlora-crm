import { drizzle } from "drizzle-orm/neon-http";
import { neon } from "@neondatabase/serverless";
import { sql, type SQL } from "drizzle-orm";
import type { Env } from "./env";

export type Database = ReturnType<typeof createDatabase>;

export function createDatabase(env: Env) {
  return drizzle(neon(env.DATABASE_URL));
}

export type Latency = { ok: boolean; latency_ms: number; reason?: string };

// Código de error del driver, nunca su mensaje: el mensaje de Neon puede traer la cadena de conexión.
export function codigoDb(error: unknown): string | null {
  const e = error as { code?: string; cause?: { code?: string } };
  return e.code ?? e.cause?.code ?? null;
}

export async function filaPlataforma<T extends Record<string, unknown>>(
  db: Database,
  query: SQL,
): Promise<T | null> {
  const res = await db.execute<T>(query);
  return res.rows[0] ?? null;
}

// El motivo es un codigo, nunca el mensaje del driver: un mensaje de Neon puede traer la cadena
// de conexion y eso no sale por un endpoint publico.
function motivo(error: unknown): string {
  const e = error as { code?: string; cause?: { code?: string; name?: string } };
  const code = e.code ?? e.cause?.code;
  if (code === "28P01") return "credenciales_invalidas";
  if (code === "3D000") return "base_no_existe";
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "base_no_resuelve";
  if (code === "ECONNREFUSED" || code === "ETIMEDOUT") return "base_inaccesible";
  if (e.cause?.name === "TypeError") return "base_inaccesible";
  return "base_inaccesible";
}

export async function measureLatency(db: Database): Promise<Latency> {
  const started = performance.now();
  try {
    await db.execute(sql.raw("select 1"));
    return { ok: true, latency_ms: Math.round(performance.now() - started) };
  } catch (error) {
    return { ok: false, latency_ms: Math.round(performance.now() - started), reason: motivo(error) };
  }
}

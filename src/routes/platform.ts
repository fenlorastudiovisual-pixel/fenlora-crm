import { sql } from "drizzle-orm";
import type { Env } from "../lib/env";
import { codigoDb, filaPlataforma, type Database } from "../lib/db";
import { read, readError } from "../lib/http";

export const PERIODOS = ["today", "month", "7d", "30d", "90d", "all"] as const;

export function periodoDe(url: URL): string | null {
  const valor = url.searchParams.get("period");
  if (!valor) return "month";
  return (PERIODOS as readonly string[]).includes(valor) ? valor : null;
}

async function call<T>(
  env: Env,
  db: Database,
  expression: ReturnType<typeof sql>,
): Promise<{ ok: true; dato: unknown } | { ok: false; response: Response }> {
  try {
    const fila = await filaPlataforma<{ resultado: T }>(db, expression);
    if (!fila) return { ok: false, response: readError(env, "sin_resultado", 503) };
    return { ok: true, dato: fila.resultado };
  } catch (error) {
    // Nunca devolver el mensaje del driver: puede incluir la cadena de conexión.
    const code = codigoDb(error);
    return { ok: false, response: readError(env, code === "22023" ? "parametros_invalidos" : "base_inaccesible", 503) };
  }
}

export async function businesses(env: Env, db: Database): Promise<Response> {
  const res = await call<unknown[]>(env, db, sql`select crm_platform_businesses() as resultado`);
  if (!res.ok) return res.response;
  return read(env, { ok: true, negocios: res.dato });
}

export async function business(env: Env, db: Database, ref: string): Promise<Response> {
  if (!ref || ref.length > 200) return readError(env, "referencia_invalida", 400);
  const res = await call<unknown>(env, db, sql`select crm_platform_business(${ref}::text) as resultado`);
  if (!res.ok) return res.response;
  if (res.dato === null) return readError(env, "negocio_no_encontrado", 404);
  return read(env, { ok: true, negocio: res.dato });
}

export async function metrics(env: Env, db: Database, url: URL): Promise<Response> {
  const periodo = periodoDe(url);
  if (!periodo) return readError(env, "periodo_invalido", 400);
  const res = await call<unknown>(env, db, sql`select crm_platform_metrics(${periodo}::text) as resultado`);
  if (!res.ok) return res.response;
  const negocio = url.searchParams.get("negocio");
  return read(env, {
    ok: true,
    metricas: res.dato,
    ...(negocio
      ? {
          filtro_negocio: {
            solicitado: negocio,
            aplicado: false,
            reason: "sin_fuente: el filtro por negocio se construye en la etapa 10",
          },
        }
      : {}),
  });
}

export async function usage(env: Env, db: Database, url: URL): Promise<Response> {
  const periodo = periodoDe(url);
  if (!periodo) return readError(env, "periodo_invalido", 400);
  const res = await call<unknown>(env, db, sql`select crm_platform_usage(${periodo}::text) as resultado`);
  if (!res.ok) return res.response;
  return read(env, { ok: true, uso: res.dato });
}

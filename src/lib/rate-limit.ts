import { sql } from "drizzle-orm";
import { rateLimits } from "../db/schema";
import type { Database } from "./db";
import { conTenant } from "./tenancy";

export type Ventana = "write_minuto" | "read_minuto";

export type ResultadoLimite = {
  permitido: boolean;
  limite: number;
  restante: number;
  reinicio: number;
  motivo?: string;
};

const MS_MINUTO = 60_000;

// El contador se incrementa con UPSERT atómico en Neon. Nunca se guarda en la memoria del Worker:
// dos réplicas deben contar lo mismo. Si la base falla, se falla cerrado y se dice por qué.
export async function medir(
  db: Database,
  tenantId: string,
  ventana: Ventana,
  limite: number,
): Promise<ResultadoLimite> {
  const ahora = Date.now();
  const inicio = new Date(Math.floor(ahora / MS_MINUTO) * MS_MINUTO);
  const reinicio = Math.max(1, Math.ceil((Math.floor(ahora / MS_MINUTO) + 1) * MS_MINUTO / 1000 - ahora / 1000));

  try {
    const filas = await conTenant<Array<{ cantidad: number }>>(
      db,
      tenantId,
      db
        .insert(rateLimits)
        .values({ tenantId, ventana, inicio, cantidad: 1 })
        .onConflictDoUpdate({
          target: [rateLimits.tenantId, rateLimits.ventana, rateLimits.inicio],
          set: { cantidad: sql`${rateLimits.cantidad} + 1` },
        })
        .returning({ cantidad: rateLimits.cantidad }),
    );
    const cantidad = Number(filas[0]?.cantidad ?? limite + 1);
    return {
      permitido: cantidad <= limite,
      limite,
      restante: Math.max(0, limite - cantidad),
      reinicio,
    };
  } catch {
    return { permitido: false, limite, restante: 0, reinicio, motivo: "base_inaccesible" };
  }
}

export function limiteDe(env: { RATE_LIMIT_WRITES?: string; RATE_LIMIT_READS?: string }, ventana: Ventana): number {
  const crudo = ventana === "write_minuto" ? env.RATE_LIMIT_WRITES : env.RATE_LIMIT_READS;
  const numero = Number(crudo);
  return Number.isInteger(numero) && numero > 0 ? numero : ventana === "write_minuto" ? 60 : 300;
}

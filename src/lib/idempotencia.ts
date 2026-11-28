import { and, eq } from "drizzle-orm";
import { idempotencyKeys } from "../db/schema";
import type { Database } from "./db";
import { conTenant } from "./tenancy";

export type Idempotencia =
  | { estado: "en_proceso"; ganador: boolean }
  | { estado: "completado"; status: number; cuerpo: unknown };

const CLAVE = /^[A-Za-z0-9._:-]{1,200}$/;
const LEASE_MS = 5 * 60_000;

export function claveValida(valor: string | null): valor is string {
  return typeof valor === "string" && CLAVE.test(valor);
}

type Fila = { estado: string; status: number | null; respuesta: unknown; locked_at: Date };

// Reservar y consultar ocurre con app.tenant_id fijado en cada lote. ON CONFLICT DO NOTHING hace que
// la primera petición gane la clave. Si otra está en curso, se devuelve `ganador:false` y la puerta
// HTTP responde 409 con Retry-After: nunca se ejecuta dos veces el mismo efecto.
export async function reservar(
  db: Database,
  tenantId: string,
  clave: string,
  metodo: string,
  ruta: string,
): Promise<Idempotencia> {
  const insertados = await conTenant<Array<{ id: string }>>(
    db,
    tenantId,
    db
      .insert(idempotencyKeys)
      .values({ tenantId, clave, metodo, ruta, lockedAt: new Date() })
      .onConflictDoNothing()
      .returning({ id: idempotencyKeys.id }),
  );
  const ganador = insertados.length > 0;

  const filas = await conTenant<Fila[]>(
    db,
    tenantId,
    db
      .select({
        estado: idempotencyKeys.estado,
        status: idempotencyKeys.status,
        respuesta: idempotencyKeys.respuesta,
        locked_at: idempotencyKeys.lockedAt,
      })
      .from(idempotencyKeys)
      .where(and(eq(idempotencyKeys.tenantId, tenantId), eq(idempotencyKeys.clave, clave)))
      .limit(1),
  );

  const fila = filas[0];
  if (fila?.estado === "completado" && fila.status !== null) {
    return { estado: "completado", status: fila.status, cuerpo: fila.respuesta };
  }
  if (!ganador && fila && Date.now() - new Date(fila.locked_at).getTime() < LEASE_MS) {
    return { estado: "en_proceso", ganador: false };
  }

  // Reserva huérfana: el proceso anterior murió antes de completar. Se toma el relevo y se refresca
  // el lease; la clave no se borra nunca, para conservar el rastro de la colisión.
  if (!ganador && fila) {
    await conTenant(
      db,
      tenantId,
      db
        .update(idempotencyKeys)
        .set({ lockedAt: new Date() })
        .where(and(eq(idempotencyKeys.tenantId, tenantId), eq(idempotencyKeys.clave, clave))),
    );
  }
  return { estado: "en_proceso", ganador: true };
}

export async function completar(
  db: Database,
  tenantId: string,
  clave: string,
  status: number,
  cuerpo: unknown,
): Promise<void> {
  await conTenant(
    db,
    tenantId,
    db
      .update(idempotencyKeys)
      .set({ estado: "completado", status, respuesta: cuerpo as never, completedAt: new Date() })
      .where(
        and(
          eq(idempotencyKeys.tenantId, tenantId),
          eq(idempotencyKeys.clave, clave),
          eq(idempotencyKeys.estado, "en_proceso"),
        ),
      ),
  );
}

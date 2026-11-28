import { bearer, tokenHash, type TokenRecord } from "../lib/auth";
import { codigoDb, type Database } from "../lib/db";
import type { Env } from "../lib/env";
import { flagActivo } from "../lib/flags";
import { jsonBody, read, readError } from "../lib/http";
import { revocarToken, rotarToken, tokenCrudo } from "../lib/tokens";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function texto(valor: unknown, max = 120): string | null {
  if (typeof valor !== "string") return null;
  const limpio = valor.trim();
  return limpio.length > 0 && limpio.length <= max ? limpio : null;
}

export async function rotar(
  env: Env,
  db: Database,
  request: Request,
  _token: TokenRecord,
  trace: string,
): Promise<Response> {
  if (!flagActivo(env, "rotacion_tokens")) return readError(env, "funcion_desactivada", 403);

  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  const nombre = cuerpo.valor.nombre === undefined || cuerpo.valor.nombre === null
    ? null
    : texto(cuerpo.valor.nombre);

  const raw = bearer(request);
  if (!raw) return readError(env, "token_invalido", 401);

  const nuevo = tokenCrudo();
  const [hashActual, hashNuevo] = await Promise.all([tokenHash(env, raw), tokenHash(env, nuevo)]);
  try {
    const resultado = await rotarToken(db, hashActual, hashNuevo, nombre, trace);
    if (!resultado) return readError(env, "rotacion_sin_resultado", 503);
    return read(env, { ok: true, token: { ...resultado, clave: nuevo } }, 201);
  } catch (error) {
    if (codigoDb(error) === "22023") return readError(env, "token_invalido", 401);
    if (codigoDb(error) === "23505") return readError(env, "token_duplicado", 409);
    return readError(env, "base_inaccesible", 503);
  }
}

export async function revocar(
  env: Env,
  db: Database,
  request: Request,
  token: TokenRecord,
  trace: string,
): Promise<Response> {
  if (!flagActivo(env, "rotacion_tokens")) return readError(env, "funcion_desactivada", 403);

  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  const id = texto(cuerpo.valor.token_id, 36);
  if (!id || !UUID.test(id)) return readError(env, "parametros_invalidos", 400);

  try {
    const resultado = await revocarToken(db, id, token.tenantId ?? null, token.id, trace);
    if (!resultado) return readError(env, "revocacion_sin_resultado", 503);
    if (!resultado.revocado) return readError(env, "token_no_activo", 404);
    return read(env, { ok: true, token: resultado });
  } catch (error) {
    if (codigoDb(error) === "22023") return readError(env, "revocacion_no_permitida", 400);
    return readError(env, "base_inaccesible", 503);
  }
}

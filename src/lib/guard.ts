import { readError } from "./http";
import type { Env } from "./env";
import type { Database } from "./db";
import { accepts, bearer, forbidden, tokenHash, unauthorized, type TokenRecord } from "./auth";
import { findActiveToken, touchToken } from "./tokens";

export type Guard = { ok: true; token: TokenRecord } | { ok: false; response: Response };

export async function guard(request: Request, env: Env, db: Database, needed: string): Promise<Guard> {
  const raw = bearer(request);
  if (!raw) return { ok: false, response: unauthorized(env) };
  let found: TokenRecord | null;
  try {
    found = await findActiveToken(db, await tokenHash(env, raw));
  } catch {
    return { ok: false, response: readError(env, "base_inaccesible", 503) };
  }
  if (!found) return { ok: false, response: unauthorized(env) };
  if (!accepts(found, needed)) return { ok: false, response: forbidden(env) };
  await touchToken(db, found.id).catch(() => undefined);
  return { ok: true, token: found };
}

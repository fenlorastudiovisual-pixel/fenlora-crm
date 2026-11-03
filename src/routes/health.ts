import type { Env } from "../lib/env";
import { measureLatency, type Database } from "../lib/db";
import { read } from "../lib/http";

export async function health(env: Env, db: Database): Promise<Response> {
  const started = performance.now();
  const base = await measureLatency(db);
  const state = base.ok ? "ok" : "degraded";
  return read(env, {
    ok: true,
    status: state,
    version: env.APP_VERSION,
    environment: env.APP_ENV,
    db_latency_ms: base.latency_ms,
    handler_ms: Math.round(performance.now() - started),
    reason: base.ok ? null : base.reason ?? "base_inaccesible",
  });
}

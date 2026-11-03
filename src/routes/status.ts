import type { Env } from "../lib/env";
import { measureLatency, type Database } from "../lib/db";
import { read } from "../lib/http";
import type { TokenRecord } from "../lib/auth";

export type DimensionState = "ok" | "degraded" | "down" | "unknown";

export type Dimension = {
  name: string;
  status: DimensionState;
  reason: string | null;
  latency_ms: number | null;
};

export function unmeasured(name: string, reason: string): Dimension {
  return { name, status: "unknown", reason, latency_ms: null };
}

export async function probeDatabase(db: Database): Promise<Dimension> {
  const res = await measureLatency(db);
  if (!res.ok) return { name: "database", status: "down", reason: res.reason ?? "base_inaccesible", latency_ms: res.latency_ms };
  if (res.latency_ms > 200) return { name: "database", status: "degraded", reason: "latencia_alta", latency_ms: res.latency_ms };
  return { name: "database", status: "ok", reason: null, latency_ms: res.latency_ms };
}

export function dimensionsNotBuiltYet(env: Env): Dimension[] {
  return [
    unmeasured("queue", "sin_fuente: la cola de trabajo se construye en la etapa 5"),
    unmeasured("whatsapp_send_queue", "sin_fuente: el sistema de Conectividad no existe y el CRM corre en modo simulado (§5.1)"),
    unmeasured("ai_agent", env.AI ? "fuente_listada: el binding de IA existe, la medición llega con la etapa 8" : "sin_fuente: sin binding de IA"),
    unmeasured("campaign_scheduler", "sin_fuente: el programador de campañas se construye en la etapa 7"),
    unmeasured("report_mailer", env.RESEND_API_KEY ? "fuente_listada: hay llave de Resend, la medición llega con la etapa 10" : "sin_fuente: sin llave de Resend"),
  ];
}

export async function status(env: Env, db: Database, token: TokenRecord): Promise<Response> {
  const started = performance.now();
  const database = await probeDatabase(db);
  const api: Dimension = {
    name: "api",
    status: "ok",
    reason: null,
    latency_ms: Math.round(performance.now() - started),
  };
  const all = [api, database, ...dimensionsNotBuiltYet(env)];
  const worst = all.reduce<DimensionState>((acc, d) => {
    if (d.status === "down") return "down";
    if (d.status === "degraded" && acc !== "down") return "degraded";
    return acc;
  }, "ok");
  return read(env, {
    ok: true,
    status: worst,
    version: env.APP_VERSION,
    environment: env.APP_ENV,
    dimensions: all,
    leido_por: { nombre: token.name, tipo: token.kind, scopes: token.scopes },
  });
}

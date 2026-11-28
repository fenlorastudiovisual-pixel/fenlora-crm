import type { Env } from "./env";

// Kill switches. Ningún flag cambia autorización: los scopes y la matriz RBAC se aplican antes y
// siguen siendo la única fuente de permisos. Un valor inválido nunca activa una función.
export const FLAGS = [
  "outbox_relay",
  "webhooks_salientes",
  "idempotencia",
  "rate_limit",
  "rotacion_tokens",
  "webhooks_entrantes",
] as const;
export type Flag = (typeof FLAGS)[number];

const POR_DEFECTO: Readonly<Record<Flag, boolean>> = {
  outbox_relay: false,
  webhooks_salientes: false,
  idempotencia: true,
  rate_limit: true,
  rotacion_tokens: true,
  webhooks_entrantes: false,
};

const VARIABLES: Readonly<Record<Flag, keyof Env>> = {
  outbox_relay: "FEATURE_OUTBOX_RELAY",
  webhooks_salientes: "FEATURE_WEBHOOKS_SALIENTES",
  idempotencia: "FEATURE_IDEMPOTENCIA",
  rate_limit: "FEATURE_RATE_LIMIT",
  rotacion_tokens: "FEATURE_ROTACION_TOKENS",
  webhooks_entrantes: "FEATURE_WEBHOOKS_ENTRANTES",
};

export function flagActivo(env: Env, flag: Flag): boolean {
  const valor = env[VARIABLES[flag]];
  if (typeof valor !== "string") return POR_DEFECTO[flag];
  const normalizado = valor.trim().toLowerCase();
  if (["on", "true", "1"].includes(normalizado)) return true;
  if (["off", "false", "0"].includes(normalizado)) return false;
  return POR_DEFECTO[flag];
}

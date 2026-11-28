export interface Env {
  APP_ENV: string;
  APP_SOURCE: string;
  APP_VERSION: string;
  DATABASE_URL: string;
  TOKEN_PEPPER: string;
  CONECTIVITY_URL?: string;
  RESEND_API_KEY?: string;
  RATE_LIMIT_WRITES?: string;
  RATE_LIMIT_READS?: string;
  FEATURE_OUTBOX_RELAY?: string;
  FEATURE_WEBHOOKS_SALIENTES?: string;
  FEATURE_IDEMPOTENCIA?: string;
  FEATURE_RATE_LIMIT?: string;
  FEATURE_ROTACION_TOKENS?: string;
  FEATURE_WEBHOOKS_ENTRANTES?: string;
  WEBHOOK_SIGNING_SECRET?: string;
  WEBHOOK_SIGNING_SECRET_PREVIOUS?: string;
  WEBHOOK_INBOUND_SECRET?: string;
  WEBHOOK_INBOUND_SECRET_PREVIOUS?: string;
  AI?: { run: (model: string, input: unknown) => Promise<unknown> };
}

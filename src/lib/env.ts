export interface Env {
  APP_ENV: string;
  APP_SOURCE: string;
  APP_VERSION: string;
  DATABASE_URL: string;
  TOKEN_PEPPER: string;
  // Identificador del tenant al que pertenece el dueño que entra por correo y contraseña.
  // No es un secreto: solo indica qué fila de `users` se compara con el correo del login.
  LOGIN_TENANT_ID?: string;
  // Cloudflare Access: dominio del equipo y AUD de la aplicación del CRM. No son secretos, pero
  // se cargan con `wrangler secret put` para no fijarlos en el repo. Sin ambos, el primer acceso
  // por Access queda deshabilitado y el resto del CRM funciona igual.
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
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

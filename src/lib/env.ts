export interface Env {
  APP_ENV: string;
  APP_SOURCE: string;
  APP_VERSION: string;
  DATABASE_URL: string;
  TOKEN_PEPPER: string;
  CONECTIVITY_URL?: string;
  RESEND_API_KEY?: string;
  AI?: { run: (model: string, input: unknown) => Promise<unknown> };
}

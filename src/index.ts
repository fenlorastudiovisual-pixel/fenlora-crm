import type { Env } from "./lib/env";
import { createDatabase } from "./lib/db";
import { json, meta, problem, readError } from "./lib/http";
import { guard } from "./lib/guard";
import { health } from "./routes/health";
import { status } from "./routes/status";

export type Route = { method: "GET"; path: string; scope: string | null };

export const ROUTES: readonly Route[] = [
  { method: "GET", path: "/api/health", scope: null },
  { method: "GET", path: "/api/status", scope: "status:read" },
];

export function traceId(): string {
  return crypto.randomUUID();
}

export function allowedMethods(path: string): string {
  return ROUTES.filter((r) => r.path === path).map((r) => r.method).join(", ");
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const trace = traceId();
    const route = ROUTES.find((r) => r.path === url.pathname);

    const send = (response: Response): Response => {
      const headers = new Headers(response.headers);
      headers.set("x-trace-id", trace);
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    };

    if (!route) {
      if (allowedMethods(url.pathname)) {
        return send(problem(env, 405, "metodo_no_permitido", `Se esperaba ${allowedMethods(url.pathname)}`));
      }
      if (url.pathname === "/" || url.pathname === "/api") {
        return send(
          json(env, {
            ok: true,
            name: "FENLORA CRM",
            version: env.APP_VERSION,
            rutas: ROUTES.map((r) => `${r.method} ${r.path}`),
            meta: meta(env),
          }),
        );
      }
      return send(readError(env, "ruta_no_encontrada", 404));
    }

    if (request.method !== route.method) {
      return send(problem(env, 405, "metodo_no_permitido", `Se esperaba ${allowedMethods(route.path)}`));
    }

    const db = createDatabase(env);

    if (!route.scope) return send(await health(env, db));

    const authed = await guard(request, env, db, route.scope);
    if (!authed.ok) return send(authed.response);
    return send(await status(env, db, authed.token));
  },
};

import type { Env } from "./lib/env";
import { createDatabase, type Database } from "./lib/db";
import { json, meta, problem, readError } from "./lib/http";
import { guard } from "./lib/guard";
import type { TokenRecord } from "./lib/auth";
import type { Manejador, Route } from "./routes/contratos";
import { health } from "./routes/health";
import { status } from "./routes/status";
import { business, businesses, metrics, usage } from "./routes/platform";
import { crearContacto } from "./routes/contactos";
import {
  actualizarContacto,
  actualizarEmpresa,
  asignarEtiqueta,
  crearCampo,
  crearEmpresa,
  crearEtiqueta,
  duplicadosContactos,
  esquemaEvento,
  exportarContactos,
  fichaContacto,
  fichaEmpresa,
  fijarCampo,
  fusionarContactos,
  historialContacto,
  importarContactos,
  listarCampos,
  listarContactos,
  listarEmpresas,
  listarEtiquetas,
  revertirFusion,
} from "./routes/contactos360";
import { revocar, rotar } from "./routes/tokens";
import { correrRelay, metricasOutbox, registrarEndpoint, webhookEntrante } from "./routes/eventos";
import { cambiarEstado, provision } from "./routes/tenancy";
import { puede } from "./lib/rbac";
import { flagActivo } from "./lib/flags";
import { claveValida, completar, reservar } from "./lib/idempotencia";
import { limiteDe, medir, type ResultadoLimite } from "./lib/rate-limit";

export type { Route } from "./routes/contratos";

export const ROUTES: readonly Route[] = [
  { method: "GET", path: "/api/health", scope: null, manejador: "health" },
  {
    method: "GET", path: "/api/status", scope: "status:read", manejador: "status",
    recurso: "tenants", accion: "read", plataforma: true,
  },
  {
    method: "POST", path: "/api/v1/provision", scope: "tenant:admin", manejador: "provision",
    recurso: "tenants", accion: "admin",
  },
  {
    method: "POST", path: "/api/v1/suspend", scope: "tenant:admin", manejador: "suspend",
    recurso: "tenants", accion: "admin",
  },
  {
    method: "POST", path: "/api/v1/resume", scope: "tenant:admin", manejador: "resume",
    recurso: "tenants", accion: "admin",
  },
  {
    method: "POST", path: "/api/v1/deprovision", scope: "tenant:admin", manejador: "deprovision",
    recurso: "tenants", accion: "admin",
  },
  {
    method: "GET", path: "/api/businesses", scope: "businesses:read", manejador: "businesses",
    recurso: "empresas", accion: "read", plataforma: true,
  },
  {
    method: "GET", path: "/api/businesses/{external_ref}", scope: "businesses:read", manejador: "business",
    recurso: "empresas", accion: "read", plataforma: true,
  },
  {
    method: "GET", path: "/api/metrics", scope: "metrics:read", manejador: "metrics",
    recurso: "metricas", accion: "read", plataforma: true,
  },
  {
    method: "GET", path: "/api/usage", scope: "usage:read", manejador: "usage",
    recurso: "usage", accion: "read", plataforma: true,
  },
  {
    method: "POST", path: "/api/v1/contactos", scope: "contacto:write", manejador: "contactoCrear",
    recurso: "contactos", accion: "write",
  },
  // Etapa 2 · ficha 360. Las rutas estáticas van antes que /{id} para que no sean capturadas como id.
  {
    method: "GET", path: "/api/v1/contactos", scope: "contactos:read", manejador: "contactoListar",
    recurso: "contactos", accion: "read",
  },
  {
    method: "GET", path: "/api/v1/contactos/duplicados", scope: "contactos:read", manejador: "contactoDuplicados",
    recurso: "contactos", accion: "read",
  },
  {
    method: "GET", path: "/api/v1/contactos/exportar", scope: "contactos:read", manejador: "contactoExportar",
    recurso: "contactos", accion: "read",
  },
  {
    method: "POST", path: "/api/v1/contactos/importar", scope: "contactos:write", manejador: "contactoImportar",
    recurso: "contactos", accion: "write",
  },
  {
    method: "POST", path: "/api/v1/contactos/fusionar", scope: "contactos:write", manejador: "contactoFusionar",
    recurso: "contactos", accion: "write",
  },
  {
    method: "POST", path: "/api/v1/contactos/fusionar/revertir", scope: "contactos:write", manejador: "contactoFusionRevertir",
    recurso: "contactos", accion: "write",
  },
  {
    method: "GET", path: "/api/v1/contactos/{id}", scope: "contactos:read", manejador: "contactoFicha",
    recurso: "contactos", accion: "read",
  },
  {
    method: "PATCH", path: "/api/v1/contactos/{id}", scope: "contactos:write", manejador: "contactoActualizar",
    recurso: "contactos", accion: "write",
  },
  {
    method: "GET", path: "/api/v1/contactos/{id}/historial", scope: "contactos:read", manejador: "contactoHistorial",
    recurso: "contactos", accion: "read",
  },
  {
    method: "POST", path: "/api/v1/contactos/{id}/etiquetas", scope: "contactos:write", manejador: "contactoEtiqueta",
    recurso: "contactos", accion: "write",
  },
  {
    method: "POST", path: "/api/v1/contactos/{id}/campos", scope: "contactos:write", manejador: "contactoCampo",
    recurso: "contactos", accion: "write",
  },
  {
    method: "GET", path: "/api/v1/empresas", scope: "contactos:read", manejador: "empresaListar",
    recurso: "empresas", accion: "read",
  },
  {
    method: "POST", path: "/api/v1/empresas", scope: "contactos:write", manejador: "empresaCrear",
    recurso: "empresas", accion: "write",
  },
  {
    method: "GET", path: "/api/v1/empresas/{id}", scope: "contactos:read", manejador: "empresaFicha",
    recurso: "empresas", accion: "read",
  },
  {
    method: "PATCH", path: "/api/v1/empresas/{id}", scope: "contactos:write", manejador: "empresaActualizar",
    recurso: "empresas", accion: "write",
  },
  {
    method: "GET", path: "/api/v1/etiquetas", scope: "contactos:read", manejador: "etiquetaListar",
    recurso: "contactos", accion: "read",
  },
  {
    method: "POST", path: "/api/v1/etiquetas", scope: "contactos:write", manejador: "etiquetaCrear",
    recurso: "contactos", accion: "write",
  },
  {
    method: "GET", path: "/api/v1/campos", scope: "contactos:read", manejador: "campoListar",
    recurso: "contactos", accion: "read",
  },
  {
    method: "POST", path: "/api/v1/campos", scope: "contactos:write", manejador: "campoCrear",
    recurso: "contactos", accion: "write",
  },
  // Esquemas públicos: sin token, porque describen el contrato, no los datos del cliente.
  { method: "GET", path: "/schemas/events/v1/{tipo}.json", scope: null, manejador: "eventoSchema" },
  {
    method: "POST", path: "/api/v1/tokens/rotate", scope: "tenant:admin", manejador: "tokenRotar",
    recurso: "users", accion: "admin",
  },
  {
    method: "POST", path: "/api/v1/tokens/revoke", scope: "tenant:admin", manejador: "tokenRevocar",
    recurso: "users", accion: "admin",
  },
  {
    method: "POST", path: "/api/v1/webhooks/endpoints", scope: "eventos:write", manejador: "webhookEndpoint",
    recurso: "eventos", accion: "write",
  },
  // Sin token del CRM: la identidad del emisor se prueba con HMAC y el tenant viaja firmado en el cuerpo.
  { method: "POST", path: "/api/v1/webhooks/inbound", scope: null, manejador: "webhookInbound" },
  {
    method: "POST", path: "/api/v1/outbox/relay", scope: "eventos:write", manejador: "outboxRelay",
    recurso: "eventos", accion: "write",
  },
  {
    method: "GET", path: "/api/v1/outbox/metrics", scope: "eventos:read", manejador: "outboxMetrics",
    recurso: "eventos", accion: "read",
  },
];

export function traceId(): string {
  return crypto.randomUUID();
}

function coincide(ruta: string, pathname: string): Record<string, string> | null {
  const esperado = ruta.split("/").filter(Boolean);
  const real = pathname.split("/").filter(Boolean);
  if (esperado.length !== real.length) return null;
  const parametros: Record<string, string> = {};
  for (let i = 0; i < esperado.length; i += 1) {
    const segmento = esperado[i]!;
    const valor = real[i]!;
    if (segmento.startsWith("{") && segmento.includes("}")) {
      // Un parámetro puede llevar sufijo literal, p. ej. `{tipo}.json`. El sufijo se valida y se quita.
      const cierre = segmento.indexOf("}");
      const nombre = segmento.slice(1, cierre);
      const sufijo = segmento.slice(cierre + 1);
      if (sufijo && !valor.endsWith(sufijo)) return null;
      parametros[nombre] = decodeURIComponent(sufijo ? valor.slice(0, -sufijo.length) : valor);
    } else if (segmento !== valor) {
      return null;
    }
  }
  return parametros;
}

export function allowedMethods(pathname: string): string {
  return ROUTES.filter((r) => coincide(r.path, pathname))
    .map((r) => r.method)
    .join(", ");
}

async function despachar(
  manejador: Manejador,
  env: Env,
  db: Database,
  request: Request,
  url: URL,
  token: TokenRecord | null,
  parametros: Record<string, string>,
  trace: string,
): Promise<Response> {
  switch (manejador) {
    case "health":
      return health(env, db);
    case "status":
      return status(env, db, token!);
    case "provision":
      return provision(env, db, request, trace);
    case "suspend":
      return cambiarEstado(env, db, request, trace, "suspendido");
    case "resume":
      return cambiarEstado(env, db, request, trace, "activo");
    case "deprovision":
      return cambiarEstado(env, db, request, trace, "baja");
    case "businesses":
      return businesses(env, db);
    case "business":
      return business(env, db, parametros.external_ref ?? "");
    case "metrics":
      return metrics(env, db, url);
    case "usage":
      return usage(env, db, url);
    case "contactoCrear":
      return crearContacto(env, db, request, token!, trace);
    case "contactoListar":
      return listarContactos(env, db, url, token!);
    case "contactoFicha":
      return fichaContacto(env, db, parametros.id ?? "", token!);
    case "contactoActualizar":
      return actualizarContacto(env, db, request, parametros.id ?? "", token!, trace);
    case "contactoHistorial":
      return historialContacto(env, db, parametros.id ?? "", token!);
    case "contactoEtiqueta":
      return asignarEtiqueta(env, db, request, parametros.id ?? "", token!, trace);
    case "contactoCampo":
      return fijarCampo(env, db, request, parametros.id ?? "", token!, trace);
    case "contactoDuplicados":
      return duplicadosContactos(env, db, token!);
    case "contactoFusionar":
      return fusionarContactos(env, db, request, token!, trace);
    case "contactoFusionRevertir":
      return revertirFusion(env, db, request, token!, trace);
    case "contactoImportar":
      return importarContactos(env, db, request, token!, trace);
    case "contactoExportar":
      return exportarContactos(env, db, token!);
    case "empresaListar":
      return listarEmpresas(env, db, url, token!);
    case "empresaCrear":
      return crearEmpresa(env, db, request, token!, trace);
    case "empresaFicha":
      return fichaEmpresa(env, db, parametros.id ?? "", token!);
    case "empresaActualizar":
      return actualizarEmpresa(env, db, request, parametros.id ?? "", token!, trace);
    case "etiquetaListar":
      return listarEtiquetas(env, db, token!);
    case "etiquetaCrear":
      return crearEtiqueta(env, db, request, token!);
    case "campoListar":
      return listarCampos(env, db, token!);
    case "campoCrear":
      return crearCampo(env, db, request, token!);
    case "eventoSchema":
      return esquemaEvento(env, parametros.tipo ?? "");
    case "tokenRotar":
      return rotar(env, db, request, token!, trace);
    case "tokenRevocar":
      return revocar(env, db, request, token!, trace);
    case "webhookEndpoint":
      return registrarEndpoint(env, db, request, token!);
    case "webhookInbound":
      return webhookEntrante(env, db, request);
    case "outboxRelay":
      return correrRelay(env, db, request);
    case "outboxMetrics":
      return metricasOutbox(env, db);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const trace = traceId();
    let infoLimite: ResultadoLimite | null = null;
    let alcanceLimite = "sin_tenant";

    const send = (response: Response): Response => {
      const headers = new Headers(response.headers);
      headers.set("x-trace-id", trace);
      headers.set("x-ratelimit-scope", alcanceLimite);
      if (infoLimite) {
        headers.set("x-ratelimit-limit", String(infoLimite.limite));
        headers.set("x-ratelimit-remaining", String(infoLimite.restante));
        headers.set("x-ratelimit-reset", String(infoLimite.reinicio));
      }
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    };

    const permitidas = allowedMethods(url.pathname);
    const coincidencia = ROUTES.map((r) => ({ ruta: r, parametros: coincide(r.path, url.pathname) })).find(
      (c) => c.parametros !== null && c.ruta.method === request.method,
    );

    if (!coincidencia) {
      if (permitidas) {
        return send(problem(env, 405, "metodo_no_permitido", `Se esperaba ${permitidas}`));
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

    const db = createDatabase(env);
    let token: TokenRecord | null = null;
    if (coincidencia.ruta.scope) {
      const authed = await guard(request, env, db, coincidencia.ruta.scope);
      if (!authed.ok) return send(authed.response);
      token = authed.token;

      // Las funciones de plataforma leen todos los tenants: solo credenciales de servicio.
      if (coincidencia.ruta.plataforma && token.kind !== "service") {
        return send(readError(env, "alcance_insuficiente", 403));
      }
      // RBAC se enforcementa aquí, antes del manejador. Sin rol efectivo, se niega.
      if (coincidencia.ruta.recurso && coincidencia.ruta.accion) {
        if (!token.role || !puede(token.role, coincidencia.ruta.recurso, coincidencia.ruta.accion)) {
          return send(readError(env, "alcance_insuficiente", 403));
        }
      }

      if (token.tenantId && flagActivo(env, "rate_limit")) {
        const ventana = request.method === "GET" ? "read_minuto" : "write_minuto";
        infoLimite = await medir(db, token.tenantId, ventana, limiteDe(env, ventana));
        if (!infoLimite.permitido) {
          const base = readError(env, infoLimite.motivo ?? "limite_excedido", 429);
          const headers = new Headers(base.headers);
          headers.set("retry-after", String(infoLimite.reinicio));
          return send(new Response(base.body, { status: 429, headers }));
        }
      } else if (token.tenantId) {
        alcanceLimite = "desactivado";
      } else {
        alcanceLimite = "plataforma_sin_contador";
      }
    }

    // Idempotencia solo para escrituras de tenant con clave explícita. Las rutas de plataforma ya
    // son idempotentes por contrato (provision/cambio de estado) y no tienen tenant para la clave.
    const clave = request.headers.get("idempotency-key");
    let reservada: string | null = null;
    if (request.method === "POST" && token?.tenantId && flagActivo(env, "idempotencia")) {
      if (clave && !claveValida(clave)) return send(readError(env, "idempotency_key_invalida", 400));
      if (clave) {
        const previa = await reservar(db, token.tenantId, clave, request.method, url.pathname).catch(() => null);
        if (!previa) return send(readError(env, "base_inaccesible", 503));
        if (previa.estado === "completado") return send(json(env, previa.cuerpo, previa.status));
        if (!previa.ganador) {
          const base = readError(env, "idempotencia_en_curso", 409);
          const headers = new Headers(base.headers);
          headers.set("retry-after", "1");
          return send(new Response(base.body, { status: 409, headers }));
        }
        reservada = clave;
      }
    }

    const respuesta = await despachar(
      coincidencia.ruta.manejador,
      env,
      db,
      request,
      url,
      token,
      coincidencia.parametros ?? {},
      trace,
    );

    if (reservada && token?.tenantId) {
      // La auditoría de idempotencia no debe romper una respuesta ya calculada.
      await respuesta
        .clone()
        .text()
        .then((texto) => JSON.parse(texto) as unknown)
        .then((cuerpo) => completar(db, token.tenantId!, reservada!, respuesta.status, cuerpo))
        .catch(() => undefined);
    }

    return send(respuesta);
  },
};

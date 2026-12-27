import type { Env } from "./lib/env";
import { createDatabase, type Database } from "./lib/db";
import { json, meta, problem, readError } from "./lib/http";
import { guard } from "./lib/guard";
import type { TokenRecord } from "./lib/auth";
import type { Manejador, Route } from "./routes/contratos";
import { health } from "./routes/health";
import { status } from "./routes/status";
import { login, logout, sesionActual } from "./routes/acceso";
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
import {
  calendario,
  completarActividad,
  crearActividad,
  crearEmbudo,
  crearEtapa,
  crearMotivo,
  crearNegocio,
  crearPasoSecuencia,
  crearSecuencia,
  detenerInscripcion,
  actualizarEtapa,
  fichaEmbudo,
  fichaNegocio,
  ganarNegocio,
  inscribirSecuencia,
  listarActividades,
  listarEmbudos,
  listarInscripciones,
  listarMotivos,
  listarNegocios,
  listarSecuencias,
  moverNegocio,
  movimientosNegocio,
  perderNegocio,
  reabrirNegocio,
} from "./routes/embudo";
import { revocar, rotar } from "./routes/tokens";
import {
  cambiarEstadoPlantilla,
  crearAudiencia,
  crearCampana,
  crearPlantilla,
  fijarConsentimiento,
  listarAudiencias,
  listarCampanas,
  listarConsentimientos,
  listarPlantillas,
  vistaPreviaAudiencia,
} from "./routes/mensajeria";
import {
  listarCanales,
  preflightWhatsapp,
  registrarCanal,
} from "./routes/mensajeria-whatsapp";
import { preflightMetaAds } from "./routes/mensajeria-meta-ads";
import { correrRelay, metricasOutbox, registrarEndpoint, webhookEntrante } from "./routes/eventos";
import { cambiarEstado, cambiarEstadoTenant, crearTenant, listarTenants, provision } from "./routes/tenancy";
import { listarEnvios } from "./routes/mensajeria-envios";
import { puede } from "./lib/rbac";
import { flagActivo } from "./lib/flags";
import { claveValida, completar, reservar } from "./lib/idempotencia";
import { limiteDe, medir, type ResultadoLimite } from "./lib/rate-limit";
import { paginaAcceso } from "./ui/acceso.generada";
import { paginaPrimerAcceso } from "./ui/primer-acceso.generada";
import { paginaTenant } from "./ui/panel-tenant.generada";
import { paginaAdmin } from "./ui/panel-admin.generada";
import { fijarPasswordInicial, primerAccesoInfo } from "./routes/primerAcceso";
import { crearUsuario, listarUsuarios } from "./routes/usuarios";
import { sesionDesdeRequest } from "./lib/sessions";

export type { Route } from "./routes/contratos";

export const ROUTES: readonly Route[] = [
  { method: "GET", path: "/api/health", scope: null, manejador: "health" },
  { method: "POST", path: "/api/v1/login", scope: null, manejador: "accesoLogin" },
  { method: "POST", path: "/api/v1/logout", scope: null, manejador: "accesoLogout" },
  { method: "GET", path: "/api/v1/sesion", scope: null, manejador: "accesoSesion" },
  // Primer acceso: la puerta es el JWT de Cloudflare Access, verificado en el manejador.
  { method: "GET", path: "/api/v1/primer-acceso", scope: null, manejador: "primerAccesoInfo" },
  { method: "POST", path: "/api/v1/primer-acceso", scope: null, manejador: "primerAccesoFijar" },
  {
    method: "GET", path: "/api/status", scope: "status:read", manejador: "status",
    recurso: "tenants", accion: "read", plataforma: true,
  },
  {
    method: "GET", path: "/api/v1/tenants", scope: "tenants:read", manejador: "tenantsListar",
    recurso: "tenants", accion: "read",
  },
  {
    method: "POST", path: "/api/v1/tenants", scope: "tenants:write", manejador: "tenantsCrear",
    recurso: "tenants", accion: "write",
  },
  {
    method: "PATCH", path: "/api/v1/tenants/{id}", scope: "tenants:write", manejador: "tenantEstado",
    recurso: "tenants", accion: "write",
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
  // Etapa 3 · embudos, kanban, actividades y secuencias. Recurso ya presente en la matriz RBAC.
  {
    method: "GET", path: "/api/v1/embudos", scope: "negocios:read", manejador: "embudoListar",
    recurso: "negocios", accion: "read",
  },
  {
    method: "POST", path: "/api/v1/embudos", scope: "negocios:write", manejador: "embudoCrear",
    recurso: "negocios", accion: "write",
  },
  {
    method: "GET", path: "/api/v1/embudos/{id}", scope: "negocios:read", manejador: "embudoFicha",
    recurso: "negocios", accion: "read",
  },
  {
    method: "POST", path: "/api/v1/embudos/{id}/etapas", scope: "negocios:write", manejador: "etapaCrear",
    recurso: "negocios", accion: "write",
  },
  {
    method: "PATCH", path: "/api/v1/embudos/{id}/etapas/{etapaId}", scope: "negocios:write", manejador: "etapaActualizar",
    recurso: "negocios", accion: "write",
  },
  {
    method: "GET", path: "/api/v1/motivos-perdida", scope: "negocios:read", manejador: "motivoListar",
    recurso: "negocios", accion: "read",
  },
  {
    method: "POST", path: "/api/v1/motivos-perdida", scope: "negocios:write", manejador: "motivoCrear",
    recurso: "negocios", accion: "write",
  },
  {
    method: "GET", path: "/api/v1/negocios", scope: "negocios:read", manejador: "negocioListar",
    recurso: "negocios", accion: "read",
  },
  {
    method: "POST", path: "/api/v1/negocios", scope: "negocios:write", manejador: "negocioCrear",
    recurso: "negocios", accion: "write",
  },
  {
    method: "GET", path: "/api/v1/negocios/{id}", scope: "negocios:read", manejador: "negocioFicha",
    recurso: "negocios", accion: "read",
  },
  {
    method: "PATCH", path: "/api/v1/negocios/{id}/etapa", scope: "negocios:write", manejador: "negocioMover",
    recurso: "negocios", accion: "write",
  },
  {
    method: "GET", path: "/api/v1/negocios/{id}/movimientos", scope: "negocios:read", manejador: "negocioMovimientos",
    recurso: "negocios", accion: "read",
  },
  {
    method: "POST", path: "/api/v1/negocios/{id}/ganar", scope: "negocios:write", manejador: "negocioGanar",
    recurso: "negocios", accion: "write",
  },
  {
    method: "POST", path: "/api/v1/negocios/{id}/perder", scope: "negocios:write", manejador: "negocioPerder",
    recurso: "negocios", accion: "write",
  },
  {
    method: "POST", path: "/api/v1/negocios/{id}/reabrir", scope: "negocios:write", manejador: "negocioReabrir",
    recurso: "negocios", accion: "write",
  },
  {
    method: "GET", path: "/api/v1/actividades", scope: "actividades:read", manejador: "actividadListar",
    recurso: "actividades", accion: "read",
  },
  {
    method: "POST", path: "/api/v1/actividades", scope: "actividades:write", manejador: "actividadCrear",
    recurso: "actividades", accion: "write",
  },
  {
    method: "POST", path: "/api/v1/actividades/{id}/completar", scope: "actividades:write", manejador: "actividadCompletar",
    recurso: "actividades", accion: "write",
  },
  {
    method: "GET", path: "/api/v1/calendario", scope: "actividades:read", manejador: "calendario",
    recurso: "actividades", accion: "read",
  },
  {
    method: "GET", path: "/api/v1/secuencias", scope: "negocios:read", manejador: "secuenciaListar",
    recurso: "negocios", accion: "read",
  },
  {
    method: "POST", path: "/api/v1/secuencias", scope: "negocios:write", manejador: "secuenciaCrear",
    recurso: "negocios", accion: "write",
  },
  {
    method: "POST", path: "/api/v1/secuencias/{id}/pasos", scope: "negocios:write", manejador: "pasoCrear",
    recurso: "negocios", accion: "write",
  },
  {
    method: "POST", path: "/api/v1/secuencias/{id}/inscribir", scope: "negocios:write", manejador: "secuenciaInscribir",
    recurso: "negocios", accion: "write",
  },
  {
    method: "GET", path: "/api/v1/secuencias/{id}/inscripciones", scope: "negocios:read", manejador: "inscripcionListar",
    recurso: "negocios", accion: "read",
  },
  {
    method: "POST", path: "/api/v1/secuencias/inscripciones/{id}/detener", scope: "negocios:write", manejador: "inscripcionDetener",
    recurso: "negocios", accion: "write",
  },
  // Fase 1 de mensajería: nunca existe una ruta de envío. Los scopes son de configuración y lectura;
  // RBAC reutiliza campanas/contactos y la sesión del navegador los recibe automáticamente.
  {
    method: "GET", path: "/api/v1/mensajeria/plantillas", scope: "mensajeria:read", manejador: "mensajeriaPlantillasListar",
    recurso: "campanas", accion: "read",
  },
  {
    method: "POST", path: "/api/v1/mensajeria/plantillas", scope: "mensajeria:write", manejador: "mensajeriaPlantillaCrear",
    recurso: "campanas", accion: "write",
  },
  {
    method: "PATCH", path: "/api/v1/mensajeria/plantillas/{id}/estado", scope: "mensajeria:write", manejador: "mensajeriaPlantillaEstado",
    recurso: "campanas", accion: "write",
  },
  {
    method: "GET", path: "/api/v1/mensajeria/consentimientos", scope: "mensajeria:read", manejador: "mensajeriaConsentimientosListar",
    recurso: "contactos", accion: "read",
  },
  {
    method: "POST", path: "/api/v1/mensajeria/consentimientos", scope: "mensajeria:write", manejador: "mensajeriaConsentimientoFijar",
    recurso: "contactos", accion: "write",
  },
  {
    method: "GET", path: "/api/v1/mensajeria/audiencias", scope: "mensajeria:read", manejador: "mensajeriaAudienciasListar",
    recurso: "campanas", accion: "read",
  },
  {
    method: "POST", path: "/api/v1/mensajeria/audiencias", scope: "mensajeria:write", manejador: "mensajeriaAudienciaCrear",
    recurso: "campanas", accion: "write",
  },
  {
    method: "GET", path: "/api/v1/mensajeria/audiencias/{id}/vista-previa", scope: "mensajeria:read", manejador: "mensajeriaAudienciaVistaPrevia",
    recurso: "campanas", accion: "read",
  },
  {
    method: "GET", path: "/api/v1/mensajeria/envios", scope: "mensajeria:read", manejador: "mensajeriaEnviosListar",
    recurso: "campanas", accion: "read",
  },
  {
    method: "GET", path: "/api/v1/mensajeria/campanas", scope: "mensajeria:read", manejador: "mensajeriaCampanasListar",
    recurso: "campanas", accion: "read",
  },
  {
    method: "POST", path: "/api/v1/mensajeria/campanas", scope: "mensajeria:write", manejador: "mensajeriaCampanaCrear",
    recurso: "campanas", accion: "write",
  },
  // Fase 2 de canales: registro público y preflights. Sin secretos, sin gasto y sin `mensajeria:send`.
  {
    method: "GET", path: "/api/v1/mensajeria/canales", scope: "mensajeria:read", manejador: "mensajeriaCanalesListar",
    recurso: "campanas", accion: "read",
  },
  {
    method: "POST", path: "/api/v1/mensajeria/canales", scope: "mensajeria:write", manejador: "mensajeriaCanalRegistrar",
    recurso: "campanas", accion: "write",
  },
  {
    method: "POST", path: "/api/v1/mensajeria/whatsapp/preflight", scope: "mensajeria:read", manejador: "mensajeriaWhatsappPreflight",
    recurso: "campanas", accion: "read",
  },
  {
    method: "POST", path: "/api/v1/mensajeria/meta-ads/preflight", scope: "mensajeria:read", manejador: "mensajeriaMetaAdsPreflight",
    recurso: "campanas", accion: "read",
  },
  {
    method: "GET", path: "/api/v1/usuarios", scope: "users:read", manejador: "usuarioListar",
    recurso: "users", accion: "read",
  },
  {
    method: "POST", path: "/api/v1/usuarios", scope: "users:write", manejador: "usuarioCrear",
    recurso: "users", accion: "write",
  },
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
    case "accesoLogin":
      return login(env, db, request);
    case "accesoLogout":
      return logout(env, db, request);
    case "accesoSesion":
      return sesionActual(env, db, request);
    case "primerAccesoInfo":
      return primerAccesoInfo(env, db, request);
    case "primerAccesoFijar":
      return fijarPasswordInicial(env, db, request);
    case "status":
      return status(env, db, token!);
    case "tenantsListar":
      return listarTenants(env, db, token!);
    case "tenantsCrear":
      return crearTenant(env, db, request, trace, token!);
    case "tenantEstado":
      return cambiarEstadoTenant(env, db, request, parametros.id ?? "", trace, token!);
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
    case "embudoListar":
      return listarEmbudos(env, db, token!);
    case "embudoCrear":
      return crearEmbudo(env, db, request, token!);
    case "embudoFicha":
      return fichaEmbudo(env, db, parametros.id ?? "", token!);
    case "etapaCrear":
      return crearEtapa(env, db, request, parametros.id ?? "", token!);
    case "etapaActualizar":
      return actualizarEtapa(env, db, request, parametros.id ?? "", parametros.etapaId ?? "", token!);
    case "motivoListar":
      return listarMotivos(env, db, token!);
    case "motivoCrear":
      return crearMotivo(env, db, request, token!);
    case "negocioCrear":
      return crearNegocio(env, db, request, token!);
    case "negocioListar":
      return listarNegocios(env, db, url, token!);
    case "negocioFicha":
      return fichaNegocio(env, db, parametros.id ?? "", token!);
    case "negocioMover":
      return moverNegocio(env, db, request, parametros.id ?? "", token!, trace);
    case "negocioMovimientos":
      return movimientosNegocio(env, db, parametros.id ?? "", token!);
    case "negocioGanar":
      return ganarNegocio(env, db, request, parametros.id ?? "", token!, trace);
    case "negocioPerder":
      return perderNegocio(env, db, request, parametros.id ?? "", token!, trace);
    case "negocioReabrir":
      return reabrirNegocio(env, db, request, parametros.id ?? "", token!, trace);
    case "actividadListar":
      return listarActividades(env, db, url, token!);
    case "actividadCrear":
      return crearActividad(env, db, request, token!);
    case "actividadCompletar":
      return completarActividad(env, db, parametros.id ?? "", token!);
    case "calendario":
      return calendario(env, db, url, token!);
    case "secuenciaListar":
      return listarSecuencias(env, db, token!);
    case "secuenciaCrear":
      return crearSecuencia(env, db, request, token!);
    case "pasoCrear":
      return crearPasoSecuencia(env, db, request, parametros.id ?? "", token!);
    case "secuenciaInscribir":
      return inscribirSecuencia(env, db, request, parametros.id ?? "", token!, trace);
    case "inscripcionListar":
      return listarInscripciones(env, db, parametros.id ?? "", token!);
    case "inscripcionDetener":
      return detenerInscripcion(env, db, request, parametros.id ?? "", token!);
    case "usuarioListar":
      return listarUsuarios(env, db, token!);
    case "usuarioCrear":
      return crearUsuario(env, db, request, token!);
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
    case "mensajeriaPlantillasListar":
      return listarPlantillas(env, db, url, token!);
    case "mensajeriaPlantillaCrear":
      return crearPlantilla(env, db, request, token!);
    case "mensajeriaPlantillaEstado":
      return cambiarEstadoPlantilla(env, db, request, parametros.id ?? "", token!);
    case "mensajeriaConsentimientosListar":
      return listarConsentimientos(env, db, url, token!);
    case "mensajeriaConsentimientoFijar":
      return fijarConsentimiento(env, db, request, token!);
    case "mensajeriaAudienciasListar":
      return listarAudiencias(env, db, token!);
    case "mensajeriaAudienciaCrear":
      return crearAudiencia(env, db, request, token!);
    case "mensajeriaAudienciaVistaPrevia":
      return vistaPreviaAudiencia(env, db, parametros.id ?? "", token!);
    case "mensajeriaEnviosListar":
      return listarEnvios(env, db, token!);
    case "mensajeriaCampanasListar":
      return listarCampanas(env, db, token!);
    case "mensajeriaCampanaCrear":
      return crearCampana(env, db, request, token!);
    case "mensajeriaCanalesListar":
      return listarCanales(env, db, token!);
    case "mensajeriaCanalRegistrar":
      return registrarCanal(env, db, request, token!);
    case "mensajeriaWhatsappPreflight":
      return preflightWhatsapp(env, db, request, token!);
    case "mensajeriaMetaAdsPreflight":
      return preflightMetaAds(env, db, request, token!);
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

    const db = createDatabase(env);

    // La interfaz se sirve antes del router de API. Sin sesión válida se entrega la pantalla de
    // acceso; con sesión se entrega el panel del tenant (Fase A visual: replica del archivo 4,
    // con datos demo temporales por decision expresa del dueno). El tablero anterior
    // (paginaKanban) queda en el repo para reconectar sus funciones por fases.
    if (request.method === "GET" && (url.pathname === "/app" || url.pathname === "/app/")) {
      const sesion = await sesionDesdeRequest(request, env, db).catch(() => null);
      return send(new Response(sesion ? paginaTenant : paginaAcceso, {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        },
      }));
    }

    // Super Admin independiente (Fase A visual: replica del archivo 3). Solo la sesion del tenant
    // de plataforma; otra sesion vuelve a /app y sin sesion se entrega el acceso real.
    if (request.method === "GET" && (url.pathname === "/admin" || url.pathname === "/admin/")) {
      const sesion = await sesionDesdeRequest(request, env, db).catch(() => null);
      if (!sesion) {
        return send(new Response(paginaAcceso, {
          status: 200,
          headers: {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "no-store",
            "x-content-type-options": "nosniff",
          },
        }));
      }
      if (!env.LOGIN_TENANT_ID || sesion.tenantId !== env.LOGIN_TENANT_ID) {
        return send(new Response(null, { status: 302, headers: { location: "/app" } }));
      }
      return send(new Response(paginaAdmin, {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        },
      }));
    }

    // Primer acceso: la página no lleva datos; el correo se resuelve con el JWT de Access.
    if (request.method === "GET" && (url.pathname === "/primer-acceso" || url.pathname === "/primer-acceso/")) {
      return send(new Response(paginaPrimerAcceso, {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        },
      }));
    }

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

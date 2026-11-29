export type TenantState = "activo" | "suspendido" | "baja";

export type Metodo = "GET" | "POST" | "PATCH";

export type Manejador =
  | "health"
  | "status"
  | "accesoLogin"
  | "accesoLogout"
  | "accesoSesion"
  | "provision"
  | "suspend"
  | "resume"
  | "deprovision"
  | "businesses"
  | "business"
  | "metrics"
  | "usage"
  | "contactoCrear"
  | "tokenRotar"
  | "tokenRevocar"
  | "webhookEndpoint"
  | "webhookInbound"
  | "outboxRelay"
  | "outboxMetrics"
  | "contactoListar"
  | "contactoFicha"
  | "contactoActualizar"
  | "contactoHistorial"
  | "contactoEtiqueta"
  | "contactoCampo"
  | "contactoDuplicados"
  | "contactoFusionar"
  | "contactoFusionRevertir"
  | "contactoImportar"
  | "contactoExportar"
  | "empresaListar"
  | "empresaCrear"
  | "empresaFicha"
  | "empresaActualizar"
  | "etiquetaListar"
  | "etiquetaCrear"
  | "campoListar"
  | "campoCrear"
  | "eventoSchema"
  | "embudoListar"
  | "embudoCrear"
  | "embudoFicha"
  | "etapaCrear"
  | "etapaActualizar"
  | "motivoListar"
  | "motivoCrear"
  | "negocioCrear"
  | "negocioListar"
  | "negocioFicha"
  | "negocioMover"
  | "negocioMovimientos"
  | "negocioGanar"
  | "negocioPerder"
  | "negocioReabrir"
  | "actividadListar"
  | "actividadCrear"
  | "actividadCompletar"
  | "calendario"
  | "secuenciaListar"
  | "secuenciaCrear"
  | "pasoCrear"
  | "secuenciaInscribir"
  | "inscripcionListar"
  | "inscripcionDetener"
  | "mensajeriaPlantillasListar"
  | "mensajeriaPlantillaCrear"
  | "mensajeriaPlantillaEstado"
  | "mensajeriaConsentimientosListar"
  | "mensajeriaConsentimientoFijar"
  | "mensajeriaAudienciasListar"
  | "mensajeriaAudienciaCrear"
  | "mensajeriaAudienciaVistaPrevia"
  | "mensajeriaCampanasListar"
  | "mensajeriaCampanaCrear";

export type Route = {
  method: Metodo;
  path: string;
  scope: string | null;
  manejador: Manejador;
  // Etapa 2: la puerta RBAC se aplica antes del manejador. `plataforma` reserva la ruta a tokens de
  // servicio, porque las funciones de plataforma leen todos los tenants y un usuario no debe verlas.
  recurso?: import("../lib/rbac").Recurso;
  accion?: import("../lib/rbac").Accion;
  plataforma?: boolean;
};

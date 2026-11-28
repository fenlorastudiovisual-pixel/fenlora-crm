export type TenantState = "activo" | "suspendido" | "baja";

export type Metodo = "GET" | "POST";

export type Manejador =
  | "health"
  | "status"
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
  | "outboxMetrics";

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

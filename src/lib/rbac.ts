// RBAC por recurso + acción + alcance, dentro de un tenant. Los scopes del token gating la puerta
// HTTP; esta matriz decide qué puede hacer un rol ya autenticado dentro del negocio. Es la forma
// adoptada por Twenty/NocoBase y la que Chatwoot separa en planes de pago: aquí se implementa.

export const ROLES = ["dueno", "admin", "vendedor", "agente", "lector"] as const;
export type Rol = (typeof ROLES)[number];

export const RECURSOS = [
  "contactos",
  "empresas",
  "negocios",
  "actividades",
  "cotizaciones",
  "tickets",
  "mensajes",
  "campanas",
  "users",
  "tenants",
  "metricas",
  "usage",
  "eventos",
] as const;
export type Recurso = (typeof RECURSOS)[number];

export const ACCIONES = ["read", "write", "delete", "admin"] as const;
export type Accion = (typeof ACCIONES)[number];

export const ALCANCES = ["own", "team", "tenant"] as const;
export type Alcance = (typeof ALCANCES)[number];

export type Permiso = { recurso: Recurso; accion: Accion; alcance: Alcance };

const TODO: readonly Recurso[] = RECURSOS;

const MATRIZ: Readonly<Record<Rol, readonly Permiso[]>> = {
  dueno: TODO.map((recurso) => ({
    recurso,
    accion: "admin" as Accion,
    alcance: "tenant" as Alcance,
  })),
  admin: TODO.filter((r) => r !== "tenants").map((recurso) => ({
    recurso,
    accion: "admin" as Accion,
    alcance: "tenant" as Alcance,
  })),
  vendedor: [
    ...(["contactos", "empresas", "negocios", "actividades", "cotizaciones", "campanas"] as const).flatMap(
      (recurso) => [
        { recurso, accion: "read" as Accion, alcance: "team" as Alcance },
        { recurso, accion: "write" as Accion, alcance: "team" as Alcance },
      ],
    ),
    { recurso: "tickets", accion: "read", alcance: "team" },
    { recurso: "mensajes", accion: "read", alcance: "team" },
    { recurso: "metricas", accion: "read", alcance: "team" },
  ],
  agente: [
    { recurso: "tickets", accion: "read", alcance: "team" },
    { recurso: "tickets", accion: "write", alcance: "team" },
    { recurso: "mensajes", accion: "read", alcance: "team" },
    { recurso: "mensajes", accion: "write", alcance: "team" },
    { recurso: "contactos", accion: "read", alcance: "team" },
    { recurso: "negocios", accion: "read", alcance: "team" },
  ],
  lector: TODO.filter((r) => r !== "users" && r !== "tenants").map((recurso) => ({
    recurso,
    accion: "read" as Accion,
    alcance: "tenant" as Alcance,
  })),
};

export function esRol(valor: unknown): valor is Rol {
  return typeof valor === "string" && (ROLES as readonly string[]).includes(valor);
}

export function permisoDe(rol: Rol, recurso: Recurso, accion: Accion): Permiso | null {
  return (
    MATRIZ[rol].find((p) => p.recurso === recurso && (p.accion === accion || p.accion === "admin")) ?? null
  );
}

// admin implica write/delete/read; write implica read. Ningún rol sin permiso explícito escala.
export function puede(rol: Rol, recurso: Recurso, accion: Accion, alcance?: Alcance): boolean {
  const permiso = permisoDe(rol, recurso, accion);
  if (!permiso) return false;
  if (!alcance) return true;
  const orden: Record<Alcance, number> = { own: 0, team: 1, tenant: 2 };
  return orden[permiso.alcance] >= orden[alcance];
}

export function alcanceDe(rol: Rol, recurso: Recurso, accion: Accion): Alcance | null {
  return permisoDe(rol, recurso, accion)?.alcance ?? null;
}

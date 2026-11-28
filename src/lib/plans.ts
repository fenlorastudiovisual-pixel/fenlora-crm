// Ultra Admin es un sistema propio del dueño donde se alojan y conectan sus sistemas; no es un
// tercero que fija tarifas. El dueño decide nombre y precio; el CRM administra funciones y topes.
// Funciones y topes confirmados el 28-nov-2026; nombre y precio NO VERIFICADOS aquí: nadie factura
// con los valores de este archivo.

export const PLAN_KEYS = ["inicio", "pro", "equipo"] as const;
export type PlanKey = (typeof PLAN_KEYS)[number];

// Valor heredado: solo puede aparecer en filas anteriores a la migración 0004. Ya no se emite.
export const PROVISIONAL = "provisional_no_acordado";
export const CATALOGO_CONFIRMADO = "confirmado_dueno_2026-11-28";

export const CORE_FEATURES = [
  "contactos",
  "pipeline",
  "metricas_venta",
  "registro_auditoria",
] as const;

export const NEGOTIABLE_FEATURES = [
  "mensajeria_whatsapp",
  "campanas",
  "cotizaciones",
  "automatizaciones",
  "tickets_sla",
  "agente_ia",
  "reporteria_programada",
  "importacion_masiva",
  "nichos",
] as const;

export const ALL_FEATURES = [...CORE_FEATURES, ...NEGOTIABLE_FEATURES] as const;
export type FeatureId = (typeof ALL_FEATURES)[number];

export type Caps = {
  usuarios_max: number;
  numeros_wa: number;
  contactos_max: number;
  mensajes_mes_por_numero: number;
  mensajes_marketing_mes: number;
  tokens_ia_mes: number;
};

type PlanDef = { nombreVisible: string; funciones: readonly FeatureId[] | "todas"; topes: Caps };

export const PLAN_DEFAULTS: Readonly<Record<PlanKey, PlanDef>> = {
  inicio: {
    nombreVisible: "Inicio",
    funciones: ["mensajeria_whatsapp", "cotizaciones", "tickets_sla", "importacion_masiva"],
    topes: {
      usuarios_max: 2,
      numeros_wa: 1,
      contactos_max: 2500,
      mensajes_mes_por_numero: 3000,
      mensajes_marketing_mes: 1500,
      tokens_ia_mes: 300000,
    },
  },
  pro: {
    nombreVisible: "Pro",
    funciones: [
      "mensajeria_whatsapp",
      "cotizaciones",
      "tickets_sla",
      "importacion_masiva",
      "campanas",
      "automatizaciones",
      "reporteria_programada",
      "agente_ia",
    ],
    topes: {
      usuarios_max: 5,
      numeros_wa: 2,
      contactos_max: 10000,
      mensajes_mes_por_numero: 12000,
      mensajes_marketing_mes: 5000,
      tokens_ia_mes: 1200000,
    },
  },
  equipo: {
    nombreVisible: "Equipo",
    funciones: "todas",
    topes: {
      usuarios_max: 12,
      numeros_wa: 4,
      contactos_max: 30000,
      mensajes_mes_por_numero: 40000,
      mensajes_marketing_mes: 15000,
      tokens_ia_mes: 3000000,
    },
  },
};

export function esPlan(valor: unknown): valor is PlanKey {
  return typeof valor === "string" && (PLAN_KEYS as readonly string[]).includes(valor);
}

export function esFuncion(valor: unknown): valor is FeatureId {
  return typeof valor === "string" && (ALL_FEATURES as readonly string[]).includes(valor);
}

export type ValidacionCatalogo =
  | { ok: true }
  | { ok: false; error: "nucleo_incompleto" | "funcion_desconocida" | "forma_invalida" };

// Un catálogo que omita el núcleo se rechaza y conserva el anterior (contrato §7).
export function validarCatalogo(funciones: unknown): ValidacionCatalogo {
  if (!Array.isArray(funciones)) return { ok: false, error: "forma_invalida" };
  const dadas = new Set(funciones);
  if (!CORE_FEATURES.every((f) => dadas.has(f))) return { ok: false, error: "nucleo_incompleto" };
  if (!funciones.every(esFuncion)) return { ok: false, error: "funcion_desconocida" };
  return { ok: true };
}

export function funcionesDe(plan: PlanKey): readonly FeatureId[] {
  const def = PLAN_DEFAULTS[plan];
  return def.funciones === "todas" ? ALL_FEATURES : def.funciones;
}

export function topesDe(plan: PlanKey): Readonly<Caps> {
  return PLAN_DEFAULTS[plan].topes;
}

export type ToposResueltos = { caps: Readonly<Caps>; fuente: "catalogo" | "cache" | "default_mas_bajo"; provenance: string };

const CAP_KEYS = [
  "usuarios_max",
  "numeros_wa",
  "contactos_max",
  "mensajes_mes_por_numero",
  "mensajes_marketing_mes",
  "tokens_ia_mes",
] as const;

// Regla de excepción del contrato §7: ante falla de lectura se usa caché y, si no hay, el nivel más
// bajo. Nunca Infinity, nunca 0: un tope inexistente es un cheque en blanco contra Meta.
export function resolverTopes(opciones: {
  plan: PlanKey;
  catalogo?: unknown;
  cache?: unknown;
}): ToposResueltos {
  const validarTopes = (valor: unknown): valor is Caps => {
    if (typeof valor !== "object" || valor === null) return false;
    const obj = valor as Record<string, unknown>;
    return CAP_KEYS.every((clave) => {
      const n = obj[clave];
      return typeof n === "number" && Number.isFinite(n) && n >= 0;
    });
  };

  if (validarTopes(opciones.catalogo)) {
    return { caps: opciones.catalogo, fuente: "catalogo", provenance: CATALOGO_CONFIRMADO };
  }
  if (validarTopes(opciones.cache)) {
    return { caps: opciones.cache, fuente: "cache", provenance: CATALOGO_CONFIRMADO };
  }
  return { caps: topesDe("inicio"), fuente: "default_mas_bajo", provenance: CATALOGO_CONFIRMADO };
}

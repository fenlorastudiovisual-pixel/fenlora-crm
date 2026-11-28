import { describe, expect, it } from "vitest";
import {
  ALL_FEATURES,
  CORE_FEATURES,
  PLAN_DEFAULTS,
  PLAN_KEYS,
  CATALOGO_CONFIRMADO,
  PROVISIONAL,
  esFuncion,
  esPlan,
  funcionesDe,
  resolverTopes,
  validarCatalogo,
} from "../src/lib/plans";

describe("claves de plan congeladas", () => {
  it("son exactamente tres y no aceptan variantes del POS", () => {
    expect(PLAN_KEYS).toEqual(["inicio", "pro", "equipo"]);
    expect(esPlan("inicio")).toBe(true);
    expect(esPlan("basico")).toBe(false);
    expect(esPlan("Inicio")).toBe(false);
    expect(esPlan(undefined)).toBe(false);
  });

  it("el núcleo nunca se puede apagar", () => {
    expect(CORE_FEATURES).toEqual(["contactos", "pipeline", "metricas_venta", "registro_auditoria"]);
    expect(validarCatalogo(CORE_FEATURES)).toEqual({ ok: true });
    expect(validarCatalogo([])).toEqual({ ok: false, error: "nucleo_incompleto" });
    expect(validarCatalogo(["contactos", "pipeline", "metricas_venta"])).toEqual({
      ok: false,
      error: "nucleo_incompleto",
    });
  });

  it("un id que el CRM no implementa no se guarda", () => {
    expect(validarCatalogo([...CORE_FEATURES, "ifactura"])).toEqual({
      ok: false,
      error: "funcion_desconocida",
    });
    expect(validarCatalogo("todas")).toEqual({ ok: false, error: "forma_invalida" });
    expect(esFuncion("mensajeria_whatsapp")).toBe(true);
  });

  it("equipo significa todas las funciones", () => {
    expect(funcionesDe("equipo")).toEqual(ALL_FEATURES);
    expect(funcionesDe("inicio")).not.toContain("campanas");
    expect(funcionesDe("pro")).toContain("campanas");
  });
});

describe("topes y provenance", () => {
  it("el catálogo confirmado conserva topes positivos y no emite el valor heredado", () => {
    for (const clave of PLAN_KEYS) {
      expect(PLAN_DEFAULTS[clave].topes.usuarios_max).toBeGreaterThan(0);
      expect(PLAN_DEFAULTS[clave].topes.tokens_ia_mes).toBeGreaterThan(0);
    }
    // El literal viejo solo sirve para reconocer filas anteriores a la migración 0004.
    expect(PROVISIONAL).toBe("provisional_no_acordado");
    expect(CATALOGO_CONFIRMADO).toBe("confirmado_dueno_2026-11-28");
  });

  it("usa el catálogo si es válido, luego caché, luego el nivel más bajo, siempre como confirmado", () => {
    const cache = { ...PLAN_DEFAULTS.pro.topes, usuarios_max: 9 };
    expect(resolverTopes({ plan: "equipo", catalogo: PLAN_DEFAULTS.equipo.topes, cache })).toMatchObject({
      fuente: "catalogo",
      provenance: CATALOGO_CONFIRMADO,
    });
    expect(resolverTopes({ plan: "equipo", cache })).toMatchObject({
      fuente: "cache",
      provenance: CATALOGO_CONFIRMADO,
    });
    expect(resolverTopes({ plan: "equipo" })).toMatchObject({
      fuente: "default_mas_bajo",
      provenance: CATALOGO_CONFIRMADO,
    });
  });

  it("nunca devuelve Infinity ni cero aunque el catálogo esté corrupto", () => {
    const resolved = resolverTopes({ plan: "pro", catalogo: { usuarios_max: Infinity }, cache: {} });
    expect(resolved.caps).toEqual(PLAN_DEFAULTS.inicio.topes);
    expect(Number.isFinite(resolved.caps.tokens_ia_mes)).toBe(true);
    expect(resolved.caps.tokens_ia_mes).toBeGreaterThan(0);
  });
});

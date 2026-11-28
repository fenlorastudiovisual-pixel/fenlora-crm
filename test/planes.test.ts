import { describe, expect, it } from "vitest";
import {
  ALL_FEATURES,
  CORE_FEATURES,
  PLAN_DEFAULTS,
  PLAN_KEYS,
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
  it("todos los planes declaran la provenance provisional", () => {
    for (const clave of PLAN_KEYS) {
      expect(PLAN_DEFAULTS[clave].topes.usuarios_max).toBeGreaterThan(0);
      expect(PLAN_DEFAULTS[clave].topes.tokens_ia_mes).toBeGreaterThan(0);
    }
    expect(PROVISIONAL).toBe("provisional_no_acordado");
  });

  it("usa el catálogo si es válido, luego caché, luego el nivel más bajo", () => {
    const cache = { ...PLAN_DEFAULTS.pro.topes, usuarios_max: 9 };
    expect(resolverTopes({ plan: "equipo", catalogo: PLAN_DEFAULTS.equipo.topes, cache }).fuente).toBe("catalogo");
    expect(resolverTopes({ plan: "equipo", cache }).fuente).toBe("cache");
    expect(resolverTopes({ plan: "equipo" }).fuente).toBe("default_mas_bajo");
  });

  it("nunca devuelve Infinity ni cero aunque el catálogo esté corrupto", () => {
    const resolved = resolverTopes({ plan: "pro", catalogo: { usuarios_max: Infinity }, cache: {} });
    expect(resolved.caps).toEqual(PLAN_DEFAULTS.inicio.topes);
    expect(Number.isFinite(resolved.caps.tokens_ia_mes)).toBe(true);
    expect(resolved.caps.tokens_ia_mes).toBeGreaterThan(0);
  });
});

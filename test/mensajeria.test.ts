import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import app, { ROUTES } from "../src/index";
import type { Database } from "../src/lib/db";
import type { Env } from "../src/lib/env";
import type { TokenRecord } from "../src/lib/auth";
import { SCOPES_SESION } from "../src/lib/sessions";
import {
  componentesValidos,
  crearCampana,
  esCanal,
  listarCampanas,
  reglaValida,
  texto,
  transicionValida,
  uuid,
} from "../src/routes/mensajeria";

const leer = (archivo: string) => readFileSync(resolve(import.meta.dirname, "..", archivo), "utf8");

const env: Env = {
  APP_ENV: "test",
  APP_SOURCE: "crm",
  APP_VERSION: "0.0.0-test",
  DATABASE_URL: "postgresql://no.existe.invalid/db",
  TOKEN_PEPPER: "pepper-de-prueba",
};

const token: TokenRecord = {
  id: "t-mensajeria",
  name: "Sesión de prueba",
  kind: "user",
  scopes: ["mensajeria:read", "mensajeria:write"],
  tenantId: "502c83d8-303d-453b-8165-13524fd8fee6",
  userId: "u-mensajeria",
  role: "dueno",
};

const ID = "502c83d8-303d-453b-8165-13524fd8fee6";
const RUTAS_MENSAJERIA = ROUTES.filter((r) => r.path.startsWith("/api/v1/mensajeria"));

// Drizzle solo construye el query; `conTenant` lo ejecuta con batch. Este doble devuelve las filas
// que el handler espera sin abrir base ni red.
type Consulta = {
  from: () => Consulta;
  where: () => Consulta;
  orderBy: () => Consulta;
  limit: () => Consulta;
  offset: () => Consulta;
  returning: () => Consulta;
};

function dbConFilas(filas: unknown[]): Database {
  const consulta: Consulta = {
    from: () => consulta,
    where: () => consulta,
    orderBy: () => consulta,
    limit: () => consulta,
    offset: () => consulta,
    returning: () => consulta,
  };
  return {
    select: () => consulta,
    execute: async () => ({ rows: [] }),
    batch: async () => [{ rows: [] }, filas],
  } as unknown as Database;
}

describe("Fase 1 de mensajería: ninguna ruta de envío", () => {
  it("las quince rutas de mensajería existen y ninguna lleva `mensajeria:send`", () => {
    expect(RUTAS_MENSAJERIA).toHaveLength(15);
    for (const ruta of RUTAS_MENSAJERIA) {
      expect(ruta.scope).toMatch(/^mensajeria:(read|write)$/);
      expect(ruta.scope).not.toBe("mensajeria:send");
      expect(ruta.path).not.toMatch(/enviar|send|disparar/i);
    }
  });

  it("el usuario del tablero recibe read/write, nunca send", () => {
    expect(SCOPES_SESION).toContain("mensajeria:read");
    expect(SCOPES_SESION).toContain("mensajeria:write");
    expect(SCOPES_SESION).not.toContain("mensajeria:send");
  });

  it("los módulos no importan ni escriben en la tabla de envíos", () => {
    // El adaptador de Fase 2 menciona la tabla en un comentario para declarar que no la toca;
    // la comprobación estricta del literal se conserva para el módulo original de Fase 1.
    expect(leer("src/routes/mensajeria.ts")).not.toContain("mensajeria_envios");
    for (const archivo of [
      "src/routes/mensajeria.ts",
      "src/routes/mensajeria-whatsapp.ts",
      "src/routes/mensajeria-meta-ads.ts",
    ]) {
      const codigo = leer(archivo);
      expect(codigo).not.toContain("mensajeriaEnvios");
      expect(codigo).not.toContain("proveedorId");
      expect(codigo).not.toContain("proveedor_id");
      expect(codigo).not.toContain("mensajeria:send");
      expect(codigo).not.toContain("graph.facebook.com");
      // La auditoría solo guarda referencias: ningún body de mensaje sale del CRM.
      expect(codigo).not.toMatch(/cuerpo_del_mensaje|message_body/i);
    }
  });

  it("el módulo de envíos es solo lectura: ninguna escritura sobre la tabla", () => {
    const codigo = leer("src/routes/mensajeria-envios.ts");
    expect(codigo).not.toMatch(/\binsert\s*\(|\bupdate\s*\(|\bdelete\s*\(/);
    expect(codigo).not.toContain("mensajeria:send");
    expect(codigo).not.toContain("graph.facebook.com");
  });

  it("el contrato OpenAPI no publica envío ni scope de envío", () => {
    const spec = leer("openapi/openapi.yaml");
    expect(spec).not.toContain("mensajeria:send");
    expect(spec).not.toMatch(/^\s+\/api\/v1\/mensajeria\/.*\/enviar$/m);
    expect(spec).toContain("envios_habilitados=false");
  });
});

describe("puerta HTTP sin credencial", () => {
  const casos = [
    ["GET", "/api/v1/mensajeria/plantillas"],
    ["POST", "/api/v1/mensajeria/plantillas"],
    ["PATCH", `/api/v1/mensajeria/plantillas/${ID}/estado`],
    ["GET", "/api/v1/mensajeria/consentimientos"],
    ["POST", "/api/v1/mensajeria/consentimientos"],
    ["GET", "/api/v1/mensajeria/audiencias"],
    ["POST", "/api/v1/mensajeria/audiencias"],
    ["GET", `/api/v1/mensajeria/audiencias/${ID}/vista-previa`],
    ["GET", "/api/v1/mensajeria/campanas"],
    ["POST", "/api/v1/mensajeria/campanas"],
  ] as const;

  for (const [method, path] of casos) {
    it(`${method} ${path} responde 401 sin credencial`, async () => {
      const res = await app.fetch(
        new Request(`https://crm.fenloravisual.com${path}`, {
          method,
          headers: method === "POST" || method === "PATCH" ? { "content-type": "application/json" } : {},
          body: method === "POST" || method === "PATCH" ? "{}" : undefined,
        }),
        env,
      );
      expect(res.status).toBe(401);
      expect(await res.json()).toMatchObject({ ok: false, error: "token_invalido" });
    });
  }
});

describe("validación estricta de Fase 1", () => {
  it("esCanal solo acepta los dos canales acordados", () => {
    expect(esCanal("whatsapp")).toBe(true);
    expect(esCanal("meta_ads")).toBe(true);
    expect(esCanal("meta ads")).toBe(false);
    expect(esCanal("email")).toBe(false);
    expect(esCanal(42)).toBe(false);
  });

  it("reglaValida rechaza claves arbitrarias y tipos sueltos", () => {
    expect(reglaValida({ canal: "whatsapp", con_telefono: true })).toBe(true);
    expect(reglaValida({ etapas: ["nuevo"], con_consentimiento: false })).toBe(true);
    expect(reglaValida({})).toBe(true);
    expect(reglaValida({ sql: "drop table contactos" })).toBe(false);
    expect(reglaValida({ canal: "sms" })).toBe(false);
    expect(reglaValida({ con_telefono: "si" })).toBe(false);
    expect(reglaValida({ etapas: [1, 2] })).toBe(false);
    expect(reglaValida([])).toBe(false);
    expect(reglaValida(null)).toBe(false);
  });

  it("transicionValida sigue el orden de aprobación de Meta", () => {
    expect(transicionValida("borrador", "enviada")).toBe(true);
    expect(transicionValida("enviada", "aprobada")).toBe(true);
    expect(transicionValida("borrador", "aprobada")).toBe(false);
    expect(transicionValida("aprobada", "borrador")).toBe(false);
    expect(transicionValida("expirada", "aprobada")).toBe(false);
    expect(transicionValida("desconocido", "aprobada")).toBe(false);
  });

  it("componentesValidos solo admite las dos variables declaradas", () => {
    expect(componentesValidos([])).toBe(true);
    expect(componentesValidos([{ type: "body", text: "Hola {{nombre_cliente}} de {{nombre_negocio}}" }])).toBe(true);
    expect(componentesValidos([{ text: "Hola {{telefono}}" }])).toBe(false);
    expect(componentesValidos([{ text: 42 }])).toBe(false);
    expect(componentesValidos(["texto"])).toBe(false);
  });

  it("uuid y texto acotan la entrada", () => {
    expect(uuid(ID)).toBe(ID);
    expect(uuid("no-es-uuid")).toBeNull();
    expect(uuid(undefined)).toBeNull();
    expect(texto("  hola  ", 10)).toBe("hola");
    expect(texto("   ", 10)).toBeNull();
    expect(texto("x".repeat(11), 10)).toBeNull();
  });
});

describe("respuestas sin envíos", () => {
  it("listarCampanas responde envios_habilitados=false sobre datos reales del tenant", async () => {
    const res = await listarCampanas(env, dbConFilas([]), token);
    expect(res.status).toBe(200);
    const cuerpo = (await res.json()) as {
      ok: boolean;
      campanas: unknown[];
      envios_habilitados: boolean;
    };
    expect(cuerpo.ok).toBe(true);
    expect(cuerpo.campanas).toEqual([]);
    expect(cuerpo.envios_habilitados).toBe(false);
  });

  it("crearCampana rechaza una plantilla que no esté aprobada", async () => {
    const request = new Request("https://crm.fenloravisual.com/api/v1/mensajeria/campanas", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        canal: "whatsapp",
        nombre: "Prueba sin envío",
        plantilla_id: ID,
      }),
    });
    const res = await crearCampana(env, dbConFilas([{ estado: "borrador" }]), request, token);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false, error: "plantilla_no_aprobada" });
  });
});

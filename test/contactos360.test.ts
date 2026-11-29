import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { load } from "js-yaml";
import { splitStatements } from "../scripts/sql-split.mjs";
import { ROUTES, allowedMethods } from "../src/index";
import type { Env } from "../src/lib/env";
import { EVENTOS, SCHEMA_BASE } from "../src/lib/events";
import { esEventoConEsquema, esquemaDe } from "../src/lib/event-schemas";
import { esquemaEvento } from "../src/routes/contactos360";

const leer = (archivo: string) => readFileSync(resolve(import.meta.dirname, "..", archivo), "utf8");

const entornoPrueba = {
  APP_ENV: "test",
  APP_SOURCE: "test",
  APP_VERSION: "test",
  DATABASE_URL: "",
  TOKEN_PEPPER: "",
} as Env;

describe("migración 0005 · contactos 360", () => {
  const sql = leer("migrations/0005_contactos360.sql");
  const sentencias = splitStatements(sql);
  const tablas = [
    "etiquetas", "contacto_etiquetas", "campos", "campo_valores",
    "contacto_historial", "contacto_fusiones",
  ];

  it("se parte en sentencias completas y crea las seis tablas nuevas", () => {
    expect(sentencias.length).toBeGreaterThan(10);
    for (const sentencia of sentencias) expect(sentencia.trim().length).toBeGreaterThan(0);
    for (const tabla of tablas) expect(sql).toContain(`create table if not exists ${tabla} (`);
    expect(sql).toContain("add column if not exists duplicado_de uuid references contactos(id)");
  });

  it("toda tabla nueva lleva tenant_id y RLS en cuatro operaciones", () => {
    for (const tabla of tablas) {
      const inicio = sql.indexOf(`create table if not exists ${tabla} (`);
      const fin = sql.indexOf("\n);", inicio);
      expect(inicio).toBeGreaterThan(-1);
      expect(sql.slice(inicio, fin)).toContain("tenant_id");
    }
    for (const operacion of ["for select", "for insert", "for update", "for delete"]) {
      expect(sql).toContain(operacion);
    }
    expect(sql).toContain("foreach t in array array[");
    for (const tabla of tablas) expect(sql).toContain(`'${tabla}'`);
    expect(sql).toContain("nullif(current_setting($x$app.tenant_id$x$, true), $x$$x$)::uuid");
    expect(sql).toContain("enable row level security");
  });

  it("no concede DELETE ni TRUNCATE a crm_app", () => {
    const sinComentarios = sql
      .split("\n")
      .filter((linea) => !linea.trimStart().startsWith("--"))
      .join("\n");
    expect(sinComentarios).not.toMatch(/grant[^;]*\bdelete\b[^;]*\bto\s+crm_app\b/i);
    expect(sinComentarios).not.toMatch(/grant[^;]*\btruncate\b[^;]*\bto\s+crm_app\b/i);
    expect(sql).toContain("revoke delete, truncate on");
  });

  it("la importación es nominal, acotada a 500 filas y auditada", () => {
    expect(sql).toContain("create or replace function crm_importar_contactos(");
    expect(sql).toContain("set search_path = public");
    expect(sql).toContain("jsonb_typeof(p_filas) <> 'array'");
    expect(sql).toContain("jsonb_array_length(p_filas) > 500");
    expect(sql).toContain("raise exception 'lote_demasiado_grande'");
    expect(sql).toContain("on conflict (tenant_id, external_ref) do nothing");
    expect(sql).toContain("insert into audit_log");
    expect(sql).toContain("revoke all on function crm_importar_contactos(uuid, jsonb, text) from public");
    expect(sql).toContain("grant execute on function crm_importar_contactos(uuid, jsonb, text) to crm_app");
  });

  it("no introduce precios ni tarifas de terceros", () => {
    expect(sql).not.toMatch(/79\.?000|149\.?000|279\.?000/);
    expect(sql).not.toMatch(/COP\s*\d/);
  });
});

describe("espejo Drizzle de la etapa 2", () => {
  it("expone las tablas, la fusión reversible y los campos tipados", () => {
    const esquema = leer("src/db/schema.ts");
    for (const tabla of [
      "etiquetas", "contacto_etiquetas", "campos", "campo_valores", "contacto_historial", "contacto_fusiones",
    ]) {
      expect(esquema).toMatch(new RegExp(`pgTable\\(\\s*"${tabla}"`));
    }
    expect(esquema).toContain('duplicadoDe: uuid("duplicado_de")');
    expect(esquema).toContain('activo: boolean("activo")');
    expect(esquema).toContain('numeric("valor_numero")');
    expect(esquema).toContain('revertidaAt: timestamp("revertida_at"');
  });
});

describe("esquemas públicos de eventos", () => {
  it("los 14 tipos declarados tienen esquema y envelope versionado", () => {
    expect(EVENTOS).toHaveLength(14);
    for (const tipo of EVENTOS) {
      expect(esEventoConEsquema(tipo)).toBe(true);
      const esquema = esquemaDe(tipo) as {
        required: string[];
        description: string;
        properties: { type: { const?: string }; schema_url: { type: string }; data: { required: string[] } };
      };
      expect(esquema.required).toContain("event_id");
      expect(esquema.required).toContain("schema_url");
      expect(esquema.properties.type.const).toBe(tipo);
      expect(esquema.description).toContain(`${SCHEMA_BASE}/v1/${tipo}.json`);
      expect(esquema.properties.data.required.length).toBeGreaterThan(0);
    }
    expect(esEventoConEsquema("evento_inexistente")).toBe(false);
  });

  it("el endpoint público devuelve el esquema y rechaza tipos desconocidos", async () => {
    const respuesta = esquemaEvento(entornoPrueba, "contact.updated");
    expect(respuesta.status).toBe(200);
    const cuerpo = (await respuesta.json()) as { title: string; properties: { type: { const: string } } };
    expect(cuerpo.properties.type.const).toBe("contact.updated");
    expect(esquemaEvento(entornoPrueba, "no.existe").status).toBe(404);
  });
});

describe("superficie HTTP de contactos 360", () => {
  const ruta = (method: string, path: string) => ROUTES.find((r) => r.method === method && r.path === path);

  it("declara las rutas nuevas con su puerta RBAC", () => {
    expect(ROUTES).toHaveLength(79);
    expect(ruta("GET", "/api/v1/contactos")?.scope).toBe("contactos:read");
    expect(ruta("GET", "/api/v1/contactos")?.recurso).toBe("contactos");
    expect(ruta("PATCH", "/api/v1/contactos/{id}")?.accion).toBe("write");
    expect(ruta("GET", "/api/v1/empresas")?.recurso).toBe("empresas");
    expect(ruta("POST", "/api/v1/contactos/importar")?.scope).toBe("contactos:write");
    expect(ruta("GET", "/schemas/events/v1/{tipo}.json")?.scope).toBeNull();
  });

  it("las rutas estáticas preceden al parámetro {id} y los sufijos se validan", () => {
    const estatica = ROUTES.findIndex((r) => r.path === "/api/v1/contactos/duplicados");
    const dinamica = ROUTES.findIndex((r) => r.path === "/api/v1/contactos/{id}");
    expect(estatica).toBeGreaterThan(-1);
    expect(dinamica).toBeGreaterThan(-1);
    expect(estatica).toBeLessThan(dinamica);
    expect(allowedMethods("/api/v1/contactos/00000000-0000-4000-8000-000000000000")).toBe("GET, PATCH");
    expect(allowedMethods("/schemas/events/v1/contact.updated.json")).toBe("GET");
    expect(allowedMethods("/schemas/events/v1/contact.updated.xml")).toBe("");
  });

  it("el despachador conoce todos los manejadores nuevos", () => {
    const worker = leer("src/index.ts");
    const manejadores = [
      "contactoListar", "contactoFicha", "contactoActualizar", "contactoHistorial",
      "contactoEtiqueta", "contactoCampo", "contactoDuplicados", "contactoFusionar",
      "contactoFusionRevertir", "contactoImportar", "contactoExportar",
      "empresaListar", "empresaCrear", "empresaFicha", "empresaActualizar",
      "etiquetaListar", "etiquetaCrear", "campoListar", "campoCrear", "eventoSchema",
    ];
    for (const manejador of manejadores) {
      expect(ROUTES.some((r) => r.manejador === manejador)).toBe(true);
      expect(worker).toContain(`case "${manejador}"`);
    }
  });
});

describe("contrato OpenAPI de la etapa 2", () => {
  it("el YAML es válido, sin claves duplicadas, y publica método y ruta de cada ROUTE", () => {
    const documento = load(leer("openapi/openapi.yaml")) as {
      paths: Record<string, Record<string, unknown>>;
      components: { schemas: Record<string, unknown>; responses: Record<string, unknown> };
    };
    expect(Object.keys(documento.paths)).toHaveLength(63);
    for (const r of ROUTES) {
      const metodos = documento.paths[r.path];
      expect(metodos, `falta el path ${r.path}`).toBeDefined();
      expect(metodos[r.method.toLowerCase()], `falta ${r.method} ${r.path}`).toBeDefined();
    }
    expect(documento.paths["/schemas/events/v1/{tipo}.json"]?.get).toBeDefined();
    expect(documento.components.schemas.ContactoRequest).toBeDefined();
    expect(documento.components.responses.BaseInaccesible).toBeDefined();
  });
});

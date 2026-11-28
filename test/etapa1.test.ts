import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { splitStatements } from "../scripts/sql-split.mjs";
import { ROUTES, allowedMethods } from "../src/index";
import { jsonBody } from "../src/lib/http";
import { PERIODOS, periodoDe } from "../src/routes/platform";

const leer = (archivo: string) => readFileSync(resolve(import.meta.dirname, "..", archivo), "utf8");

describe("migración de tenencia", () => {
  const sql = leer("migrations/0001_tenancy.sql");
  const sentencias = splitStatements(sql);

  it("se parte en sentencias completas", () => {
    expect(sentencias.length).toBeGreaterThan(30);
    for (const s of sentencias) expect(s.trim().length).toBeGreaterThan(0);
  });

  it("crea todas las tablas de la taxonomía de la etapa 1", () => {
    for (const tabla of [
      "tenants", "plan_catalog", "usage", "users", "empresas", "contactos",
      "negocios", "actividades", "cotizaciones", "tickets", "mensajes",
      "campanas", "eventos_outbox",
    ]) {
      expect(sql).toContain(`create table if not exists ${tabla} (`);
    }
  });

  it("toda tabla de cliente tiene tenant_id y cuatro operaciones cubiertas", () => {
    const tablas = [
      "tenants", "usage", "users", "empresas", "contactos", "negocios", "actividades",
      "cotizaciones", "tickets", "mensajes", "campanas", "eventos_outbox",
    ];
    for (const tabla of tablas) {
      const inicio = sql.indexOf(`create table if not exists ${tabla} (`);
      const fin = sql.indexOf("\n);", inicio);
      expect(inicio).toBeGreaterThan(-1);
      expect(sql.slice(inicio, fin)).toContain("tenant_id");
    }
    // Las cuatro políticas se generan en un bucle, así que se cuentan en el texto, no por sentencia.
    for (const operacion of ["for select", "for insert", "for update", "for delete"]) {
      expect(sql).toContain(operacion);
    }
    expect((sql.match(/create policy/gi) ?? []).length).toBeGreaterThanOrEqual(9);
    expect(sql).toContain("nullif(current_setting($x$app.tenant_id$x$, true), $x$$x$)::uuid");
    expect(sql).toContain("enable row level security");
    expect(sentencias.some((s) => s.includes("foreach t in array array["))).toBe(true);
  });

  it("las funciones de plataforma son nominales y con search_path fijo", () => {
    for (const funcion of [
      "crm_touch_token", "crm_provision_tenant", "crm_set_tenant_estado", "crm_tenant_estado",
      "crm_platform_businesses", "crm_platform_business", "crm_platform_metrics", "crm_platform_usage",
    ]) {
      expect(sql).toContain(`function ${funcion}(`);
      expect(sql).toContain("security definer");
    }
    expect(sentencias.filter((s) => s.includes("set search_path = public")).length).toBeGreaterThanOrEqual(8);
    for (const funcion of [
      "crm_touch_token(uuid)",
      "crm_provision_tenant(uuid, text, text, text, text, text)",
      "crm_set_tenant_estado(uuid, text, text)",
      "crm_tenant_estado(uuid)",
      "crm_platform_businesses()",
      "crm_platform_business(text)",
      "crm_platform_metrics(text)",
      "crm_platform_usage(text)",
    ]) {
      expect(sql).toContain(`revoke all on function ${funcion} from public`);
      expect(sql).toContain(`grant execute on function ${funcion} to crm_app`);
    }
  });

  it("la puerta RLS exige cuatro operaciones y GRANTs, no solo una política", () => {
    const gate = leer("scripts/check-rls.mjs");
    for (const operacion of ["n_select", "n_insert", "n_update", "n_delete"]) {
      expect(gate).toContain(operacion);
    }
    // UPDATE es 'w' en pg_policy.polcmd, no 'u': si se cambia, la puerta da falsos "falta política UPDATE".
    expect(gate).toContain("p.polcmd in ('w', '*')) as n_update");
    for (const permiso of ["grant_select", "grant_insert", "grant_update", "grant_delete", "grant_truncate"]) {
      expect(gate).toContain(permiso);
    }
    expect(gate).toContain("has_function_privilege('public', p.oid, 'EXECUTE')");
    expect(gate).toContain("rolbypassrls");
  });

  it("no concede DELETE: la baja es lógica", () => {
    expect(sql).toContain("revoke delete, truncate on tenants");
    // Los comentarios dicen "DELETE" cerca de un GRANT; se descartan antes de medir.
    const sinComentarios = sql
      .split("\n")
      .filter((linea) => !linea.trimStart().startsWith("--"))
      .join("\n");
    expect(sinComentarios).not.toMatch(/grant[^;]*\bdelete\b[^;]*\bto\s+crm_app\b/i);
    expect(sinComentarios).not.toMatch(/grant[^;]*\btruncate\b[^;]*\bto\s+crm_app\b/i);
  });

  it("los cambios de estado son idempotentes", () => {
    expect(sql).toContain("'idempotente', true");
    expect(sql).toContain("'idempotente', false");
    expect(sql).toContain("v_antes = v_despues");
  });

  it("los topes iniciales están en la base, no en un precio inventado", () => {
    expect(sql).toContain("'provisional_no_acordado'");
    expect(sql).toContain('"tokens_ia_mes":300000');
    expect(sql).not.toContain("79000");
    expect(sql).not.toContain("149000");
  });

  it("la migración 0004 confirma catálogo sin fijar tarifas", () => {
    const confirmada = leer("migrations/0004_catalogo_confirmado.sql");
    expect(confirmada).toContain("'confirmado_dueno_2026-11-28'");
    expect(confirmada).toContain("where plan_provenance = 'provisional_no_acordado'");
    expect(confirmada).toContain("where provenance = 'provisional_no_acordado'");
    expect(confirmada).not.toMatch(/79\.?000|149\.?000|279\.?000/);
  });
});

describe("contrato HTTP de la etapa 1", () => {
  it("declara las rutas de la etapa 1 con sus scopes", () => {
    expect(ROUTES.length).toBeGreaterThanOrEqual(10);
    expect(ROUTES.find((r) => r.path === "/api/v1/provision")?.scope).toBe("tenant:admin");
    expect(ROUTES.find((r) => r.path === "/api/metrics")?.scope).toBe("metrics:read");
    expect(ROUTES.find((r) => r.path === "/api/usage")?.scope).toBe("usage:read");
  });

  it("reconoce parámetros de ruta para el método correcto", () => {
    expect(allowedMethods("/api/businesses/negocio-1")).toBe("GET");
    expect(allowedMethods("/api/v1/provision")).toBe("POST");
    expect(allowedMethods("/api/no-existe")).toBe("");
  });

  it("el OpenAPI publica las mismas rutas", () => {
    const spec = leer("openapi/openapi.yaml");
    for (const r of ROUTES) {
      const ruta = r.path.replace("{external_ref}", "{external_ref}");
      expect(spec).toContain(`  ${ruta}:`);
    }
    expect(spec).toContain("confirmado_dueno_2026-11-28");
    expect(spec).toContain("NO VERIFICADAS");
  });

  it("los períodos son los del contrato", () => {
    expect(PERIODOS).toEqual(["today", "month", "7d", "30d", "90d", "all"]);
    expect(periodoDe(new URL("https://x/api/metrics"))).toBe("month");
    expect(periodoDe(new URL("https://x/api/metrics?period=7d"))).toBe("7d");
    expect(periodoDe(new URL("https://x/api/metrics?period=anual"))).toBeNull();
  });
});

describe("cuerpo acotado", () => {
  it("acepta un objeto y rechaza arrays, escalares y JSON roto", async () => {
    const obj = await jsonBody(new Request("https://x/y", { method: "POST", body: '{"a":1}' }));
    expect(obj.ok).toBe(true);
    const arr = await jsonBody(new Request("https://x/y", { method: "POST", body: "[1,2]" }));
    expect(arr).toEqual({ ok: false, error: "cuerpo_debe_ser_objeto" });
    const malo = await jsonBody(new Request("https://x/y", { method: "POST", body: "{" }));
    expect(malo).toEqual({ ok: false, error: "json_invalido" });
  });

  it("rechaza un cuerpo más grande del límite", async () => {
    const grande = JSON.stringify({ dato: "x".repeat(20_000) });
    const res = await jsonBody(new Request("https://x/y", { method: "POST", body: grande }));
    expect(res).toEqual({ ok: false, error: "cuerpo_demasiado_grande" });
  });
});

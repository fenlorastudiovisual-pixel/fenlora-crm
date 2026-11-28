import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { splitStatements } from "../scripts/sql-split.mjs";
import { ROUTES, allowedMethods } from "../src/index";
import type { Env } from "../src/lib/env";
import { flagActivo } from "../src/lib/flags";
import { claveValida } from "../src/lib/idempotencia";
import { limiteDe } from "../src/lib/rate-limit";
import { puede } from "../src/lib/rbac";
import { tokenCrudo } from "../src/lib/tokens";

const leer = (archivo: string) => readFileSync(resolve(import.meta.dirname, "..", archivo), "utf8");
const entorno = (extra: Partial<Env> = {}) =>
  ({
    APP_ENV: "test",
    APP_SOURCE: "test",
    APP_VERSION: "0.2.0-etapa2",
    DATABASE_URL: "postgres://ejemplo",
    TOKEN_PEPPER: "pepper-de-prueba",
    ...extra,
  }) as Env;

describe("migración aditiva de la etapa 2", () => {
  const sql = leer("migrations/0002_plataforma.sql");
  const sentencias = splitStatements(sql);

  it("se parte en sentencias completas y es reejecutable", () => {
    expect(sentencias.length).toBeGreaterThanOrEqual(10);
    for (const s of sentencias) expect(s.trim().length).toBeGreaterThan(0);
    expect(sql).toContain("alter table api_tokens add column if not exists user_id uuid");
    expect(sql).toContain("create table if not exists idempotency_keys");
    expect(sql).toContain("create table if not exists rate_limits");
    expect(sql).not.toMatch(/create table (?!if not exists)/i);
    expect((sql.match(/create or replace function/gi) ?? []).length).toBe(2);
  });

  it("cubre RLS y GRANTs de las tablas nuevas sin conceder DELETE ni TRUNCATE", () => {
    expect(sql).toContain("array['idempotency_keys','rate_limits']");
    for (const operacion of ["for select", "for insert", "for update", "for delete"]) {
      expect(sql).toContain(operacion);
    }
    expect(sql).toContain(
      "tenant_id = nullif(current_setting($x$app.tenant_id$x$, true), $x$$x$)::uuid",
    );
    expect(sql).toContain("locked_at     timestamptz not null default now()");
    expect(sql).toContain("grant select, insert, update on idempotency_keys, rate_limits to crm_app");
    expect(sql).toContain("revoke delete, truncate on idempotency_keys, rate_limits from crm_app");
  });

  it("las funciones de tokens son nominales, con search_path fijo y sin EXECUTE a PUBLIC", () => {
    for (const firma of [
      "crm_rotate_api_token(text, text, text, text)",
      "crm_revoke_api_token(uuid, uuid, uuid, text)",
    ]) {
      expect(sql).toContain(`revoke all on function ${firma} from public`);
      expect(sql).toContain(`grant execute on function ${firma} to crm_app`);
    }
    expect(sentencias.filter((s) => s.includes("set search_path = public")).length).toBeGreaterThanOrEqual(2);
    expect(sentencias.filter((s) => s.includes("security definer")).length).toBeGreaterThanOrEqual(2);
  });

  it("la rotación revoca y crea en la misma función y audita ambos tokens", () => {
    expect(sql).toContain("update api_tokens set revoked_at = now()");
    expect(sql).toContain("insert into api_tokens (name, kind, scopes, token_hash, tenant_id, user_id)");
    expect(sql).toContain("'token_rotado'");
    expect(sql).toContain("'token_revocado'");
    expect(sql).toContain("p_id = p_current_id");
    expect(sql).toContain("tenant_id is not distinct from p_tenant_id");
  });

  it("la puerta check-rls conoce las funciones nuevas", () => {
    const gate = leer("scripts/check-rls.mjs");
    expect(gate).toContain('crm_rotate_api_token: "crm_rotate_api_token(text, text, text, text)"');
    expect(gate).toContain('crm_revoke_api_token: "crm_revoke_api_token(uuid, uuid, uuid, text)"');
  });

  it("el espejo Drizzle conserva las columnas y tablas de la migración", () => {
    const esquema = leer("src/db/schema.ts");
    for (const nombre of ["idempotencyKeys", "rateLimits", "userId: uuid(\"user_id\")"]) {
      expect(esquema).toContain(nombre);
    }
  });
});

describe("kill switches de la etapa 2", () => {
  it("los canales de entrega empiezan apagados y no afectan a autorización", () => {
    const env = entorno();
    expect(flagActivo(env, "outbox_relay")).toBe(false);
    expect(flagActivo(env, "webhooks_salientes")).toBe(false);
    expect(flagActivo(env, "idempotencia")).toBe(true);
    expect(flagActivo(env, "rate_limit")).toBe(true);
    expect(flagActivo(env, "rotacion_tokens")).toBe(true);
  });

  it("acepta on/off explícitos sin deploy y un valor inválido no activa nada", () => {
    expect(flagActivo(entorno({ FEATURE_OUTBOX_RELAY: "on" }), "outbox_relay")).toBe(true);
    expect(flagActivo(entorno({ FEATURE_IDEMPOTENCIA: "OFF" }), "idempotencia")).toBe(false);
    expect(flagActivo(entorno({ FEATURE_RATE_LIMIT: "quizas" }), "rate_limit")).toBe(true);
    expect(flagActivo(entorno({ FEATURE_WEBHOOKS_SALIENTES: "1" }), "webhooks_salientes")).toBe(true);
  });
});

describe("idempotencia y límite de escritura", () => {
  it("acepta claves acotadas y rechaza las que podrían colisionar con rutas", () => {
    expect(claveValida("abc-123_4.5:6")).toBe(true);
    expect(claveValida("a".repeat(200))).toBe(true);
    expect(claveValida("")).toBe(false);
    expect(claveValida("a".repeat(201))).toBe(false);
    expect(claveValida("clave con espacio")).toBe(false);
    expect(claveValida("clave/con barra")).toBe(false);
  });

  it("los topes por defecto son explícitos y se pueden overrides con variable de entorno", () => {
    expect(limiteDe({}, "write_minuto")).toBe(60);
    expect(limiteDe({}, "read_minuto")).toBe(300);
    expect(limiteDe({ RATE_LIMIT_WRITES: "25" }, "write_minuto")).toBe(25);
    expect(limiteDe({ RATE_LIMIT_READS: "0" }, "read_minuto")).toBe(300);
  });
});

describe("credenciales", () => {
  it("la clave nueva sale con prefijo y es distinta en cada rotación", () => {
    const a = tokenCrudo();
    const b = tokenCrudo();
    expect(a).toMatch(/^crm_[A-Za-z0-9_-]+$/);
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThan(30);
  });
});

describe("enforcement de RBAC en el contrato HTTP", () => {
  it("toda ruta autenticada declara recurso y acción", () => {
    for (const ruta of ROUTES) {
      if (!ruta.scope) continue;
      expect(ruta.recurso).toBeTruthy();
      expect(ruta.accion).toBeTruthy();
    }
  });

  it("las lecturas de plataforma son solo de servicio; las escrituras de negocio no", () => {
    for (const path of ["/api/status", "/api/businesses", "/api/metrics", "/api/usage"]) {
      expect(ROUTES.find((r) => r.path === path)?.plataforma).toBe(true);
    }
    for (const path of ["/api/v1/contactos", "/api/v1/tokens/rotate", "/api/v1/tokens/revoke"]) {
      expect(ROUTES.find((r) => r.path === path)?.plataforma).toBeFalsy();
    }
  });

  it("un dueño pasa todas las puertas nuevas y un lector no escala a usuarios", () => {
    const contacto = ROUTES.find((r) => r.path === "/api/v1/contactos")!;
    const rotar = ROUTES.find((r) => r.path === "/api/v1/tokens/rotate")!;
    expect(puede("dueno", contacto.recurso!, contacto.accion!)).toBe(true);
    expect(puede("vendedor", contacto.recurso!, contacto.accion!)).toBe(true);
    expect(puede("lector", contacto.recurso!, contacto.accion!)).toBe(false);
    expect(puede("lector", rotar.recurso!, rotar.accion!)).toBe(false);
    expect(puede("admin", rotar.recurso!, rotar.accion!)).toBe(true);
  });

  it("una clave en curso devuelve 409 con Retry-After en vez de repetir el efecto", () => {
    const worker = leer("src/index.ts");
    expect(worker).toContain("idempotencia_en_curso");
    expect(worker).toContain('headers.set("retry-after", "1")');
    expect(worker).toContain("x-ratelimit-scope");
  });

  it("las rutas nuevas se reconocen por método", () => {
    expect(allowedMethods("/api/v1/contactos")).toBe("POST, GET");
    expect(allowedMethods("/api/v1/tokens/rotate")).toBe("POST");
    expect(allowedMethods("/api/v1/tokens/revoke")).toBe("POST");
  });
});

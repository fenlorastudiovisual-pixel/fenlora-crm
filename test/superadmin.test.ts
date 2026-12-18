import { describe, expect, it } from "vitest";
import { ROUTES } from "../src/index";
import { cambiarEstadoTenant, listarTenants } from "../src/routes/tenancy";
import type { Database } from "../src/lib/db";
import type { Env } from "../src/lib/env";
import type { TokenRecord } from "../src/lib/auth";
import { SCOPES_SESION } from "../src/lib/sessions";

const TENANT_PLATAFORMA = "502c83d8-303d-453b-8165-13524fd8fee6";

const env: Env = {
  APP_ENV: "test",
  APP_SOURCE: "crm",
  APP_VERSION: "0.0.0-test",
  DATABASE_URL: "postgresql://no.existe.invalid/db",
  TOKEN_PEPPER: "pepper-de-prueba",
  LOGIN_TENANT_ID: TENANT_PLATAFORMA,
};

function tokenDe(tenantId: string): TokenRecord {
  return {
    id: "t-superadmin",
    name: "Sesión de prueba",
    kind: "user",
    scopes: ["tenants:read"],
    tenantId,
    userId: "u-superadmin",
    role: "dueno",
  };
}

function dbFake(filas: unknown[]) {
  let llamadas = 0;
  const db = {
    execute: async () => {
      llamadas += 1;
      return { rows: filas };
    },
  } as unknown as Database;
  return { db, llamadas: () => llamadas };
}

describe("consola Super Admin: lista de tenants de solo lectura", () => {
  it("la ruta existe con scope de lectura y la sesión nunca recibe tenant:admin", () => {
    const ruta = ROUTES.find((r) => r.path === "/api/v1/tenants");
    expect(ruta).toBeDefined();
    expect(ruta?.method).toBe("GET");
    expect(ruta?.scope).toBe("tenants:read");
    expect(ruta?.recurso).toBe("tenants");
    expect(SCOPES_SESION).toContain("tenants:read");
    expect(SCOPES_SESION).not.toContain("tenant:admin");
  });

  it("devuelve los tenants de plataforma al dueño del tenant de login", async () => {
    const { db, llamadas } = dbFake([
      {
        resultado: [
          { external_ref: "fenlora", nombre: "FENLORA VISUAL STUDIO", plan: "inicio", estado: "activo" },
        ],
      },
    ]);
    const res = await listarTenants(env, db, tokenDe(TENANT_PLATAFORMA));
    expect(res.status).toBe(200);
    const cuerpo = (await res.json()) as { ok: boolean; tenants: Array<{ nombre: string }> };
    expect(cuerpo.ok).toBe(true);
    expect(cuerpo.tenants).toHaveLength(1);
    expect(cuerpo.tenants[0].nombre).toBe("FENLORA VISUAL STUDIO");
    expect(llamadas()).toBe(1);
  });

  it("la ruta de suspender existe con escritura acotada", () => {
    const ruta = ROUTES.find((r) => r.method === "PATCH" && r.path === "/api/v1/tenants/{id}");
    expect(ruta).toBeDefined();
    expect(ruta?.scope).toBe("tenants:write");
    expect(ruta?.recurso).toBe("tenants");
  });

  it("suspende otro tenant pero nunca el de plataforma", async () => {
    const { db, llamadas } = dbFake([{ resultado: { id: TENANT_PLATAFORMA, antes: "activo", estado: "activo", idempotente: true } }]);
    const cuerpo = (estado: string) => new Request("https://crm.fenloravisual.com/api/v1/tenants/x", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ estado }),
    });

    const propio = await cambiarEstadoTenant(env, db, cuerpo("suspendido"), TENANT_PLATAFORMA, "t-1", tokenDe(TENANT_PLATAFORMA));
    expect(propio.status).toBe(400);
    expect(llamadas()).toBe(0);

    const otroId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const otro = await cambiarEstadoTenant(env, db, cuerpo("suspendido"), otroId, "t-2", tokenDe(TENANT_PLATAFORMA));
    expect(otro.status).toBe(200);
    expect(llamadas()).toBe(1);
  });

  it("rechaza a un tenant distinto sin tocar la base", async () => {
    const { db, llamadas } = dbFake([]);
    const res = await listarTenants(env, db, tokenDe("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"));
    expect(res.status).toBe(403);
    expect(llamadas()).toBe(0);
  });
});

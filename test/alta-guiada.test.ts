import { describe, expect, it } from "vitest";
import { ROUTES } from "../src/index";
import { crearTenant } from "../src/routes/tenancy";
import type { Database } from "../src/lib/db";
import type { Env } from "../src/lib/env";
import type { TokenRecord } from "../src/lib/auth";
import { SCOPES_SESION } from "../src/lib/sessions";

const TENANT_PLATAFORMA = "502c83d8-303d-453b-8165-13524fd8fee6";
const TENANT_NUEVO = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USUARIO_NUEVO = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const EMBUDO_NUEVO = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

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
    id: "t-alta",
    name: "Sesión de prueba",
    kind: "user",
    scopes: ["tenants:write"],
    tenantId,
    userId: "u-alta",
    role: "dueno",
  };
}

type Consulta = {
  values: (valor: Record<string, unknown>) => Consulta;
  returning: () => Consulta;
};

function dbFake() {
  const inserciones: Record<string, unknown>[] = [];
  let ejecuciones = 0;
  const consulta: Consulta = {
    values: (valor) => {
      inserciones.push(valor);
      return consulta;
    },
    returning: () => consulta,
  };
  const db = {
    execute: async () => {
      ejecuciones += 1;
      return {
        rows: [
          {
            resultado: {
              id: TENANT_NUEVO,
              external_ref: "negocio-prueba-123",
              nombre: "Negocio Prueba",
              plan: "inicio",
              estado: "activo",
              idempotente: false,
            },
          },
        ],
      };
    },
    insert: () => consulta,
    batch: async () => [{ rows: [] }, [{ id: USUARIO_NUEVO }], [{ id: EMBUDO_NUEVO }]],
  } as unknown as Database;
  return { db, inserciones, ejecuciones: () => ejecuciones };
}

function solicitud(cuerpo: Record<string, unknown>): Request {
  return new Request("https://crm.fenloravisual.com/api/v1/tenants", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(cuerpo),
  });
}

const CUERPO_OK = {
  nombre: "Negocio Prueba",
  email: "Dueno@Ejemplo.com",
  password: "ClaveSegura123",
  plan: "inicio",
};

describe("alta guiada: crear negocio con usuario dueño", () => {
  it("la ruta existe con scope de escritura acotado y la sesión nunca recibe tenant:admin", () => {
    const ruta = ROUTES.find((r) => r.method === "POST" && r.path === "/api/v1/tenants");
    expect(ruta).toBeDefined();
    expect(ruta?.scope).toBe("tenants:write");
    expect(ruta?.recurso).toBe("tenants");
    expect(SCOPES_SESION).toContain("tenants:write");
    expect(SCOPES_SESION).not.toContain("tenant:admin");
  });

  it("crea tenant, dueño con huella y embudo vacío sin devolver la contraseña", async () => {
    const { db, inserciones } = dbFake();
    const res = await crearTenant(env, db, solicitud(CUERPO_OK), "traza-1", tokenDe(TENANT_PLATAFORMA));
    expect(res.status).toBe(201);
    const textoRespuesta = await res.text();
    expect(textoRespuesta).not.toContain("ClaveSegura123");
    const cuerpo = JSON.parse(textoRespuesta) as {
      ok: boolean;
      tenant: { nombre: string; plan: string };
      usuario: { email: string; rol: string };
      embudo_id: string;
    };
    expect(cuerpo.ok).toBe(true);
    expect(cuerpo.tenant.nombre).toBe("Negocio Prueba");
    expect(cuerpo.usuario).toMatchObject({ email: "dueno@ejemplo.com", rol: "dueno" });
    expect(cuerpo.embudo_id).toBe(EMBUDO_NUEVO);
    expect(inserciones).toHaveLength(2);
    expect(inserciones[0]).toMatchObject({ rol: "dueno", estado: "activo" });
    expect(String(inserciones[0].passwordHash)).toMatch(/^pbkdf2\$100000\$/);
    expect(String(inserciones[0].passwordHash)).not.toContain("ClaveSegura123");
    expect(inserciones[1]).toMatchObject({ nombre: "Ventas", activo: true });
  });

  it("con cliente_crea_password no guarda huella y lo informa", async () => {
    const { db, inserciones } = dbFake();
    const res = await crearTenant(
      env,
      db,
      solicitud({ nombre: "Negocio Prueba", email: "dueno@ejemplo.com", plan: "inicio", cliente_crea_password: true }),
      "traza-5",
      tokenDe(TENANT_PLATAFORMA),
    );
    expect(res.status).toBe(201);
    const cuerpo = (await res.json()) as { usuario: { password_inicial: string } };
    expect(cuerpo.usuario.password_inicial).toBe("cliente");
    expect(inserciones[0].passwordHash).toBeNull();
  });

  it("rechaza a un tenant distinto sin tocar la base", async () => {
    const { db, ejecuciones } = dbFake();
    const res = await crearTenant(env, db, solicitud(CUERPO_OK), "traza-2", tokenDe(TENANT_NUEVO));
    expect(res.status).toBe(403);
    expect(ejecuciones()).toBe(0);
  });

  it("rechaza plan inválido y contraseña corta sin tocar la base", async () => {
    const { db, ejecuciones } = dbFake();
    const resPlan = await crearTenant(
      env, db, solicitud({ ...CUERPO_OK, plan: "mega" }), "traza-3", tokenDe(TENANT_PLATAFORMA),
    );
    expect(resPlan.status).toBe(400);
    const resClave = await crearTenant(
      env, db, solicitud({ ...CUERPO_OK, password: "corta" }), "traza-4", tokenDe(TENANT_PLATAFORMA),
    );
    expect(resClave.status).toBe(400);
    expect(ejecuciones()).toBe(0);
  });
});

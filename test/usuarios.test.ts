import { describe, expect, it } from "vitest";
import { ROUTES } from "../src/index";
import { crearUsuario, listarUsuarios } from "../src/routes/usuarios";
import type { Database } from "../src/lib/db";
import type { Env } from "../src/lib/env";
import type { TokenRecord } from "../src/lib/auth";
import { SCOPES_SESION } from "../src/lib/sessions";

const TENANT = "502c83d8-303d-453b-8165-13524fd8fee6";

const env: Env = {
  APP_ENV: "test",
  APP_SOURCE: "crm",
  APP_VERSION: "0.0.0-test",
  DATABASE_URL: "postgresql://no.existe.invalid/db",
  TOKEN_PEPPER: "pepper-de-prueba",
  LOGIN_TENANT_ID: TENANT,
};

const token: TokenRecord = {
  id: "t-usuarios",
  name: "Sesión de prueba",
  kind: "user",
  scopes: ["users:read", "users:write"],
  tenantId: TENANT,
  userId: "u-dueno",
  role: "dueno",
};

type Consulta = {
  from: () => Consulta;
  where: () => Consulta;
  orderBy: () => Consulta;
  limit: () => Consulta;
  values: () => Consulta;
  returning: () => Consulta;
};

function dbFake(secuencia: unknown[][]) {
  let llamada = 0;
  const consulta: Consulta = {
    from: () => consulta,
    where: () => consulta,
    orderBy: () => consulta,
    limit: () => consulta,
    values: () => consulta,
    returning: () => consulta,
  };
  const db = {
    select: () => consulta,
    insert: () => consulta,
    execute: async () => ({ rows: [] }),
    batch: async () => {
      const filas = secuencia[llamada] ?? [];
      llamada += 1;
      return [{ rows: [] }, filas];
    },
  } as unknown as Database;
  return { db, llamadas: () => llamada };
}

const solicitud = (cuerpo: Record<string, unknown>) =>
  new Request("https://crm.fenloravisual.com/api/v1/usuarios", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(cuerpo),
  });

const CUERPO_OK = { nombre: "Vendedor Uno", email: "Vendedor@Ejemplo.com", rol: "vendedor", password: "ClaveSegura123" };

describe("equipo del tenant: usuarios", () => {
  it("las rutas existen con sus scopes y el RBAC queda para dueño/admin", () => {
    const get = ROUTES.find((r) => r.method === "GET" && r.path === "/api/v1/usuarios");
    const post = ROUTES.find((r) => r.method === "POST" && r.path === "/api/v1/usuarios");
    expect(get?.scope).toBe("users:read");
    expect(post?.scope).toBe("users:write");
    expect(get?.recurso).toBe("users");
    expect(post?.recurso).toBe("users");
    expect(SCOPES_SESION).toContain("users:read");
    expect(SCOPES_SESION).toContain("users:write");
  });

  it("lista usuarios del tenant sin huellas de contraseña", async () => {
    const { db } = dbFake([[{ id: "u-1", email: "a@b.com", nombre: "A", rol: "vendedor", estado: "activo" }]]);
    const res = await listarUsuarios(env, db, token);
    expect(res.status).toBe(200);
    const texto = await res.text();
    expect(texto).not.toContain("password");
    expect(JSON.parse(texto).usuarios).toHaveLength(1);
  });

  it("rechaza el rol dueño y la contraseña corta sin tocar la base", async () => {
    const { db, llamadas } = dbFake([]);
    const dueno = await crearUsuario(env, db, solicitud({ ...CUERPO_OK, rol: "dueno" }), token);
    expect(dueno.status).toBe(400);
    const corta = await crearUsuario(env, db, solicitud({ ...CUERPO_OK, password: "corta" }), token);
    expect(corta.status).toBe(400);
    expect(llamadas()).toBe(0);
  });

  it("rechaza un correo ya existente en el mismo tenant", async () => {
    const { db } = dbFake([[{ id: "u-existente" }]]);
    const res = await crearUsuario(env, db, solicitud(CUERPO_OK), token);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ ok: false, error: "usuario_duplicado" });
  });

  it("crea el usuario con huella y no la devuelve", async () => {
    const { db } = dbFake([[], [{ id: "u-nuevo", email: "vendedor@ejemplo.com", nombre: "Vendedor Uno", rol: "vendedor", estado: "activo" }]]);
    const res = await crearUsuario(env, db, solicitud(CUERPO_OK), token);
    expect(res.status).toBe(201);
    const texto = await res.text();
    expect(texto).not.toContain("ClaveSegura123");
    expect(texto).not.toContain("pbkdf2");
    expect(JSON.parse(texto)).toMatchObject({ ok: true, password_inicial: "admin" });
  });

  it("con cliente_crea_password informa que la persona define su contraseña", async () => {
    const { db } = dbFake([[], [{ id: "u-nuevo", email: "vendedor@ejemplo.com", nombre: "Vendedor Uno", rol: "vendedor", estado: "activo" }]]);
    const res = await crearUsuario(env, db, solicitud({ ...CUERPO_OK, password: undefined, cliente_crea_password: true }), token);
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ ok: true, password_inicial: "cliente" });
  });
});

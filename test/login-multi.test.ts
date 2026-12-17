import { describe, expect, it } from "vitest";
import { login } from "../src/routes/acceso";
import { sesionDesdeRequest, SESSION_COOKIE } from "../src/lib/sessions";
import { huellaPassword } from "../src/lib/passwords";
import type { Database } from "../src/lib/db";
import type { Env } from "../src/lib/env";

const T1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const T2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const env: Env = {
  APP_ENV: "test",
  APP_SOURCE: "crm",
  APP_VERSION: "0.0.0-test",
  DATABASE_URL: "postgresql://no.existe.invalid/db",
  TOKEN_PEPPER: "pepper-de-prueba",
  LOGIN_TENANT_ID: T1,
};

type Consulta = {
  select: () => Consulta;
  insert: () => Consulta;
  values: () => Consulta;
  returning: () => Consulta;
  from: () => Consulta;
  where: () => Consulta;
  limit: () => Consulta;
};

function dbFake(candidatos: unknown[] | null, sesionPlataforma: unknown = null) {
  const consulta: Consulta = {
    select: () => consulta,
    insert: () => consulta,
    values: () => consulta,
    returning: () => consulta,
    from: () => consulta,
    where: () => consulta,
    limit: () => consulta,
  };
  let ejecuciones = 0;
  const db = {
    // Thenable perezoso: solo ejecuta al ser esperado (filaPlataforma), no al pasar por batch().
    execute: () => ({
      then(onFulfilled: (v: unknown) => unknown, onRejected: (e: unknown) => unknown) {
        return Promise.resolve()
          .then(() => {
            ejecuciones += 1;
            if (candidatos === null) {
              throw Object.assign(new Error("funcion inexistente"), { code: "42883" });
            }
            const resultado = candidatos.length && sesionPlataforma !== null ? sesionPlataforma : candidatos;
            return { rows: [{ resultado }] };
          })
          .then(onFulfilled, onRejected);
      },
    }),
    select: () => consulta,
    insert: () => consulta,
    batch: async () => [
      { rows: [] },
      [{ id: "sesion-1", tenantId: T1, userId: "u-1", expiresAt: new Date(Date.now() + 60_000) }],
    ],
  } as unknown as Database;
  return { db, ejecuciones: () => ejecuciones };
}

function solicitud(cuerpo: Record<string, unknown>): Request {
  return new Request("https://crm.fenloravisual.com/api/v1/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(cuerpo),
  });
}

async function candidatosDos() {
  const hash = await huellaPassword("ClaveMulti2026");
  return [
    {
      tenant_id: T1, tenant_nombre: "Negocio Uno", tenant_estado: "activo",
      user_id: "u-1", nombre: "Dueno Uno", rol: "dueno", password_hash: hash,
    },
    {
      tenant_id: T2, tenant_nombre: "Negocio Dos", tenant_estado: "activo",
      user_id: "u-2", nombre: "Dueno Dos", rol: "dueno", password_hash: hash,
    },
  ];
}

describe("login multi-tenant", () => {
  it("con una sola coincidencia crea la sesión de ese negocio aunque no sea el de login", async () => {
    const todos = await candidatosDos();
    const { db } = dbFake([todos[1]]);
    const res = await login(env, db, solicitud({ email: "dueno@ejemplo.com", password: "ClaveMulti2026" }));
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie") ?? "").toContain(`${SESSION_COOKIE}=`);
    const cuerpo = (await res.json()) as { ok: boolean; nombre: string };
    expect(cuerpo).toMatchObject({ ok: true, nombre: "Dueno Dos" });
  });

  it("con dos coincidencias pide elegir negocio sin crear sesión", async () => {
    const todos = await candidatosDos();
    const { db } = dbFake(todos);
    const res = await login(env, db, solicitud({ email: "dueno@ejemplo.com", password: "ClaveMulti2026" }));
    expect(res.status).toBe(409);
    expect(res.headers.get("set-cookie")).toBeNull();
    const cuerpo = (await res.json()) as { ok: boolean; error: string; negocios: Array<{ nombre: string }> };
    expect(cuerpo.error).toBe("negocio_requerido");
    expect(cuerpo.negocios.map((n) => n.nombre)).toEqual(["Negocio Uno", "Negocio Dos"]);
  });

  it("con tenant_id elegido entra a ese negocio", async () => {
    const todos = await candidatosDos();
    const { db } = dbFake(todos);
    const res = await login(
      env,
      db,
      solicitud({ email: "dueno@ejemplo.com", password: "ClaveMulti2026", tenant_id: T2 }),
    );
    expect(res.status).toBe(200);
    const cuerpo = (await res.json()) as { nombre: string };
    expect(cuerpo.nombre).toBe("Dueno Dos");
  });

  it("contraseña incorrecta no revela negocios", async () => {
    const todos = await candidatosDos();
    const { db } = dbFake(todos);
    const res = await login(env, db, solicitud({ email: "dueno@ejemplo.com", password: "OtraClave999" }));
    expect(res.status).toBe(401);
    const texto = await res.text();
    expect(texto).not.toContain("Negocio Uno");
  });

  it("la sesión se resuelve por huella en cualquier tenant y cae al modo fijo sin la función", async () => {
    const sesionOtra = {
      id: "sesion-9",
      tenant_id: T2,
      user_id: "u-2",
      expires_at: new Date(Date.now() + 60_000).toISOString(),
    };
    const { db } = dbFake([{}], sesionOtra);
    const req = new Request("https://crm.fenloravisual.com/app", {
      headers: { cookie: `${SESSION_COOKIE}=ses_cualquiera` },
    });
    const sesion = await sesionDesdeRequest(req, env, db);
    expect(sesion?.tenantId).toBe(T2);

    const legado = dbFake(null);
    const sesionLegada = await sesionDesdeRequest(req, env, legado.db);
    expect(sesionLegada?.tenantId).toBe(T1);
  });
});

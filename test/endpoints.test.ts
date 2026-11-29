import { describe, expect, it } from "vitest";
import app from "../src/index";
import type { Env } from "../src/lib/env";

const base: Env = {
  APP_ENV: "test",
  APP_SOURCE: "crm",
  APP_VERSION: "0.0.0-test",
  DATABASE_URL: "postgresql://no.existe.invalid/db",
  TOKEN_PEPPER: "pepper-de-prueba",
};

const get = (path: string, headers?: Record<string, string>) =>
  app.fetch(new Request(`https://crm.fenloravisual.com${path}`, { headers }), base);

describe("GET /api/health sin credencial", () => {
  it("responde 200 y dice la version aunque la base este caída", async () => {
    const res = await get("/api/health");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.version).toBe("0.0.0-test");
    expect(body.meta.source).toBe("crm");
  });

  it("base caída = degradado con motivo, nunca falso verde", async () => {
    const body = await (await get("/api/health")).json();
    expect(body.status).toBe("degraded");
    expect(body.reason).toBeTruthy();
    expect(typeof body.db_latency_ms).toBe("number");
  });

  it("el motivo es un codigo del catalogo, nunca el mensaje crudo del driver", async () => {
    const body = await (await get("/api/health")).json();
    const catalogo = ["base_inaccesible", "base_no_resuelve", "base_no_existe", "credenciales_invalidas"];
    expect(catalogo).toContain(body.reason);
    const crudo = JSON.stringify(body);
    expect(crudo).not.toContain("postgresql");
    expect(crudo).not.toContain("no.existe.invalid");
  });

  it("la ruta lleva traza para poder seguir el request en los registros", async () => {
    const res = await get("/api/health");
    expect(res.headers.get("x-trace-id")).toMatch(/[0-9a-f-]{36}/);
  });
});

describe("acceso al tablero", () => {
  it("sin sesión, /app sirve la pantalla de acceso y no el tablero", async () => {
    const res = await get("/app");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Entra con tu correo y contraseña");
    expect(html).not.toContain("id=\"nuevoCliente\"");
  });

  it("/api/v1/sesion responde 401 sin cookie, sin tocar la base", async () => {
    const res = await get("/api/v1/sesion");
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ ok: false, error: "sesion_invalida" });
  });

  it("un login sin cuerpo Completo no revela nada y no crea sesión", async () => {
    const res = await app.fetch(
      new Request("https://crm.fenloravisual.com/api/v1/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "", password: "" }),
      }),
      base,
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ ok: false, error: "credenciales_invalidas" });
  });
});

describe("GET /api/status", () => {
  it("sin credencial no responde", async () => {
    const res = await get("/api/status");
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ ok: false, error: "token_invalido" });
  });

  it("con una credencial mal formada tampoco responde", async () => {
    expect((await get("/api/status", { authorization: "token abc" })).status).toBe(401);
    expect((await get("/api/status", { authorization: "Bearer " })).status).toBe(401);
  });

  it("una credencial validable con la base caída es 503 con motivo, no un 401 que culpa al cliente", async () => {
    const res = await get("/api/status", { authorization: "Bearer crm_alguna_cosita" });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, error: "base_inaccesible" });
  });

  it("no es una ruta que se pueda llamar por POST", async () => {
    const res = await app.fetch(new Request("https://x/api/status", { method: "POST" }), base);
    expect(res.status).toBe(405);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
  });
});

describe("rutas de la etapa 1", () => {
  it("/api/businesses ya existe y exige credencial", async () => {
    const res = await get("/api/businesses");
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ ok: false, error: "token_invalido" });
  });

  it("/api/metrics y /api/usage tambien existen y exigen credencial", async () => {
    expect((await get("/api/metrics")).status).toBe(401);
    expect((await get("/api/usage")).status).toBe(401);
  });

  it("/provision no se abre con GET", async () => {
    const res = await get("/api/v1/provision");
    expect(res.status).toBe(405);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
  });

  it("la raiz autodeclara las rutas nuevas", async () => {
    const body = await (await get("/")).json();
    expect(body.name).toBe("FENLORA CRM");
    expect(body.rutas).toContain("GET /api/health");
    expect(body.rutas).toContain("POST /api/v1/provision");
    expect(body.rutas).toContain("GET /api/businesses/{external_ref}");
  });

  it("una ruta inexistente sigue siendo 404 con codigo", async () => {
    const res = await get("/api/no-existe");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ ok: false, error: "ruta_no_encontrada" });
  });
});

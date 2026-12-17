import { describe, expect, it } from "vitest";
import { correoDeAccess } from "../src/lib/access";
import { fijarPasswordInicial, primerAccesoInfo } from "../src/routes/primerAcceso";
import type { Database } from "../src/lib/db";
import type { Env } from "../src/lib/env";

const envBase: Env = {
  APP_ENV: "test",
  APP_SOURCE: "crm",
  APP_VERSION: "0.0.0-test",
  DATABASE_URL: "postgresql://no.existe.invalid/db",
  TOKEN_PEPPER: "pepper-de-prueba",
};

const dbFake = { execute: async () => ({ rows: [] }) } as unknown as Database;

const pedir = (ruta: string, metodo = "GET", cuerpo?: Record<string, unknown>, cabeceras: Record<string, string> = {}) =>
  new Request(`https://crm.fenloravisual.com${ruta}`, {
    method: metodo,
    headers: { ...(cuerpo ? { "content-type": "application/json" } : {}), ...cabeceras },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });

describe("primer acceso por Cloudflare Access", () => {
  it("sin configurar responde 503 y no toca la base", async () => {
    for (const respuesta of [
      await correoDeAccess(pedir("/api/v1/primer-acceso"), envBase),
      await correoDeAccess(pedir("/api/v1/primer-acceso"), { ...envBase, CF_ACCESS_TEAM_DOMAIN: "https://equipo.cloudflareaccess.com" }),
    ]) {
      expect(respuesta).toEqual({ ok: false, motivo: "no_configurado" });
    }
    const res = await primerAccesoInfo(envBase, dbFake, pedir("/api/v1/primer-acceso"));
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ ok: false, error: "acceso_no_configurado" });
  });

  it("sin el JWT de Access responde 401 y no revela nada", async () => {
    const env = { ...envBase, CF_ACCESS_TEAM_DOMAIN: "https://equipo.cloudflareaccess.com", CF_ACCESS_AUD: "aud-1" };
    expect(await correoDeAccess(pedir("/api/v1/primer-acceso"), env)).toEqual({ ok: false, motivo: "sin_token" });
    const res = await primerAccesoInfo(env, dbFake, pedir("/api/v1/primer-acceso"));
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ ok: false, error: "access_invalido" });
  });

  it("un token malformado o no firmado se rechaza sin consultar la base", async () => {
    const env = { ...envBase, CF_ACCESS_TEAM_DOMAIN: "https://equipo.cloudflareaccess.com", CF_ACCESS_AUD: "aud-1" };
    const cabeceras = { "cf-access-jwt-assertion": "no-es-un-jwt" };
    expect(await correoDeAccess(pedir("/api/v1/primer-acceso", "GET", undefined, cabeceras), env))
      .toEqual({ ok: false, motivo: "token_malformado" });
    const res = await fijarPasswordInicial(env, dbFake, pedir("/api/v1/primer-acceso", "POST", { password: "ClaveSegura123" }, cabeceras));
    expect(res.status).toBe(401);
  });
});

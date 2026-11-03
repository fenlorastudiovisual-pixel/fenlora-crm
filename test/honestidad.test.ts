import { describe, expect, it } from "vitest";
import { dimensionsNotBuiltYet, unmeasured } from "../src/routes/status";
import { json, meta, read, readError } from "../src/lib/http";
import type { Env } from "../src/lib/env";

const env: Env = {
  APP_ENV: "test",
  APP_SOURCE: "crm",
  APP_VERSION: "0.0.0-test",
  DATABASE_URL: "url_de_prueba_sin_credenciales",
  TOKEN_PEPPER: "p",
};

describe("regla de honestidad", () => {
  it("lo no medible es null con motivo, nunca cero", () => {
    const d = unmeasured("queue", "sin_fuente: etapa 5");
    expect(d.latency_ms).toBeNull();
    expect(d.latency_ms).not.toBe(0);
    expect(d.status).toBe("unknown");
    expect(d.reason).toContain("sin_fuente");
  });

  it("ninguna dimension sin fuente devuelve un numero", () => {
    for (const d of dimensionsNotBuiltYet(env)) {
      expect(d.latency_ms).toBeNull();
      expect(d.status).toBe("unknown");
      expect(d.reason).not.toBeNull();
    }
  });

  it("un binding de IA listado cambia el motivo, no inventa el estado", () => {
    const conIA = dimensionsNotBuiltYet({ ...env, AI: { run: async () => ({}) } });
    const ai = conIA.find((d) => d.name === "ai_agent");
    expect(ai?.status).toBe("unknown");
    expect(ai?.reason).toContain("fuente_listada");
  });
});

describe("meta.source en toda lectura", () => {
  it("los tres endpoints de lectura lo llevan con zona horaria", async () => {
    const cuerpo = await read(env, { ok: true }).json();
    expect(cuerpo.meta.source).toBe("crm");
    expect(cuerpo.meta.at).toMatch(/T.*Z$/);
    expect(Object.keys(meta(env))).toEqual(["source", "at"]);
  });

  it("el error de lectura usa el formato acordado del parque", async () => {
    const r = readError(env, "token_invalido", 401);
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ ok: false, error: "token_invalido" });
  });

  it("la respuesta dice la version y no cachea", () => {
    const r = json(env, { ok: true });
    expect(r.headers.get("x-app-version")).toBe("0.0.0-test");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
  });
});

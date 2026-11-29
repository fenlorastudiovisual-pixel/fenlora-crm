import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import app, { ROUTES } from "../src/index";
import { registrarCanal } from "../src/routes/mensajeria-whatsapp";
import { preflightMetaAds } from "../src/routes/mensajeria-meta-ads";
import type { Database } from "../src/lib/db";
import type { Env } from "../src/lib/env";
import type { TokenRecord } from "../src/lib/auth";
import { SCOPES_SESION } from "../src/lib/sessions";

const leer = (archivo: string) => readFileSync(resolve(import.meta.dirname, "..", archivo), "utf8");

const env: Env = {
  APP_ENV: "test",
  APP_SOURCE: "crm",
  APP_VERSION: "0.0.0-test",
  DATABASE_URL: "postgresql://no.existe.invalid/db",
  TOKEN_PEPPER: "pepper-de-prueba",
};

const token: TokenRecord = {
  id: "t-meta-ads",
  name: "Sesión de prueba",
  kind: "user",
  scopes: ["mensajeria:read", "mensajeria:write"],
  tenantId: "502c83d8-303d-453b-8165-13524fd8fee6",
  userId: "u-meta-ads",
  role: "dueno",
};

const IDS = {
  campana: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  plantilla: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  audiencia: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  c1: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  c2: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
  c3: "ffffffff-ffff-4fff-8fff-ffffffffffff",
  c4: "12121212-1212-4121-8121-121212121212",
};

type Consulta = {
  from: () => Consulta;
  where: () => Consulta;
  orderBy: () => Consulta;
  limit: () => Consulta;
  offset: () => Consulta;
  values: (valor: Record<string, unknown>) => Consulta;
  returning: () => Consulta;
};

function dbConSecuencia(filasPorLlamada: unknown[][]): {
  db: Database;
  inserciones: Record<string, unknown>[];
  llamadas: () => number;
} {
  const inserciones: Record<string, unknown>[] = [];
  const consulta: Consulta = {
    from: () => consulta,
    where: () => consulta,
    orderBy: () => consulta,
    limit: () => consulta,
    offset: () => consulta,
    values: (valor) => {
      inserciones.push(valor);
      return consulta;
    },
    returning: () => consulta,
  };
  let llamada = 0;
  const db = {
    select: () => consulta,
    insert: () => consulta,
    execute: async () => ({ rows: [] }),
    batch: async () => {
      const filas = filasPorLlamada[llamada] ?? [];
      llamada += 1;
      return [{ rows: [] }, filas];
    },
  } as unknown as Database;
  return { db, inserciones, llamadas: () => llamada };
}

function solicitudCanal(cuerpo: Record<string, unknown>): Request {
  return new Request("https://crm.fenloravisual.com/api/v1/mensajeria/canales", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(cuerpo),
  });
}

function solicitudPreflight(cuerpo: Record<string, unknown> = {}): Request {
  return new Request("https://crm.fenloravisual.com/api/v1/mensajeria/meta-ads/preflight", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ campana_id: IDS.campana, ...cuerpo }),
  });
}

function filasBase(
  componentes: unknown[] = [{ type: "body", text: "Hola {{nombre_cliente}}" }],
  canalCampana = "meta_ads",
): unknown[][] {
  return [
    [{ canal: canalCampana, plantilla_id: IDS.plantilla, audiencia_id: IDS.audiencia }],
    [{ estado: "aprobada", canal: "meta_ads", componentes }],
    [
      {
        id: IDS.audiencia,
        nombre: "Audiencia de prueba",
        estado: "borrador",
        regla: { canal: "meta_ads", con_telefono: false, con_consentimiento: false },
      },
    ],
    [
      { id: IDS.c1, nombre: "Uno", telefono: "+573000000001" },
      { id: IDS.c2, nombre: "Dos", telefono: "+573000000002" },
      { id: IDS.c3, nombre: "Tres", telefono: null },
      { id: IDS.c4, nombre: "Cuatro", telefono: "+573000000004" },
    ],
    [{ estado: "inactivo" }],
    [{ contacto_id: IDS.c1 }, { contacto_id: IDS.c3 }, { contacto_id: IDS.c4 }],
    [{ contacto_id: IDS.c4 }],
  ];
}

describe("Fase 2 de Meta Ads: sin gasto, sin secretos y sin envío", () => {
  it("la ruta nueva existe con scope de lectura y ninguna abre envío o gasto", () => {
    const ruta = ROUTES.find((r) => r.path === "/api/v1/mensajeria/meta-ads/preflight");
    expect(ruta).toBeDefined();
    expect(ruta?.method).toBe("POST");
    expect(ruta?.scope).toBe("mensajeria:read");
    expect(ruta?.path).not.toMatch(/enviar|send|disparar|gasto/i);
    expect(ROUTES.some((r) => r.scope === "mensajeria:send")).toBe(false);
    expect(SCOPES_SESION).not.toContain("mensajeria:send");
  });

  it("el adaptador no llama a Meta ni toca la tabla de envíos", () => {
    const codigo = leer("src/routes/mensajeria-meta-ads.ts");
    expect(codigo).not.toContain("graph.facebook.com");
    expect(codigo).not.toMatch(/\bfetch\s*\(/);
    expect(codigo).not.toContain("mensajeriaEnvios");
    expect(codigo).not.toContain("mensajeria:send");
    expect(codigo).toContain("gasto_habilitado: false");
  });

  it("sin credencial responde 401", async () => {
    const res = await app.fetch(
      new Request("https://crm.fenloravisual.com/api/v1/mensajeria/meta-ads/preflight", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }),
      env,
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ ok: false, error: "token_invalido" });
  });
});

describe("registro del canal de Meta Ads", () => {
  it("acepta meta_ads como canal público y lo deja inactivo", async () => {
    const { db, inserciones } = dbConSecuencia([
      [{ id: IDS.campana, canal: "meta_ads", cuenta_ref: "fenlora-ads", estado: "inactivo" }],
    ]);
    const res = await registrarCanal(
      env,
      db,
      solicitudCanal({ canal: "meta_ads", cuenta_ref: "fenlora-ads" }),
      token,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      ok: true,
      canal: { canal: "meta_ads", cuenta_ref: "fenlora-ads", estado: "inactivo" },
      activo: false,
      secretos_en_crm: false,
    });
    expect(inserciones).toHaveLength(1);
    expect(inserciones[0]).toMatchObject({
      canal: "meta_ads",
      cuentaRef: "fenlora-ads",
      estado: "inactivo",
    });
  });

  it("rechaza claves con forma de secreto antes de escribir", async () => {
    const { db, llamadas } = dbConSecuencia([]);
    const res = await registrarCanal(
      env,
      db,
      solicitudCanal({ canal: "meta_ads", cuenta_ref: "fenlora-ads", access_token: "x" }),
      token,
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false, error: "secreto_no_aceptado" });
    expect(llamadas()).toBe(0);
  });
});

describe("preflight de Meta Ads sin gasto", () => {
  it("rechaza plantilla no aprobada", async () => {
    const filas = filasBase();
    filas[1] = [{ estado: "borrador", canal: "meta_ads", componentes: [] }];
    const res = await preflightMetaAds(env, dbConSecuencia(filas).db, solicitudPreflight(), token);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false, error: "plantilla_no_aprobada" });
  });

  it("rechaza variables fuera de las dos declaradas", async () => {
    const filas = filasBase([{ type: "body", text: "Hola {{telefono}}" }]);
    const res = await preflightMetaAds(env, dbConSecuencia(filas).db, solicitudPreflight(), token);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false, error: "variables_no_permitidas" });
  });

  it("rechaza una campaña de otro canal", async () => {
    const res = await preflightMetaAds(
      env,
      dbConSecuencia(filasBase([], "whatsapp")).db,
      solicitudPreflight(),
      token,
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false, error: "canal_incorrecto" });
  });

  it("cuenta las compuertas sin escribir, sin gasto y sin exponer datos personales", async () => {
    const { db, inserciones } = dbConSecuencia(filasBase());
    const res = await preflightMetaAds(env, db, solicitudPreflight(), token);
    expect(res.status).toBe(200);
    const cuerpo = (await res.json()) as {
      ok: boolean;
      preflight: {
        campana_id: string;
        canal: string;
        plantilla_aprobada: boolean;
        destinatarios: number;
        excluidos: { opt_out: number; sin_consentimiento: number; sin_telefono: number };
        estado_canal: string;
        envios_habilitados: boolean;
        gasto_habilitado: boolean;
        fase3_requerida: boolean;
        motivo: string;
      };
      compuertas: { plantilla_aprobada: boolean | null; consentimiento: boolean; canal_activo: boolean };
    };
    expect(cuerpo.ok).toBe(true);
    expect(cuerpo.preflight.campana_id).toBe(IDS.campana);
    expect(cuerpo.preflight.canal).toBe("meta_ads");
    expect(cuerpo.preflight.plantilla_aprobada).toBe(true);
    expect(cuerpo.preflight.destinatarios).toBe(1);
    expect(cuerpo.preflight.excluidos).toEqual({
      opt_out: 1,
      sin_consentimiento: 1,
      sin_telefono: 1,
    });
    expect(cuerpo.preflight.estado_canal).toBe("inactivo");
    expect(cuerpo.preflight.envios_habilitados).toBe(false);
    expect(cuerpo.preflight.gasto_habilitado).toBe(false);
    expect(cuerpo.preflight.fase3_requerida).toBe(true);
    expect(cuerpo.preflight.motivo).toBe("fase_2_sin_gasto");
    expect(cuerpo.compuertas).toEqual({
      plantilla_aprobada: true,
      consentimiento: false,
      canal_activo: false,
    });
    expect(inserciones).toEqual([]);
    const texto = JSON.stringify(cuerpo);
    expect(texto).not.toContain("+573000000001");
    expect(texto).not.toContain("Uno");
  });
});

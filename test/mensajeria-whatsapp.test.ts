import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import app, { ROUTES } from "../src/index";
import type { Database } from "../src/lib/db";
import type { Env } from "../src/lib/env";
import type { TokenRecord } from "../src/lib/auth";
import { SCOPES_SESION } from "../src/lib/sessions";
import { listarCanales, preflightWhatsapp, registrarCanal } from "../src/routes/mensajeria-whatsapp";

const leer = (archivo: string) => readFileSync(resolve(import.meta.dirname, "..", archivo), "utf8");

const env: Env = {
  APP_ENV: "test",
  APP_SOURCE: "crm",
  APP_VERSION: "0.0.0-test",
  DATABASE_URL: "postgresql://no.existe.invalid/db",
  TOKEN_PEPPER: "pepper-de-prueba",
};

const token: TokenRecord = {
  id: "t-whatsapp",
  name: "Sesión de prueba",
  kind: "user",
  scopes: ["mensajeria:read", "mensajeria:write"],
  tenantId: "502c83d8-303d-453b-8165-13524fd8fee6",
  userId: "u-whatsapp",
  role: "dueno",
};

const IDS = {
  campana: "11111111-1111-4111-8111-111111111111",
  plantilla: "22222222-2222-4222-8222-222222222222",
  audiencia: "33333333-3333-4333-8333-333333333333",
  c1: "44444444-4444-4444-8444-444444444444",
  c2: "55555555-5555-4555-8555-555555555555",
  c3: "66666666-6666-4666-8666-666666666666",
  c4: "77777777-7777-4777-8777-777777777777",
};

// Cada conTenant consume una posición de la secuencia. Así el preflight puede devolver la campaña,
// la plantilla, la audiencia, los contactos, el canal y los consentimientos sin abrir base ni red.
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
  return new Request("https://crm.fenloravisual.com/api/v1/mensajeria/whatsapp/preflight", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ campana_id: IDS.campana, ...cuerpo }),
  });
}

function filasBase(componentes: unknown[] = [{ type: "body", text: "Hola {{nombre_cliente}}" }]): unknown[][] {
  return [
    [{ canal: "whatsapp", plantilla_id: IDS.plantilla, audiencia_id: IDS.audiencia }],
    [{ estado: "aprobada", canal: "whatsapp", componentes }],
    [
      {
        id: IDS.audiencia,
        nombre: "Audiencia de prueba",
        estado: "borrador",
        regla: { canal: "whatsapp", con_telefono: false, con_consentimiento: false },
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

describe("Fase 2 de WhatsApp: sin envíos, sin secretos y sin scope de envío", () => {
  it("las tres rutas nuevas existen y ninguna abre una puerta de envío", () => {
    const rutas = ROUTES.filter(
      (r) => r.path.startsWith("/api/v1/mensajeria/canales") || r.path.includes("/whatsapp/"),
    );
    expect(rutas).toHaveLength(3);
    for (const ruta of rutas) {
      expect(["mensajeria:read", "mensajeria:write"]).toContain(ruta.scope);
      expect(ruta.path).not.toMatch(/enviar|send|disparar/i);
    }
    expect(ROUTES.some((r) => r.scope === "mensajeria:send")).toBe(false);
    expect(SCOPES_SESION).not.toContain("mensajeria:send");
  });

  it("el adaptador no trae credenciales ni llama a la API de Meta", () => {
    const codigo = leer("src/routes/mensajeria-whatsapp.ts");
    expect(codigo).not.toContain("WHATSAPP_ACCESS_TOKEN");
    expect(codigo).not.toContain("WHATSAPP_APP_SECRET");
    expect(codigo).toContain("SECRETO_EN_CLAVE");
    expect(codigo).not.toContain("graph.facebook.com");
    expect(codigo).not.toMatch(/\bfetch\s*\(/);
    expect(codigo).not.toContain("mensajeriaEnvios");
  });

  it("el OpenAPI publica los dos paths nuevos sin operación de envío", () => {
    const spec = leer("openapi/openapi.yaml");
    expect(spec).toContain("  /api/v1/mensajeria/canales:");
    expect(spec).toContain("  /api/v1/mensajeria/whatsapp/preflight:");
    expect(spec).not.toContain("mensajeria:send");
    expect(spec).not.toMatch(/^\s+\/api\/v1\/mensajeria\/.*\/enviar$/m);
  });
});

describe("puerta HTTP de las rutas nuevas", () => {
  const casos = [
    ["GET", "/api/v1/mensajeria/canales"],
    ["POST", "/api/v1/mensajeria/canales"],
    ["POST", "/api/v1/mensajeria/whatsapp/preflight"],
  ] as const;

  for (const [method, path] of casos) {
    it(`${method} ${path} responde 401 sin credencial`, async () => {
      const res = await app.fetch(
        new Request(`https://crm.fenloravisual.com${path}`, {
          method,
          headers: method === "POST" ? { "content-type": "application/json" } : {},
          body: method === "POST" ? "{}" : undefined,
        }),
        env,
      );
      expect(res.status).toBe(401);
      expect(await res.json()).toMatchObject({ ok: false, error: "token_invalido" });
    });
  }

  it("no existe una ruta local de envío: /envios solo se lee", async () => {
    const res = await app.fetch(
      new Request("https://crm.fenloravisual.com/api/v1/mensajeria/envios", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }),
      env,
    );
    expect(res.status).toBe(405);
    expect(ROUTES.some((r) => r.path === "/api/v1/mensajeria/envios" && r.method === "POST")).toBe(false);
  });
});

describe("registro público del canal", () => {
  it("rechaza cualquier clave con pinta de secreto antes de tocar la base", async () => {
    for (const secreto of ["access_token", "app_secret", "phone_number_id", "password"]) {
      const { db, llamadas } = dbConSecuencia([]);
      const res = await registrarCanal(
        env,
        db,
        solicitudCanal({ canal: "whatsapp", cuenta_ref: "negocio-principal", [secreto]: "valor" }),
        token,
      );
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ ok: false, error: "secreto_no_aceptado" });
      expect(llamadas()).toBe(0);
    }
  });

  it("fuerza estado inactivo y no activa el canal", async () => {
    const activo = await registrarCanal(
      env,
      dbConSecuencia([]).db,
      solicitudCanal({ canal: "whatsapp", cuenta_ref: "negocio-principal", estado: "activo" }),
      token,
    );
    expect(activo.status).toBe(400);
    expect(await activo.json()).toMatchObject({ ok: false, error: "estado_no_permitido" });

    const { db, inserciones } = dbConSecuencia([
      [{ id: IDS.campana, canal: "whatsapp", cuenta_ref: "negocio-principal", estado: "inactivo" }],
    ]);
    const res = await registrarCanal(
      env,
      db,
      solicitudCanal({ canal: "whatsapp", cuenta_ref: "  negocio-principal  " }),
      token,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      ok: true,
      canal: { canal: "whatsapp", cuenta_ref: "negocio-principal", estado: "inactivo" },
      activo: false,
      secretos_en_crm: false,
    });
    expect(inserciones).toHaveLength(1);
    expect(inserciones[0]).toMatchObject({ canal: "whatsapp", cuentaRef: "negocio-principal", estado: "inactivo" });
  });

  it("listar canales no devuelve claves de credencial", async () => {
    const { db } = dbConSecuencia([
      [{ id: IDS.campana, canal: "whatsapp", cuenta_ref: "negocio-principal", estado: "inactivo" }],
    ]);
    const res = await listarCanales(env, db, token);
    expect(res.status).toBe(200);
    const cuerpo = (await res.json()) as {
      ok: boolean;
      secretos_en_crm: boolean;
      canales: Array<Record<string, unknown>>;
      meta: unknown;
    };
    expect(cuerpo).toMatchObject({ ok: true, secretos_en_crm: false });
    // `secretos_en_crm` es un flag público, no una credencial. Se revisan las claves devueltas.
    const claves = [...Object.keys(cuerpo), ...Object.keys(cuerpo.canales[0] ?? {})].filter(
      (clave) => clave !== "secretos_en_crm",
    );
    expect(claves.join(" ")).not.toMatch(/token|secret|password|phone_number_id/i);
  });
});

describe("preflight de WhatsApp sin envío", () => {
  it("rechaza plantilla que no esté aprobada", async () => {
    const filas = filasBase();
    filas[1] = [{ estado: "borrador", canal: "whatsapp", componentes: [] }];
    const { db } = dbConSecuencia(filas);
    const res = await preflightWhatsapp(env, db, solicitudPreflight(), token);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false, error: "plantilla_no_aprobada" });
  });

  it("rechaza variables fuera de las dos declaradas", async () => {
    const filas = filasBase([{ type: "body", text: "Hola {{telefono}}" }]);
    const { db } = dbConSecuencia(filas);
    const res = await preflightWhatsapp(env, db, solicitudPreflight(), token);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false, error: "variables_no_permitidas" });
  });

  it("cuenta opt_out, sin consentimiento y sin teléfono, sin escribir ni exponer datos", async () => {
    const { db, inserciones } = dbConSecuencia(filasBase());
    const res = await preflightWhatsapp(env, db, solicitudPreflight(), token);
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
        fase3_requerida: boolean;
        motivo: string;
      };
      compuertas: { plantilla_aprobada: boolean; consentimiento: boolean; canal_activo: boolean };
    };
    expect(cuerpo.ok).toBe(true);
    expect(cuerpo.preflight.campana_id).toBe(IDS.campana);
    expect(cuerpo.preflight.canal).toBe("whatsapp");
    expect(cuerpo.preflight.plantilla_aprobada).toBe(true);
    expect(cuerpo.preflight.destinatarios).toBe(1);
    expect(cuerpo.preflight.excluidos).toEqual({
      opt_out: 1,
      sin_consentimiento: 1,
      sin_telefono: 1,
    });
    expect(cuerpo.preflight.estado_canal).toBe("inactivo");
    expect(cuerpo.preflight.envios_habilitados).toBe(false);
    expect(cuerpo.preflight.fase3_requerida).toBe(true);
    expect(cuerpo.preflight.motivo).toBe("fase_2_sin_envio");
    expect(cuerpo.compuertas).toEqual({
      plantilla_aprobada: true,
      consentimiento: false,
      canal_activo: false,
    });
    expect(inserciones).toEqual([]);
    const texto = JSON.stringify(cuerpo);
    expect(texto).not.toContain("+573000000001");
    expect(texto).not.toContain("Uno");
    expect(texto).not.toMatch(/cuerpo_del_mensaje|message_body/i);
  });
});

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { load } from "js-yaml";
import { splitStatements } from "../scripts/sql-split.mjs";
import { ROUTES, allowedMethods } from "../src/index";
import { actividadPublica, crearEtapa } from "../src/routes/embudo";

const leer = (archivo: string) => readFileSync(resolve(import.meta.dirname, "..", archivo), "utf8");

describe("migración 0006 · embudo y actividades", () => {
  const sql = leer("migrations/0006_embudo_actividades.sql");
  const sentencias = splitStatements(sql);
  const tablas = [
    "embudos", "etapas_embudo", "motivos_perdida", "negocio_movimientos",
    "secuencias", "secuencia_pasos", "secuencia_inscripciones",
  ];
  const funciones = ["crm_mover_negocio", "crm_cerrar_negocio", "crm_materializar_secuencia"];

  it("se parte en sentencias completas y amplía negocios y actividades sin borrar columnas", () => {
    expect(sentencias.length).toBeGreaterThan(20);
    for (const sentencia of sentencias) expect(sentencia.trim().length).toBeGreaterThan(0);
    for (const tabla of tablas) expect(sql).toContain(`create table if not exists ${tabla} (`);
    expect(sql).toContain("alter table negocios add column if not exists embudo_id");
    expect(sql).toContain("alter table negocios add column if not exists etapa_id");
    expect(sql).toContain("alter table actividades add column if not exists responsable_id");
    expect(sql).not.toMatch(/drop column|truncate table|delete from negocios/i);
  });

  it("toda tabla nueva lleva tenant_id y RLS en cuatro operaciones", () => {
    for (const tabla of tablas) {
      const inicio = sql.indexOf(`create table if not exists ${tabla} (`);
      const fin = sql.indexOf("\n);", inicio);
      expect(inicio).toBeGreaterThan(-1);
      expect(sql.slice(inicio, fin)).toContain("tenant_id");
    }
    expect(sql).toContain("foreach t in array array[");
    for (const tabla of tablas) expect(sql).toContain(`'${tabla}'`);
    for (const operacion of ["for select", "for insert", "for update", "for delete"]) {
      expect(sql).toContain(operacion);
    }
    expect(sql).toContain("nullif(current_setting($x$app.tenant_id$x$, true), $x$$x$)::uuid");
    expect(sql).toContain("enable row level security");
  });

  it("no concede DELETE ni TRUNCATE a crm_app", () => {
    const sinComentarios = sql.split("\n").filter((linea) => !linea.trimStart().startsWith("--")).join("\n");
    expect(sinComentarios).not.toMatch(/grant[^;]*\bdelete\b[^;]*\bto\s+crm_app\b/i);
    expect(sinComentarios).not.toMatch(/grant[^;]*\btruncate\b[^;]*\bto\s+crm_app\b/i);
    expect(sinComentarios).toMatch(/revoke delete, truncate on[\s\S]*?from crm_app/i);
  });

  it("mover valida la etapa contra el embudo del negocio, no contra el id de la etapa", () => {
    const inicio = sql.indexOf("create or replace function crm_mover_negocio(");
    const bloque = sql.slice(inicio, sql.indexOf("$mover$;", inicio));
    expect(bloque).toContain("join negocios n on n.embudo_id = e.embudo_id");
    expect(bloque).not.toContain("n.embudo_id = e.id");
    expect(bloque).toContain("and e.tenant_id = p_tenant_id");
  });

  it("el cierre exige valor o motivo, detiene secuencias y no inventa precios", () => {
    expect(sql).toContain("raise exception 'valor_final_requerido'");
    expect(sql).toContain("raise exception 'motivo_requerido'");
    expect(sql).toContain("set estado = 'detenida'");
    expect(sql).toContain("insert into negocio_movimientos");
    expect(sql).toContain("insert into audit_log");
    expect(sql).not.toMatch(/79\.?000|149\.?000|279\.?000/);
    expect(sql).not.toMatch(/COP\s*\d/);
  });

  it("las tres funciones son SECURITY DEFINER, con search_path fijo y sin EXECUTE a PUBLIC", () => {
    for (const nombre of funciones) {
      expect(sql).toContain(`create or replace function ${nombre}(`);
      const inicio = sql.indexOf(`create or replace function ${nombre}(`);
      const bloque = sql.slice(inicio, sql.indexOf("$", sql.indexOf("as $", inicio) + 4));
      expect(bloque).toContain("security definer");
      expect(bloque).toContain("set search_path = public");
      expect(sql).toContain(`revoke all on function ${nombre}(`);
      expect(sql).toContain(`grant execute on function`);
    }
  });

  it("la materialización se niega si el negocio ya cerró", () => {
    expect(sql).toContain("where id = v_negocio_id and tenant_id = p_tenant_id and (ganado or perdido)");
    expect(sql).toContain("motivo_detencion = 'negocio_cerrado'");
    expect(sql).toContain("return jsonb_build_object('creadas', 0, 'omitida', 'negocio_cerrado')");
  });
});

describe("migración 0007 · cierre atómico", () => {
  const sql = leer("migrations/0007_cierre_valor_cents.sql");
  const anterior = leer("migrations/0006_embudo_actividades.sql");

  it("usa el parámetro declarado en las dos escrituras del cierre", () => {
    for (const texto of [sql, anterior]) {
      expect(texto).not.toMatch(/\bp_valor\b(?!_cents)/);
      expect(texto).toMatch(/jsonb_build_object\('motivo', p_motivo, 'valor_cents', p_valor_cents/);
    }
  });

  it("recrea solo la función, con SECURITY DEFINER y permisos reconciliados", () => {
    const sentencias = splitStatements(sql);
    expect(sentencias.length).toBeGreaterThan(2);
    expect(sql).toContain("create or replace function crm_cerrar_negocio(");
    expect(sql).toContain("set search_path = public");
    expect(sql).toContain("security definer");
    expect(sql).toContain("revoke all on function crm_cerrar_negocio(");
    expect(sql).toContain("grant execute on function");
    expect(sql).not.toMatch(/drop table|delete from|truncate table/i);
  });
});

describe("espejo Drizzle de la etapa 3", () => {
  it("declara las siete tablas y las columnas que amplían las antiguas", () => {
    const esquema = leer("src/db/schema.ts");
    for (const tabla of [
      "embudos", "etapas_embudo", "motivos_perdida", "negocio_movimientos",
      "secuencias", "secuencia_pasos", "secuencia_inscripciones",
    ]) {
      expect(esquema).toMatch(new RegExp(`pgTable\\(\\s*"${tabla}"`));
    }
    expect(esquema).toContain('embudoId: uuid("embudo_id")');
    expect(esquema).toContain('etapaId: uuid("etapa_id")');
    expect(esquema).toContain('responsableId: uuid("responsable_id")');
  });
});

describe("superficie HTTP de la etapa 3", () => {
  const ruta = (method: string, path: string) => ROUTES.find((r) => r.method === method && r.path === path);

  it("declara la superficie actual con su puerta RBAC", () => {
    expect(ROUTES).toHaveLength(79);
    expect(new Set(ROUTES.map((r) => r.path)).size).toBe(63);
    expect(ruta("GET", "/api/v1/embudos")?.scope).toBe("negocios:read");
    expect(ruta("POST", "/api/v1/negocios/{id}/ganar")?.recurso).toBe("negocios");
    expect(ruta("PATCH", "/api/v1/negocios/{id}/etapa")?.accion).toBe("write");
    expect(ruta("GET", "/api/v1/actividades")?.scope).toBe("actividades:read");
    expect(ruta("POST", "/api/v1/actividades/{id}/completar")?.recurso).toBe("actividades");
    expect(ruta("POST", "/api/v1/secuencias/{id}/inscribir")?.accion).toBe("write");
  });

  it("acepta los sufijos de etapa y mantiene los métodos del kanban", () => {
    expect(allowedMethods("/api/v1/negocios")).toBe("GET, POST");
    expect(allowedMethods("/api/v1/negocios/00000000-0000-4000-8000-000000000000")).toBe("GET");
    expect(allowedMethods("/api/v1/embudos/00000000-0000-4000-8000-000000000000")).toBe("GET");
    expect(allowedMethods("/api/v1/embudos/00000000-0000-4000-8000-000000000000/etapas/00000000-0000-4000-8000-000000000001")).toBe("PATCH");
    expect(allowedMethods("/api/v1/calendario")).toBe("GET");
  });

  it("el despachador conoce los 25 manejadores nuevos", () => {
    const worker = leer("src/index.ts");
    for (const manejador of [
      "embudoListar", "embudoCrear", "embudoFicha", "etapaCrear", "etapaActualizar",
      "motivoListar", "motivoCrear", "negocioCrear", "negocioListar", "negocioFicha",
      "negocioMover", "negocioMovimientos", "negocioGanar", "negocioPerder", "negocioReabrir",
      "actividadListar", "actividadCrear", "actividadCompletar", "calendario",
      "secuenciaListar", "secuenciaCrear", "pasoCrear", "secuenciaInscribir",
      "inscripcionListar", "inscripcionDetener",
    ]) {
      expect(ROUTES.some((r) => r.manejador === manejador)).toBe(true);
      expect(worker).toContain(`case "${manejador}"`);
    }
  });
});

describe("validación de UUID en el kanban", () => {
  const env = { APP_SOURCE: "crm", APP_VERSION: "prueba" } as never;
  const token = {
    id: "usuario-1", role: "dueno", kind: "user", tenantId: "1ea80196-055f-4c87-9a0b-81b18127426e",
  } as never;
  const db = {
    execute: async () => ({}),
    batch: async () => [{}, [{ id: "fila" }]],
    insert: () => ({ values: () => ({ returning: () => ({}) }) }),
    select: () => ({ from: () => ({ where: () => ({ limit: () => ({}) }) }) }),
  } as never;
  const id = "79608975-b702-444f-9922-4f106b464662";
  const pedido = () => new Request(`https://crm.fenloravisual.com/api/v1/embudos/${id}/etapas`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ nombre: "Nuevo", orden: 0, probabilidad: 20 }),
  });

  it("acepta el UUID y el cuerpo exactos del recorrido de punta a punta", async () => {
    const respuesta = await crearEtapa(env, db, pedido(), id, token);
    expect(respuesta.status).toBe(201);
    expect((await respuesta.json()).etapa.id).toBe("fila");
  });

  it("rechaza un identificador que no es UUID canónico", async () => {
    const respuesta = await crearEtapa(env, db, pedido(), "id-roto", token);
    expect(respuesta.status).toBe(400);
    expect((await respuesta.json()).error).toBe("parametros_invalidos");
  });

  it("todos los regex de UUID del proyecto aceptan un v4 canónico", () => {
    const archivos = [
      "src/routes/embudo.ts", "src/routes/contactos.ts", "src/routes/contactos360.ts",
      "src/routes/eventos.ts", "src/routes/tokens.ts", "src/routes/tenancy.ts", "src/lib/events.ts",
    ];
    for (const archivo of archivos) {
      const encontrado = leer(archivo).match(/const UUID = \/(\^[^\n]+\$)\/i/);
      expect(encontrado, `sin regex de UUID en ${archivo}`).not.toBeNull();
      const uuid = new RegExp(encontrado![1]!, "i");
      expect(uuid.test("550e8400-e29b-41d4-a716-446655440000"), archivo).toBe(true);
      expect(uuid.test("79608975-b702-444f-9922-4f106b464662"), archivo).toBe(true);
      expect(uuid.test("79608975-b702-444f-9922-4f106b4646620"), archivo).toBe(false);
    }
  });
});

describe("cálculo y contrato de la etapa 3", () => {
  it("una actividad vencida se marca solo si no está hecha", () => {
    const vencida = actividadPublica({ dueAt: new Date(Date.now() - 86_400_000), doneAt: null });
    expect(vencida.vencida).toBe(true);
    const hecha = actividadPublica({ dueAt: new Date(Date.now() - 86_400_000), doneAt: new Date() });
    expect(hecha.vencida).toBe(false);
    expect(actividadPublica({ dueAt: new Date("2026-11-28T10:00:00Z") }).fecha).toBe("2026-11-28");
  });

  it("el OpenAPI publica método y ruta de cada ROUTE sin claves duplicadas", () => {
    const documento = load(leer("openapi/openapi.yaml")) as {
      paths: Record<string, Record<string, unknown>>;
    };
    expect(Object.keys(documento.paths)).toHaveLength(63);
    for (const r of ROUTES) {
      expect(documento.paths[r.path], `falta el path ${r.path}`).toBeDefined();
      expect(documento.paths[r.path]?.[r.method.toLowerCase()], `falta ${r.method} ${r.path}`).toBeDefined();
    }
  });

  it("la ponderación declarada es entera y redondea desde la mitad", () => {
    // (10000 * 40 + 50) / 100 = 4000 ; (10001 * 40 + 50) / 100 = 4000 con división entera.
    const ponderado = (valor: number, probabilidad: number) => Math.trunc((valor * probabilidad + 50) / 100);
    expect(ponderado(10_000, 40)).toBe(4_000);
    expect(ponderado(10_001, 40)).toBe(4_000);
    expect(ponderado(10_002, 40)).toBe(4_001);
  });
});

describe("verificación de punta a punta en la terminal del dueño", () => {
  it("pide secretos ocultos, revoca el token temporal y nunca imprime la clave", () => {
    const script = leer("scripts/verificar-etapa3.mjs");
    expect(script).toContain("pedirOculto(\"TOKEN_PEPPER");
    expect(script).toContain("urlAdmin()");
    expect(script).toContain("finally");
    expect(script).toMatch(/update api_tokens set revoked_at = now\(\) where id = \$\{tokenId\}/);
    expect(script).toContain("la clave no se imprime");
    expect(script).toContain("cerrado.negocio.valorCents");
    expect(script).toContain("FALLO: ${error.message}");
    expect(script).toContain("crm_verificar_cadena_auditoria");
    expect(script).not.toMatch(/console\.(log|error)\([^)]*\btoken\b\s*\)/);
  });

  it("el diagnóstico del cierre pide secretos ocultos y no imprime credenciales", () => {
    const script = leer("scripts/diagnosticar-cierre.mjs");
    expect(script).toContain("urlAdmin()");
    expect(script).toContain("urlAppOEnv(");
    expect(script).not.toMatch(/console\.(log|error)\([^)]*(adminUrl|appUrl|contrasena)/);
  });

  it("recorre las rutas de la etapa 3 y comprueba los efectos declarados", () => {
    const script = leer("scripts/verificar-etapa3.mjs");
    for (const ruta of [
      "/api/v1/embudos", "/api/v1/motivos-perdida", "/api/v1/negocios",
      "/api/v1/actividades", "/api/v1/calendario", "/api/v1/secuencias",
    ]) {
      expect(script).toContain(ruta);
    }
    for (const efecto of ["deal.won", "deal.lost", "valor_ponderado_cents", "vencida", "creadas"]) {
      expect(script).toContain(efecto);
    }
  });

  it("el listado de negocios devuelve el cliente y su teléfono con indicativo", () => {
    const fuente = leer("src/routes/embudo.ts");
    expect(fuente).toContain("contacto_id: negocios.contactoId, contacto_nombre: contactos.nombre");
    expect(fuente).toContain("contacto_telefono: contactos.telefono");
    expect(fuente).toContain(".leftJoin(contactos, eq(negocios.contactoId, contactos.id))");
  });

  it("el alta de negocio acepta moneda del país y la valida sin convertirla", () => {
    const fuente = leer("src/routes/embudo.ts");
    expect(fuente).toContain('? "COP" : texto(cuerpo.valor.moneda, 10)');
    expect(fuente).toContain('/^[A-Z]{3}$/.test(moneda)');
    expect(fuente).toContain("contactoId, empresaId, valorCents, moneda, probabilidad");
    const alta = fuente.slice(
      fuente.indexOf("export async function crearNegocio"),
      fuente.indexOf("export async function listarNegocios"),
    );
    expect(alta).not.toMatch(/tasa|cambio|conversion|convertir|exchange|rate|factor/i);
  });
});

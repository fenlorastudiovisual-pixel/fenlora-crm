import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { splitStatements } from "../scripts/sql-split.mjs";
import { ROUTES, allowedMethods } from "../src/index";
import type { Env } from "../src/lib/env";
import { llaveEvento, schemaUrl } from "../src/lib/events";
import { flagActivo } from "../src/lib/flags";
import { backoffSegundos, debeIrDLQ, BACKOFF_MAX_SEGUNDOS, LEASE_SEGUNDOS, MAX_INTENTOS, TIMEOUT_ENTREGA_MS } from "../src/lib/relay";
import { compararSeguro, firmar, hmacHex, urlValida, verificar } from "../src/lib/webhooks";

const leer = (archivo: string) => readFileSync(resolve(import.meta.dirname, "..", archivo), "utf8");
const TENANT = "11111111-1111-4111-8111-111111111111";
const EVENTO = "33333333-3333-4333-8333-333333333333";
const TIMESTAMP = "1764200000";

const entorno = (extra: Partial<Env> = {}) =>
  ({
    APP_ENV: "test",
    APP_SOURCE: "crm",
    APP_VERSION: "0.3.0-etapa2-p1",
    DATABASE_URL: "postgresql://no.existe.invalid/db",
    TOKEN_PEPPER: "pepper-de-prueba",
    WEBHOOK_SIGNING_SECRET: "secreto-actual-de-prueba",
    WEBHOOK_SIGNING_SECRET_PREVIOUS: "secreto-anterior-de-prueba",
    WEBHOOK_INBOUND_SECRET: "secreto-entrante-de-prueba",
    ...extra,
  }) as Env;

describe("migración aditiva del P1", () => {
  const sql = leer("migrations/0003_events_v2.sql");
  const sentencias = splitStatements(sql);

  it("se parte en sentencias completas y no recrea tablas existentes", () => {
    expect(sentencias.length).toBeGreaterThan(20);
    for (const s of sentencias) expect(s.trim().length).toBeGreaterThan(0);
    expect(sql).not.toMatch(/create table (?!if not exists)/i);
    for (const tabla of ["eventos_recibidos", "webhook_endpoints", "webhook_deliveries"]) {
      expect(sql).toContain(`create table if not exists ${tabla}`);
    }
    expect((sql.match(/create or replace function/gi) ?? []).length).toBe(7);
  });

  it("agrega el envelope versionado sin perder las filas antiguas", () => {
    for (const columna of [
      "event_id uuid",
      "event_version integer not null default 1",
      "schema_url text",
      "occurred_at timestamptz",
      "causation_id uuid",
      "correlation_id text",
      "locked_at timestamptz",
      "locked_until timestamptz",
      "attempts integer not null default 0",
      "next_attempt_at timestamptz",
      "last_error text",
      "dlq_at timestamptz",
    ]) {
      expect(sql).toContain(`add column if not exists ${columna}`);
    }
    expect(sql).toContain("set event_id = id");
    expect(sql).toContain("create unique index if not exists idx_outbox_event_id on eventos_outbox (tenant_id, event_id)");
  });

  it("protege las tres tablas nuevas con las cuatro operaciones y sin DELETE/TRUNCATE", () => {
    expect(sql).toContain("array['eventos_recibidos','webhook_endpoints','webhook_deliveries']");
    for (const operacion of ["for select", "for insert", "for update", "for delete"]) {
      expect(sql).toContain(operacion);
    }
    expect(sql).toContain("tenant_id = nullif(current_setting($x$app.tenant_id$x$, true), $x$$x$)::uuid");
    expect(sql).toContain("grant select, insert, update on");
    expect(sql).toContain("revoke delete, truncate on");
    expect(sql).toContain("url ~ '^https://'");
  });

  it("las siete funciones son nominales, con search_path fijo y sin EXECUTE a PUBLIC", () => {
    for (const firma of [
      "crm_outbox_claim(integer, timestamptz)",
      "crm_outbox_finish(uuid, text, text, integer, timestamptz, timestamptz)",
      "crm_outbox_liberal(timestamptz)",
      "crm_outbox_metrics()",
      "crm_recibido(uuid, uuid, text, text)",
      "crm_webhook_endpoint(uuid, text, jsonb)",
      "crm_recibir_evento(uuid, uuid, text, jsonb, text, text, timestamptz, uuid, text, text)",
    ]) {
      expect(sql).toContain(`revoke all on function ${firma} from public`);
      expect(sql).toContain(`grant execute on function ${firma} to crm_app`);
    }
    expect(sentencias.filter((s) => s.includes("set search_path = public")).length).toBeGreaterThanOrEqual(7);
    expect(sentencias.filter((s) => s.includes("security definer")).length).toBeGreaterThanOrEqual(7);
  });

  it("el lease usa SKIP LOCKED, el backoff y el DLQ están en la función de cierre", () => {
    expect(sql).toContain("for update skip locked");
    expect(sql).toContain("locked_until = p_now + interval '2 minutes'");
    expect(sql).toContain("when 'dlq' then 'dlq'");
    expect(sql).toContain("where id = p_id and estado = 'en_proceso'");
    expect(sql).toContain("on conflict (tenant_id, event_id) do nothing");
  });

  it("ningún secreto de firma se guarda en la base", () => {
    expect(sql).not.toContain("WEBHOOK_SIGNING_SECRET");
    expect(sql).not.toContain("WEBHOOK_INBOUND_SECRET");
    expect(sql).toContain("signature_kid text not null");
  });

  it("la puerta check-rls espera diecisiete funciones", () => {
    const gate = leer("scripts/check-rls.mjs");
    expect((gate.match(/crm_[a-z_]+: "crm_/g) ?? []).length).toBe(17);
    for (const nombre of ["crm_outbox_claim", "crm_outbox_finish", "crm_outbox_liberal", "crm_outbox_metrics", "crm_recibido", "crm_webhook_endpoint", "crm_recibir_evento"]) {
      expect(gate).toContain(`${nombre}: "crm_`);
    }
  });

  it("el espejo Drizzle cubre las columnas y tablas nuevas", () => {
    const esquema = leer("src/db/schema.ts");
    for (const nombre of [
      "eventosRecibidos", "webhookEndpoints", "webhookDeliveries",
      "lockedUntil: timestamp(\"locked_until\"", "nextAttemptAt: timestamp(\"next_attempt_at\"",
      "dlqAt: timestamp(\"dlq_at\"", "signatureKid: text(\"signature_kid\"",
    ]) {
      expect(esquema).toContain(nombre);
    }
  });
});

describe("envelope y llave con tenant y versión", () => {
  const OTRO = "22222222-2222-4222-8222-222222222222";

  it("la URL del esquema es determinista y lleva la versión", () => {
    expect(schemaUrl("deal.won")).toBe("/schemas/events/v1/deal.won.json");
    expect(schemaUrl("deal.won", 2)).toBe("/schemas/events/v2/deal.won.json");
  });

  it("la misma llave exige el mismo tenant, tipo, payload y versión", async () => {
    const base = await llaveEvento("deal.won", { b: 2, a: 1 }, TENANT);
    expect(await llaveEvento("deal.won", { a: 1, b: 2 }, TENANT)).toBe(base);
    expect(await llaveEvento("deal.won", { a: 1, b: 2 }, OTRO)).not.toBe(base);
    expect(await llaveEvento("deal.won", { a: 1, b: 2 }, TENANT, 2)).not.toBe(base);
    expect(await llaveEvento("deal.lost", { a: 1, b: 2 }, TENANT)).not.toBe(base);
  });
});

describe("lease, backoff y DLQ", () => {
  it("el lease y el timeout son los acordados", () => {
    expect(LEASE_SEGUNDOS).toBe(120);
    expect(TIMEOUT_ENTREGA_MS).toBe(5000);
    expect(MAX_INTENTOS).toBe(10);
    expect(BACKOFF_MAX_SEGUNDOS).toBe(86_400);
  });

  it("el backoff crece en potencias de dos y se tapa en 24 h", () => {
    expect(backoffSegundos(0)).toBe(1);
    expect(backoffSegundos(1)).toBe(2);
    expect(backoffSegundos(10)).toBe(1024);
    expect(backoffSegundos(30)).toBe(86_400);
    expect(backoffSegundos(100)).toBe(86_400);
  });

  it("el DLQ entra en el intento 10, no antes", () => {
    expect(debeIrDLQ(9)).toBe(false);
    expect(debeIrDLQ(10)).toBe(true);
    expect(debeIrDLQ(11)).toBe(true);
  });
});

describe("firma HMAC de webhooks", () => {
  const env = entorno();
  const cuerpo = JSON.stringify({ tenant_id: TENANT, event_id: EVENTO, tipo: "deal.won", payload: {} });
  const ahoraMs = Number(TIMESTAMP) * 1000;
  const firmaValida = async () => `v1=${await hmacHex(env.WEBHOOK_SIGNING_SECRET!, `${TIMESTAMP}.${cuerpo}`)}`;

  it("acepta una firma correcta con el kid actual", async () => {
    const firma = await firmar(env, cuerpo, TIMESTAMP);
    expect(firma?.kid).toBe("v1");
    expect(firma?.firma).toMatch(/^[0-9a-f]{64}$/);
    expect(await verificar({ env, cuerpo, firma: `v1=${firma!.firma}`, timestamp: TIMESTAMP, ahoraMs }))
      .toEqual({ ok: true, kid: "v1" });
  });

  it("rechaza el cuerpo modificado y el timestamp modificado", async () => {
    expect(await verificar({ env, cuerpo: `${cuerpo} `, firma: await firmaValida(), timestamp: TIMESTAMP, ahoraMs }))
      .toEqual({ ok: false, razon: "firma_invalida" });
    expect(await verificar({ env, cuerpo, firma: await firmaValida(), timestamp: String(Number(TIMESTAMP) + 1), ahoraMs }))
      .toEqual({ ok: false, razon: "firma_invalida" });
  });

  it("rechaza timestamps fuera de tolerancia y firmas mal formadas", async () => {
    expect(await verificar({ env, cuerpo, firma: await firmaValida(), timestamp: "1000000000", ahoraMs }))
      .toEqual({ ok: false, razon: "timestamp_fuera_de_tolerancia" });
    expect(await verificar({ env, cuerpo, firma: "v1=abc", timestamp: TIMESTAMP, ahoraMs }))
      .toEqual({ ok: false, razon: "firma_mal_formada" });
    expect(await verificar({ env, cuerpo, firma: await firmaValida(), timestamp: "abc", ahoraMs }))
      .toEqual({ ok: false, razon: "timestamp_mal_formado" });
  });

  it("acepta el kid anterior durante la rotación", async () => {
    const anterior = await hmacHex(env.WEBHOOK_SIGNING_SECRET_PREVIOUS!, `${TIMESTAMP}.${cuerpo}`);
    expect(await verificar({ env, cuerpo, firma: `v1=${anterior}`, timestamp: TIMESTAMP, kid: "v0", ahoraMs }))
      .toEqual({ ok: true, kid: "v0" });
    expect(await verificar({ env, cuerpo, firma: `v1=${anterior}`, timestamp: TIMESTAMP, kid: "v1", ahoraMs }))
      .toEqual({ ok: false, razon: "firma_invalida" });
  });

  it("el secreto entrante es distinto del saliente", async () => {
    const entrante = await hmacHex(env.WEBHOOK_INBOUND_SECRET!, `${TIMESTAMP}.${cuerpo}`);
    expect(await verificar({ env, cuerpo, firma: `v1=${entrante}`, timestamp: TIMESTAMP, ahoraMs, entrante: true }))
      .toEqual({ ok: true, kid: "v1" });
    expect(await verificar({ env, cuerpo, firma: `v1=${entrante}`, timestamp: TIMESTAMP, ahoraMs }))
      .toEqual({ ok: false, razon: "firma_invalida" });
  });

  it("la comparación es exacta en contenido y longitud", () => {
    expect(compararSeguro("abc", "abc")).toBe(true);
    expect(compararSeguro("abc", "abd")).toBe(false);
    expect(compararSeguro("abc", "abcd")).toBe(false);
  });

  it("sin secreto no se firma nada y la recepción sigue cerrada", async () => {
    const sinSecretos = entorno({
      WEBHOOK_SIGNING_SECRET: undefined,
      WEBHOOK_SIGNING_SECRET_PREVIOUS: undefined,
      WEBHOOK_INBOUND_SECRET: undefined,
    });
    expect(await firmar(sinSecretos, cuerpo, TIMESTAMP)).toBeNull();
    expect(await verificar({ env: sinSecretos, cuerpo, firma: await firmaValida(), timestamp: TIMESTAMP, ahoraMs, entrante: true }))
      .toEqual({ ok: false, razon: "firma_invalida" });
  });
});

describe("URL de destino", () => {
  it("solo acepta HTTPS con host", () => {
    expect(urlValida("https://crm.ejemplo.com/hook")).toBe(true);
    expect(urlValida("http://crm.ejemplo.com/hook")).toBe(false);
    expect(urlValida("javascript:alert(1)")).toBe(false);
    expect(urlValida("https://")).toBe(false);
    expect(urlValida(`https://x.com/${"a".repeat(3000)}`)).toBe(false);
    expect(urlValida(undefined)).toBe(false);
  });
});

describe("kill switch de recepción", () => {
  it("webhooks_entrantes nace apagado y solo se enciende de forma explícita", () => {
    const base = entorno();
    expect(flagActivo(base, "webhooks_entrantes")).toBe(false);
    expect(flagActivo(entorno({ FEATURE_WEBHOOKS_ENTRANTES: "on" }), "webhooks_entrantes")).toBe(true);
    expect(flagActivo(entorno({ FEATURE_WEBHOOKS_ENTRANTES: "raro" }), "webhooks_entrantes")).toBe(false);
    expect(flagActivo(base, "outbox_relay")).toBe(false);
  });

  it("el entorno declara los secretos y los kill switches del P1", () => {
    const worker = leer("src/lib/env.ts");
    for (const nombre of [
      "WEBHOOK_SIGNING_SECRET", "WEBHOOK_SIGNING_SECRET_PREVIOUS",
      "WEBHOOK_INBOUND_SECRET", "WEBHOOK_INBOUND_SECRET_PREVIOUS",
      "FEATURE_WEBHOOKS_ENTRANTES",
    ]) {
      expect(worker).toContain(nombre);
    }
  });
});

describe("superficie HTTP y contrato del P1", () => {
  it("las cuatro rutas nuevas están declaradas con su puerta", () => {
    // Etapa 2 añadió 20 rutas (37); la etapa 3, 25 de embudo y actividades (62); el login, 3 (65);
    // la Fase 1 de mensajería añade 10 rutas de configuración y vista previa, sin envíos (75);
    // la Fase 2 de WhatsApp añade 2 rutas de canal y 1 de preflight, sin envíos (78);
    // Meta Ads añade 1 preflight sin gasto (79); el shell añade 1 lista de tenants (80);
    // el alta guiada añade 1 creación de tenant (81), mismo path que la lista.
    expect(ROUTES).toHaveLength(85);
    const porPath = new Map(ROUTES.map((r) => [r.path, r]));
    expect(porPath.get("/api/v1/webhooks/endpoints")?.scope).toBe("eventos:write");
    expect(porPath.get("/api/v1/webhooks/inbound")?.scope).toBeNull();
    expect(porPath.get("/api/v1/outbox/relay")?.scope).toBe("eventos:write");
    expect(porPath.get("/api/v1/outbox/metrics")?.scope).toBe("eventos:read");
    for (const path of ["/api/v1/webhooks/endpoints", "/api/v1/outbox/relay", "/api/v1/outbox/metrics"]) {
      expect(porPath.get(path)?.recurso).toBe("eventos");
    }
  });

  it("la recepción firmada no exige token pero sí HMAC", () => {
    const worker = leer("src/routes/eventos.ts");
    expect(worker).toContain("x-fenlora-signature");
    expect(worker).toContain("x-fenlora-timestamp");
    expect(worker).toContain("x-fenlora-kid");
    expect(worker).toContain("recibirYPublicar");
    expect(worker).toContain("webhooks_entrantes");
  });

  it("los métodos se reconocen y OpenAPI publica las cuatro rutas", () => {
    for (const path of ["/api/v1/webhooks/endpoints", "/api/v1/webhooks/inbound", "/api/v1/outbox/relay"]) {
      expect(allowedMethods(path)).toBe("POST");
    }
    expect(allowedMethods("/api/v1/outbox/metrics")).toBe("GET");
    const spec = leer("openapi/openapi.yaml");
    for (const path of [
      "/api/v1/webhooks/endpoints", "/api/v1/webhooks/inbound",
      "/api/v1/outbox/relay", "/api/v1/outbox/metrics",
    ]) {
      expect(spec).toContain(`  ${path}:`);
    }
    for (const schema of ["EventEnvelope", "WebhookEndpointRequest", "WebhookInboundRequest", "OutboxMetricsResponse"]) {
      expect(spec).toContain(`    ${schema}:`);
    }
  });
});

describe("recepción atómica", () => {
  it("marcar recibido y publicar ocurren en una sola función, no en dos viajes", () => {
    const eventos = leer("src/lib/events.ts");
    const ruta = leer("src/routes/eventos.ts");
    expect(eventos).toContain("crm_recibir_evento(");
    expect(eventos).toContain("export async function recibirYPublicar");
    expect(ruta).toContain("const recepcion = await recibirYPublicar(");
    expect(ruta).not.toContain("republicar(");
    const sql = leer("migrations/0003_events_v2.sql");
    expect(sql).toContain("on conflict (tenant_id, event_id) do nothing");
    expect(sql).toContain("on conflict (tenant_id, dedupe_key) do nothing");
  });
});

describe("emisión de credenciales utilizables", () => {
  it("el script enlaza tokens de usuario con tenant y fila de users", () => {
    const script = leer("scripts/issue-token.mjs");
    expect(script).toContain('args["tenant-id"]');
    expect(script).toContain('args["user-id"]');
    expect(script).toContain("token_hash, tenant_id, user_id");
    expect(script).toContain("Un token de usuario necesita --tenant-id y --user-id juntos.");
    expect(script).toContain("Un token de servicio no puede llevar scopes de escritura");
  });
});

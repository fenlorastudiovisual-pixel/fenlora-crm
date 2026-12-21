import { describe, expect, it } from "vitest";
import {
  EVENT_VERSION,
  EVENTOS,
  canonico,
  construirEnvelope,
  esEvento,
  llaveEvento,
  schemaUrl,
} from "../src/lib/events";

const TENANT = "11111111-1111-4111-8111-111111111111";
const OTRO = "22222222-2222-4222-8222-222222222222";

describe("catálogo de eventos", () => {
  it("contiene los catorce eventos del contrato y rechaza los inventados", () => {
    expect(EVENTOS).toHaveLength(17);
    expect(EVENTOS).toContain("deal.won");
    expect(EVENTOS).toContain("demo.engaged");
    expect(EVENTOS).toContain("alert.raised");
    for (const tipo of ["invoice.issued", "order.delivered", "payment.received"]) {
      expect(EVENTOS).toContain(tipo);
      expect(esEvento(tipo)).toBe(true);
    }
    expect(esEvento("deal.won")).toBe(true);
    expect(esEvento("deal.win")).toBe(false);
    expect(esEvento(undefined)).toBe(false);
  });
});

describe("llave de idempotencia versionada", () => {
  it("la serialización canónica ignora el orden de las llaves", () => {
    expect(canonico({ b: 2, a: 1 })).toBe(canonico({ a: 1, b: 2 }));
    expect(canonico([1, { z: 3, y: 2 }])).toBe(canonico([1, { y: 2, z: 3 }]));
  });

  it("un payload distinto produce una llave distinta", async () => {
    const a = await llaveEvento("lead.created", { id: "a" }, TENANT);
    const b = await llaveEvento("lead.created", { id: "b" }, TENANT);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toBe(b);
  });

  it("el tipo forma parte de la llave", async () => {
    const a = await llaveEvento("lead.created", { id: "a" }, TENANT);
    const b = await llaveEvento("contact.updated", { id: "a" }, TENANT);
    expect(a).not.toBe(b);
  });

  it("el tenant y la versión forman parte de la llave", async () => {
    const base = await llaveEvento("deal.won", { id: "a" }, TENANT);
    expect(await llaveEvento("deal.won", { id: "a" }, OTRO)).not.toBe(base);
    expect(await llaveEvento("deal.won", { id: "a" }, TENANT, 2)).not.toBe(base);
  });
});

describe("envelope versionado", () => {
  it("publica los campos acordados y una URL de esquema determinista", () => {
    const env = construirEnvelope({
      tenantId: TENANT,
      tipo: "deal.won",
      payload: { negocio: "n1" },
      eventId: "33333333-3333-4333-8333-333333333333",
      occurredAt: "2026-11-27T00:00:00.000Z",
      traceId: "traza-1",
    });
    expect(env).toEqual({
      event_id: "33333333-3333-4333-8333-333333333333",
      event_version: EVENT_VERSION,
      tenant_id: TENANT,
      type: "deal.won",
      occurred_at: "2026-11-27T00:00:00.000Z",
      schema_url: schemaUrl("deal.won"),
      data: { negocio: "n1" },
      trace_id: "traza-1",
      causation_id: null,
      correlation_id: null,
    });
    expect(env.schema_url).toBe(`/schemas/events/v${EVENT_VERSION}/deal.won.json`);
  });

  it("un replay lleva causal distinto y event_id nuevo", () => {
    const original = construirEnvelope({ tenantId: TENANT, tipo: "deal.won", payload: {} });
    const replay = construirEnvelope({
      tenantId: TENANT,
      tipo: "deal.won",
      payload: {},
      causationId: original.event_id,
    });
    expect(replay.event_id).not.toBe(original.event_id);
    expect(replay.causation_id).toBe(original.event_id);
  });
});

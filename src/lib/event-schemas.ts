import { EVENTOS, SCHEMA_BASE, type TipoEvento } from "./events";

// Esquemas publicos de los envelopes versionados. Una sola fuente de verdad: si se agrega un tipo
// a EVENTOS sin esquema, la puerta de tests lo detecta. No se publica informacion de clientes.
// JSON Schema permite `type` como arreglo (`["string", "null"]`) y palabras como `const`/`items`.
type Propiedad = {
  type: string | string[];
  format?: string;
  description?: string;
  const?: unknown;
  items?: Record<string, unknown>;
};
type Definicion = { required: string[]; properties: Record<string, Propiedad> };

const ID: Propiedad = { type: "string", format: "uuid" };
const DEFINICIONES: Readonly<Record<TipoEvento, Definicion>> = {
  "lead.created": {
    required: ["contacto_id", "nombre"],
    properties: { contacto_id: ID, nombre: { type: "string" }, origen: { type: ["string", "null"] } },
  },
  "lead.qualified": {
    required: ["contacto_id"],
    properties: { contacto_id: ID, motivo: { type: ["string", "null"] } },
  },
  "deal.won": {
    required: ["negocio_id", "moneda"],
    properties: { negocio_id: ID, valor_cents: { type: ["integer", "null"] }, moneda: { type: "string" } },
  },
  "deal.lost": {
    required: ["negocio_id"],
    properties: { negocio_id: ID, motivo: { type: ["string", "null"] } },
  },
  "contact.updated": {
    required: ["contacto_id"],
    properties: { contacto_id: ID, campos: { type: "array", items: { type: "string" } } },
  },
  "quote.sent": {
    required: ["cotizacion_id"],
    properties: { cotizacion_id: ID, negocio_id: { type: ["string", "null"], format: "uuid" } },
  },
  "quote.accepted": {
    required: ["cotizacion_id"],
    properties: { cotizacion_id: ID, aceptada_at: { type: "string", format: "date-time" } },
  },
  "campaign.completed": {
    required: ["campana_id"],
    properties: { campana_id: ID, enviados: { type: "integer" }, entregados: { type: "integer" } },
  },
  "ticket.resolved": {
    required: ["ticket_id"],
    properties: { ticket_id: ID, resuelto_at: { type: "string", format: "date-time" } },
  },
  "demo.created": {
    required: ["demo_id"],
    properties: { demo_id: ID },
  },
  "demo.opened": {
    required: ["demo_id"],
    properties: { demo_id: ID },
  },
  "demo.engaged": {
    required: ["demo_id"],
    properties: { demo_id: ID, senal: { type: ["string", "null"] } },
  },
  "demo.expired": {
    required: ["demo_id"],
    properties: { demo_id: ID },
  },
  "alert.raised": {
    required: ["motivo"],
    properties: { motivo: { type: "string" }, severidad: { type: ["string", "null"] } },
  },
  "invoice.issued": {
    required: ["documento_ref", "total_cents", "moneda"],
    properties: {
      documento_ref: { type: "string" },
      total_cents: { type: "integer" },
      moneda: { type: "string" },
      contacto_external_ref: { type: ["string", "null"] },
    },
  },
  "order.delivered": {
    required: ["pedido_ref"],
    properties: {
      pedido_ref: { type: "string" },
      entregado_at: { type: ["string", "null"], format: "date-time" },
      contacto_external_ref: { type: ["string", "null"] },
    },
  },
  "payment.received": {
    required: ["pago_ref", "total_cents", "moneda"],
    properties: {
      pago_ref: { type: "string" },
      total_cents: { type: "integer" },
      moneda: { type: "string" },
      documento_ref: { type: ["string", "null"] },
    },
  },
};

export function esEventoConEsquema(valor: string): valor is TipoEvento {
  return (EVENTOS as readonly string[]).includes(valor) && valor in DEFINICIONES;
}

export function esquemaDe(tipo: TipoEvento): Record<string, unknown> {
  const definicion = DEFINICIONES[tipo];
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: `${tipo} · envelope v1`,
    description: `Esquema publico del evento ${tipo}. Ruta declarada: ${SCHEMA_BASE}/v1/${tipo}.json`,
    type: "object",
    required: ["event_id", "event_version", "tenant_id", "type", "occurred_at", "schema_url", "data"],
    properties: {
      event_id: ID,
      event_version: { type: "integer", const: 1 },
      tenant_id: ID,
      type: { type: "string", const: tipo },
      occurred_at: { type: "string", format: "date-time" },
      schema_url: { type: "string" },
      data: { type: "object", required: definicion.required, properties: definicion.properties },
      trace_id: { type: ["string", "null"] },
      causation_id: { type: ["string", "null"], format: "uuid" },
      correlation_id: { type: ["string", "null"] },
    },
  };
}

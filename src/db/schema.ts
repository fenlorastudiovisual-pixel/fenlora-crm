import { bigint, boolean, index, integer, jsonb, numeric, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

// Espejo de migrations/0000_foundations.sql y 0001_tenancy.sql. Si cambia aquí, cambia primero en
// la migración: la migración es la fuente de verdad y Drizzle solo describe la forma para el Worker.

export const apiTokens = pgTable("api_tokens", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  kind: text("kind").$type<"service" | "user">().notNull(),
  scopes: jsonb("scopes").$type<string[]>().notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  tenantId: uuid("tenant_id"),
  userId: uuid("user_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

// Etapa 2. Espejo de migrations/0002_plataforma.sql. La llave de idempotencia es por tenant: dos
// negocios pueden reutilizar la misma clave sin verse la respuesta del otro.
export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    clave: text("clave").notNull(),
    metodo: text("metodo").notNull(),
    ruta: text("ruta").notNull(),
    estado: text("estado").$type<"en_proceso" | "completado">().notNull().default("en_proceso"),
    status: integer("status"),
    respuesta: jsonb("respuesta"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    lockedAt: timestamp("locked_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_idempotency_keys_tenant").on(t.tenantId)],
);

// Contador en Neon, no en memoria: dos instancias del Worker comparten la misma ventana.
export const rateLimits = pgTable(
  "rate_limits",
  {
    tenantId: uuid("tenant_id").notNull(),
    ventana: text("ventana").$type<"write_minuto" | "read_minuto">().notNull(),
    inicio: timestamp("inicio", { withTimezone: true }).notNull(),
    cantidad: bigint("cantidad", { mode: "number" }).notNull().default(0),
  },
  (t) => [index("idx_rate_limits_tenant").on(t.tenantId)],
);

export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    actor: text("actor").notNull(),
    action: text("action").notNull(),
    target: text("target").notNull(),
    detail: jsonb("detail"),
    traceId: text("trace_id"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_log_tenant_at").on(t.tenantId, t.at.desc())],
);

export const tenants = pgTable(
  "tenants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id"),
    externalRef: text("external_ref").notNull().unique(),
    nombre: text("nombre").notNull(),
    plan: text("plan").$type<"inicio" | "pro" | "equipo">().notNull(),
    estado: text("estado").$type<"activo" | "suspendido" | "baja">().notNull().default("activo"),
    nicheId: text("niche_id"),
    planProvenance: text("plan_provenance").notNull().default("confirmado_dueno_2026-11-28"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    suspendedAt: timestamp("suspended_at", { withTimezone: true }),
    deprovisionedAt: timestamp("deprovisioned_at", { withTimezone: true }),
  },
  (t) => [index("idx_tenants_tenant").on(t.tenantId)],
);

export const planCatalog = pgTable("plan_catalog", {
  planKey: text("plan_key").primaryKey(),
  nombreVisible: text("nombre_visible").notNull(),
  funciones: jsonb("funciones").$type<string[]>().notNull(),
  topes: jsonb("topes").$type<Record<string, number>>().notNull(),
  provenance: text("provenance").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const usage = pgTable(
  "usage",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    periodo: text("periodo").notNull(),
    recurso: text("recurso").$type<"contactos" | "mensajes" | "tokens_ia" | "usuarios" | "numeros_wa" | "correos" | "almacenamiento">().notNull(),
    cantidad: bigint("cantidad", { mode: "number" }).notNull().default(0),
    fuente: text("fuente").$type<"medido" | "simulado" | "no_medido">().notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_usage_tenant").on(t.tenantId)],
);

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    email: text("email").notNull(),
    nombre: text("nombre").notNull(),
    rol: text("rol").$type<"dueno" | "admin" | "vendedor" | "agente" | "lector">().notNull(),
    estado: text("estado").$type<"activo" | "inactivo">().notNull().default("activo"),
    // Login: solo la huella PBKDF2, nunca la contraseña en claro.
    passwordHash: text("password_hash"),
    passwordUpdatedAt: timestamp("password_updated_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_users_tenant").on(t.tenantId)],
);

// Sesiones del navegador. La cookie lleva un valor crudo; aquí solo se guarda su hash con pepper.
export const sesiones = pgTable(
  "sesiones",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    userId: uuid("user_id").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [index("idx_sesiones_tenant").on(t.tenantId), index("idx_sesiones_usuario").on(t.tenantId, t.userId)],
);

export const empresas = pgTable(
  "empresas",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    nombre: text("nombre").notNull(),
    nit: text("nit"),
    externalRef: text("external_ref"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_empresas_tenant").on(t.tenantId)],
);

export const contactos = pgTable(
  "contactos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    empresaId: uuid("empresa_id"),
    nombre: text("nombre").notNull(),
    email: text("email"),
    telefono: text("telefono"),
    origen: text("origen"),
    consentimiento: jsonb("consentimiento"),
    externalRef: text("external_ref"),
    // Etapa 2: fusion logica reversible. El duplicado se marca, nunca se borra.
    duplicadoDe: uuid("duplicado_de"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_contactos_tenant").on(t.tenantId)],
);

// Etapa 2 · ficha 360. Espejo de migrations/0005_contactos360.sql.
export const etiquetas = pgTable(
  "etiquetas",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    nombre: text("nombre").notNull(),
    color: text("color"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_etiquetas_tenant").on(t.tenantId)],
);

export const contactoEtiquetas = pgTable(
  "contacto_etiquetas",
  {
    tenantId: uuid("tenant_id").notNull(),
    contactoId: uuid("contacto_id").notNull(),
    etiquetaId: uuid("etiqueta_id").notNull(),
    activo: boolean("activo").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_contacto_etiquetas_tenant").on(t.tenantId), index("idx_contacto_etiquetas_contacto").on(t.tenantId, t.contactoId)],
);

export const campos = pgTable(
  "campos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    clave: text("clave").notNull(),
    etiqueta: text("etiqueta").notNull(),
    tipo: text("tipo").$type<"texto" | "numero" | "booleano" | "fecha" | "lista">().notNull(),
    opciones: jsonb("opciones").$type<string[]>(),
    activo: boolean("activo").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_campos_tenant").on(t.tenantId)],
);

export const campoValores = pgTable(
  "campo_valores",
  {
    tenantId: uuid("tenant_id").notNull(),
    contactoId: uuid("contacto_id").notNull(),
    campoId: uuid("campo_id").notNull(),
    valorTexto: text("valor_texto"),
    valorNumero: numeric("valor_numero"),
    valorBooleano: boolean("valor_booleano"),
    valorFecha: timestamp("valor_fecha", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_campo_valores_tenant").on(t.tenantId), index("idx_campo_valores_contacto").on(t.tenantId, t.contactoId)],
);

export const contactoHistorial = pgTable(
  "contacto_historial",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    contactoId: uuid("contacto_id").notNull(),
    accion: text("accion").notNull(),
    detalle: jsonb("detalle"),
    traceId: text("trace_id"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_contacto_historial_tenant").on(t.tenantId), index("idx_contacto_historial_contacto").on(t.tenantId, t.contactoId, t.at.desc())],
);

export const contactoFusiones = pgTable(
  "contacto_fusiones",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    ganadorId: uuid("ganador_id").notNull(),
    duplicadoId: uuid("duplicado_id").notNull(),
    snapshot: jsonb("snapshot").notNull(),
    revertidaAt: timestamp("revertida_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_contacto_fusiones_tenant").on(t.tenantId)],
);

export const negocios = pgTable(
  "negocios",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    contactoId: uuid("contacto_id"),
    empresaId: uuid("empresa_id"),
    titulo: text("titulo").notNull(),
    etapa: text("etapa").notNull().default("nuevo"),
    valorCents: bigint("valor_cents", { mode: "number" }),
    moneda: text("moneda").notNull().default("COP"),
    probabilidad: integer("probabilidad"),
    ganado: boolean("ganado").notNull().default(false),
    perdido: boolean("perdido").notNull().default(false),
    motivoPerdida: text("motivo_perdida"),
    // Etapa 3: embudo configurable. Las columnas antiguas siguen intactas.
    embudoId: uuid("embudo_id"),
    etapaId: uuid("etapa_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_negocios_tenant").on(t.tenantId)],
);

// Etapa 3 · embudos y secuencias. Espejo de migrations/0006_embudo_actividades.sql.
export const embudos = pgTable(
  "embudos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    nombre: text("nombre").notNull(),
    activo: boolean("activo").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_embudos_tenant").on(t.tenantId)],
);

export const etapasEmbudo = pgTable(
  "etapas_embudo",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    embudoId: uuid("embudo_id").notNull(),
    nombre: text("nombre").notNull(),
    orden: integer("orden").notNull(),
    probabilidad: integer("probabilidad").notNull().default(0),
    esCierre: boolean("es_cierre").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_etapas_embudo_tenant").on(t.tenantId), index("idx_etapas_embudo_orden").on(t.embudoId, t.orden)],
);

export const motivosPerdida = pgTable(
  "motivos_perdida",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    nombre: text("nombre").notNull(),
    activo: boolean("activo").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_motivos_perdida_tenant").on(t.tenantId)],
);

export const negocioMovimientos = pgTable(
  "negocio_movimientos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    negocioId: uuid("negocio_id").notNull(),
    desdeEtapa: text("desde_etapa"),
    hastaEtapa: text("hasta_etapa").notNull(),
    actor: text("actor").notNull(),
    detalle: jsonb("detalle"),
    traceId: text("trace_id"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_negocio_movimientos_tenant").on(t.tenantId), index("idx_negocio_movimientos_negocio").on(t.tenantId, t.negocioId, t.at.desc())],
);

export const secuencias = pgTable(
  "secuencias",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    nombre: text("nombre").notNull(),
    activa: boolean("activa").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_secuencias_tenant").on(t.tenantId)],
);

export const secuenciaPasos = pgTable(
  "secuencia_pasos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    secuenciaId: uuid("secuencia_id").notNull(),
    numero: integer("numero").notNull(),
    dias: integer("dias").notNull().default(0),
    tipo: text("tipo").$type<"tarea" | "llamada" | "reunion" | "recordatorio">().notNull(),
    descripcion: text("descripcion").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_secuencia_pasos_secuencia").on(t.tenantId, t.secuenciaId, t.numero)],
);

export const secuenciaInscripciones = pgTable(
  "secuencia_inscripciones",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    secuenciaId: uuid("secuencia_id").notNull(),
    negocioId: uuid("negocio_id").notNull(),
    estado: text("estado").$type<"activa" | "detenida" | "completada">().notNull().default("activa"),
    motivoDetencion: text("motivo_detencion"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_secuencia_inscripciones_tenant").on(t.tenantId), index("idx_secuencia_inscripciones_negocio").on(t.tenantId, t.negocioId)],
);

export const actividades = pgTable(
  "actividades",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    negocioId: uuid("negocio_id"),
    contactoId: uuid("contacto_id"),
    // Etapa 3: responsable de la tarea para «mis tareas del día».
    responsableId: uuid("responsable_id"),
    tipo: text("tipo").notNull(),
    descripcion: text("descripcion"),
    dueAt: timestamp("due_at", { withTimezone: true }),
    doneAt: timestamp("done_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_actividades_tenant").on(t.tenantId)],
);

export const cotizaciones = pgTable(
  "cotizaciones",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    negocioId: uuid("negocio_id"),
    numero: text("numero").notNull(),
    estado: text("estado").notNull().default("borrador"),
    totalCents: bigint("total_cents", { mode: "number" }),
    moneda: text("moneda").notNull().default("COP"),
    emitidaAt: timestamp("emitida_at", { withTimezone: true }),
    aceptadaAt: timestamp("aceptada_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_cotizaciones_tenant").on(t.tenantId)],
);

export const tickets = pgTable(
  "tickets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    contactoId: uuid("contacto_id"),
    asunto: text("asunto").notNull(),
    estado: text("estado").notNull().default("abierto"),
    prioridad: text("prioridad").notNull().default("normal"),
    cola: text("cola"),
    slaDueAt: timestamp("sla_due_at", { withTimezone: true }),
    resueltoAt: timestamp("resuelto_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_tickets_tenant").on(t.tenantId)],
);

export const mensajes = pgTable(
  "mensajes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    ticketId: uuid("ticket_id"),
    contactoId: uuid("contacto_id"),
    canal: text("canal").notNull().default("whatsapp"),
    direccion: text("direccion").$type<"entrante" | "saliente">().notNull(),
    plantillaId: text("plantilla_id"),
    categoria: text("categoria"),
    cswId: text("csw_id"),
    estado: text("estado").notNull().default("pendiente"),
    costoCents: bigint("costo_cents", { mode: "number" }),
    costoReason: text("costo_reason"),
    externalId: text("external_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_mensajes_tenant").on(t.tenantId)],
);

export const campanas = pgTable(
  "campanas",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    nombre: text("nombre").notNull(),
    estado: text("estado").notNull().default("borrador"),
    segmento: jsonb("segmento"),
    programadaAt: timestamp("programada_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_campanas_tenant").on(t.tenantId)],
);

export const eventosOutbox = pgTable(
  "eventos_outbox",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    tipo: text("tipo").notNull(),
    payload: jsonb("payload").notNull(),
    traceId: text("trace_id"),
    dedupeKey: text("dedupe_key").notNull(),
    estado: text("estado").notNull().default("pendiente"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    // P1: envelope versionado, lease, backoff y DLQ. Espejo de 0003_events_v2.sql.
    eventId: uuid("event_id"),
    eventVersion: integer("event_version").notNull().default(1),
    schemaUrl: text("schema_url"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }),
    causationId: uuid("causation_id"),
    correlationId: text("correlation_id"),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    lastError: text("last_error"),
    dlqAt: timestamp("dlq_at", { withTimezone: true }),
  },
  (t) => [index("idx_eventos_outbox_tenant").on(t.tenantId)],
);

export const eventosRecibidos = pgTable(
  "eventos_recibidos",
  {
    tenantId: uuid("tenant_id").notNull(),
    eventId: uuid("event_id").notNull(),
    tipo: text("tipo").notNull(),
    traceId: text("trace_id"),
    processedAt: timestamp("processed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_eventos_recibidos_tenant").on(t.tenantId)],
);

export const webhookEndpoints = pgTable(
  "webhook_endpoints",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    url: text("url").notNull(),
    eventTypes: jsonb("event_types").$type<string[]>().notNull(),
    activo: boolean("activo").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_webhook_endpoints_tenant").on(t.tenantId)],
);

export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    endpointId: uuid("endpoint_id").notNull(),
    eventId: uuid("event_id").notNull(),
    status: text("status").$type<"ok" | "reintentando" | "dlq">().notNull(),
    responseCode: integer("response_code"),
    signatureKid: text("signature_kid").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_webhook_deliveries_tenant").on(t.tenantId)],
);

// Fase 1 de mensajería. Espejo de migrations/0010_mensajeria_base.sql (aplicada en Neon). Fase 1 no
// envía nada: la tabla `mensajeriaEnvios` existe para consultas futuras y su disparador en la base
// rechaza plantillas no aprobadas y contactos en opt_out.
export const mensajeriaCanales = pgTable(
  "mensajeria_canales",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    canal: text("canal").$type<"whatsapp" | "meta_ads">().notNull(),
    cuentaRef: text("cuenta_ref").notNull(),
    estado: text("estado").$type<"inactivo" | "activo" | "suspendido">().notNull().default("inactivo"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_mensajeria_canales_tenant").on(t.tenantId)],
);

export const contactoConsentimientos = pgTable(
  "contacto_consentimientos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    contactoId: uuid("contacto_id").notNull(),
    canal: text("canal").$type<"whatsapp" | "meta_ads">().notNull(),
    estado: text("estado").$type<"sin_confirmar" | "opt_in" | "opt_out">().notNull(),
    fuente: text("fuente").notNull(),
    evidencia: text("evidencia"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [index("idx_cconsent_tenant_contacto").on(t.tenantId, t.contactoId)],
);

export const mensajeriaPlantillas = pgTable(
  "mensajeria_plantillas",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    canal: text("canal").$type<"whatsapp" | "meta_ads">().notNull(),
    nombre: text("nombre").notNull(),
    referenciaMeta: text("referencia_meta"),
    idioma: text("idioma").notNull().default("es"),
    componentes: jsonb("componentes").$type<unknown[]>().notNull().default([]),
    estado: text("estado")
      .$type<"borrador" | "enviada" | "aprobada" | "rechazada" | "expirada">()
      .notNull()
      .default("borrador"),
    aprobadaAt: timestamp("aprobada_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_mplantillas_tenant_estado").on(t.tenantId, t.estado)],
);

export const mensajeriaAudiencias = pgTable(
  "mensajeria_audiencias",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    nombre: text("nombre").notNull(),
    regla: jsonb("regla").$type<Record<string, unknown>>().notNull(),
    estado: text("estado").$type<"borrador" | "generada" | "archivada">().notNull().default("borrador"),
    totalContactos: integer("total_contactos").notNull().default(0),
    generadaAt: timestamp("generada_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_mensajeria_audiencias_tenant").on(t.tenantId)],
);

export const mensajeriaAudienciaContactos = pgTable(
  "mensajeria_audiencia_contactos",
  {
    tenantId: uuid("tenant_id").notNull(),
    audienciaId: uuid("audiencia_id").notNull(),
    contactoId: uuid("contacto_id").notNull(),
  },
  (t) => [index("idx_maudiencia_contactos_tenant").on(t.tenantId, t.audienciaId)],
);

export const mensajeriaCampanas = pgTable(
  "mensajeria_campanas",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    canal: text("canal").$type<"whatsapp" | "meta_ads">().notNull(),
    nombre: text("nombre").notNull(),
    audienciaId: uuid("audiencia_id"),
    plantillaId: uuid("plantilla_id"),
    externoId: text("externo_id"),
    estado: text("estado")
      .$type<"borrador" | "programada" | "en_curso" | "pausada" | "finalizada" | "cancelada">()
      .notNull()
      .default("borrador"),
    creadoPor: uuid("creado_por"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (t) => [index("idx_mcampanas_tenant_estado").on(t.tenantId, t.estado)],
);

export const mensajeriaEnvios = pgTable(
  "mensajeria_envios",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    campanaId: uuid("campana_id").notNull(),
    contactoId: uuid("contacto_id").notNull(),
    plantillaId: uuid("plantilla_id").notNull(),
    estado: text("estado")
      .$type<"pendiente" | "enviado" | "entregado" | "leido" | "fallido" | "cancelado">()
      .notNull()
      .default("pendiente"),
    proveedorId: text("proveedor_id"),
    intentos: integer("intentos").notNull().default(0),
    errorCodigo: text("error_codigo"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    enviadoAt: timestamp("enviado_at", { withTimezone: true }),
    actualizadoAt: timestamp("actualizado_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_menvios_tenant_campana_estado").on(t.tenantId, t.campanaId, t.estado)],
);

export const mensajeriaEventos = pgTable(
  "mensajeria_eventos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    envioId: uuid("envio_id"),
    proveedorEventoId: text("proveedor_evento_id").notNull(),
    tipo: text("tipo").notNull(),
    detalle: jsonb("detalle").$type<Record<string, unknown>>().notNull().default({}),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_meventos_tenant_envio").on(t.tenantId, t.envioId)],
);

export const mensajeriaContadores = pgTable(
  "mensajeria_contadores",
  {
    tenantId: uuid("tenant_id").notNull(),
    canal: text("canal").$type<"whatsapp" | "meta_ads">().notNull(),
    ventana: text("ventana").$type<"minuto" | "mes">().notNull(),
    inicio: timestamp("inicio", { withTimezone: true }).notNull(),
    cantidad: bigint("cantidad", { mode: "number" }).notNull().default(0),
  },
  (t) => [index("idx_mensajeria_contadores_tenant").on(t.tenantId)],
);

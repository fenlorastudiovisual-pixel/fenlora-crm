# Roadmap FENLORA CRM

Estado de referencia: `0.8.5-meta-ads-f2`, deploy `a787d15e-d5f2-4263-a757-65a2c6f1a54d`.
Este documento registra el orden acordado con el dueño y el estado real de cada fase.
No promete fechas ni capacidades: cada punto marca si está verificado, declarado o pendiente.

## Orden acordado

seguridad → datos → consentimiento → un canal → el otro → panel

## Fase 0 · Base del CRM de ventas

**HECHO**

- Clientes (contactos), empresas, etiquetas y campos personalizados.
- Negocios con embudo kanban, etapas, movimientos, ganar/perder/reabrir.
- Actividades y secuencias.
- Multitenant con aislamiento por tenant (RLS).
- Eventos/outbox y webhooks.
- Tablero web con indicativos de país y monedas.

## Fase 1 · Seguridad y acceso

**HECHO**

- Login con contraseña (PBKDF2, 100000 iteraciones) y sesiones HttpOnly.
- Cloudflare Access como segunda capa en `crm.fenloravisual.com`.
- **declarado por el dueño**: Access apareció y luego el login normal.
- **NO VERIFICADO** por el asistente; solo el dueño puede comprobarlo en su navegador.

## Fase 2 · Datos reales

**EN CURSO**

- Tenant real: `FENLORA VISUAL STUDIO`, embudo `Ventas FENLORA`, 4 etapas.
- Alta de cliente y negocio desde la web, sin modo ejemplo.
- **NO VERIFICADO**: que ya exista el primer cliente/negocio real creado por el dueño.
- Samjuro: en espera, como negocio propio dentro de FENLORA cuando el dueño lo decida.

## Fase 3 · Consentimiento

**PENDIENTE**

- Registrar `opt_in` / `opt_out` reales por contacto y canal.
- La base existe: tabla `contacto_consentimientos` con RLS.
- La API tiene `GET` y `POST /api/v1/mensajeria/consentimientos`.
- La interfaz web todavía no tiene pantalla de consentimiento.
- **NO VERIFICADO** con datos reales.

## Fase 4 · Canal WhatsApp

**PARCIAL**

- Fase 1 hecha: configuración, plantillas, audiencias y campañas en borrador, sin envío.
- Fase 2 hecha: registro de canal y preflight; siempre `envios_habilitados:false`.
- Fase 3 pendiente:
  - Cuenta de WhatsApp Business: por crear.
  - Número dedicado distinto: pendiente.
  - Secretos cargados en la terminal del dueño con `wrangler secret put`: no cargados.
  - Plantillas aprobadas.
  - Envío real: solo el `dueno` de cada tenant; `admin`, `vendedor` y `mensajeria:send` quedan fuera.

## Fase 5 · Canal Meta Ads

**PARCIAL**

- Fase 2 hecha: registro de canal y preflight sin gasto, sin API y sin envíos.
- Fase 3 pendiente:
  - Cuenta publicitaria separada: por crear.
  - Secretos `META_ADS_ACCESS_TOKEN` y `META_ADS_ACCOUNT_ID`: no cargados.
  - Remarketing real y gasto: no construidos.

## Fase 6 · Panel

**PENDIENTE**

- Panel sobre datos reales del tenant, sin modo demo.
- No construido.

## Fase 7 · Tenants clientes

**DESPUÉS**

- Cuando todo esté perfeccionado y el dueño lo autorice.
- Existe `POST /api/v1/provision` y el RBAC por tenant.
- Alta automática de tenants y aprovisionamiento por cliente: no construidos.

## Fase 8 · Integraciones y expansión

**NO CONSTRUIDO**

- Conexión de otros sistemas del dueño por API (la superficie de eventos/webhooks ya existe).
- ERP/productos, IA conversacional, bots de texto/llamadas, CRM de soporte.

## Visión a futuro · CRM ultra completo

**declarado por el dueño**: quiere que el CRM sea ultra completo, que al elegir el nicho se activen
los módulos necesarios y que complemente sus otros sistemas. Esta lista es un objetivo, no una
capacidad existente. El estado real de cada bloque se marca al inicio; nada de esto se promete por
fecha.

### 1. Gestión de datos y contactos · estado actual: PARCIAL

- Objetivo: ficha única de 360 grados con datos de contacto, empresas asociadas, historial de
  compras, cotizaciones, contratos y preferencias en un solo lugar.
- Objetivo: registro automático de interacciones (correos, llamadas, reuniones, visitas web y
  chats) en una línea de tiempo compartida.
- Objetivo: segmentación y etiquetado por industria, etapa de compra, ubicación, comportamiento o
  nivel de interés.
- Objetivo: control de consentimiento (opt-in) y auditoría con historial de cambios por usuario.
- Hoy existe: contactos, empresas, etiquetas, campos personalizados, historial, importación y
  exportación, consentimientos por API.
- Falta: cotizaciones, contratos, preferencias, captura automática de interacciones y auditoría
  completa por usuario.

### 2. Gestión comercial y ventas · estado actual: PARCIAL

- Objetivo: embudo visual por etapas con valores estimados.
- Objetivo: calificación de prospectos (lead scoring) según interacciones.
- Objetivo: tareas y recordatorios con responsables asignados automáticamente.
- Objetivo: creación y seguimiento de cotizaciones, con aviso de apertura por el cliente.
- Objetivo: pronóstico de ventas (forecasting) por probabilidad de cierre.
- Hoy existe: embudos, etapas, kanban, mover, ganar, perder, reabrir, movimientos, actividades y
  calendario.
- Falta: lead scoring, asignación automática, cotizaciones y forecasting.

### 3. Marketing y automatización · estado actual: PARCIAL

- Objetivo: flujos de nutrición disparados por acciones del usuario.
- Objetivo: campañas multicanal segmentadas por correo, SMS o mensajería con plantillas.
- Objetivo: captura automática de leads desde formularios web, anuncios y landing pages.
- Hoy existe: secuencias con pasos por días, campañas, plantillas, canales y preflight de WhatsApp y
  Meta Ads, sin envíos reales.
- Falta: envíos, disparadores por comportamiento, correo/SMS y captura de leads.

### 4. Atención al cliente y omnicanalidad · estado actual: NO CONSTRUIDO

- Objetivo: bandeja de entrada unificada (WhatsApp, Instagram, Facebook, chat web y correo).
- Objetivo: tickets de soporte con prioridad y SLA.
- Objetivo: agendamiento y posventa con citas, mantenimientos, renovaciones y encuestas.
- Hoy existe: solo calendario y actividades.

### 5. Analítica, IA e integraciones · estado actual: PARCIAL

- Objetivo: reportes y paneles en tiempo real (conversión, tiempo de cierre, motivos de pérdida,
  rendimiento por vendedor).
- Objetivo: asistentes y agentes de IA que redacten, resuman y predigan abandono.
- Objetivo: integraciones con ERP, facturación electrónica, pasarelas de pago, POS y automatización.
- Objetivo: roles, permisos y acceso móvil.
- Hoy existe: métricas, uso, métricas de outbox, RBAC de 5 roles, scopes, aislamiento por tenant,
  API Bearer, webhooks y OpenAPI.
- Falta: paneles completos, IA, integraciones concretas, app móvil.

### Activación por nicho · estado actual: NO CONSTRUIDO

- El tenant guarda `niche_id` y existen banderas de funciones y catálogo de planes.
- **NO CONSTRUIDO**: que el nicho encienda módulos automáticamente.

### ERP · estado actual: NO CONSTRUIDO

- El CRM **no** es un ERP: no tiene inventario, facturación, contabilidad, compras ni punto de venta.
- La vía recomendada es **conectar** el ERP del dueño por API/webhooks, no reimplementarlo dentro
  del CRM.
- **NO VERIFICADO**: qué ERP desarrolla el dueño, qué módulos cubre y si expone API.

## Decisión de arquitectura · ERP + CRM (2026-12-14)

**declarado por el dueño**: quiere un solo sistema donde el Super Admin decida por cliente si
tiene ERP, CRM o ambos, y que el sistema se configure dinámicamente según lo contratado.

**Decisión adoptada: Opción C** — dos motores separados por dentro, un solo plano de control y
una sola experiencia por fuera. No se fusionan los códigos ni las bases.

### Principios

1. Cada producto funciona solo: solo ERP, solo CRM o ambos.
2. No se elimina `customers` del ERP ni `contactos` del CRM.
3. Ningún sistema depende del otro para operar.
4. La integración entre ambos es un módulo opcional por tenant.
5. Una sola alta de tenant y una sola administración comercial.
6. El acceso puede ser único sin compartir base de datos.

### Fases

| Fase | Qué se hace | Estado |
| --- | --- | --- |
| 0 | Documentar la decisión en este roadmap | **HECHO** |
| 1 | Elegir el plano de control y el modelo de tenants compartido | PENDIENTE |
| 2 | Mapa `tenant ↔ erp_slug ↔ crm_tenant_id` | PENDIENTE |
| 3 | Identidad única (SSO compartido) | **DECIDIDO**: SSO compartido; implementación PENDIENTE |
| 4 | Activación dinámica: el Super Admin enciende `erp`, `crm` o ambos y aprovisiona lo necesario | PENDIENTE |
| 5 | Integración opcional de eventos con firma HMAC | PENDIENTE |
| 6 | Regla de propiedad de datos maestros y sincronización opcional | PENDIENTE |

### Recomendación pendiente de confirmar

- Usar el Super Admin del ERP como plano de control comercial, porque ya administra tenants,
  planes, módulos, flags y suscripciones; el CRM se activaría como un módulo más.
- Mantener dos Workers y dos bases Neon separadas.
- No fusionar los códigos Next.js del ERP con el Worker Hono del CRM.

**NO CONSTRUIDO**: las fases 1 a 6. Requieren autorización explícita antes de cualquier
migración o deploy. Los secretos se cargan en la terminal del dueño, nunca en el chat.

### Varias personas por venta con roles · OBJETIVO FUTURO

**declarado por el dueño**: el CRM debe superar en capacidades a Salesforce, HubSpot, Pipedrive,
Odoo y demás referencias del mercado. Objetivo explícito: vender mejor que ellos, no solo imitarlos.

**decisión registrada** (2026-12-16):

- Una venta podrá tener **varias personas**, con una marcada como **principal** (la que recibe
  mensajes y a la que se le pide consentimiento).
- Roles propuestos: decisor, campeón, usuario, influenciador, técnico/legal y portero.
- Hoy cada venta tiene exactamente una persona (`contacto_id`) y opcionalmente una empresa.
  **NO CONSTRUIDO**: la relación múltiple, los roles y la migración necesaria.
- Se implementará solo cuando un cliente real lo necesite y con migración autorizada.

## Reglas permanentes

- No se ejecutan migraciones, deploys ni acciones destructivas sin autorización explícita del dueño.
- Los secretos se cargan en la terminal del dueño con `wrangler secret put`, nunca en el chat.
- No se tocan otros proyectos del dueño en Cloudflare.
- El catálogo de planes sigue `provisional_no_acordado`.
- Toda afirmación se marca como **verificado**, **declarado** o **NO VERIFICADO**.

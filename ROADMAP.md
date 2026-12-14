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

## Reglas permanentes

- No se ejecutan migraciones, deploys ni acciones destructivas sin autorización explícita del dueño.
- Los secretos se cargan en la terminal del dueño con `wrangler secret put`, nunca en el chat.
- No se tocan otros proyectos del dueño en Cloudflare.
- El catálogo de planes sigue `provisional_no_acordado`.
- Toda afirmación se marca como **verificado**, **declarado** o **NO VERIFICADO**.

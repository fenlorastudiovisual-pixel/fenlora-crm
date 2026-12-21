# Contrato de integración ERP ↔ CRM

**Estado**: BORRADOR. Sin implementar en ningún lado. Cada requisito marcado PENDIENTE necesita
decisión del dueño.
**Repos**: `ERP-MULTITENANT` (Next.js, Cloudflare Worker `erp-multitenant`, Neon propio) y
`FENLORA-CMR` (Hono, Cloudflare Worker `fenlora-crm`, Neon propio).
**Fecha**: 2026-12-14.

## 0. Regla de convivencia entre los dos chats

- Un chat por repositorio: el chat del ERP edita solo `ERP-MULTITENANT`; este chat edita solo
  `FENLORA-CMR`.
- Ningún chat modifica el repo del otro.
- Este documento es la fuente de verdad del contrato. Si cambia, se cambia aquí primero y luego en
  ambos repos.
- Los secretos nunca van al chat ni al repo: se cargan con `wrangler secret put` en la terminal
  del dueño.

## 1. Decisión de arquitectura

**Opción C**: dos motores separados por dentro (dos Workers, dos bases Neon), un solo plano de
control y una sola experiencia por fuera.

- No se fusionan los códigos.
- No se comparte base de datos.
- No se elimina `customers` del ERP ni `contactos` del CRM.
- Cada producto funciona solo: solo ERP, solo CRM o ambos.
- La integración es opcional por tenant.

## 2. Plano de control · CONFIRMADO

**confirmado por el dueño (2026-12-14)**: el **Super Admin del ERP** administra tenants, planes,
módulos y suscripciones. El CRM se registra como un módulo activable (`crm`).

Flujo propuesto para un tenant nuevo:

1. El dueño crea el negocio en el Super Admin del ERP.
2. Marca si tendrá `erp`, `crm` o ambos.
3. Si tiene CRM, el ERP llama al CRM:
   `POST https://crm.fenloravisual.com/api/v1/provision`
   con un token de servicio (`tenant:admin`), nunca con credenciales de usuario.
4. El CRM crea su tenant y responde con su `tenant_id`.
5. Se guarda la equivalencia (sección 3).

**PENDIENTE**: ¿quién decide el identificador del tenant, el ERP o el CRM? Recomendación: el ERP
crea el `tenant_ref` externo y el CRM lo guarda como `external_ref`.

## 3. Mapa de tenants · PENDIENTE

Tabla propuesta en el ERP (plano de control):

| Campo | Tipo | Descripción |
| --- | --- | --- |
| `tenant_id` | uuid | Tenant del ERP |
| `erp_slug` | text | Identificador público del ERP |
| `crm_tenant_id` | uuid | Tenant del CRM |
| `products` | text[] | `erp`, `crm` o ambos |
| `integration_enabled` | boolean | Si se sincronizan datos |

El CRM no necesita la tabla completa: solo `external_ref` en su tenant o en sus contactos.

## 4. Identidad · CONFIRMADO

**confirmado por el dueño (2026-12-14)**: opción B, inicio de sesión único compartido entre ERP y
CRM. No dos contraseñas para dos paneles.

- Base propuesta: Cloudflare Access como identidad compartida en el borde, con el mismo correo
  permitido en ambos dominios.
- Después de Access, el ERP y el CRM deben aceptar una identidad firmada y de vida corta para no
  volver a pedir credenciales dentro de cada aplicación.
- El CRM ya tiene login con contraseña (PBKDF2) y Cloudflare Access.
- El ERP usa Cloudflare Access y su propio login de negocio.
- **recomendación aceptada por el dueño (2026-12-14)**: Cloudflare Access en el borde + identidad
  firmada de vida corta.
- **PENDIENTE de diseño**: qué sistema emite el token de sesión compartido y cuánto dura. No se
  implementa hasta cerrar ese diseño.

## 5. Propiedad de datos · CONFIRMADO

**confirmado por el dueño (2026-12-14)**: se adopta la tabla siguiente como recomendada.

| Entidad | Propuesta |
| --- | --- |
| Contactos/personas | CRM |
| Consentimiento de mensajería | CRM |
| Conversaciones y canales | CRM |
| Productos y presentaciones | ERP |
| Stock y movimientos | ERP |
| Pedidos de venta | ERP |
| Cotizaciones | ERP |
| Facturas operativas y pagos | ERP |
| Proveedores y compras | ERP |
| Usuarios y roles | Cada sistema los suyos, con el mismo correo |

Si un negocio tiene solo ERP, el ERP mantiene sus `customers` completos.
Si tiene solo CRM, el CRM mantiene sus `contactos` completos.
Si tiene ambos y activa la integración, se enlazan por `external_ref`.

## 6. Catálogo de eventos · PENDIENTE

Formato: JSON con `evento`, `id`, `tenant_ref`, `ocurrido_en`, `datos`.

### CRM → ERP

- `contact.created`: nueva persona con `external_ref`, sin datos sensibles en el cuerpo.
- `contact.updated`: solo campos cambiados.
- `deal.won`: oportunidad ganada con valor, moneda y referencia.

### ERP → CRM

- `invoice.issued`: factura emitida con referencia y total.
- `order.delivered`: pedido entregado.
- `payment.received`: pago recibido.

Regla: los cuerpos llevan identificadores y totales, nunca teléfonos, correos completos ni
contenido de conversaciones.

**Orden confirmado por el dueño (2026-12-14)**: el primer evento implementado será ERP → CRM.

## 7. Transporte y seguridad · PENDIENTE

- Webhooks HTTPS únicamente.
- Firma HMAC SHA-256 con secreto por tenant, cabecera `x-fenlora-signature`.
- `Idempotency-Key` en cada evento; el receptor deduplica.
- Reintentos acotados con espera exponencial y lista de fallos.
- Registro de entregas sin datos personales.
- Rotación de secretos por `wrangler secret put`.

## 7 bis. Formato exacto del evento ERP → CRM

**verificado en el CRM (2026-12-21)**: el receptor ya existe (`POST /api/v1/webhooks/inbound`) y
es idempotente. No hace falta construir otro.

- Endpoint: `POST https://crm.fenloravisual.com/api/v1/webhooks/inbound`
- Cabeceras obligatorias:
  - `content-type: application/json`
  - `x-fenlora-timestamp: <segundos unix, 10 dígitos>`
  - `x-fenlora-kid: v1`
  - `x-fenlora-signature: v1=<hex HMAC-SHA256>`
- Firma: `HMAC-SHA256(secreto, "${timestamp}.${cuerpoCrudo}")` con el secreto
  `WEBHOOK_INBOUND_SECRET`. El timestamp va dentro del material firmado.
- Cuerpo:

```json
{
  "tenant_id": "<uuid del tenant del CRM>",
  "event_id": "<uuid único del evento>",
  "tipo": "invoice.issued",
  "payload": { "documento_ref": "FAC-001", "total_cents": 123400, "moneda": "COP" },
  "trace_id": "opcional"
}
```

- Tipos aceptados y payload mínimo (JSON Schema público en
  `/schemas/events/v1/<tipo>.json`):

| tipo | payload mínimo |
| --- | --- |
| `invoice.issued` | `documento_ref` (texto), `total_cents` (entero), `moneda` (texto), `contacto_external_ref` opcional |
| `order.delivered` | `pedido_ref` (texto), `entregado_at` opcional, `contacto_external_ref` opcional |
| `payment.received` | `pago_ref` (texto), `total_cents` (entero), `moneda` (texto), `documento_ref` opcional |

- Idempotencia por `event_id`: repetir el mismo evento no duplica nada.
- Respuestas: `202` nuevo y publicado · `200` duplicado · `400` formato inválido · `401` firma
  inválida · `403` función desactivada · `503` base inaccesible.
- Requisitos en el CRM: cargar `WEBHOOK_INBOUND_SECRET` con `wrangler secret put` y poner
  `FEATURE_WEBHOOKS_ENTRANTES=1`. Hoy el flag está apagado por defecto. **NO VERIFICADO** en
  producción.
- El ERP necesita el `tenant_id` del CRM (mapa de la sección 3) y el secreto que le entregue el
  dueño por su terminal, nunca por el chat.

## 8. Autenticación entre sistemas

- **ERP → CRM**: webhook entrante firmado con HMAC (sección 7 bis). Los tokens de servicio del
  CRM son de solo lectura, así que no se usan para escribir eventos.
- **CRM → ERP**: API key del ERP (`erp_live_…`) con scope mínimo de lectura/escritura según el
  evento, o webhook firmado.
- Ningún token de usuario se guarda en el otro sistema.

## 9. Qué implementa cada lado

### ERP-MULTITENANT (chat del ERP)

- Módulos `erp`/`crm` por tenant.
- Tabla de equivalencia de tenants.
- Emisión de eventos (`invoice.issued`, `order.delivered`, `payment.received`).
- Recepción de `deal.won` creando pedido o referencia.
- Gestión de API keys y suscripciones de webhook.
- Documentar su API pública.

### FENLORA-CMR (este chat)

- Emisión de `contact.created`, `contact.updated`, `deal.won`.
- Recepción de eventos del ERP y registro en historial del contacto.
- Registro del canal y preflight de mensajería.
- Mantener el consentimiento y la mensajería del lado del CRM.
- Documentar su API en OpenAPI.

## 9 bis. Diseño del alta guiada en el CRM · PROPUESTO (2026-12-17)

**verificado en el código actual**:

- El login web está fijado a un solo tenant: `src/routes/acceso.ts` usa `LOGIN_TENANT_ID` y
  `src/lib/sessions.ts` resuelve la sesión solo dentro de ese tenant.
- `POST /api/v1/provision` crea solo la fila del tenant (función SQL `crm_provision_tenant`); no
  crea usuario dueño ni embudo. La sesión del navegador no tiene `tenant:admin` por diseño.
- `users.email` no es único globalmente: el mismo correo puede existir en varios tenants.
- El script histórico de creación (`scripts/crear-real.mjs`) creó tenant + usuario + embudo con
  4 etapas, sin contraseña (la huella se fijó aparte).

**Diseño propuesto, en tres piezas**:

1. **Ruta de alta segura**: `POST /api/v1/tenants` con scope de sesión `tenants:write`, RBAC
   `dueno` y puerta `tenantId == LOGIN_TENANT_ID`. Crea, en orden: tenant (vía la función SQL
   existente), usuario dueño `dueno` (correo y huella PBKDF2 de la contraseña inicial definida en
   el formulario) y embudo inicial vacío. Si una pieza falla, la respuesta nombra lo creado para
   corrección manual; no se afirma atomicidad que el Worker no garantiza.
2. **Login multi-tenant en el mismo dominio**: el login busca el correo en todos los tenants
   activos, verifica la contraseña contra cada candidato y, si hay más de un match, devuelve la
   lista de negocios para elegir (segundo paso en la pantalla de acceso). La sesión se resuelve por
   huella sin fijarla a `LOGIN_TENANT_ID`; `logout` revoca en el tenant de la sesión. Cloudflare
   Access se mantiene en el borde: cada correo de cliente debe permitirse además en la política de
   Access (pendiente automatizar con la API de Cloudflare, como ya hace el ERP).
3. **Productos ERP/CRM**: en esta consola se crea el tenant del CRM. La activación ERP y el mapa
   `crm ↔ erp` se administran en el Super Admin del ERP (sección 2), no se guarda una intención
   sin persistencia real en el CRM.

**Decisiones pendientes del dueño**:

- D1. Login en el mismo dominio resolviendo por correo (recomendado) frente a subdominio por negocio.
- D2. Contraseña inicial escrita por el administrador de plataforma en el alta (recomendado) frente
  a temporal generada por el sistema y mostrada una sola vez.
- D3. Embudo inicial vacío sin etapas (recomendado) frente a plantilla genérica de etapas.
- D4. Confirmar que ERP/CRM/ambos se activa en el Super Admin del ERP, no en este alta.

**NO CONSTRUIDO**: la ruta de alta, el login multi-tenant y el formulario. Nada se implementa
sin las decisiones D1–D4.

**decidido por el dueño (2026-12-17)**: la prueba controlada del alta usa la contraseña escrita
por el administrador de plataforma porque admin y cliente son la misma persona. Antes del primer
cliente real de terceros es obligatorio el flujo seguro: el alta crea el usuario dueño **sin**
contraseña (huella nula) y en su primer acceso —tras pasar Cloudflare Access con el código de su
correo— el propio cliente crea su contraseña inicial (patrón del ERP en sus rutas de recuperación,
con validación del JWT de Access en el Worker). Ningún cliente real debe quedar con una contraseña
que el administrador conozca.

## 10. Fases

| Fase | Entrega | Estado |
| --- | --- | --- |
| 0 | Este contrato | BORRADOR |
| 1 | Confirmar plano de control, identidad y propiedad de datos | PENDIENTE |
| 2 | Mapa de tenants y alta coordinada | PENDIENTE |
| 3 | Eventos en un sentido: ERP → CRM | PENDIENTE |
| 4 | Eventos en el otro sentido: CRM → ERP | PENDIENTE |
| 5 | Integración opcional por tenant y prueba punta a punta | PENDIENTE |

Nada de esto se implementa, migra ni despliega sin autorización explícita del dueño.

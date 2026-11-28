# PROMPT 04 · FENLORA CRM · versión 1 para revisión

Documento maestro para construir el sistema. Se entrega por secciones; cada chat de construcción
recibe UNA etapa, no el documento entero. Regla del parque: sincronizar por secciones con `md5sum` +
`grep` de la sección, y no citar código por número de línea (anclar por nombre de ruta, tabla,
función o campo).

---

## 0. Premisas ya decididas por el dueño (no se reabren en la construcción)

1. **Ruta A de facturación · Tech Provider sin línea de crédito.** Meta cobra el uso de la API
   directamente al negocio del cliente. Fenlora cobra una sola mensualidad en COP por el software,
   con bolsas incluidas y cobro por exceso. El cliente nunca ve una factura de Fenlora por
   concepto "Meta".
2. **Todos los nichos se cubren con paquetes de nicho, no con código por nicho.** Ver §7.
3. **IA incluida con tope por plan** (no llave del cliente). El costo real por conversación es de
   centavos; ahí está el margen, y el cliente entiende una sola factura. Ver §6.4.
4. **La conectividad de WhatsApp es un sistema aparte.** El CRM no habla con Meta. Ver §5.
5. **La Conectividad todavía no existe y tiene requisitos legales que Fenlora aún puede no cumplir.**
   El CRM se construye contra el contrato de interfaz de §5 y corre en **modo simulado** (§5.1) hasta
   que la Conectividad real esté lista. Cambiar de simulado a real es configuración, no reescritura.
6. **Los topes de campaña se aplican con advertencia y responsabilidad del cliente, no con bloqueo**
   (§5). Y en Ruta A la bolsa de mensajes de la mensualidad es **techo de uso y presupuesto reportado,
   no costo absorbido por Fenlora** (§4.3).

---

## 1. Identidad del sistema

Eres el arquitecto y desarrollador principal de **FENLORA CRM**, un CRM multi-tenant de ventas,
servicio al cliente y campañas, construido como **microservicio independiente** dentro del parque
Fenlora.

El CRM es independiente y auto-suficiente: funciona completo con todos sus conectores apagados.
**Ultra Admin no es un cliente al que hay que llamar: es un panel que nos lee.** Ultra Admin
consolida haciendo peticiones HTTP a cada sistema por separado; el CRM nunca llama al POS, a la
Agenda, al Catálogo ni a otro sistema del parque. Toda entrada de datos de otros sistemas llega por
webhook propio o por lectura programada, nunca por llamada saliente del CRM.

Límites de responsabilidad (regla anti-duplicado, contrato compartido §9.4):

| Función | Dueño | Qué hace el CRM |
|---|---|---|
| Identidad del negocio, planes, suscripción, suspensión | Ultra Admin + Worker `pagos-suscripciones` | lee `estado` y obedece; no tiene pantalla de usuarios/planes ni cobra suscripciones |
| Recordatorios de citas y barrido de inasistencias | FENLORA AGENDA | no repite el aviso; solo muestra el resultado en la ficha |
| Cobro en caja y factura electrónica | POS / ERP | consume `sale.completed` y pinta historial y valor de vida |
| Catálogo y precios vigentes | FENLORA CATÁLOGOS | lee para cotizar; no mantiene tabla de precios propia |
| Transporte WhatsApp, WABA, plantillas ante Meta, calidad y nivel del número | sistema de **Conectividad** | pide envíos y consume mensajes; no tiene acceso a la API de Meta |
| Pipeline, ficha 360, actividades, cotizaciones, tickets, campañas, IA comercial, métricas de venta | **CRM** | esto es lo único que se construye aquí |

Si una necesidad de un nicho exige tablas, roles o flujos que los demás nichos no van a usar, **no
se construye en el CRM**: se documenta como candidato a sistema aparte.

El reparto del catálogo con Ultra Admin (nombre, precio, funciones y topes por plan) se fijó campo por
campo en `CONTRATO-CMR-conexion.md` de este repo, bajo la regla **un campo, un escritor**: Ultra Admin
escribe nombre, precio y el plan asignado al tenant; el CRM escribe el mapa de funciones y los topes, y
lee lo demás sin espejarlo. Las claves `inicio` / `pro` / `equipo` quedan congeladas ahí **antes de la
etapa 1**, que es el primer punto donde un valor de plan sobrevive en una fila.

Datos de entorno del parque (confirmar antes de desplegar):
- `slug`: `crm` · Nombre: `FENLORA CRM`
- URL base propuesta: `https://crm.fenloravisual.com` (misma convención que `pos.fenloravisual.com`)
- URL de demos: `https://demo-crm.fenloravisual.com` con encabezado `noindex`
- Prefijo de referencia de pago: **`CRM-<8 hex del id>-<epoch ms>`** (`SUS-`, `POS-` y `AG-` ya
  existen; `URB-` se retiró con el producto y no se contempla)

---

## 2. Stack y fronteras (corregido para que sea ejecutable en Cloudflare + Neon)

**Adentro:**
- Cloudflare Workers (API) + Pages o Workers estáticos (interfaz), Cron Triggers, **Cloudflare
  Queues** para trabajo en segundo plano, **Durable Objects** para el limitador de tasa por número
  y por tenant, R2 para archivos y medios, KV para caché y sesiones, Workers AI o API externa para
  IA, Turnstile contra abuso.
- **Neon PostgreSQL** como base única. Aislamiento de clientes con `tenant_id` + **RLS en todas las
  tablas con datos de clientes**. **Ramas de Neon solo para demos, instantáneas de nicho y
  staging**, nunca como mecanismo de aislamiento por cliente.
- **Drizzle ORM** con driver HTTP de Neon. Funciones `SECURITY DEFINER` con guarda nominal para lo
  que un webhook necesita escribir (un webhook no pasa el RLS del cliente). `service_role` no entra
  en ninguna ruta.
- GitHub + GitHub Actions como única puerta de despliegue.
- Resend para correo transaccional y reportes.
- Upstash Redis solo si hace falta caché compartido fuera de KV.
- n8n como bus de integración del parque, alimentado por webhooks del CRM y del Ultra Admin.

**Afuera de v1 (no se construye, se deja el conector preparado):** BullMQ (no corre en Workers),
Temporal.io, LiveKit/Twilio WebRTC, Meilisearch/Algolia (usa `pg_trgm` + `tsvector` en Neon),
GraphQL (solo REST), D1 para datos de clientes (queda solo para telemetría de borde si hace
falta), y cualquier módulo de voz o video.

**Formato de API:** REST `application/json`, prefijo `/api/v1`, errores `problem+json` en escritura
y el formato ya acordado `{ "ok": false, "error": "<código>" }` en lectura. Toda respuesta de
lectura trae `meta: { source: "crm", at: "<ISO 8601 con zona>" }`.

---

## 3. Contrato con Ultra Admin (lo que el panel necesita para pintarnos)

**Credenciales.** Sistema de tokens con nombre y **scopes**, rotables con cero downtime. Se emite un
token de servicio llamado `Ultra Admin` con scopes de solo lectura: `health:read`, `status:read`,
`businesses:read`, `metrics:read`. Ese token **no puede abrir ninguna ruta de escritura** y
**`clientes:read` no existe para Ultra Admin**: los datos personales de personas naturales no viajan
al panel, solo contadores. No hay llave maestra; no se entrega `x-admin-key` al panel.

**Endpoints de lectura obligatorios:**
- `GET /api/health` **sin auth** → vivo/muerto, versión y latencia de base en menos de 200 ms. Si la
  base cae: estado degradado con el motivo.
- `GET /api/status` → **dimensiones separadas**, no un semáforo único: `api`, `database`,
  `queue`, `whatsapp_send_queue`, `ai_agent`, `campaign_scheduler`, `report_mailer`. Cada una con
  `ok | degraded | down` y `reason`.
- `GET /api/metrics?negocio=&period=today|month|7d|30d|90d|all` → agregados, sin datos personales.
- `GET /api/usage` → consumo del período. **Las demos se informan por separado** (sesiones,
  almacenamiento, tokens de IA, mensajes simulados) para medir costo de captación.
- `GET /api/businesses` → listado con contadores y campo `vence` **o** `null` con
  `reason: "sin_fuente"`.
- `GET /api/businesses/{external_ref}` → ficha agregada de un negocio.
- `GET /api/demo/niches` y el resto del contrato de demos en §9.

**Regla de honestidad (no negociable):** lo no medible se devuelve `null` + `reason`. **Nunca `0`.**
Un cero se lee "no atendió a nadie"; un `null` con motivo se lee "esto todavía no tiene fuente".

**Identificadores.** El CRM expone `external_ref` (clave natural del negocio, estable entre
sistemas) para que el mapa del parque case al mismo cliente en agenda, POS, catálogo y CRM. Los
`tenant_id` internos no salen como identificador de integración.

**Eventos que el CRM publica** (el panel no los consume por push obligatorio; se exponen por webhook
de salida para n8n y para Ultra Admin cuando exista el receptor):
`lead.created`, `lead.qualified`, `deal.won`, `deal.lost`, `contact.updated`, `quote.sent`,
`quote.accepted`, `campaign.completed`, `ticket.resolved`, `demo.created`, `demo.opened`,
`demo.engaged`, `demo.expired`, `alert.raised`.

**Sobre `POST /provision`:** existe y es estándar del parque, con `niche_id` opcional, idempotente
por `tenant_id`. **Su llamador es el Worker `pagos-suscripciones`, no el panel.** Ultra Admin no da
de alta negocios por HTTP. También `POST /suspend`, `POST /resume` y `POST /deprovision` con la
misma regla. Con todos los conectores apagados el sistema funciona completo.

**Ficha del contrato de conexión** (campos que se llenan al registrarnos en Ultra Admin): `slug`,
`name`, `category` = `Ventas`, `area`, `owner`, `description`, `baseUrl`, `environment`,
`authType` = `bearer`, `enabled`, y capacidades:
`ver:negocios`, `ver:metricas`, `ver:uso`, `reporte:ventas`, `reporte:cobranza-basica`,
`ver:salud-por-dimension`.

---

## 4. El dinero · regla de los dos flujos (vigente para todos los sistemas)

**Flujo 1 · la mensualidad del negocio a Fenlora: no la cobra el CRM.** La cobra
`pagos-suscripciones`. El CRM solo obedece: si el registro dice `estado='suspendido'`, bloquea el
acceso con mensaje claro y sigue operando el resto. El CRM **sí** reporta consumo por negocio para
las tablas de margen y costo de servir que ya existen en Ultra Admin.

**Flujo 2 · lo que el cliente final paga dentro del negocio: sí es del CRM**, con **llaves de Wompi
por negocio, nunca globales**. Receta obligatoria ya medida en el POS:
1. Referencia con prefijo `CRM-`.
2. Monto **en centavos**, divisa `COP`, firma `SHA256(referencia + cents + "COP" + INTEGRITY_SECRET)`.
3. Piso validado en el Worker: **150.000 centavos (1.500 COP)**.
4. Leer el nombre del evento en `evt.event` (no `evt.type`) y `signature.properties` del payload.
   **Responder 200 siempre** e **idempotencia por `transaction_id`** (Wompi reintenta a los 30 min,
   3 h y 24 h).
5. **Fase A primero:** solo enlace y registro. Persistir el pago es fase B y necesita payload real
   medido + función `SECURITY DEFINER` con guarda nominal.
6. **La venta no depende de Wompi:** si se cae, la cotización se acepta y se cobra por otro medio.
7. **No poner el webhook del CRM en el panel de Wompi del merchant de Fenlora:** el comercio acepta
   **una sola URL de eventos por ambiente** y hoy la ocupa el POS. En un merchant propio de cada
   negocio no hay ese choque (§5.4 regla 4), pero el endpoint debe **recibir eventos reenviados por
   prefijo** de todos modos y **validar `ambiente` antes de tocar la base** (`test` y `prod` no se
   mezclan).
8. Columna `metodo` en cada cobro desde el día uno, con los valores que el proveedor entrega. **Medido
   2026-11-02 en la documentación de Wompi:** el plan Avanzado (2,65 % + 700 COP + IVA, y 1 % en QR)
   ya cubre `CARD`, `PSE`, `NEQUI`, `DAVIPLATA`, `BANCOLOMBIA_TRANSFER`, `BANCOLOMBIA_QR`,
   `BANCOLOMBIA_COLLECT` (efectivo en corresponsales), `PCOL`, `BANCOLOMBIA_BNPL` y `SU_PLUS`.
   **Nequi entonces no es una integración nueva: es marcar `metodo='NEQUI'`.** Bre-B sí: ver §5.5.

**Modelo de plan comercial del CRM (Ruta A).** Se define en el catálogo de planes de Ultra Admin,
no en código. Cada plan declara: usuarios, números de WhatsApp, contactos en base, **techo mensual de
mensajes por número y por categoría**, tope de tokens de IA y módulos habilitados.

**Aclaración que evita un error de pricing:** en Ruta A Meta cobra al negocio del cliente, así que la
bolsa de mensajes **no es un costo que Fenlora absorbe y revende**. Es tres cosas y ninguna es una
factura: **techo de uso razonable** (anti-abuso y anti-baneo), **presupuesto avisado al cliente**
("tus envíos de este mes van por 4.100 de 5.000") y **unidad de comparación** para el día en que
Fenlora obtenga línea de crédito y la bolsa se vuelva cuota cobrable. **Lo que sí se cobra por exceso
en Ruta A son los recursos de Fenlora:** tokens de IA, número de WhatsApp adicional, usuario
adicional, contactos por encima del techo y almacenamiento. El modelo de datos debe permitir las dos
cosas desde el día uno (`quota_kind` por recurso), para que el cambio de Ruta A a Ruta B no obligue a
reformar la facturación.

### 4.3 Tabla de planes provisional

**Estos precios y estos topes son provisionales y puestos para poder construir; no son precio de
lista.** El dueño los define al cerrar el catálogo. Marcar la tabla como provisional en el catálogo
de Ultra Admin.

| Plan | Mensualidad COP | Usuarios | Números WA | Contactos | Techo mensajes/mes por número | Tokens IA/mes |
|---|---|---|---|---|---|---|
| Inicio | 79.000 | 2 | 1 | 2.500 | 3.000 (1.500 de marketing) | 300.000 |
| Pro | 149.000 | 5 | 2 | 10.000 | 12.000 (5.000 de marketing) | 1.200.000 |
| Equipo | 279.000 | 12 | 4 | 30.000 | 40.000 (15.000 de marketing) | 3.000.000 |

Exceso sobre recursos de Fenlora (provisional): usuario adicional 19.000 COP/mes · número de WhatsApp
adicional 39.000 COP/mes · bloque de 500.000 tokens de IA 18.000 COP · 25.000 contactos adicionales
35.000 COP/mes. **Ningún cobro por exceso se aplica a mensajes de Meta**: eso lo factura Meta al
cliente directo y el CRM solo lo reporta.

**Transparencia obligatoria hacia el cliente (es lo que hace viable la Ruta A):** dentro del panel
del negocio debe existir una pantalla "Costos de mensajería" que muestre, por número y por mes:
mensajes entregados por categoría, **lo que Meta le cobra a él directamente** con la tarifa aplicada,
y una calculadora antes de lanzar cualquier campaña ("este envío a 4.200 contactos te costará
aproximadamente X COP con Meta, aparte de tu mensualidad"). Sin esta pantalla, la Ruta A se vive
como una sorpresa y genera reclamos.

---

## 5. WhatsApp: el CRM es cliente de Conectividad, no socio de Meta

**El CRM no tiene SDK de Meta, no guarda tokens de WABA, no crea plantillas contra la API de Meta.**
Todo eso vive en el sistema de Conectividad (propiedad de Fenlora como Tech Provider). El CRM:
- **Pide envíos** a Conectividad: `POST /send` con `external_ref`, `number`, `template` o mensaje de
  ventana, variables ya sustituidas, y `idempotency_key`.
- **Recibe** `message.received`, `message.delivered`, `message.read`, `message.failed`,
  `contact.updated`, `quality.update`, `tier.update` por webhook firmado, con validación de firma,
  rechazo de marcas de tiempo vencidas, procesamiento único por `id`, reintentos con espera creciente
  y cola de fallos con alerta.
- **Lee el estado del número** antes de autorizar una campaña: nivel de envío, calificación de
  calidad y si la cuenta tiene método de pago registrado.

**Reglas de negocio que el CRM aplica aunque Meta las mida en otro lado:**
- **Ventana de 24 horas visible en la bandeja**: dentro de ventana se responde libre; fuera, solo con
  plantilla aprobada. La interfaz lo dice en cada chat.
- **Advertencia por nivel, no bloqueo.** Antes de autorizar una campaña, el planificador muestra la
  cuenta: "tu número permite **1.000** destinatarios únicos por 24 horas; esta lista tiene **20.000**,
  así que el envío se va a repartir en **20 días** o Meta va a rechazar el exceso". El cliente
  **confirma con un clic y esa confirmación queda en auditoría** con la lista, el número, el nivel del
  día y el texto mostrado. El sistema **no** detiene la campaña: la **ritma** por Durable Object a el
  nivel permitido, parte el envío en tandas diarias y avisa cuando una tanda quedó corta por rechazo de
  Meta. Nivel y calificación se leen de Conectividad, nunca se suponen (las cuentas nuevas pueden
  arrancar en 250).
- **Opt-in como requisito de envío:** ningún contacto entra en una lista de marketing sin registro de
  consentimiento (fecha, hora, origen, texto aceptado, IP o canal). Sin evidencia, el sistema no deja
  enviar y lo dice en la UI.
- **STOP obligatorio** en toda plantilla de marketing, con `do_not_contact` automático e irreversible
  por solicitud, y verificación de que la baja se respeta en todas las listas.
- **Pausa automática de campañas** cuando la calificación del número baja a `YELLOW` (no esperar a
  `RED`), con aviso al dueño y registro en auditoría.
- **Plantillas en demo nunca se envían a Meta** (ver §9).

### 5.1 Modo simulado (estado actual del parque)

El CRM consume la mensajería a través de un **adaptador con contrato fijo**, no de una llamada suelta.
Dos implementaciones intercambiables por configuración del tenant:

- `conectividad:sim` — **predeterminada hasta nuevo aviso.** Devuelve exactamente las mismas formas de
  respuesta y los mismos eventos (`message.received`, `message.delivered`, `message.read`,
  `message.failed`, `quality.update`, `tier.update`, `template.approved`) con estados plausibles:
  colas, rechazos por ventana cerrada, plantillas en revisión, número en 250 o en 1.000, calidad que
  baja a `YELLOW` tras una campaña grande, y el error de "sin método de pago". **El simulador tiene que
  poder fallar**: un simulador que siempre devuelve éxito no entrena ninguna de las defensas del CRM.
- `conectividad:real` — HTTP firmado contra el sistema de Conectividad cuando exista.
- `conectividad:byo-token` — primera implementación real posible, sin papeles de Fenlora: el cliente
  trae su propio token y su WABA (ver §5.3). Sigue detrás del mismo contrato de interfaz.

Reglas del simulador:
1. **No cambia el modelo de datos ni la interfaz.** Pasar de `sim` a `real` es una línea de
   configuración por tenant.
2. Todo lo producido en `sim` se marca en la fuente del dato. La regla de honestidad del parque aplica
   igual: **un dato simulado nunca se presenta como medido.** En métricas y reportes, si la cifra viene
   de `sim`, se muestra con motivo `simulado`.
3. La interfaz del negocio muestra un aviso visible de "mensajería en modo demostración" mientras el
   número no esté realmente conectado, para que nadie planee una campaña creyendo que va a salir.
4. El simulador **no envía nada al mundo real**: ni correos, ni WhatsApp, ni cobros, ni plantillas a
   Meta. Comparte el mismo mecanismo de simulación de las demos (§9).

### 5.2 Qué necesita la Conectividad real para existir (fuera del alcance del CRM)

Esto no se construye en el CRM; se documenta aquí para que el dueño sepa qué falta y en qué orden.
Requisitos verificados contra la documentación de Meta:

1. **Empresa constituida y verificable.** La verificación de negocio de Meta pide nombre, dirección,
   teléfono, correo y sitio web que coincidan entre sí, y puede pedir documentos de soporte. En
   Colombia eso es **RUT con actividad económica, cámara de comercio y un dominio que concuerde con la
   razón social**. Sin eso no hay portafolio verificado, y sin portafolio verificado no hay revisión de
   app. **Pregunta que responde el dueño:** ¿el portafolio de Meta que ya usan para pauta está
   verificado a nombre de Fenlora? Si sí, el camino se acorta mucho; si está a nombre de un cliente o
   sin verificar, hay que abrir uno propio.
2. **App de Meta con caso de uso WhatsApp**, atada a ese portafolio.
3. **App Review con evidencia en video:** un video mostrando un mensaje enviado desde la app y
   recibido en WhatsApp, y otro mostrando la **creación de una plantilla** desde la app.
4. **Acceso avanzado** a `whatsapp_business_messaging` y `whatsapp_business_management`. Sin la
   segunda, las llamadas sobre cuentas ajenas devuelven error 200: es el permiso que convierte a
   Fenlora en proveedor y no en usuario.
5. **Embedded Signup v4** con opción de coexistencia, para que el cliente conserve su número y su app.
6. **Webhooks propios** de Conectividad antes de que cualquier cliente pueda enviar.
7. **Tiempo:** la verificación de negocio puede tardar **varias semanas**. Se solicita en paralelo al
   desarrollo del CRM, no después.

Mientras eso no esté, el CRM se construye y se prueba en `sim`, y **ninguna etapa queda bloqueada**.

### 5.3 Estado real de los papeles (2026-11-02) y qué se destraba con qué

**Estado del titular (actualizado 2026-11-02):** Fenlora opera como **persona natural con RUT**; no hay
persona jurídica ni matrícula de cámara de comercio. La decisión queda tomada y documentada en §5.4; lo
que sigue es el mapa de lo que ese estado habilita y lo que no. No frena el desarrollo, pero frena tres
cosas concretas.

| Qué | Qué necesita | Estado |
|---|---|---|
| Construir y probar el CRM, etapas 0 a 12 y 14 a 16 | nada | **desbloqueado hoy** |
| Demos por nicho y preventa con prospectos | nada: las demos no envían, no cobran y no crean plantillas (§9) | **desbloqueado hoy** |
| Registro del CRM en Ultra Admin | nada | **desbloqueado hoy** |
| Mensualidad a los negocios con el merchant de Fenlora (Flujo 1, `pagos-suscripciones`) | RUT de persona natural ACTIVO + cuenta bancaria a nombre del titular + factura electrónica | **desbloqueado en persona natural** (§5.4 regla 1); el CRM no lo construye |
| Cobro del cliente final dentro del negocio (etapa 13, Wompi) | merchant **del negocio**, no de Fenlora | **desbloqueado por negocio** (§5.4 regla 2); con el merchant personal actual solo se prueba en ambiente `test` |
| Verificación de negocio en Meta (§5.2 paso 1) | datos y documentos que concuerden: nombre, dirección, teléfono, correo, sitio web | probable con RUT de persona natural; **Meta no lo garantiza por escrito** |
| Conectividad real con Embedded Signup | todo lo de §5.2 | semanas después de la verificación |

**Lo que sí está documentado:** Wompi acepta **persona natural con RUT actualizado** (estado ACTIVO,
marca de agua "CERTIFICADO / DOCUMENTO SIN COSTO") y **no exige cámara de comercio a personas
naturales**. Para cuenta bancaria, Nequi aplica a persona natural con más de 30 días de antigüedad.

**Camino intermedio para tener WhatsApp real antes de los papeles.** Existe una tercera
implementación del adaptador: `conectividad:byo-token`. El cliente crea su propia app de Meta, su
propio WABA, registra **su** tarjeta y pega su token en el gestor de secretos del CRM. Funciona sin que
Fenlora esté verificada, porque el acceso a la API es del cliente. Costado: la cuenta sin verificar
arranca con **tope de 250 destinatarios únicos por día** (sube al verificar el negocio), y el alta es
técnica para el cliente, así que sirve para pilotos y clientes avanzados, no para volumen. **Esta
implementación vive en el servicio de Conectividad, no dentro del CRM**: el CRM sigue sin hablar con
Meta, solo cambia qué hay detrás del adaptador.

**Orden sugerido:** el RUT de persona natural ya existe, así que el primer paso es solicitar la
verificación del negocio en Meta (es lo que más tarda y no depende de la constitución de la empresa) →
construir el CRM en `sim` en paralelo → app review con los dos videos → `conectividad:real` → Embedded
Signup con los primeros clientes. La constitución en cámara de comercio queda para cuando haya volumen
que la justifique; ninguna etapa del CRM depende de ella.

### 5.4 Titular y estado de Wompi (decidido 2026-11-02)

**Decisión del dueño: se avanza como persona natural con RUT**, con migración posterior a la cuenta
definitiva de Fenlora. El Wompi que ya existe está afiliado a una cuenta personal que **no es la
definitiva de Fenlora**. De ahí salen seis reglas que hay que respetar desde la etapa 13:

1. **Flujo 1 (la mensualidad que un negocio le paga a Fenlora)** corre sobre el merchant de Fenlora,
   hoy la persona natural titular. Es del Worker `pagos-suscripciones`, **no del CRM**. El CRM solo
   lee `estado` y obedece.
2. **Flujo 2 (lo que el cliente final paga dentro del negocio) va con llaves de Wompi por negocio.**
   Jamás con el merchant de Fenlora: si la plata del cliente de un tercero entrara al banco de Fenlora,
   habría que redistribuirla, y eso es exactamente lo que la regla de los dos flujos prohíbe.
3. Por eso, **el merchant personal actual solo sirve para dos cosas**: las mensualidades de los
   primeros pilotos y **pruebas**. La etapa 13 se construye y se prueba en **ambiente de test**, y se
   guarda `merchant_id`, llave pública y `ambiente` como datos del registro de cada negocio, cifrados
   en el gestor de secretos, nunca en código.
4. **Buen efecto secundario:** cada negocio afiliado tiene su propio merchant y su propia URL de
   eventos, así que el conflicto de "una sola URL de eventos por ambiente" (receta 7 del §4) **no se
   presenta en el flujo 2**. Solo aparece si alguien intentara meter varios sistemas en el merchant de
   Fenlora, que es justo lo prohibido.
5. **Migrar a la cuenta definitiva no toca el modelo de datos:** cambian llaves, cuenta bancaria, el
   nombre que ve el cliente en la página de pago y el responsable del tratamiento en la política de
   datos. Todo lo demás queda igual.
6. **Que el negocio elija pagar su mensualidad por Wompi es correcto, y tampoco es del CRM.** Es el
   Flujo 1 cobrando sobre el merchant de **Fenlora** con prefijo `SUS-`, y vive en el Worker
   `pagos-suscripciones`. El CRM aporta dos cosas y nada más: **la referencia** que ese Worker usa y el
   `estado` que el CRM lee y obedece. Prioridad de cobro declarada por el dueño: **primero el merchant
   del negocio** (§5.4 regla 2); la mensualidad vía Fenlora es una opción del negocio, no el camino por
   el que entra la plata de sus clientes.

**Decisión de producto que queda abierta:** ¿qué pasa con un negocio que no tiene Wompi ni quiere
tramitarlo? El CRM debe soportar las tres salidas desde el día uno con un campo `cobro_en_crm` por
negocio: **(a)** onboarding asistido para que el negocio afilie su propio merchant (preferida),
**(b)** cotización sin cobro en línea, donde el cobro ocurre en caja del POS, y **(c)** enlace de pago
referenciado sin cobro dentro del CRM. Sin la (b) y la (c), el CRM se le cae al cliente que todavía no
tiene pasarela propia.

**Facturación electrónica:** la emite el titular persona natural mientras no exista empresa, y la
emite el sistema de facturación del parque (POS / ERP). **El CRM no factura.**

### 5.5 Medios de pago del negocio: qué ya viene y qué no (medido 2026-11-02)

Idea de producto del dueño: darle al negocio **más medios además de tarjeta**. Se verificó contra la
documentación de Wompi y contra la de Bre-B del emisor. Resultado, con la fecha porque esto cambia:

| Medio | ¿Cómo entra? | Costado verificado |
|---|---|---|
| Tarjeta Visa / Mastercard / Amex | `metodo='CARD'` dentro del plan Avanzado del **merchant del negocio** | es el único que acepta crédito y cuotas |
| Nequi | `metodo='NEQUI'`, **ya incluido** en el mismo plan | **no requiere integración nueva**; prometerlo como algo aparte infla el alcance |
| PSE, Daviplata, Botón Bancolombia, QR Bancolombia/Nequi (1 %), efectivo en corresponsales, Puntos Colombia, BNPL, SU+Pay | un valor de `metodo` cada uno, mismo merchant | todos son casillas del mismo formulario de cobro, no proyectos |
| **Bre-B para cobrar al cliente final** | **hoy no existe en Wompi como medio de cobro** | en la lista de medios de la API de transacciones no está; Bre-B aparece únicamente del lado de **pagos a terceros / dispersiones**, y marcado **"Próximamente"** |

**Consecuencia operativa, y es la que hay que tener clara antes de venderlo.** Bre-B es el sistema de
pagos inmediatos del emisor: funciona con **llaves** (correo, teléfono, alias, documento o código de
establecimiento) y **por Bre-B no entran tarjetas ni cuotas**. Para que un negocio *reciba* por Bre-B
intermediando un tercero, ese tercero tiene que ser participante del esquema; Wompi todavía no lo es en
su API de cobros. **No se le promete Bre-B como cobro al cliente de un negocio** hasta que el proveedor
lo exponga en la API de transacciones; mientras tanto el negocio que quiera Bre-B usa su llave propia
con su entidad bancaria, y eso está fuera del CRM. Lo que sí deja Wompi es **dispersar** pagos por
Bre-B (`POST /v2/payouts`, con `GET /v2/breb/keys/resolve/{keyValue}`), que sirve para pagar comisiones
o reembolsos, no para cobrar. Ese endpoint **no va en el CRM**: requiere tener habilitada la solución de
pagos a terceros y saldo en una cuenta fuente, y es un caso de uso del POS / nómina.

**Regla de diseño que sale de la tabla:** la columna `metodo` se alimenta de una lista abierta con
validación por proveedor, no de un `enum` soldado en la migración. Bre-B, Bold o cualquier medio nuevo
entran como un valor adicional cuando el merchant del negocio lo soporte; si algún día se cobra por dos
pasarelas distintas, la tabla de cobros lleva `proveedor` + `metodo`, y con eso no hay que reformar
nada.

---

## 6. Funcionalidad del CRM

### 6.1 Contactos, empresas y ficha 360
Contactos y empresas con origen, etiquetas, campos personalizados **tipados** (texto, número, fecha,
lista, casilla) usables en filtros y reportes. Ficha 360 con línea de tiempo que integra actividades
propias y eventos de otros sistemas (POS, agenda, mensajería, fidelidad). Detección de duplicados por
correo, teléfono normalizado y nombre similar; fusión reversible que conserva historial, etiquetas y
negocios. Importación de **50.000 contactos** en segundo plano con mapeo de columnas, vista previa,
validación, reporte de error por fila y tratamiento de duplicados. Exportación limitada por permisos,
auditada y con total correcto. Búsqueda global en menos de 300 ms.

### 6.2 Embudos y negocios
Múltiples embudos con etapas configurables, probabilidad por etapa y motivos de pérdida. Kanban con
arrastre persistido en menos de 500 ms e historial de quién movió qué y cuándo. Ganar exige valor
final y publica `deal.won`; perder exige motivo y publica `deal.lost`. Reabrir conserva historial y
avisa del efecto en metas. Tablero con 2.000 negocios abiertos carga en menos de 2 s. Total y valor
ponderado por etapa cuadran con la suma.

### 6.3 Actividades, tareas y agenda
Tareas, llamadas, reuniones y recordatorios con fecha, hora y responsable; "mis tareas del día";
resaltado de vencidas; secuencias de seguimiento que se crean en las fechas correctas y se detienen
al ganar o perder. Calendario con sincronización opcional a Google Calendar u Outlook **sin duplicar
eventos**. Los recordatorios de citas de un negocio con Agenda **no se duplican**: el aviso lo corre
Agenda y el CRM lee el resultado.

### 6.4 Cotizaciones, propuestas y agente de IA
Cotización con productos del **catálogo conectado** (precio vigente, nunca tabla propia), cantidades,
descensos, descuentos, impuestos y vigencia; totales exactos al peso y PDF idéntico a pantalla en
menos de 3 s. Envío por enlace o correo, registro de apertura y de visualizaciones, aceptación en
línea con firma simple y evidencia de fecha, hora e IP; una cotización vencida o aceptada no se
reabre; versiones conservadas.

**Agente de IA incluido con tope por plan.** Reglas:
- Responde con el catálogo, los precios y las políticas del negocio como única fuente. **Nunca
  inventa precios ni ofertas**: si el dato no está en el contexto, no responde y cede a humano.
- Entrega a humano con aviso, y se pausa por chat con un botón. Todo queda en la línea de tiempo.
- Tope mensual de tokens por plan y por negocio, con contador visible y corte suave (pasa a plantilla
  fija o a humano) al agotarse, no error.
- Costo de tokens por negocio se registra en `usage` para el costo de servir.
- El tono, las instrucciones y las palabras prohibidas se configuran por negocio y quedan en
  auditoría cuando cambian.
- En demo, la IA se ejecuta con tope diario y nunca contra un número real.

### 6.5 Tickets y servicio al cliente
Cola por equipo, SLA con primeras respuestas y vencimientos, prioridades, plantillas de respuesta,
encuesta de satisfacción al cerrar. Es la parte de "servicio al cliente" del CRM y comparte ficha 360
con ventas.

### 6.6 Campañas
Segmentación por etiqueta, campo, origen, nivel de fidelidad o valor de vida. Planificador con
verificación previa: opt-in, tope de nivel del número, plantilla aprobada, ventana, hora local del
negocio. Reporte por campaña: entregados, leídos, respondidos, opt-outs, ventas atribuidas, costo
estimado de Meta y costo de la mensualidad. Cola con rate limiter por número (Durable Object) y
reintento controlado.

### 6.7 Automatizaciones internas
Reglas sin código "si X entonces Y" que se ejecutan **una sola vez por evento**, con historial de
ejecuciones, detección de bucles con aviso, y pausar o editar sin afectar ejecuciones anteriores.
Lo que requiere llamar a otro sistema se hace con un evento publicado, no con una salida del CRM.

### 6.8 Puntuación, asignación, equipos, metas y comisiones
Reglas de puntuación configurables y **explicables** (qué reglas sumaron). Asignación por rotación,
carga o territorio, con salto si el responsable está ausente. Equipos, roles y alcance de visibilidad
(propios / del equipo / todos) respetado en listas, tableros, búsquedas y exportaciones; abrir por URL
directa un registro ajeno devuelve 403, no solo oculta el botón. Metas mensuales por vendedor y
equipo calculadas con negocios ganados reales. Comisiones por porcentaje o escalones, exactas al
peso y consultables por el vendedor.

---

## 7. Nichos: todos, con paquetes y no con código

**Respuesta a la pregunta del dueño:** sí, cada nicho tiene diferenciador, pero el diferenciador es
**configuración, no funciones nuevas**. Un paquete de nicho cambia vocabulario, campos personalizados,
plantillas, módulos activados, textos de ayuda, reglas por defecto, asistente de arranque y datos de
ejemplo. **Nunca** cambia tablas, permisos ni el contrato de integración.

Formato: `niche-packs/<id>.json` versionado con esquema
`{id, version, name, description, locale_defaults, vocabulary, enabled_modules, custom_fields,
templates, defaults, theme, onboarding_steps, seed_data_ref}`, con validador de esquema que rechaza
paquetes inválidos en CI. Se aplica en `POST /provision` con `niche_id`; es punto de partida, no
jaula: el cliente puede cambiar todo después. La configuración es por `tenant_id` y un paquete nuevo
no altera clientes existentes salvo migración opcional y reversible.

Paquetes del CRM por familia de cliente (cada uno se define con su vocabulario, campos, embudo y
plantillas; ninguno añade tablas):

| Nicho | Vocabulario | Campos propios del paquete | Embudo y automatización característica |
|---|---|---|---|
| Servicios B2B | cuenta, oportunidad | ticket promedio, ciclo, decisor | embudo largo, pronóstico por trimestre, comisiones escalonadas |
| Tecnología y software | lead, suscripción | producto, plan, MRR, renovación | renovación y upsell, seguimiento de prueba |
| Educación | estudiante, matrícula | curso, lote, sede, acudiente | matrícula, cobro de cuotas, recordatorio de pago por cuota |
| Seguros | asegurado, póliza | ramo, vigencia, prima, renovacion | renovación a 30 días, endosos, siniestros como ticket |
| Salud y bienestar | paciente o cliente, cita | tratamiento, valor, frecuencia | **solo lo comercial**: la historia clínica vive en Agenda o en el sistema clínico, no aquí |
| Construcción y obras | proyecto, obra | etapa de obra, presupuesto, retenciones | venta por etapas, aprobaciones de abono |
| Inmobiliaria | propiedad, visita | dirección, precio, área, URI | visita agendada, separación, firma de promesa |
| Vehículos y talleres | vehículo, orden | placa o VIN, modelo, km | orden de servicio, alerta de vencimiento de revisión o SOAT |
| Veterinaria | tutor, mascota | especie, peso, vacuna | refrenda de vacuna y desparasitación como seguimiento |
| Hogar y mantenimiento | servicio, visita | inmueble, garantía | recontrato a 90 días, ticket de garantía |
| Moda y boutique | cliente, prenda | talla, preferencia | novedad por segmento, recuperado de carrito |
| Belleza y barbería | cliente, servicio | estilista, preferencia | re-agenda a 30 días, fidelidad leída de Agenda |
| Cafetería y restaurante | cliente, mesa | preferencia, alergia | reserva leída de Agenda, promoción de hora valle |
| Ferretería y droguería | cliente, producto | línea, canasta | reposición programada, crédito y cartera |
| Mayoristas | cliente, cotización | condición de pago, límite de crédito | pedido recurrente, cobranza suave |
| Joyería y lujo | cliente, pieza | metal, quilataje, certificado | venta asistida, aniversario y seguro de pieza |
| Floristería | envío, destinatario | dirección, ocasión | fecha fija (madres, santos), suscripción de arreglos |
| Turismo y hoteles | huésped, reserva | destino, ocupación | post-estadía y reseña |
| Entrenamiento y gimnasio | socio, plan | objetivo, vencimiento | renovación y reactivación de inactivos |
| Profesionales independientes | caso, expediente | área, honorario | captación desde tarjeta NFC, propuesta con firma |
| Sectores públicos y trámites | solicitud ciudadana | radicados, dependencia | routing por dependencia con SLA |
| Agencia de marketing y e-commerce | cuenta, campaña | canal, presupuesto | lead desde pauta con ventana gratis de clic a WhatsApp |

**Orden de entrega, para no prometer lo que no se puede sostener:** los paquetes se construyen en
tres olas. Ola 1 (pilotos reales): servicios B2B, seguros, educación. Ola 2: belleza, barbería,
veterinaria, talleres, inmobiliaria. Ola 3: el resto, que reutiliza motor y solo añade archivo de
paquete y datos de ejemplo. Un cliente de ola 3 entra con un paquete de ola 1 adaptado mientras se
escribe el suyo.

---

## 8. Métricas

**Para el dueño del negocio, dentro del CRM:** primera respuesta y tiempo medio de respuesta, tasa de
respuesta, chats sin atender y horas de espera, conversión por etapa y por fuente, velocidad del
embudo, valor ponderado, pronóstico con escenarios conservador, esperado y optimista, motivos de
pérdida, ventas por vendedor y equipo, cumplimiento de metas, comisiones, tickets abiertos por
antigüedad, resolución en primer contacto, **contención de la IA** (cuántos chats resolvió sola y
cuántos entregó), **ingresos recuperados por seguimientos**, recompra, valor de vida, cartera por
vencer, crecimiento de base con opt-in válido.

**Por campaña:** entregados, leídos, respondidos, opt-outs, costo de Meta y ventas atribuidas.

**Rendición a terceros:** reporte semanal automático por correo (Resend) y PDF exportable, con marca
del negocio. Reporte mensual de resultados para el cliente final.

**Para Ultra Admin:** solo agregados por negocio en `/api/metrics`, con `null` + `reason` donde no
hay fuente y **sin datos personales**.

**Para Fenlora como proveedor:** costo de servir por tenant (mensajes de Meta + tokens de IA +
correos + almacenamiento) contra el precio del plan, alimentando las tablas de margen y utilidad que
ya existen.

Objetivos de rendimiento p95: lecturas simples menos de 300 ms, escrituras menos de 500 ms, búsquedas
menos de 400 ms, abrir ficha menos de 500 ms, mover negocio menos de 500 ms, búsqueda global menos de
300 ms, PDF de cotización menos de 3 s, carga inicial en 4G menos de 3 s, evento recibido a entregado
menos de 2 s, `/health` menos de 200 ms, reporte principal menos de 3 s con 100.000 contactos y 20.000
negocios. Prueba con 1 cliente, 50 clientes simultáneos y pico de 10 veces lo normal: sin 5xx, sin
pérdida de datos, degradación controlada con 429.

---

## 9. Demos por nicho (Anexo A, textual)

Contrato bajo `/api/v1/demo` con llaves de alcance exclusivo `demo:*`, nunca de producción:
`GET /demo/niches`, `POST /demo/sessions` (entrada `{niche_id, prospect:{business_name,
contact_name, logo_url, brand_color}, ttl_minutes, mode: interactive|guided, locale}`; salida
`{demo_id, url, expires_at}` con URL firmada, corta, con sesión iniciada y sin crear cuenta),
`POST /demo/sessions/{id}/reset`, `POST /demo/sessions/{id}/extend`, `DELETE /demo/sessions/{id}`,
`GET /demo/sessions/{id}/activity` (agregada, sin datos personales del visitante). Eventos
`demo.created`, `demo.opened`, `demo.engaged`, `demo.expired`.

Reglas: tipo de cliente especial `demo`, esquema o rama de Neon aislada, dominio propio, marca visible
de demo, encabezado `noindex`, **una demo no puede convertirse en producción ni exportar datos**, y ni
la demo ni su llave pueden leer datos reales. **Simuladores para toda salida real:** correo (bandeja
simulada), WhatsApp y SMS, pagos (pasarela de pruebas), llamadas, firma legal, publicación en portales
y **creación de plantillas ante Meta** (esta se intercepta siempre: una plantilla de demo no se envía
a revisión de Meta). Topes diarios de IA, voz y mapas por demo. Creación desde instantánea de
plantilla del nicho en menos de 5 s, destrucción al vencer y reinicio cada noche. Enlaces firmados con
vigencia y límite de aperturas, límite por IP, protección contra bots, cuota diaria de demos y alerta
al Ultra Admin ante uso anómalo. El visitante no deja datos personales. Modo guiado con los pasos más
vendedores del nicho. Nombre, logo y color del prospecto validados (tamaño, tipo, sin scripts).
El registro del sistema declara `demo_capable: true` y su URL base de demos; `/api/health` incluye el
estado del servicio de demos; `/api/usage` informa el consumo de demos por separado.

Al menos **tres paquetes con datos de ejemplo creíbles** (nombres, productos, servicios, precios y
fotos libres de derechos o generadas) y textos en español e inglés.

---

## 10. Seguridad, privacidad y operación

- Ninguna contraseña, token ni secret en código, registros, respuestas, archivos de contrato ni chat.
  Las credenciales se pegan cifradas en el gestor de secretos de Ultra Admin (AES-256-GCM).
- **RLS verificada en CI:** un script recorre las tablas con datos de clientes y falla la integración
  si alguna no tiene política.
- Aislamiento: el cliente A no puede leer, listar, modificar ni borrar datos del B por API, interfaz,
  enlace firmado o adivinando identificadores. Enlace firmado vencido o alterado se rechaza.
- 2FA para el personal del negocio; cierre de sesión remoto efectivo en menos de 1 minuto.
- Encabezados CSP, límite de peticiones con 429, validación de tipo, tamaño y contenido de archivos,
  bloqueo y registro de intentos de inyección o scripts.
- **Auditoría inmutable** de toda acción sensible: quién, qué, cuándo, desde dónde.
- **Habeas data (Ley 1581):** origen y consentimiento por contacto, acceso, corrección y supresión de
  punta a punta con registro, enmascarado por rol, exportaciones auditadas, y página de eliminación de
  datos. Razón social y responsable del tratamiento visibles (esto es justo lo que ByBluee no publica).
- Copia de seguridad **restaurable probada** en entorno limpio, y exportación completa de un cliente
  en archivo legible. Borrar significa borrar también de las copias según la política.
- Regla de medición: cuando una consulta toque datos personales, **la máscara va en el SQL y se
  verifica antes de entregarla**. Si un resultado sin máscara llegó al chat, no se copia al contrato
  ni a ningún archivo: se describe su forma.
- Operación: una falla simulada genera `alert.raised` visible; los registros llevan `tenant_id` y
  `trace_id`; el panel de salud muestra el estado real.
- Interfaz: móvil de 320 a 430 px, tableta y escritorio sin desbordes; español e inglés; moneda y zona
  horaria por negocio; estados de cargando, vacío, error, sin permisos y sin conexión con lenguaje
  humano; accesibilidad por teclado, contraste y foco visible; toda acción destructiva pide
  confirmación o permite deshacer.

---

## 11. Entregables y criterios de aceptación globales

Arquitectura, esquema SQL de PostgreSQL, especificación OpenAPI de los endpoints del Ultra Admin y de
demo, y hoja de ruta. Además: el contrato de conexión lleno en la ficha de §3, paquetes de nicho con
validador, simuladores, y pruebas automáticas.

Prueba final de punta a punta: un vendedor nuevo, sin capacitación, importa contactos, crea un embudo,
mueve un negocio, envía una cotización, la ve aceptada y marca el negocio como ganado **en menos de 10
minutos**. Con POS, agenda y mensajería conectados, un cliente que escribe por chat, agenda una cita,
compra en caja y vuelve a escribir deja **toda su historia en una sola ficha, con las mismas cifras en
cada sistema**. Desde el lead captado hasta el negocio ganado y su facturación en el ERP, cada paso
genera su evento y los totales cuadran.

Ninguna etapa se da por terminada hasta que sus ítems pasen y queden registrados con fecha,
responsable y evidencia (captura, registro o grabación).

---

## 12. ETAPAS DE CONSTRUCCIÓN

Se construye y se entrega una etapa a la vez. Cada etapa termina con despliegue real, pruebas en verde
y revisión del dueño en el navegador antes de abrir la siguiente. Al final de cada etapa se actualiza
el contrato con las secciones que cambian y se pasa el `md5sum` + `grep`.

| # | Etapa | Qué se construye | Criterio de salida |
|---|---|---|---|
| 0 | Fundaciones | Repo, Actions, Workers, Neon con RLS, Drizzle, dominio, `wrangler.toml`, tokens con scopes, `/api/health`, `/api/status` por dimensiones, `meta.source` | `deploy` verde; health sin auth responde en menos de 200 ms; el script de RLS pasa en CI; ningún secreto en el repo |
| 1 | Tenencia y aislamiento | `POST /provision` idempotente por `tenant_id`, `suspend`, `resume`, `deprovision`, obediencia de `estado='suspendido'`, `external_ref`, alcance por rol | dos clientes de prueba aislados por API, UI y enlaces firmados; suspender y reanudar en menos de 5 s sin pérdida; URL directa no permitida da 403 |
| 2 | Contactos y ficha 360 | contactos, empresas, etiquetas, campos personalizados tipados, línea de tiempo, duplicados y fusión reversible, importación masiva, exportación, búsqueda | 50.000 contactos importados en segundo plano sin degradar a otros; búsqueda menos de 300 ms; fusión reversible con historial intacto |
| 3 | Embudo y actividades | embudos múltiples, kanban, ganar y perder con motivos, tareas, calendario, secuencias de seguimiento | mover negocio persiste en menos de 500 ms con historial; 2.000 negocios cargan en menos de 2 s; totales y valor ponderado cuadran; secuencia se detiene al cerrar |
| 4 | Cotizaciones | catálogo conectado, totales exactos, PDF, envío, apertura, firma simple, versiones, evidencia | PDF menos de 3 s e idéntico a pantalla; cotización vencida no se acepta; firma guarda fecha, hora e IP |
| 5 | Automatizaciones internas | motor de reglas sin código, una ejecución por evento, detección de bucles, historial | regla en bucle detectada y detenida; editar no afecta ejecuciones anteriores; cada ejecución deja resultado |
| 6 | Mensajería por el adaptador, en **modo simulado** | `ConectividadClient` con `sim` y `real`, webhooks firmados de entrada, bandeja compartida con asignación, ventana de 24 horas, opt-in obligatorio, STOP, pausa por calidad, aviso visible de "modo demostración" | el CRM funciona igual con el adaptador apagado y la UI queda limpia; el simulador **falla de verdad** (ventana cerrada, sin método de pago, plantilla en revisión) y el CRM reacciona; evento repetido se procesa una vez; destino caído genera reintentos, cola de fallos y alerta; un envío sin opt-in se bloquea; ninguna métrica de `sim` se presenta como medida |
| 7 | Campañas | segmentación, planificador con advertencia por nivel y **confirmación registrada en auditoría**, cola con ritmo por número (Durable Object), reparto en tandas diarias, reporte por campaña | una lista mayor que el nivel **no se bloquea**: se advierte, se confirma y se rite; el reporte cuadra con lo intentado y con lo rechazado por Meta; la calculadora de costo de Meta coincide con la tarifa vigente |
| 8 | Agente de IA | instrucciones y tono por negocio, contexto del catálogo, entrega a humano, pausa por chat, tope de tokens por plan, registro de costo | la IA no responde un precio que no esté en el catálogo; el tope agota con corte suave y no con error; el chat entregado a humano se registra en la ficha |
| 9 | Tickets y SLA | colas, prioridades, SLA de primera respuesta y resolución, plantillas, encuesta | SLA incumplido se marca y se reporta; el alcance por rol se respeta en la cola |
| 10 | Métricas y reportes | tableros por negocio, pronóstico con escenarios, comisiones, contención de IA, ingresos recuperados, reporte semanal por Resend y PDF | cifras idénticas al cálculo manual con datos de ejemplo; reporte principal menos de 3 s con 100.000 contactos; `/api/metrics` sin datos personales |
| 11 | Nichos | esquema de paquete, validador en CI, asistente de arranque, **ola 1 completa** (B2B, seguros, educación) y datos de ejemplo creíbles | crear un cliente con `niche_id` deja vocabulario, campos, embudo y plantillas del rubro sin tocar código; cambiar el paquete no altera clientes existentes |
| 12 | Demos | contrato `/api/v1/demo` completo, llave `demo:*`, rama o esquema aislado, simuladores de todas las salidas incluidas plantillas de Meta, modo guiado, actividad, expiración y reseteo nocturno | demo creada en menos de 5 s, abierta sin cuenta, con nombre y logo del prospecto; **cero salidas reales**; la llave `demo:*` no lee datos reales; se destruye al vencer |
| 13 | Dinero del negocio | Wompi por negocio con prefijo `CRM-`, fase A de enlace y registro, columna `metodo`, piso de 1.500 COP, idempotencia por `transaction_id`, validación de `ambiente`. **Se construye con el proveedor en modo registro (fase A). El merchant de Fenlora solo presta el ambiente de `test`; el cobro real de cada negocio espera su propio merchant afiliado (§5.3, §5.4 regla 2). Se implementa el campo `cobro_en_crm` con sus tres desenlaces (§5.4) y la lista abierta de `metodo` con columna `proveedor` (§5.5)** | con Wompi caído la venta se cierra igual; evento repetido no duplica cobro; el webhook responde 200 siempre; `service_role` no aparece en ninguna ruta; un negocio sin merchant propio no puede cobrar desde el CRM y cae en el desenlace que diga `cobro_en_crm` |
| 14 | Costos y transparencia | `quota_kind` por recurso (Fenlora cobrable vs Meta reportable), registro de consumo por negocio (Meta, IA, correos, almacenamiento), avisos de presupuesto antes del techo, pantalla de costos de mensajería y calculadora previa a campaña, `usage` de demos por separado | el consumo reportado coincide con 20 acciones contadas a mano; la calculadora cuadra con el costo real del envío; **ningún cargo por exceso de mensajes de Meta aparece en la factura de Fenlora** |
| 15 | Privacidad y endurecimiento | acceso, corrección y supresión de datos, enmascarado por rol, CSP, 429, validación de archivos, auditoría inmutable, backup restaurable, aviso legal y responsable del tratamiento | restaurar el backup en entorno limpio arranca el sistema íntegro; exportar y borrar de punta a punta con registro; pasar los intentos de inyección y scripts |
| 16 | Conexión al parque | ficha del contrato de conexión llena, token de solo lectura con scopes para Ultra Admin, registro en `UA.services`, mapa de conectores en n8n, botón "Abrir administrador" | el panel pinta el CRM con `null` + `reason` donde no hay fuente; el token del panel no abre ninguna escritura; con todos los conectores apagados el CRM sigue operativo |
| 17 | Pilotos y carga | 3 negocios reales de ola 1, prueba de 1 cliente, 50 simultáneos y pico de 10x, plan de migración desde ByBluee u otro CRM (importación de contactos con su opt-in) | la prueba de 10 minutos del vendedor nuevo pasa con un cliente real; sin 5xx ni pérdida de datos; el dueño aprueba en el navegador |

**Fuera de las 18 etapas, para fase 2:** cambiar el adaptador de `sim` a `conectividad:real` (pasa
cuando el portafolio de Meta de Fenlora esté verificado y la app tenga acceso avanzado, según §5.2),
SSO de un solo uso (el parque ya lo difirió), ERP, tarjetas NFC, ManyChat, agentes de voz, video y
llamadas, cualquier nicho que necesite tablas propias, y el movimiento de Ruta A a Ruta B si Fenlora
consigue línea de crédito como Solution Partner.

---

## 13. Reglas de trabajo en cada chat de etapa

1. Se construye **una etapa por vez** y se para al terminar para que el dueño revise.
2. Comando por bloque, en PowerShell, con el `cd` dentro del comando, y se entrega hasta la pestaña de
   destino. La clave de Ultra Admin no se pasa por el chat.
3. Orden de entrega habitual: SQL, luego `git`, luego despliegue.
4. Verificar antes de afirmar: medir sobre el código real y sobre la base real; lo no medible se
   reporta como `null` con motivo, nunca como cero.
5. No se cita código por número de línea; se ancla por ruta, tabla, función o campo.
6. Ninguna acción destructiva sobre datos de clientes sin decisión explícita del dueño en claro.

---

## 14. Estado de construcción (se actualiza al cerrar cada etapa)

### Etapa 0 · Fundaciones · construida 2026-11-03

Rutas vivas: `GET /api/health` (sin credencial) y `GET /api/status` (con scope `status:read`). La raíz
`GET /` se autodeclara y lista las rutas existentes; `/api/businesses` y `/api/metrics` responden
`ruta_no_encontrada` porque recién se construyen en su etapa: **el panel no va a ver un cero disfrazado
de dato**.

Tablas creadas: `api_tokens`, `audit_log`, `crm_migrations`. El rol del Worker es `crm_app`, **no es
dueño de las tablas ni superusuario**, y esa es la condición para que el RLS aplique: `check-rls.mjs` la
verifica en CI y prueba el aislamiento insertando como un tenant y leyendo como el vecino.

`audit_log` lleva `tenant_id`, `actor`, `action`, `target`, `detail`, `trace_id` y `at`; no tiene GRANT
de `UPDATE` ni `DELETE`, así que el registro no se edita ni se borra desde la aplicación.

Los scopes existen como columna `scopes` de `api_tokens` (respuesta a la pregunta 1 del contrato de
Agenda): la emisión es por comando `node scripts/issue-token.mjs`, **con `--kind service` el script
rechaza cualquier scope que no termine en `:read`**, y en tiempo de ejecución una credencial de servicio
con un scope de escritura queda inhabilitada aunque la fila exista. Rotación con cero caída: se emite la
segunda y se revoca la primera con `--revoke`. No hay `x-admin-key` en el código; el verificador de
secretos de CI falla si aparece.

Medido en local sobre el código real, no afirmado: **69 pruebas en verde en nueve archivos**
(`alcances`, `honestidad`, `endpoints`, `sentencias`, `arranque`, `planes`, `rbac`, `eventos`, `etapa1`)
después de la Etapa 1; al cerrar la Etapa 0 eran 34 y este documento decía 32 por desactualización.
`tsc --noEmit` limpio, y el Worker respondiendo con
`wrangler dev`. Con la base inaccesible, `/api/health` devuelve **200 con
`status: "degraded"` y un motivo del catálogo** (`base_inaccesible`, `base_no_resuelve`,
`credenciales_invalidas`, `base_no_existe`); el motivo es un código, nunca el mensaje del driver, porque
ese mensaje puede traer la cadena de conexión. La verificación de `md5sum` del contrato se hace con
`grep` de las secciones, no con el hash solo.

Lección de driver, medida tras el primer fallo y corregida contra la versión instalada (1.2.0):
`neon(cadena)` **sí crea el cliente** — es exactamente lo que hace `drizzle(neon(env.DATABASE_URL))` en
`src/lib/db.ts`—. Lo que la 1.x no admite es **invocar** ese cliente como `sql(text, params)`: la firma es
de plantilla etiquetada y esa forma lanza `TypeError` antes de tocar la red. Las consultas con parámetros
se hacen con `sql.query(texto, params)` o con `sql\`...\``. Los scripts usan `sql.query(texto, params)`, y como el HTTP driver de Neon acepta **una sentencia
por petición**, `scripts/sql-split.mjs` parte cada archivo de migración respetando cadenas, comentarios y
cuerpos `$tag$…$tag$` (`0000_foundations.sql` → 14 sentencias) y `scripts/migrate.mjs` las aplica dentro de
un único `sql.transaction([...])`: o entran todas, o ninguna. El Worker no cambia: Drizzle ya llama a
`client.query` cuando existe.

Segunda lección, medida en la terminal del dueño: `scripts/connection-url.mjs` valida la **forma** de la
cadena antes de abrir el driver y **no imprime nunca el valor recibido**, porque una cadena real lleva la
contraseña del rol. Un ejemplo copiado al pie de la letra ahora sale con una línea accionable en vez de
pantallazos de stack, y `test/arranque.test.ts` fija esa conducta. La puerta `check-no-secrets` se activó
sobre el propio test mientras se escribía: los fixtures quedaron sin forma de credencial.

Tercera lección, medida sobre la base real de Neon el 2026-11-03 y **aplicable a los otros tres sistemas
del parque**: todo rol creado desde la consola, la API o la CLI de Neon nace con `rolbypassrls = true`
(issue abierto `neondatabase/neon#12926`). Con ese atributo el rol se salta todas las políticas, así que
las tablas quedan con RLS habilitado y políticas creadas mientras el aislamiento entre tenants **no
existe**. `npm run db:identidad` lo muestra en una línea. El `ALTER ROLE ... NOBYPASSRLS` de la migración
falla con `permission denied to alter role`: PostgreSQL exige `ADMIN OPTION` sobre el rol objetivo, y la
consola nunca se la dio a `neondb_owner`, ni para alterar ni para borrar. La secuencia que sí funciona es
borrar el rol desde la consola y crearlo con `CREATE ROLE ... NOBYPASSRLS NOCREATEROLE NOCREATEDB` por SQL
(`scripts/crear-rol-app.mjs`), porque un rol creado por SQL por el dueño nace limpio y queda alterable.
Los `GRANT` los vuelve a aplicar ese script ejecutando el mismo bloque condicional de la migración, para no
dejar una segunda versión de la lista. El gate `check-rls.mjs` ahora mide el atributo y falla nombrándolo:
antes solo miraba superusuario y propiedad de tablas, y con eso daba verde teniendo el aislamiento apagado.

Cuarta lección, de uso y no de base: exigir las cadenas por `$env:` obligaba al dueño a reconstruir a mano
la URL del rol `crm_app` —Neon no la genera, porque el rol nació por SQL— y se equivocaba de credencial.
`scripts/pedir.mjs` lee el valor **oculto** en la terminal y `connection-url.mjs:conCredenciales()` deriva
la cadena del rol app desde la del dueño cambiando solo usuario y contraseña, conservando endpoint, base y
opciones (`test/arranque.test.ts` lo fija, incluida el alta de caracteres que rompen la URL). Los cuatro
comandos de base (`db:migrate`, `db:crear-rol`, `check:rls`, `db:identidad`) preguntan cuando la variable
no viene puesta; en CI vienen de los secretos del repo y no se pregunta nada, así que el pipeline no
cambia. Un rol ya existente sin BYPASSRLS se reendurece sin regenerar contraseña.

Matiz medido el mismo día: el lector oculto de Node (`scripts/pedir.mjs`, modo raw) **no recibe el pegado
en la consola integrada de VS Code** —la contraseña llegaba truncada y `check-rls` fallaba por
autenticación, no por RLS—. Para esa comprobación existe `scripts/check-rls.ps1`, que lee con
`Read-Host -AsSecureString` (ahí el pegado funciona), admite que se le pegue la contraseña **o** la cadena
completa de `crm_app` copiada de la consola de Neon, e imprime cuántos caracteres leyó. Ojo: la contraseña
que genera **Neon** al hacer *Reset password* es corta, y la que genera `crear-rol-app.mjs` sale de 32; las
dos son válidas, la que importa es la que está viva en el rol. Regla general: al dueño se le entrega el envoltorio de PowerShell, no `npm run check:rls`
directo.

**Pendiente del dueño para cerrar la etapa (nada de esto es código):** base en Neon, rol `crm_app` creado desde la consola de Neon, DNS de `crm.fenloravisual.com`, repo en GitHub con los secrets
`DATABASE_ADMIN_URL`, `DATABASE_URL_APP`, `CLOUDFLARE_API_TOKEN` y `CLOUDFLARE_ACCOUNT_ID`, y los dos
`wrangler secret put`. Con eso el pipeline queda verde y la prueba de `deploy` es real.

Primera corrida real del pipeline (commit `943d99b`, 2026-11-03): `npm ci`, `typecheck`, `test` y
`check-no-secrets` **en verde**; falla el paso `Migraciones` y por eso `RLS y aislamiento` queda `skipped`
y el job `desplegar` no corre. No es un fallo de código: `scripts/migrate.mjs` sale 1 en su primera línea
cuando `DATABASE_ADMIN_URL` llega vacío, y un secret que el repo aún no tiene llega vacío por diseño de
GitHub. La puerta se deja estricta —un deploy sin migraciones verificadas es peor que un rojo— y se le
puso delante un paso `Preflight · secretos de base presentes` que nombra los secrets que faltan, para que
el rojo diga «falta configuración» en lugar de parecer una migración rota.

El campo `vence` (§9.2 pregunta 2 del contrato de Agenda) se declara aquí, no se inventa: **todavía no
hay fuente**. Se guarda al alta del tenant en la etapa 13, cuando exista el plan con período, y hasta
entonces `/api/businesses` lo devuelve `null` con `reason: "sin_fuente"`.

Con la misma fecha se abre `CONTRATO-CMR-conexion.md` en este repo, porque hasta ahora no existía contrato
de conexión Ultra Admin ↔ CRM: el documento responde a–e con lo medido, deja las claves de plan congeladas,
lista las funciones con id estable (núcleo y negociables) y fija la validación en los dos sentidos. Quedan
tres decisiones del dueño que el código espera pero no inventa: los niveles y sus nombres, qué funciones
trae cada nivel, y los topes con su precio de exceso.

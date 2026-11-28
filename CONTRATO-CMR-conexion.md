# CONTRATO-CMR-conexion · CRM ↔ Ultra Admin

Abierto el 2026-11-03 a pedido del chat de Ultra Admin. Todo lo de abajo está medido sobre este repo
(`src/`, `migrations/`, `scripts/`) o contra `PROMPT-04-CRM.md`; lo que no existe se marca
`sin_construir`, nunca se infiere. No se cita código por número de línea: se ancla por ruta, tabla,
campo o función.

**Aclaración de modelo (28-nov-2026):** Ultra Admin es un **sistema propio del dueño** donde quedan
alojados y se conectan todos sus sistemas; no es un proveedor ni un tercero que impone precios. Cuando
`PROMPT-04-CRM.md` dice que Ultra Admin es «dueño» de planes o suscripción, significa que esos datos se
gestionan en la plataforma del dueño. Las decisiones comerciales las toma el dueño; el CRM solo aplica
topes y publica su catálogo para que Ultra Admin lo lea.

## 1. Estado medido hoy (etapas 0 y 1 construidas; sin migrar ni desplegar en producción)

| Cosa | Estado |
|---|---|
| `GET /api/health` | **viva**, sin credencial. Con la base inaccesible devuelve 200 con `status:"degraded"` y `reason` del catálogo |
| `GET /api/status` | **viva**, scope `status:read`. Dimensiones no construidas salen `unknown` con `reason` |
| `GET /api/businesses` · `/api/businesses/{external_ref}` | **viva**, scope `businesses:read`. Devuelve contadores, `vence:null` con `vence_reason:"sin_fuente"` |
| `GET /api/metrics` · `/api/usage` | **vivas**, scopes `metrics:read` y `usage:read`. Lo sin fuente es `null` con `reason`, nunca `0` |
| `POST /api/v1/provision`, `/suspend`, `/resume`, `/deprovision` | **vivas**, scope `tenant:admin`; Token de servicio inhabilitado por `accepts()` |
| Tablas declaradas en migraciones | etapa 0: `crm_migrations`, `api_tokens`, `audit_log`; etapa 1: `tenants`, `plan_catalog`, `usage`, `users` y el esquema de dominio |
| Clave de plan, catálogo de funciones y topes | **persistidos** en `plan_catalog` y `tenants.plan`; funciones y topes confirmados por el dueño con `provenance:'confirmado_dueno_2026-11-28'` (`0004`), nombre y precio los decide el dueño y siguen **NO VERIFICADOS** |
| Contrato HTTP | `openapi/openapi.yaml`; `npm run typecheck` limpio y 69 pruebas en verde |
| Base real / deploy | **verificado**: migraciones aplicadas en Neon, `check:rls` en verde, 12 secretos en el Worker, DNS activo y Worker desplegado en `crm.fenloravisual.com` |

El código pasó la etapa 1 y el P1 con `check:rls` ejecutado contra Neon, `health` en `200` y
`/api/v1/outbox/metrics` verificado con token y sin token. Lo que todavía no tiene fuente se devuelve
`null` con `reason`, nunca como cero.

La credencial del panel es un token de servicio de solo lectura emitido por
`node scripts/issue-token.mjs --kind service`: el script **rechaza** cualquier scope que no termine en
`:read`, y en tiempo de ejecución una credencial de servicio con scope de escritura queda inhabilitada
aunque la fila exista (`accepts()` en `src/lib/auth.ts`). No hay `x-admin-key` en el código.

## 2. Reparto por campo — un campo, un escritor

Objeción aceptada y resuelta: en `PROMPT-04-CRM.md` la tabla de límites asigna a Ultra Admin la
«Identidad del negocio, planes, suscripción, suspensión» y dice que el CRM **no tiene pantalla de
planes**. Como Ultra Admin es sistema propio del dueño, eso no choca con su decisión 2: son
**objetos distintos** y el escritor de negocio es siempre el dueño, no un tercero:

| Campo | Escritor único | Lector |
|---|---|---|
| `nombre` y `precio` del plan | **Dueño** (gestionado en Ultra Admin, su sistema propio) | CRM (para cotizar, nunca para facturar) |
| `plan` asignado a un tenant | **Dueño**, vía Ultra Admin (llega en `POST /provision` y en la lectura de la suscripción) | CRM |
| `funciones` por plan (el mapa id→nivel) | **CRM** (panel del CRM) | Ultra Admin en lectura, declarando origen |
| `tope` por plan (usuarios, contactos, mensajes, tokens) | **CRM** (es el que lo aplica) | Ultra Admin en lectura |
| `estado` del tenant (`activo`/`suspendido`) | Worker `pagos-suscripciones` | CRM, que obedece |

Consecuencia que hay que decir en voz alta: el panel del CRM **no va a tener una pantalla donde se
cuelga un plan a un cliente**, ni donde se toca un precio. Lo que edita el CRM es el catálogo propio de
funciones y topes, y deriva lo que cada negocio puede usar a partir del `plan` que el dueño gestiona en
Ultra Admin, su plataforma.

## 3. Claves de plan (respuesta a su punto a)

Las claves se congelaron antes de la etapa 1 y hoy sobreviven en `tenants.plan` y en
`plan_catalog.plan_key` (`migrations/0001_tenancy.sql`), validadas por `esPlan()` en
`src/lib/plans.ts`. La composición y los topes son los de este contrato; el dueño los confirmó el
28-nov-2026 y `migrations/0004_catalogo_confirmado.sql` cambió la provenance a
`'confirmado_dueno_2026-11-28'`. Eso **no fija precio**: nombre y precio los decide el dueño y están
**NO VERIFICADOS** en este CRM.

Tres niveles, no uno:

| Clave persistida (no editable) | Nombre visible (editable, cosmético) |
|---|---|
| `inicio` | Inicio |
| `pro` | Pro |
| `equipo` | Equipo |

Clave en minúscula, sin acentos, sin espacio, sin prefijo `crm-` (la fila ya vive bajo `service='crm'`).
`basico` **no** es una clave nuestra. El valor que midieron en `service_plans` (`basico 30000`) no
corresponde a ningún nivel nuestro y es un placeholder de ustedes; en `PROMPT-04-CRM.md` §4.3 los tres
niveles están en 79.000 / 149.000 / 279.000 COP y marcados **explícitamente como provisionales, precio
no acordado por el dueño**. El dueño cerró catálogo de funciones y topes, no esos precios: la provenance
de `plan_catalog` y `tenants` pasó a `'confirmado_dueno_2026-11-28'`; las cifras de COP siguen siendo
**NO VERIFICADAS** y no se usan para facturar desde el CRM.

## 4. Funciones con id estable (respuesta a su punto b)

NÚCLEO — nunca se apaga, no aparece en la lista de un plan, y guardar un catálogo que lo omita se
rechaza:

| id | nombre visible | por qué es núcleo |
|---|---|---|
| `contactos` | Contactos y ficha 360 | sin esto no hay CRM |
| `pipeline` | Embudo y actividades | es la venta en sí |
| `metricas_venta` | Tableros de venta | lo que el dueño compra |
| `registro_auditoria` | Registro de actividad | Ley 1581; apagable = ilegal |

NEGOCIABLES — se eligen por plan:

| id | nombre visible | etapa que lo construye |
|---|---|---|
| `mensajeria_whatsapp` | Mensajería y bandeja compartida | 6 |
| `campanas` | Campañas masivas | 7 |
| `cotizaciones` | Cotizaciones y PDF | 4 |
| `automatizaciones` | Automatizaciones sin código | 5 |
| `tickets_sla` | Tickets y SLA | 9 |
| `agente_ia` | Agente de IA comercial | 8 |
| `reporteria_programada` | Reporte semanal por correo | 10 |
| `importacion_masiva` | Importación y exportación masiva | 2 |
| `nichos` | Paquetes por nicho | 11 |

Composición propuesta (decisión comercial del dueño, no del código): `inicio` = mensajería, cotizaciones,
tickets, importación · `pro` = lo anterior más campañas, automatizaciones, reportería, IA · `equipo` =
`'todas'`.

## 5. Topes por plan (respuesta a su punto c)

| Clave | `usuarios_max` | números WA | contactos | mensajes/mes por número | tokens IA/mes |
|---|---|---|---|---|---|
| `inicio` | 2 | 1 | 2.500 | 3.000 (1.500 marketing) | 300.000 |
| `pro` | 5 | 2 | 10.000 | 12.000 (5.000 marketing) | 1.200.000 |
| `equipo` | 12 | 4 | 30.000 | 40.000 (15.000 marketing) | 3.000.000 |

Exceso (provisional): usuario adicional 19.000/mes · número de WhatsApp adicional 39.000/mes · bloque de
500.000 tokens de IA 18.000 · 25.000 contactos adicionales 35.000/mes. Todo es **por unidad, lineal**; no
hay tramos por volumen.

Dos correcciones a su forma: el CRM **no vende sedes** (eso es del POS); la unidad equivalente que se
cobra acá es el **número de WhatsApp**. Y **ningún exceso de mensajes de Meta se cobra**: Meta le factura
al cliente directo y el CRM solo lo reporta; en el JSON eso va con `costo: null` y
`reason: "costo_meta_no_medido"`, no con `0`.

## 6. Lectura del dato (respuesta a sus puntos d y e)

Ahora vive en `plan_catalog` (funciones y topes por plan) y en `tenants.plan`; el espejo Drizzle está
en `src/db/schema.ts` y las validaciones en `src/lib/plans.ts`. Lo que **sigue sin existir** es un
precio: el CRM no factura, y `PROMPT-04-CRM.md` §4.3 marca 79.000 / 149.000 / 279.000 COP como
provisional no acordado. No se copió ninguna de esas cifras al código ni a las migraciones.

Aislamiento: las doce tablas con `tenant_id` tienen RLS y políticas para cuatro operaciones;
`crm_app` no tiene DELETE ni TRUNCATE, `audit_log` no tiene UPDATE y `api_tokens` no tiene
INSERT/UPDATE. Las funciones de plataforma son `SECURITY DEFINER` con `search_path=public` fijo y
`EXECUTE` revocado a `PUBLIC`. `scripts/check-rls.mjs` exige todo eso, pero **no se ha ejecutado
contra la base real**: ahí sigue pendiente.

Precio: el CRM **no mantiene constante propia**. La tabla de límites de `PROMPT-04-CRM.md` dice «Catálogo
y precios vigentes · dueño FENLORA CATÁLOGOS · el CRM lee para cotizar, no mantiene tabla de precios
propia». Si el número de Neon cambia, al CRM no le cambia nada: no factura. Donde el CRM sí necesita un
número para sí, es en los **topes**, y esos los define él.

## 7. Validación en los dos sentidos

- Escritura: un catálogo que omita alguna función del núcleo se **rechaza** y conserva el anterior
  (`problem+json`, código `nucleo_incompleto`). Un `id` que el CRM no implementa no se guarda: la lista
  abierta se valida contra las funciones reales del sistema.
- Lectura de **funciones**: default permisivo. Catálogo vacío, mal formado o llamada que falla → el
  negocio conserva todo, y la pantalla muestra el origen del dato.
- Lectura de **topes**: aquí pido una excepción a la regla permisiva. Un tope leído como «sin límite» es
  un cheque en blanco contra Meta, que sí es dinero real. Propuesta: ante falla de lectura, el CRM usa el
  **último valor válido en caché** y, si no hay caché, el nivel más bajo, y lo marca `fuente:"caché"` o
  `fuente:"default_mas_bajo"` en `meta`. Nunca `Infinity`, nunca `0`.

Regla de desempate: aceptada, es la misma §23.5 del POS — si las dos listas divergen, cobra la del
sistema que opera la función.

## 8. Pendiente del lado del dueño

Confirmar o corregir: (i) los tres niveles y su nombre, (ii) la composición de funciones por plan,
(iii) los topes y el precio de cada exceso. Son dinero y producto de la casa; el código los espera pero
no los inventa. El `md5sum` de este archivo se reporta al cerrar cada sección.

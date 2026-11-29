# Auditoría del CRM local + análisis ultra de referentes

Fecha de consulta: **2026-11-27**. Todo lo local se midió sobre este repo (`main`, commit `65d142a`).
Convención: **verificado** = medido en código/archivo o fuente pública citada; **declarado** = escrito en
un documento del parque pero no construido; **no verificado** = no hay fuente que lo sostenga.

---

# PARTE I · ¿Estaba ahí toda la información para completar el CRM?

## I.1 Respuesta corta

**No, pero se acerca mucho más de lo normal.** `PROMPT-04-CRM.md` es un documento maestro excepcionalmente
maduro: contiene premisas de negocio cerradas, fronteras de responsabilidad, stack, contrato con Ultra
Admin, modelo de dinero, estrategia WhatsApp, 22 nichos, métricas, seguridad, demos y **18 etapas con
criterios de salida**. `CONTRATO-CMR-conexion.md` agrega reparto campo por campo, claves de plan y
reglas de validación. Con eso se puede construir; **no basta para "completar" sin decisiones del dueño
y sin varias especificaciones que hoy solo existen como intención**.

Lo que hay no es un CRM a medias por falta de ideas: es **la etapa 0 terminada en código (17 etapas sin
construir) + un pipeline que todavía no se ha probado deployado**.

## I.2 Lo que SÍ está (verificado hoy)

| Bloque | Evidencia |
|---|---|
| Documento maestro con 18 etapas y criterios de aceptación | `PROMPT-04-CRM.md` §§0–14 |
| Contrato de conexión y reparto de escritura por campo | `CONTRATO-CMR-conexion.md` §§1–8 |
| Worker con `/api/health` sin auth y `/api/status` con scope | `src/index.ts` (`ROUTES`) |
| Tokens con scopes, hash con pepper y token de servicio **solo lectura** | `src/lib/auth.ts`, `src/lib/tokens.ts`, `scripts/issue-token.mjs` |
| RLS en `api_tokens` y `audit_log`, auditoría sin GRANT de `UPDATE`/`DELETE` | `migrations/0000_foundations.sql` |
| Gate de CI que detecta `BYPASSRLS`, superusuario y propiedad de tablas; prueba de aislamiento A/B | `scripts/check-rls.mjs` |
| Regla de honestidad: lo no medible es `null` + `reason`, nunca `0` | `src/routes/status.ts`, `test/honestidad.test.ts` |
| Motivos de error como códigos, nunca mensaje crudo del driver | `src/lib/db.ts:motivo()` |
| CI con `npm ci`, typecheck, tests, check de secretos, migración, RLS y deploy | `.github/workflows/ci.yml` |
| **34 tests en verde y `tsc --noEmit` limpio** (ejecutado hoy) | salida de `npm run test` / `npm run typecheck` |

Nota de exactitud: el documento dice «32 pruebas en verde» (§14); hoy hay **34**. Es una diferencia
documental menor, pero conviene corregirla porque el propio documento exige medir antes de afirmar.

## I.3 Lo que NO está y hace falta para "completar"

### A) Decisiones del dueño explícitamente pendientes (bloquean producto, no código)

1. **Catálogo comercial**: `CONTRATO-CMR-conexion.md` §8 pide confirmar (i) niveles y nombres, (ii)
   composición de funciones por plan y (iii) topes y precio del exceso. Los precios de `PROMPT-04-CRM.md`
   §4.3 están marcados como **provisionales, no acordados**.
2. **Meta**: §5.2 formula una pregunta sin responder: ¿el portafolio de Meta existente está verificado a
   nombre de Fenlora? De eso depende si el camino a `conectividad:real` toma semanas o meses.
3. **Wompi**: §5.4 deja abierta la decisión de qué hacer con negocios sin merchant propio (`cobro_en_crm`
   con salidas a/b/c). El §13 ya exige soportar las tres desde el día uno.
4. **Infraestructura**: §14 lista base Neon, rol `crm_app`, DNS, 4 secrets de GitHub y 2
   `wrangler secret put`. Sin eso el deploy es real en el papel pero no está probado: el pipeline queda
   rojo en «Migraciones» porque los secrets llegan vacíos (documentado en el propio §14).

### B) Especificación que el documento anuncia pero no contiene

| Falta | Dónde se menciona | Consecuencia |
|---|---|---|
| **OpenAPI** de endpoints Ultra Admin y demo | §11 como entregable | No hay contrato executable, solo prosa; imposible generar cliente/validación |
| **Esquema SQL completo** | §11 ("esquema SQL de PostgreSQL") | Solo existen 3 tablas; faltan contactos, empresas, negocios, etiquetas, campos tipados, actividades, cotizaciones, tickets, campañas, eventos, usage, tenants |
| **Modelo de identidad de usuario** | §10 habla de 2FA y roles; `api_tokens` tiene `kind: user` | No hay tabla `users`, ni login, ni sesiones, ni matriz rol→scope, ni invitaciones |
| **Matriz RBAC** | §6.8 (propios/equipo/todos) | No está definida por recurso/acción; el `guard` actual solo conoce un scope por ruta |
| **Contrato de `ConectividadClient`** | §5.1 ("contrato fijo") | Está narrado, pero no hay esquema de request/response, firma, replay window ni error catalogue formal |
| **Payloads de eventos** | §3 lista 14 eventos | Faltan versiones, campos, idempotencia, orden, reintentos y schema registry |
| **Contrato con Catálogos y Agenda** | §1 tabla de fronteras | No hay endpoint, frescura, caché ni fallback especificados |
| **Mapa de n8n** | §16 | No hay flujo, trigger ni transformación definida |
| **UI/UX** | §10 (320–430 px, i18n, estados) | No hay pantallas, componentes, tokens de diseño ni frontend en el repo |
| **Paquetes de nicho** | §7 y §9 | No hay `niche-packs/*.json` ni validador de esquema |
| **Datos semilla creíbles** | §9 pide 3 paquetes | No existen |
| **Tarifas de Meta por categoría/país/moneda** | §4.3 exige calculadora | No hay tabla de tarifas ni regla de actualización; sin eso la pantalla de costos no cuadra |
| **Plan de migración desde ByBluee** | etapa 17 | No hay mapeo de campos ni preservación de opt-in especificada |
| **Política de retención y borrado de backups** | §10 | Enunciada, sin días, responsables ni prueba |
| **Runbooks de alertas y observabilidad** | §10 | No hay métricas, umbrales ni destinatarios de `alert.raised` |
| **Pruebas de carga** | §8/§11 fijan p95 y 50 clientes + pico 10x | No hay script de carga ni entorno de medición |

### C) Hallazgos técnicos concretos del código actual

1. **`last_used_at` nunca se actualiza en producción.** `guard()` llama a `touchToken()` (`src/lib/guard.ts`),
   pero esa función hace un `UPDATE api_tokens` (`src/lib/tokens.ts`) mientras la migración hace
   `revoke update on api_tokens from crm_app` (`migrations/0000_foundations.sql`). El error se traga con
   `.catch(() => undefined)`, así que el comportamiento es silencioso. Si se quiere auditoría de uso de
   credenciales, hace falta una función `SECURITY DEFINER` con guarda nominal, o grabar el uso en
   `audit_log` (donde sí hay `INSERT`).
2. **El gate `check:rls` comprueba menos de lo que dice.** Cuenta que exista *alguna* política por tabla,
   pero no verifica que cubran `SELECT/INSERT/UPDATE/DELETE` ni que los `GRANT` acompañen a la política.
   El caso anterior (política de SELECT + `UPDATE` denegado) pasa el gate. Conviene ampliarlo cuando
   entren las tablas de negocio.
3. **El rol del panel solo lee, bien; pero `api_tokens` no tiene RLS por tenant** (política `revoked_at is
   null`, deliberada). Es correcto porque es metadato de plataforma, pero significa que un token
   comprometido con `kind: service` y scopes de usuario no puede escalar por RLS: la defensa está en
   `accepts()`, no en la base. Documentarlo evita confusión futura.
4. **Sin `x-admin-key` y sin `clientes:read` está bien resuelto**, y hay test que lo fija. Es una de las
   decisiones más sanas del proyecto.

### D) Una contradicción menor a corregir

El §14 afirma que `neon(url)` en `@neondatabase/serverless` 1.x «solo se llama como plantilla etiquetada»
y que la forma `sql(texto, params)` lanza `TypeError`. Medido hoy con la versión instalada (1.2.0):
`neon(cadena)` para **crear el cliente** funciona; lo que prohíbe es **invocar** el cliente como
`sql("...", params)` (debe ser `sql.query(...)` o `sql\`...\``). `src/lib/db.ts` hace
`drizzle(neon(env.DATABASE_URL))`, que es el uso correcto. La redacción del documento induce a error a
quien aconseje cambiar `createDatabase()`.

## I.4 Veredicto

- **Información de producto/estrategia: sí, sobra.** Es de las mejores bases que se pueden tener para un
  CRM multi-tenant.
- **Información de ejecución: parcial.** Faltan decisiones comerciales, contratos de interfaz formales,
  esquema de datos completo y especificación de interfaz.
- **Estado del código: etapa 0 completa y medible; etapas 1–17 sin construir.**
- **Siguiente paso correcto:** no es "seguir escribiendo CRM", sino cerrar las 4 decisiones del dueño y
  escribir el esquema SQL + OpenAPI de la etapa 1 antes de tocar código. El documento ya dice que la etapa
  1 es el primer punto donde un valor de plan sobrevive en una fila; conviene no llegar ahí con precios
  provisionales.

---

# PARTE II · Referentes externos

> Nota metodológica: las cifras de GitHub (stars, commits, releases) son **instantáneas del 2026-11-27** y
> cambian. Los precios son los publicados ese día; cuando no son públicos se dice expresamente.
> «NO VERIFICADO» significa que la fuente consultada no lo sostiene, no que la función no exista.

## II.1 Krayin CRM (`krayin/laravel-crm`)

**Qué es.** CRM de código abierto para PYMEs y empresas, "CRM framework" construido con Laravel;
proyecto de Webkul (copyright 2010–2025, paquetes `Webkul\*`, repo creado 2021-06-05). Rama por defecto
`2.2`, ~**24.223 stars**, 1.703 forks, 4.555 commits, actividad el mismo día de consulta. Licencia
**MIT** en LICENSE/composer.json, aunque la FAQ de su web dice AGPL: **incoherencia documental**;
prevalece MIT como fuente contractual del repo. Releases mensuales recientes (v2.2.4 jul → v2.2.8 nov
2026, solo seguridad; v2.2.9 "Upcoming"). v2.2.0 migró a **Laravel 12 / PHP 8.3+** con cambios
rupturistas. Fuentes: [repo](https://github.com/krayin/laravel-crm),
[LICENSE](https://raw.githubusercontent.com/krayin/laravel-crm/2.2/LICENSE),
[CHANGELOG](https://raw.githubusercontent.com/krayin/laravel-crm/2.2/CHANGELOG.md),
[UPGRADE](https://raw.githubusercontent.com/krayin/laravel-crm/2.2/UPGRADE.md),
[cloud FAQ](https://krayincrm.com/crm-cloud-hosting/).

**Stack.** PHP 8.3+, Laravel 12, MySQL ≥8.0.32 o MariaDB ≥11.4, **3 GB RAM mínimo** y
`memory_limit=4G`, Composer 2.5+, intl y gd; Vue + Blade + Tailwind, Vite 6, Sanctum 4, Prettus
l5-repository, konekt/concord, Fractal, DomPDF/MPDF, maatwebsite/excel, webklex/laravel-imap,
laravel-echo + Pusher/Reverb (polling por defecto), Playwright. Redis **opcional** (`QUEUE_CONNECTION=sync`,
`CACHE_DRIVER=file` por defecto). [Requisitos](https://devdocs.krayincrm.com/2.2/introduction/requirements.html),
[composer.json](https://raw.githubusercontent.com/krayin/laravel-crm/2.2/composer.json),
[package.json](https://raw.githubusercontent.com/krayin/laravel-crm/2.2/package.json).

**Arquitectura y conexiones.** 19 paquetes Composer locales (`Activity`, `Admin`, `Attribute`,
`Automation`, `Contact`, `Core`, `DataGrid`, `DataTransfer`, `Email`, `EmailTemplate`, `Installer`,
`Lead`, `Marketing`, `Product`, `Quote`, `Tag`, `User`, `Warehouse`, `WebForm`) con MVC + Repository
Pattern y contratos/proxies de Concord. Eventos `<entidad>.<acción>.before/.after` para casi todas las
entidades; hooks `view_render.*`. La REST API **no está en el core**: paquete `krayin/rest-api`
(Sanctum Bearer, Swagger, CRUD de leads/persons/organizations/quotes/products/activities/emails/tags/
pipelines) y su repo público no se localizó en la consulta. Webhooks en `Automation` (con validación
anti-SSRF desde 2.2.5). Email con SMTP saliente, SendGrid inbound parse e IMAP. Marketplace Webkul:
multi-tenant SaaS, WhatsApp, VoIP, purchase orders, Google Integration. Zapier, Odoo Connector y MCP
Server aparecen en el blog oficial (precios no verificados). No se verificó pago nativo.
[Arquitectura](https://devdocs.krayincrm.com/2.2/architecture/overview.html),
[Eventos](https://devdocs.krayincrm.com/2.2/digging-deeper/events.html),
[API](https://devdocs.krayincrm.com/2.2/api/getting-started-with-the-api.html),
[Extensiones](https://krayincrm.com/extensions/).

**Alcance.** Personas y organizaciones, tags; leads con pipelines múltiples y Kanban (no hay entidad
"oportunidad" separada), quotes con ítems/descuentos/impuestos/PDF, actividades y calendario con `.ics`,
inbox de email con borradores/etiquetas, campañas basadas en eventos (un evento + plantilla → correo a
**todas** las personas; sin segmentación avanzada verificada), productos/Warehouse como inventario
ligero, dashboard con exportación PDF, web forms embebibles, búsqueda global, notificaciones y generación
de leads con IA desde PDF/imágenes. **Tickets/helpdesk no está en el core**: se deriva a UVDesk.
[Paquetes](https://devdocs.krayincrm.com/2.2/architecture/packages.html).

**Automatizaciones.** Workflows condicionales y acciones programadas en `Webkul\Automation`
("si el lead pasa a etapa X, crea tarea"), reglas de asignación, recordatorios, scheduler + colas para
imports/campañas/notificaciones (cron + Supervisor). **No verificados**: SLA, scoring predictivo,
secuencias multi-step y builder visual complejo.

**Interfaces.** Admin web únicamente ("admin-only CRM", sin storefront); UI responsiva con sidebar
móvil, sin app nativa verificada. Demo pública en `demo.krayincrm.com`. Idiomas: inglés, español, turco,
persa, árabe, japonés, zh_CN, coreano; RTL en la extensión SaaS.

**Multitenant.** El core **no es multitenant**: tiene organizaciones (clientes) y grupos de usuarios
(equipos), no tenants aislados. La multitenancia real es de pago: extensión "Multi Tenant SaaS"
(**$1.499**, dominios propios, roles, agentes activos/inactivos, locales/RTL, declarada para v2.1.0
mientras el core va en 2.2 — posible desfase) y una guía de multi-DB SaaS de 2026 sin precio
verificado. En cambio la **ACL es robusta**: roles por módulo y `view_permission` =
`global | group | individual`, middleware ACL "fail closed" desde 2.2.6; las notificaciones calculan
destinatarios al escribir, no al leer. [Extensión](https://krayincrm.com/extensions/krayin-crm-multi-tenant-saas-extension/).

**Datos.** Atributos personalizados tipo **EAV parcial**: metadatos admin-configurables (texto, número,
fecha, booleano, dropdown) para leads, persons, organizations, products, quotes y warehouses, con
valores en tabla separada, trait `CustomAttribute` y repositorio `AttributeValueRepository`. Importación
CSV/XLSX con cola, vista previa editable, validación, estrategias "stop on error / skip errors" y
 operaciones Crear/Actualizar/Eliminar; exportación DataGrid, PDF y Google Contacts. No verificados:
versionado de esquema, rollback de imports y auditoría de campo.
[Custom attributes](https://devdocs.krayincrm.com/2.2/custom-attributes/model-custom-attribute.html),
[Data transfer](https://devdocs.krayincrm.com/2.2/digging-deeper/data-transfer.html).

**Escalabilidad y políticas.** Colas (database/redis), scheduler, worker Supervisor (`numprocs=8` en el
ejemplo), S3; sin benchmarks públicos ni SLA de throughput. Auth Laravel/Sanctum; **2FA no está en el
core** (módulo Google2FA TOTP de pago/manual, sin cobertura de Sanctum/OAuth); hardening documentado
(HTTPS, IP whitelist, WAF, CSP/HSTS, backups off-site); insignia "GDPR Aligned" corporativa sin
funcionalidad concreta de consentimiento/borrado verificada; sin log de auditoría inmutable verificado.
El CHANGELOG registra correcciones de XSS almacenado, SQL injection, IDOR, upload sin restricciones
(**CVE-2026-38526**), SSRF y auth bypass del instalador: mantenimiento activo pero superficie de ataque
históricamente amplia.

**Precios (2026-11-27).** Core self-host **gratis (MIT)**. Cloud: banner **$20/mes, usuarios
ilimitados** ("paga servidores, no asientos"), planes Starter/Pro con SLA 99,5 %/99,9 %, backups 30/15
días, hasta ~15 % de descuento anual, Enterprise a medida; desglose Starter/Pro no visible en el HTML.
Extensiones: Multi Tenant SaaS $1.499, WhatsApp $1.499, Purchase Order $299, Google Integration gratis;
VoIP/Zapier/Odoo/Google2FA sin precio verificado; servicios a medida.
[Cloud](https://krayincrm.com/crm-cloud-hosting/).

**Ventajas.** MIT real y comunidad grande; modularidad limpia; eventos `before/after` y hooks como puntos
de extensión baratos; campos personalizados sin migraciones; import/export robusto; ACL con data scope;
docs versionadas y demo pública.

**Desventajas.** Requisitos pesados y upgrades rupturistas; admin-only y sin portal de cliente
verificado; campañas básicas; multitenant/tickets/2FA/pagos fuera del core o no verificados; historial de
CVEs; contradicción de licencia; API en paquete separado; sin benchmarks; texto genérico de e-commerce
en algunas páginas de producto.

**Aplicabilidad.** Encaja con PYME/empresa B2B que quiere **self-host y control del código**; verticales
que el sitio nombra: automoción, eventos, hostelería, banca, manufactura, educación, logística,
marketing, call center, retail, seguros, viajes, inmobiliaria, reclutamiento, ONG, salud. Casos citados:
IIM Ahmedabad, CAMRA, Hult Prize, UNILAVRAS, Desatnick.

**Lecciones para Fenlora.** Copiar la separación por módulos con contratos, los eventos `before/after`,
el patrón de atributos con tabla de valores, el DataGrid y sobretodo la **autorización en dos capas**
(permiso + data scope) resuelta al escribir; evitar su error de vender multitenant como extensión
desincronizada del core.

## II.2 CRM ByBluee (`crmbybluee.blue`)

> **Identidad corregida:** el CRM **no está en `bybluee.com`** (sin DNS resuelto en la consulta) sino en
> **`https://crmbybluee.blue`**. Existen homónimos no relacionados: `bluee.in` (India, INR) y cuentas
> `all.bybluee` de plantillas Canva. Leyenda: **[HC]** hecho confirmado · **[NC]** no confirmado ·
> **[NE]** no encontrado.

**Quiénes son.** Startup **colombiana auto-declarada** ("© 2026 ByBluee · Colombia · Para toda
Latinoamérica"), WhatsApp de ventas **+57 314 220 1229**, precios en COP, política dirigida a
"emprendedores, asesores y pymes en Colombia". Dominio registrado **2026-07-17** (Hostinger, DNS
Cloudflare, contacto registrante con país LT por privacidad) — operación muy reciente. **[NE]** razón
social, NIT, RUES, dirección, equipo fundador y "Acerca de"; solo `soporte@crmbybluee.blue`. App Next.js
con manifiesto PWA (`lang: es`, `start_url: /dashboard/inbox`). Esto **confirma literalmente** la frase de
`PROMPT-04-CRM.md` §10: «Razón social y responsable del tratamiento visibles (esto es justo lo que
ByBluee no publica)». Fuentes: [home](https://crmbybluee.blue),
[privacidad](https://crmbybluee.blue/privacidad),
[manifiesto](https://crmbybluee.blue/manifest.json),
[WHOIS](https://www.whois.com/whois/crmbybluee.blue).

**Producto.** "Plataforma de gestión de conversaciones, contactos y campañas a través de WhatsApp
Business Cloud API, ofrecida por suscripción mensual o anual" ([términos](https://crmbybluee.blue/terminos),
actualizados ago-2026). Eslogan: *"Tu WhatsApp responde, insiste y vende. Tú solo cierras."*
WhatsApp-first, en español, para pymes; declara cobertura para ~20 países hispanohablantes. Bandeja
compartida con varios agentes en un mismo número, historial en la nube, respuesta en segundos,
seguimiento al contacto que se enfría y campañas "que no bloquean tu línea". **[NC]** los contadores del
home son literales `+0 negocios activos`, `+0 mensajes al día`, `0 seg`: son marcadores sin poblar,
**no prueba de escala**. **[NC]** la cinta de clientes (`tusrepuestos.com.co`, `Crédito Brilla`,
`Lavaseco Unitex`, `GRUPO EXPRO`, `Tokio Mayoristas`, `SERVIRPLUS`, `Wom Colombia`, `YANLA SHOPS`, …) es
auto-declarada, sin casos de estudio.

**Módulos.** Ventas/bandeja (asignación, etiquetas, contactos, notas, estados de entrega/lectura, agente
de IA con *handoff* y pausa por chat); marketing (campañas masivas con plantillas aprobadas, segmentación
por etiqueta, reporte entrega/lectura, respuestas rápidas); automatizaciones (bienvenida, palabras clave,
botones, asignación, follow-ups con tiempo configurable, límites por línea/etiqueta); soporte básico
(bandeja, notas de voz desde móvil, reportes de tiempos de respuesta — **[NE]** SLA, tickets o base de
conocimiento); calendario de recordatorios y Google Calendar; app móvil/PWA **[NE]** en App Store/Play.

**Precios públicos (COP, consulta 2026-11-27).**

| Plan | Precio | Tachado / ahorro | Límites declarados |
|---|---:|---:|---|
| Inicial | **$89.000/mes** | — | 100 contactos, 1 número API, bandeja, automatizaciones, plantillas |
| PRO | **$120.000/mes** | $200.000 / ahorro $80.000 | Contactos ilimitados, 3 números API, IA, flujos, Google Calendar, reportes |
| PRO ANUAL | **$800.000/año** | $1.440.000 / ahorro $640.000 | Igual a PRO |

Pagos con Visa/Mastercard/Amex/Diners, **PSE, Nequi y transferencia**; cancelación en cualquier momento
con acceso hasta fin del período. **[HC] Contradicción interna:** el FAQ dice «Ilimitado en PRO» para
usuarios de equipo, pero la tabla dice **5 usuarios**. **[NC]** un snippet indexado del directorio de
Meta mostraba precios históricos distintos (Pro $160.000, Starter $220.000): no usar como vigente.
**[NE]** prueba gratuita/freemium y precio del **módulo API/webhooks** (se anuncia como "módulo adicional").

**Costos que el precio NO incluye (crítico para tu Ruta A).**
1. **Meta:** términos §3 — el cliente conecta **su propia cuenta** y responde por políticas, límites y
   suspensiones; la política de devoluciones excluye «los cobros de Meta por las plantillas de WhatsApp».
   Oficialmente Meta cobra por mensaje entregado desde el 1-oct-2026 (marketing, utilidad, autenticación y
   servicio), con 1.000 mensajes de servicio gratis por número/mes y ventanas FEP gratis desde clic-a-WhatsApp;
   admite facturación en COP ([Meta pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)).
2. **IA:** términos §5 — el cliente conecta **su propia llave OpenAI o Anthropic** y paga los tokens;
   ByBluee no controla el contenido. Es **BYOK**, no IA incluida como en tu plan §6.4.
3. **Devoluciones:** solo si en **7 días** la plataforma deja de funcionar **>3 días seguidos por falla
   propia**, descontando comisiones; sin devolución por decisiones de Meta, "no es lo que buscabas" o
   fallos de internet ([política](https://crmbybluee.blue/politica-de-devoluciones), nov-2026).

**Meta: partner, WABA y plantillas.** El home muestra "Meta Business Partners / WhatsApp Solution
Partner" y "Somos partner oficial de Meta", pero es texto + SVG propio, **sin enlace a un perfil
verificable**. **[NC]** no aparece en el directorio de Meta (404 / login); **[NE]** nivel exacto de
partner y línea de crédito. Por la arquitectura descrita (Embedded Signup del cliente con su WABA, tokens
de Meta recogidos por la app de ByBluee, cliente facturado por Meta) operativamente se parece a un
**Tech Provider**, no a un Solution Partner con crédito — es **inferencia equivalente**, no verificación
formal ([Meta solution providers](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/overview.md)).
Plantillas: se envían a aprobación desde el CRM, Meta responde "en minutos", se usan fuera de la ventana
de 24 h; **[NC]** ByBluee no publica gestión interna de calidad/pausas. Según Meta, las plantillas son el
único tipo fuera de ventana, pasan revisión, tienen estados In-Review/Rejected/Active/Paused/Disabled,
límite de 250 sin cartera verificada y hasta 6.000 con negocio verificado
([templates](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/overview)).

**¿Proveedor tecnológico? Sí, declarado.** API saliente (texto y plantillas desde ERP/inventario/tienda/
software propio) y **webhooks entrantes firmados** para mensaje, entrega, lectura y cambio de contacto,
**con reintentos**; llaves por aplicación con permisos granulares y revocables; documentación, **OpenAPI**
y colección de Postman (**sin precio publicado**). Salida sin código a **Zapier · Make · n8n**, servidor
propio, hojas/bases y tableros. **[NE]** apps oficiales en los marketplaces de Zapier/Make/n8n y conectores
nominales con ERP, POS, Shopify/WooCommerce, Stripe/PayU, Gmail/Outlook. Google Calendar sí está detallado:
permisos mínimos (nombre/correo, crear-modificar-eventos propios, libre/ocupado **sin títulos**), token
cifrado, desconectable, declaración de adhesión a la Google API User Data Policy
([privacidad §5](https://crmbybluee.blue/privacidad)).

**Multitenant y seguridad.** Términos usan "workspace" por cuenta; privacidad §6 declara infraestructura
propia, cifrado **en tránsito (HTTPS/TLS)**, controles de acceso por cuenta y registro de acceso
administrativo interno para auditoría. **[NE]** aislamiento real (fila/esquema/base por tenant), cifrado
en reposo, backups, RPO/RTO, SLA, uptime, ISO 27001/SOC 2, DPA, política de cookies, habeas data,
residencia de datos y retención. Flujo de eliminación de datos por correo con plazo de 30 días
([eliminar-datos](https://crmbybluee.blue/eliminar-datos)).

**Plantillas.** **[HC]** de mensaje WhatsApp (sincronización/aprobación, variables, reutilización,
reporte) y respuestas rápidas; **[HC, parcial]** parámetros y tono/catálogo configurables para la IA.
**[NE]** plantillas de documentos/PDF, de reportes exportables ni paquetes de CRM por nicho. Los resultados
"plantillas Canva bybluee" son de otro negocio.

**Cómo consiguen clientes.** Registro autoservicio (`/signup`) con precios públicos (PLG) + CTA de WhatsApp
directo + comunidad y contenido: Instagram `@botprofesionalcrm` (**2.460 seguidores**, bio "Soluciones de
automatización para WPP · CRM + Flujos + Seguimientos · Envíos masivos seguros · Capacitación incluida"),
Facebook `botprofesionalcrm`, YouTube "Bybluee CRM IA" (shorts y testimonios), grupo de WhatsApp. **[NE]**
webinars, agencias/afiliados, Capterra/G2/GetApp/Product Hunt, blog corporativo, Google Ads, casos con
métricas. El badge de partner de Meta, de ser cierto, no parece usarse como canal verificable.

**Ventajas.** Precio local bajo y público; pago PSE/Nequi; enfoque práctico en el problema real de la pyme
hispanohablante; API + webhooks firmados con reintentos y llaves revocables; documentación legal
actualizada; permisos de Google Calendar bien acotados; PWA.

**Desventajas.** Identidad legal y tracción opacas; partner de Meta no verificable; costo total incompleto
(Meta + IA BYOK + módulo API sin precio); contradicción de usuarios; alcance estrecho (sin pipeline
completo, email marketing, omnicanalidad ni tickets confirmados); sin certificaciones/SLA/exportación
documentados; devoluciones muy restrictivas.

**Comparación directa con tu proyecto (lo útil).**

| Dimensión | Tu FENLORA CRM (decidido) | ByBluee (publicado) |
|---|---|---|
| Modelo Meta | **Ruta A: proveedor tecnológico**, Meta factura al negocio; bolsa = techo/presupuesto, **no cobro** | Igual en la práctica: WABA del cliente, Meta le factura a él; partner **no verificado** |
| IA | **Incluida con tope por plan** (300k/1,2M/3M tokens), contador visible y corte suave | **BYOK**: el cliente paga OpenAI/Anthropic; no incluida en $120.000 |
| Precio entry | $79.000 COP (provisional, sin cerrar) | $89.000 COP (público) |
| Usuarios | 2 / 5 / 12 por plan | 5 en tabla vs "ilimitado" en FAQ (contradicción) |
| Nichos | 22 paquetes por configuración, sin código | Sin paquetes verticales |
| Transparencia de costos | Pantalla obligatoria "Costos de mensajería" + calculadora | Traslada el costo a Meta y excluye devolución, sin calculadora publicada |
| Identidad legal | Documento exige razón social y responsable visible | No publicada — tu §10 ya lo había detectado |
| Migración desde ByBluee | Etapa 17 la nombra, sin mapeo definido | Importa base desde Excel (YouTube); API de salida es módulo de pago sin precio |

**Checklist antes de copiarles nada o migrar clientes:** pedir por escrito (1) comprobante de partner
Meta y App ID, (2) aclaración 5 vs usuarios ilimitados, (3) precio del módulo API, (4) entidad que factura
y NIT, (5) exportación de contactos **con su evidencia de opt-in** (tu §17 la exige).

## II.3 Huly Platform (`hcengineering/platform`)

**⚠️ Hecho crítico (2026-11-27): el servicio hosted está cerrado.** La página del repo dice literalmente
*"This repository is frozen and is no longer actively maintained"* y *"Hosted Huly has shut down"*; el
README crudo conserva el aviso de cierre por falta de financiación del hosting (~20 julio). La continuidad
comunitaria está en **`Platform-Collective/platform`** ("A Huly Platform fork", ~176 stars, 9.543 commits).
Licencia **EPL-2.0** (copyleft débil, con concesión de patentes), **no AGPLv3**. ~27–28k stars, ~2,2k forks.
Fuentes: [repo](https://github.com/hcengineering/platform),
[README](https://raw.githubusercontent.com/hcengineering/platform/main/README.md),
[LICENSE](https://raw.githubusercontent.com/hcengineering/platform/main/LICENSE),
[fork](https://github.com/Platform-Collective/platform).

**Qué es.** "Work OS" all-in-one: reemplazo de Linear + Jira + Slack + Notion, con chat, planner,
documentos, office virtual, HR/ATS, tracker, test management y un módulo **Leads**. El README lo describe
como framework para acelerar aplicaciones de negocio "such as CRM systems". Entidad legal: Hardcore
Engineering, Inc. (docs legales) / © 2026 Huly Labs (sitio); la privacy policy menciona también a
**Nexusbird, Inc.** — inconsistencia de due diligence. Relación con Elastic: **NO VERIFICADA**.
[huly.io](https://huly.io/), [términos](https://huly.io/legal/terms), [privacidad](https://huly.io/legal/privacy).

**Advertencia para tu objetivo:** la doc oficial dice del módulo Leads que está **"nearly deprecated"** y
**desactivado por defecto en workspaces nuevos**, con un "nuevo CRM potente" planeado **sin fecha**
([docs](https://docs.huly.io/additional-modules/leads)). Huly es una **base** de colaboración, **no un CRM
maduro**.

**Stack y arquitectura.** Monorepo con **Microsoft Rush 5.158.1**, 192 plugins, carpetas
`packages/ plugins/ server/ services/ pods/ foundations/ models/ desktop/ dev/ tests/`. TypeScript,
**Svelte 4**, Node v22 upstream (v20.11 en el fork), dependencias vía GitHub Packages con token
`read:packages`. **30+ microservicios**: `account` (auth/JWT/membresía), `transactor` (p3332, motor de
transacciones, WebSocket, mutaciones y eventos), `workspace` (ciclo de vida), `stats`, `collaborator`,
`backup`, `process`, `fulltext`, `elastic`, `payment`, `print`, `sign`, `preview`, `link-preview`,
`rating`, `hulypulse`, `hulygun`, `hulykvs`, `datalake`. Comunicación **RPC con msgpackr**, WebSocket,
cola **Redpanda**. GraphQL **NO VERIFICADO**. API pública "básica" con cliente tipado y `huly-examples`.
[Arquitectura](https://raw.githubusercontent.com/hcengineering/platform/develop/ARCHITECTURE_OVERVIEW.md),
[rush.json](https://raw.githubusercontent.com/hcengineering/platform/develop/rush.json).

**Alcance y conexiones.** Módulos: `tracker`, `board`, `calendar`, `chat`, `chunter`, `card`, `contact`,
`recruit`, `lead`, `gmail`, `telegram`, `bitrix`, `process`, `survey`, `training`, `test-management`,
`time`, `templates`, `tags`, `support`, `request`, `sign`, `setting`, `view`, `workbench`,
`analytics-collector`, `ai-assistant`, `ai-bot`, `attachment`, `billing`. Features desactivables
(`github`, `mailboxes`, `export`, `inventory`, `products`, `telegram`, `recruit`, `lead`, `process`,
`cards`, …). Integraciones verificadas: **GitHub bidireccional** (issues y cambios, GitHub App),
**Google Calendar**, plugin `gmail`, **Telegram** (bot de notificaciones; usuarios externos "coming soon"),
**AWS SES** para correo en self-host, plugin `bitrix` sin detalle, importador desde **Notion y ClickUp**
con Unified Import Format. Slack solo como comunidad/soporte. **WhatsApp NO VERIFICADO**.
[Features](https://raw.githubusercontent.com/hcengineering/platform/develop/docs/disableFeatures.md),
[GitHub](https://docs.huly.io/integrations/github/),
[API tools](https://docs.huly.io/getting-started/api-tools/).

**Automatizaciones.** Existen `process`, `ai-assistant`, `ai-bot`, Hulia (asistente IA, blog dic-2024) y
visión "MetaBrain". **NO VERIFICADO**: motor de reglas tipo n8n/Zapier o workflows de CRM comparables.

**Interfaces.** Web + **desktop nativo** para macOS/Windows/Linux. Mobile **"still in early stages"**, sin
ETA: "add to home screen" en iOS + web push y bot de Telegram como alternativa. PWA completa y CLI de
usuario **NO VERIFICADOS**. [Download](https://huly.io/download),
[Mobile](https://docs.huly.io/getting-started/mobile-access/).

**Multitenant.** **Workspace = unidad de tenancy**: "puedes crear tantos workspaces como quieras bajo la
misma cuenta, cada uno es una entidad completamente separada". Dentro hay **spaces** (proyectos,
teamspaces, drives) y objetos. Roles: owners, maintainers, global admins, roles por space, miembros con
privacidad; posibilidad de desactivar RBAC. Invitados con `create_access_link` (`role: GUEST`,
`notBefore`, `expiration`, límites por spaces). Interconexión entre workspaces "in the near future".
[Workspaces](https://docs.huly.io/getting-started/workspace-setup), [Roles](https://docs.huly.io/advanced-settings/roles).

**Escalabilidad y datos.** Self-host con Docker Compose o sample de Kubernetes; mínimo **2 vCPU / 8 GB
RAM**, recomendado **4 vCPU / 16 GB**. CockroachDB (`CR_DB_URL`), MinIO/S3 (`STORAGE_CONFIG`), Redis,
Redpanda (`QUEUE_CONFIG`), Elasticsearch, Nginx, datalake.advertencia upstream: configuraciones de
CockroachDB/Redpanda "podrían no ser production-ready"; soporte self-host **community-driven** vía Slack.
Vendor lock-in: partes del cloud dependen de Cloudflare propietario y no se incluyen en self-host.
Backup desde Settings → Backup y scripts `restore-workspace.sh`, `backup-restore.sh`, `dev/tool`; ojo:
`blobs/blobs.json` del datalake no es ingerido por MinIO en self-host. Modelo offline-first
**NO VERIFICADO**. [Self-host](https://github.com/hcengineering/huly-selfhost),
[Backup](https://raw.githubusercontent.com/hcengineering/platform/develop/docs/guides/backup-restore.en.md).

**Políticas.** SECURITY.md con reporte privado vía GitHub Security tab; OpenID Connect y GitHub OAuth en
self-host (SAML **NO VERIFICADO**); Stripe para pagos, Google Analytics y publicidad; cifrado R2 en
tránsito/reposo y WAF/DDoS/Bot Management **atribuidos a Cloudflare**, no certificación propia de Huly
(ISO 27001/SOC 2 **NO VERIFICADA** como organización); la privacy policy permite uso de datos para
entrenar modelos de ML salvo Google Workspace API — relevante para datos de clientes. GDPR/residencia/DPA
**NO VERIFICADOS**.

**Precios publicados (históricos; cloud ya no está disponible).** Common **$0/mes** (10 GB storage, 10 GB
A/V), Rare **$19,99/mes** (100 GB/100 GB), Epic **$99,99/mes** (1 TB/500 GB), Legendary **$399,99/mes**
(10 TB/2 TB), Custom a cotización. Usuarios y objetos ilimitados en todos; solo cuenta storage, red y
compute; AI "TBD". [Pricing](https://huly.io/pricing).

**Ventajas.** Unificación real de herramientas; EPL-2.0 y self-host total; RPC/WebSocket con transacciones;
GitHub de primer nivel; sin coste por objeto/usuario; desktop multiplataforma.

**Desventajas.** Repo congelado, cloud cerrado y continuidad dependiente de un fork joven; módulo CRM
casi deprecado; sin WhatsApp ni automatización de marketing verificadas; SAML/certificaciones propias no
verificadas; huella operativa pesada; mobile inmaduro; privacidad permisiva con entrenamiento de ML.

**Nichos.** Encaja con equipos de producto/ingeniería y agencias que quieran reemplazar Linear+Jira+Slack+
Notion con soberanía de datos; HR/ATS y test management integrados. **No encaja** con CRM de ventas puro,
ni con empresas que exijan SaaS con SLA/SAML/certificaciones, ni sin capacidad de operar su propia
infraestructura.

**Lección para Fenlora.** Copiar la idea de **workspace como unidad de aislamiento con spaces internos**,
el RPC tipado con eventos y el patrón de **invitaciones con enlace firmado y expiración** (muy aplicable a
tu §9 de demos). **No copiar** el descuido de dejar el CRM como módulo de segunda categoría: es justo el
error que tu documento evita al declarar al CRM dueño de pipeline, ficha 360 y campañas.

## II.4 IDURAR ERP CRM (`idurar/idurar-erp-crm`)

**Qué es.** ERP + CRM + facturación **open source para pymes, consultorías y agencias**, self-host,
planteado como alternativa a SaaS. Creado por **Salah Eddine Lalami** (Argelia), repo desde 2020-10-17,
~**8.970 stars** (UI ~9k), 3.170 forks, 1.646 commits, último push 2026-08-14 (mayormente docs), 482
issues+PR abiertos. Licencia **GNU AGPL-3.0** (LICENSE y API de GitHub), con etiquetas contradictorias
"Open Fair-Code Source" / `"license": "Fair-code License"` en `backend/package.json`; uso comercial
permitido pero **copyleft de red (sección 13)**. Mantenimiento irregular; package.json sigue en 4.1.0
frente al release 4.1.1 (2026-03-16). [Repo](https://github.com/idurar/idurar-erp-crm),
[LICENSE](https://raw.githubusercontent.com/idurar/idurar-erp-crm/master/LICENSE),
[releases](https://api.github.com/repos/idurar/idurar-erp-crm/releases).

**Stack.** MERN: Node 20.9, Express 4.18, **MongoDB/Mongoose 8.1**, Joi, bcryptjs, JWT, multer/S3,
Resend, OpenAI SDK, `html-pdf` + Pug, `node-cache`, `express-rate-limit`, CORS. Frontend React 18.3 +
Vite 5.4 + React Router 6 + Axios + **Redux Toolkit** + **Ant Design 5**, Quill, dayjs, currency.js.
**Tailwind no aparece** en dependencias. Sin OpenAPI/Swagger en el árbol; sin Dockerfiles visibles en el
checkout actual. [Backend](https://raw.githubusercontent.com/idurar/idurar-erp-crm/master/backend/package.json),
[Frontend](https://raw.githubusercontent.com/idurar/idurar-erp-crm/master/frontend/package.json).

**Arquitectura.** Monorepo simple (`backend/`, `frontend/`, `doc/`, `features/`). API REST **sin
versionado** bajo `/api`, con fábrica genérica que registra para cada modelo `/entity/create`, `/read/:id`,
`/update/:id`, `/delete/:id`, `/search`, `/list`, `/listAll`, `/filter`, `/summary`, más `/mail` y
`/convert/:id`. Descubrimiento de modelos por `glob`. Autenticación JWT de **24 h** (o 365 días con
`remember`) validada contra `JWT_SECRET`, usuario activo y allowlist `loggedSessions` (revocación en
logout). CORS `origin: true` con credentials; `express-rate-limit` instalado pero no visto aplicado en
`app.js`. [appApi.js](https://raw.githubusercontent.com/idurar/idurar-erp-crm/master/backend/src/routes/appRoutes/appApi.js),
[app.js](https://raw.githubusercontent.com/idurar/idurar-erp-crm/master/backend/src/app.js).

**Alcance real vs anunciado (hallazgo central).** En el código OSS solo hay modelos de aplicación
**`Client`, `Invoice`, `Payment`**: clientes, facturas con ítems/impuestos/descuentos/moneda/estados/
recurrencia, registro de pagos, PDF con plantillas Pug (Invoice/Offer/Quote/Payment), dashboard y
settings. Hay formularios sueltos (`LeadForm`, `InventoryForm`, `OrderForm`, `EmployeeForm`,
`DynamicForm`) **sin modelo ni página dedicada**, y rutas `/quote*` que referencian componentes sin
import visible; `setup.js` requiere `PaymentMode` y `Taxes`, modelos ausentes del árbol. Por lectura
estática, un checkout limpio podría no compilar: **NO VERIFICADO en ejecución**. Los archivos
`features/*.md` anuncian pasarelas, webhooks, inventario con barcode, contabilidad completa y reportes
que **no están en el código examinado**; la tabla comercial marca invoices/quotes/leads/productos como
✗ en Community aunque el repo gratuito sí incluye algo de facturación y clientes.
[Modelos](https://github.com/idurar/idurar-erp-crm/tree/master/backend/src/models/appModels),
[Sitio](https://idurarapp.com/en).

**Conectividad.** API REST CRUD generada (vía principal de integración). **Webhooks NO verificados/ausentes
en OSS**; sin spec OpenAPI. Email: Resend para reset de contraseña; los endpoints de envío de
factura/cotización/pago son **stubs** que responden *"Upgrade to Premium"*. "Payment Management" significa
registrar pagos contra facturas, **no integrar pasarelas**: no hay dependencias Stripe/PayPal. OpenAI SDK
presente sin función concreta verificada. Almacenamiento local o S3. Documentación: `docs.idurarapp.com`
no resuelve, `/docs` da 404; solo hay `INSTALLATION-INSTRUCTIONS.md`, `CONTRIBUTING.md`, `SECURITY.md`,
`features/*.md` y `llms.txt`.

**Automatizaciones.** Verificadas: generación de rutas CRUD desde modelos, numeración única de inventario,
PDF, reset por email, campo `recurring` en factura y conversión de cotización prevista. **Ausentes**:
webhooks, workflows, reglas, recordatorios automáticos, Scheduler/cron, alertas de stock y motor de
reportes.

**Interfaces.** Admin web responsive con Ant Design (`useResponsive`, sidebar móvil); Vite en 3000 con
proxy `/api` al backend 8888. Demos oficiales `opensource/professional/entreprise/cloud.idurarapp.com`.
Portal de cliente y app nativa **NO VERIFICADOS** (el sitio reclama PWA, pero no hay manifiesto/service
worker en el árbol). [Rutas](https://raw.githubusercontent.com/idurar/idurar-erp-crm/master/frontend/src/router/routes.jsx).

**Multitenant.** **No hay soporte real verificado**: no hay modelos `Tenant`, `Organization`, `Branch`,
`Permission` ni rol complejo. `Admin.js` define `role` con enum único `['owner']`. Existe el setting
`idurar_app_has_mutli_branch=false` sin lógica asociada. Multi-company/branch, multi-currency e idiomas
son **Enterprise** según el sitio; "Admin Users: 1" en Community vs ilimitados en pagos (límite técnico
no verificado). Riesgo: **IDOR #1470 abierto** (cualquier admin podría cambiar la contraseña de otro).
[Admin.js](https://raw.githubusercontent.com/idurar/idurar-erp-crm/master/backend/src/models/coreModels/Admin.js),
[Issue 1470](https://github.com/idurar/idurar-erp-crm/issues/1470).

**Escalabilidad y seguridad.** Diseño de **una organización / una base MongoDB / pocos usuarios**; sin
colas, sin PostgreSQL, sin sharding verificado; los claims "horizontal scaling ready" y "change streams"
son de marketing. `SECURITY.md` solo cubre versiones 2.0.x, con plazos placeholder `[X]`. **CVE-2024-47769
(high 7.5)**: path traversal no autenticado, fix parece aplicado en el código actual. **IDOR #1470** y
**XSS por SVG #1414** abiertos. CORS permisivo. Sin GDPR, DPA ni audit log verificados.
[OSV](https://osv.dev/vulnerability/CVE-2024-47769),
[Issue 1414](https://github.com/idurar/idurar-erp-crm/issues/1414).

**Precios (2026-11-27).** Community **$0** (1 admin, CRUD API, foro). **Professional Lifetime $5.000**
pago único (admins ilimitados, dashboard avanzado, facturas/pagos, clientes/cotizaciones, leads,
productos, pedidos, expenses, reportes, 3 meses de soporte). **Enterprise Lifetime $10.000** pago único
(+ multi-company/branch, multi-currency, multi-language, headless API, public form, 6 meses de soporte).
Cloud SaaS **NO VERIFICADO**: la página de precios no devolvió contenido y un resultado de tercero menciona
"Premium Self-Hosted $8.000", en contradicción con $5k/$10k. [Pricing](https://idurarapp.com/en/pricing).

**Ventajas.** MERN legible y CRUD generado; AntD profesional; AGPL con uso comercial permitido; ~9k stars;
self-host con control de datos; JWT con sesiones revocables; PDF incluido.

**Desventajas.** Brecha grave marketing↔código; consistencia de versiones y referencias rotas; IDOR/XSS
abiertos y política de seguridad desactualizada; sin multitenant, RBAC fino, auditoría, webhooks ni
import/export verificados; documentación de API deficiente; precios poco claros.

**Nichos.** Pymes, consultorías y autónomos con skills Node/MongoDB que quieran **facturación + clientes
autoalojada**; equipos que busquen starter MERN. No ideal para multi-tenant, sectores regulados ni ERP de
inventario/manufactura complejo.

**Lección para Fenlora.** Auditar siempre **modelos + rutas + pantallas**, no README: es exactamente la
disciplina que tu `CONTRATO-CMR-conexion.md` aplica ("lo que no existe se marca `sin_construir`, nunca se
infiere"). Copiar el generador CRUD está bien, pero **solo con autorización por entidad y tenant desde el
primer día**; si no, se reproducen sus IDOR. Y ojo con AGPL: si algún día se reutiliza código de IDURAR en
un servicio expuesto por red, la obligación de publicar fuente es real.

## II.5 NocoBase (`nocobase/nocobase`)

**Qué es.** Plataforma **autohospedada de aplicaciones de negocio** que en 2026 se ha reposicionado:
- **NocoBase 2**: constructor **no-code/low-code** "scalability-first" y *data-model driven*; microkernel,
  todo por plugins, datos en tu propia base, UI por bloques, separación entre datos y presentación.
- **NocoBase 3** (documentación marcada como *Current*): **plataforma de desarrollo para agents**. El
  usuario o el agente escribe código real (TypeScript, React, Node) en un proyecto Git propio
  (`client/`, `server/`, `database/`, `cli/`, `tests/`, `AGENTS.md`); Core aporta runtime, bibliotecas,
  plugins y gobernanza. Ya no trae el constructor visual de páginas ni el modelado no-code de V2.
  Eslogan: *"Agents write the code and do the work, NocoBase provides the foundation and governance,
  and people make the decisions."* ~**25k stars**, 3k forks, 122 contribuidores (autodeclarado 3M+
  descargas). [V2 README](https://raw.githubusercontent.com/nocobase/nocobase/main/README.md),
  [V3](https://docs.nocobase.com/start/what-is-nocobase), [FAQ V2→V3](https://docs.nocobase.com/faq/from-v2).

**Licencia (matiz crítico).** V2 pasó de **AGPL-3.0 a Apache-2.0 el 15-feb-2026**; la rama `main` muestra
Apache-2.0. **V3 es Apache-2.0 + términos suplementarios** del *NocoBase License Agreement* (16-nov-2026):
prohíbe quitar el statement `AI + NocoBase`, usar el software para ofrecer una plataforma SaaS/PaaS de
desarrollo, y publicar plugins/Skills "idénticos o sustancialmente similares" a las funciones Commercial;
responsabiliza al usuario de revisar el código generado por agents; ley de Singapur, arbitraje ICC.
Por tanto **"Apache puro" sería incompleto para V3**. Entidad licenciadora: **NOCOBASE PTE. LTD.**
(Singapur); raíces y equipo fundacional chinos, pero la entidad legal verificada es singapurensa.
[Licencia](https://www.nocobase.com/license), [cambio 2026](https://www.nocobase.com/blog/pricing-adjustment-202602).

**Stack.** V2: TypeScript 5.1, React 18, Node ≥22, Yarn 1.22, Sequelize 6 + Umzug, Vitest, PM2,
monorepo `packages/*/*`. V3: React, **Node ≥24**, **Hono** para HTTP, convenciones **shadcn/ui**, **pnpm
11.11**, drivers Community para **SQLite (default), PostgreSQL, MySQL/MariaDB, SQL Server y Oracle**
(Dameng/Kingbase/OceanBase son commercial). GraphQL **NO VERIFICADO**; el ORM runtime exacto de V3 también
(NO VERIFICADO pese a que Knex aparece en dependencias). [FAQ stack](https://docs.nocobase.com/faq/technology-and-databases),
[package V3](https://raw.githubusercontent.com/nocobase/nocobase/v3/package.json).

**Arquitectura y conectividad.** V2: API HTTP como **superset de REST** sobre colecciones — recursos
`<collection>` y `<collection>.<association>`, acciones `create/get/list/update/destroy/move` y de
asociación `set/add/remove/toggle`, con `resourceManager` para acciones propias. Integraciones: API
Integration, Workflow Integration, Fuentes Externas, SSO, Embedded Content y API Keys; las fuentes
externas se mapean a tipos propios pero su esquema no se modifica desde NocoBase. V3: `libs/`, `app/`,
`plugins/`, `templates/`, `apps/`, `tools/`; APIs propias como rutas Hono, migraciones/seeds en Git,
múltiples conexiones de base, auth por password/social/OIDC/API keys (SSO enterprise es Commercial).
[HTTP API](https://docs.nocobase.com/api/http/), [Packages V3](https://raw.githubusercontent.com/nocobase/nocobase/v3/packages/README.md).

**Herramientas.** V2 trae UI Builder WYSIWYG (tablas, formularios, detalles, gráficos, Kanban, menús,
páginas, diseño móvil independiente en `/mobile`). V3 trae **Studio**: projects/issues, equipo de agents
(Claude Code, Codex…), runtimes, Skills congeladas, checks automáticos, revisión por otro modelo,
informes de aceptación, prueba, firma humana, rollback, memoria del proyecto, coste/tokens, decisiones
desde móvil; los permisos de un agente nunca superan los de quien lo pidió. Professional añade
aprobaciones multinivel, aprobación de despliegues, SSO y control de presupuesto. CLI para conectar/
crear apps, iniciar/parar servicios, logs, updates. [Core](https://docs.nocobase.com/core),
[Studio](https://www.nocobase.com/pricing).

**Alcance CRM.** CRM 2.0 documentado con customers/companies, contacts, leads, opportunities, etapas
configurables, products, quotations, orders y pagos, activities/comments, tags y campos AI, multi-moneda,
dashboards, AI scoring, predicción de probabilidad y salud del cliente. Diseño recomendado: Customers +
Opportunities obligatorios; Leads/Quotations/Orders/Products/Email opcionales; **versiones Lite (6
colecciones), Standard (15) y Enterprise (17)**; etapas `new/working/qualified/unqualified`; conversión
de lead a customer+contact+opportunity; pipeline en `nb_crm_opportunity_stages`; alertas de estancamiento
a 7/14/30 días; estados de cotización `draft/pending_approval/approved/sent/accepted/rejected/expired`;
importe original + tipo de cambio + equivalente USD; compartición con roles `owner/collaborator/viewer`.
En V3 existe **NocoCRM** con 6 Sales Agents. [CRM solution](https://docs.nocobase.com/solution/crm),
[design](https://docs.nocobase.com/solution/crm/design).

**Automatizaciones.** V2: triggers `Collection Events`, `Schedule`, `Before Action` (request
interceptor), `After Action`, `Custom Action`; nodos JavaScript, Date Calculation, Variable, JSON
Calculation/Mapping liberados como código abierto en 2025–2026. AI Employees (Vera investiga leads, Ellis
resume comunicaciones, Orin modela datos, Vix analiza, Lexi traduce, Nathan escribe frontend). V3: agents
de desarrollo y de negocio con **shell virtual sin acceso directo al filesystem host** ni ejecución de
Node/Python/build; las acciones de negocio pasan por tools registradas con validación de identidad,
entrada, permisos y acceso a datos. Lista completa de nodos V3 **NO VERIFICADA**.
[Triggers](https://nocode.docs.nocobase.com/workflow/triggers),
[Agents](https://docs.nocobase.com/core/using-plugins/agents-and-knowledge/agents).

**Interfaces.** V2: Web + constructor visual + `/mobile` con bottom nav. V3: React con convenciones
shadcn/ui; Studio desde móvil para aprobaciones; cobertura móvil completa **NO VERIFICADA**. Sin app
nativa confirmada.

**Multitenant.** V2: **multi-space** (datos separados por espacio) y **multi-app/App Supervisor** (varias
apps pueden compartir proceso con base propia). V3 distingue con precisión: **multi-portal** (una app,
varios puntos de entrada — **no** es frontera de aislamiento), **multi-app** (datos/config/versiones
propias, auth centralizable) y **multi-tenant = una app independiente por tenant**. El índice de docs
marca "Multi-tenancy — Planned" mientras Enterprise anuncia arquitectura multi-tenant: hay que pedir
precisión. Aislamiento por esquema de BD **NO VERIFICADO**. Cluster V2: DB "temporarily supports only a
single node", HA vía middleware, Redis para pubsub/locks/colas, máximo **32 nodos**. "Usuarios y registros
ilimitados" es condición de licencia, no garantía de rendimiento.
[Multi-space](https://nocode.docs.nocobase.com/multi-app/multi-space/),
[Cluster](https://nocode.docs.nocobase.com/cluster-mode/preparations),
[Arquitectura V3](https://docs.nocobase.com/core/architecture/overview).

**Datos.** Principios bien documentados: datos de negocio en la base del usuario; cambiar `config.yml`
**no migra** datos; cambiar dialecto requiere export/transform/import/validación propios; cambios de
esquema van en migraciones y los semillas aparte; el rollback de app **no deshace** migraciones ni
escrituras; un backup consistente incluye BD + archivos + versión + configuración + claves y hay que
probar login/permisos/lecturas tras restaurar. Migrar V2→V3 **no es un cambio de versión**: hay que
reconstruir páginas, APIs, estructura y permisos. [Backup](https://docs.nocobase.com/faq/backup-and-migration).

**Seguridad y políticas.** Permisos en tres capas (autenticación, permiso de operación, política de
datos a nivel campo/registro/relación); los recursos y acciones deben declararse explícitamente y
verificarse en servidor (ocultar el botón no basta); mismo regla para personas y agents; root separado de
roles de negocio. Guía V2: scope de datos, hash de contraseñas, secretos en env, HTTPS, cifrado de
transporte, despliegue privado, separación de entornos, audit logs y logs de aplicación.
**Contradicción:** la matriz V3 lista "complete audit logs" como Enterprise, pero el FAQ dice *"Audit
logs — Not available yet"*. **NO VERIFICADOS**: DPA, GDPR/CCPA, residencia, retención, cifrado en reposo,
subprocesadores e ISO/SOC2. [Permisos](https://docs.nocobase.com/core/using-plugins/authorization/permissions),
[Seguridad V2](https://nocode.docs.nocobase.com/security/guide).

**Precios (2026-11-27).** V3: **Community gratis** (todo Core, apps Solution open source, Studio
Community, agents de negocio, uso en producción y entrega a clientes); **Professional USD 8.000 pago
único** (1 año de upgrades/support, Studio completo, aprobaciones avanzadas, SSO SAML 2.0/LDAP/WeCom/
Feishu/DingTalk, gobernanza multinivel, control de coste, respuesta 12 h, un despliegue); **Enterprise a
cotizar** también pago único (cluster/HA, multi-tenant/multi-app/multi-portal, auditoría, air-gapped,
quality plans, regresiones, promoción entre entornos, respuesta 4 h, 3 días de implementación). Sin coste
por usuario/app/registro. Modelo V2 histórico: Standard $800, Professional $8.000; plugin points
1=$50 … Unlimited=$10.000. [Pricing](https://www.nocobase.com/pricing).

**Ventajas.** Soberanía de datos y código; arquitectura extensible; bloques empresariales reutilizables
(auth/permisos/archivos/notificaciones); gobernanza explícita para IA; pago único sin per-seat; cobertura
CRM realista con multi-moneda y aprobaciones; varias estrategias de aislamiento; licencia comercial flexible.

**Desventajas.** Salto radical V2→V3 sin actualización automática; V3 ya no es no-code puro; ecosistema
fragmentado por ediciones; dependencia y responsabilidad de agents; contradicción en audit logs; DB en un
solo nodo según guía V2; términos suplementarios y restricción de marca; stack en movimiento (Node 22→24).

**Nichos.** Equipos técnicos pequeños que quieran **construir CRMs/ERPs a medida con agentes**, soberanía
de datos y licencia perpetua; sectores citados por el proveedor: automoción, semiconductores, farma,
dispositivos médicos, drones, energía renovable, banca y educación superior; casos blogueados: PLAUD,
Sinopec Fifth Construction, Sungrow, TEDxDUTH (autodeclarados). No ideal para quien quiera SaaS llave en
mano o no-code sin desarrolladores.

**Lección para Fenlora.** Su separación **modelo / lógica / UI** y los permisos en tres capas son exactamente
lo que tu §6.8 exige ("alcance respectado en listas, tableros, búsquedas y exportaciones"). Copiar también:
pipeline en tabla de configuración (tu §7 ya lo hace con `niche-packs`), tablas de compartición con roles
`owner/collaborator/viewer`, guardar importe original + moneda + tipo de cambio en cotizaciones, y
tratar las migraciones como producto. Evitar: llamar "multi-tenant" a un multi-portal, y vender
ilimitados sin índices/colas/observabilidad.

## II.6 Twenty (`twentyhq/twenty`)

**Qué es.** CRM de código abierto **para equipos técnicos**, posicionado como "the CRM you build, ship,
and version like the rest of your stack": objeto/plantilla extensible por código, workflows visuales y
agentes IA dentro del workspace. ~**61,6k–62k stars** (badge/HTML de GitHub; la API devolvió
`403 API rate limit exceeded`, así que **el número exacto es NO VERIFICADO**). README declara "#1
Open-Source CRM" (claim auto-declarado). Tres formas de uso: Cloud, `twenty app init` con CLI y
self-host por Docker Compose. Fuentes: [README](https://raw.githubusercontent.com/twentyhq/twenty/main/README.md),
[repo](https://github.com/twentyhq/twenty), [key features](https://docs.twenty.com/getting-started/key-features.md).

**Licencia (matiz crítico).** No es "AGPL a secas": el `LICENSE` del repo dice que **la mayor parte es
AGPL-3.0**, con (1) archivos marcados `/* @license Enterprise */` sujetos a la **Twenty.com Commercial
License** (uso en producción exige suscripción Enterprise válida), (2) paquetes **MIT** —CLI `twenty`,
`twenty-sdk`, `twenty-client-sdk`, `create-twenty-app`, `twenty-shared`, `twenty-ui` y `packages/twenty-apps`— y
(3) una **"Twenty Application Exception"** como permiso adicional AGPL §7: una *Application* que solo
interactúe por las *Application Interfaces* (REST/GraphQL, webhooks, manifiesto, logic functions, front
components y SDKs) **puede licenciarse como se quiera, incluso de forma propietaria**, sin contagio AGPL;
pero si se **modifica el core de Twenty**, la sección 13 AGPL aplica en pleno. La FAQ legal lo confirma:
modificar para uso interno no obliga a publicar; modificar para revender, sí (o comprar licencia
Organization). [LICENSE](https://raw.githubusercontent.com/twentyhq/twenty/main/LICENSE),
[FAQ legal](https://docs.twenty.com/user-guide/legal/how-tos/legal-faq.md).

**Stack.** TypeScript, **Nx**, **NestJS**, **BullMQ**, **PostgreSQL**, **Redis**; frontend **React** con
Jotai, Linaria y Lingui (i18n vía Crowdin). Self-host con Docker Compose, mínimo **2 GB RAM**;
`ENCRYPTION_KEY` cifra secretos de BD (OAuth tokens, variables de app, TOTP) y perderla significa perder
acceso a todos ellos; hay guía de rotación sin downtime. Postgres y Redis no se publican en el compose
por defecto. [README](https://raw.githubusercontent.com/twentyhq/twenty/main/README.md),
[Docker Compose](https://docs.twenty.com/developers/self-host/capabilities/docker-compose.md).

**Arquitectura y conexiones (lo más fuerte del referente).** API **generada desde el esquema de cada
workspace** (*schema-per-tenant*): crear un objeto `Invoice` crea de inmediato sus endpoints REST y
GraphQL, sin IDs opacos. Hay **Core API** (`/rest/`, `/graphql/`) para datos y **Metadata API**
(`/rest/metadata/`, `/metadata/`) para crear/modificar objetos, campos y relaciones por código; ambas en
REST y GraphQL (GraphQL añade batch upsert y traverse de relaciones en una query). Auth con
`Authorization: Bearer` (API key de un solo uso visible, asignable a un rol) y **OAuth** con authorization
code + PKCE y client credentials. Lotes de hasta **60 registros**; límite documentado de **100 req/min**
(la tabla de precios distingue 50/min en Pro y 100/min en Organization); `fields` para limitar respuesta
y tope de 200 campos por registro si no se especifica. **Webhooks salientes** para `*.created`,
`*.updated`, `*.deleted` de **todos** los objetos, con firma **HMAC SHA256** y timestamp
(`X-Twenty-Webhook-Signature`, `X-Twenty-Webhook-Timestamp`), sin filtrado por evento aún (filtrado "may
be added in future releases"). **Webhook entrante** mediante trigger de workflow (la URL es el secreto:
no lleva firma, hay que validar payload dentro del workflow). **MCP nativo** en cada workspace Cloud, con
OAuth, para que Claude/ChatGPT/Cursor lean y escriban CRM en lenguaje natural; los conectores cloud abren
`/mcp`, `/oauth`, `/.well-known` solo a rangos IP de Anthropic/OpenAI, con la advertencia explícita de que
un allowlist identifica red, no usuario. Integraciones de primer nivel: sincronización **Google/Microsoft
email y calendario** (push opcional vía webhooks verificados), Email Channels (bandeja compartida),
**Email Campaigns** nativas con dominio de envío, open/click tracking, bajas y topics, apps del marketplace
(Call Recorder, People Data Labs, Slack…), Typeform, warehouses vía workflow HTTP, SES/Resend para eventos
de entrega. [APIs](https://docs.twenty.com/developers/extend/api.md),
[Webhooks](https://docs.twenty.com/developers/extend/webhooks.md),
[Seguridad self-host](https://docs.twenty.com/developers/self-host/capabilities/security.md),
[OAuth](https://docs.twenty.com/developers/extend/oauth.md).

**Alcance y personalización.** Modelo de datos con objetos estándar y custom, **20+ tipos de campo**,
relaciones (incluidas many-to-many vía objetos de unión) y reglas de validación; vistas **tabla / Kanban /
calendario** con AND/OR, grouping y vistas guardadas; dashboards con widgets y gráficos; pipeline con
probabilidad ponderada y tiempo por etapa; import/export CSV con mapeo, detección de duplicados y
revisión de errores en UI; migración desde otros CRMs y desde self-host a Cloud; PDFs y cotizaciones
mediante workflows o apps. Las **custom objects/fields/views/layouts son ilimitados en todos los planes**
y se pueden definir como código (`defineObject`, `defineField`) con control de versiones y publicación
`twenty app publish --private`. [Data model](https://docs.twenty.com/user-guide/data-model/overview.md),
[Key features](https://docs.twenty.com/getting-started/key-features.md).

**Automatizaciones y economía de créditos.** Workflows visuales con triggers de **evento de registro,
schedule, manual y webhook**; acciones crear/actualizar/eliminar/buscar/upsert, Iterator, Filter, Delay,
Send Email, Code (JavaScript), HTTP Request, Form y AI Agent; ramas, versiones, historial de ejecución y
tests con datos de ejemplo. Aquí está el detalle que más interesa a Fenlora: **1 crédito = $1 de uso**;
un paso estándar cuesta ~$0,0001 (**10.000 pasos por crédito**); una logic function ~$0,0001 por
invocación + $0,0001/s; tokens de IA se facturan **al tarifario del proveedor, sin markup**; Pro incluye
**1 crédito/usuario/mes** y Organization **4**; personal AI de ~**100** y ~**500 tareas/semana**
respectivamente (renueva lunes 00:00 UTC); packs a **$1/crédito desde $20/mes**, con rollover limitado
al doble del periodo; se puede fijar límite de gasto por workspace, miembro, API key y app, y **0** para
bloquear IA por completo. Es el modelo más maduro de los siete referentes para responder "cuánto cuesta
realmente una automatización". [Workflows](https://docs.twenty.com/user-guide/workflows/overview.md),
[Créditos](https://docs.twenty.com/user-guide/billing/capabilities/credits.md),
[Planes](https://twenty.com/pricing).

**IA y gobernanza.** AI Chatbot con acceso a todos los datos y contexto de la página; AI Agents dentro
de workflows con prompts propios para clasificar leads, enriquecer, resumir, borradores de seguimiento y
scoring; permisos de agente se asignan como a cualquier miembro o API key (roles por objeto/campo/fila),
con la garantía documentada de que un agente en workflow no puede salirse del rol asignado. Proveedores
por defecto en Cloud: **Azure OpenAI, OpenAI, Anthropic y Mistral**, sin entrenamiento sobre datos;
Gemini y TypeSafe son opcionales y requieren activación admin; hay modo **EU-only + Zero Data Retention**
y la FAQ afirma que el contenido del CRM nunca entrena modelos propios ni de terceros. [AI](https://docs.twenty.com/user-guide/ai/overview.md),
[Permisos](https://docs.twenty.com/user-guide/permissions-access/capabilities/permissions.md),
[FAQ legal](https://docs.twenty.com/user-guide/legal/how-tos/legal-faq.md).

**Interfaces.** Web responsive con vistas Tabla/Kanban/Calendario, command menu (`Cmd+K`), record pages
configurables por tabs/widgets, y una librería **Twenty UI** pública (primitivas, design tokens, dark
mode, SSR con restricciones). No se verificó app móvil nativa en las fuentes consultadas; la doc cubre
"mobile" solo como parte de la experiencia web responsive. **NO VERIFICADO**: app iOS/Android propia.
[UI Library](https://docs.twenty.com/ui/getting-started.md).

**Multitenant y RBAC.** **Workspace = tenant con esquema PostgreSQL propio por tenant** (*schema-per-tenant*,
afirmado en la FAQ legal) y cifrado en tránsito y en reposo con rotación de claves. Enterprise añade
**single-tenant isolation** dedicado, IP allowlisting, SCIM y custom API rates. RBAC en tres capas
(objetos, campos, filas) más settings y acciones; Admin/Member en Pro, roles ilimitados en Organization
(y en self-host todas las ediciones); roles asignables a **miembros, API keys y AI agents**; SSO
SAML/OIDC en Organization, +SCIM en Enterprise; 2FA en todos; audit logs y row-level permissions en
Organization+; impersonación con permiso explícito y sesión etiquetada. Dominio propio (`crm.tu.co`)
desde Organization. [Permisos](https://docs.twenty.com/user-guide/permissions-access/capabilities/permissions.md),
[Planes](https://twenty.com/pricing).

**Datos, continuidad y cumplimiento.** Cloud corre en **AWS Frankfurt** (selección de región prometida
para 2027, solo workspaces nuevos; antes, partners); DPA firmable en un clic en **todos** los planes;
SCC de la UE + UK Addendum y enmiendas suizas para transferencias; **GDPR: sí**, **SOC 2: sí**,
**HIPAA: en proceso**; subprocesadores y controles en Trust Center. Backups **continuos + snapshots
diarios**, retención **30 días**, cifrados y en jurisdicción separada dentro de la misma región;
**RTO y RPO de 6 h** según DPA; soft-delete por defecto **14 días** (configurable) y borrado de backups
a los 30 días; cierre de workspace ~90 días en sistemas activos + 90 en backups, con certificación
escrita bajo petición; notificación de breach objetivo **72 h**. Self-host: `pg_dump` diario por cron,
restore documentado con parada de server/worker, y advertencia de probar restores. [FAQ legal](https://docs.twenty.com/user-guide/legal/how-tos/legal-faq.md),
[Docker Compose](https://docs.twenty.com/developers/self-host/capabilities/docker-compose.md).

**Precios y costos (2026-11-27).** Self-host del core **gratis**. Cloud: **Pro $9/usuario/mes**,
**Organization $39/usuario/mes** (la FAQ precisa *billed yearly*; el comparador muestra toggle
mensual/anual con **-25 %** anual), **Enterprise desde $50.000/año**. Prueba de **30 días sin tarjeta**.
Todos los planes: seats, objetos, campos, vistas y registros ilimitados, 30+ idiomas, REST/GraphQL,
webhooks, MCP, 2FA y DPA; la diferenciación está en IA, permisos finos, SSO, auditoría, SLA y
aislamiento. Costos variables: **créditos** (incluidos + packs), minutos de llamadas y apps de terceros
según marketplace. [Pricing](https://twenty.com/pricing),
[Billing](https://docs.twenty.com/user-guide/billing/overview.md).

**Captación de clientes.** Product-led growth claro (trial self-service en <1 min), self-host como
imán para equipos técnicos, apps framework + marketplace con partners de implementación y hosting,
documentación extensa versionada (incluidos índices `llms.txt` en 15 idiomas), Discord, Figma público,
roadmap en GitHub Projects y páginas de comparación pricing vs HubSpot/Salesforce/SAP/Pipedrive/Dynamics.
**NO VERIFICADO**: programas de afiliados, referidos o spend en ads.

**Ventajas.** Licencia con salida elegante para apps (Application Exception); API y esquema generados;
schema-per-tenant real; RBAC fino y roles para API keys/agentes; créditos con precio transparente y
topes para contener el gasto; webhooks firmados; workflows completos; MCP nativo; GDPR/SOC2/DPA/RTO
documentados; self-host viable; sin costo por objeto/usuario.

**Desventajas.** Huella operativa (NestJS + Redis + BullMQ + Postgres); la mayoría de las capacidades
"Enterprise" de seguridad están detrás de Organization/$50k; 2 horas de retención de logs en Pro;
row-level permissions y audit logs no están en Pro; app móvil nativa no verificada; webhooks sin
filtrado por evento y trigger entrante sin firma (URL como secreto); exponer `/rest` o `/graphql` expone
todo el CRM, por lo que la doc insiste en mantener la instancia privada; complejidad de
créditos/personal AI para un usuario no técnico; WhatsApp/Meta Business **NO VERIFICADO** en las fuentes
oficiales consultadas (el messaging va por apps/messaging channels, no por WABA nativa documentada).

**Aplicabilidad.** Equipos de producto/ingeniería y PYMEs técnicas que quieran CRM propio extensible por
código; sector tecnológico, SaaS, servicios profesionales; no enfocado a pymes latinoamericanas
WhatsApp-first ni a negocios sin capacidad técnica. Para Fenlora es el mejor referente de
**arquitectura** (API por workspace, tenants por esquema, permisos a agentes) y el peor de
**modelo de negocio local** (USD, por asiento, sin WABA propia).

**Lección para Fenlora.** Copiar sin copiar código: (1) **API generada desde el esquema del tenant** y
Metadata API para que `niche-packs/*.json` puedan materializar campos sin migraciones a mano; (2)
**webhooks HMAC con timestamp** y trigger entrante tratado como secreto; (3) roles asignables a tokens
de servicio y a agentes IA — tu `api_tokens.kind: service` ya va en esa dirección y hoy solo tiene un
scope por ruta; (4) **créditos medidos en dinero real con límite por plan** como espejo de tu contador de
tokens IA y de tu bolsa Meta; (5) DPA, residencia, RTO/RPO, retención y 72 h escritos antes de vender.
Evitar: cobrar $ por cada objeto o campo, dejar los permisos finos solo en el plan caro cuando tu §6.8
los exige desde el día uno, y exponer APIs sin una capa de autorización por tenant.

## II.7 Monica (`monicahq/monica`)

**Qué es (la excepción del grupo).** **CRM personal de usuario único y base de datos personal**, no CRM
de equipos ni de ventas: "Your personal CRM and database. The OG." El propio sitio excluye explícitamente
"A sales pipeline" y su página de ventas dice, con humor, "Our sales team is looking forward to never
contacting you" (sin demos comerciales). Nació en 2017 de Régis Freyd; Alexis Saettler se unió en 2018;
equipo declarado de **dos personas**, sin inversores ni oficinas, financiado por suscripciones; hosting
pagado desde 2017. Licencia **AGPL-3.0-or-later** (sección 13 de interacción remota aplicable a servicios
hosted). Copyright 2016–2026. Fuentes: [README](https://raw.githubusercontent.com/monicahq/monica/main/README.md),
[About](https://www.monicahq.com/en/about/), [LICENSE](https://raw.githubusercontent.com/monicahq/monica/main/LICENSE.md),
[composer.json](https://raw.githubusercontent.com/monicahq/monica/main/composer.json).

**⚠️ Estado de versión confuso (due diligence).** Coexisten marketing de "Monica v3 / Monica Classic",
blogs de 2026 ("A new version of Monica is coming", "We are rebuilding Monica") y tags Git `v4.1.2`,
`v5.0.0-beta.5`, `v6.0.0-preview.1` con ramas `4.x`, `5.x`, `beta` y `main`. Aquí `main` = código actual
en investigación y `4.x` = legado. `config/monica.php` deriva la versión de `.version`/`git describe`.
**NO VERIFICADO**: cronograma estable de `v6` y equivalencia definitiva entre "Classic/v3" y los tags.
**NO VERIFICADO**: `CHANGELOG.md` en `main` (404); el historial real está en `my.monicahq.com/changelog`.
[Blog](https://www.monicahq.com/en/blog/new-version-of-monica-in-2026/),
[Tags](https://github.com/monicahq/monica/tags), [Changelog](https://my.monicahq.com/changelog).

**Stack.** `main`: **PHP ^8.4, Laravel ^13.8**, Cashier ^16.8 (billing), Passport ^13.8 (OAuth/API),
Sanctum, Scout, Pennant (flags), Telescope, Nightwatch, `laravel/mcp`, Socialite, Resend, Sentry, AWS
S3, `monicahq/laravel-sabre` (DAV) y Google2FA. Frontend: **Bun 1.4.5**, **Alpine.js 3.17.5**, Hotwire
Turbo 8, Tailwind 4 y Vite-plus 8.3.8001; **Vue no aparece en `main`**. Rama `4.x`: PHP ^8.1, Laravel
9, Passport 11, sabre/dav 4, Redis/MySQL y recomendación de 1,5 GB RAM. Discrepancia menor: la doc de
setup dice Bun 1.4.4 y `package.json` dice 1.4.5. [composer.json](https://raw.githubusercontent.com/monicahq/monica/main/composer.json),
[package.json](https://raw.githubusercontent.com/monicahq/monica/main/package.json),
[setup](https://raw.githubusercontent.com/monicahq/monica/main/docs/DEVELOPER_SETUP.md).

**Bases, colas y búsqueda.** SQLite por defecto; MySQL, MariaDB y PostgreSQL soportados. Colas `sync`,
`database`, `beanstalkd`, `sqs`, `redis`; caché database/file/memcached/redis/dynamodb; búsqueda database,
Algolia, Meilisearch o Typesense; storage local o S3. `compose.yaml` trae Apache, queue worker, cron y
MariaDB 12. ROADMAP documenta colas `high`/`default`/`low` y separación app/admin.
[.env.example](https://raw.githubusercontent.com/monicahq/monica/main/.env.example),
[compose](https://raw.githubusercontent.com/monicahq/monica/main/compose.yaml),
[ROADMAP](https://raw.githubusercontent.com/monicahq/monica/main/docs/portal/ROADMAP.md).

**Modelo de datos y tenancy (clave para comparar).** **Una cuenta = una persona**. No hay members,
invitations ni roles por workspace. Un **vault** es un compartimento personal, **no una frontera de
permisos**; los contactos viven dentro de un vault. Profiles se modelan como `Entity`/`EntityType` y las
plantillas con `StructureVersion` congeladas para preservar estructura histórica. Existe un contacto
"Me" en modelo/API sin pantalla de creación. Enlaces compartidos son **solo lectura**. Por tanto Monica
**no es multitenant por organización**: escala como muchas cuentas independientes, no como grandes
equipos colaborativos. El espacio admin ve metadatos de cuenta, no contenido del vault por pantalla.
[Organización](https://raw.githubusercontent.com/monicahq/monica/main/docs/portal/en/2-start-here/4-how-monica-is-organised.md),
[Privacidad portal](https://raw.githubusercontent.com/monicahq/monica/main/docs/portal/en/10-your-account-and-security/18-privacy.md),
[Comparación con folk](https://www.monicahq.com/en/compare/monica-vs-folk/).

**Módulos e interfaces.** Vaults, contactos y fichas, relaciones y grupos, **life events**,
recordatorios, posesiones y ubicaciones, plantillas/tipos de entidad, timeline de posesiones, categorías
y borrado masivo. Changelog reciente (nov-2026): login desde app iOS (27), Android (26), estadísticas de
plantillas y cambio masivo de plantilla (25), edad/cumpleaños (20), segundo template de animal (19). Web
responsive + app nativa **Android e iOS** con login por navegador del teléfono, lista de dispositivos y
revocación por dispositivo. Tres superficies programáticas: **JSON API con API keys**, **CardDAV/CalDAV**
y **MCP sobre HTTPS**. [README](https://raw.githubusercontent.com/monicahq/monica/main/README.md),
[Changelog](https://my.monicahq.com/changelog),
[Mobile](https://raw.githubusercontent.com/monicahq/monica/main/docs/portal/en/10-your-account-and-security/20-mobile-app.md).

**API, DAV, MCP e integraciones.** La API JSON tiene documentación de referencia (~42 archivos
inventariados: profile, API keys, vaults, contactos, plantillas, recordatorios, life events, relaciones,
MCP calls, imports/exports, locations, groups, possessions, billing, duplicates…; GitHub API devolvió 403
en la reconsulta, por lo que el inventario exacto queda como verificado en el primer listado). CardDAV:
**cada vault = libreta de direcciones**, sincronización bidireccional; CalDAV expone fechas recurrentes y
la lista de recordatorios es solo lectura; usuario DAV = email de Monica, password = API key. Límite
hosted compartido de **60 req/min por persona** para API + CardDAV. **MCP** de la página oficial: **236
herramientas**, Streamable HTTP sobre HTTPS, OAuth o bearer API key; historial de llamadas 90 días;
60 llamadas/min en hosted, sin límite en self-host; **acceso de cuenta completa, sin modo read-only ni
permisos por vault** — una bandera roja para el principio de menor privilegio. "AI memory" guarda datos personales en
la base para que un asistente externo los recupere; el README niega un chatbot propio tipo ChatGPT.
SSO con GitHub, Google, Apple, Entra, Facebook, Keycloak, Auth0, Okta y OIDC (Socialite). Canales:
email, in-app, Telegram y SMS/Vonage si el operador los configura. Importa vCard, Markdown, JSON desde
Monica Classic y usa estándares DAV. [MCP](https://www.monicahq.com/en/mcp/),
[CardDAV](https://my.monicahq.com/docs/carddav.md),
[Límites](https://raw.githubusercontent.com/monicahq/monica/main/docs/portal/en/13-reference/5-limits.md),
[AI memory](https://www.monicahq.com/en/ai-memory/).

**Automatizaciones y webhooks.** Verificadas: recordatorios programados (generación a 90 días,
historial de notificaciones 12 meses en hosted), jobs/colas internas y MCP/AI memory para asistentes
externos. Webhooks **entrantes** ligados a Stripe (`/stripe/webhook` para catálogo, precios e impuestos),
Telegram y Resend. **NO VERIFICADO**: webhooks salientes generales para terceros, constructor visual de
flujos tipo Zapier y Zapier mismo (no aparece en fuentes oficiales). [Stripe](https://raw.githubusercontent.com/monicahq/monica/main/docs/STRIPE.md),
[Conectar herramientas](https://raw.githubusercontent.com/monicahq/monica/main/docs/portal/en/8-sharing-export-and-sync/6-connect-other-tools.md).

**Seguridad y políticas.** Hosting sobre **Laravel Cloud**, backups diarios, passwords bcrypt, secretos
2FA y recovery codes cifrados, API keys y tokens de compartir **hasheados**, campos sensibles ocultos
hasta revelarlos, 2FA TOTP de 6 dígitos + 8 códigos de recuperación + passkeys/security keys (una
passkey omite el 2FA), revocación por dispositivo. La política declara que **la base de datos no está
cifrada**, con Sentry y Nightwatch (retención 30 días en EE. UU.), Resend, Stripe y Pirsch; borrado en
producción inmediato pero restos en backups hasta 30 días. **NO VERIFICADO**: GDPR explícito, DPA,
residencia, ISO/SOC2. [Privacidad](https://www.monicahq.com/en/privacy/),
[Features privacy](https://www.monicahq.com/en/features/privacy/),
[2FA](https://raw.githubusercontent.com/monicahq/monica/main/docs/portal/en/10-your-account-and-security/7-two-factor-authentication.md).

**Precios (2026-11-27).** Self-hosting **$0 para siempre**; hosting **$9/mes o $90/año**; **lifetime
$250 pago único**; todas las features en todos los planes; **sin cargo por contactos, recordatorios ni
vaults**. Stripe gestiona catálogo, impuestos y tags `monthly/yearly/lifetime`;
`MONICA_SELF_HOSTED=true` oculta precios y límites. Los límites hosted conviven con el eslogan: **1
vault, 30 contactos, 100 MB, archivo 10 MB, foto 5 MB, full access 10 GB, 60 req/min, recordatorios a
90 días, notificaciones 12 meses y 31 idiomas**. Es decir, la diferenciación no es por módulos sino por
capacidad. [Pricing](https://monicahq.com/en/pricing),
[Límites](https://raw.githubusercontent.com/monicahq/monica/main/docs/portal/en/13-reference/5-limits.md).

**Deuda verificada.** La auditoría interna del 29-09-2026 (revisión `ba888b57`) registró password reset
probablemente roto, Tasks del dashboard como placeholders, falta de restauración de contactos, ausencia
de importación web, discrepancias Docker, paquetes Telegram/Vonage/Microsoft en `require-dev` y texto de
"export everything" sin enlace. El changelog de noviembre muestra correcciones/avances intensos, pero
la importación web completa sigue sin quedar probada por esa sola vía. [ROADMAP](https://raw.githubusercontent.com/monicahq/monica/main/docs/portal/ROADMAP.md).

**Ventajas.** Nicho nítido; AGPL real; self-host viable y hosting barato; API + DAV + MCP con 236 tools;
app móvil con revocación por dispositivo; estándares abiertos para llevarse los datos; precio simple sin
per-seat; documentación de producto muy cuidada.

**Desventajas.** No sirve para equipos ni pipelines; vaults no aíslan permisos; MCP sin read-only; BD no
cifrada según su propia política; límites hosted ajustados; deuda funcional/documental reciente;
versiones y ramas confusas; App Store/Play **NO VERIFICADOS** como canales (la app existe, la ficha de
tienda no se verificó); webhooks salientes/Zapier/ constructor visual **NO VERIFICADOS**.

**Aplicabilidad y captación.** Personas que quieren recordar relaciones, fechas y posesiones, con
soberanía de datos; **no encaja** con CRM de ventas B2B, ni con equipos, ni con WhatsApp como canal
central. Captación: self-host gratuito + pricing público + blog de producto y changelog muy activo + app
móvil; no hay demos comerciales ni motion enterprise. [Personal CRM](https://www.monicahq.com/en/personal-crm/),
[Sales](https://www.monicahq.com/en/sales/).

**Lección para Fenlora.** Es el referente de **claridad de nicho** y de **documentación de modelo de
datos**: "una cuenta = una persona" evita cualquier ambigüedad de RBAC, algo que tu §6.8 debe definir con
la misma precisión para "propio/equipo/todos". Copiar el cuidado con estándares de salida (DAV/vCard/Markdown
equivalen a tu obligación §17 de exportar contactos **con su opt-in**) y la separación explícita entre
código actual, legado y marketing — tu README ya hace algo parecido con "etapa 0 construida / etapas 1–17
declaradas". **No copiar** su MCP sin modo read-only: tu token de servicio solo lectura y tu `accepts()`
son una decisión de seguridad superior; tampoco su "vault como compartimento sin permisos", porque en un
CRM multi-tenant el vault sí debe ser frontera.

---

# PARTE III · Comparación transversal de los siete referentes

> Regla de lectura: no se han convertido monedas (USD/COP/EUR) porque el tipo de cambio del 27-11-2026
> no fue verificado. Los precios se presentan en su moneda publicada. "NO VERIFICADO" en una celda
> significa que la fuente oficial consultada no lo sostiene.

## III.1 Los siete en una línea

| Referente | Tipo real | Licencia | Aislamiento de cliente | Entrada pública | Fuerza | Talón de Aquiles |
|---|---|---|---|---|---|---|
| Krayin | CRM B2B self-host, "framework" | MIT en repo (FAQ dice AGPL) | Organizaciones/grupos; multi-tenant de pago | Gratis; cloud $20/mes | Modularidad + ACL 3 scopes + import/export | Pesado, CVEs, multitenant fuera del core |
| ByBluee | CRM WhatsApp-first colombiano | Propietario cerrado | "Workspace" declarado; modelo físico NO VERIFICADO | $89.000 COP/mes | Precio local, API+webhooks firmados, PSE/Nequi | Identidad legal opaca, partner Meta no verificable, costo total incompleto |
| Huly | Work OS (Jira+Linear+Slack+Notion) | EPL-2.0 | Workspace por cuenta | Histórico $0; cloud cerrado | Unificación + RPC tipado + desktop | Repo congelado, módulo Leads casi deprecado |
| IDURAR | ERP+facturación MERN | AGPL-3.0 (etiquetas "Fair-code" contradictorias) | Ninguno verificado | $0; lifetime $5.000/$10.000 | CRISPR CRUD + PDF + self-host | Marketing vs código, IDOR/XSS abiertos, sin tenancy |
| NocoBase | Plataforma de apps/agentes | Apache-2.0 + términos suplementarios en V3 | App por tenant (multi-portal NO es tenant) | Gratis; Pro $8.000 pago único | Gobernanza de IA + modelo/lógica/UI separados | Salto V2→V3 radical, audit logs contradictorios |
| Twenty | CRM engineering-first, agentic | AGPL-3.0 + MIT + excepción para apps + archivos Enterprise | Schema-per-tenant | Gratis; $9/usuario/mes | API generada, créditos medidos, GDPR/SOC2 | Complejidad, permisos finos de pago, sin WABA nativa verificada |
| Monica | CRM personal de una persona | AGPL-3.0-or-later | Cuenta = persona (sin equipos) | Gratis; $9/mes; lifetime $250 | Nicho claro + DAV + MCP de 236 tools | No colaborativo, MCP sin read-only, BD no cifrada |

## III.2 Matriz A · Producto, licencia, nicho e interfaces

| Dimensión | Krayin | ByBluee | Huly | IDURAR | NocoBase | Twenty | Monica |
|---|---|---|---|---|---|---|---|
| CRM de ventas real | Sí (leads/quotes) | Parcial (bandeja+campañas) | No (Leads casi deprecado) | Parcial (clientes/facturas) | Sí (CRM solution) | Sí, extensible | No, personal |
| Nicho declarado | PYME/empresa B2B | Pymes hispanas WhatsApp | Equipos de producto | Pymes/autónomos | Equipos técnicos | Equipos técnicos | Una persona |
| Licencia | MIT vs FAQ AGPL | Propietaria | EPL-2.0 | AGPL + "Fair-code" | Apache + suplementos | AGPL+MIT+Enterprise | AGPL |
| Uso comercial modification | Libre (MIT) | Según términos | Libre con copyleft débil | Libre con copyleft de red | Libre con restricciones de marca/plataforma | Libre salvo archivos Enterprise | Libre con AGPL §13 |
| UI | Admin web, responsiva | PWA + app móvil anunciada | Web + desktop nativo | Admin Ant Design | Web + `/mobile`; Studio | Web + UI library | Web + app nativa iOS/Android |
| Portal de cliente | NO VERIFICADO | NO VERIFICADO | NO VERIFICADO | NO VERIFICADO | NO VERIFICADO | NO VERIFICADO | No aplica |
| Idiomas | 8 (+RTL en extensión) | Español | NO VERIFICADO | NO VERIFICADO | Múltiples (V3 en movimiento) | 30+ | 31 |
| Plantillas | Email + PDF + WebForm | WhatsApp + respuestas rápidas | Templates + documentos | PDF Pug (Invoice/Quote…) | Entidad/tipo + agent Skills | Apps + views + layout como código | Entidad con `StructureVersion` |
| Paquetes por nicho | Extensiones marketplace | Ninguno | módulos activables | `features/*.md` (promesa) | Soluciones CRM/ERP | Apps del marketplace | No |

## III.3 Matriz B · Conexiones, automatización, IA y Meta

| Dimensión | Krayin | ByBluee | Huly | IDURAR | NocoBase | Twenty | Monica |
|---|---|---|---|---|---|---|---|
| API pública | Paquete `rest-api` separado, Swagger | API saliente + OpenAPI/Postman (módulo sin precio) | "Básica" tipada; GraphQL NO VERIFICADO | CRUD genérico sin versionar ni OpenAPI | HTTP superset de REST; GraphQL NO VERIFICADO | REST+GraphQL+Metadata generados por workspace | JSON API + DAV + MCP |
| Webhooks salientes | Sí (Automation, anti-SSRF desde 2.2.5) | Sí, entrantes firmados; salientes NO VERIFICADOS | NO VERIFICADO | NO VERIFICADOS | Workflow integration | Sí, HMAC+timestamp, sin filtro de evento | NO VERIFICADOS (solo entrantes Stripe/Telegram) |
| Automatización visual | Workflows + scheduler | Flujos WhatsApp (palabras clave, follow-ups) | `process` (motor tipo n8n NO VERIFICADO) | Casi ausente | Workflow rico (eventos/schedule/before/after) + nodos JS | Workflows completos + branches/versiones | Recordatorios + colas; builder NO VERIFICADO |
| IA | Generación de leads desde PDF/imagen | BYOK OpenAI/Anthropic, el cliente paga | Hulia; CRM "nearly deprecated" | SDK OpenAI sin función verificada | Agentes con shell aislado + gobernanza | Chatbot + agents, roles y créditos | AI memory; sin chatbot propio |
| MCP | NO VERIFICADO (blog) | NO VERIFICADO | NO VERIFICADO | NO VERIFICADO | NO VERIFICADO en núcleo (agents propios) | Nativo OAuth en Cloud | 236 tools, acceso completo sin read-only |
| WhatsApp / Meta WABA | Extensión de pago $1.499 (sin detalle) | **Núcleo del producto**; WABA del cliente, partner NO VERIFICADO | NO VERIFICADO | NO VERIFICADO | NO VERIFICADO | NO VERIFICADO (messaging vía apps) | No (Telegram/SMS sí) |
| Email/correo | IMAP + SendGrid inbound | NO VERIFICADO | Gmail + AWS SES | Resend solo reset | Plugins de email | Google/Microsoft sync + Campaigns nativas | Resend/SMTP según operador |
| Estándares de salida | CSV/XLSX/PDF/Google Contacts | API + Zapier/Make/n8n sin apps verificadas | Unified Import Format | CSV/PDF | Export/backupdocumentado | CSV/API sin lock-in | vCard/Markdown/CardDAV |
| Costo de IAvisible | NO | Sí (BYOK) | "TBD" histórico | NO | Sí (presupuesto en Studio) | Sí: 1 crédito=$1, token al tarifario | NO (sin AI propia) |

## III.4 Matriz C · Tenancy, permisos, datos, escala y cumplimiento

| Dimensión | Krayin | ByBluee | Huly | IDURAR | NocoBase | Twenty | Monica |
|---|---|---|---|---|---|---|---|
| Modelo de tenancy | Organización + grupos; extensión SaaS | "Workspace" sin detalle técnico | Workspace separado | Ninguno | App por tenant | Schema-per-tenant | Cuenta = persona |
| RBAC | global/group/individual "fail closed" | "Controles por cuenta" sin matriz | Owners/admins/roles por space | `role: owner` único | 3 capas + recurso/acción explícita | Objeto/campo/fila + roles a API keys/agentes | Sin roles |
| 2FA/SSO | 2FA de pago/manual; Sanctum | NO VERIFICADO | OIDC + GitHub; SAML NO VERIFICADO | NO VERIFICADO | Password/social/OIDC; SSO enterprise | 2FA todos; SAML/OIDC Org; SCIM Ent | TOTP + passkeys; SSO social/OIDC |
| Audit log | NO VERIFICADO inmutable | Registro admin interno declarado | NO VERIFICADO | NO VERIFICADO | Contradicción Enterprise vs "Not available yet" | Org+, retención configurable | NO VERIFICADO |
| Cumplimiento | Badge "GDPR Aligned" sin función concreta | Sin DPA/retención/habeas data publicados | Privacy permisiva con ML; GDPR NO VERIFICADO | Sin GDPR/DPA | DPA/GDPR/residencia NO VERIFICADOS | **GDPR + SOC2 + DPA + 72 h + RTO/RPO 6 h** | GDPR NO VERIFICADO; BD sin cifrar |
| Backups/RPO | Documentado off-site; sin RPO | NO VERIFICADO | Scripts restore; datalake parcial | NO VERIFICADO | Guía detallada; rollback no deshace datos | Continuo+diario 30 días; RTO/RPO 6 h | Diarios; restos 30 días |
| Escala probada | Sin benchmarks | Contadores `+0` sin poblar | Sin benchmarks; configs "podrían no ser production-ready" | marketing "horizontal ready" | "32 nodos" pero DB single-node | Sin benchmarks públicos | Sin cifras hosted |
| Seguridad abierta | CVE-2026-38526 y otros corregidos | Certificaciones NO VERIFICADAS | Reporte privado; sin ISO propia | IDOR #1470 + XSS #1414 abiertos | Fallo de permisos si no se declara acción | /rest expuesto = todo expuesto | MCP sin read-only |

## III.5 Matriz D · Precios, costos ocultos y captación

| Referente | Modelo comercial | Precio publicado | Costo que el precio NO incluye | Cómo consigue clientes |
|---|---|---|---|---|
| Krayin | Self-host MIT + cloud + extensiones | $0 / $20/mes cloud / $1.499 por extensión | RAM 3 GB, workers, extensiones (WhatsApp, multi-tenant) | Docs versionadas, demo, marketplace Webkul |
| ByBluee | Suscripción COP | $89.000 / $120.000 / $800.000 anual | **Meta por mensaje**, **IA BYOK**, módulo API sin precio | PLG + WhatsApp directo + IG 2.460 seguidores + comunidad |
| Huly | Cloud por storage (cerrado) + self-host | $0/$19,99/$99,99/$399,99 históricos | Infra propia (2 vCPU/8 GB mínimo), soporte community | Unificación de herramientas + desktop |
| IDURAR | Lifetime pago único | $5.000 / $10.000 | Soporte tras 3/6 meses, integraciones "Premium" | Alternativa open source a SaaS |
| NocoBase | Pago único por edición | $0 / $8.000 / Enterprise a cotizar | Implementación, upgrades tras 1 año, agentes | PLG + partners + cases blogueados |
| Twenty | Por asiento + créditos | $9 / $39 usuario/mes; $50k/año | Créditos packs, apps de marketplace, llamadas | Trial 30 días, self-host, partners, marketplace, comparadores |
| Monica | Suscripción barata + lifetime | $0 / $9 mes / $90 año / $250 lifetime | Nada relevante publicado; límites de capacidad | Self-host, blog/changelog, app móvil |

## III.6 Las diez diferencias que de verdad importan

1. **Ninguno de los siete es un clon de los demás.** Krayin es B2B modular; ByBluee es WhatsApp-first;
   Huly es Work OS; IDURAR es facturación; NocoBase es plataforma de agentes; Twenty es CRM
   engineering-first; Monica es libreta personal. Fenlora no debe copiar "un CRM" genérico: tu ventaja
   declarada es **WhatsApp + costos de Meta transparentes + 22 paquetes de nicho**.
2. **El aislamiento tiene cinco implementaciones distintas y solo una está probada por fuente
   oficial:** schema-per-tenant de Twenty. Krayin lo vende aparte, NocoBase lo define como app por
   tenant y advierte que multi-portal *no* es tenancy, Huly usa workspace, Monica es cuenta-persona,
   ByBluee no publica su modelo, IDURAR no lo tiene. Tu §6/§10 debe elegir uno y escribirlo, no decir
   "multi-tenant" a secas; hoy `api_tokens` es metadato de plataforma sin RLS por tenant y eso debe
   quedar documentado como decisión, no como descuido.
3. **RBAC: permiso ≠ alcance de datos.** Krayin resuelve `global/group/individual` al escribir;
   NocoBase exige declarar recurso+acción y verificar en servidor; Twenty asigna roles a API keys y
   agentes; Monica no tiene roles. Tu guard actual conoce **un scope por ruta**, así que la matriz
   rol→recurso→acción→alcance es la especificación más urgente después del esquema SQL.
4. **La API como producto.** Twenty y NocoBase generan la API desde el esquema; Krayin la separa en un
   paquete de pago; IDURAR la genera por modelo sin spec; Monica usa estándares DAV. Para tus
   `niche-packs/*.json`, el patrón Twenty (Metadata API + esquema por tenant) encaja mejor que un
   generador CRUD suelto.
5. **IA: tres modelos económicos opuestos.** Incluida y medida (Twenty: 1 crédito=$1, tokens al
   tarifario), BYOK (ByBluee: el cliente paga OpenAI/Anthropic) y gobernada por presupuesto y roles
   (NocoBase). Tu documento elige "incluida con tope" —más parecido a Twenty— pero con la diferencia
   regional de pagar en COP; por eso tu contador visible es un diferencial real frente a ByBluee.
6. **Meta es el gran vacío comparativo.** Solo ByBluee tiene WhatsApp en el núcleo, y aun así no
   publica comprobante de partner, factura el cliente a Meta y excluye esos cobros de sus devoluciones.
   Los otros seis no tienen WABA nativa verificada. Fenlora puede ganar siendo el único que muestra
   **costo por mensaje, categoría, ventana y moneda** antes de enviar. Eso exige la tabla de tarifas que
   hoy no existe (Parte I §B).
7. **Plantillas significa cosas distintas.** WhatsApp aprobadas (ByBluee), emails y PDF (Krayin/IDURAR),
   entidades con versión congelada (Monica), `Skills` y proyectos (NocoBase), apps/views como código
   (Twenty). Tu §7 habla de paquetes de nicho por configuración: ese es el equivalente Fenlora y no
   existe aún en disco.
8. **Escalabilidad: nadie publica benchmarks.** "Ilimitados" aparece en Krayin, NocoBase, Twenty e
   IDURAR, pero sin p95 ni prueba de carga; Huly admite que parte de su config "podría no ser
   production-ready"; ByBluee tiene contadores literales en cero. Tu §8 fija p95 y 50 clientes con
   pico 10x: si lo mides, serás el único referente con evidencia.
9. **Cumplimiento como ventaja comercial.** Twenty es el único con GDPR+SOC2+DPA+RTO/RPO+notificación
   en 72 h verificados. Monica tiene buenas prácticas concretas pero admite BD sin cifrar. ByBluee no
   publica razón social, DPA ni residencia — exactamente lo que tu §10 ya había detectado como debilidad
   ajena. Publicar tu responsable de tratamiento es barato y te diferencia del competidor local.
10. **El interruptor de IA es una decisión de producto, no un detalle.** Monica da acceso
    completo sin read-only; Twenty permite fijar límite 0 y roles de agente; NocoBase no deja que el
    agente supere los permisos de quien lo pidió. Tu defensa de token de servicio solo lectura en
    `accepts()` está alineada con lo mejor del grupo y conviene extenderla a agentes/campanas.

## III.7 Qué copiar y qué evitar de cada uno (resumen ejecutivo)

| Referente | Copiar | Evitar |
|---|---|---|
| Krayin | Eventos `before/after`, atributos EAV con tabla de valores, ACL permiso+data scope resuelta al escribir | Vender multitenant como extensión desincronizada; CVEs; campañas sin segmentación |
| ByBluee | Webhooks firmados con reintentos y llaves revocables; permisos mínimos de Google Calendar; pago PSE/Nequi | Costo total opaco; partner Meta sin comprobante; contradicción 5 vs usuarios ilimitados |
| Huly | Workspace como unidad de aislamiento; invitaciones firmadas con expiración; RPC tipado | CRM de segunda categoría; repo congelado; privacy que permite entrenar ML |
| IDURAR | Nada de su arquitectura sin auditoría; sí su disciplina de PDF por plantilla | IDOR/XSS abiertos; README que promete lo que el código no tiene; CORS permisivo |
| NocoBase | Separación modelo/lógica/UI; permisos en 3 capas; importe original+moneda+tipo de cambio; migraciones como producto | Llamar multi-tenant a un multi-portal; rollback que no deshace escrituras; audit logs contradictorios |
| Twenty | API por workspace + Metadata API; HMAC+timestamp; roles a tokens/agentes; créditos en dinero con topes; DPA/RTO escritos | Per-seat caro, permisos finos solo en plan superior, /rest público, sin WABA nativa |
| Monica | Claridad de nicho; estándares de exportación; separación código/legado/marketing | MCP sin read-only; vault sin permisos; BD sin cifrar; deuda documental |

## III.8 Dónde queda FENLORA frente a los siete

| Dimensión | Estado real en este repo | Mejor referente para cerrarla |
|---|---|---|
| Estrategia, 22 nichos, Métrica, contrato Ultra Admin | **Decidido y bien documentado** (Parte I) | Ninguno; es propio y diferencial |
| Etapa 0 en código, RLS, honestidad `null + reason` | **Verificado hoy**: typecheck limpio y 34 tests | Twenty (permisos) + NocoBase (3 capas) |
| Esquema SQL completo y OpenAPI | **Falta**, es el bloqueo número uno | Twenty (API derivada del esquema) |
| Matriz RBAC y alcance por recurso | **Falta**; hoy un scope por ruta | Krayin + Twenty |
| Costos Meta por categoría/país/moneda | **Falta** la tabla de tarifas | ByBluee (como problema a resolver, no a copiar) |
| Contador IA con tope y corte suave | **Decidido**, sin contrato de medición | Twenty (créditos en $) |
| Paquetes de nicho y datos semilla | **Faltan** en disco | NocoBase (soluciones) + Krayin (EAV) |
| Identidad legal, DPA, retención, RTO/RPO | **Exigido en el doc, no publicado** | Twenty |
| Webhooks propios y contrato de eventos | **Narrados, sin spec** | Twenty (HMAC) + Krayin (before/after) |
| UI, frontend, demos | **No existe en el repo** | Twenty UI / NocoBase bloques |
| Pruebas de carga y p95 | **No ejecutadas** | Ninguno lo tiene; oportunidad propia |

**Veredicto final honesto.** FENLORA no está atrasada frente a estos siete en **idea de producto**: en
varias dimensiones (transparencia de costos de Meta, paquetes por nicho, contrato explícito con otro
sistema, honestidad de métricas) va **por delante de todos los referentes**. Está atrasada en
**ejecución**: etapas 1–17 no construidas, contratos de interfaz sin escribir, cuatro decisiones del
dueño pendientes, y tres defectos locales concretos (Parte I §C). Ninguno de los siete referentes
entrega "todo hecho" sin concesiones: el que más se acerca arquitectónicamente es Twenty, pero es
USD/por asiento y no WhatsApp-first; el más parecido al cliente colombiano es ByBluee, pero es el más
opaco. El hueco de mercado que tu propio documento describe es real: **un CRM WhatsApp-first en
español, multi-tenant, que facture en COP y muestre el costo de Meta antes de gastarlo**. Lo que falta
para ocuparlo no es más análisis: es cerrar decisiones y escribir contratos.

## III.9 Siguientes cinco pasos concretos (en este orden)

1. **Cerrar las 4 decisiones del dueño** (Parte I §A): catálogo/nombres/topes, verificación del
   portafolio Meta a nombre de Fenlora, qué hacer con negocios sin merchant Wompi y los secrets/DNS de
   Neon + Cloudflare. Criterio de salida: `CONTRATO-CMR-conexion.md` §8 sin "provisional".
2. **Escribir el esquema SQL y el OpenAPI de la etapa 1** antes de seguir codificando: incluir tablas de
   negocio, `tenants`, `users`, matriz RBAC y el contrato de `ConectividadClient` (request/response,
   firma, replay window, catálogo de errores). Criterio: un test de contrato ejecutable.
3. **Corregir los tres hallazgos locales:** (a) `last_used_at` vía función `SECURITY DEFINER` con guarda
   nominal o escribiendo `audit_log` (hoy el `UPDATE` está denegado y el error se traga); (b) ampliar
   `check:rls` para exigir cobertura `SELECT/INSERT/UPDATE/DELETE` **y** GRANTS por tabla; (c) corregir
   el texto de `neon(url)` y el número de tests (32 → 34).
4. **Publicar la tabla de tarifas de Meta** por categoría/país/moneda con regla de actualización y la
   pantalla "Costos de mensajería" con el contador de tokens IA y el bolsa límite; es el feature que
   ningún referente tiene y el que tu §4.3 exige.
5. **Adoptar los contratos de interfaces que ya funcionan en los referentes:** webhooks HMAC con
   timestamp (Twenty), eventos `before/after` versionados (Krayin), permisos por recurso+acción+alcance
   (NocoBase/Twenty) y exportación con evidencia de opt-in (Monica como estándar, ByBluee como
   advertencia). Criterio: DPA + razón social visibles antes de aceptar el primer cliente.

## III.10 Inventario final de lo que queda marcado NO VERIFICADO

Para no repetirlo en cada sección: stars exactas de Twenty; app móvil nativa de Twenty; Zapier en
Monica; webhooks salientes de Monica y Huly; GDPR de Monica; DPA/residencia de ByBluee, Huly, IDURAR y
NocoBase; certificaciones ISO/SOC2 propias salvo Twenty; partner de Meta de ByBluee; apps de
Zapier/Make/n8n de ByBluee; precios del módulo API de ByBluee; extensiones Zapier/Odoo/VoIP de Krayin;
benchmarks de carga de los siete; mercado cloud de IDURAR; inventario completo de
migraciones de Monica; equivalencia Monica Classic/v3 con tags Git. Si algún número o afirmación de
este informe no aparece respaldado por una fuente citada, debe tratarse como NO VERIFICADO, no como
dato.

---

# PARTE IV · Ampliación: referentes globales, CRM open-source y WhatsApp

## IV.1 Alcance y convención

El dueño pidió ampliar la investigación si había referentes globales o importantes que no estuvieran en
las siete fichas de la Parte II. Se consultaron, con fuentes oficiales el 27 de noviembre de 2026, dos
bloques nuevos:

- **13 referentes globales**: Salesforce, HubSpot, Zoho CRM, Pipedrive, Zendesk, Intercom, Freshworks
  (Freshsales/Freshdesk), Odoo CRM, Attio, folk, Close, Apollo y Clay.
- **10 referentes de ecosistema OSS/WhatsApp**: EspoCRM, SuiteCRM, Vtiger, Odoo Community, Chatwoot,
  Evolution API, Meta WhatsApp Business API/Cloud API, WATI, Manychat y Tidio.

Se mantiene la convención obligatoria de todo el informe: **verificado** = consta en fuente oficial
consultada; **declarado** = afirmación comercial sin auditoría; **NO VERIFICADO** = URL 404, tabla
dinámica no renderizada, login requerido o dato ausente. Los precios se transcriben en la moneda en que
los publica cada proveedor (USD, INR, GBP, EUR). **No hay tipo de cambio COP verificado**: este informe
no convierte cifras a pesos ni inventa tarifas locales.

Fuentes globales: [SF1] salesforce.com/sales/cloud · [SF2] salesforce.com/service/cloud · [SF3]
salesforce.com/agentforce · [SF4] trust.salesforce.com · [HS1] hubspot.com/products/crm · [HS2]
hubspot.com/security · [ZO1] zoho.com/crm/pricing.html · [ZO2] zoho.com/crm · [ZO3]
zoho.com/privacy-commitment · [PD1] pipedrive.com/en/pricing · [PD2]
pipedrive.com/features/privacy-security · [PD3] developers.pipedrive.com/docs/api/v1 · [ZD1]
zendesk.com/pricing · [ZD2] developer.zendesk.com/documentation · [ZD3]
support.zendesk.com/hc/en-us/articles/4408818454938 · [IC1] intercom.com/pricing · [IC2]
developers.intercom.com/docs/build-an-integration/learn-more/rest-apis · [IC3] intercom.com/security ·
[FW1] freshworks.com/crm/sales · [FW2] freshworks.com/crm/pricing · [FW3]
freshworks.com/freshdesk/pricing · [FW4] freshworks.com · [OD1] odoo.com/pricing · [OD2]
odoo.com/page/editions · [OD3] odoo.com/app/whatsapp · [AT1] attio.com/pricing · [FO1]
folk.app/pricing · [FO2] folk.app/whatsapp-crm · [CL1] close.com/pricing · [AP1] apollo.io/pricing ·
[CY1] clay.com/pricing.

Fuentes OSS/WhatsApp: repositorios y documentación oficial de espocrm/espocrm,
SuiteCRM/SuiteCRM, vtiger-crm/vtigercrm, odoo/odoo, chatwoot/chatwoot,
evolution-foundation/evolution-api,developers.facebook.com/docs/whatsapp, wati.io/pricing,
manychat.com/pricing y tidio.com/pricing. Las cifras de estrellas se consultaron el 27–28 de noviembre
de 2026 y pueden variar.

## IV.2 Referentes globales: fichas compactas

**Salesforce** — **verificado**: CRM enterprise SFA + servicio sobre Salesforce Platform y Agentforce;
SaaS propietario con Starter `$25`, Pro Suite `$100`, Core `$195`, Advanced `$395` y Max `$550`
usuario/mes (mayoría annually); leads, accounts, contacts, opportunities, forecasting, casos, Service
Console, KB y respuestas AI; Flow, territorios, aprobaciones y Agentforce con Atlas Reasoning Engine,
Agent Builder, Flows, Apex y MuleSoft [SF1–SF3]. **declarado**: Max incluye `2.75M Flex Credits/org/año`
y el Trust Center separa status/security/compliance [SF3][SF4]. **NO VERIFICADO**: REST/Streaming API,
webhooks, WhatsApp nativo, detalle de RBAC/aislamiento y coste de implementación. **Lección**: separar
la suscripción base de créditos AI medibles, con alertas y presupuesto en COP antes de activar agentes.

**HubSpot** — **verificado**: Customer Platform integrada con Smart CRM y Breeze; Free hasta 2 usuarios
y 1.000 contacts, Starter/Professional/Enterprise desde `$15/$50/$75` por seat/mes; contacts, deals,
tasks, pipeline, reporting, email tracking, quotes, Breeze, tickets y payment links; marketplace de
2.000+ apps, Data Sync y conectores Claude/ChatGPT; SSL, SSO, 2FA, roles, field-level permissions,
particionamiento, GDPR delete, SOC 2 Type 2, ISO 27001 vía proveedores y compromiso 99,95% [HS1][HS2].
**declarado**: 299.000 customers en 135 países y “129% más leads” [HS1]. **NO VERIFICADO**: contact
tiers/overages, API/webhooks/MCP propios, WhatsApp nativo y aislamiento multi-tenant. **Lección**: usar
el tier gratuito como embudo, pero publicar desde el día 1 qué cuenta como contacto, seat y mensaje, y
particionar por tenant antes de crecer.

**Zoho CRM** — **verificado**: CRM de IA para PYME/enterprise con Free hasta 3 usuarios; leads,
workflows, reportes, email/calls, forecasting, inventario, CPQ, portales, casos, ABM, sandbox y BI;
Zia, cadencias y aprobaciones; 1.000+ apps, Gmail/Outlook/Slack/Zoom/Teams/Google Ads/QuickBooks y API
de `5.000 llamadas/día` en Free; sin ads ni venta de datos, TLS 1.2/1.3, AES-256 con KMS propio [ZO1–
ZO3]. Precios: Free `₹0`, Standard `₹800`, Professional `₹1.400`, Enterprise `₹2.400`, Ultimate `₹2.600`,
Starter/Empresa `₹420`, CRMPlus desde `USD 20`; ahorro anual hasta 34%, impuestos aparte [ZO1].
**NO VERIFICADO**: webhooks, MCP, WhatsApp nativo y detalle de certificaciones/aislamiento. Coste
oculto: los *team users* no tienen reports, AI ni automatizaciones completas. **Lección**: publicar la
matriz local en COP y definir explícitamente qué usuario puede usar WhatsApp, automatizaciones y
reportes; evitar *team users* que rompan el flujo central.

**Pipedrive** — **verificado**: CRM de ventas simple y pipeline-first para PYME; Lite/Growth/Premium/
Ultimate a `$14/$24/$49/$69` seat/mes annual (`$168/$288/$588/$828`/año, VAT excluido); leads, deals,
contacts, calendar, email sync, subscriptions, forecasting, quotes, e-signatures e IA Nova;
automations/sequences y scoring; REST JSON, OAuth/token, OpenAPI v1/v2, Webhooks, sandbox y librerías
Node.js/PHP; permission sets, visibility groups, SSO/2FA, logs de 60 días, GDPR, SOC 2/3, ISO
27001/27701 y DB separadas [PD1–PD3]. Add-ons: LeadBooster `$32.50`, Projects `$16`, Campaigns
`$13.33`, Web Visitors `$41`, SmartDocs `$32.50`; sandbox solo en Ultimate. **NO VERIFICADO**:
WhatsApp/social nativo, MCP y aislamiento tenant. **Lección**: onboarding centrado en pipeline, con
módulos de captación separados y visibles en COP; no esconder lo esencial detrás de add-ons.

**Zendesk** — **verificado**: service/contact center, **no** CRM de ventas completo; Support Team, Suite
Team/Professional/Enterprise + Copilot a `$19/$55/$115` agente/mes annual (`$25/$69/$149` mensual),
Copilot `$50`, WEM `$50`, Contact Center `$83`, AI resolutions `$1.50` con commitment y `$2.00` PAYG;
email/ticketing, routing, macros, analytics, KB, messaging, telefonía, skills routing e IVR; triggers,
Action Builder y AI Agents; Facebook, Instagram, X, WhatsApp, Slack, WeChat y LINE con “additional
fees apply”; custom roles, approvals y sandbox [ZD1][ZD2]. **NO VERIFICADO**: precio exacto de
WhatsApp tras login, detalle de API/webhooks/MCP, certificaciones y aislamiento; monedas publicadas
USD/EUR/GBP/BRL, no COP. **Lección**: tarificar conversaciones/resoluciones, no solo agentes, e integrar
soporte con ventas sin convertir el CRM en helpdesk.

**Intercom** — **verificado**: helpdesk/messenger con Fin AI Agent, no CRM de ventas completo; Essential/
Advanced/Expert a `$19/$85/$132` seat/mes annual, Fin `$0.99` por outcome, Pro desde `$100`/workspace/mes
(500 conversaciones, créditos extra `$0.01`), Copilot `$29`, Proactive Support Plus desde `$99`,
Fin Voice `$1.99`/outcome; messenger, shared inbox, help center, múltiples inboxes, SLAs, multibrand,
workflow builder, round robin y Procedures de Fin con reglas/aprobaciones/escalado; REST JSON UTF-8 sobre
HTTPS con endpoints US/EU/AU y rate limiting; SOC 2 Type II, ISO 27001/27018/27701/42001, HIPAA,
GDPR/CCPA, AIUC-1, SSO, 2FA, SCIM, IP restrictions y SLA 99,8% [IC1–IC3]. **declarado**: 30.000+
customers y descuento 35% para nuevo cliente. **NO VERIFICADO**: MCP propio, webhooks detallados y
aislamiento tenant. **Lección**: cobrar por resultado resuelto con mínimo y techo mensual; en COP eso
permite presupuestar campañas WhatsApp sin sorpresas.

**Freshworks / Freshsales / Freshdesk** — **verificado**: suite sales + service para PYME/mid-market con
SKUs separados; Freshsales `$9/$39/$59` usuario/mes y Freshdesk `$19/$55/$89` agente/mes; campaigns,
captura/calificación/routeo de leads, kanban, vista 360, email/teléfono/SMS/chat, pipeline, CPQ,
ticketing/shared inbox, portal/KB y analytics; Freddy AI con intent scores y redacción; roles, sandbox,
audit logs e IP whitelisting en Enterprise [FW1–FW4]. Costes separados: branded documents `$19`, Freddy
AI Agent `$49/100 sesiones`, Copilot `$29`, day passes `$2/$7/$12`, connector tasks `$80/5.000` y MCP
actions `$15/1.000`. **declarado**: 74.000+ empresas. **NO VERIFICADO**: API y WhatsApp en Freshsales,
certificaciones y aislamiento. **Lección**: mantener el core barato pero mostrar en COP cada sesión AI y
acción MCP; evitar que la integración sea el coste oculto.

**Odoo CRM** — **verificado**: CRM dentro de suite ERP con Community open-source y Enterprise
licenciada; One App Free `$0` en Odoo Online con usuarios ilimitados y Light User `US$2.90`; WhatsApp
integrado con leads, cotizaciones, facturas, eventos, POS e inventory, mensajería masiva y plantillas
con placeholders; multi-company; API externa solo en Custom [OD1–OD3]. **declarado**: “low cost per
message through Meta”. **NO VERIFICADO**: catálogo CRM completo, reglas/flujos de Studio, webhooks, MCP,
RBAC/certificaciones y precios Standard/Custom. Costes no incluidos: Odoo.sh, implementación, IAP (SMS,
autocomplete, lead gen, OCR AI) y mantenimiento propio. **Lección**: usar el core abierto para adopción,
pero publicar en COP qué obliga a plan Custom y cuánto cuesta cada mensaje Meta.

**Attio** — **verificado**: CRM flexible por objetos para equipos tech/workspace; Free, Plus, Pro y
Ultra; objects/records, pipelines, sequences, call intelligence, reporting avanzado y product events;
workflows/agents, data rules y Ask Attio; API, webhooks, MCP server y App SDK en **todos** los planes, SQL
vía API/MCP; permisos en Plus/Pro, SSO/SCIM/audit logs en Ultra [AT1]. Precios: Free `$0` (3 usuarios,
50k records, 3 objects), Plus `$40`/workspace + `$44/$35` usuario, Pro `$100` + `$99/$79`, Ultra
`$1.000` + `$189`; governance `$30`/usuario/mes, créditos `$70–$475`, records extra `$240`/mes y objetos
extras `$400`/mes. **NO VERIFICADO**: aislamiento y certificaciones. **Lección**: dar API/MCP desde el
plan bajo como diferenciador, pero con topes claros de objetos/eventos en COP.

**folk** — **verificado**: CRM relacional ligero con foco WhatsApp/networking; Standard/Premium/
Enterprise a `$24/$48/$80` usuario/mes annual; pipeline, email campaigns, enrichment, AI assistants,
extensión LinkedIn y contactos ilimitados; Workflow Assistant `1.500/mes`, AI fields `2.000/mes` y
secuencias en Premium; email/calendar/WhatsApp sync, API, 5.000 integraciones, Zapier/Make y MCP; roles
en Premium y group-level permissions en Enterprise; trial de 14 días [FO1]. **declarado**: badges
SOC2/GDPR. Topes: 1 cuenta sincronizada/miembro, `2.000` mensajes/miembro/mes, historial WhatsApp 12
meses, 500 enrichment/mes y 30 interacciones/contacto. **NO VERIFICADO**: detalle de `/whatsapp-crm` y
aislamiento. **Lección**: sincronizar la conversación, no solo enviar, y publicar explícitamente
retención y tope de mensajes por usuario en COP.

**Close** — **verificado**: CRM inside-sales nativo en llamadas/email/SMS; Solo/Essentials/Growth/Scale
a `$9/$35/$99/$139` usuario/mes annual (`$19/$49/$109/$149` mensual); leads, deals, pipelines, forms,
llamadas/email/SMS y Chloe AI; workflows, follow-up, lead assignment, power/predictive dialer y live
coaching; REST API sin daily quota ni per-request fees desde Essentials, event log, 100+ integraciones y
MCP en todos los planes; Advanced permissions y custom objects en Scale; trial 14 días y garantía 30
días [CL1]. Costes: AI credits 500–2.000/usuario/mes, Call Assistant `$50/mes/cuenta + $0.02/min`,
llamadas ~`$0.02/min`, números ~`$1/mes`, organizaciones adicionales `$50/mes`. **NO VERIFICADO**:
WhatsApp, certificaciones y aislamiento. **Lección**: mantener API sin peaje por request y facturar
WhatsApp por conversación con tarifa Meta transparente en COP.

**Apollo** — **declarado/verificado parcial**: sales intelligence/prospecting B2B con base de datos;
Free/Basic/Professional/Custom; 240M contacts y 30M companies en navegación, 600.000+ companies;
integraciones Salesforce, HubSpot, Outreach, SalesLoft, Marketo, Sendgrid y LinkedIn; API solo Custom,
enlaces MCP; GDPR compliant y datos de uso interno salvo acuerdo API reseller [AP1]. **NO VERIFICADO**:
que sea CRM completo, automatizaciones, webhooks/eventos, RBAC/aislamiento y precios (tabla dinámica no
renderizó y `/pricing/current` dio 404; créditos *pooled*, sin rollover y add-ons recurrentes).
**Lección**: si se compra data externa, contratar cláusula de uso interno; publicar precios evita
desconfianza en COP.

**Clay** — **verificado**: capa GTM de datos/enriquecimiento y workflows, no CRM; Free/Launch/Growth/
Enterprise; waterfalls, Claygent, tables, data credits y BYO keys; actions, CRM auto-sync desde Growth,
web intent y ad audiences; HTTP API, webhooks e integraciones CRM desde Growth, Clay MCP en todos los
planes; Enterprise SSO/SAML, SCIM, RBAC, IP allowlists, CSA/DPA, SOC 2 Type II, GDPR, CCPA, ISO 27001
e ISO 42001 [CY1]. Precios: Free 500 actions/100 credits; Launch `$167/mes` en cards vs FAQ `$185`
(15k actions/3k credits), Growth `$446` vs FAQ `$495` (40k/6k), Enterprise custom; créditos desde
`$0.05`, actions `<$0.01`, top-ups +30%. **NO VERIFICADO**: WhatsApp y aislamiento tenant.
**Lección**: permitir BYO keys y mostrar coste por acción/enriquecimiento en COP; separar dato de
conversación.

## IV.3 Ecosistema open-source y WhatsApp: fichas compactas

**EspoCRM** — **verificado**, AGPLv3, ~3.612–3.672 estrellas y Release 10.1.4 del 19 de noviembre de
2026; SPA + API REST en PHP, PHP 8.3–8.5 y MySQL 8+/MariaDB 10.6+/PostgreSQL 15+; Leads, Accounts,
Contacts, Opportunities, Cases, email-to-case, KB, portal, workflows y reportes; roles, equipos y usuarios
API; REST `/api/v1`, OpenAPI y webhooks; extensión oficial `espocrm/ext-mcp` para exponer herramientas
por MCP. **NO VERIFICADO**: SLA nativo con objetivos/alertas/escalamiento, integración WhatsApp oficial,
agentes WhatsApp en la extensión MCP y separación nativa de tenants con facturación aislada. Sin fee de
licencia; tarifa en COP **NO VERIFICADA**. **Lección**: buena base de modelo de datos, no capa de
conversación.

**SuiteCRM** — **verificado**, AGPLv3, 5.885 estrellas; v7 derivada de SugarCRM (PHP, MVC modular,
Smarty, MySQL/MariaDB, JSON:API V8 y REST/SOAP V4.1 con OAuth2), v8 Angular + Symfony API-first; Leads,
Accounts, Contacts, Opportunities, Quotes, Invoices, Cases, Bugs, Campaigns, KB, portal y workflow;
roles y Security Groups; self-host gratuito y hosting oficial desde £50/mes con paquetes de £143, £198 y
£308. **NO VERIFICADO**: SLA nativo, notificaciones por webhook, IA, WhatsApp, multi-tenancy nativo y
precio en COP. **Lección**: cobertura amplia, pero aislar la capa conversacional en servicio propio.

**Vtiger CRM** — **verificado**, VPL 1.1 (copyleft por archivo), 259 estrellas y último push el 3 de mayo
de 2026; PHP/MySQL y REST con HTTP Basic + access key; Leads, Accounts, Contacts, Potentials, Products,
HelpDesk, FAQ, Campaigns, Quotes, SalesOrder, Invoice y Currency; la edición cloud documenta SLA Policies
con estados *Time Left*, *Fulfilled*, *Violated* y *Escalated*. **declarado**: cloud desde US$12/30/42
usuario/mes y AI US$50; One Pilot gratis hasta 10 usuarios/3.000 registros. **NO VERIFICADO**: que el
fork open-source tenga los mismos SLA, IA, WhatsApp o multi-tenancy, y precio en COP. **Lección**:
referencia para diseñar políticas SLA, no evidencia de capacidades del fork OSS.

**Odoo Community (CRM + Helpdesk)** — **verificado**, LGPLv3 desde la v9 (AGPLv3 en v8), Python +
PostgreSQL, 56.164 estrellas; en Community hay leads/opportunities, pipeline, actividades, equipos y
reportes; Helpdesk oficial con SLA, Help Center y conversión de tickets a oportunidades es **Enterprise**;
la alternativa documentada por la comunidad es OCA `helpdesk_mgmt` (AGPL-3), `helpdesk_mgmt_sla` en Beta
y `helpdesk_mgmt_crm`; una base por instancia (“database”). **declarado**: One App Free US$0, Standard
desde US$31,10 y Custom desde US$61,00 por usuario/mes. **NO VERIFICADO**: IA, WhatsApp y multi-tenancy
nativo por tenant con facturación y aislamiento, y precio COP. **Lección**: “Community gratis” no equivale
a “todas las funciones gratis”.

**Chatwoot** — **verificado**, MIT salvo `enterprise/` (licencia propia), 40.699 estrellas; Rails/Puma +
Vue, PostgreSQL como único RDBMS, Redis, Sidekiq, SMTP y object storage; objeto `Inbox` polimórfico
(`channel_type`/`channel_id`) con agentes, horarios, autoasignación, reglas y branding; varios inboxes por
canal (marca o número WhatsApp distinto); conversaciones y mensajes normalizados independientes del
transporte; website, email, Facebook, Instagram, WhatsApp Cloud/Twilio, Telegram, LINE, SMS, API y voz;
webhooks por cuenta con `conversation_created`, `conversation_updated`,
`conversation_status_changed`, `message_created`, `message_updated`, `contact_created`,
`contact_updated`, `webwidget_triggered` y `conversation_typing_on/off`, firmados HMAC-SHA256 en
`X-Chatwoot-Signature`; Embedded Signup de Meta, plantillas, CSAT y campañas Cloud; Platform APIs para
accounts/usuarios/roles solo en self-host/managed; con 4 GB se recomiendan hasta ~10.000 conversaciones
/día y con 8 GB hasta ~20.000. **verificado**: el CE self-host **no** incluye RBAC, SLA, Captain AI, voz,
branding ni audit logs; soporte premium US$19/agente/mes y Enterprise US$99; Cloud Hacker US$0 (2 agentes,
500 conversaciones), Startups US$19, Business US$39 y Enterprise US$99. **NO VERIFICADO**: aislamiento de
base por tenant (por defecto comparte PostgreSQL) y precio COP; tarifas Meta se cobran aparte.
**Lección**: es la mejor referencia de bandeja, normalización de canales, webhooks y accounts, pero RBAC,
SLA e IA hay que presupuestarlos o implementarlos.

**Evolution API** — **verificado**, Apache 2.0 con condiciones de conservación de logo/copyright y aviso
de uso, 10.216 estrellas; Node.js 20+, TypeScript 5+, Express, Prisma, PostgreSQL/MySQL y Redis
recomendado; arquitectura multi-provider y event-driven; conexiones por Baileys (dispositivo vinculado de
WhatsApp Web) y por WhatsApp Cloud API oficial; integra Chatwoot, Typebot, Dify, OpenAI, RabbitMQ, Kafka,
SQS, NATS, Pusher, WebSocket y S3/MinIO; webhooks `QRCODE_UPDATED`, `MESSAGES_UPSERT`, `MESSAGES_UPDATE`,
`SEND_MESSAGE` y `CONNECTION_UPDATE`. **NO VERIFICADO**: tickets, KB, SLA o CRM nativo, tarifa COP y la
compatibilidad legal de Baileys en Colombia; las políticas de Meta prohíben herramientas third-party no
autorizadas. **Lección**: adaptador sustituible para desarrollo o puente legacy, nunca WABA oficial ni
promesa de cumplimiento.

**Meta WhatsApp Business API / Cloud API** — **verificado**: desde el 1 de julio de 2025 Meta cobra por
mensaje entregado *business → user* según categoría y mercado; los mensajes *user → business* no tienen
cargo; plantillas marketing, utility y authentication fuera de la CSW; mensajes no-plantilla solo dentro
de la CSW de 24 h, reiniciada por mensaje o llamada del usuario; desde el 1 de octubre de 2026 los
*service messages* y *utility templates* dentro de CSW pasan a ser facturables; webhooks de mensajes,
statuses, llamadas, cambios de cuenta y calidad de plantillas; opt-in obligatorio; On-Premises retirado
definitivamente el 23 de octubre de 2025. BSPs documentan 1.000 service conversations gratis por
número/mes; el Free Entry Point de 72 h está en documentación de Meta, pero su extensión a 7 días solo
aparece en material de WATI y es **NO VERIFICADO** en la fuente principal. **NO VERIFICADO**: precio
Colombia en COP; debe consultarse el `pricing` del Business Manager. **Lección**: el cliente es dueño de su
WABA y del consentimiento; el CRM debe trazar plantilla, categoría, CSW, coste y resultado por mensaje.

**WATI** — **declarado**, BSP propietario: Growth US$59/mes anual (3 usuarios, 10k API calls, sin
webhooks), Pro US$119 (5 usuarios, +US$39/usuario, 200k calls, webhooks limitados) y Business US$279
(5 usuarios, +US$89/usuario, 20M calls, webhooks extensivos y múltiples números); WhatsApp, calling,
Facebook, Instagram, TikTok, webchat y RCS, Astra AI, captura CTWA, catálogo/Shopify y campañas.
Mensajería Meta cobrada aparte; licencia open-source y tarifa COP **NO VERIFICADAS**.

**Manychat** — **declarado**, propietario: anual Free `$0`, Essential `$14`, Pro `$29`, Business `$69` y
Advanced `$139`; WhatsApp desde Business/Advanced; Advanced incluye API, 10 usuarios, permisos por rol,
shared inbox y assignments; primeras 1.000 conversaciones de 24 h gratis. No es CRM de ventas/soporte
completo; SLA, tickets y KB **NO VERIFICADOS**; cobro por contactos activos y conversaciones.

**Tidio** — **declarado**, propietario: Starter desde US$33/mes anual, Growth desde US$63 y Plus desde
US$300 + uso; Lyro AI en chat, email, Messenger, Instagram y WhatsApp, 51 idiomas y handoff; Help Center
como add-on; 1.000 mensajes WhatsApp gratis por número/mes; Plus con multi-proyecto y OpenAPI. Tarifas
no auditadas; excedente cobrado por Tidio.

**Intercom (ya fichado en IV.2)** se incluye aquí solo como proveedor de IA/outcomes: Fin US$0.99 por
outcome, sin cargo si falla o pide humano, con WhatsApp pay-as-you-go.

### IV.3.1 Evolution API frente a WABA oficial

| Dimensión | Evolution API | WABA / Cloud API oficial |
|---|---|---|
| Naturaleza | OSS, capa de conexión multi-provider | Plataforma oficial de Meta |
| Conexión | Baileys/dispositivo vinculado o Cloud API | Cloud API; On-Premises retirado |
| Cumplimiento | Baileys es método no oficial; implicación legal local **NO VERIFICADA** | Opt-in y políticas oficiales |
| Facturación | Sin licencia; infra y operación propias | Cargo por mensaje *business → user* |
| Plantillas/calidad | Depende del proveedor subyacente | Gestionadas por Meta |
| Eventos | `MESSAGES_UPSERT`, `STATUS`, etc. | Mensajes, statuses, llamadas y cuenta |
| Rol recomendado | Adaptador intercambiable | Fuente de verdad para producción multi-tenant |

## IV.4 Taxonomía de un "CRM total"

Para que “ventas, soporte y todas las que existan” sea verificable, se define este inventario de once
dominios. Un CRM total no es la suma de módulos sueltos: es la cobertura de estos dominios con un mismo
`tenant_id`, un mismo modelo de permisos y una misma contabilidad de uso.

| # | Dominio | Qué incluye | Referentes que lo enseñan |
|---|---|---|---|
| 1 | **Tenancy y administración** | alta/suspensión/reactivación/baja de tenants, planes, topes, uso, auditoría | HubSpot, Pipedrive, Chatwoot Platform APIs |
| 2 | **Ventas** | leads, contactos, empresas, oportunidades, pipeline, actividades, cotizaciones, pedidos, facturas | Pipedrive, Salesforce, EspoCRM, SuiteCRM, Vtiger |
| 3 | **Marketing** | campañas, segmentos, secuencias, captura, atribución, formularios | HubSpot, Zoho, Freshsales, Manychat |
| 4 | **Soporte** | tickets, SLA, base de conocimiento, portal, CSAT, escalamiento | Zendesk, Intercom, Freshdesk, Vtiger, Odoo Enterprise |
| 5 | **Bandeja compartida omnicanal** | conversación normalizada, inbox polimórfico, asignación, horarios, multibrand | Chatwoot, Intercom, folk |
| 6 | **Mensajería WhatsApp** | WABA propio por tenant, opt-in, plantillas, CSW, coste por mensaje | Meta WABA, Chatwoot, Odoo, WATI, Tidio |
| 7 | **IA y agentes** | scoring, redacción, resumen, agentes, outcomes, contador de tokens | Agentforce, Breeze, Fin, Freddy, Claygent |
| 8 | **Automatización** | workflows, reglas, secuencias, aprobaciones, enriquecimiento | Salesforce Flow, Zoho, Pipedrive, Attio, Clay |
| 9 | **Integraciones y eventos** | REST/OpenAPI, webhooks HMAC con timestamp, eventos versionados, MCP, SDK | Attio, Close, Pipedrive, EspoCRM, Clay, Chatwoot |
| 10 | **Datos y métricas** | reportes, dashboards, forecasting, eventos de producto, trazabilidad | Salesforce, HubSpot, Attio, Zoho |
| 11 | **Cumplimiento y seguridad** | RBAC por recurso+acción+alcance, aislamiento, consentimiento, retención, DPA, auditoría | HubSpot, Pipedrive, Intercom, Clay, Chatwoot (pagado) |

**Verificado sobre el repo local**: hoy solo existen los cimientos de los dominios 1 y 11 parciales —
`api_tokens` con `tenant_id`, scopes y `last_used_at`, y `audit_log` con `tenant_id`, `actor`, `action`,
`target`, `detail` y `trace_id` — más `health` y `status`. Los dominios 2–10 no tienen tablas, rutas ni
contratos en `main` (`65d142a`). No es una opinión: es el estado medido en la Parte I.

## IV.5 Síntesis arquitectónica para FENLORA

Seis decisiones que los referentes respaldan y que conviene fijar antes de escribir más código:

1. **Separar dominio de transporte.** CRM/back-end con REST, eventos y modelo de datos propio; bandeja
   tipo Chatwoot para conversación; WABA o BSP como transporte sustituible (IV.3.1).
2. **`tenant_id` desde el día 1** en contacts, deals, tickets, inboxes, usuarios, mensajes, eventos y
   `usage`; WABA y número propios por tenant con Embedded Signup; aislar storage/keys y auditar acceso.
   El repo ya tiene `tenant_id` en `api_tokens` y `audit_log`: la convención existe, hay que extenderla.
3. **WABA oficial como fuente de verdad en producción**; Evolution API como adaptador desacoplado para
   desarrollo o migración controlada, nunca como promesa de cumplimiento.
4. **Facturación en COP con cuatro líneas separadas**: plataforma + seat + mensajería Meta + outcomes IA,
   con topes y alertas. Es el patrón combinado de Intercom (outcome), Pipedrive/Close (seat sin peaje) y
   la exigencia propia de transparencia de costes de Meta.
5. **No dar por gratuitos RBAC, SLA ni IA**: Chatwoot CE los separa en planes de pago; hubo que
   presupuestarlos o implementarlos desde el inicio.
6. **API/MCP desde el plan bajo** (Attio, Close, Clay) con topes claros de objetos y eventos; es el
   diferenciador más barato frente a Salesforce/HubSpot y encaja con el contrato Ultra Admin ya escrito.

## IV.6 Inventario adicional de lo que queda NO VERIFICADO

Se añade al inventario de la Parte III.10: precio de Meta en Colombia por categoría/país/moneda;
compatibilidad legal de Baileys/Evolution en Colombia; SLA nativo de EspoCRM y SuiteCRM; multi-tenancy
nativo de EspoCRM, SuiteCRM, Vtiger, Odoo Community y Chatwoot CE; WhatsApp en el core OSS de Vtiger y
Odoo Community; webhooks/MCP de Odoo CRM, HubSpot, Zoho, Zendesk, Apollo y WhatsApp en Freshsales;
precios de Apollo y de Standard/Custom de Odoo; certificaciones y aislamiento de Salesforce, Attio,
folk, Close, Pipedrive (más allá de lo citado), Zendesk y Freshworks; extensión a 7 días de la CSW en
fuentes de Meta; fee exacto de WhatsApp en Zendesk; y cualquier conversión USD/INR/GBP/EUR a COP.

## IV.7 Cierre operativo

Esta Parte IV **no cambia las cuatro decisiones pendientes del dueño** (Parte I §A): las deja en configuración
paramétrica con valor `provisional_no_acordado`. Tampoco publica tarifas Meta en COP: eso exige una
fuente verificada del Business Manager. Lo que sí habilita es pasar del análisis a la implementación:
la Etapa 1 (tenancy + contratos formales) puede construirse sobre la taxonomía de IV.4 sin fijar
nombres, precios ni topes definitivos.

---

_Informe ampliado el 2026-11-27. Parte I medida sobre el repo local (`main`, `65d142a`); Parte II con
fuentes oficiales de siete proyectos; Parte III es síntesis y recomendación; Parte IV incorpora 13
referentes globales y 10 de ecosistema OSS/WhatsApp con fuentes oficiales consultadas el mismo día.
Toda cifra sin fuente citada debe tratarse como NO VERIFICADO._

## Posdata de ejecución (mismo día, después de cerrar el informe)

Las mediciones de la Parte I (34 tests, tres defectos abiertos) describen el estado en que se encontró
el repo. Acto seguido se construyó la **Etapa 1**: `migrations/0001_tenancy.sql`, espejo Drizzle,
`openapi/openapi.yaml`, `src/lib/plans.ts`, `src/lib/rbac.ts`, `src/lib/events.ts`, `src/lib/tenancy.ts`,
las rutas `/api/v1/provision|suspend|resume|deprovision`, `/api/businesses`, `/api/metrics` y
`/api/usage`, y cuatro archivos de test nuevos. Estado **verificado en local**: `npm run typecheck`
limpio, 69 pruebas en verde, `npm run check:secrets` en verde. Los tres defectos quedaron corregidos en
código: `last_used_at` ya se actualiza por `crm_touch_token()`, `check:rls` exige cuatro políticas y
GRANTs, y los dos textos erróneos de `PROMPT-04-CRM.md` se corrigieron.

Sigue **NO VERIFICADO** lo mismo que antes: migración aplicada en Neon, deploy, secretos reales y
tarifas de Meta en COP. Las cuatro decisiones del dueño continúan abiertas y el código las marca
`provisional_no_acordado`.

---

# PARTE V · Investigación 2026: UI, enterprise/holding, nichos y plataforma

**Fecha:** 2026-11-27. **Alcance:** esta Parte se añade al informe acumulativo sin corregir ni
sustituir las Partes I–IV. Cruza cuatro investigaciones realizadas el mismo día —interfaces y sistema
de diseño, requisitos de empresa grande/holding, adaptación por nichos y arquitectura de plataforma—
con el estado del repositorio FENLORA-CMR medido en sesión anterior. Es un informe de redacción:
**no modifica código, no ejecuta build ni tests, no aplica migraciones, no hace commit y no despliega**.

**Convención obligatoria del archivo, reiterada:**

| Etiqueta | Significado operativo en esta Parte |
|---|---|
| **verificado** | Medido en código/archivo del repo o leído literalmente en fuente pública citada con URL. Cuando se aplica a un referente, significa «la fuente lo dice», no «FENLORA lo tiene». |
| **declarado** | Escrito en un documento del parque (`PROMPT-04-CRM.md`, `README.md`, `CONTRATO-CMR-conexion.md` o informes anteriores de este parque) pero no construido ni ejecutado. |
| **NO VERIFICADO** | Sin fuente que lo sostenga, fuente fallida (403/404/CAPTCHA/render JS), o capacidad confirmada como no construida en el código leído. No significa «la función no existe en el mercado». |

Reglas de lectura: (1) toda cifra se transcribe con su moneda y periodicidad originales; **no se
convierten USD, INR, GBP ni EUR a COP**; (2) **no se publican tarifas de Meta en COP** mientras no
exista fuente verificada del Business Manager; (3) lo que aquí se propone para FENLORA se etiqueta
como **propuesta / NO VERIFICADO (diseño propuesto)** although se inspire en un patrón verificado;
(4) una celda con varias etiquetas explicita el subalcance (`verificado` para tenant / `NO VERIFICADO`
para entidad).

**Fuentes matrices de esta Parte**

| Clave | Informe fuente (ruta local) | Contenido aprovechado |
|---|---|---|
| [UI] | `C:\Users\Usuario\AppData\Local\Temp\opencode\ui-crms.md` | 15 productos, 25 patrones, sistema de diseño, 25 anti-patrones, checklist de 40, 20 ideas visuales, URLs oficiales en §22 |
| [ENT] | `C:\Users\Usuario\AppData\Local\Temp\opencode\enterprise-crms.md` | 30 capacidades, matriz frente al repo, 15 decisiones de arquitectura, 20 funcionalidades de holding, 4 oleadas, URLs en §11 |
| [NIC] | `C:\Users\Usuario\AppData\Local\Temp\opencode\nichos-crms.md` | 20 nichos × 8 dimensiones, 12 patrones, contrato de pack, ola 1 de 5, 25 funcionalidades transversales, URLs en §8 |
| [PLAT] | `C:\Users\Usuario\AppData\Local\Temp\opencode\plataforma-crms.md` | 35 capacidades (conteo declarado 3/15/17), 8 capas, envelope, outbox, HMAC, MCP, 30 tareas y 22 riesgos, URLs en §3 |
| [REPO] | Estado local informado y verificado en sesión anterior | Etapa 1, typecheck, 69/69 tests, `check:secrets`, tres defectos corregidos |
| [PARTE-I] | `ANALISIS-CRM-REFERENTES.md` §I.3.A | Cuatro decisiones pendientes del dueño |

---

## V.1 · Síntesis ejecutiva

1. **verificado** — La investigación de UI cubre 15 productos y reduce su experiencia a 25 patrones
   accionables; los patrones mejor documentados son el command palette (`Cmd/Ctrl+K`), el orden
   compartido entre lista y board, la edición inline, los límites de la ficha 360 y las reglas de
   accesibilidad de Garden [UI §§16–21]. Ninguno está construido en FENLORA: su aplicación es
   **propuesta / NO VERIFICADO (diseño propuesto)**.

2. **verificado** — El análisis enterprise enumera 30 capacidades de holding; solo un conjunto
   reducido está respaldado en el repo (RLS por tenant, aprovisionamiento, matriz RBAC definida,
   `audit_log`, migraciones versionadas y catálogo con procedencia). El resto es parcial, declarado
   o **NO VERIFICADO** [ENT §6].

3. **declarado** — El modelo objetivo con `holding`, `entidad_legal`, `unidad_organizacional`,
   sharing rules, FLS, aprobaciones, consolidación y `legal_hold` existe como propuesta
   arquitectónica en [ENT §7], con 15 decisiones de producto todavía sin cerrar [ENT §8]. No hay
   tablas ni migración que lo implementen.

4. **verificado** — El informe de plataforma declara el estado `3 SÍ / 15 PARCIAL / 17 NO` sobre 35
   capacidades [PLAT §(a)]. La auditoría fila por fila de esa misma matriz da 3 SÍ, 17 PARCIAL y
   15 NO; la discrepancia entre el resumen y las filas se registra aquí como **NO VERIFICADO** y no
   se usa para reforzar ninguna capacidad.

5. **verificado** — La base de webhooks mejor documentada es HubSpot: HMAC-SHA256 sobre
   método + URI + body + timestamp, tolerancia de 5 minutos, timeout de 5 s y hasta 10 reintentos
   en 24 h [PLAT §2.2]. Twenty aporta la forma `timestamp:JSON payload` y Attio la primitiva de
   comparación en tiempo constante [PLAT §§2.5, 2.11].

6. **verificado** — El patrón MCP más adecuado para FENLORA es el de Attio: mismos permisos del
   usuario, operaciones auditables y confirmación explícita para escrituras [PLAT §2.5]. No hay
   dependencia, ruta ni tabla `agente_acciones` en el repo: implementarlo es **propuesta**.

7. **declarado / verificado** — Zoho admite literalmente que su CRM es *industry-agnostic* y
   personalizable [NIC Z-DISC]; Salesforce, Microsoft y NetSuite documentan paquetes/modos de
   actualización versionados [NIC §§2.1–2.3]. La regla local `PROMPT-04-CRM.md` §7 (paquetes, no
   código por industria) es **declarado**; el validador de `niche-packs/*.json` es **NO VERIFICADO**.

8. **verificado** — La Etapa 1 quedó construida y medida en local: `migrations/0001_tenancy.sql`,
   espejo Drizzle, `openapi/openapi.yaml`, `src/lib/plans.ts` (valores `provisional_no_acordado`),
   `src/lib/rbac.ts`, `src/lib/events.ts` (14 eventos), `src/lib/tenancy.ts`, las rutas
   `/api/v1/provision`, `/suspend`, `/resume`, `/deprovision`, `/api/businesses`, `/api/metrics` y
   `/api/usage`; `npm run typecheck` limpio, `npm run test -- --reporter=dot` 69/69 en 9 archivos,
   `npm run check:secrets` en verde y `scripts/check-rls.mjs` reforzado. Tres defectos quedaron
   corregidos (`last_used_at`, gate RLS de cuatro políticas/GRANTs y dos textos de
   `PROMPT-04-CRM.md`) [REPO].

9. **NO VERIFICADO** — No se realizó observación directa de Attio, Pipedrive, Linear ni Zendesk en
   esta redacción; por tanto no hay capturas ni estados de interfase medidos en navegador. Las
   descripciones de V.2 proceden de documentación oficial citada, no de inspección visual (V.8).

10. **NO VERIFICADO** — Siguen sin fuente las tarifas de Meta en Colombia, la conformidad legal de
    Baileys/Evolution, la residencia de datos de Neon, la rotación de `TOKEN_PEPPER`, las
    certificaciones de terceros y la conversión de cualquier moneda a COP. Las cuatro decisiones del
    dueño siguen abiertas [PARTE-I]; no hay commit, deploy ni migración aplicada a Neon [REPO].

---

## V.2 · Interfaces y sistema de diseño

### V.2.1 · Veinticinco patrones accionables

Cada fila indica dónde se observó el patrón con su etiqueta de verdad y fuente, cómo se traduciría a
FENLORA (**propuesta / NO VERIFICADO (diseño propuesto)** salvo que se diga lo contrario) y un
criterio de aceptación medible. No se reproduce código de terceros: solo se describen comportamientos
documentados y decisiones de diseño propias.

| # / grupo | Patrón | Dónde se observa (etiqueta y fuente) | Aplicación en FENLORA (propuesta) | Criterio de aceptación |
|---|---|---|---|---|
| 1 · Navegación | Navegación por objeto, no solo por módulo | HubSpot board y Salesforce **declarado** [U9][U2] | Contactos, empresas, negocios y tareas como destinos de primer nivel | Cada objeto principal se alcanza en un clic desde la barra global |
| 2 · Navegación | Destinos fijados con tope | Pipedrive **verificado**: hasta 10 iconos [U14] | Fijar hasta 10 destinos, siempre con etiqueta textual | El undécimo destino se rechaza o sustituye explícitamente |
| 3 · Navegación | Vista contextual con pestañas de comunicación | Pipedrive **verificado**: notas, actividades, WhatsApp y emails [U16] | Ficha de lead con pestañas de notas, actividad, mensajes y emails | Abrir la ficha desde la lista conserva pestaña activa y filtro de origen |
| 4 · Navegación | Posición del registro dentro de la vista | Attio **verificado**: «1 of 500 in Entire Pipeline» [U27] | Mostrar «registro 12 de 84 en esta vista» con anterior/siguiente | La posición coincide con el orden canónico de la vista |
| 5 · Densidad | Lista densa con filtros persistentes | Pipedrive y Close **verificado** [U15][U56] | Lista por defecto con filtros visibles y columnas configurables | Recargar la página conserva filtros y columnas del perfil |
| 6 · Densidad | Densidad conmutable | Attio **verificado** tema/vistas [U21]; Linear **verificado** [U28][U29] | Modos `compacto` y `cómodo` por vista, no global | Cambiar densidad no altera datos ni orden |
| 7 · Densidad | Tarjeta sin descripción larga | Linear **verificado**: no muestra descripciones [U28] | Título, estado, responsable, fecha y siguiente acción | Ninguna tarjeta muestra párrafos en la vista board |
| 8 · Densidad | Congelación de columna y control de celdas largas | Notion **verificado** freeze column [U57]; Airtable **verificado** wrap [U59] | Identidad congelada y `wrap/cortar` por columna | Al desplazarse horizontalmente, la columna de identidad sigue visible |
| 9 · Edición | Edición inline al hover con deshacer | HubSpot **verificado** [U9] | Editar campo desde la lista sin abrir ficha, con `deshacer` | Toda edición inline genera un evento de auditoría y es reversible |
| 10 · Edición | Selección múltiple con modificador y checkbox | HubSpot y folk **verificado** [U9][U53] | `Cmd/Ctrl`, `Shift` y checkbox como tres caminos equivalentes | Acción en lote funciona con teclado sin ratón |
| 11 · Edición | Quick actions en tarjeta | HubSpot **verificado** [U9] | Llamar, email, tarea y cambiar etapa desde la tarjeta | Una sola acción primaria por tarjeta; el resto en menú |
| 12 · Edición | Mostrar u ocultar propiedades vacías | HubSpot **verificado** [U11] | Opción por vista; por defecto tarjeta limpia | Activar la opción muestra el campo vacío con guion, nunca `0` |
| 13 · Comandos | Command palette global `Cmd/Ctrl+K` | Close y folk **verificado** [U55][U53]; Attio **verificado** [U22] | Búsqueda, navegación y acciones agrupadas por tipo | Los resultados se navegan con `↑↓` y se abren con `Enter` |
| 14 · Comandos | Overlay de atajos con `?` | Close **verificado** [U55] | Lista buscable de atajos por contexto | `?` abre el overlay desde cualquier vista y `Esc` lo cierra |
| 15 · Comandos | Atajos desactivables | Pipedrive **verificado** [U14] | Preferencia por usuario; nunca obligatorios | Con atajos desactivados, todas las acciones siguen siendo clicables |
| 16 · Comandos | DnD accesible por teclado | Zendesk Garden **verificado**: `Space`, flechas, `Esc` [U40] | Reordenar filas con teclado y anunciar destino | Sin ratón se puede mover una fila y cancelar con `Esc` |
| 17 · Vistas | Orden compartido entre lista y board | Linear **verificado** [U28] | Un único orden canónico persistido por vista | Reordenar en board cambia el mismo orden en lista |
| 18 · Vistas | Board por etapa y por riesgo | HubSpot **verificado** [U9]; Freshsales **verificado** por predicción [U35] | Board por etapa y vista opcional de riesgo/tendencia | Las columnas de riesgo muestran etiqueta e icono, no solo color |
| 19 · Vistas | Vistas personal, compartida y bloqueada | Airtable **verificado** [U59]; monday **verificado** [U31]; Notion **verificado** [U57] | Tres niveles de propiedad con icono de propiedad en la sidebar | Un usuario sin permiso no puede editar una vista bloqueada |
| 20 · Vistas | Filtros con espaciado y focus order | Zendesk Garden **verificado**: 20 px bajo header, 12 px hasta resultados, `Esc` al trigger [U42] | Barra de filtros con esas separaciones y retorno de foco | `Esc` devuelve el foco al chip que abrió el filtro |
| 21 · IA | Resumen AI dinámico con límites de datos sensibles | HubSpot **verificado**: resumen generado, dinámico, no editable; Sensitive Data restringe llamadas y emails [U10] | Resumen etiquetado, con fecha y exclusiones por permiso | El resumen indica «generado por IA, actualizado hace X» y omite campos sensibles |
| 22 · IA | Límites del resumen y procedencia | Freshsales **verificado**: 3 highlight cards o 6 campos por columna [U36] | Tope de 3 highlights / 6 campos por columna en la ficha | La ficha no muestra más de ese tope sin acción explícita del usuario |
| 23 · Estados | Errores con causa y acción correctiva | Intercom **verificado** [U48]; Zendesk **verificado** [U41] | Mensaje con qué pasó, por qué y qué hacer | Ningún error de vista dice solo «Error 400» |
| 24 · Estados | Validación al submit sin borrar datos; feedback temporizado | Zendesk **verificado**: conserva datos inválidos, notifications ≥5 s, alertas persistentes [U41] | Formularios conservan lo escrito; confirmaciones ≥5 s | Tras un submit fallido, los valores inválidos siguen presentes |
| 25 · Accesibilidad | Color accesible separado, 12 shades y contraste explícito | SLDS **verificado** [U1]; Zendesk **verificado** [U43][U44] | `brand-accessible` separado de marca; 4.5:1 texto, 3:1 gráficos; shade 700 en light y 600 en dark | Auditoría automática rechaza un tema con contraste inferior |

**Fuentes UI citadas (URLs oficiales del informe [UI] §22):** [U1]
https://www.lightningdesignsystem.com/design-tokens · [U2]
https://help.salesforce.com/s/articleView?id=platform.layouts_in_lex.htm&language=en_US&type=5 ·
[U9] https://knowledge.hubspot.com/records/manage-records-in-board-view · [U10]
https://knowledge.hubspot.com/records/summarize-records · [U11]
https://knowledge.hubspot.com/object-settings/select-properties-to-show-on-records-in-board-view ·
[U14] https://support.pipedrive.com/en/article/pipedrive-settings · [U15]
https://support.pipedrive.com/en/article/list-view · [U16]
https://support.pipedrive.com/en/article/leads-contextual-view · [U21]
https://attio.com/help/reference/account-settings/personalize-attios-appearance · [U22]
https://attio.com/help/reference/attio-101/attios-data-model/understanding-records · [U27]
https://attio.com/help/reference/managing-your-data/records/create-and-view-records · [U28]
https://linear.app/docs/board-layout · [U29] https://linear.app/blog/how-we-redesigned-the-linear-ui ·
[U31] https://support.monday.com/hc/en-us/articles/360001267945-The-board-views · [U35]
https://support.freshsales.io/support/solutions/articles/50000003909-what-is-the-freddy-ai-view-how-to-gain-insights-from-this-view- ·
[U36] https://support.freshsales.io/support/solutions/articles/50000003940-how-to-get-a-360-view-of-your-customer- ·
[U40] https://garden.zendesk.com/patterns/drag-and-drop/ · [U41]
https://garden.zendesk.com/patterns/errors/ · [U42]
https://garden.zendesk.com/patterns/filters/ · [U43] https://garden.zendesk.com/components/palette ·
[U44] https://garden.zendesk.com/design/color · [U48]
https://www.intercom.com/help/en/articles/6588834-organize-your-inbox-with-custom-views-and-folders ·
[U53] https://help.folk.app/en/articles/5007580-what-are-folk-shortcuts · [U55]
https://help.close.com/best-practices/keyboard-shortcuts · [U56]
https://help.close.com/docs/search-and-smart-views · [U57]
https://www.notion.com/help/views-filters-and-sorts · [U59]
https://support.airtable.com/articles/9686375912-getting-started-with-airtable-kanban-views.

### V.2.2 · Veinte ideas visuales concretas para FENLORA

Todas son **propuesta / NO VERIFICADO (diseño propuesto)**; entre paréntesis se indica la base
documentada o, si no existe, que son decisión propia. Ninguna implica que hoy esté construida.

1. **Mapa de calor de atención** sobre el pipeline con intensidad *y* patrón, no solo color (Freshsales **verificado** [U35], extensión propia).
2. **Línea de tiempo tipo «pulso»** con actor, canal y fecha al pasar el cursor (Attio **verificado** [U27], Zendesk **verificado** [U38]).
3. **Resumen en tres tarjetas**: salud, siguiente acción y riesgo (Freshsales **verificado** [U36]).
4. **Peek con contexto de vista**: «registro 12 de 84» y flechas anterior/siguiente (Attio **verificado** [U27], Notion peek **verificado** [U57]).
5. **Botón «Explicar este dato»** con procedencia, fecha y confianza (HubSpot IA **verificado** [U10]; Clay **declarado** [UI §11]).
6. **Conmutador de densidad visual** compacto/cómodo con iconos de filas (Linear/Attio **verificado** [U28][U21]).
7. **Command palette con prefijos** `>`, `#`, `@`, `?` (Close/folk **verificado** [U55][U53], Notion slash **verificado** [U58]).
8. **Filtros con chips deshacibles** y `Esc` al trigger (Zendesk **verificado** [U42]).
9. **Tarjetas con «siguiente acción» integrada** como micro-acción primaria (HubSpot quick actions **verificado** [U9]).
10. **Indicador de riesgo de doble canal**: color + icono + texto para `At Risk`, `Gone Cold`, `Trending` (Freshsales **verificado** [U35]).
11. **Vista «Hoy» como board temporal**: vencido, hoy, próximo, sin fecha (Notion Calendar/Timeline **verificado** [U57]).
12. **Sidebar con vistas fijadas e icono de propiedad**: bloqueo, nube compartida o usuario (Airtable **verificado** [U59]).
13. **Campo de arrastre con fantasma accesible**: borde de 2 px en el destino y anuncio para lector de pantalla (Zendesk **verificado** [U40]).
14. **Resumen AI con badge de frescura**: «generado hace 12 min» y botón «Actualizar» (HubSpot **verificado** [U10]).
15. **Congelación visual suave**: sombra sutil en la columna de identidad (Notion **verificado** [U57]).
16. **Modo «reunión» en ficha 360**: solo lectura, datos clave, notas rápidas y acciones (Freshsales **verificado** [U36]).
17. **Estados vacíos con diagnóstico**: filtros activos, motivo probable y «Limpiar filtros» (decisión propia; **NO VERIFICADO** como práctica oficial citada).
18. **Auditoría visual de cambios**: punto discreto por campo que abre el historial de edición (Attio **verificado** en ciertos planes [UI §4.2]).
19. **Predicción con rango, no promesa**: «Rango alto · basado en actividad reciente» en lugar de un porcentaje falso (Freshsales **verificado** [U35], cautela propia).
20. **Panel de «salud de datos»**: campos incompletos, duplicados y registros sin actividad (Zoho validation rules **verificado** [UI §7]; Clay auto-dedupe **declarado** [UI §11]).

[U38] https://support.zendesk.com/hc/en-us/articles/4408844108826-Using-ticket-tabs-to-manage-conversations ·
[U58] https://www.notion.com/help/keyboard-shortcuts.

### V.2.3 · Anti-patrones a evitar

Los 25 siguientes se conservan de [UI §18] con su etiqueta. Los que no tienen fuente externa se
marcan como decisión propia **NO VERIFICADA**.

1. Distinto significado de «ordenar» sin etiqueta (HubSpot **verificado** [U9]).
2. Personalización local que parece global: orden guardado solo en `localStorage` (Intercom **verificado** [U48]).
3. Errores sin acción correctiva (decisión propia frente a Intercom **verificado**).
4. Tablas con celdas interminables sin control de longitud (Airtable wrap **verificado** [U59]).
5. Kanban sin una sola base de agrupación clara (Airtable **verificado** [U59]).
6. Cien vistas por board sin búsqueda ni pines (monday **verificado** [U31]).
7. Resumen AI sin procedencia (HubSpot **verificado** [U10]).
8. Resumen AI sin límites de datos sensibles (HubSpot Sensitive Data **verificado** [U10]).
9. Tarjetas con descripciones largas (Linear **verificado** [U28]).
10. Predicciones sin explicación ni fecha (Freshsales **verificado** [U35]).
11. DnD solo con ratón (Zendesk **verificado** [U40]).
12. Color como único código de estado (Zendesk dots **verificado** [U38]).
13. Validación que borra lo escrito (Zendesk **verificado** [U41]).
14. Notificaciones que desaparecen demasiado rápido (Zendesk ≥5 s **verificado** [U41]).
15. Atajos obligatorios (Pipedrive **verificado** [U14]).
16. Atajos que colisionan con guardar: `Ctrl/⌘+S` para colapsar sidebar (Close **verificado** [U55]).
17. Command palette sin agrupación por tipo (Attio/Close/folk **verificado**).
18. Más de tres highlights principales en la ficha (Freshsales **verificado** [U36]).
19. Estado vacío que solo dice «No hay resultados» (propia; **NO VERIFICADO**).
20. Onboarding que bloquea el trabajo (propia; **NO VERIFICADO**).
21. Modo oscuro con colores de marca sin adaptar (Zendesk shade 600/700 **verificado** [U44]).
22. Acciones críticas solo al hover (HubSpot edición al hover **verificado** [U9]).
23. Múltiples vistas con órdenes contradictorios (Linear **verificado** [U28]).
24. Workarounds visibles para el usuario, como copiar un valor calculado a `single select` (Airtable **verificado** [U59]).
25. Documentación incompleta de limitaciones móviles (monday transparencia **verificado** [U32]).

[U32] https://support.monday.com/hc/en-us/articles/360015740220-Mobile-app-Board-views.

### V.2.4 · Checklist de aceptación de UI (40 ítems)

Marca cada ítem antes de dar por terminada una superficie. La etiqueta califica la **evidencia del
patrón**, no la existencia de la superficie en FENLORA; esta última sigue siendo **NO VERIFICADA**
hasta que se construya y se mida.

**Navegación y estructura**

- [ ] 1. ¿Existe navegación global con búsqueda y command palette? (**verificado** en Attio/Close/folk [U22][U55][U53])
- [ ] 2. ¿Los cuatro objetos principales se alcanzan en un clic? (propia; **NO VERIFICADO**)
- [ ] 3. ¿Hay tope de destinos fijados? (Pipedrive 10 **verificado** [U14])
- [ ] 4. ¿Volver desde la ficha conserva filtros, orden y posición? (propia; **NO VERIFICADO**)
- [ ] 5. ¿La navegación móvil prioriza tareas en vez de replicar la lateral? (propia; **NO VERIFICADO**)

**Vistas**

- [ ] 6. ¿Existe vista lista por defecto? (Pipedrive/Close **verificado** [U15][U56])
- [ ] 7. ¿Existe vista board por etapas? (HubSpot/Linear/Attio **verificado** [U9][U28][U25])
- [ ] 8. ¿Lista y board comparten orden? (Linear **verificado** [U28])
- [ ] 9. ¿Las tarjetas evitan descripciones largas? (Linear **verificado** [U28])
- [ ] 10. ¿Los filtros son persistentes y visibles? (Zendesk **verificado** [U42])
- [ ] 11. ¿Se pueden guardar filtros «para todos»? (Notion **verificado** [U57])
- [ ] 12. ¿Se pueden guardar filtros «solo para mí»? (HubSpot **verificado** [U9])
- [ ] 13. ¿Hay vistas bloqueadas para procesos auditados? (Airtable **verificado** [U59])
- [ ] 14. ¿Se documentan las limitaciones de agrupación? (Airtable **verificado** [U59])
- [ ] 15. ¿El board móvil tiene alternativa clara? (monday **verificado** [U32])

**Ficha 360**

- [ ] 16. ¿La cabecera muestra estado, responsable y siguiente acción? (propia; **NO VERIFICADO**)
- [ ] 17. ¿El resumen respeta 3 highlights o 6 campos por columna? (Freshsales **verificado** [U36])
- [ ] 18. ¿Las comunicaciones están integradas en la ficha? (Pipedrive **verificado** [U16])
- [ ] 19. ¿La actividad tiene línea temporal con actor y fecha? (propia; **NO VERIFICADO**)
- [ ] 20. ¿Se muestra la posición del registro en la vista? (Attio **verificado** [U27])
- [ ] 21. ¿Se puede navegar anterior/siguiente desde la ficha? (Attio contexto **verificado** [U27]; navegación propuesta)
- [ ] 22. ¿El resumen AI indica origen y fecha? (HubSpot dinamismo **verificado** [U10]; etiquetado propuesto)
- [ ] 23. ¿Los datos sensibles quedan fuera de resúmenes automáticos? (HubSpot **verificado** [U10])
- [ ] 24. ¿Archivos y notas tienen pestaña propia? (Attio/Freshsales **verificado** [U27][U36])
- [ ] 25. ¿Los permisos se reflejan en la ficha? (Zoho seguridad **verificado**; detalle **NO VERIFICADO**)

**Comandos y teclado**

- [ ] 26. ¿`Cmd/Ctrl+K` abre el palette? (Attio/Close/folk **verificado** [U22][U55][U53])
- [ ] 27. ¿`?` muestra los atajos? (Close **verificado** [U55])
- [ ] 28. ¿`↑↓` navega y `Enter` abre resultados? (folk **verificado** [U53])
- [ ] 29. ¿La selección múltiple funciona con `Shift` y `Cmd/Ctrl`? (folk/HubSpot **verificado** [U53][U9])
- [ ] 30. ¿El DnD funciona con `Space`, flechas y `Esc`? (Zendesk **verificado** [U40])
- [ ] 31. ¿Los atajos se pueden desactivar? (Pipedrive **verificado** [U14])
- [ ] 32. ¿Ningún atajo colisiona con guardar? (recomendación frente a Close **verificado** [U55])

**Visual, errores y accesibilidad**

- [ ] 33. ¿Existe escala de espaciado documentada? (SLDS **verificado** [U1])
- [ ] 34. ¿Existe escala de 12 shades por hue? (Zendesk **verificado** [U44])
- [ ] 35. ¿Hay color accesible separado de la marca? (SLDS **verificado** [U1])
- [ ] 36. ¿Texto 4.5:1 y gráficos 3:1? (Zendesk **verificado** [U44])
- [ ] 37. ¿Los errores explican causa y acción? (Intercom **verificado** [U48])
- [ ] 38. ¿La validación conserva datos inválidos? (Zendesk **verificado** [U41])
- [ ] 39. ¿Las notificaciones permanecen al menos 5 segundos? (Zendesk **verificado** [U41])
- [ ] 40. ¿`Esc` cierra y devuelve el foco al trigger? (Zendesk **verificado** [U42])

[U25] https://attio.com/help/reference/managing-your-data/views/create-and-manage-kanban-views.

---

## V.3 · Empresa grande, holdings y multi-entidad

La matriz siguiente reproduce las 30 capacidades de [ENT §6], con la columna de estado de FENLORA
reduce a `verificado / parcial / no`. `parcial` incluye los casos «verificado para tenant / NO
VERIFICADO para entidad». La prioridad es **propuesta** de esta Parte: P0 bloquea operar un holding,
P1 gobernanza y cumplimiento, P2 escalado y trazabilidad.

| Capacidad | Referente y etiqueta | Estado FENLORA | Brecha concreta | Propuesta accionable | P |
|---|---|---|---|---|---|
| 1. Jerarquía holding → filial → sede → unidad | Microsoft [MS-2][MS-3] **verificado**; Salesforce [SF-4] **verificado** | no | `tenants` y `empresas` sin `parent_id`, `tipo` ni vigencias; sin roll-up | Tablas `holding`, `entidad_legal`, `sede`, `unidad` con intervalos `[desde,hasta)` | P0 |
| 2. Multi-entidad con entidad activa por sesión | Odoo [OD-4] **verificado**; Microsoft [MS-2] **verificado** | no | La sesión fija `app.tenant_id`; no hay `entity_id` | Selector de entidad propagado por token y request | P0 |
| 3. Aislamiento RLS por tenant | Patrón propio **verificado** en `0001_tenancy.sql` | verificado | Ninguna dentro del alcance tenant | Mantener el patrón `nullif(current_setting(...))::uuid` y el gate A=1/B=0 | P0 |
| 4. Aislamiento entre entidades del mismo holding | Odoo [OD-4] **verificado** | no | Tablas operativas solo con `tenant_id` | Añadir `entidad_legal_id` y ampliar RLS con fail-closed | P0 |
| 5. Multi-tenancy y aprovisionamiento | Repo **verificado** en `0001_tenancy.sql` | verificado | Ninguna en el alcance verificado | Conservar `crm_provision_tenant` idempotente y baja lógica | P0 |
| 6. Consolidación entre tenants del mismo holding | Odoo [OD-5] **verificado** | no | `crm_platform_businesses()` agrega tenants sin noción de grupo | `holding_id` + reporte por grupo con eliminateos explícitos | P2 |
| 7. RBAC por recurso, acción y alcance | Microsoft [MS-3] **verificado** | verificado | Matriz definida; enforcement no verificado en los manejadores | Llamar `puede()` como capa transversal antes de cada write | P0 |
| 8. Roles jerárquicos con herencia por unidad | Microsoft [MS-3][MS-4], Salesforce [SF-3] **verificado** | no | Cinco roles planos; `team` no resuelve a unidad | `membership` con `unidad_id` y acceso efectivo calculado | P0 |
| 9. Reglas de compartición condicionales | Salesforce [SF-3][SF-4] **verificado** | no | Sin tabla de sharing rules ni recálculo | `sharing_rule` con `condicion_jsonb` y auditoría de recálculo | P1 |
| 10. Seguridad a nivel de campo (FLS) | Salesforce [SF-3], Microsoft [MS-5] **verificado**; Zoho [ZO-1] **declarado** | no | GRANT son de tabla; no hay política por columna | `politica_campo` por rol, entidad y objeto | P1 |
| 11. Territorios y modelos versionados | Salesforce [SF-1] **verificado**; Zoho [ZO-1] **declarado** | no | Sin `territorio`, modelo activo ni asignación | `territorio_modelo` con un único modelo `active` | P1 |
| 12. Asignación automática de leads y negocios | Salesforce [SF-1], Zoho [ZO-1] **verificado/declarado** | no | `negocios` sin `owner_id`, `equipo_id` ni enrutamiento | Dueño, unidad y territorio obligatorios en oportunidad | P0 |
| 13. Aprobaciones multinivel | HubSpot [HS-6] **verificado**; Zoho [ZO-1] **declarado** | no | `cotizaciones.estado` es texto libre | `aprobacion_flujo/instancia/paso` con orden determinista | P1 |
| 14. Aprobaciones condicionales por monto, entidad y moneda | HubSpot [HS-6] **verificado** | no | Sin umbrales; `moneda` default COP; sin tasa por fecha | Umbral con `tipo_cambio_id` y `fuente_estado` verificada | P1 |
| 15. Numeración fiscal por entidad y periodo | Microsoft [MS-2] **verificado** | parcial | `unique(tenant_id, numero)` sí existe (**verificado**); falta serie por entidad | `secuencia_numeracion` con incremento atómico | P0 |
| 16. Impuestos y régimen fiscal por entidad | Microsoft [MS-2] **verificado/declarado**; Zoho [ZO-2] **declarado** | no | Sin impuesto, NIT por entidad ni vigencia fiscal | `impuesto_entidad` con vigencia y NIT por entidad | P1 |
| 17. Multi-moneda con tasa por fecha y fuente | Zoho [ZO-2] **verificado** | no | `moneda` default COP en negocios y cotizaciones | `tipo_cambio` con `fuente`, `fuente_estado` y sin conversión inventada | P1 |
| 18. Consolidación intercompañía con eliminaciones | Odoo [OD-5] **verificado** | no | Sin mapeo de cuentas ni operaciones entre entidades | `consolidacion_mapeo` + `eliminacion_intercompania` | P2 |
| 19. Reportes multi-entidad | HubSpot [HS-3] **verificado** (5 cuentas/reporte); Odoo [OD-3] **verificado** | no | `/api/metrics` y `/api/businesses` son globales, sin eje entidad | Dimensión `entidad_legal_id` en métricas con `null + reason` | P1 |
| 20. Persona y cuenta maestras con MDM | Microsoft [MS-1] **declarado** | no | `contactos`/`empresas` son de tenant; sin golden record | `persona_maestra` + `persona_entidad`, fusión reversible | P2 |
| 21. Auditoría inmutable de eventos | Salesforce [SF-6] **declarado**; Odoo [OD-6] **verificado** | verificado | `audit_log` con GRANT que prohíbe UPDATE/DELETE; sin cadena de hash | Añadir `prev_hash`/`hash` y exportación firmada | P1 |
| 22. Historial de campo con retención larga | Salesforce [SF-6] **declarado** | no | `audit_log` guarda eventos, no antes/después por campo | `field_audit` append-only con retención por entidad | P1 |
| 23. eDiscovery y legal hold | Sin fuente verificada | no | Sin congelación de supresión ni exportación de descubrimiento | `legal_hold` que bloquea retención; conformidad solo con dictamen | P1 |
| 24. Retención configurable por entidad y jurisdicción | Salesforce [SF-6], HubSpot [HS-7] **declarado** | no | Hay baja lógica, sin política de retención | `politica_retencion` por entidad, objeto y jurisdicción | P1 |
| 25. Residencia de datos por país | HubSpot [HS-5] **verificado** | no | Repo no declara región de la base | Declarar región de Neon y Worker; sin fuente → **NO VERIFICADO** | P1 |
| 26. Entornos dev/QA/producción | Odoo [OD-7], Microsoft [MS-7], HubSpot [HS-8] **verificado** | no | Sin stage verificada en archivos leídos | Tres entornos con gate de RLS y aprobación de release | P2 |
| 27. ALM y change management | Microsoft [MS-8] **verificado**; Salesforce [SF-5] **declarado** | parcial | Migraciones versionadas y `db:migrate` sí (**verificado**); sin aprobación de despliegue | `release`/`change_set` con aprobante y versión | P2 |
| 28. Topes y catálogo publicados por plan | Odoo [OD-7], Salesforce [SF-5] **verificado** | verificado | `plan_catalog` con `provisional_no_acordado`; no es lista pública | Publicar catálogo solo tras decisión del dueño | P0 |
| 29. Migración e importación masiva | Salesforce [SF-2] **verificado**; repo [ENT §6] **declarado** | no | `PROMPT-04-CRM.md` etapa 2 declara 50.000 contactos y fusión reversible; en código solo `external_ref` | Importación por jobs, dedupe y fusión reversible con historial | P2 |
| 30. Integración ERP bidireccional con replay | Microsoft [MS-1] **declarado** | parcial | `eventos_outbox` con `dedupe_key` y `trace_id` sí (**verificado**); sin conector ni catch-up | Relay + replay + sincronización inversa sobre el outbox | P1 |

Nota de precisión en la fila 28: el valor literal persistido es `provisional_no_acordado`
(**verificado** en `migrations/0001_tenancy.sql` y `src/lib/plans.ts`); no puede presentarse como
catálogo acordado ni como precio público.

### V.3.1 · Decisiones abiertas del dueño como bloqueos explícitos

Estas cuatro decisiones no son tareas técnicas: son preconditiones de producto. Se trasladan de
[PARTE-I §I.3.A] sin resolve y se mantienen en configuración paramétrica con valor
`provisional_no_acordado` (**verificado** en código).

| Bloqueo | Fuente y etiqueta | Qué impide | Decisión requerida | Estado |
|---|---|---|---|---|
| Catálogo comercial: niveles y nombres, funciones por plan, topes y precio del exceso | `CONTRATO-CMR-conexion.md` §8 y `PROMPT-04-CRM.md` §4.3, **declarado** | Publicar planes, cobrar exceso y fijar `plan_catalog` como catálogo real | Confirmar nombres, composición y topes;-verbalizar el precio del exceso | Abierta |
| Meta: ¿el portafolio existente está verificado a nombre de Fenlora? | `CONTRATO-CMR-conexion.md` §5.2, **declarado** | Saber si `conectividad:real` es cuestión de semanas o meses; imposible fijar tarifas en COP | Verificar titularidad y estado del Business Manager con fuente oficial | Abierta / **NO VERIFICADA** |
| Wompi: negocios sin merchant propio | `CONTRATO-CMR-conexion.md` §§5.4 y 13, **declarado** | Elegir entre salidas a/b/c de `cobro_en_crm` desde el día uno | Definir la salida aplicable y su responsable contable | Abierta |
| Infraestructura: Neon, rol `crm_app`, DNS, 4 secrets de GitHub y 2 `wrangler secret put` | `PROMPT-04-CRM.md` §14, **declarado** | Deploy probado y migración aplicada; hoy el pipeline queda rojo en migraciones con secrets vacíos | Aprovisionar base, DNS y secretos; autorizar su rotación | Abierta / **NO VERIFICADA** |

Además, [ENT §8] enumera 15 decisiones de arquitectura destino (`holding` como raíz, tenant por
holding, `entidad_legal_id` en tablas operativas, sharing rules y FLS encima de RBAC, dueño/unidad
obligatorios, multi-moneda con fuente, numeración atómica, aprobaciones, consolidación con
eliminaciones, hash encadenado, `legal_hold`, tres entornos, región declarada, MDM y outbox con
replay). Todas están **declarado**; no se han aplicado y no se presupone su aprobación.

**Fuentes enterprise citadas (URLs del informe [ENT] §11):** [MS-2]
https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/fin-ops/organization-administration/tasks/create-legal-entity ·
[MS-3] https://learn.microsoft.com/en-us/power-platform/admin/security-roles-privileges · [MS-5]
https://learn.microsoft.com/en-us/power-platform/admin/field-level-security · [MS-7]
https://learn.microsoft.com/en-us/power-platform/admin/create-environment · [MS-8]
https://learn.microsoft.com/en-us/power-platform/alm/solution-concepts-alm · [SF-1]
https://resources.docs.salesforce.com/latest/latest/en-us/sfdc/pdf/salesforce_implementing_territory_mgmt2_guide.pdf ·
[SF-2] https://resources.docs.salesforce.com/latest/latest/en-us/sfdc/pdf/salesforce_app_limits_cheatsheet.pdf ·
[SF-3] https://resources.docs.salesforce.com/latest/latest/en-us/sfdc/pdf/salesforce_record_access_under_the_hood.pdf ·
[SF-4] https://resources.docs.salesforce.com/latest/latest/en-us/sfdc/pdf/draes.pdf · [SF-6]
https://www.salesforce.com/platform/shield/ · [OD-3]
https://www.odoo.com/documentation/18.0/applications/general/companies/multi_company.html · [OD-4]
https://www.odoo.com/documentation/18.0/developer/howtos/company.html · [OD-5]
https://www.odoo.com/documentation/18.0/applications/finance/accounting/get_started/consolidation.html ·
[OD-6] https://www.odoo.com/documentation/18.0/applications/finance/accounting/reporting/data_inalterability.html ·
[OD-7] https://www.odoo.com/pricing-plan · [ZO-1] https://www.zoho.com/crm/pricing.html · [ZO-2]
https://www.zoho.com/books/pricing.html · [HS-3]
https://knowledge.hubspot.com/account-management/create-multi-account-reports · [HS-5]
https://knowledge.hubspot.com/account-security/hubspot-cloud-infrastructure-and-data-hosting-frequently-asked-questions ·
[HS-6] https://knowledge.hubspot.com/account-management/overview-of-approvals-in-hubspot · [HS-7]
https://knowledge.hubspot.com/account-management/view-and-export-account-activity-history · [HS-8]
https://knowledge.hubspot.com/account-management/deploy-sandbox-changes-to-production · [PD-1]
https://www.pipedrive.com/en/pricing.

---

## V.4 · Nichos y packs

### V.4.1 · Regla clave

**Metadata versionada, no código por industria.** El límite duro es `PROMPT-04-CRM.md` §7
(**declarado**, verificado como documento local): el pack cambia vocabulario, campos, plantillas,
módulos, ayudas, reglas, onboarding y seeds, y **nunca** tablas, permisos ni contrato de integración.
La aplicación de esa regla en un validador de CI es **NO VERIFICADO (diseño propuesto)** [NIC §5].

### V.4.2 · Resumen de los 20 nichos

`†` = entidad, etapa o KPI propuesto para FENLORA, **NO VERIFICADO (diseño propuesto)**; `✓` = literal
en documentación técnica oficial; `‡` = declarado en fuente comercial oficial. Las celdas resumen la
matriz de 8 dimensiones de [NIC §3]; la tabla completa con URLs está en el informe fuente.

| # | Nicho | Entidades/etapas representativas | Evidencia del referente |
|---:|---|---|---|
| 1 | Bienes raíces residenciales | `Propiedad/Listing`, `Visita`, `Oferta`, `Promesa` † | Zoho portales/visitas **declarado** [Z-RE][Z-RE2]; Vtiger **declarado** [VT-RE] |
| 2 | Seguros | Póliza, Cobertura, Endoso, Siniestro † | Zoho renovaciones/claims/SLA **verificado** [Z-INS] ✓ |
| 3 | Educación | `Academic Term`, `Course Offering`, `Attendance` ✓ | Salesforce EDA ✓ [SF-EDA]; Microsoft Education ✓ [MS-EDU] |
| 4 | Salud y clínicas | `ClinicalEncounter`, `CarePlanTemplateGoal` ✓ | Salesforce Health Cloud/FHIR R4 ✓ [SF-HC]; conformidad de FENLORA **NO VERIFICADA** |
| 5 | Manufactura | `SalesAgreement`, `AccountProductForecast` ✓; BOM/WIP ✓ | Salesforce [SF-MFG][SF-MFG2] ✓; NetSuite [NS-MFG] ✓ |
| 6 | Distribución y mayorista | `FulfillmentOrder`, crédito, ruta † | Salesforce Order Management ✓ [SF-OM]; Microsoft shipments/loads ✓ [MS-SCM] |
| 7 | Servicios profesionales | Caso/expediente, proyecto, tiempo † | Microsoft Field Service ✓ [MS-FS]; Zoho legal caseflow ✓ [Z-LEGAL] |
| 8 | Retail / POS y ecommerce | `Order`, `Cart`, `Line item` ✓ | HubSpot Shopify [HS-SHOP] ✓; Odoo POS/eCommerce ✓ [OD-POS][OD-ECOM] |
| 9 | Hostelería y turismo | Huésped, Reserva, Loyalty †; ADR/RevPAR ‡ | Salesforce Hospitality/Travel **declarado** [SF-HOSP][SF-TT] |
| 10 | Construcción y obras | Proyecto, Obra, Hito, Aprobación † | Salesforce CRE **declarado** [SF-CRE]; Field Service ✓ [MS-FS] |
| 11 | Logística y transporte | `shipment`, `load`, `Route plan` ✓ | Microsoft Supply Chain ✓ [MS-SCM][MS-SCM2][MS-SCM3] |
| 12 | ONGs y fundaciones | `Program`, `Benefit`, `GiftCommitment` ✓ | Salesforce Nonprofit ✓ [SF-NP][SF-NP2]; Microsoft Nonprofit ✓ [MS-NFP] |
| 13 | Franquicias | Candidato, Franquiciado, Royalty Report † | Salesforce franquicias **declarado** [SF-FRANCH]; caso Wyndham ‡ [SF-FRANCH2] |
| 14 | Tecnología y B2B SaaS | `Asset`, Subscription, `RenewalTerm` ✓; MRR/ARR ✓ | Salesforce Subscription ✓ [SF-SUB][SF-ASSET]; HubSpot line items ✓ [HS-LI] |
| 15 | Automotriz y talleres | `Deals`, `Fleet`, `Warranties`, Work Order ✓ | Microsoft Automotive ✓ [MS-AUTO]; Field Service ✓ [MS-FS] |
| 16 | Financiero | `Financial Account`, `Holdings`, `Goals` ✓ | Salesforce FSC ✓ [SF-FSC]; GLBA/SOX como norma ✓ [REG-GLBA][REG-SOX] |
| 17 | Legal y servicios jurídicos | `Onboard → Correspondence → Litigation → Settlement` ✓ | Zoho legal ✓ [Z-LEGAL]; secreto profesional **NO VERIFICADO** |
| 18 | Inmobiliario comercial (CRE) | Property, Space, Lease, Tenant † | Salesforce Engineering/CRE **declarado** [SF-CRE] |
| 19 | Agricultura | Lote, Cultivo, Trazabilidad †; cold chain ‡ | NetSuite Agriculture **declarado** [NS-AGRI] |
| 20 | Entretenimiento y medios | Media campaign, Ad inventory, Subscriber † | Salesforce Media Cloud **declarado** [SF-MEDIA] |

Ninguna de las entidades `†` existe hoy en `migrations/0001_tenancy.sql`; presentarlas como
funcionalidad de FENLORA sería **NO VERIFICADO**. Las normas citadas son fuentes, no certificados de
FENLORA: no se anuncia conformidad con HIPAA, FERPA, PCI DSS, GDPR, Ley 1581, GLBA/SOX, NAIC ni
Solvency II sin dictamen y pruebas de control [NIC §9].

### V.4.3 · Doce patrones reutilizables

| # | Patrón reutilizable | Evidencia en referente | Traducción a FENLORA (propuesta) |
|---:|---|---|---|
| 1 | Núcleo estable + capa vertical | Salesforce managed packages ✓ [SF-DMG]; Microsoft solutions ✓ [MS-ALM]; NetSuite bundles ✓ [NS-BUNDLE] | `niche_id` selecciona metadata; nunca código ni tablas nuevas |
| 2 | Vocabulario gobernado | Salesforce Industries ‡ [SF-IND]; Zoho agnóstico ✓ [Z-DISC] | `vocabulary` es la única fuente de sustantivos y etiquetas |
| 3 | Pipeline con estados mapeados | EspoCRM ✓ [ESPO-PIPE]; Pipedrive ✓ [PIPE-PIPE] | `defaults.pipelines` con `entity`, `stages[]`, `probability`, `exit_criteria` |
| 4 | Objeto puente comercial ↔ operación | `FulfillmentOrder` ✓ [SF-OM]; `WorkOrder` ✓ [MS-FS] | Reutilizar el objeto puente del núcleo, sin crear tabla por pack |
| 5 | Relaciones con rol, no texto libre | FSC Roles ✓ [SF-FSC]; Automotive ✓ [MS-AUTO] | `relationships[].role` para acudiente, asegurado, tutor |
| 6 | Recurrencia y vencimiento | `RecurrenceSchedule` ✓ [SF-NP]; `RenewalTerm` ✓ [SF-ASSET] | `defaults.recurrences` con `anchor_date`, `interval`, `lead_time`, `on_miss` |
| 7 | Documentos y firma en el flujo | HubSpot line items ✓ [HS-LI]; Pipedrive marketplace ‡ [PIPE-MP] | `templates.documents` como metadata; efecto real vía simulador en demo |
| 8 | Reglas declarativas con auditoría | NetSuite workflows ✓ [NS-WF]; Odoo Studio ✓ [OD-STUDIO] | `defaults.rules` con `once_per_event`, historial y `reason` |
| 9 | Integración por adaptador y evento idempotente | Health Cloud FHIR ✓ [SF-HC]; Shopify Data Sync ✓ [HS-SHOP] | `integration_profiles`, sin cambiar el contrato de conexión |
| 10 | KPI con definición, fuente y nulo explicado | SuiteSuccess ✓ [NS-SUITE]; Field Service ✓ [MS-FS]; HubSpot ✓ [HS-LI] | `source` obligatorio; sin fuente `value: null` + `reason`, nunca `0` |
| 11 | Perfil de cumplimiento por tipo de dato | HIPAA/FERPA/PCI/1581/GDPR ✓ [REG-*] | `compliance_profile` declara campos, máscara, retención y consentimiento |
| 12 | Datos demo y upgrade como producto | Microsoft datos demo ✓ [MS-MP]; NetSuite Merge/Preserve/Replace ✓ [NS-MERGE] | `seed_data_ref` con checksum y `upgrade_policy` reversible |

### V.4.4 · Esquema recomendado de `niche-packs/*.json`

**NO VERIFICADO (diseño propuesto).** No existe hoy ningún archivo `niche-packs/*.json` ni validador.
El esqueleto conserva las trece claves obligatorias del §7 del documento maestro y añade los controles
de versión y procedencia recomendados por [NIC §5]. Es un contrato de metadata, no código de industria.

```jsonc
{
  "id": "<slug-canónico>",                    // ^[a-z0-9]+(?:-[a-z0-9]+)*$
  "version": "<semver>",                      // ^\d+\.\d+\.\d+$
  "name": { "es": "...", "en": "..." },
  "description": { "es": "...", "en": "..." },
  "locale_defaults": { "locale": "es-CO", "currency": "COP", "timezone": "America/Bogota" },
  "vocabulary": { "entities": {}, "stages": {}, "help": {} },
  "enabled_modules": [],                      // solo módulos registrados en el núcleo
  "custom_fields": [],                        // tipo de la allowlist; audited/sensitive/mask_role
  "templates": { "documents": [], "messages": [], "help": [] },
  "defaults": {
    "pipelines": [],                          // entity + stages con estado terminal
    "rules": [],                              // evento del catálogo + once_per_event + audit
    "recurrences": [],
    "kpis": [],                               // source obligatorio; null + reason si no hay fuente
    "compliance_profile": {},                 // pii/sensitive/mask/consent/retention_ref
    "integration_profiles": [],               // contract_ref inmutable; sin URLs nuevas
    "upgrade_policy": { "mode": "merge", "preserve_tenant_overrides": true }
  },
  "theme": {},
  "onboarding_steps": [],
  "seed_data_ref": "seeds/<id>/<version>.json@sha256:<checksum>"
}
```

Reglas de validación propuestas en CI, **NO VERIFICADO (diseño propuesto)**: rechazar `id` o semver
inválidos; claves faltantes o desconocidas; módulos, tipos de campo o eventos no registrados;
cualquier intento de crear tabla, rol, permiso, scope o endpoint; `seed_data_ref` sin checksum; textos
`es`/`en` incompletos; KPI numérico sin `source`; `sensitive_fields` sin `mask_by_role`; pipeline sin
estado terminal; dependencias de pack no declaradas; semillas con datos personales reales. La
precedencia propuesta es sistema → pack base → override del tenant → preferencia del usuario, análoga
a las capas managed/unmanaged de Microsoft [MS-LAYER] **verificado**.

### V.4.5 · Ola 1 propuesta de cinco packs

**DISEÑO PROPUESTO / NO VERIFICADO.** El documento maestro fija hoy **tres** pilotos —servicios B2B,
seguros y educación— (**declarado** en `PROMPT-04-CRM.md` §7). Ampliar a cinco requiere aprobación
explícita del dueño; sin ella, los dos adicionales son «ola 1b» y no se prometen.

| Orden | Pack | Por qué entra | Reutilización | Riesgo | Etiqueta |
|---:|---|---|---|---|---|
| 1 | Servicios B2B | Piloto ya definido; define el núcleo [HS-LI] **verificado** | Ninguno | Pronóstico y comisiones deben cuadrar con negocios ganados | DISEÑO PROPUESTO / NO VERIFICADO |
| 2 | Seguros | Renovación, SLA y endosos [Z-INS] **verificado** | Renovación B2B + tickets | Endosos y siniestros como ticket, sin historia clínica | DISEÑO PROPUESTO / NO VERIFICADO |
| 3 | Educación | Ciclos, cuotas y acudientes [SF-EDA][MS-EDU] **verificado** | Cobro recurrente + catálogo | FERPA/Ley 1581 y datos de menores | DISEÑO PROPUESTO / NO VERIFICADO |
| 4 | Tecnología / B2B SaaS | Renovación, upsell y MRR sin tablas nuevas [SF-SUB][HS-LI] **verificado** | Oportunidad y cotización B2B | Facturación y usage pueden exceder el pack | DISEÑO PROPUESTO / NO VERIFICADO |
| 5 | Bienes raíces residenciales | Entidad visible y pipeline corto [Z-RE]‡ [VT-RE]‡ | Visita como cita de Agenda; firma B2B | Portales, firma externa y fotos con consentimiento | DISEÑO PROPUESTO / NO VERIFICADO |

Quedan fuera de la ola 1: salud (historia clínica fuera del CRM, **declarado**), retail/POS (objetos
`order`/`cart` y PCI DSS), construcción/logística/franquicias (work orders, loads y portales) y
financiero/legal (carga normativa alta) [NIC §6]. Ninguno se descarta por falta de valor, sino por
superficie de fallo y dependencias de gobernanza.

### V.4.6 · Veinticinco funcionalidades transversales

No se afirma que ningún CRM carezca de ellas: se afirma que **un CRM genérico no las garantiza todas
juntas, por defecto y bajo una sola configuración** [NIC §7].

| # | Funcionalidad | Etiqueta / base |
|---:|---|---|
| 1 | Paquete versionado por tenant | Microsoft [MS-VER]✓ y NetSuite [NS-VER]✓; FENLORA **NO VERIFICADO** |
| 2 | Capas con precedencia pack → tenant → usuario | Microsoft [MS-LAYER]✓; FENLORA **NO VERIFICADO** |
| 3 | Upgrade con merge/preserve/replace y rollback | NetSuite [NS-UPDATE][NS-MERGE]✓; FENLORA **declarado** |
| 4 | Vocabulario gobernado por metadata | Zoho [Z-DISC]✓; Salesforce [SF-IND]‡; FENLORA propuesta |
| 5 | Pipelines múltiples por tipo de entidad | EspoCRM [ESPO-PIPE]✓; Pipedrive [PIPE-PIPE]✓ |
| 6 | Campos con `audited` y `sensitive` | EspoCRM [ESPO-FIELD]✓; Ley 1581 [REG-1581]✓ |
| 7 | Máscara aplicada en SQL antes de entregar | Regla local **declarada**; ejecución **NO VERIFICADA** |
| 8 | Consentimiento y origen por contacto | Ley 1581 [REG-1581]✓ y GDPR [REG-GDPR]✓; local **declarado** |
| 9 | Métrica `null` + `reason`, nunca `0` | Regla local verificada como documento (`README.md` §47) |
| 10 | Eventos procesados una sola vez | Regla local **declarada**; Salesforce [SF-OM]✓ como precedente parcial |
| 11 | Simulador para toda salida real | `PROMPT-04-CRM.md` §9 **declarado**; ejecución **NO VERIFICADA** |
| 12 | Demo aislada que no puede convertirse en producción | Regla local **declarada**; Microsoft [MS-MP]✓ como precedente |
| 13 | Seeds creíbles ligados al pack | Microsoft [MS-MP]✓; FENLORA **NO VERIFICADO** |
| 14 | Plantillas de documento por nicho | HubSpot [HS-LI]✓; Pipedrive [PIPE-MP]‡; FENLORA propuesta |
| 15 | Plantillas de mensajería con opt-in y STOP | `PROMPT-04-CRM.md` §4 **declarado** |
| 16 | Cola con ritmo por número y rechazo real | Regla local **declarada**; ejecución **NO VERIFICADA** |
| 17 | Reportería que cuadra intentado vs rechazado | HubSpot sync insights [HS-SHOP]✓ como precedente parcial |
| 18 | RLS verificada en CI | `scripts/check-rls.mjs` **verificado** en el repo; regla local declarada |
| 19 | Auditoría inmutable de acciones sensibles | `audit_log` con GRANT restrictivo **verificado**; normas [REG-GLBA][REG-SOX]✓ no certifican FENLORA |
| 20 | Restauración probada y exportación legible | Regla local **declarada** |
| 21 | Habeas data de punta a punta con razón social visible | Ley 1581 [REG-1581]✓; local **declarado**; LN/Cloud **NO VERIFICADO** |
| 22 | Idioma, moneda y zona horaria por negocio | Regla local **declarada**; sin conversión de moneda inventada |
| 23 | Accesibilidad y móvil 320–430 px | Regla local **declarada**; patrones UI verificados en V.2 |
| 24 | Contención de IA con entrega registrada | Métrica local **declarada**; sin verificación de ejecución |
| 25 | Ingresos recuperados por seguimiento | Propuesta de medición; **NO VERIFICADO** |

**URLs nichos citadas (selección; catálogo completo en [NIC] §8):** [SF-HC]
https://developer.salesforce.com/docs/industries/health-cloud-dev-guide/guide/hc-clinical-data-model.html ·
[SF-OM] https://developer.salesforce.com/docs/commerce/salesforce-order-management/guide/order-management-fulfillment-orders.html ·
[SF-SUB] https://developer.salesforce.com/docs/revenue/subscription-management/guide · [MS-LAYER]
https://learn.microsoft.com/en-us/power-platform/alm/solution-layers-alm · [MS-VER]
https://learn.microsoft.com/en-us/power-apps/maker/data-platform/update-solutions · [MS-MP]
https://learn.microsoft.com/en-us/power-platform/developer/marketplace/create-solution-app · [NS-UPDATE]
https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N3400349.html · [NS-MERGE]
https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_4403771811.html · [Z-DISC]
https://www.zoho.com/crm/verticals/manufacturing/ · [Z-INS] https://www.zoho.com/crm/verticals/insurance/ ·
[HS-LI] https://knowledge.hubspot.com/records/use-line-items-with-deals · [ESPO-PIPE]
https://docs.espocrm.com/general/pipelines · [ESPO-FIELD] https://docs.espocrm.com/administration/fields ·
[PIPE-PIPE] https://www.pipedrive.com/en/products/sales/customizable-crm · [REG-1581]
https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=49981 · [REG-GDPR]
https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng · [REG-HIPAA]
https://www.hhs.gov/hipaa/for-professionals/privacy/laws-regulations/index.html · [REG-PCI]
https://www.pcisecuritystandards.org/standards/pci-dss.

---

## V.5 · Plataforma y arquitectura objetivo

### V.5.1 · Estado verificado de la plataforma

El informe [PLAT §(a)] declara el conteo **3 SÍ / 15 PARCIAL / 17 NO** sobre 35 capacidades
(**verificado como texto de la fuente**, `plataforma-crms.md:737`). Al recorrer las 35 filas de su
matriz, el recuento visible de esta Parte es **3 SÍ / 17 PARCIAL / 15 NO**; la discrepancia queda
registrada como **NO VERIFICADO** y no se utiliza para otorgar capacidades adicionales. Los tres SÍ
son: API REST síncrona con OpenAPI 3.1 (#15), multi-tenant con RLS por tenant y aislamiento medido
(#22) y seed/idempotencia de referencia en `plan_catalog` (#28).

| Grupo | Capacidades | Estado |
|---|---|---|
| SÍ (3) | API REST + OpenAPI 3.1; RLS por tenant con test A=1/B=0; `plan_catalog` con `on conflict do nothing` | **verificado** en `src/index.ts`, `openapi/openapi.yaml`, `0001_tenancy.sql`, `check-rls.mjs` |
| PARCIAL | Objetos con FK; rollups en lectura; validación CHECK; eventos sin envelope; outbox sin relay; idempotencia local; IA sin enforcement; reporting sin export; matriz RBAC sin enforcement; tokens sin rotación; dev/deploy sin staging; migraciones sin `down`; 9 archivos de test sin contrato ejecutable; topes provisionales; auditoría sin hash; `x-trace-id` sin logs; OpenAPI sin versionado de paths | **verificado** como brecha en el código leído |
| NO | Campos personalizados, fórmulas, workflows, aprobaciones, CDC, firma HMAC, replay window, colas con DLQ, bulk, GraphQL/SQL analítico, SDK, MCP, feature flags, rate limiting, residencia/cifrado | **NO VERIFICADO / sin_construir** |
| Ninguna fuente documenta con cifras | Aprobaciones, feature flags como producto, presupuesto de IA agéntica, testing y residencia concreta en los CRM consultados | **NO VERIFICADO** en mercado; diseño propio si se aborda |

### V.5.2 · Ocho capas objetivo

Todas las capas son **propuesta / NO VERIFICADO (diseño propuesto)** salvo los artefactos que ya
existen y se señalan como **verificado**. Se conserva Worker Cloudflare + Neon/Postgres + Drizzle +
RLS por tenant + `SECURITY DEFINER` + OpenAPI 3.1 + gate de RLS en CI; no se cambia la estrategia de
aislamiento.

| Capa | Artefactos y contrato hacia arriba | Estado actual |
|---:|---|---|
| 1. Datos, tenencia y aislamiento | Migraciones `0002_events_v2.sql`, `0003_campos_metadata.sql`, `0004_flags_aprobaciones.sql` (nombres propuestos); cuatro políticas S/I/U/D por tabla con `nullif(current_setting(...))::uuid`; toda consulta por `conTenant()` | **verificado** para 0001 y el gate; propuesto para 0002–0004 |
| 2. Dominio, objetos y metadatos | `objetos`, `campos`, `relaciones`, `record_history`; funciones cerradas `max/min/is_present/contains/concat/add_hours/diff_days`; campo calculado nunca emite eventos (patrón Dataverse [P-DV] **verificado**) | **NO VERIFICADO / sin_construir** |
| 3. Eventos, outbox y entrega | `eventos_outbox` evolucionada, `eventos_recibidos`, `webhook_endpoints`, `webhook_entregas`; relay separado con lease y backoff; `publicar()` es la única vía de emisión | Mitad transaccional **verificado**; relay **NO VERIFICADO** |
| 4. Automatización y aprobaciones | `workflow_definiciones` con revisiones, `workflow_ejecuciones`, `aprobaciones`; nodos `validar/calcular/emitir_evento/notificar/aprobar/esperar`; nodos externos pasan por capa 3 | **NO VERIFICADO / sin_construir** |
| 5. API síncrona, bulk y contrato | `/api/v1/*` por versión, `/api/v1/bulk/jobs`, `/api/v1/export`; catálogo de errores con `code`, `details`, `retryable`, `trace_id`; `Idempotency-Key`; cursor opaco y `Retry-After` | 10 rutas y OpenAPI 3.1 **verificado**; resto propuesto |
| 6. Integraciones: webhooks, colas, SDK, MCP | HMAC-SHA256 con dos claves activas, DLQ, SDK generado desde OpenAPI, MCP con permisos del usuario | **NO VERIFICADO / sin_construir** |
| 7. IA con presupuesto | `agentes`, `presupuestos_ia`, `agente_acciones`; agente hereda token del usuario; incremento atómico; `presupuesto_agotado` sin llamada al proveedor | `tokens_ia_mes` existe como tope **verificado**; enforcement **NO VERIFICADO** |
| 8. Gobernanza, observabilidad y seguridad | `audit_log` con hash encadenado, logs JSON en tres planos, métricas, flags `off/on/shadow`, retención y borrado; ningún flag altera autorización | `audit_log` y `x-trace-id` **verificado**; resto propuesto |

Flujo transversal propuesto de una escritura: bearer + `Idempotency-Key` → validación de contrato →
scopes y estado del tenant → reglas y campos calculados → `conTenant` con `set_config` → evento en la
misma transacción → publicación asíncrona → entrega firmada → presupuesto de IA consultado antes del
modelo → auditoría encadenada, logs y métricas. Los flags pueden cortar los pasos de publicación,
entrega y agente, nunca autorización.

**Deliberadamente no se copia**: OData como API pública (Dataverse), `schema-per-tenant` (Twenty,
porque FENLORA ya invirtió en RLS auditado), SQL arbitrario del cliente (Attio SQL), webhooks
entrantes sin firma (Twenty workflow trigger), governors de Apex y licencias por call (Salesforce) y
definición de esquema desde UI sin control de versiones (EspoCRM) [PLAT §(b)].

### V.5.3 · Envelope de eventos versionado

**Propuesta / NO VERIFICADO (diseño propuesto).** Los 14 nombres actuales de `src/lib/events.ts:5-20`
son **verificado** y se conservan para no romper consumidores; la versión va en campo propio.

| Campo | Regla |
|---|---|
| `event_id` | ULID o UUID v7, inmutable y único; clave de idempotencia del consumidor |
| `event_type` | Patrón `dominio.entidad.accion`; los 14 actuales siguen vigentes |
| `event_version` | Entero ≥1; cambios compatibles incrementan versión; incompatibles exigen `.v2` |
| `schema_url` | URL publicable del esquema; `GET /schemas/events/v1/{tipo}.json` (propuesto) |
| `occurred_at` / `published_at` | Momento del cambio de negocio / momento en que el relay publica; nunca mezclarlos |
| `tenant_id` / `trace_id` | Tenant del token, nunca del body; `trace_id` coincide con `x-trace-id` |
| `actor` | `{kind, id, scopes}` con `kind ∈ user|service|agent|system` |
| `source` | Constante `crm` |
| `causation_id` / `correlation_id` | Evento causante y grupo de una misma operación HTTP |
| `payload` | IDs preferentemente; PII solo si el esquema lo marca explícitamente |

La clave de dedupe propuesta incorpora versión y tenant:
`SHA256(tenant_id | event_type | event_version | canonico(payload))`, conservando la canonización
recursiva actual de `events.ts:27-36`. `trace_id` y `occurred_at` quedan fuera para que dos reintentos
del mismo cambio colapsen. El replay crea un **nuevo** `event_id` con `causation_id` al original; el
replay masivo exige aprobación y límite por página [PLAT §(c)].

### V.5.4 · Outbox con relay, lease, backoff y DLQ

**Propuesta / NO VERIFICADO (diseño propuesto).** Hoy `eventos_outbox` tiene `unique(tenant_id,
dedupe_key)`, `estado='pendiente'`, `at` y `trace_id`, pero no `intentos`, `next_attempt_at`,
`locked_at`, `published_at`, `last_error` ni `destinatario` (**verificado** en
`migrations/0001_tenancy.sql:184-194`). El algoritmo propuesto, inspirado en el patrón transactional
outbox documentado en https://microservices.io/patterns/data/transactional-outbox.html (**verificado**
como patrón de arquitectura, no como capacidad de un CRM), es:

1. Adquirir hasta N filas `pendiente|reintentando` con `next_attempt_at <= now()`, usando
   `FOR UPDATE SKIP LOCKED` y orden por `at`.
2. Escribir `locked_at`, `locked_by` y `estado='en_proceso'`.
3. Construir el envelope por suscriptor activo y firmar; insertar en `webhook_entregas`.
4. Enviar con timeout de 5 s; si `2xx`, `publicado` con `published_at` y `last_error=null`.
5. Si falla: `intentos + 1` y backoff `min(60s * 2^(intentos-1), 24h)`; tras 10 intentos o 24 h, `dlq`.
6. Si el worker muere, `locked_at` expira a 2 min y la fila vuelve a adquisición.
7. Nunca borrar filas desde el Worker: retención por particionado mensual y archivado.
8. Métricas `outbox_pendiente`, `outbox_retrasado`, `entregas_fallidas` y `dlq_depth` con
   `null + reason` cuando no haya fuente, nunca `0`.

La idempotencia del consumidor se resuelve con `insert ... on conflict (tenant_id, event_id) do nothing
returning event_id` en la misma transacción que el efecto; sin fila devuelta, responder `200` sin
repetir efectos [PLAT §C.6].

### V.5.5 · Webhooks HMAC y MCP

**Webhooks salientes — propuesta / NO VERIFICADO en FENLORA; estándar verificado en HubSpot y Twenty.**
Cadena a firmar: `HTTP_METHOD + "\n" + REQUEST_URI + "\n" + BODY + "\n" + TIMESTAMP`, con headers
`X-FENLORA-SIGNATURE: v1=<hex_hmac_sha256>`, `X-FENLORA-TIMESTAMP` y `X-FENLORA-KEY-ID`. Secreto por
endpoint de 32 bytes, solo como hash en base y plaintext en gestor de secretos; rotación con clave
actual y anterior activas 24 h; **tolerancia de timestamp de 5 minutos (300 s)**; timeout de entrega
5 s; hasta 10 reintentos en 24 h; comparación en tiempo constante; cuerpo firmado byte-a-byte igual
al enviado. Referencias: HubSpot
https://developers.hubspot.com/docs/apps/developer-platform/build-apps/authentication/request-validation
y Twenty https://docs.twenty.com/developers/extend/webhooks.md (**verificado** en esas fuentes).

**Webhooks entrantes — propuesta.** Exigir HMAC con la misma forma; el proveedor que no lo soporte se
acepta solo tras flag explícito e IP allowlist. Deduplicación por `fuente:event_id` en
`eventos_recibidos`; payload externo transformado a evento interno versionado antes de tocar una tabla
de dominio; respuesta `200` inmediata tras persistir y procesamiento asíncrono. Solo https, con
bloqueo de rangos privados y link-local para evitar SSRF [PLAT §D.6 y riesgo 9].

**MCP — propuesta / NO VERIFICADO en FENLORA; patrón verificado en Attio.**
https://docs.attio.com/mcp/overview.md documenta MCP hosted con los mismos permisos del usuario,
operaciones auditables y confirmación explícita de escrituras. Para FENLORA: `tools/list` solo expone
operaciones con equivalente HTTP y scope verificado; cada tool call escribe `agente_acciones` con
`tenant_id`, `actor_id`, `tool`, `args_hash`, `resultado`, `tokens_consumidos` y `trace_id`; toda
escritura `write|delete|admin` exige confirmación del usuario; el agente no tiene credenciales propias
y hereda el token del usuario. HubSpot confirma MCP remoto con OAuth
(https://developers.hubspot.com/docs/build-with-ai/remote-mcp-server.md, **verificado**), pero no
documenta presupuesto por agente: ese control sería diseño propio **NO VERIFICADO** en mercado.

### V.5.6 · P0 y P1 de plataforma (resumen de las 30 tareas de [PLAT §(e)])

**P0 — bloqueantes de seguridad/corrección. Todas son propuestas.**

| # | Entregable | Criterio de salida |
|---:|---|---|
| 1 | Aplicar matriz RBAC en todas las rutas de negocio | `puede()` se invoca antes de cada write; un `vendedor` recibe 403 al borrar `users` |
| 2 | Ampliar `check-rls.mjs` a tablas nuevas | Falla si falta alguna política S/I/U/D o hay GRANT de DELETE/TRUNCATE; A=1/B=0 sigue verde |
| 3 | Rotación y revocación de tokens | Hash anterior invalidado en la misma transacción; `audit_log` registra ambos eventos |
| 4 | Idempotencia HTTP en escrituras | Misma clave devuelve el primer status y body; prueba de concurrencia aprobada |
| 5 | Rate limiting con 429 y `Retry-After` | Cabeceras `X-RateLimit-*` en toda respuesta; contador en Neon, no en memoria del Worker |
| 6 | Feature flags con kill switch real | `outbox_relay=off` y `webhooks_salientes=off` cortan sin deploy; ningún flag altera autorización |
| 7 | Cifrado y rotación de secretos de firma | Secretos solo en `wrangler secret`; `kid` actual y anterior 24 h; `check:secrets` en verde |

**P1 — habilitan eventos e integraciones. Todas son propuestas.**

| # | Entregable | Criterio de salida |
|---:|---|---|
| 8 | Migración `0002_events_v2.sql` aditiva | Filas existentes conservan `id`, `tipo`, `payload`, `dedupe_key`; ejecutable dos veces |
| 9–10 | Envelope versionado y dedupe con versión/tenant | 14 eventos emiten el envelope; esquemas publicables; llaves reordenadas dan la misma clave |
| 11–12 | Relay con lease/backoff y consumidor idempotente | `SKIP LOCKED`, expiración de lease a 2 min, doble entrega con un solo efecto |
| 13–15 | Endpoints de webhook, HMAC y reintentos con DLQ | Firma inválida/timestamp viejo/cuerpo modificado rechazados; `dlq_depth` publicada |
| 16 | Replay con nuevo `event_id` | `causation_id` apunta al original; replay masivo exige aprobación |
| 17–19 | Logs en tres planos, auditoría encadenada y métricas | Cadena detecta fila alterada; sin fuente se reporta `null + reason`, nunca `0` |
| 20–22 | Campos calculados cerrados, workflows mínimos y aprobaciones | Ciclos rechazados; descuento sobre umbral bloqueado; exportación PII aprobada |

El orden no es negociable: primero P0 (1–7), después eventos y entrega (8–19), y solo entonces
campos, workflows, aprobaciones, SDK, MCP y exportación (20–30). Publicar API o MCP antes de cerrar
los P0 ampliaría una superficie cuyo control de acceso hoy no está enforcementado [PLAT §4].

**URLs plataforma citadas (selección; catálogo completo en [PLAT] §3):** [P-HS]
https://developers.hubspot.com/docs/apps/developer-platform/build-apps/authentication/request-validation ·
https://developers.hubspot.com/docs/api-reference/latest/webhooks/guide · [P-ATT]
https://docs.attio.com/mcp/overview.md · https://docs.attio.com/sdk/server/timing-safe-equal.md ·
[P-TW] https://docs.twenty.com/developers/extend/webhooks.md · [P-DV]
https://learn.microsoft.com/en-us/power-apps/maker/data-platform/define-calculated-fields ·
[P-SF] https://developer.salesforce.com/docs/atlas.en-us.platform_events.meta/platform_events/platform_event_limits.htm ·
[P-NC] https://docs.nocobase.com/record-history/ · [P-OUT]
https://microservices.io/patterns/data/transactional-outbox.html.

---

## V.6 · Mapa de vacíos de FENLORA

Consolidación de [ENT §6], [NIC §§5–7] y [PLAT §(a)]. `dependencia` indica la propuesta previa que debe
cerrarse antes de construir la fila. Todo lo de la columna «Falta / propuesta» es **NO VERIFICADO**
salvo que se indique lo contrario.

| Área | Ya verificado | Parcial | Falta / propuesta | P | Dependencia |
|---|---|---|---|---|---|
| Tenencia | RLS por tenant, 4 políticas/tabla, test A=1/B=0, aprovisionamiento idempotente | Numeración `unique(tenant_id, numero)` | `holding`, `entidad_legal`, `entidad_legal_id`, selector de entidad | P0 | Decisiones 1–3 de [ENT §8] |
| Autorización | Matriz de 5 roles, 13 recursos, 4 acciones, 3 alcances | Enforcement de scopes; `rbac.ts` no invocado en manejadores | `puede()` transversal, `membership`, sharing rules, FLS | P0 | Capa 5 y decisión 4 |
| Auditoría | `audit_log` inmutable por GRANT y con `trace_id` | Sin cadena de hash ni exportación | `prev_hash/hash`, `field_audit`, `legal_hold`, retención | P1 | Decisión 10 y 11 |
| Eventos | 14 tipos cerrados, canonización recursiva, dedupe local | Sin versión de envelope ni relay | `event_version`, `schema_url`, `eventos_recibidos`, replay | P1 | Migración 0002, P0 1–2 |
| Entrega | Nada de webhooks en el repo | Nada | HMAC, 5 min, 5 s, 10 reintentos/24 h, DLQ, rotación `kid` | P1 | Capa 3 y P0 7 |
| HTTP | 10 rutas, OpenAPI 3.1, `x-trace-id`, errores de catálogo | Sin versionado de paths ni contrato ejecutable | `/bulk/jobs`, `/export`, `Idempotency-Key`, 429 + `Retry-After` | P1/P2 | P0 4–5 |
| Datos y campos | 9 entidades de dominio con FK; `plan_catalog` con procedencia | Agregados en lectura; CHECKs de base | `objetos`, `campos`, cálculos cerrados, `record_history` | P1/P2 | Decisión 6 de multi-moneda y capa 2 |
| Procesos | Nada | `cotizaciones.estado` texto libre | Workflows con revisiones y aprobaciones con umbral | P1 | Decisión 8; relieve de `tipo_cambio` con fuente |
| Multi-moneda | `moneda` con default COP en negocios/cotizaciones | Nada | `tipo_cambio` con `fuente` y `fuente_estado`; sin conversión a COP sin fuente | P1 | Decisión 6 |
| Nichos | Regla documental §7: packs, no código por industria | Ningún `niche-packs/*.json` | Validador de 13 claves, `pack_version`, upgrade reversible, seeds con checksum | P2 | Aprobación de ola 1 (3 o 5 packs) |
| IA y MCP | Tope `tokens_ia_mes` como parámetro | Sin contador ni enforcement | MCP con permisos del usuario, confirmación de escrituras, presupuesto atómico | P2 | P0 1–7 y capa 3 |
| UI | Ningún frontend en el repo | Nada | 25 patrones de V.2, tokens de diseño, checklist de 40 | P2 | Diseño de superficie y decisiones de plan |
| Observabilidad | `x-trace-id` y auditoría de negocio | Sin logs estructurados ni SLOs | Logs JSON en tres planos, métricas de outbox, correlación de extremo a extremo | P1 | P0 6 y capa 3 |
| Entornos | `wrangler dev` + CI con gate | Sin staging ni seed determinista | dev/QA/prod, aprobación de release, prueba de carga | P2 | Decisión 12 y secrets/DNS |
| Gobierno externo | Nada | Nada | Región declarada, rotación de `TOKEN_PEPPER`, DPA/dictamen, tarifas Meta verificadas | P3 | Decisiones del dueño y fuente oficial |
| Estado de ejecución | Sin commit, sin deploy, sin migración aplicada a Neon | Verificado en sesión anterior | Autorización para Etapa 2 | P3 | V.9 |

---

## V.7 · Backlog priorizado propuesto

**Todo lo de esta sección es propuesta.** Los entregables se resumen de [ENT §10], [NIC §6] y
[PLAT §(e)]; las prioridades y secuencias no han sido aprobadas por el dueño.

### P0 — Bloqueantes de seguridad, tenencia y corrección

| Entregable (propuesta) | Dependencia | Criterio de salida |
|---|---|---|
| Matriz RBAC enforcementada en todas las rutas de negocio | Ninguna; temperatura del repo ya medida | `puede()` antes de cada write; prueba de 5 roles × 13 recursos |
| `check-rls.mjs` ampliado a nuevas tablas y GRANTs | Tablas de la migración 0002 | Falla si falta S/I/U/D o aparece DELETE/TRUNCATE; A=1/B=0 verde |
| Rotación/revocación de tokens y auditoría | P0 anterior | Hash anterior inválido en la misma transacción |
| Idempotencia HTTP y rate limiting con 429 | Capa 5 de la API | Misma clave = misma respuesta; 301ª request devuelve `Retry-After` |
| Feature flags con kill switch y secretos solo en `wrangler secret` | P0 de secretos/DNS del dueño | Flags cortan publicación/entrega sin deploy; `check:secrets` verde |
| Modelo mínimo de holding y `entidad_legal_id` con RLS | Decisiones 1–3 del dueño | Dos entidades del mismo tenant no se ven; sin contexto, fail closed |
| Selector de entidad, numeración por entidad y dueño/unidad obligatorios | Modelo anterior | Ninguna oportunidad sin dueño verificable; series sin colisión |

### P1 — Gobernanza, eventos y proceso

| Entregable (propuesta) | Dependencia | Criterio de salida |
|---|---|---|
| Migración `0002_events_v2.sql` aditiva y envelope versionado | P0 1–2 | Filas antiguas intactas; esquemas publicables para los 14 eventos |
| Relay con lease/backoff/DLQ y consumidor idempotente | Migración 0002 | Doble entrega, un solo efecto; 10 intentos/24 h; `dlq_depth` |
| Webhooks salientes entrantes con HMAC y 5 min de tolerancia | Relay y gestor de secretos | Firma, timestamp y cuerpo validados en tiempo constante |
| Sharing rules, FLS, territorios y `tipo_cambio` con fuente | Decisiones 4 y 6 | Acceso efectivo cambia sin recalcular a mano; ninguna tasa sin `fuente_estado` |
| Aprobaciones multinivel y auditoría encadenada | Decisión 8 y 10 | Cotización sobre umbral bloqueada; cadena detecta alteración |
| `field_audit`, retención y `legal_hold` | Decisión 11 | Con hold activo ninguna política elimina registros |
| Logs estructurados, métricas de outbox y reportes multi-entidad | Capa 3 | Cifras cuadran con cálculo manual; sin fuente = `null + reason` |

### P2 — Plataforma, productividad y adopción

| Entregable (propuesta) | Dependencia | Criterio de salida |
|---|---|---|
| Campos calculados con conjunto cerrado y `record_history` | Capa 2 | Ciclos rechazados; snapshots con antes/después y actor |
| Bulk por job con techo, OpenAPI v1 ejecutable y SDK TypeScript | P0 de idempotencia | Documento y rutas coinciden; regenerar SDK no produce diff |
| MCP con permisos del usuario y presupuesto de IA enforcementado | P0 1–7 | `lector` no ejecuta tool de escritura; `presupuesto_agotado` sin llamada al modelo |
| Exportación analítica de solo lectura con timeout duro | Funciones `SECURITY DEFINER` | Sin SQL del cliente; PII solo con campo autorizado |
| Entornos dev/QA/prod, seed determinista y prueba de carga | Secrets/DNS y decisión 12 | Promote con versión y aprobante; 100 rps lectura / 25 escritura con 429 correcto |
| Pack base y ola 1 (3 pilotos; 5 solo con aprobación) | Decisión de ola 1 | Cambian vocabulario/campos/embudo sin desplegar código; upgrade preserva overrides |
| Superficies UI de los 25 patrones y checklist de 40 | Diseño de tokens y permisos | Aceptación medible por ítem; accesibilidad 4.5:1 / 3:1 |

### P3 — Decisiones de negocio, cumplimiento y cierre

| Entregable (propuesta) | Dependencia | Criterio de salida |
|---|---|---|
| Cerrar catálogo comercial, nombres, topes y precio del exceso | Dueño | `plan_catalog` deja de ser `provisional_no_acordado` y se publica con fecha |
| Verificar titularidad del portafolio Meta con fuente oficial | Dueño + Business Manager | `conectividad:real` evaluable; **sin tarifas COP inventadas** |
| Definir salida para negocios sin merchant Wompi | Dueño + contabilidad | Salida a/b/c elegida y trazada en `cobro_en_crm` |
| Aprovisionar Neon, rol `crm_app`, DNS, 4 secrets y 2 `wrangler secret put` | Dueño + infraestructura | Pipeline en verde en migraciones y RLS; deploy autorizado |
| Declarar región, rotación de `TOKEN_PEPPER`, DPA y dictamen normativo | Dueño + proveedores + jurídico | Región sin fuente = **NO VERIFICADO**; sin anuncio de conformidad sin prueba |
| Autorizar Etapa 2 y secuencia de oleadas | Dueño | V.9 firmada; sin commit, deploy ni migración remota previos |

---

## V.8 · Observación directa de interfaces

**NO VERIFICADO.** En esta redacción no se abrió ninguna pestaña de navegador ni se tomaron
`snapshot` o `screenshot` de Attio, Pipedrive, Linear o Zendesk; por tanto no hay observación visual
directa que etiquetar.

| Producto | Observación directa en esta sesión | Alternativa citada en esta Parte |
|---|---|---|
| Attio | **NO VERIFICADO** — sin pestaña, snapshot ni captura | Documentación oficial [U21][U22][U25][U27] en V.2 |
| Pipedrive | **NO VERIFICADO** — sin pestaña, snapshot ni captura | Documentación oficial [U14][U15][U16] en V.2 |
| Linear | **NO VERIFICADO** — sin pestaña, snapshot ni captura | Documentación oficial [U28][U29] en V.2 |
| Zendesk | **NO VERIFICADO** — sin pestaña, snapshot ni captura | Garden y help center [U38][U40][U41][U42][U43][U44] en V.2 |

Los datos de V.2 son patrones leídos en fuentes públicas citadas (**verificado** respecto de la
fuente), no mediciones de la interfaz renderizada en esta sesión. No se infiere aspecto visual,
estado de un control ni comportamiento animado que no aparezca en el texto recuperado. Si en una
sesión futura se dispone de pestañas abiertas, esta sección debe reescribirse con `snapshot`/`screenshot`
y etiquetar solo lo observable; mientras tanto, permanece **NO VERIFICADO**.

---

## V.9 · Decisiones pendientes del dueño y cierre

### V.9.1 · Cuatro decisiones que siguen abiertas

| # | Decisión | Por qué bloquea | Estado |
|---:|---|---|---|
| 1 | **Catálogo**: niveles y nombres, composición de funciones por plan, topes y precio del exceso (`CONTRATO-CMR-conexion.md` §8; `PROMPT-04-CRM.md` §4.3) | No se puede publicar planes ni cobrar exceso; `plan_catalog` queda con `provisional_no_acordado` | **declarado** / abierta |
| 2 | **Meta**: verificar si el portafolio existente está a nombre de Fenlora (`CONTRATO-CMR-conexion.md` §5.2) | Define si `conectividad:real` es semanas o meses; impide publicar tarifas en COP | **NO VERIFICADO** / abierta |
| 3 | **Wompi**: qué hacer con negocios sin merchant propio, salidas a/b/c (`CONTRATO-CMR-conexion.md` §§5.4 y 13) | El §13 exige soportar las tres desde el día uno | **declarado** / abierta |
| 4 | **Infraestructura**: Neon, rol `crm_app`, DNS, 4 secrets de GitHub y 2 `wrangler secret put` (`PROMPT-04-CRM.md` §14) | Sin eso el deploy es real solo en el papel y el pipeline queda rojo en migraciones | **declarado** / **NO VERIFICADO** en ejecución |

### V.9.2 · Petición de autorización para Etapa 2

Se solicita autorización explícita para iniciar la **Etapa 2** siguiendo el orden propuesto en V.7:
primero P0 (enforcement de RBAC/RLS, idempotencia, rate limit, flags y secretos), después la migración
aditiva de eventos, el relay, la firma HMAC y la idempotencia de consumidor, y solo después campos,
workflows, aprobaciones, packs de nicho, SDK, MCP y superficies UI. La autorización debe pronunciarse
también sobre dos extensiones que hoy no están aprobadas: (i) la ampliación de ola 1 de tres a cinco
packs (V.4.5) y (ii) las 15 decisiones de arquitectura de [ENT §8].

### V.9.3 · Estado de ejecución y límites de esta Parte

- **verificado**: Etapa 1 construida en local; `npm run typecheck` limpio; `npm run test --
  --reporter=dot` 69/69 en 9 archivos; `npm run check:secrets` en verde; tres defectos corregidos;
  planes con procedencia `provisional_no_acordado`.
- **NO VERIFICADO**: migración aplicada en Neon, deploy, secretos reales, región de datos, rotación
  de claves, titularidad de Meta, tarifas de Meta en COP y cualquier conversión USD/INR/GBP/EUR a COP.
- **Sin commit, sin deploy, sin migración remota.** Esta Parte es solo redacción: no se ejecutaron
  build, tests, migraciones ni despliegues, no se borró nada y no se modificó código.
- La convención se mantiene: cuando una cifra o capacidad no tenga fuente citada, debe tratarse como
  **NO VERIFICADO**, y cuando proceda de un documento del parque sin construir, como **declarado**.

---

_Append realizado el 2026-11-27 sobre `ANALISIS-CRM-REFERENTES.md`. Fuentes: [UI], [ENT], [NIC] y
[PLAT] leídas íntegramente desde `C:\Users\Usuario\AppData\Local\Temp\opencode\`; estado del repo
tomado de medición anterior informada en la posdata de la Parte IV. Ninguna afirmación de esta Parte
debe interpretarse como capacidad construida sin la etiqueta **verificado** y su evidencia citada._

---

## V.10 · Actualización de ejecución de la Etapa 2 (2026-11-27)

**verificado**: con autorización del dueño se construyó en local el tramo sin bloqueo del P0 de V.7.
`npm run typecheck` limpio; `npm run test -- --reporter=dot` **85/85 en 10 archivos**;
`npm run check:secrets` en verde. Entregables:

| P0 de V.5.6 | Estado local | Evidencia |
|---:|---|---|
| 1 · RBAC enforcementado | **verificado** | `src/index.ts` invoca `puede()` antes del manejador; el rol se resuelve desde `users` con RLS en `src/lib/guard.ts`; sin rol, 403 |
| 2 · `check-rls.mjs` ampliado | **verificado en código** | diez funciones nominales esperadas, entre ellas `crm_rotate_api_token` y `crm_revoke_api_token`; ejecución remota **NO VERIFICADA** |
| 3 · Rotación y revocación | **verificado** | `migrations/0002_plataforma.sql` revoca y crea en una transacción; la revocación acota por `tenant_id`; auditoría de ambos eventos |
| 4 · Idempotencia HTTP | **verificado** | `Idempotency-Key` por tenant con lease de 5 min; la clave en curso devuelve 409 con `Retry-After` en lugar de repetir el efecto |
| 5 · Rate limiting | **verificado** | contador en Neon con UPSERT atómico, 429 con `Retry-After` y cabeceras `X-RateLimit-*`; topes 60/300 por defecto |
| 6 · Feature flags | **verificado** | `src/lib/flags.ts`, kill switches `on`/`off` sin deploy; `outbox_relay` y `webhooks_salientes` empiezan `off`; ningún flag altera autorización |
| 7 · Secretos solo en `wrangler secret` | **NO VERIFICADO** | depende de la decisión de secrets/DNS del dueño; `check:secrets` solo audita el repo |

También quedó **verificada** la primera escritura de dominio (`POST /api/v1/contactos`), el espejo
Drizzle de `0002_plataforma.sql`, la actualización de `openapi/openapi.yaml` a 13 rutas y el README
operativo. **NO VERIFICADO**: migración aplicada en Neon, `check:rls` ejecutado contra base real,
deploy, rotación real de `TOKEN_PEPPER`, región de datos, titularidad de Meta y tarifas de Meta en COP.

Quedan fuera de este tramo, a la espera de decisión: modelo mínimo de holding y `entidad_legal_id`
(decisiones 1–3), salida para negocios sin merchant Wompi, catálogo y topes definitivos, y todo el P1
de eventos, outbox, webhooks y gobernanza. **Sin commit, sin deploy, sin migración remota.**

---

## V.11 · P1 de eventos, outbox y webhooks (2026-11-27)

**verificado**: con autorización del dueño se construyó el P1 en local. `npm run typecheck` limpio;
`npm run test -- --reporter=dot` **116/116 en 11 archivos**; `npm run check:secrets` en verde. El
contrato pasa de 13 a **17 rutas** y la puerta `check-rls.mjs` de diez a **diecisiete** funciones.

| Entregable del P1 de V.5.6 | Estado | Evidencia |
|---:|---|---|
| 8 · Replay y esquema versionado | **verificado** | `src/lib/events.ts`: envelope con `event_id`, `event_version`, `tenant_id`, `type`, `occurred_at`, `schema_url`, `data`; `republicar()` crea nuevo `event_id` y deja el original como causal. La llave incluye tenant, tipo, payload y versión; la canonización ignora el orden de llaves |
| 9 · Outbox con backoff/DLQ | **verificado** | `migrations/0003_events_v2.sql` + `src/lib/relay.ts`: reclamo con `FOR UPDATE SKIP LOCKED`, lease de 120 s, `liberal()` para filas huérfanas, backoff `min(2^n, 86400)` s, DLQ en el intento 10, timeout de entrega de 5 s |
| 10 · Idempotencia de consumidor | **verificado** | `crm_recibir_evento(...)` marca el evento recibido y lo publica en la outbox en una sola transacción; si falla, se revierte todo y un reintento lo procesa. Un `event_id` repetido responde `duplicado:true` y no republica |
| 11 · Webhooks salientes y entrantes | **verificado** | HMAC-SHA256 sobre `${timestamp}.${cuerpo}`, firma `v1=<64 hex>`, `kid` actual y anterior, timestamp de 10 dígitos con tolerancia de 300 s, comparación en tiempo constante; URLs solo HTTPS |
| 12 · Métricas y kill switches | **verificado** | `GET /api/v1/outbox/metrics`; `FEATURE_OUTBOX_RELAY`, `FEATURE_WEBHOOKS_SALIENTES` y `FEATURE_WEBHOOKS_ENTRANTES` nacen `off` y cambian con `on`/`off` sin deploy; ningún flag altera autorización |

También quedó **verificado**: el espejo Drizzle de `0003_events_v2.sql`, las cuatro rutas nuevas en
`openapi/openapi.yaml`, `test/etapa2-p1.test.ts`, README y la emisión de tokens de usuario enlazados a
`users` (el guard necesita `user_id` y `tenant_id` para resolver el rol; antes el script solo emitía
tokens de servicio).

**verificado (28 nov 2026)**: el dueño aplicó `0000`–`0003` en Neon y corrió `npm run check:rls` en
remoto: 19 tablas con RLS y políticas `S1/I1/U1/D1`, 17 funciones de plataforma, rol `crm_app` sin
superusuario, sin `BYPASSRLS` y sin propiedad de tablas, con aislamiento A=1/B=0. En esa corrida se
encontró y corrigió un defecto de la puerta: `pg_policy.polcmd` codifica UPDATE como `w`, no como `u`;
`test/etapa1.test.ts` impide la regresión. Tras el arreglo, `npm run typecheck` quedó limpio y
`npm run test -- --reporter=dot` dio **116/116 en 11 archivos**.

También quedó **verificado**: los 12 secretos del Worker presentes en `npx wrangler secret list`
(`DATABASE_URL`, `TOKEN_PEPPER`, cuatro de firma y seis flags); el token de servicio `Ultra Admin`
emitido con scopes de solo lectura y guardado fuera del repo; `crm.fenloravisual.com` dado de alta como
*custom domain* de `fenlora-crm` con certificado emitido y DNS resolviendo a Cloudflare; y los seis
flags con valor explícito (canales de eventos `off`; idempotencia, límite de tasa y rotación `on`).

**verificado (28 nov 2026, después de la autorización explícita del dueño)**: `npm run deploy` publicó
`fenlora-crm` en `crm.fenloravisual.com` y en `https://fenlora-crm.fenlorastudiovisual.workers.dev`,
con version ID `b8c8dcf5-21d9-444f-a50a-c93a0a69fb5c`. `GET /api/health` respondió `200` con
`status: "ok"`, `version: 0.3.0-etapa2-p1` y latencia de base medida; `GET /api/v1/outbox/metrics` sin
token respondió `401 {"ok":false,"error":"token_invalido"}`, lo que confirma que la autenticación está
activa en producción.

**verificado (28 nov 2026)**: con un token de servicio temporal emitido en la terminal del dueño y
revocado en la misma corrida, `GET /api/v1/outbox/metrics` respondió `200` con
`{"ok":true,"outbox":{"dlq_depth":0,"en_proceso":0,"pendientes":0,"por_estado":{}}}`. El token no se
imprimió ni se pegó en el repo.

**NO VERIFICADO en V.11**: entrega real a un endpoint de webhook, existencia del endpoint público de
esquemas (`schema_url` era solo una ruta declarada en ese momento; véase V.13), región de datos,
titularidad de Meta y tarifas de Meta en COP. Ninguna cifra de entrega se ha inventado.

El dueño tiene la checklist manual con comandos concretos en `README.md` → «Lo que solo puedes hacer
tú». Quedan para el dueño las decisiones abiertas. El código y esta documentación están subidos a
`origin/main`.

---

## V.12 · Cierre del catálogo de planes (2026-11-28)

**verificado**: el dueño eligió confirmar los planes provisionales. Quedan acordadas las tres claves
congeladas (`inicio`, `pro`, `equipo`), la composición de funciones y los topes de usuarios, números de
WhatsApp, contactos, mensajes y tokens de IA ya centralizados en `src/lib/plans.ts`. La provenance que
emite el CRM pasa de `provisional_no_acordado` a `confirmado_dueno_2026-11-28`, y la migración
`0004_catalogo_confirmado.sql` alinea los valores por defecto y las filas ya persistidas sin tocar
datos de negocio ni tarifas. `test/planes.test.ts` y `test/etapa1.test.ts` cubren el cambio. Tras la
decisión, `npm run typecheck` quedó limpio y `npm run test -- --reporter=dot` dio **117/117 en 11
archivos**; `npm run check:secrets` sigue en verde.

**verificado (28 nov 2026)**: el dueño aplicó `0004_catalogo_confirmado` en Neon en 4 sentencias dentro
de una transacción y corrió `npm run check:rls` en remoto: siguen en verde las 19 tablas con políticas
`S1/I1/U1/D1`, las 17 funciones de plataforma, el rol `crm_app` sin superusuario ni propiedad de tablas
y el aislamiento A=1/B=0. No se requirió redeploy porque ningún endpoint consume aún la provenance en
tiempo de ejecución; el Worker desplegado permanece en `b8c8dcf5-21d9-444f-a50a-c93a0a69fb5c`.

**NO VERIFICADO**: el nombre visible y el precio definitivos los decide el dueño (Ultra Admin es su
sistema propio donde se gestionan, no un tercero que fija tarifas); las cifras COP que aparecen en el
contrato como provisionales no se han verificado ni se usan para facturar. Tampoco está acordado el
precio del exceso. Las secciones anteriores conservan el marcador
`provisional_no_acordado` como registro histórico del momento en que se escribieron; este apéndice es
el estado vigente.

---

## V.13 · Etapa 2, Contactos 360 (2026-11-28)

**verificado en local**: se construyó la Etapa 2 del producto CRM sin tocar precios, Ultra Admin ni
decisiones de negocio abiertas. `migrations/0005_contactos360.sql` crea `etiquetas`,
`contacto_etiquetas`, `campos`, `campo_valores`, `contacto_historial` y `contacto_fusiones`, añade
`contactos.duplicado_de`, y aplica RLS en cuatro operaciones y GRANTs sin DELETE/TRUNCATE para
`crm_app`. `crm_importar_contactos` es una función nominal, con `search_path` fijo, lote máximo de
500 filas, `ON CONFLICT DO NOTHING` y auditoría; no devuelve mensajes del driver.

**verificado en local**: la ficha 360 reúne contacto, etiquetas activas, campos tipados, historial,
fusionados y fusiones; existen listado paginado/buscable, edición con `contact.updated`, asignación de
etiquetas, campos personalizados (`texto`, `numero`, `booleano`, `fecha`, `lista`), detección de
duplicados, fusión lógica reversible, importación acotada, exportación y empresas. La superficie HTTP
pasa de 17 a **37 rutas**; las rutas estáticas preceden a `/{id}` y el despachador acepta el sufijo
`.json` en `/schemas/events/v1/{tipo}.json`.

**verificado en local**: los 14 tipos de `EVENTOS` tienen esquema JSON público con envelope
versionado; el endpoint de esquemas no exige token y los tipos desconocidos devuelven 404. El contrato
OpenAPI se validó con parser: **31 paths**, sin claves duplicadas, y método presente para cada ruta
declarada. Se corrigieron descripciones que ya hacían inválido el YAML antes de esta etapa.

**verificado en local**: `npm run typecheck` limpio, `npm run test -- --reporter=dot` **129/129 en 12
archivos** (incluye `test/contactos360.test.ts`) y `npm run check:secrets` en verde.

**NO VERIFICADO**: `0005_contactos360.sql` aún no está aplicada en Neon, tampoco el `check:rls`
posterior. La expectativa declarada es **25 tablas y 18 funciones** con `S1/I1/U1/D1`; no se afirma
hasta ejecutar la puerta remota. El Worker desplegado sigue en
`b8c8dcf5-21d9-444f-a50a-c93a0a69fb5c`, por lo que estas rutas y esquemas **NO están disponibles en
producción**. Los tokens de usuario que usen las nuevas rutas necesitan `contactos:read` y/o
`contactos:write`; el alta antigua conserva `contacto:write`.

**declarado**: importación y exportación están acotadas por llamada (500 y 5000 filas
respectivamente). No se afirma rendimiento, latencia ni capacidad global. La fusión no borra datos:
guarda `snapshot`, marca al duplicado y puede revertirse. Los nombres y precios de planes siguen sin
verificarse y este apéndice no los modifica.

---

## V.14 · Etapa 3, embudo y actividades (2026-11-28)

**verificado en local**: se construyó la Etapa 3 del producto CRM. `migrations/0006_embudo_actividades.sql`
crea siete tablas (`embudos`, `etapas_embudo`, `motivos_perdida`, `negocio_movimientos`, `secuencias`,
`secuencia_pasos` y `secuencia_inscripciones`), amplía `negocios` con `embudo_id` y `etapa_id`, y
`actividades` con `responsable_id`, sin borrar columnas. Aplica RLS en cuatro operaciones con el mismo
`current_setting('app.tenant_id', true)` normalizado, y concede a `crm_app` solo SELECT/INSERT/UPDATE,
sin DELETE ni TRUNCATE. Las tres funciones nuevas —`crm_mover_negocio`, `crm_cerrar_negocio` y
`crm_materializar_secuencia`— son `SECURITY DEFINER` con `search_path` fijo, sin EXECUTE a PUBLIC y con
grant explícito a `crm_app`. Antes de cerrar el lote se corrigió un `join` inválido en
`crm_mover_negocio` (comparaba `negocios.embudo_id` con `etapas_embudo.id`); hay prueba de regresión
textual. La ejecución real del SQL sigue sin verificarse.

**declarado**: no se crean etapas por defecto; cada embudo se configura con etapas propias. La
probabilidad del negocio se toma de la etapa vigente, nunca se inventa. El valor ponderado por etapa se
calcula en centavos con `(valor_cents * probabilidad + 50) / 100` y división entera. Mover un negocio
escribe el movimiento en la misma transacción que el cambio de etapa. Ganar exige valor final y publica
`deal.won`; perder exige motivo, publica `deal.lost` y detiene las secuencias activas en el mismo lote
que el cambio de estado, con el evento en la outbox. Reabrir conserva el historial y devuelve un aviso
de efecto en metas **no medido**. La secuencia se niega a materializarse si el negocio ya cerró.

**verificado en local**: la superficie HTTP pasa de 37 a **62 rutas** (51 paths) con las puertas
`negocios:read`, `negocios:write`, `actividades:read` y `actividades:write` más la matriz RBAC por
recurso y acción. Incluye embudos y etapas, motivos de pérdida, kanban paginado con resumen por etapa,
historial, ganar/perder/reabrir, tareas con vencidas calculadas, «mis tareas del día», calendario en UTC
y secuencias. El calendario declara `sincronizacion_externa: "no_implementada"`: **NO** hay
sincronización con Google Calendar ni Outlook. El OpenAPI se validó con parser: 51 paths, 62 métodos,
sin claves duplicadas y método publicado para cada `ROUTE`.

**verificado en local**: `npm run typecheck` limpio; `npm run test -- --reporter=dot` **151/151 en 13
archivos**; `npm run check:secrets` en verde; `git diff --check` sin salida; `js-yaml` parsea el
contrato; `npx wrangler deploy --dry-run` terminó sin publicar. Se añadió
`scripts/verificar-etapa3.mjs` (recorrido de punta a punta con tenant aislado, token temporal y
revocación), que pasó `node --check` y tiene pruebas de guardarraíl: pide secretos ocultos, no imprime
la clave y revoca la credencial en `finally`. No se afirma latencia de arrastre, tiempo de carga del
tablero ni capacidad de negocios: esas cifras siguen **NO VERIFICADAS**.

**verificado**: el dueño confirmó el 2026-11-28, sin pegar secretos ni salidas en el chat, que
`npm run db:migrate` y `npm run check:rls` terminaron en verde en su terminal (provenance:
confirmación directa del dueño). Quedaron aplicadas `0005_contactos360.sql` y
`0006_embudo_actividades.sql`. En esta sesión no hay Postgres local ni daemon de Docker, por lo que
el SQL no se ejecutó contra un motor local; en Neon se ejecutó según esa confirmación.

**verificado**: con autorización explícita del dueño se ejecutó `npm run deploy`. El Worker quedó en
la versión `b1975b72-adfe-4380-8ba7-c628a069cdba`, con `APP_VERSION` `0.4.0-etapa3`, en
`crm.fenloravisual.com` y en `fenlora-crm.fenlorastudiovisual.workers.dev`. Tras el deploy,
`GET /api/health` responde `200` con `status: "ok"` y `version: 0.4.0-etapa3`; los esquemas
`deal.won` y `deal.lost` responden `200`, un tipo inexistente `404`; las rutas `/api/v1/embudos`,
`/negocios`, `/actividades`, `/calendario`, `/secuencias` y `/negocios/{id}/ganar` responden `401`
sin token y una ruta inexistente `404`. Eso verifica enrutamiento y puerta de autenticación, **no**
el comportamiento de los manejadores con datos reales.

**verificado**: el dueño ejecutó `npm run check:etapa3` en su terminal. El tenant de prueba y el token
temporal se crearon, `POST /api/v1/embudos` respondió `201`, pero
`POST /api/v1/embudos/{id}/etapas` devolvió `400 {"ok":false,"error":"parametros_invalidos"}`.
El token se revocó al final. El agente reprodujo el fallo en local y encontró la causa raíz: el
regex de UUID de `src/routes/embudo.ts` tenía `[89ab]` duplicado en el último grupo (13 caracteres
en vez de 12), así que cualquier id de etapa se rechazaba antes de tocar la base. Corregido con
pruebas de regresión sobre el manejador y sobre los siete regex de UUID del proyecto; la corrección
está **verificada en local** (`151/151`) y **desplegada** con autorización del dueño: versión
`73c8972f-5ddc-4f02-80fd-e3e60c7c343b`, `APP_VERSION` `0.4.1-etapa3`; `GET /api/health` responde
`200` con esa versión.

**verificado**: el dueño repitió `check:etapa3` con la versión corregida. Pasaron 23 comprobaciones
seguidas: dos etapas, probabilidad inicial del 20%, resumen ponderado 10.000 × 20% = 2.000,
movimiento con historial, tarea vencida, calendario UTC y secuencia con paso materializado. Falló
`POST /api/v1/negocios/{id}/ganar` con `503 {"ok":false,"error":"base_inaccesible"}`. El token se
revocó al final. Se añadió `scripts/diagnosticar-cierre.mjs` para separar si el fallo está en la
función SQL, en los permisos de `crm_app` o en la inserción de la outbox.

**verificado**: `diag:cierre` devolvió `42703 column "p_valor" does not exist` al invocar
`crm_cerrar_negocio` tanto como dueño como `crm_app`; el insert directo en `eventos_outbox` devolvió
`OK`. La causa raíz es un nombre de parámetro inexistente en la función de `0006`: se escribía
`p_valor` en el historial y en la bitácora, pero el parámetro declarado es `p_valor_cents`. El Worker
solo tradujo el error a `503 base_inaccesible`. Corregido en `0006` y en la nueva migración
`0007_cierre_valor_cents.sql`, con pruebas que prohíben el nombre inexistente. No hace falta redeploy:
el código del Worker no cambió.

**verificado**: el dueño autorizó y aplicó `0007` en Neon (`3 sentencias en una transacción`). La
tercera corrida de `check:etapa3` repitió las 23 comprobaciones previas y añadió `OK` en
`POST /api/v1/negocios/{id}/ganar` `200`, en `deal.won` en la outbox y en
`GET /api/v1/negocios/{id}` `200`. El token se revocó al final. La aserción siguiente comparó
`valor_cents` contra la ficha Drizzle, que devuelve `valorCents`; el script se detuvo ahí, antes de
`reabrir` y `perder`, y no imprimió `VERIFICACION_ETAPA3_OK`. Corregido para aceptar ambos casing y
publicado como `cb3e390`.

**verificado**: el dueño repitió `check:etapa3` con el script `cb3e390`. Todas las comprobaciones
devolvieron `OK`, sin `FALLO`: embudos y etapas, probabilidad inicial del 20%, resumen ponderado
10.000 × 20% = 2.000, movimiento con historial, tarea vencida, calendario UTC, secuencia con paso
materializado, `ganar` `200` con `deal.won` en la outbox, ficha con el valor final ganado, `reabrir`
`200` con el aviso de efecto no medido y `perder` `200` con `deal.lost`. El script terminó con
`VERIFICACION_ETAPA3_OK`; el token temporal se revocó al final y el tenant de prueba quedó en Neon.
El recorrido de punta a punta del kanban de la Etapa 3 queda así **verificado con datos reales**.

**verificado**: el dueño compartió la salida exacta del `check:rls` posterior: **34 tablas** con
`tenant_id`, todas con `rls=true` y políticas `S1/I1/U1/D1`, y **17 funciones de plataforma**
verificadas; rol `crm_app` sin superusuario ni propiedad de tablas, aislamiento medido A=1/B=0 y
`check-rls en verde`. La cifra anterior de **26 tablas y 20 funciones** era **declarada** y quedó
corregida por esta salida real.

**NO VERIFICADO**: la latencia de arrastre, la carga del tablero ni la capacidad de negocios. No se
afirma ninguna de esas cifras.

**declarado**: este apéndice no fija tarifas, no convierte monedas y no modifica los nombres ni
precios de planes, que siguen **NO VERIFICADOS**. Los tokens de usuario necesitan scopes de
`negocios` y/u `actividades` según la ruta; el token temporal de la corrida anterior fue revocado y
no se guardó ninguna credencial en el repo.

### V.15 · Etapa 4 aplicada y verificada

**verificado**: a petición del dueño se preparó `0008_auditoria_encadenada.sql` y, con su autorización
expresa del 2026-11-28, se movió a `migrations/`. El dueño ejecutó las **28 sentencias** en el editor
SQL de Neon (`Statement executed successfully`). `npm run db:migrate` respondió
`ok 0008_auditoria_encadenada (ya aplicada)` y `9 archivos leidos, 0 aplicadas en esta corrida`, así
que el registro en `crm_migrations` existe. No hubo redeploy: el Worker no cambió. No se borraron
datos. No fija precios, tarifas, días de retención ni región.

**verificado en local**: `npm run typecheck` limpio y `npm run test -- --reporter=dot`
**159/159 en 14 archivos**. Ocho pruebas estáticas comprueban que el archivo está en `migrations/` y
registra su aplicación, que `splitStatements` lo parte en sentencias completas, que no hay
`DELETE FROM`, `TRUNCATE` ni `DROP COLUMN`, que la cadena usa `sha256` nativo (sin `pgcrypto`/`md5`),
que hay bloqueo por tenant y backfill sin reescritura, que `field_audit` no crea tabla paralela, que
las dos tablas nuevas llevan `tenant_id`, RLS en cuatro operaciones y GRANTs del Worker, que `dias`
queda `NULL` y que ninguna función `crm_` queda ejecutable por `PUBLIC`.

**verificado en Neon con datos reales**: `npm run check:rls` declaró **34 tablas** con `tenant_id`,
todas con `rls=true` y `S1/I1/U1/D1`; `legal_hold` y `retencion_politicas` aparecen con
`grants=Strue/Itrue/Utrue/Dfalse/Tfalse`. Verificó **17 funciones de plataforma**, que `crm_app` no es
superusuario ni dueño de tablas, y que el aislamiento medido es A=1/B=0; terminó con
`check-rls en verde`. `npm run check:etapa3` repitió las comprobaciones de la Etapa 3 con
`VERIFICACION_ETAPA3_OK` y añadió `OK la cadena de auditoría quedó íntegra` sobre el tenant de prueba
`16d2cfc1-0128-4e13-9485-d193926cb197`. El token temporal fue revocado.

**NO VERIFICADO**: la cadena de las filas auditadas **antes** del backfill no se comprobó por separado
(solo se verificó el tenant nuevo), ni la entrega real a un webhook, ni latencia, carga del tablero o
capacidad. La decisión de **qué campos** se auditan, los **días de retención** y el **álgebra de
liberación** de `legal_hold` siguen abiertas y no se inventaron.

### V.16 · Interfaz visible del tablero

**hallazgo verificado**: hasta este punto el repositorio no contenía ni un archivo
`html/css/tsx/jsx/vue/svelte`. El sistema existía como API y base de datos, pero no había nada que
se pudiera ver. Esa es la razón de la falta de avance visible, no una opinión.

**verificado en local**: se creó `src/ui/kanban.html`, un documento autocontenido con CSS y JS sin
CDN ni dependencias externas. `npm run ui:build` lo convierte en `src/ui/pagina.generada.ts` y el
Worker lo sirve en `GET /app` antes del router de API. El HTML no exige token para descargarse; el
token se introduce en la pantalla y se guarda solo en `sessionStorage`, con botón para borrarlo.
Consulta únicamente los endpoints ya verificados: `GET /api/v1/embudos`, `GET /api/v1/negocios`,
`PATCH /api/v1/negocios/{id}/etapa` y `POST` de `ganar`, `perder` y `reabrir`. Muestra columnas por
etapa, valor y probabilidad y resumen ponderado calculado por la API. Esa versión inicial incluía
además un modo ejemplo marcado como datos inventados, eliminado después en `0.6.1-ui`. Las pruebas
estáticas comprueban que no hay secretos, que no se llama a
terceros, que el generado coincide con su fuente y que el contenido de la API se escapa antes de
pintarse. `npm run typecheck` limpio, **165/165 en 15 archivos** y `wrangler deploy --dry-run` sin
avisos. La vista previa del archivo se abrió en el Review pane.

**declarado**: no se fijan tarifas, no se convierten monedas y el resumen usa solo
`valor_ponderado_cents` devuelto por la API con `(valor × probabilidad + 50) / 100`.

**verificado en producción**: con autorización del dueño se desplegó `a155a6d8-a9c3-4903-92e8-e8464e91d384`
(`0.5.0-ui`) y, tras corregir el formato COP, `975cb861-be38-4c68-b0ab-8971c64dd1af`
(`APP_VERSION=0.5.1-ui`). `GET https://crm.fenloravisual.com/app` respondió `HTTP/1.1 200 OK`,
`Content-Type: text/html; charset=utf-8` y `Cache-Control: no-store`; el HTML servido contiene
`FENLORA CRM · Tablero` y el código que añade el sufijo `COP`. `GET /api/health` devolvió
`{"ok":true,"status":"ok","version":"0.5.1-ui",...}` con `db_latency_ms:246` medido en esa llamada.
La URL se abrió en el navegador sin errores de consola y, en esa versión inicial, el resumen del modo
ejemplo mostró `$ 75.500 COP` y `$ 37.900 COP`, marcados como datos inventados. El token no se escribió
en el chat.

### V.17 · Tablero operativo con piloto ficticio

**declarado por el dueño**: el 2026-11-28 pegó la clave en la pantalla y el tablero cargó 3 negocios
reales de un tenant piloto, etiquetados `(FICTICIO)`, en 4 etapas (`Nuevo`, `Calificado`, `Propuesta`
y `Negociación`). El resumen mostró `3` negocios abiertos, `$ 5.450.000 COP` de valor total y
`$ 2.110.000 COP` de valor ponderado. Ambas cifras cuadran aritméticamente con los tres valores
(1.200.000, 3.400.000 y 850.000) y las probabilidades de etapa (20%, 40% y 60%), con la fórmula
declarada `(valor × probabilidad + 50) / 100`; la cuarta columna quedó vacía, coherente con 3 negocios.

**verificado**: la clave de usuario se emitió con `scripts/token-tablero.ps1 -Piloto` y respondió
`HTTP 200` en `GET /api/v1/embudos`. El mismo comando creó el piloto con `scripts/crear-piloto.mjs`
(1 tenant, 1 usuario, 1 embudo, 4 etapas y 3 negocios ficticios) y rotó `TOKEN_PEPPER` en el Worker
con autorización expresa del dueño. El valor del pepper y la clave nunca se mostraron ni se guardaron
en el repositorio. La causa del fallo previo de PowerShell 5.1 quedó verificada y corregida: la
variable local `$piloto` colisionaba, por ser case-insensitive, con el parámetro `[switch]$Piloto`.

**declarado por el dueño**: también se verificó la escritura. Movió `Lenteo · renovación anual
(FICTICIO)` de `Nuevo` a `Negociación` desde el desplegable «Mover a…». `crm_mover_negocio` actualizó
`etapa_id` y `probabilidad` a `80` y registró el movimiento; la interfaz recargó mostrando `Nuevo 0`,
`Negociación 1 · $ 960.000 COP`, la tarjeta con `80% según etapa` y el ponderado en
`$ 2.830.000 COP` (antes `$ 2.110.000 COP`), con el total intacto en `$ 5.450.000 COP`.

**declarado por el dueño**: también se verificó el cierre ganado. Cerró `Lenteo · renovación anual
(FICTICIO)` desde el modal «Cerrar negocio ganado» con `120000000` centavos y `COP`. `crm_cerrar_negocio`
marcó `ganado=true` y el `POST /api/v1/negocios/{id}/ganar` insertó el evento `deal.won` en la outbox
con su clave de deduplicación. La interfaz recargó con `2` abiertos, `$ 4.250.000 COP` de total y
`$ 1.870.000 COP` de ponderado, `Negociación` en `0`, y la tarjeta como **GANADO** al activar «Ver
cerrados». El valor se introdujo en centavos, tal como exige el contrato de la API.

**declarado por el dueño**: eligió como primer nicho **estudios y productoras visuales**, porque es
su rubro y coincide con los negocios del piloto («sesión corporativa», «paquete completo»,
«producido», «renovación anual»). Se registró en el campo `tenants.niche_id` del tenant piloto con
`scripts/marcar-nicho.mjs`, que devolvió `NICHO_OK ... niche=estudios-productoras-visuales filas=1`.
La recomendación de nichos vecinos (agencias creativas, consultorías B2B y formación corporativa) es
**declarada** por conveniencia de capacidades, **NO VERIFICADA** como demanda de mercado. El tenant
sigue marcado como FICTICIO y los 22 paquetes de nicho del documento maestro siguen **NO VERIFICADOS**.

### V.18 · Tenant real, vacío a propósito

**declarado por el dueño**: eligió el nombre **FENLORA VISUAL STUDIO** para el primer tenant real.
`scripts/crear-real.mjs` lo creó con `niche_id=estudios-productoras-visuales`, un embudo `Ventas
FENLORA`, 4 etapas y **ningún negocio**: no se inventaron clientes reales. El plan quedó en `inicio`
y el correo del usuario en `dueno@fenloravisual.test`, dominio reservado que no es buzón entregable;
el 29-nov-2026, tras declarar el dueño su correo real, se corrigió a
`fenlorastudiovisual@gmail.com` sin tocar la contraseña ni los datos.
`scripts/token-tablero.ps1 -Real` rotó el pepper, emitió la clave con `HTTP 200` y el dueño confirmó
que la interfaz cargó `0` en todos los contadores. El piloto ficticio quedó intacto con sus 3 negocios.

**verificado en código**: en ese momento `src/ui/kanban.html` no ofrecía alta de negocios; sus únicas
acciones eran `mover`, `ganar`, `perder` y `reabrir`, y el alta existía solo en `POST
/api/v1/negocios`. Esa era la razón del `0` en el tenant real.

### V.19 · Alta de negocios desde la interfaz

**verificado**: se añadió el botón `+ Nuevo negocio` a `src/ui/kanban.html` y un modal con tres campos:
título, etapa inicial (solo etapas abiertas del embudo) y valor en pesos, convertido a centavos con
`Math.round(pesos * 100)` antes de llamar `POST /api/v1/negocios`. `modal()` aceptó un campo `select`
cuyas opciones se escapan con `esc()`; en esa versión el modo ejemplo bloqueaba la acción.
`npm run ui:build`
regeneró `src/ui/pagina.generada.ts`. `166/166` pruebas en 15 archivos (una nueva), `typecheck`
limpio, `check:secrets` en verde y `wrangler deploy --dry-run` sin avisos.

**verificado en producción**: con autorización del dueño, `npm run deploy` publicó
`fa119a76-3ce5-4d46-a5a2-f3d6d7fd8c87` (`APP_VERSION=0.6.0-ui`). `GET /app` respondió `200`,
`text/html; charset=utf-8` y `Cache-Control: no-store`, con `id="nuevo"`, `+ Nuevo negocio` y la
llamada de creación presentes en el HTML servido; `GET /api/health` devolvió `ok:true` y
`version:"0.6.0-ui"`.

**NO VERIFICADO**: el alta ejecutada desde la web con datos reales; la verificación cubre código,
pruebas y despliegue, no la acción del dueño en el navegador.

### V.20 · Tablero solo con datos reales

**declarado por el dueño**: pidió eliminar «todo lo que sea modo ejemplo y modo demo» para avanzar
viendo solo lo real. Se quitaron el botón `Ver ejemplo`, la función `demo()`, sus 4 negocios y 4 etapas
inventadas, el estado `estado.demo`, los tres guardias `if (estado.demo)` y el aviso `MODO EJEMPLO`.
El avatar inicial ya no pinta datos: si no hay token, pide pegar uno. El HTML pasó de 22.494 a 20.131
caracteres generados.

**verificado**: `167/167` pruebas en 15 archivos, con una prueba nueva que exige que no aparezcan
`demo`, `ejemplo` ni `inventad` en la fuente; `typecheck` limpio, `check:secrets` en verde y
`wrangler deploy --dry-run` sin avisos.

**verificado en producción**: `npm run deploy` publicó
`e97ae406-7930-4572-bbd5-9ea6b328e49e` (`APP_VERSION=0.6.1-ui`). `GET /app` respondió `200` y
`Cache-Control: no-store`; el HTML servido no contiene `demo` ni `ejemplo`, conserva `+ Nuevo negocio`
y dice «Este tablero muestra únicamente datos reales de tu tenant». `GET /api/health` devolvió
`ok:true` y `version:"0.6.1-ui"`.

**NO VERIFICADO**: `perder` y `reabrir` con datos reales; solo se ejercitaron el movimiento entre
etapas y el cierre ganado. Tampoco se midió arrastre ni capacidad.

### V.21 · Aviso de tablero vacío corregido

**declarado por el dueño**: pegó el texto que veía en pantalla: «El tenant no tiene negocios
abiertos. Prueba con Ver cerrados o crea uno desde la API», junto con `Negocios abiertos 0` y las
cuatro etapas en `0`. El aviso era correcto en el fondo pero desactualizado: ya existía el botón
`+ Nuevo negocio`.

**verificado en Neon (solo lectura)**: `scripts/contar-negocios.mjs` consultó sin imprimir secretos y
devolvió `TENANT_REAL tenant=502c83d8-303d-453b-8165-13524fd8fee6 negocios=0 etapas=4`. El primer
intento terminó con un error de cierre del proceso de Node; se cambió `process.exit(0)` por
`process.exitCode` y la segunda ejecución terminó con código `0`. No se creó ningún negocio.

**verificado**: el aviso ahora dice «El tenant no tiene negocios abiertos. Crea uno con + Nuevo
negocio o marca Ver cerrados». Una prueba nueva exige ese texto y prohíbe `crea uno desde la API`.
`168/168` pruebas en 15 archivos, `typecheck` limpio, `check:secrets` en verde y
`wrangler deploy --dry-run` sin avisos.

**verificado en producción**: `npm run deploy` publicó
`9c456b4d-d4c6-4820-bf04-2a2bc1360e63` (`APP_VERSION=0.6.2-ui`). `GET /app` respondió `200` con
`Cache-Control: no-store`; el HTML servido contiene el texto nuevo y `+ Nuevo negocio`, y no contiene
`crea uno desde la API`, `demo` ni `ejemplo`. `GET /api/health` devolvió `ok:true` y
`version:"0.6.2-ui"`.

**NO VERIFICADO**: que el dueño haya creado ya un negocio real desde la web; el conteo en Neon sigue
en `0` hasta que lo haga.

### V.22 · CRM de ventas con clientes, y aclarándole al dueño qué se está construyendo

**declarado por el dueño**: «no sé qué es lo que vas a construir», y describió lo que necesita: CRM de
ventas, conexión con un ERP para saber qué productos hay, WhatsApp que converse y venda con ese
catálogo, bot de texto/llamadas y CRM de soporte para servicios. Respondí en lenguaje de producto, sin
jargon: lo que hay hoy es el cimiento (base, permisos y tablero), no la casa. Eligió terminar ventas
primero. El alcance de esta entrega es **solo ventas**: ERP, WhatsApp, IA y soporte quedan
**NO VERIFICADOS** y sin construir; las tablas `tickets` y `mensajes` existen en la base desde la
migración inicial, pero no tienen pantalla ni flujo operativo.

**verificado**: `+ Nuevo cliente` crea contactos con nombre, teléfono y correo mediante `POST
/api/v1/contactos`; la pantalla lista los clientes del tenant y el modal de negocio permite elegir
cuál se asocia, enviando `contacto_id`. `listarNegocios` hace `leftJoin` con `contactos` y devuelve
`contacto_id` y `contacto_nombre`, que se muestran en la tarjeta. `170/170` pruebas en 15 archivos
(dos nuevas), `typecheck` limpio, `check:secrets` en verde y `wrangler deploy --dry-run` sin avisos.

**verificado en producción**: `npm run deploy` publicó
`2cf0224c-7852-4ff4-9086-653e25bcf426` (`APP_VERSION=0.7.0-ui`). `GET /app` respondió `200` y
`Cache-Control: no-store`, con `+ Nuevo cliente`, `id="clientes"`, el chip `Clientes` y «Sin clientes
todavía» en el HTML; `GET /api/health` devolvió `ok:true` y `version:"0.7.0-ui"`.

**verificado**: la clave anterior solo tenía scopes de negocios, por lo que la pantalla nueva no
podía leer clientes. `scripts/token-ventas.ps1` sin `-Rotar` falló con `401` en los tres endpointos:
wrangler 4.156.2 no ofrece `secret get`, así que la firma vigente no se podía recuperar sin mostrarla.
Con la rotación de `TOKEN_PEPPER` ya autorizada, `-Rotar` generó y subió una firma nueva sin imprimirla,
resolvió `tenant` y `user` desde la base sin crear nada, emitió la clave con scopes de negocios y
clientes y la validó con `200` en `/api/v1/embudos`, `/api/v1/negocios` y `/api/v1/contactos`. La clave
quedó en el portapapeles; las anteriores quedaron invalidadas.

**NO VERIFICADO**: que el dueño haya pegado la clave nueva y creado un cliente y un negocio reales;
que el botón `+ Nuevo cliente` funcione de punta a punta en su navegador; ERP, WhatsApp, IA, bot de
voz y soporte siguen sin construirse.

### V.23 · Indicativos de país desplegables y moneda por país en el tablero

**declarado por el dueño**: «Necesitamos colocar los indicativos de país al crear negocio o cliente,
el indicativo con botón desplegado porque la intención es que tendremos muchísimos clientes y
negocios extranjeros». No pidió conversiones ni tarifas; este apéndice no publica ninguna.

**verificado**: `src/ui/kanban.html` define `INDICATIVOS` con 18 países (`+57` Colombia, `+1`
EE. UU./Canadá, `+52` México, `+34` España, `+51` Perú, `+56` Chile, `+54` Argentina, `+55` Brasil,
`+44` Reino Unido, `+33` Francia, `+49` Alemania, `+39` Italia, `+61` Australia, `+91` India, `+86`
China, `+81` Japón, `+82` Corea del Sur y `+971` Emiratos Árabes) y `MONEDAS` con COP, USD, EUR,
MXN, PEN, CLP, ARS, BRL, GBP e INR. El alta de cliente muestra el indicativo en un `<select>` y
guarda `${indicativo} ${numero}`; si el dueño escribe un número que empieza por `+`, se respeta tal
cual (escape para países no listados). El alta de negocio muestra el desplegable «País de la venta /
moneda», envía `moneda` en `POST /api/v1/negocios` y el desplegable de cliente incluye el teléfono
con indicativo. La tabla `negocios` no tiene columna de teléfono: el indicativo se guarda en el
cliente y `listarNegocios` lo devuelve como `contacto_telefono` para mostrarlo en la tarjeta.

**verificado**: `crearNegocio` acepta `moneda` con valor por omisión `COP` y valida exactamente tres
letras mayúsculas (`/^[A-Z]{3}$/`); no hay lógica de tasas, cambio, conversión ni factores en esa
función. La moneda se usa solo como etiqueta del valor: no se convierte entre divisas. El modal de
cierre ganado también usa el desplegable de moneda. La primera prueba de esta tanda falló por un
falso positivo: `/tasa|cambio|conversion/i` encontraba la variable `cambios` de otra función; se
limitó la comprobación al cuerpo de `crearNegocio`. Resultado final: `172/172` pruebas en 15
archivos, `typecheck` limpio, `check:secrets` en verde y `wrangler deploy --dry-run` sin avisos.

**verificado en producción**: commit `682677c`, deploy
`48e3a773-7f06-4828-8b27-a798b52872ac` (`APP_VERSION=0.7.1-ui`). `GET /app` respondió `200` con
`Cache-Control: no-store` y el HTML servido contiene `Indicativo del país`, `Colombia +57`,
`Emiratos Árabes +971`, `País de la venta / moneda`, `moneda: datos.moneda`, `numero.startsWith`,
`contacto_telefono`, `+ Nuevo cliente` y `+ Nuevo negocio`, sin `demo` ni `ejemplo`. `GET
/api/health` devolvió `ok:true` y `version:"0.7.1-ui"`.

**NO VERIFICADO**: que el dueño haya creado ya un cliente o negocio extranjero real desde su
navegador con la clave vigente; que el indicativo se vea en un teléfono guardado de verdad. ERP,
WhatsApp, IA conversacional, bots de texto/llamadas y CRM de soporte siguen sin construirse; las
tablas `tickets` y `mensajes` siguen sin pantalla ni flujo operativo. Tampoco hay tarifas de Meta ni
conversiones USD/INR/GBP/EUR a COP publicadas: no hay fuente verificada para hacerlo.

### V.24 · `token_invalido` al crear cliente: clave vieja en el navegador

**declarado por el dueño**: al intentar dar de alta un cliente apareció «No se pudo crear el cliente:
token_invalido», con `401` en `/api/v1/embudos`, `/api/v1/negocios`, `/api/v1/contactos?limite=100` y
`POST /api/v1/contactos`, además de un `404` de `favicon.ico`.

**verificado en Neon (solo metadata; nunca se leyó ni imprimió una clave)**: el tenant real
`502c83d8-303d-453b-8165-13524fd8fee6` tiene una credencial `Tablero ventas FENLORA` creada el
28-nov-2026 22:55:59, con último uso 22:56:01 y `revoked_at` vacío; la inmediatamente anterior fue
revocada a las 22:54:35. Por tanto la base sí contenía una clave activa con scopes de ventas: el
fallo no era falta de permisos ni una tabla rota, sino el valor enviado por el navegador. El tablero
lee `sessionStorage.getItem("fenlora_token")` al cargar y deja el campo precargado tras un `F5`; si
el dueño pega la clave nueva sin reemplazar la anterior, queda una cadena inválida y el guard
responde `token_invalido` (`src/lib/auth.ts`, HTTP 401).

**verificado**: `src/ui/kanban.html` añade el botón `Borrar clave` (`id="borrarToken"`), extrae
`olvidarToken()` para limpiar `sessionStorage`, el campo y el estado, y lo reutiliza en `Salir`. El
bloque de error de `cargar()` detecta `token_invalido`, borra la clave guardada y explica cómo
generar una nueva con `-Rotar`. El favicon se declara en línea (`data:,`) para no pedir un archivo
inexistente. `173/173` pruebas en 15 archivos, `typecheck` limpio, `check:secrets` en verde y
`wrangler deploy --dry-run` sin avisos.

**verificado en producción**: commit `c4074d2`, deploy `8f75a649-b2f1-4c90-9532-da08d95a1c7d`
(`APP_VERSION=0.7.2-ui`). `GET /app` respondió `200` con `Cache-Control: no-store` y sirve
`id="borrarToken"`, `Borrar clave`, la frase «La clave no sirve y la borré de este navegador»,
`Indicativo del país` y `País de la venta / moneda`. `GET /api/health` devolvió `ok:true` y
`version:"0.7.2-ui"`.

**verificado**: con la rotación de `TOKEN_PEPPER` ya autorizada se emitió una clave nueva para el
mismo tenant real; el script la validó con `200` en `/api/v1/embudos`, `/api/v1/negocios?limite=1` y
`/api/v1/contactos?limite=1` y la dejó en el portapapeles sin mostrarla. Las claves anteriores
quedaron invalidadas.

**NO VERIFICADO**: el contenido exacto de la clave que el dueño pegó (no se pidió ni se mostró) y
que ya haya creado un cliente real con la clave nueva. La causa se diagnosticó por metadata y
comportamiento del navegador, no por lectura del valor inválido. ERP, WhatsApp, IA, bots y soporte
siguen sin construirse.

### V.25 · La clave se recuerda: dejar de pedirla en cada visita

**declarado por el dueño**: «¿pero para qué necesito el token? ¿cada vez necesito poner eso??». Se le
explicó en lenguaje de negocio: es la llave que identifica al tenant `FENLORA VISUAL STUDIO` y al
usuario ante la API; sin ella cualquier visitante de la dirección podría ver y modificar clientes.
No es una contraseña nueva que se le pida por gusto, sino la credencial que ya se había emitido.

**verificado**: el tablero pasó de `sessionStorage` (se borra al cerrar la pestaña) a `localStorage`
(permanece en ese navegador). `claveGuardada = localStorage.getItem("fenlora_token") ||
sessionStorage.getItem("fenlora_token") || ""` traspasa sola la clave de la versión anterior;
`cargar()` escribe en `localStorage`, limpia la copia vieja en `sessionStorage` y, si hay clave,
`if (estado.token) void cargar()` carga el tablero sin que el dueño toque nada. `olvidarToken()`
borra ambas copias y lo usan `Borrar clave`, `Salir` y el manejo de `token_invalido`. El aviso
visible dice «La clave se guarda en este navegador y el tablero carga solo al abrirlo. No vuelvas a
pegarla». `173/173` pruebas en 15 archivos, `typecheck` limpio, `check:secrets` en verde y
`wrangler deploy --dry-run` sin avisos. No se rotó la firma en esta entrega: la clave del
portapapeles sigue siendo la vigente.

**verificado en producción**: commit `3db1dae`, deploy
`78207348-7f7a-4142-bb11-d5f547d572ff` (`APP_VERSION=0.7.3-ui`). `GET /app` respondió `200` con
`Cache-Control: no-store` y sirve `No vuelvas a pegarla`, `localStorage.getItem("fenlora_token")`,
`if (estado.token) void cargar();`, `id="borrarToken"` e `Indicativo del país`. `GET /api/health`
devolvió `ok:true` y `version:"0.7.3-ui"`.

**NO VERIFICADO**: que el dueño haya cerrado y reabierto el navegador y comprobado que no vuelve a
pedirle la clave; que ya haya creado un cliente real. ERP, WhatsApp, IA, bots y soporte siguen sin
construirse.

### V.26 · Del token visible al acceso con contraseña y doble seguridad

**declarado por el dueño**: «¿para qué necesito el token?» y, al elegir el acceso futuro,
**«Ambos, doble seguridad»**. La respuesta de negocio fue la misma: la llave servía para identificarse
ante la API, pero no debe tener que copiarla ni pegarla cada vez.

**verificado en local**: se preparó un acceso con correo y contraseña. `src/lib/passwords.ts` guarda
una huella PBKDF2-SHA-256 con sal por usuario; `src/lib/sessions.ts` emite un valor opaco de sesión,
lo guarda solo como hash con `TOKEN_PEPPER` y lo envía en una cookie `HttpOnly; SameSite=Lax; Secure`
en HTTPS. `src/routes/acceso.ts` publica `POST /api/v1/login`, `POST /api/v1/logout` y
`GET /api/v1/sesion`, todos sin scope Bearer. `guard.ts` acepta la sesión y la traduce a un
`TokenRecord` con scopes de ventas; las credenciales Bearer existentes siguen funcionando. `/app`
elige la pantalla de acceso o el tablero según la sesión y el tablero ya no contiene
`id="token"`, `Bearer`, `localStorage` ni `sessionStorage`. El OpenAPI declara las tres rutas y el
esquema `cookieAuth`. La migración `0009_login_sesiones.sql`, **aplicada en Neon el 2026-11-28 con
autorización explícita del dueño**, añadió `users.password_hash`, `users.password_updated_at` y la
tabla `sesiones` con RLS y GRANTs a `crm_app`, sin borrar ni reescribir datos. `migrate.mjs` la
registró como `aplicada 0009_login_sesiones · 15 sentencias en una transacción` y
`verificar-login-db.mjs` devolvió `VERIFICACION_LOGIN_DB_OK`. El script `scripts/clave-acceso.ps1` pide la contraseña dos veces con
`Read-Host -AsSecureString`, la pasa por stdin a `scripts/fijar-clave.mjs` y no la imprime ni la
guarda en el repo. Quedaron `181/181` pruebas en 16 archivos, `typecheck` limpio, `check:secrets` en
verde y `wrangler deploy --dry-run` sin avisos.

**verificado**: `check:rls`, ejecutado con la cadena de administrador, revisó 35 tablas con
`tenant_id` —incluida `sesiones`, con RLS y políticas S/I/U/D— y 17 funciones de plataforma. No
terminó en verde porque la conexión con `crm_app` usó una contraseña desactualizada del historial
local; por eso esa conexión sigue **NO VERIFICADA** y no se cambió ninguna credencial.

**verificado en producción**: el dueño autorizó dos deploys. El primero, commit `6f0a86a`, deploy
`707797e1-e652-477d-83af-6a93cba44f02` (`APP_VERSION=0.8.0-ui`), sustituyó el token visible por el
login con contraseña. El actual, commit `901216d`, deploy
`f974f8bd-6bf8-4e9c-a463-8f1ec0476f09` (`APP_VERSION=0.8.1-ui`), añade el ojito. El dueño confirmó
que fijó la contraseña; `verificar-password-db.mjs` comprobó huella PBKDF2 con fecha y sin sesiones
activas sin leer su valor. `verificar-produccion.mjs` devolvió `VERIFICACION_PRODUCCION_OK`: `/app`
respondió `200` con `Cache-Control: no-store`, «Entra con tu correo y contraseña», `id="email"` e
`id="password"`, sin `id="token"`, sin `Bearer`, sin `fenlora_token` ni `localStorage`, con
`ojito=true` y `ojitoFunciona=true`; `/api/health` devolvió `ok:true` y `version:"0.8.1-ui"`;
`/api/v1/sesion` respondió `401 sesion_invalida` y `/api/v1/login` con credenciales vacías
`401 credenciales_invalidas`.

**NO VERIFICADO**: un inicio de sesión real con la contraseña del dueño (no se pidió ni se leyó) y
una llamada con una clave Bearer real (la que había en el portapapeles ya no estaba). La lógica de
compatibilidad quedó cubierta por las pruebas, pero no por una llamada pública con clave real.

**NO VERIFICADO**: Cloudflare Access. El dueño eligió «Ambos», pero no hay cuenta, aplicación ni
política configurada en su panel Zero Trust. Los pasos quedaron en `README.md`: aplicación
self-hosted para `crm.fenloravisual.com`, política que permita solo su correo real y exija
One-time PIN por correo. Hasta comprobarlo desde un navegador sin sesión, no se llama «verificado».
ERP, WhatsApp, IA, bots y soporte siguen sin construirse.

### V.27 · El correo de acceso era un dato de prueba

**declarado por el dueño**: «¿y porque con ese correo???? si el correo es
fenlorastudiovisual@gmail.com???». Tenía razón: `dueno@fenloravisual.test` era el identificador
técnico sembrado por `crear-real.mjs` en el alto inicial, no un buzón entregable. El login compara
`users.email` de forma exacta, así que con el Gmail no habría entrado.

**verificado**: con autorización explícita del dueño se cambió un solo campo en Neon mediante
`scripts/cambiar-email-dueno.mjs`. `verificar-usuario-login.mjs` confirma un solo dueño activo con
correo `fenlorastudiovisual@gmail.com`, y `verificar-password-db.mjs` confirma que la huella PBKDF2
sigue guardada con fecha y sin sesiones activas, sin leer su valor. No se tocó la contraseña, no se
borraron datos y no hizo falta otro deploy: el Worker ya consulta `users.email`. Se actualizaron
`README.md`, este informe, `crear-real.mjs` y el script de verificación para que no quedara el correo
de prueba como valor vigente.

**NO VERIFICADO**: el primer inicio de sesión real del dueño con su Gmail y su contraseña. ERP,
WhatsApp, IA, bots y soporte siguen sin construirse.

### V.28 · Ojito para ver la contraseña

**pedido por el dueño**: «coloca el ojito para ver la contraseña en el login por fa».

**verificado en código**: `src/ui/acceso.html` es la única fuente; `scripts/generar-ui.mjs` regeneró
`src/ui/acceso.generada.ts`, que es lo que sirve `/app`. El botón `id="verContra"` es `type="button"`
—no dispara el `submit`— y alterna `password.type` entre `password` y `text`. Incluye `aria-label`,
`aria-pressed`, `aria-controls="password"` y dos SVG en línea sin dependencias externas; al mostrar
cambia el icono y el texto accesible a «Ocultar contraseña». Tras un login correcto o fallido se
borra el campo y se vuelve a ocultar. `test/ui.test.ts` añadió 1 prueba: `182/182` en 16 archivos,
con `typecheck` limpio, `check:secrets` en verde y `wrangler deploy --dry-run` en `0.8.1-ui`.

**verificado en producción**: con autorización explícita del dueño se hizo commit `901216d`, push y
deploy `f974f8bd-6bf8-4e9c-a463-8f1ec0476f09`. `verificar-produccion.mjs` confirmó
`VERIFICACION_PRODUCCION_OK` con `ojito=true`, `ojitoFunciona=true`, `version="0.8.1-ui"`, sin token
visible y sin `localStorage`. No se tocó la base de datos ni la contraseña.

**NO VERIFICADO**: que el dueño haya pulsado el ojito en su navegador y entrado con su contraseña.
Cloudflare Access sigue sin configurar; ERP, WhatsApp, IA, bots y soporte siguen sin construirse.

### V.29 · Causa del 401: BOM al fijar la contraseña

**declarado por el dueño**: «no entra, no funciona la contraseña», con `POST /api/v1/login` → `401`
en tres intentos desde `/app`. No envió la contraseña al chat.

**verificado**: `diagnostico-login-db.mjs` leyó solo metadata: un único usuario activo con
`fenlorastudiovisual@gmail.com`, rol `dueno`, tenant `FENLORA VISUAL STUDIO` activo con id
`502c83d8-303d-453b-8165-13524fd8fee6`, igual a `LOGIN_TENANT_ID` del Worker; huella PBKDF2 válida
de 210000 iteraciones con fecha. La ruta `login` normaliza el correo a minúsculas y compara con
`users.email`, y `verificarPassword` usa el mismo PBKDF2 sin pepper que el script de fijado, así que
el `401` apuntaba a un carácter invisible en la contraseña guardada. Se reprodujo con una cadena
ficticia: en PowerShell 5.1, `$clave | & node ...` con `$OutputEncoding=UTF8` entrega
`HEX=efbbbf616263...`, es decir, un BOM UTF-8 delante. `fijar-clave.mjs` solo recortaba el salto
final, de modo que la huella se calculó con `\uFEFF` + contraseña; al escribir solo la contraseña,
la comparación falla.

**verificado en código**: `clave-acceso.ps1` ya no usa la canalización para la contraseña. Abre el
proceso `node` con `ProcessStartInfo`, escribe `[System.Text.UTF8Encoding]::new($false).GetBytes($clave)`
en `StandardInput.BaseStream`, cierra y lee salida y errores. La prueba con la cadena ficticia dio
`HEX=616263444546474831` y `LIMPIO="abcDEFGH1"`: sin BOM y sin salto de línea. También se corrigió
el mensaje final para indicar el Gmail real. Este cambio es solo local: no requiere deploy.

**NO VERIFICADO**: el dueño aún no ha vuelto a fijar su contraseña con el script corregido ni ha
conseguido entrar. Su contraseña no se pidió ni se leyó en el chat. Si tras refijarla persiste el
`401`, el siguiente paso será comprobar si el Worker y los scripts apuntan a la misma base.

### V.30 · Causa real del 401: techo de PBKDF2 en Workers

**declarado por el dueño**: tras refijar la contraseña con el script corregido, volvió el `401`. La
huella se había actualizado a `2026-11-29T05:22:17Z` en el usuario correcto y `/api/health` mostró
base accesible (`db_latency_ms=45`).

**verificado**: `npm run acceso:diagnosticar` devolvió
`COINCIDE_exacta=true`, `COINCIDE_recortada=true` y el resto en `false`: la contraseña escrita es
exactamente la que produce la huella guardada. Por tanto el fallo estaba en la verificación dentro
del Worker. Cloudflare limita `PBKDF2` a **100.000 iteraciones** en producción
(issue `cloudflare/workerd#1346`, abierto desde 2023; aun en 2026 los intentos de 210.000 siguen
fallando). Nuestra huella usaba 210.000: `crypto.subtle.deriveBits` lanza `NotSupportedError` y el
`catch` de `verificarPassword` lo convierte en `false`, que la ruta traduce a
`401 credenciales_invalidas`. Las pruebas en Vitest usaban Node, que no aplica el techo, por eso
pasaban.

**verificado en código**: `scripts/fijar-clave.mjs` y `src/lib/passwords.ts` usan ahora 100.000
iteraciones, con `MAX_ITERACIONES_WORKERS` para rechazar huellas por encima del límite. El Worker
publicado (`0.8.1-ui`) ya acepta 100.000, así que no hace falta deploy para que el login funcione
tras refijar; el cambio de `passwords.ts` queda pendiente de publicar para no generar huellas
incompatibles en el futuro. `183/183` pruebas, `typecheck` y `check:secrets` en verde.

**declarado**: 100.000 iteraciones está por debajo de la recomendación actual de OWASP (600.000
para PBKDF2-SHA-256). Es el techo del entorno elegido; la mitigación prevista es Cloudflare Access
como segunda capa, todavía **NO VERIFICADO**. Si se necesita una KDF más fuerte, habría que mover el
login fuera de Workers o reconsiderar la plataforma.

**NO VERIFICADO**: que el dueño haya refijado con 100.000 y conseguido entrar.

### V.31 · Ingreso logrado y nuevo requerimiento declarado

**declarado por el dueño**: «listo, ya logre ingresar».

**verificado**: `diagnostico-login-db.mjs` mostró `iteraciones=100000`,
`actualizada=2026-11-29T05:31:58Z`, un solo dueño activo con `fenlorastudiovisual@gmail.com`, tenant
activo `502c83d8-303d-453b-8165-13524fd8fee6` igual a `LOGIN_TENANT_ID`, y huella con formato válido.
No se leyó ni se mostró la contraseña.

**declarado por el dueño**: además del CRM de ventas, quiere poder hacer lo que hace `crmbybluee`:
remarketing y «plantillas personlizadas de meta aprobadas para envios de mensajes masivos y cosas
así». Se registra como requerimiento de negocio, **NO VERIFICADO y NO CONSTRUIDO**: en el código no
existe integración con Meta Ads ni con WhatsApp Business Cloud API, no hay gestor de plantillas, no
hay envíos masivos, no hay segmentación para remarketing y no se ha definido qué cuenta de Meta se
usaría. **precisado por el dueño** al preguntarle: «ambos, con whatsapp api» — remarketing en Meta Ads y
envíos masivos por WhatsApp API con plantillas aprobadas. Sigue sin definirse qué cuenta de Meta se
usaría ni el alcance de cada fase. No se publican tarifas de Meta en COP ni se convierten
USD/INR/GBP/EUR a COP sin fuente verificada; la moneda solo etiqueta.

**NO VERIFICADO**: Cloudflare Access sigue sin configurarse; ERP/productos, WhatsApp, IA
conversacional, bots y CRM de soporte siguen sin construirse.

### V.32 · Orden de trabajo, deploy 0.8.2-ui y diseño de Fase 1

**declarado por el dueño**: «ok empieza» al proponer el orden
seguridad → datos → consentimiento → un canal → el otro → panel, con Fase 1 como solo diseño.

**verificado — Fase 0**: commit `a5ca7c1` pusheado y deploy autorizado
`a240f3ea-7a7a-45d3-9c4d-8792422c380d`, `APP_VERSION=0.8.2-ui`, que publica el guard de PBKDF2 a
100.000 iteraciones. `183/183` pruebas en 16 archivos, `typecheck`, `check:secrets` y
`wrangler deploy --dry-run` en verde. `node scripts/verificar-produccion.mjs` devolvió
`VERIFICACION_PRODUCCION_OK`: `/api/health` `status=200 ok=true version=0.8.2-ui estado=ok`, `/app`
`200` con `cache=no-store`, `acceso=true correo=true contrasena=true sinCampoToken=true
sinBearer=true sinClaveGuardada=true ojito=true ojitoFunciona=true`, `/api/v1/sesion` `401
sesion_invalida` y `/api/v1/login` `401 credenciales_invalidas`.

**verificado — diseño**: `DISENO-MENSAJERIA-FASE1.md` propone 9 tablas nuevas (`mensajeria_canales`,
`contacto_consentimientos`, `mensajeria_plantillas`, `mensajeria_audiencias`,
`mensajeria_audiencia_contactos`, `mensajeria_campanas`, `mensajeria_envios`, `mensajeria_eventos`,
`mensajeria_contadores`) con `tenant_id`, RLS fail-closed y GRANTs a `crm_app`; un disparador que
rechaza envíos con plantilla no aprobada o contacto en `opt_out`; seis endpoints sin envío y
criterios de aceptación. Reutiliza la idempotencia por tenant y los contadores en Neon de la
migración `0002`, sin alterar `rate_limits`. El scope `mensajeria:send` queda fuera de Fase 1.

**NO APLICADO**: no se ejecutó SQL contra Neon, no hay secretos
cargados y no existe la tabla `mensajeria_envios`. El archivo se creó después con autorización y solo
se ejecutará con autorización explícita. Las decisiones sin secretos quedan en V.33: referencia pública
de las cuentas, quién podrá enviar en Fase 3, variables permitidas de plantilla, si el cuerpo se
guarda en auditoría y si `mensajeria_whatsapp` en plan `inicio` basta. No se cambian planes ni se
habla de precios sin decisión del dueño.

**NO VERIFICADO**: Cloudflare Access; envíos reales; activación de gasto en Meta Ads; segmentación;
y el resto de proyectos (ERP, IA, bots, soporte).

### V.33 · Decisiones del dueño y visión multitenant

**declarado por el dueño**, al responder las 5 decisiones del diseño:

- Cuentas de WhatsApp Business y Meta Ads: **por crear**. La Fase 1 no carga secretos ni envía.
- Variables de plantilla: **nombre del cliente y nombre del negocio**.
- Auditoría: **solo la referencia del mensaje**, sin cuerpo con datos personales.
- Catálogo de planes: **no tocar** en la Fase 1; se mantiene `provisional_no_acordado`.
- Alcance: «este sistema debe ser multitenant, por lo tanto este sistema debemos recrearlo para
  muchos clientes y cada uno por ejemplo en el caso de las plantillas personalizadas serán
  diferentes según sus necesidades y su nicho. Lo mismo para su crm de ventas y de soporte».

**verificado**: el esquema existente (`0001_tenancy.sql`) ya usa `tenant_id` y RLS con
`app.tenant_id`, y las 9 tablas propuestas en `DISENO-MENSAJERIA-FASE1.md` repiten ese patrón, de
modo que cada tenant tendría sus propias plantillas y campañas. También es **verificado** que el
tenant real es uno solo (`502c83d8-…`) y que el diseño no crea cuentas ni secretos.

**NO CONSTRUIDO / NO VERIFICADO**: alta automática de nuevos tenants, aprovisionamiento de números
de WhatsApp y cuentas de Ads por cliente, segmentación por nicho y CRM de soporte. Se registra como
visión de producto, no como capacidad entregada. No se promete replicación de clientes sin diseño y
autorizaciones separadas.

**declarado**: en la Fase 3 podrá enviar **el dueño de cada tenant**; sin extender a `admin` ni a
`vendedor`. El scope `mensajeria:send` no se entrega en la Fase 1. No se repitió la pregunta de
precio ni la de roles de administración global.

**NO VERIFICADO**: la migración `0010` seguía sin crearse al cierre de V.33. V.34 registra su
creación; sigue sin aplicarse.

### V.34 · Archivo de migración 0010 creado

**declarado por el dueño**: «Sí, crearla» al preguntar si autorizaba convertir el diseño en
`migrations/0010_mensajeria_base.sql`, aclarando que no se ejecutaría contra Neon ni habría deploy.

**verificado**: el archivo `migrations/0010_mensajeria_base.sql` existe en el repositorio. Contiene
9 `create table if not exists`, índices, la función `crm_validar_envio_mensajeria()` con disparador
`before insert or update` sobre `mensajeria_envios`, un bloque RLS con cuatro políticas por tabla
usando `nullif(current_setting('app.tenant_id', true), '')::uuid` y un bloque de GRANTs protegido por
`to_regrole('crm_app')`. Se ajustó el diseño al patrón de `0001` (`drop policy if exists`) y `0009`
(GRANTs condicionados). Comprobación estática: 9 tablas y 3 bloques dollar-quote balanceados.
`check:secrets` en verde: ni cadenas de conexión, ni llave maestra, ni tokens.

**Ajuste antes de aplicar**: `scripts/migrate.mjs` ya envuelve cada migración en
`sql.transaction([...])`, y ninguna otra migración lleva `begin;`/`commit;`. Los del archivo 0010 se
retiraron: un `commit;` interno habría cerrado la transacción del runner antes del insert en
`crm_migrations`. Tras el ajuste, `splitStatements` devuelve 20 sentencias, 0 `begin` y 0 `commit`.

**NO APLICADO en ese momento**: no se ejecutó SQL contra Neon ni hubo deploy. V.35 registra la
aplicación autorizada y verificada.

### V.35 · Migración 0010 aplicada y verificada

**declarado por el dueño**: «sigue con la migracion», después de que se le indicara que el siguiente
paso era aplicarla con autorización explícita. Se interpretó como autorización para ejecutar la
migración, **no** para desplegar ni cargar secretos.

**verificado**: `scripts/migrate-con-historial.ps1 -Script scripts\migrate.mjs` resolvió la cadena de
administrador desde el historial local sin mostrarla y confirmó:
`aplicada 0010_mensajeria_base · 20 sentencias en una transaccion`, `11 archivos leidos, 1 aplicadas
en esta corrida`. Las migraciones `0000` a `0009` figuraban como ya aplicadas; no se reejecutaron.

**verificado**: `scripts/verificar-mensajeria-db.mjs` (solo lectura, sin secretos ni datos de
contacto) devolvió `VERIFICACION_MENSAJERIA_OK` con `TABLAS_ESPERADAS=9 TABLAS_PRESENTES=9
FALTAN=ninguna`, `RLS_ACTIVO=9/9 SIN_RLS=ninguna`, 4 políticas en cada una de las 9 tablas,
`DISPARADOR=1 FUNCION=1`, `GRANTS_CRM_APP=9/9 INCOMPLETOS=ninguno`,
`MIGRACION_REGISTRADA=true`, `MENSAJERIA_ENVIOS_FILAS=0` y `COLUMNAS_SENSIBLES=0`. `node --check`
y `check:secrets` en verde.

**NO VERIFICADO**: el disparador se comprobó como objeto (`DISPARADOR=1`), no se ejercitó con filas
de prueba: no se insertaron contactos, plantillas ni envíos. Tampoco hay endpoints, envíos reales,
secretos ni deploy. La sintaxis quedó comprobada por el motor Postgres real al aplicarse en Neon.

### V.36 · Endpoints de Fase 1 sin envío y vista previa de audiencias

**declarado por el dueño**: «si, hazlo», como autorización para implementar los endpoints de Fase 1
sin envíos reales y la vista previa de audiencias. No autorizó deploy ni carga de secretos.

**verificado en local**: hay 10 rutas nuevas bajo `/api/v1/mensajeria`: listado y creación de
plantillas, registro del cambio de estado, consulta y fijación de consentimientos, listado y creación
de audiencias, vista previa de una audiencia y listado y creación de campañas. Los scopes son
`mensajeria:read` y `mensajeria:write`; la sesión del navegador los recibe, y no existe
`mensajeria:send` en rutas, scopes ni contrato OpenAPI. Las consultas pasan por `conTenant`, las
plantillas se crean solo en borrador, la aprobación sigue la secuencia borrador → enviada →
aprobada, los componentes solo admiten `{{nombre_cliente}}` y `{{nombre_negocio}}`, y crear campaña
rechaza plantillas no aprobadas. Listar y crear campañas responden `envios_habilitados:false`.

**verificado**: `204/204` pruebas (20 nuevas en `test/mensajeria.test.ts`), `npm run typecheck`,
`npm run check:secrets` y `npx wrangler deploy --dry-run` en verde. El OpenAPI pasa de 54 a 60 paths
y las rutas de 65 a 75.

**verificado en producción**: con autorización del dueño se desplegó `ba8d794` con `APP_VERSION=0.8.3-mensajeria-f1`. El deploy devolvió `Current Version ID: 018378cf-c590-4bd5-b79b-9be1fb5f6ec3` y publicó en `crm.fenloravisual.com` y en el Worker `fenlora-crm.fenlorastudiovisual.workers.dev`.
En ambos, `/api/health` responde `ok=true` y `version=0.8.3-mensajeria-f1`; `/app` responde 200 con `Cache-Control: no-store`; `/api` lista las 10 rutas nuevas.
Las 10 rutas sin credencial responden 401 `token_invalido` y `POST /api/v1/mensajeria/envios` responde 404 `ruta_no_encontrada`: no existe ruta de envío.

**NO VERIFICADO**: no se llamaron los endpoints contra la base de producción, no se crearon
plantillas, consentimientos ni campañas reales, no hay cuentas de Meta Ads ni de WhatsApp Business
configuradas y no hay secretos cargados en el repo.

### V.37 · Fase 2 de WhatsApp: canal público y preflight sin envío

**declarado por el dueño**: WhatsApp API es el primer canal y se avanza sin envíos ni secretos.
Al construirla no autorizó despliegue; después autorizó publicar esta fase, siempre sin carga de
credenciales.

**verificado en local**: hay 3 rutas nuevas — `GET` y `POST /api/v1/mensajeria/canales` y
`POST /api/v1/mensajeria/whatsapp/preflight` — con scopes `mensajeria:read` y `mensajeria:write`;
la superficie pasa de 75 a 78 rutas y de 60 a 62 paths en OpenAPI. El registro de canal guarda
solo `cuenta_ref`, rechaza cualquier clave con forma de secreto antes de tocar la base y fuerza
`estado: "inactivo"`. El preflight reutiliza `resolverAudiencia`, comprueba plantilla aprobada,
variables declaradas, consentimiento vigente, `opt_out` y teléfono; responde recuentos sin nombres
ni teléfonos, `envios_habilitados:false`, `fase3_requerida:true` y `motivo:"fase_2_sin_envio"`.
No crea filas en `mensajeria_envios`, no llama a la API de Meta y no existe `mensajeria:send`.

**verificado**: `217/217` pruebas (13 nuevas en `test/mensajeria-whatsapp.test.ts`),
`npm run typecheck`, `npm run check:secrets` y `npx wrangler deploy --dry-run` en verde. Con
autorización del dueño se desplegó `d375e53` con `APP_VERSION=0.8.4-whatsapp-f2`; el deploy devolvió
`Current Version ID: 467a30cb-49a2-4bd8-8be2-1e18519b3701` y publicó en `crm.fenloravisual.com`
y en el Worker `fenlora-crm.fenlorastudiovisual.workers.dev`. En ambos, `/api/health` responde
`ok=true` y `version=0.8.4-whatsapp-f2`; `/app` responde 200 con `Cache-Control: no-store`; `/api`
lista las 3 rutas nuevas. Sin credencial, las 3 rutas responden 401 `token_invalido` y
`POST /api/v1/mensajeria/envios` responde 404 `ruta_no_encontrada`.

**NO VERIFICADO**: no existe la cuenta de WhatsApp Business, no se cargaron secretos y no se
ejercitaron endpoints autenticados contra datos reales. Cloudflare Access continúa sin configurar.

### V.38 · Segundo canal: Meta Ads sin gasto ni secretos

**declarado por el dueño**: quiere remarketing en Meta Ads además de WhatsApp API. La fase se
construye sin secretos, sin gasto y sin envíos. Respondió «ok, no lo daré» respecto a los secretos
en el chat.

**verificado en local**: el registro `POST /api/v1/mensajeria/canales` acepta `whatsapp` y
`meta_ads`, rechaza claves con forma de secreto y fuerza `estado: "inactivo"`. Se añade
`POST /api/v1/mensajeria/meta-ads/preflight`, que valida campaña del canal, plantilla aprobada
cuando existe, variables declaradas, audiencia con RLS, consentimiento vigente, `opt_out` y
teléfono. Devuelve recuentos sin datos personales, `envios_habilitados:false`,
`gasto_habilitado:false`, `fase3_requerida:true` y `motivo:"fase_2_sin_gasto"`. No llama a la API
de Meta, no crea audiencias externas, no activa presupuesto y no escribe `mensajeria_envios`.
La superficie pasa de 78 a 79 rutas y de 62 a 63 paths en OpenAPI.

**verificado**: `226/226` pruebas (9 nuevas en `test/mensajeria-meta-ads.test.ts`),
`npm run typecheck`, `npm run check:secrets` y `npx wrangler deploy --dry-run` en verde. La versión
local declarada es `0.8.5-meta-ads-f2`.

**verificado**: con autorización del dueño se desplegó `fc01a91` con
`APP_VERSION=0.8.5-meta-ads-f2`; el deploy devolvió
`Current Version ID: a787d15e-d5f2-4263-a757-65a2c6f1a54d` y publicó en `crm.fenloravisual.com`
y en el Worker `fenlora-crm.fenlorastudiovisual.workers.dev`. En ambos, `/api/health` responde
`ok=true` y `version=0.8.5-meta-ads-f2`; `/app` responde 200 con `Cache-Control: no-store`; `/api`
lista la ruta nueva. Sin credencial, las 4 rutas de mensajería responden 401 `token_invalido` y
`POST /api/v1/mensajeria/envios` responde 404 `ruta_no_encontrada`.

**NO VERIFICADO**: no existe la cuenta publicitaria, no se cargaron secretos y no se ejercitaron
endpoints autenticados contra datos reales. Cloudflare Access continúa sin configurar.




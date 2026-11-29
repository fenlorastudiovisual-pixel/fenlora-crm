# FENLORA CRM

CRM multi-tenant de ventas, servicio al cliente y campañas. Sistema independiente del parque
Fenlora: **Ultra Admin no es un cliente al que llamamos: es el sistema propio donde quedan alojados y
se conectan todos los sistemas del dueño.** Para el CRM es un panel que lo lee con un token de solo lectura.

El documento maestro es `PROMPT-04-CRM.md` y el informe de referencia es `ANALISIS-CRM-REFERENTES.md`.
Se construye por etapas. En local están la etapa 0 (fundaciones), la etapa 1 (tenencia y RLS), la
etapa 2 (RBAC enforcementado, idempotencia, rate limiting, rotación de credenciales, eventos
versionados, outbox con lease/backoff/DLQ, webhooks firmados y contactos 360) y la etapa 3 (embudos,
kanban, cierre con eventos, tareas, calendario y secuencias). En Neon están aplicadas `0000`–`0004`;
`0005` y `0006` están escritas y verificadas en local. El Worker desplegado sigue en la versión anterior.

## Puesta en marcha

```powershell
cd "D:\datos\Desktop\FENLORA VISUAL STUDIO\FENLORA-CMR"
npm install
Copy-Item .dev.vars.example .dev.vars   # y rellenar con valores de desarrollo
```

Los secretos van en `.dev.vars` (local) y en `wrangler secret put` (producción). **Nunca en
`wrangler.toml`, nunca en el repo, nunca en un chat.**

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run dev` | Worker local en `http://127.0.0.1:8787` |
| `npm run typecheck` | TypeScript sin emitir |
| `npm run test` | Vitest: 159 pruebas en 14 archivos, incluidas contactos 360, etapa 3, la validación de UUID, la corrección del cierre, las puertas de los scripts y la migración 0008 aplicada de la Etapa 4 |
| `npm run check:etapa3` | `scripts/verificar-etapa3.mjs`, recorrido de punta a punta en tu terminal: crea un tenant de prueba, emite un token temporal, comprueba el kanban, verifica la cadena de auditoría de la Etapa 4 y revoca el token |
| `npm run diag:cierre` | `scripts/diagnosticar-cierre.mjs`, diagnóstico del cierre en tu terminal: prueba la función SQL como dueño y como `crm_app`, y la inserción en la outbox, sin imprimir secretos |
| `npm run check:secrets` | CI: falla si hay cadena de conexión, `x-admin-key` o un secreto en `[vars]` |
| `npm run ui:build` | Convierte `src/ui/kanban.html` en el módulo TS que sirve el Worker; una sola fuente de la interfaz |
| `npm run db:migrate` | `scripts/migrate.mjs`, aplica `migrations/*.sql` con `DATABASE_ADMIN_URL` (etapas 0–3) |
| `npm run check:rls` | CI: exige RLS y políticas SELECT/INSERT/UPDATE/DELETE en cada tabla con `tenant_id`, revisa GRANTs y `SECURITY DEFINER` de las diecisiete funciones de plataforma, y prueba el aislamiento real |
| `npm run db:token` | `scripts/issue-token.mjs`, emite y revoca credenciales con scopes |
| `npm run deploy` | `wrangler deploy` |

`check:rls` y `db:migrate` leen `DATABASE_ADMIN_URL` de la variable de entorno del comando, no de un
binding del Worker: **el rol dueño nunca llega a la aplicación.**

## Rutas expuestas hoy

El contrato completo está en `openapi/openapi.yaml`.

| Ruta | Credencial | Estado |
|---|---|---|
| `GET /api/health` | ninguna | vive; con la base caída responde 200 y `status: "degraded"` con el motivo |
| `GET /api/status` | `status:read` | siete dimensiones separadas; lo no medible es `unknown` con `reason`, nunca `0` |
| `POST /api/v1/provision` | `tenant:admin` | alta idempotente de negocio; token de **usuario** del worker de suscripciones |
| `POST /api/v1/suspend` · `/resume` · `/deprovision` | `tenant:admin` | baja lógica; nunca borra filas |
| `GET /api/businesses` · `/api/businesses/{external_ref}` | `businesses:read` | contadores agregados, sin datos personales |
| `GET /api/metrics` | `metrics:read` | lo no medido sale `null` con `reason`, nunca `0` |
| `GET /api/usage` | `usage:read` | consumo por recurso y fuente (`medido`/`simulado`/`no_medido`) |
| `POST /api/v1/contactos` | `contacto:write` | primera escritura de dominio: RBAC, `Idempotency-Key` y 429 con `Retry-After` |
| `GET /api/v1/contactos` · `/{id}` · `/{id}/historial` · `/duplicados` · `/exportar` | `contactos:read` | Etapa 2: listado paginado, ficha 360, historial, duplicados y exportación |
| `PATCH /api/v1/contactos/{id}`; `POST /importar` · `/fusionar` · `/fusionar/revertir` · `/{id}/etiquetas` · `/{id}/campos` | `contactos:write` | Etapa 2: edición, lote acotado, fusión reversible, etiquetas y campos tipados |
| `GET` y `POST /api/v1/empresas` · `/etiquetas` · `/campos` | `contactos:read` / `contactos:write` | Etapa 2: alta, listado y ficha de empresas; catálogos del tenant |
| `GET /schemas/events/v1/{tipo}.json` | ninguno | Etapa 2: esquema público de los 14 eventos versionados |
| `POST /api/v1/tokens/rotate` · `/revoke` | `tenant:admin` | rotación en una transacción y revocación acotada al tenant |
| `POST /api/v1/webhooks/endpoints` | `eventos:write` | alta de destino HTTPS; el secreto de firma no se guarda en la base |
| `POST /api/v1/webhooks/inbound` | ninguno; HMAC | recepción firmada, `event_id` repetido = `duplicado:true`; nace `off` |
| `POST /api/v1/outbox/relay` | `eventos:write` | lote con lease de 120 s, backoff `min(2^n, 86400)` y DLQ en el intento 10 |
| `GET /api/v1/outbox/metrics` | `eventos:read` | pendientes, en proceso y profundidad de DLQ |
| `GET` y `POST /api/v1/embudos`; `GET /{id}`; `POST /{id}/etapas`; `PATCH /{id}/etapas/{etapaId}` | `negocios:read` / `negocios:write` | Etapa 3: embudos múltiples y etapas con probabilidad; sin etapas inventadas por defecto |
| `GET` y `POST /api/v1/motivos-perdida` | `negocios:read` / `negocios:write` | Etapa 3: catálogo de motivos del tenant |
| `GET` y `POST /api/v1/negocios`; `GET /{id}`; `PATCH /{id}/etapa`; `GET /{id}/movimientos` | `negocios:read` / `negocios:write` | Etapa 3: kanban paginado, resumen por etapa, historial y movimientos en una transacción |
| `POST /api/v1/negocios/{id}/ganar` · `/perder` · `/reabrir` | `negocios:write` | Etapa 3: ganar exige valor y publica `deal.won`; perder exige motivo, publica `deal.lost` y detiene secuencias; reabrir conserva el historial |
| `GET` y `POST /api/v1/actividades`; `POST /{id}/completar`; `GET /api/v1/calendario` | `actividades:read` / `actividades:write` | Etapa 3: "mis tareas", vencidas y calendario UTC; sin sincronización externa implementada |
| `GET` y `POST /api/v1/secuencias`; `POST /{id}/pasos` · `/{id}/inscribir`; `GET /{id}/inscripciones`; `POST /secuencias/inscripciones/{id}/detener` | `negocios:read` / `negocios:write` | Etapa 3: pasos con desfase en días, materialización y detención al cerrar |

Toda respuesta lleva `x-trace-id` y `x-ratelimit-scope`. Cuando hay tenant y el contador está activo,
también lleva `x-ratelimit-limit`, `x-ratelimit-remaining` y `x-ratelimit-reset`. Los topes por defecto
son 60 escrituras y 300 lecturas por minuto y se pueden cambiar con `RATE_LIMIT_WRITES` y
`RATE_LIMIT_READS`. Los kill switches `FEATURE_OUTBOX_RELAY`, `FEATURE_WEBHOOKS_SALIENTES`,
`FEATURE_WEBHOOKS_ENTRANTES`, `FEATURE_IDEMPOTENCIA`, `FEATURE_RATE_LIMIT` y
`FEATURE_ROTACION_TOKENS` aceptan `on`/`off` sin deploy; los tres canales de eventos empiezan `off`.
Ningún flag sustituye a scopes ni a la matriz RBAC.

Los eventos viajan en un envelope versionado (`event_id`, `event_version`, `tenant_id`, `type`,
`occurred_at`, `schema_url`, `data`). La firma es `v1=<HMAC-SHA256>` sobre `${timestamp}.${cuerpo}`,
con `x-fenlora-kid` para rotar secretos y tolerancia de 300 s. `schema_url` apunta a
`/schemas/events/v1/{tipo}.json`: **implementado en la Etapa 2** para los 14 tipos; **NO VERIFICADO en
producción** hasta que se despliegue esa versión.

La tenencia y los topes iniciales quedan persistidos en `0001_tenancy.sql`; el dueño **confirmó** el
28-nov-2026 las funciones y los topes de `inicio`, `pro` y `equipo`, y la migración `0004_catalogo_confirmado.sql`
pasó la provenance a `'confirmado_dueno_2026-11-28'`. El nombre y el precio los decide el dueño y están
**NO VERIFICADOS** en este CRM: nadie factura con esos valores. Ultra Admin es el sistema propio donde
se gestionan y desde donde el CRM es leído; no es un tercero que fija tarifas. Las tarifas de Meta en COP
continúan **NO VERIFICADAS** y no aparecen en el contrato.

## Credenciales del panel

El token de servicio `Ultra Admin` se emite con scopes de solo lectura. El script rechaza la emisión si
a un token de servicio le figura un scope de escritura, y en tiempo de ejecución una fila con ese
problema queda inhabilitada. La clave se muestra **una sola vez** y se pega en el gestor de secretos de
Ultra Admin.

```powershell
cd "D:\datos\Desktop\FENLORA VISUAL STUDIO\FENLORA-CMR"
$env:DATABASE_ADMIN_URL = "<cadena de dueño>"
$env:TOKEN_PEPPER = "<32 bytes aleatorios>"
node scripts/issue-token.mjs --name "Ultra Admin" --kind service --scopes "health:read,status:read,businesses:read,metrics:read,usage:read,eventos:read"
```

Para un token de **usuario** (las rutas de negocio exigen rol resuelto en `users`) hay que crear antes
la fila de usuario y pasar ambos UUID. El rol sale de `users`, no del token:

```powershell
node scripts/issue-token.mjs --name "Dueno FENLORA" --kind user `
  --scopes "contacto:write,contactos:read,contactos:write,negocios:read,negocios:write,actividades:read,actividades:write,eventos:write,eventos:read,tenant:admin" `
  --tenant-id "<uuid del tenant>" --user-id "<uuid de la fila en users>"
```

## Estado de ejecución (verificado el 28 de noviembre de 2026)

- **verificado**: migraciones `0000`–`0004` aplicadas en Neon. `0004_catalogo_confirmado` se aplicó en
  4 sentencias dentro de una transacción. `npm run check:rls` terminó en verde con 19 tablas
  (`S1/I1/U1/D1`), 17 funciones de plataforma, rol `crm_app` sin superusuario, sin `BYPASSRLS` y sin
  propiedad de tablas, y aislamiento A=1/B=0. Se corrigió la puerta: en `pg_policy.polcmd`, UPDATE se
  codifica como `w`, no como `u`; hay prueba de regresión.
- **verificado**: `npm run typecheck` limpio y `npm run test -- --reporter=dot` **151/151 en 13
  archivos** después de la Etapa 3 (Etapa 2: 129/129 en 12; cierre del catálogo: 117/117 en 11).
  `scripts/verificar-etapa3.mjs` pasó `node --check` y está cubierto por pruebas de guardarraíl; su
  ejecución contra producción está **NO VERIFICADA** hasta que lo corras en tu terminal.
- **verificado**: 12 secretos presentes en el Worker (`npx wrangler secret list`): `DATABASE_URL`,
  `TOKEN_PEPPER`, cuatro de firma de webhooks y seis flags.
- **verificado**: token de servicio `Ultra Admin` emitido con scopes de solo lectura; la clave se guardó
  fuera del repo y aparece una sola vez.
- **verificado**: `crm.fenloravisual.com` dado de alta como *custom domain* de `fenlora-crm`, con
  certificado emitido y DNS resolviendo a Cloudflare.
- **verificado**: flags con valor explícito; canales de eventos `off`, e idempotencia, límite de tasa y
  rotación de tokens `on`.
- **verificado**: el dueño confirmó funciones y topes de `inicio`, `pro` y `equipo`; la migración `0004`
  está aplicada en Neon y la provenance persistida es `confirmado_dueno_2026-11-28`. Nombre y precio los
  decide el dueño y están **NO VERIFICADOS**. No se requirió redeploy: ningún endpoint consume aún esa
  provenance en tiempo de ejecución; en ese momento el Worker seguía en `b8c8dcf5-…`.
- **verificado**: `npm run deploy` publicó `fenlora-crm` en `crm.fenloravisual.com` y en
  `https://fenlora-crm.fenlorastudiovisual.workers.dev`; versión `b8c8dcf5-21d9-444f-a50a-c93a0a69fb5c`.
- **verificado**: `GET https://crm.fenloravisual.com/api/health` responde `200` con
  `status: "ok"`, `version: 0.3.0-etapa2-p1` y `db_latency_ms` medido. Sin token,
  `GET /api/v1/outbox/metrics` responde `401 {"ok":false,"error":"token_invalido"}`: la puerta de
  autenticación está activa en producción.
- **verificado**: el dueño autorizó el deploy y `npm run deploy` publicó la Etapa 3 con `APP_VERSION`
  `0.4.0-etapa3` y **Current Version ID** `b1975b72-adfe-4380-8ba7-c628a069cdba` en
  `crm.fenloravisual.com` y en `fenlora-crm.fenlorastudiovisual.workers.dev`.
- **verificado**: tras el deploy, `GET /api/health` responde `200` con `status: "ok"`,
  `version: 0.4.0-etapa3` y `db_latency_ms` medido. Los esquemas `deal.won` y `deal.lost` responden
  `200` y un tipo inexistente `404`. Las rutas nuevas (`/embudos`, `/negocios`, `/actividades`,
  `/calendario`, `/secuencias` y `/ganar`) responden `401` sin token, mientras una ruta inexistente
  responde `404`: el enrutamiento y la puerta de autenticación están activos en producción.
- **verificado**: la primera corrida de `check:etapa3` falló al crear etapas. Causa raíz reproducida en
  local: el regex de UUID de `src/routes/embudo.ts` tenía `[89ab]` duplicado en el último grupo y
  exigía 13 caracteres, por eso **`POST /api/v1/embudos` funcionaba** (no valida UUID en el cuerpo)
  pero **`POST /api/v1/embudos/{id}/etapas` devolvía `400 parametros_invalidos`**. Corregido; el
  manejador acepta el UUID y el cuerpo exactos del script y hay guardarraíles sobre los siete regex de
  UUID del proyecto. La corrección está **verificada en local y desplegada**, y el recorrido completo
  se repitió después con éxito en la terminal del dueño.
- **verificado**: la segunda corrida de `check:etapa3` pasó 23 comprobaciones seguidas (embudos,
  etapas, kanban ponderado, movimientos, tareas vencidas, calendario, secuencias) y falló en
  `POST /api/v1/negocios/{id}/ganar` con `503 base_inaccesible`. El token se revocó al final. Se añadió
  `npm run diag:cierre` para localizar si el fallo está en la función SQL, en los permisos de
  `crm_app` o en la outbox.
- **verificado**: `diag:cierre` devolvió `42703 column "p_valor" does not exist` al llamar
  `crm_cerrar_negocio` como dueño y como `crm_app`, mientras el insert en `eventos_outbox` respondió
  `OK`. Causa raíz: la función de `0006` escribía `p_valor` en el historial y en la bitácora, pero el
  parámetro declarado es `p_valor_cents`. Corregido en `0006` y en la nueva migración
  `0007_cierre_valor_cents.sql`, con guardarraíles.
- **verificado**: el dueño autorizó y aplicó `0007_cierre_valor_cents.sql` en Neon (`3 sentencias en
  una transacción`). La tercera corrida de `check:etapa3` pasó las 23 comprobaciones previas y también
  `POST /api/v1/negocios/{id}/ganar` `200`, `deal.won` en la outbox y `GET /api/v1/negocios/{id}`
  `200`. El token se revocó al final. No hubo redeploy: el Worker no cambió.
- **verificado**: la aserción del script leyó `valor_cents` donde la ficha Drizzle devuelve
  `valorCents`, así que se detuvo antes de `reabrir` y `perder` y no imprimió
  `VERIFICACION_ETAPA3_OK`. Corregido y publicado (`cb3e390`).
- **verificado**: el dueño repitió `check:etapa3` con el script corregido. Todas las comprobaciones
  respondieron `OK`, incluidas `ganar` `200` con `deal.won`, la ficha con el valor final, `reabrir`
  `200` con el aviso de efecto no medido y `perder` `200` con `deal.lost`. El script terminó con
  `VERIFICACION_ETAPA3_OK`; el token temporal se revocó al final y el tenant de prueba quedó en Neon.
- **verificado**: el dueño autorizó el redeploy de la corrección. `npm run deploy` publicó la versión
  `73c8972f-5ddc-4f02-80fd-e3e60c7c343b` con `APP_VERSION` `0.4.1-etapa3`. `GET /api/health` responde
  `200` con `status: "ok"` y esa versión; esquemas `deal.won`/`deal.lost` `200`, inexistente `404`,
  rutas nuevas `401` sin token y ruta inexistente `404`.
- **verificado**: con un token de servicio temporal emitido en la terminal del dueño, el mismo endpoint
  respondió `200` con `{"ok":true,"outbox":{"dlq_depth":0,"en_proceso":0,"pendientes":0,"por_estado":{}}}`.
  El token se revocó en la misma corrida (`Revocadas 1 credenciales de "Ultra Admin curl check"`).
- **verificado**: Etapa 4 aplicada en Neon el 2026-11-28 con autorización del dueño. El dueño pegó
  las **28 sentencias** de `migrations/0008_auditoria_encadenada.sql` en el editor SQL de Neon y
  obtuvo `Statement executed successfully`; `npm run db:migrate` la encontró `ya aplicada` en
  `crm_migrations` (`9 archivos leidos, 0 aplicadas en esta corrida`). No hubo redeploy: el Worker no
  cambió. Incluye cadena SHA-256 sobre `audit_log`, `field_audit` como convención sobre esa misma
  tabla, `legal_hold`, `retencion_politicas` sin días fijos y sin purga automática.
- **verificado**: `npm run check:rls` en la terminal del dueño: **34 tablas** con `tenant_id`, todas
  con `rls=true` y políticas `S1/I1/U1/D1` (incluidas `legal_hold` y `retencion_politicas`, con
  `Dfalse/Tfalse`), **17 funciones de plataforma** verificadas, rol `crm_app` sin superusuario ni
  propiedad de tablas, aislamiento medido A=1/B=0 y `check-rls en verde`. La cifra anterior de
  **26 tablas y 20 funciones** era **declarada** y quedó corregida por la salida real.
- **verificado**: `npm run check:etapa3` en la terminal del dueño: las mismas comprobaciones de la
  Etapa 3 con `VERIFICACION_ETAPA3_OK` y, nuevo para la Etapa 4, `OK la cadena de auditoría quedó
  íntegra` sobre el tenant de prueba `16d2cfc1-0128-4e13-9485-d193926cb197`. El token temporal fue
  revocado; el tenant de prueba permanece en Neon.
- **verificado en local**: Etapa 2 · Contactos 360: `migrations/0005_contactos360.sql`, espejo Drizzle,
  20 rutas nuevas, esquemas de los 14 eventos y OpenAPI válido por parser (31 paths, sin claves
  duplicadas). La fusión es lógica y reversible; el duplicado se marca, nunca se borra. La importación
  está acotada a 500 filas por llamada; no se afirma rendimiento ni capacidad global.
- **verificado en local**: Etapa 3 · Embudo y actividades: `migrations/0006_embudo_actividades.sql`,
  espejo Drizzle, 25 rutas nuevas, cierre con `deal.won`/`deal.lost` y evento en la misma transacción,
  movimientos de etapa, tareas, calendario UTC y secuencias que se detienen al cerrar. El OpenAPI
  vuelve a validarse con parser: 51 paths y 62 métodos sin claves duplicadas. `npm run check:secrets`,
  `git diff --check` y `wrangler deploy --dry-run` pasaron en local; el dry-run **no publicó nada**.
  `APP_VERSION` local queda declarada en `0.4.0-etapa3`. No se afirma latencia ni capacidad.
- **verificado**: el dueño confirmó el 2026-11-28, sin pegar secretos en el chat, que
  `npm run db:migrate` y `npm run check:rls` terminaron en verde en su terminal (provenance:
  confirmación directa del dueño). Las Etapas 2 y 3 quedaron desplegadas en la versión indicada arriba.
- **verificado en local**: interfaz visible del tablero. `src/ui/kanban.html` es autocontenido (CSS y
  JS en el mismo archivo, sin CDN) y `npm run ui:build` lo convierte en `src/ui/pagina.generada.ts`.
  El Worker sirve ese HTML en `GET /app` antes del router de API, sin exigir token para descargarlo;
  el token se pega en la pantalla y vive solo en `sessionStorage`. Habla con los endpoints ya
  verificados (`/api/v1/embudos`, `/api/v1/negocios`, alta, mover, ganar, perder y reabrir). Su primera
  versión incluía un modo ejemplo con datos inventados; **eliminado en `0.6.1-ui`** a petición del
  dueño: hoy solo muestra datos del tenant. `typecheck` limpio, **173/173 en 15 archivos** y
  `wrangler deploy --dry-run` sin avisos.
- **verificado**: despliegue del tablero con autorización del dueño. `npm run deploy` publicó primero
  `a155a6d8-a9c3-4903-92e8-e8464e91d384` (`APP_VERSION=0.5.0-ui`) y, tras corregir el sufijo COP,
  `975cb861-be38-4c68-b0ab-8971c64dd1af` (`APP_VERSION=0.5.1-ui`). `GET /app` responde
  `HTTP/1.1 200 OK`, `Content-Type: text/html; charset=utf-8` y `Cache-Control: no-store`, y el HTML
  servido contiene `FENLORA CRM · Tablero`. `GET /api/health` responde `ok:true`, `status:"ok"`,
  `version:"0.5.1-ui"` y `db_latency_ms:246` medido en esa llamada. La página se abrió en el navegador
  sin errores de consola: en esa versión inicial el resumen del modo ejemplo mostraba `$ 75.500 COP`
  y `$ 37.900 COP`, marcados como datos inventados. No se pegó ningún token en el chat ni en el repo.
- **declarado por el dueño**: tablero cargado con datos reales del tenant piloto el 2026-11-28, sin
  pegar la clave en el chat. Mostró 3 negocios etiquetados `(FICTICIO)` repartidos en 4 etapas, con
  total `$ 5.450.000 COP` y ponderado `$ 2.110.000 COP`; ambas cifras cuadran aritméticamente con los
  valores y probabilidades de etapa (20% / 40% / 60%). La clave se emitió con
  `scripts/token-tablero.ps1 -Piloto` y se validó contra la API con `HTTP 200`; ese mismo comando creó
  el piloto con `scripts/crear-piloto.mjs` y rotó `TOKEN_PEPPER` en el Worker con autorización del
  dueño (valor nunca mostrado ni guardado en el repo).
- **declarado por el dueño**: escritura verificada en el tablero. Movió `Lenteo · renovación anual
  (FICTICIO)` de `Nuevo` a `Negociación` con el desplegable «Mover a…». La tarjeta pasó a `80% según
  etapa`, `Nuevo` quedó en `0`, `Negociación` mostró `1 · $ 960.000 COP` y el ponderado subió de
  `$ 2.110.000 COP` a `$ 2.830.000 COP`, sin cambiar el total de `$ 5.450.000 COP`. El
  `PATCH /api/v1/negocios/{id}/etapa` quedó así **verificado** por la respuesta de la API y por la
  recarga posterior.
- **declarado por el dueño**: cierre ganado verificado. Cerró `Lenteo · renovación anual (FICTICIO)`
  con `valor_cents=120000000` y `moneda=COP` desde el modal «Cerrar negocio ganado». Los abiertos
  bajaron a `2`, el total a `$ 4.250.000 COP` y el ponderado a `$ 1.870.000 COP`; `Negociación`
  quedó en `0` y la tarjeta apareció como **GANADO** al marcar «Ver cerrados». El `POST
  /api/v1/negocios/{id}/ganar` quedó **verificado** por la respuesta de la API, que también devolvió
  el evento `deal.won` registrado en la outbox (no visible en la interfaz).
- **declarado por el dueño**: primer nicho elegido, **estudios y productoras visuales**, por ser su
  propio rubro y coincidir con el lenguaje del piloto. Quedó **verificado** en el tenant piloto con
  `scripts/marcar-nicho.mjs`: `NICHO_OK ... niche=estudios-productoras-visuales filas=1`, escrito en
  `tenants.niche_id`. El tenant sigue siendo **FICTICIO**: no se inventó un nombre comercial ni se
  creó un tenant real sin ese dato del dueño. Los «22 paquetes de nicho» siguen **NO VERIFICADOS**.
- **declarado por el dueño**: tenant real creado con el nombre que eligió, **FENLORA VISUAL STUDIO**,
  nicho `estudios-productoras-visuales`, un embudo `Ventas FENLORA` y las 4 etapas acordes, con
  **0 negocios**. `scripts/token-tablero.ps1 -Real` emitió su clave con `HTTP 200` y el dueño confirmó
  que la web cargó `0` en todo. El plan quedó en `inicio` y `users.email` en
  `dueno@fenloravisual.test` (dominio reservado, no buzón entregable), corregido el 29-nov-2026 a `fenlorastudiovisual@gmail.com` tras declaración del dueño: valores técnicos provisionales,
  no decisiones de negocio. El piloto ficticio sigue intacto y requiere su propia clave.
- **verificado**: alta de negocios desde la interfaz. El botón `+ Nuevo negocio` abre un modal con
  título, etapa inicial (solo etapas abiertas del embudo) y valor en pesos; la interfaz lo convierte a
  centavos con `Math.round(pesos * 100)` y llama `POST /api/v1/negocios`, luego recarga. No hay modo
  ejemplo: sin token no se opera. `173/173` pruebas en 15 archivos, `typecheck` limpio,
  `check:secrets` en verde y `wrangler deploy --dry-run` sin avisos. **NO VERIFICADO**: el alta
  ejecutada con datos reales desde la web; lo verificado es el código y el despliegue.
- **verificado en Neon (solo lectura)**: `node scripts/contar-negocios.mjs` consultó el tenant real
  `502c83d8-303d-453b-8165-13524fd8fee6` cuando el dueño reportó el aviso de tablero vacío:
  `negocios=0 etapas=4`. El script lee la cadena del historial local sin imprimirla.
- **declarado por el dueño**: pidió dejar el CRM de ventas como primer paso, con clientes y negocios,
  antes de conectar ERP, WhatsApp o soporte. **verificado**: la pantalla ya permite `+ Nuevo cliente`
  (nombre, teléfono o WhatsApp y correo), lista los clientes del tenant y permite elegir cuál va en
  cada negocio; `GET /api/v1/negocios` devuelve `contacto_id` y `contacto_nombre` para mostrarlo en la
  tarjeta. **NO VERIFICADO**: que el dueño ya haya creado un cliente o un negocio desde la web.
- **declarado por el dueño**: habrá muchos clientes y negocios extranjeros, y pidió el indicativo del
  país en un botón desplegable al dar de alta cliente o negocio. **verificado**: `+ Nuevo cliente`
  ofrece 18 indicativos (de `+57` Colombia a `+971` Emiratos Árabes), compone el teléfono como
  `+código número` y permite escribir `+código` directamente si el país no está en la lista.
  `+ Nuevo negocio` ofrece un desplegable de país/moneda (COP, USD, EUR, MXN, PEN, CLP, ARS, BRL,
  GBP, INR), valida código de 3 letras en mayúsculas y guarda la moneda elegida; la tarjeta muestra
  el teléfono del cliente con su indicativo. `negocios` no tiene columna propia de teléfono: el
  indicativo vive en el cliente. No hay conversión ni tasas: la moneda solo etiqueta el valor.
  **NO VERIFICADO**: el alta real de un cliente o negocio extranjero desde el navegador.
- **verificado**: `powershell -ExecutionPolicy Bypass -File "…\scripts\token-ventas.ps1" -Rotar`
  rotó `TOKEN_PEPPER` (valor nunca mostrado), resolvió el tenant real desde la base sin crear uno,
  emitió una clave con scopes de negocios y clientes y la validó con `200` en `/api/v1/embudos`,
  `/api/v1/negocios` y `/api/v1/contactos`. La clave quedó en el portapapeles. Las claves anteriores
  quedaron invalidadas por la rotación; **NO VERIFICADO**: el alta de cliente ejecutada con esa clave.
- **declarado por el dueño**: al crear un cliente apareció `token_invalido` y `401` en los tres
  endpointos del tablero. **verificado en Neon (solo metadata, sin claves)**: existía una credencial
  activa del tenant real creada el 28-nov-2026 22:55:59, con último uso 22:56:01 y sin revocar, además
  de una anterior revocada 22:54:35. Es decir, la base sí tenía una clave válida; el fallo venía de la
  clave que enviaba el navegador. El tablero guarda la clave en `sessionStorage` y la deja precargada
  al recargar, así que pegar una clave nueva sin borrar la anterior deja una cadena inválida.
  **verificado**: el tablero ahora tiene el botón `Borrar clave`, borra la clave guardada cuando el
  servidor responde `token_invalido` y muestra cómo generar una nueva; el `404` de `favicon.ico` se
  silencia con un icono en línea. **NO VERIFICADO**: cuál fue exactamente el texto pegado ni que el
  dueño ya haya creado un cliente con la clave nueva.
- **declarado por el dueño**: «¿para qué necesito el token? ¿cada vez necesito poner eso?».
  **verificado**: la clave ahora se guarda en `localStorage` del navegador (antes solo en la pestaña),
  se traspasa automáticamente la clave de la versión anterior si existía en `sessionStorage`, y el
  tablero se carga solo al abrir la página cuando hay clave guardada. El aviso dice «No vuelvas a
  pegarla» y `Salir` sigue borrándola. El token es la credencial que identifica al tenant y al usuario
  ante la API: sin ella cualquier visitante podría operar el CRM. **NO VERIFICADO**: que el dueño haya
  comprobado en su navegador que no tiene que volver a pegarla tras cerrar y reabrir.
- **verificado en local, NO VERIFICADO en producción**: se preparó el relevo de esa clave visible por
  un acceso con correo y contraseña. La contraseña se guarda solo como huella PBKDF2; la sesión viaja
  en una cookie `HttpOnly` y el navegador ya no ve ni guarda claves. `/app` servirá la pantalla de
  acceso cuando no haya sesión y el tablero cuando la haya. Las claves Bearer siguen funcionando.
  Quedaron `181/181` pruebas en 16 archivos, `typecheck` limpio, `check:secrets` en verde y
  `wrangler deploy --dry-run` sin avisos. **verificado**: la migración `0009` se aplicó en Neon con
  autorización del dueño; `verificar-login-db.mjs` confirmó columnas, tabla, RLS y GRANTs.
  **verificado**: la contraseña quedó fijada (`VERIFICACION_PASSWORD_DB_OK`, valor no leído), el
  código se desplegó como `0.8.0-ui` y `VERIFICACION_PRODUCCION_OK` confirmó `/app` y `/api/health`.
  **NO VERIFICADO**: un login real con tu contraseña, una llamada con clave Bearer real y la conexión
  con `crm_app`: `check:rls` revisó la forma de 35 tablas y 17 funciones con la cadena de
  administrador, pero no terminó en verde porque la contraseña guardada en el historial local está
  desactualizada.
- **verificado**: el dueño declaró que su correo real es `fenlorastudiovisual@gmail.com` y autorizó
  corregir el dato de prueba. `users.email` se actualizó en Neon con `cambiar-email-dueno.mjs`;
  `verificar-usuario-login.mjs` confirma un solo dueño activo con ese correo y
  `verificar-password-db.mjs` confirma que la huella sigue válida. No hizo falta otro deploy: el
  Worker ya compara con `users.email`.
- **verificado**: diagnóstico del `401` en `/api/v1/login`. `diagnostico-login-db.mjs` confirmó un
  solo dueño activo con ese Gmail, tenant `502c83d8-…` activo e igual a `LOGIN_TENANT_ID` del Worker,
  huella PBKDF2 de 210000 iteraciones con fecha. La causa fue el fijado: en PowerShell 5.1,
  `$clave | node` antepone un BOM UTF-8 (`EF BB BF`) al escribir en un proceso nativo; se reprodujo
  con una cadena ficticia (`HEX=efbbbf616263...`) y la huella quedó calculada con ese carácter
  invisible. `clave-acceso.ps1` ahora escribe los bytes exactos en `StandardInput.BaseStream` sin
  BOM ni salto de línea; la prueba ficticia dio `HEX=616263...`. Para comparar la contraseña del
  navegador con la huella sin mostrarla ni escribirla en el chat: `npm run acceso:diagnosticar`
  (`scripts/diagnosticar-clave.ps1` + `verificar-clave-db.mjs`) imprime solo `COINCIDE_*` booleanos.
  **NO VERIFICADO**: el dueño aún no
  ha vuelto a fijar su contraseña con el script corregido ni ha entrado; no se le pidió ni se leyó su
  contraseña en el chat.
- **verificado**: causa raíz del `401` con contraseña correcta (`COINCIDE_exacta=true` en el
  diagnóstico). Cloudflare Workers limita PBKDF2 a **100.000 iteraciones** en producción
  (`workerd#1346`, abierto desde 2023): con 210.000, `crypto.subtle.deriveBits` lanza
  `NotSupportedError` y `verificarPassword` devuelve `false`. `fijar-clave.mjs` y `passwords.ts` usan
  ahora 100.000 y el Worker publicado ya acepta ese valor, así que basta refijar la contraseña; el
  cambio de `passwords.ts` queda pendiente de deploy para que no se generen huellas sobre el límite.
  **declarado**: 100.000 está por debajo de la guía OWASP (600.000 para PBKDF2-SHA-256); es el techo
  del entorno y la segunda capa prevista es Cloudflare Access, aún **NO VERIFICADO**.
- **declarado por el dueño**: primer ingreso real conseguido con `fenlorastudiovisual@gmail.com` y su
  contraseña. **verificado**: `diagnostico-login-db.mjs` muestra `iteraciones=100000`,
  `actualizada=2026-11-29T05:31:58Z`, un único dueño activo y el tenant del Worker coincidente; el
  valor de la contraseña no se leyó ni se mostró.
- **declarado por el dueño**: quiere que el CRM cubra lo que hace `crmbybluee`: **remarketing** y
  envíos masivos con plantillas personalizadas aprobadas por Meta. **NO VERIFICADO / NO CONSTRUIDO**:
  hoy no hay integración con Meta Ads ni con WhatsApp Business, no hay plantillas, no hay envíos
  masivos y no están definidos el alcance ni los requisitos de cuenta. **precisado por el dueño**:
  quiere **ambos** canales —remarketing en Meta Ads y mensajería masiva con WhatsApp API usando
  plantillas aprobadas—. No se inventan tarifas ni conversiones de moneda.
- **declarado**: orden acordado para construirlo: seguridad → datos → consentimiento → un canal →
  el otro → panel; Fase 1 solo diseño, sin envíos reales. **verificado**:
  `DISENO-MENSAJERIA-FASE1.md` contiene la propuesta de 9 tablas con `tenant_id` y RLS, disparador
  que exige plantilla aprobada y consentimiento vigente, endpoints sin envío y criterios de
  aceptación. **verificado**: con autorización del dueño se creó el archivo
   `migrations/0010_mensajeria_base.sql` (9 tablas, RLS, disparador y GRANTs). **verificado**:
   aplicada con autorización del dueño: 20 sentencias en una transacción y
   `VERIFICACION_MENSAJERIA_OK`:
  9/9 tablas presentes, 9/9 con RLS, 4 políticas por tabla, disparador y función presentes, 9/9
   GRANTs a `crm_app`, migración registrada y 0 filas en `mensajeria_envios`.
   **verificado en local**: se implementaron 10 endpoints de Fase 1 sin envío:
   `GET/POST /api/v1/mensajeria/plantillas`,
   `PATCH /api/v1/mensajeria/plantillas/{id}/estado`,
   `GET/POST /api/v1/mensajeria/consentimientos`,
   `GET/POST /api/v1/mensajeria/audiencias`,
   `GET /api/v1/mensajeria/audiencias/{id}/vista-previa` y
   `GET/POST /api/v1/mensajeria/campanas`. Todos exigen `mensajeria:read` o `mensajeria:write`,
   consultan con RLS por tenant, validan la regla de audiencia y las dos variables declaradas,
   rechazan plantillas no aprobadas al crear campaña y responden `envios_habilitados:false`.
   **NO VERIFICADO**: no hay scope `mensajeria:send`, no hay envíos reales ni llamadas contra la base
   con datos de producción; el disparador se comprobó como objeto, no se ejecutó con datos de prueba.
   Desplegado con autorización: versión `0.8.3-mensajeria-f1`, deploy `018378cf-c590-4bd5-b79b-9be1fb5f6ec3`. verificado en producción: `/api/health` `ok=true` con esa versión, `/app` 200 `no-store`, las 10 rutas nuevas sin credencial devuelven 401 `token_invalido` y `POST /api/v1/mensajeria/envios` 404 `ruta_no_encontrada`. Local: 204/204 pruebas, `typecheck`, `check:secrets` y `wrangler deploy --dry-run` en verde.
- **declarado por el dueño** el 29-nov-2026: construir primero WhatsApp API y avanzar sin envíos ni
  secretos. **verificado en local**: Fase 2 añade `GET/POST /api/v1/mensajeria/canales` y
  `POST /api/v1/mensajeria/whatsapp/preflight`. El registro guarda solo `cuenta_ref`, rechaza claves
  con forma de secreto y fuerza `estado: "inactivo"`. El preflight reutiliza la resolución de
  audiencia con RLS y comprueba plantilla aprobada, variables permitidas, `opt_in` vigente,
  `opt_out` y teléfono; devuelve solo recuentos, sin nombres ni teléfonos, con
  `envios_habilitados:false`, `fase3_requerida:true` y `motivo:"fase_2_sin_envio"`. No escribe
  `mensajeria_envios` ni llama a Meta. **verificado**: con autorización del dueño se desplegó
  `d375e53` con `APP_VERSION=0.8.4-whatsapp-f2`; deploy
  `467a30cb-49a2-4bd8-8be2-1e18519b3701`. En `crm.fenloravisual.com` y en el Worker, `/api/health`
  responde `ok=true` con esa versión; `/app` responde 200 con `Cache-Control: no-store`; `/api`
  lista las 3 rutas nuevas. Sin credencial, las 3 rutas responden 401 `token_invalido` y
  `POST /api/v1/mensajeria/envios` responde 404 `ruta_no_encontrada`. Local: 217/217 pruebas,
  `typecheck`, `check:secrets` y `wrangler deploy --dry-run` en verde.
  **NO VERIFICADO**: no hay cuenta de WhatsApp Business, credenciales cargadas ni llamadas
  autenticadas contra datos reales; Cloudflare Access sigue sin configurar.
- **declarado por el dueño**: quiere ambos canales; construido el segundo, Meta Ads, en modo sin
  secretos, sin gasto y sin envíos. **verificado en local**: el registro de canales acepta
  `whatsapp` y `meta_ads`, siempre en `inactivo`, y añade
  `POST /api/v1/mensajeria/meta-ads/preflight`. El preflight valida campaña de Meta Ads, plantilla
  aprobada cuando existe, las dos variables permitidas, audiencia con RLS, `opt_in`, `opt_out` y
  teléfono; devuelve solo recuentos con `envios_habilitados:false`, `gasto_habilitado:false`,
  `fase3_requerida:true` y `motivo:"fase_2_sin_gasto"`. No crea audiencias en Meta, no activa
  presupuesto y no escribe `mensajeria_envios`. Superficie: 79 rutas y 63 paths en OpenAPI.
  **verificado**: con autorización del dueño se desplegó `fc01a91` con
  `APP_VERSION=0.8.5-meta-ads-f2`; deploy `a787d15e-d5f2-4263-a757-65a2c6f1a54d`. En
  `crm.fenloravisual.com` y en el Worker, `/api/health` responde `ok=true` con esa versión; `/app`
  responde 200 con `Cache-Control: no-store`; `/api` lista la ruta nueva. Sin credencial, las 4
  rutas de mensajería responden 401 `token_invalido` y `POST /api/v1/mensajeria/envios` responde
  404 `ruta_no_encontrada`. Local: 226/226 pruebas, `typecheck`, `check:secrets` y
  `wrangler deploy --dry-run` en verde.
  **NO VERIFICADO**: no hay cuenta publicitaria, secretos cargados ni llamadas autenticadas contra
  datos reales; Cloudflare Access sigue sin configurar.
- **declarado por el dueño**: el CRM debe ser multitenant y recrearse para muchos clientes, con
  plantillas propias según el nicho y las necesidades de cada uno; lo mismo para el CRM de ventas y
  el de soporte. **verificado**: el esquema actual ya aísla los datos por `tenant_id` con RLS, y la
  propuesta de Fase 1 aplica el mismo patrón a las 9 tablas nuevas. **NO CONSTRUIDO / NO VERIFICADO**:
  no hay alta automática de tenants, ni aprovisionamiento por cliente, ni CRM de soporte, ni
  segmentación por nicho. Visión registrada, no capacidad entregada.
- **declarado por el dueño**, decisiones de Fase 1: cuentas **por crear** (sin secretos en Fase 1);
  variables de plantilla = **nombre del cliente y nombre del negocio**; auditoría guarda **solo la
  referencia del mensaje**; **no tocar planes** ni hablar de precios.
  En Fase 3 podrá enviar el dueño de cada tenant, sin extender a `admin` ni a `vendedor`; el scope de envío no se entrega en Fase 1.
- **NO VERIFICADO**: `perder` y `reabrir` con datos reales: solo se ejercitaron el movimiento entre
  etapas y el cierre ganado. Tampoco se ejecutó el SQL contra un motor local (no hay Postgres ni
  daemon de Docker disponibles aquí); su efecto se verificó directamente en Neon con la salida del
  dueño. Siguen sin comprobarse por separado la cadena de las filas preexistentes al backfill, la
  entrega real a un endpoint de webhook, la latencia de arrastre y la capacidad de negocios.
- **NO VERIFICADO**: entrega real a un endpoint de webhook y las decisiones de negocio abiertas de la
  lista siguiente.

## Lo que solo puedes hacer tú

Quedan para el dueño las decisiones de negocio. El orden sugerido, con lo ya ejecutado marcado arriba,
es:

1. **Cerrar decisiones de negocio** (ninguna se ha inventado): **ya confirmado** el catálogo de
   funciones y topes por plan; siguen abiertos el nombre y precio definitivos que decide el dueño y el precio
   del exceso; titularidad del portafolio Meta y tarifas de Meta en COP (**NO VERIFICADAS**); salida para
   negocios sin merchant Wompi; modelo de holding y `entidad_legal_id`; sharing rules, FLS, territorios
   y `tipo_cambio`; aprobaciones y auditoría encadenada; `field_audit`, retención y `legal_hold`;
   región de datos.

2. **Aplicar migraciones** en Neon (el script pide la cadena de dueño de forma oculta; no la pegues
   aquí). **Ya ejecutado y confirmado por el dueño el 2026-11-28**: `0000`–`0008`, incluidas
   `0005_contactos360.sql`, `0006_embudo_actividades.sql`, `0007_cierre_valor_cents.sql` (con
   autorización explícita y `3 sentencias en una transacción`) y `0008_auditoria_encadenada.sql`.
   Esta última se ejecutó en el editor SQL de Neon y `db:migrate` la encontró `ya aplicada` en
   `crm_migrations`. **Aplicada con autorización explícita del dueño el 2026-11-28**: `0009_login_sesiones.sql`
    (15 sentencias en una transacción). No borró ni reescribió datos.
    `node scripts/verificar-login-db.mjs` devolvió `VERIFICACION_LOGIN_DB_OK`: columnas de contraseña
    presentes, `sesiones` con RLS y políticas S/I/U/D, y `crm_app` con SELECT/INSERT/UPDATE sin
    DELETE ni TRUNCATE. `check:rls` comprobó esa forma en 35 tablas y 17 funciones con la cadena de
    administrador; la conexión con `crm_app` quedó **NO VERIFICADA** porque la contraseña guardada en
    el historial local está desactualizada.

   ```powershell
   cd "D:\datos\Desktop\FENLORA VISUAL STUDIO\FENLORA-CMR"
   npm run db:migrate
   npm run check:rls
   npm run check:etapa3
   ```

   `check:rls` pide además la cadena de la app (`DATABASE_URL_APP`). La salida compartida por el dueño
   terminó en `check-rls en verde` con **34 tablas** y **17 funciones** verificadas, rol `crm_app` sin
   superusuario ni propiedad de tablas y aislamiento A=1/B=0. `check:etapa3` terminó con
   `VERIFICACION_ETAPA3_OK` y `OK la cadena de auditoría quedó íntegra`.

3. **Crear el rol `crm_app` en Neon** (Settings → Roles) antes de `check:rls`, con
   `LOGIN`, sin `SUPERUSER`, sin `BYPASSRLS`, sin propiedad de tablas. La contraseña solo vive en Neon
   y en secretos del Worker.

4. **Subir secretos al Worker**. Si aún no estás autenticado en Cloudflare, ejecuta primero
   `npx wrangler login`. Cada valor se pega cuando el comando lo pide; no escribirlos en
   `wrangler.toml` ni en este repo.

   ```powershell
   npx wrangler secret put DATABASE_URL
   npx wrangler secret put TOKEN_PEPPER
   npx wrangler secret put WEBHOOK_SIGNING_SECRET
   npx wrangler secret put WEBHOOK_SIGNING_SECRET_PREVIOUS
   npx wrangler secret put WEBHOOK_INBOUND_SECRET
   npx wrangler secret put WEBHOOK_INBOUND_SECRET_PREVIOUS
   ```

   `TOKEN_PEPPER` debe ser aleatorio y estable: rotarlo invalida todas las credenciales emitidas.

5. **Emitir tokens** con los comandos de la sección anterior. Guardar la clave solo en el gestor de
   secretos de Ultra Admin; aparece una sola vez.

6. **DNS en Cloudflare**: apuntar `crm.fenloravisual.com` al Worker (la ruta ya está declarada en
   `wrangler.toml`). **Ya ejecutado**: el dominio quedó activo con certificado.

7. **Activar canales solo cuando quieras**, sin deploy (valores `on`/`off`). **Ya ejecutado** con los
   valores del bloque de estado; cambiarlos no requiere deploy:

   ```powershell
   npx wrangler secret put FEATURE_OUTBOX_RELAY
   npx wrangler secret put FEATURE_WEBHOOKS_SALIENTES
   npx wrangler secret put FEATURE_WEBHOOKS_ENTRANTES
   npx wrangler secret put FEATURE_IDEMPOTENCIA
   npx wrangler secret put FEATURE_RATE_LIMIT
   npx wrangler secret put FEATURE_ROTACION_TOKENS
   ```

   Los tres canales de eventos nacen `off`. RBAC y los scopes no dependen de estos flags.

8. **Deploy** (solo cuando lo autorices explícitamente): `npm run deploy`. **Ya ejecutado** con
   autorización del dueño. Versión `f974f8bd-6bf8-4e9c-a463-8f1ec0476f09`, `APP_VERSION`
   `0.8.1-ui`, commit `901216d`; incluía las Etapas 2, 3 y 4, el tablero real en `GET /app`, alta de
   negocios y clientes, indicativos y monedas, el acceso con correo y contraseña sin token visible y
   el ojito para mostrar u ocultar la contraseña. **verificado**: `182/182` pruebas en 16 archivos,
   `typecheck` limpio, `check:secrets` en verde, `wrangler deploy --dry-run` sin avisos y
   `node scripts/verificar-produccion.mjs` devolvió `VERIFICACION_PRODUCCION_OK`: `/app` respondió
   `200` con `Cache-Control: no-store`, «Entra con tu correo y contraseña», `id="email"` e
   `id="password"`, sin `id="token"`, sin `Bearer`, sin `fenlora_token` ni `localStorage`, con
   `ojito=true` y `ojitoFunciona=true`; `/api/health` devolvió `ok:true` y `version:"0.8.1-ui"`;
   `/api/v1/sesion` devolvió `401 sesion_invalida` y `/api/v1/login` con credenciales vacías
   `401 credenciales_invalidas`. **NO VERIFICADO**: un inicio de sesión real con tu contraseña (no se
   pidió ni se leyó), que hayas probado el ojito en tu navegador y una llamada con una clave Bearer
   real (la del portapapeles ya no estaba).
   **Versión actual, publicada con autorización del dueño**: `a240f3ea-7a7a-45d3-9c4d-8792422c380d`,
   `APP_VERSION` `0.8.2-ui`, commit `a5ca7c1`; publica el guard de PBKDF2 a 100.000 iteraciones.
   **verificado**: `183/183` pruebas, `typecheck`, `check:secrets` y `wrangler deploy --dry-run` en
   verde; `node scripts/verificar-produccion.mjs` devolvió `VERIFICACION_PRODUCCION_OK` con
   `/api/health` `ok=true`, `version=0.8.2-ui`, `/app` `200` con `Cache-Control: no-store`, ojito
   funcional y sin token visible. **NO VERIFICADO**: Cloudflare Access sigue sin configurarse.
   Versiones anteriores:
   `707797e1-…` (`0.8.0-ui`), `78207348-…` (`0.7.3-ui`), `8f75a649-…` (`0.7.2-ui`),
   `48e3a773-…` (`0.7.1-ui`),
   `2cf0224c-…` (`0.7.0-ui`), `9c456b4d-…` (`0.6.2-ui`),
   `e97ae406-…` (`0.6.1-ui`), `fa119a76-…` (`0.6.0-ui`), `975cb861-…` (`0.5.1-ui`),
   `a155a6d8-…` (`0.5.0-ui`), `73c8972f-…` (`0.4.1-etapa3`), `b1975b72-…` (`0.4.0-etapa3`) y
   `b8c8dcf5-…`.

9. **Comprobación posterior** al deploy: `health`, el `401` sin token en rutas nuevas, los esquemas
   `deal.won`/`deal.lost` (`200`) y un tipo inexistente (`404`) ya están verificados. El `200` con
   token y datos reales en las rutas nuevas quedó **verificado** con `VERIFICACION_ETAPA3_OK`.
   Comandos de referencia:

   ```powershell
   curl.exe https://crm.fenloravisual.com/api/health
   curl.exe -H "Authorization: Bearer <token>" https://crm.fenloravisual.com/api/v1/outbox/metrics
   curl.exe https://crm.fenloravisual.com/schemas/events/v1/contact.updated.json
   curl.exe https://crm.fenloravisual.com/schemas/events/v1/no.existe.json
   ```

   `health` debe responder 200; con la base caída responde 200 con `status: "degraded"` y un motivo.
   Si `check:rls` o las pruebas fallan, no sigas: el fallo es una puerta de seguridad, no un aviso.

10. **Recorrido de punta a punta** (solo en tu terminal; el agente no tiene las credenciales):

    ```powershell
    npm run check:etapa3
    ```

    El script pide ocultos `DATABASE_ADMIN_URL` y `TOKEN_PEPPER` si no están en el entorno, crea un
    tenant de prueba aislado, emite un token temporal de usuario, recorre embudos, etapas, kanban,
    movimientos, tareas vencidas, calendario, secuencias, ganar/perder/reabrir, y revoca el token al
    final. Imprime solo códigos de respuesta y campos no sensibles: **nunca la clave**. El tenant de
    prueba queda en Neon para su revisión; no se borra nada. El dueño pegó la salida completa con
    `VERIFICACION_ETAPA3_OK`; el informe quedó actualizado a **verificado** sin exponer secretos.

### Doble seguridad: Cloudflare Access como segunda capa

**declarado por el dueño**: eligió «Ambos, doble seguridad». **NO VERIFICADO**: Cloudflare Access no
está configurado ni comprobado; requiere tu cuenta y tu panel Zero Trust. No pegues códigos ni
secretos en el chat.

La migración, la contraseña y el deploy `0.8.1-ui` ya están hechos. Para completar la segunda capa,
configura Cloudflare Access en tu panel Zero Trust y comprueba el recorrido desde un navegador sin
sesión. El código de correo se escribe en la página de Cloudflare, nunca en el chat. Después, en tu
navegador:

1. Abre `https://dash.cloudflare.com` → tu cuenta → **Zero Trust** → **Access** → **Applications**.
2. **Add an application** → **Self-hosted** → nombre `FENLORA CRM`, dominio
   `crm.fenloravisual.com`.
3. En **Access policy**, crea una regla que permita solo tu correo real de dueño y exige
   **One-time PIN** por correo. No uses «Everyone».
4. Guarda y entra desde un navegador sin sesión: primero pedirá el código de correo y después el
   correo y contraseña del CRM. El código se escribe en la página de Cloudflare, nunca aquí.

Mientras no esté configurado y probado, la etiqueta oficial es **NO VERIFICADO**.


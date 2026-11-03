# FENLORA CRM

CRM multi-tenant de ventas, servicio al cliente y campañas. Sistema independiente del parque
Fenlora: **Ultra Admin no es un cliente al que llamamos, es un panel que nos lee.**

El documento maestro es `PROMPT-04-CRM.md`. Se construye por etapas; la etapa 0 (fundaciones) es la que
está aquí.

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
| `npm run test` | Vitest (alcances, honestidad, endpoints) |
| `npm run check:secrets` | CI: falla si hay cadena de conexión, `x-admin-key` o un secreto en `[vars]` |
| `npm run db:migrate` | `scripts/migrate.mjs`, aplica `migrations/*.sql` con `DATABASE_ADMIN_URL` |
| `npm run check:rls` | CI: toda tabla con `tenant_id` tiene RLS y política, y prueba el aislamiento real |
| `npm run db:token` | `scripts/issue-token.mjs`, emite y revoca credenciales con scopes |
| `npm run deploy` | `wrangler deploy` |

`check:rls` y `db:migrate` leen `DATABASE_ADMIN_URL` de la variable de entorno del comando, no de un
binding del Worker: **el rol dueño nunca llega a la aplicación.**

## Rutas expuestas hoy

| Ruta | Credencial | Estado |
|---|---|---|
| `GET /api/health` | ninguna | vive; con la base caída responde 200 y `status: "degraded"` con el motivo |
| `GET /api/status` | `status:read` | siete dimensiones separadas; lo no medible es `unknown` con `reason`, nunca `0` |
| `GET /api/businesses` | `businesses:read` | no construido (etapa 1) → `ruta_no_encontrada` |
| `GET /api/metrics` | `metrics:read` | no construido (etapa 10) → `ruta_no_encontrada` |

## Credenciales del panel

El token de servicio `Ultra Admin` se emite con scopes de solo lectura. El script rechaza la emisión si
a un token de servicio le figura un scope de escritura, y en tiempo de ejecución una fila con ese
problema queda inhabilitada. La clave se muestra **una sola vez** y se pega en el gestor de secretos de
Ultra Admin.

```powershell
cd "D:\datos\Desktop\FENLORA VISUAL STUDIO\FENLORA-CMR"
$env:DATABASE_ADMIN_URL = "<cadena de dueño>"
$env:TOKEN_PEPPER = "<32 bytes aleatorios>"
node scripts/issue-token.mjs --name "Ultra Admin" --kind service --scopes "health:read,status:read,businesses:read,metrics:read"
```

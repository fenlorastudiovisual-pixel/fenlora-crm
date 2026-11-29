# Diseño Fase 1 · Base de datos para mensajería y remarketing

**Estado: MIGRACIÓN APLICADA EN NEON. SIN ENDPOINTS NI ENVÍOS.** El dueño autorizó crear
`migrations/0010_mensajeria_base.sql`, ajustado al patrón de `0001` y `0009` (`drop policy if exists`
y GRANTs protegidos por `to_regrole`), y después autorizó aplicarla: 20 sentencias en una sola
transacción, con `VERIFICACION_MENSAJERIA_OK`. **verificado**: 9/9 tablas, 9/9 con RLS, 4 políticas
por tabla, disparador y función presentes, 9/9 GRANTs a `crm_app`, migración registrada y 0 filas en
`mensajeria_envios`. **NO hay deploy, secretos ni endpoints**: el disparador se comprobó como objeto,
no se ejercitó con datos de prueba.

## 1. Contexto

- **verificado**: el CRM real ya tiene clientes, negocios, tablero, login con contraseña y sesiones;
  versión publicada `0.8.2-ui` (`a240f3ea-7a7a-45d3-9c4d-8792422c380d`); `183/183` pruebas.
- **verificado en el esquema actual**: existen `idempotency_keys` (clave por tenant),
  `rate_limits` (contador en Neon, no en memoria), `audit_log` y `usage` con `recurso='mensajes'`.
  `plan_catalog` declara `mensajeria_whatsapp` en `inicio` y `campanas` solo en `pro`, con
  procedencia `provisional_no_acordado`. No cambiaré planes ni tarifas sin tu decisión, y no se
  preguntará precio.
- **declarado por el dueño**: quiere **ambos** canales — remarketing en Meta Ads y envíos masivos
  por WhatsApp API con plantillas personalizadas aprobadas por Meta.

## 2. Reglas duras

1. Toda tabla nueva lleva `tenant_id`, RLS con `app.tenant_id` y GRANTs a `crm_app`, igual que la
   migración `0001`. Sin tenant, las políticas devuelven cero filas.
2. Ningún token, contraseña ni secreto de Meta/WhatsApp en el repo, en el chat ni en una columna.
   Los secretos se cargan como secretos del Worker en tu terminal.
3. Solo datos reales del tenant. Sin modo ejemplo ni contactos inventados.
4. **Una plantilla solo se usa si está marcada `aprobada`**. La aprobación real la da Meta; el CRM
   solo registra el estado, no la simula.
5. **Un contacto solo se envía si tiene `opt_in` vigente** y no ha dado de baja. El `opt_out`
   cancela los envíos pendientes.
6. Todo POST que escriba usa la llave de idempotencia existente; los webhooks se deduplican por
   identificador del proveedor.
7. La moneda solo etiqueta. No se publican tarifas de Meta en COP ni se convierten USD/INR/GBP/EUR
   a COP sin fuente verificada.
8. Fase 1 **no envía nada**. No hay botón de envío masivo ni llamadas a la API de Meta.

## 3. Modelo propuesto (migración 0010, sin aplicar)

```sql
-- PROPUESTA · NO APLICAR · revisar antes de convertir en migrations/0010_mensajeria_base.sql
begin;

create table if not exists mensajeria_canales (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants(id),
  canal       text not null check (canal in ('whatsapp','meta_ads')),
  cuenta_ref  text not null,              -- referencia pública de la cuenta; NUNCA un token
  estado      text not null default 'inactivo'
              check (estado in ('inactivo','activo','suspendido')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (tenant_id, canal, cuenta_ref)
);

create table if not exists contacto_consentimientos (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenants(id),
  contacto_id  uuid not null references contactos(id),
  canal        text not null check (canal in ('whatsapp','meta_ads')),
  estado       text not null check (estado in ('sin_confirmar','opt_in','opt_out')),
  fuente       text not null,
  evidencia    text,
  at           timestamptz not null default now(),
  revoked_at   timestamptz,
  unique (tenant_id, contacto_id, canal)
);

create table if not exists mensajeria_plantillas (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references tenants(id),
  canal           text not null check (canal in ('whatsapp','meta_ads')),
  nombre          text not null,
  referencia_meta text,                  -- nombre/id de la plantilla en Meta; no es secreto
  idioma          text not null default 'es',
  componentes     jsonb not null default '[]'::jsonb
                  check (jsonb_typeof(componentes) = 'array'),
  estado          text not null default 'borrador'
                  check (estado in ('borrador','enviada','aprobada','rechazada','expirada')),
  aprobada_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (tenant_id, canal, referencia_meta, idioma)
);

create table if not exists mensajeria_audiencias (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references tenants(id),
  nombre          text not null,
  regla           jsonb not null check (jsonb_typeof(regla) = 'object'),
  estado          text not null default 'borrador'
                  check (estado in ('borrador','generada','archivada')),
  total_contactos integer not null default 0,
  generada_at     timestamptz,
  created_at      timestamptz not null default now(),
  unique (tenant_id, nombre)
);

create table if not exists mensajeria_audiencia_contactos (
  tenant_id    uuid not null references tenants(id),
  audiencia_id uuid not null references mensajeria_audiencias(id),
  contacto_id  uuid not null references contactos(id),
  primary key (tenant_id, audiencia_id, contacto_id)
);

create table if not exists mensajeria_campanas (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenants(id),
  canal        text not null check (canal in ('whatsapp','meta_ads')),
  nombre       text not null,
  audiencia_id uuid references mensajeria_audiencias(id),
  plantilla_id uuid references mensajeria_plantillas(id),
  externo_id   text,                     -- id de campaña en Meta, cuando exista
  estado       text not null default 'borrador'
               check (estado in ('borrador','programada','en_curso','pausada','finalizada','cancelada')),
  creado_por   uuid references users(id),
  created_at   timestamptz not null default now(),
  started_at   timestamptz,
  ended_at     timestamptz,
  unique (tenant_id, nombre)
);

create table if not exists mensajeria_envios (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants(id),
  campana_id    uuid not null references mensajeria_campanas(id),
  contacto_id   uuid not null references contactos(id),
  plantilla_id  uuid not null references mensajeria_plantillas(id),
  estado        text not null default 'pendiente'
                check (estado in ('pendiente','enviado','entregado','leido','fallido','cancelado')),
  proveedor_id  text,
  intentos      integer not null default 0,
  error_codigo  text,
  created_at    timestamptz not null default now(),
  enviado_at    timestamptz,
  actualizado_at timestamptz not null default now(),
  unique (tenant_id, proveedor_id)
);

create table if not exists mensajeria_eventos (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references tenants(id),
  envio_id             uuid references mensajeria_envios(id),
  proveedor_evento_id  text not null,
  tipo                 text not null,
  detalle              jsonb not null default '{}'::jsonb,
  at                   timestamptz not null default now(),
  unique (tenant_id, proveedor_evento_id)
);

-- Contador propio: no se altera rate_limits, que solo admite write_minuto y read_minuto.
create table if not exists mensajeria_contadores (
  tenant_id uuid not null references tenants(id),
  canal     text not null check (canal in ('whatsapp','meta_ads')),
  ventana   text not null check (ventana in ('minuto','mes')),
  inicio    timestamptz not null,
  cantidad  bigint not null default 0,
  primary key (tenant_id, canal, ventana, inicio)
);

create index if not exists idx_cconsent_tenant_contacto
  on contacto_consentimientos (tenant_id, contacto_id);
create index if not exists idx_mplantillas_tenant_estado
  on mensajeria_plantillas (tenant_id, estado);
create index if not exists idx_maudiencia_contactos_tenant
  on mensajeria_audiencia_contactos (tenant_id, audiencia_id);
create index if not exists idx_mcampanas_tenant_estado
  on mensajeria_campanas (tenant_id, estado);
create index if not exists idx_menvios_tenant_campana_estado
  on mensajeria_envios (tenant_id, campana_id, estado);
create index if not exists idx_meventos_tenant_envio
  on mensajeria_eventos (tenant_id, envio_id);

-- Red de seguridad en la base: la aplicación también lo valida, pero esto evita envíos
-- accidentales aunque haya un error en el Worker.
create or replace function crm_validar_envio_mensajeria()
returns trigger language plpgsql as $f$
declare
  v_canal text;
begin
  select canal into v_canal from mensajeria_campanas
   where id = new.campana_id and tenant_id = new.tenant_id;

  if not exists (
    select 1 from mensajeria_plantillas p
     where p.id = new.plantilla_id and p.tenant_id = new.tenant_id
       and p.estado = 'aprobada'
  ) then
    raise exception 'plantilla_no_aprobada' using errcode = '23514';
  end if;

  if exists (
    select 1 from contacto_consentimientos c
     where c.contacto_id = new.contacto_id and c.tenant_id = new.tenant_id
       and c.canal = v_canal and c.estado = 'opt_out' and c.revoked_at is null
  ) then
    raise exception 'contacto_opt_out' using errcode = '23514';
  end if;

  return new;
end
$f$;

create trigger trg_validar_envio_mensajeria
  before insert or update on mensajeria_envios
  for each row execute function crm_validar_envio_mensajeria();

-- RLS con la misma condición fail-closed de 0001.
do $rls$
declare
  t text;
  cond text;
begin
  cond := 'tenant_id = nullif(current_setting($x$app.tenant_id$x$, true), $x$$x$)::uuid';
  foreach t in array array[
    'mensajeria_canales','contacto_consentimientos','mensajeria_plantillas',
    'mensajeria_audiencias','mensajeria_audiencia_contactos','mensajeria_campanas',
    'mensajeria_envios','mensajeria_eventos','mensajeria_contadores'
  ] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I on %I for select using (%s)', t || '_select', t, cond);
    execute format('create policy %I on %I for insert with check (%s)', t || '_insert', t, cond);
    execute format('create policy %I on %I for update using (%s) with check (%s)', t || '_update', t, cond, cond);
    execute format('create policy %I on %I for delete using (%s)', t || '_delete', t, cond);
  end loop;
end
$rls$;

do $grants$
begin
  grant select, insert, update on
    mensajeria_canales, contacto_consentimientos, mensajeria_plantillas,
    mensajeria_audiencias, mensajeria_audiencia_contactos, mensajeria_campanas,
    mensajeria_envios, mensajeria_eventos, mensajeria_contadores to crm_app;
  revoke delete, truncate on
    mensajeria_canales, contacto_consentimientos, mensajeria_plantillas,
    mensajeria_audiencias, mensajeria_audiencia_contactos, mensajeria_campanas,
    mensajeria_envios, mensajeria_eventos, mensajeria_contadores from crm_app;
  grant execute on function crm_validar_envio_mensajeria() to crm_app;
end
$grants$;

commit;
```

## 4. Endpoints de la Fase 1 (sin envío)

| Método | Ruta | Permiso propuesto |
| --- | --- | --- |
| `GET` / `POST` | `/api/v1/mensajeria/plantillas` | `mensajeria:read` / `mensajeria:write` |
| `PATCH` | `/api/v1/mensajeria/plantillas/:id/estado` | `mensajeria:write` |
| `GET` / `POST` | `/api/v1/mensajeria/audiencias` | `mensajeria:read` / `mensajeria:write` |
| `GET` | `/api/v1/mensajeria/audiencias/:id/vista-previa` | `mensajeria:read` |
| `GET` / `POST` | `/api/v1/mensajeria/consentimientos` | `mensajeria:read` / `mensajeria:write` |
| `GET` / `POST` | `/api/v1/mensajeria/campanas` | `mensajeria:read` / `mensajeria:write` |

El scope `mensajeria:send` se propone aparte y **no se entrega en la Fase 1**. El envío real llega
en la Fase 3, después de la prueba con un destinatario.

## 5. Secretos (cuando corresponda, en tu terminal)

`WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`,
`WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `META_ADS_ACCESS_TOKEN`, `META_ADS_ACCOUNT_ID`. Se cargan con
`wrangler secret put`, nunca en el chat ni en `wrangler.toml`. La Fase 1 no los necesita.

## 6. Criterios para decir «Fase 1 verificada»

- Migración aplicada **solo con tu autorización**; script de comprobación confirma tablas, RLS,
  GRANTs y la función disparadora.
- Pruebas: plantilla no aprobada → rechazo; contacto en `opt_out` → rechazo; otro tenant → cero
  filas; webhook duplicado → un solo evento.
- `183/183` pruebas o más, `typecheck`, `check:secrets` y `wrangler deploy --dry-run` en verde.
- `mensajeria_envios` con **0 filas**: nadie ha enviado nada.
- Sin secretos en el repo y sin modo ejemplo en la interfaz.

## 7. Decisiones recibidas (sin secretos)

1. **declarado**: las cuentas de WhatsApp Business y Meta Ads están **por crear**. La Fase 1 guarda
   solo la referencia pública cuando exista; no carga secretos ni envía nada.
2. **declarado**: el sistema es multitenant y debe poder recrearse para muchos clientes, con
   plantillas distintas según las necesidades y el nicho de cada uno; lo mismo aplica al CRM de
   ventas y al de soporte. El esquema propuesto ya separa cada tabla por `tenant_id` y aplica RLS,
   así que las plantillas son propias de cada cliente. **NO CONSTRUIDO**: el alta automática de
   nuevos tenants, el aprovisionamiento por cliente y el CRM de soporte no existen hoy.
3. **declarado**: variables permitidas en plantillas = **nombre del cliente y nombre del negocio**.
   Son datos que ya viven en el CRM; no se añaden campos nuevos ni se inventan valores.
4. **declarado**: la auditoría guarda **solo la referencia del mensaje** (identificador del
   proveedor, estado y fecha), no el cuerpo con datos personales.
5. **declarado**: **no tocar el catálogo de planes** en la Fase 1; se mantiene
   `provisional_no_acordado`. No se cambian planes ni se habla de precios.
6. **declarado**: en la Fase 3 podrá enviar **el dueño de cada tenant**, sin extender el permiso a
   `admin` ni a `vendedor`. El scope `mensajeria:send` no se entrega en la Fase 1.

## 8. Alcance posterior declarado

**declarado**: el producto se recreará para muchos clientes, cada uno con sus propias plantillas
según su nicho, y lo mismo para el CRM de ventas y el CRM de soporte. Esto se registra aquí como
visión de producto. **NO VERIFICADO / NO CONSTRUIDO**: hoy solo existe un tenant real, no hay
autoservicio de alta, no hay CRM de soporte y no hay segmentación por nicho de cliente. Ninguna de
esas capacidades se da por hecha ni se incluye en la migración de la Fase 1.

## 9. Fuera de alcance de la Fase 1

Envíos reales, activación de gasto en Meta Ads, IA conversacional, bots, ERP/productos, CRM de
soporte, alta automática de tenants, tarifas y conversiones de moneda.

## 10. Fase 2 del canal de WhatsApp (sin envío)

**declarado por el dueño**: construir primero WhatsApp API y avanzar sin envíos ni secretos.

| Método | Ruta | Permiso |
| --- | --- | --- |
| `GET` | `/api/v1/mensajeria/canales` | `mensajeria:read` |
| `POST` | `/api/v1/mensajeria/canales` | `mensajeria:write` |
| `POST` | `/api/v1/mensajeria/whatsapp/preflight` | `mensajeria:read` |

El registro solo acepta `canal: "whatsapp"`, `cuenta_ref` y opcionalmente `estado: "inactivo"`.
Cualquier clave que contenga `token`, `secret`, `clave`, `password`, `app_secret` o
`phone_number_id` se rechaza antes de escribir. El canal se crea inactivo: activarlo sin
credenciales sería un falso verde.

El preflight valida campaña WhatsApp, plantilla aprobada, las dos variables declaradas, audiencia
resuelta con RLS, `opt_in` vigente, `opt_out` y teléfono. Devuelve únicamente recuentos y
compuertas; no devuelve nombres, teléfonos ni cuerpos de mensaje. Siempre responde
`envios_habilitados:false`, `fase3_requerida:true`, `motivo:"fase_2_sin_envio"`, y no crea filas en
`mensajeria_envios`.

**verificado**: desplegada con autorización del dueño como `0.8.4-whatsapp-f2`, deploy
`467a30cb-49a2-4bd8-8be2-1e18519b3701`.

**NO VERIFICADO**: no hay cuenta de WhatsApp Business, credenciales cargadas ni llamadas
autenticadas con datos reales. Los secretos futuros se cargan en la terminal del dueño con
`wrangler secret put`, nunca en el chat ni en `wrangler.toml`.

## 11. Fase 2 del canal de Meta Ads (sin gasto)

**declarado por el dueño**: quiere remarketing en Meta Ads además de WhatsApp API.

| Método | Ruta | Permiso |
| --- | --- | --- |
| `POST` | `/api/v1/mensajeria/meta-ads/preflight` | `mensajeria:read` |

El registro de canales ya acepta `meta_ads` con la misma regla que WhatsApp: solo `cuenta_ref`
pública, rechazo de claves con forma de secreto y `estado: "inactivo"`.

El preflight valida la campaña de Meta Ads, la plantilla aprobada cuando la campaña la declara,
las dos variables permitidas, la audiencia resuelta con RLS, el `opt_in` vigente, el `opt_out` y el
teléfono. Devuelve únicamente recuentos y compuertas. Siempre responde `envios_habilitados:false`,
`gasto_habilitado:false`, `fase3_requerida:true` y `motivo:"fase_2_sin_gasto"`. No crea audiencias
en Meta, no activa presupuesto, no llama a la API y no escribe `mensajeria_envios`.

**verificado**: desplegada con autorización del dueño como `0.8.5-meta-ads-f2`, deploy
`a787d15e-d5f2-4263-a757-65a2c6f1a54d`.

**NO VERIFICADO**: no hay cuenta publicitaria, credenciales cargadas ni llamadas autenticadas con
datos reales. Los secretos futuros (`META_ADS_ACCESS_TOKEN` y `META_ADS_ACCOUNT_ID`) se cargan en
la terminal del dueño con `wrangler secret put`, nunca en el chat ni en `wrangler.toml`.

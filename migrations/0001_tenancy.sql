-- 0001_tenancy · etapa 1: tenencia, aislamiento y contratos de texto
-- Regla de oro: ninguna función de aquí recibe SQL del llamador. Todas son SECURITY DEFINER con
-- search_path fijo, firma nominal y efectos acotados. El rol del Worker nunca es dueño de tablas.
-- Lo que no hay fuente (vencimiento, tarifas Meta en COP, métricas reales) se devuelve como null
-- con reason, nunca como cero.

-- Tenant. El campo tenant_id es generado desde id para que TODA tabla con datos de cliente tenga
-- la misma columna y la puerta check-rls.mjs pueda recorrerlas con una sola regla.
create table if not exists tenants (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid generated always as (id) stored,
  external_ref      text not null unique,
  nombre            text not null,
  plan              text not null check (plan in ('inicio', 'pro', 'equipo')),
  estado            text not null default 'activo' check (estado in ('activo', 'suspendido', 'baja')),
  niche_id          text,
  plan_provenance   text not null default 'provisional_no_acordado',
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  suspended_at      timestamptz,
  deprovisioned_at  timestamptz
);

-- Catálogo propio del CRM: el panel es dueño de nombre y precio; el CRM es dueño de funciones y topes.
-- Sin tenant_id: es configuración de plataforma, no dato de cliente.
create table if not exists plan_catalog (
  plan_key       text primary key check (plan_key in ('inicio', 'pro', 'equipo')),
  nombre_visible text not null,
  funciones      jsonb not null check (jsonb_typeof(funciones) = 'array'),
  topes          jsonb not null check (jsonb_typeof(topes) = 'object'),
  provenance     text not null default 'provisional_no_acordado',
  updated_at     timestamptz not null default now()
);

insert into plan_catalog (plan_key, nombre_visible, funciones, topes)
values
  ('inicio', 'Inicio',
   '["mensajeria_whatsapp","cotizaciones","tickets_sla","importacion_masiva"]',
   '{"usuarios_max":2,"numeros_wa":1,"contactos_max":2500,"mensajes_mes_por_numero":3000,"mensajes_marketing_mes":1500,"tokens_ia_mes":300000}'),
  ('pro', 'Pro',
   '["mensajeria_whatsapp","cotizaciones","tickets_sla","importacion_masiva","campanas","automatizaciones","reporteria_programada","agente_ia"]',
   '{"usuarios_max":5,"numeros_wa":2,"contactos_max":10000,"mensajes_mes_por_numero":12000,"mensajes_marketing_mes":5000,"tokens_ia_mes":1200000}'),
  ('equipo', 'Equipo',
   '["todas"]',
   '{"usuarios_max":12,"numeros_wa":4,"contactos_max":30000,"mensajes_mes_por_numero":40000,"mensajes_marketing_mes":15000,"tokens_ia_mes":3000000}')
on conflict (plan_key) do nothing;

-- Consumo por negocio. fuente distingue medido, simulado y no medido: un simulado nunca se cuenta
-- como gasto real y un no medido nunca se cuenta como cero.
create table if not exists usage (
  id        uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  periodo   text not null,
  recurso   text not null check (recurso in ('contactos','mensajes','tokens_ia','usuarios','numeros_wa','correos','almacenamiento')),
  cantidad  bigint not null default 0,
  fuente    text not null check (fuente in ('medido','simulado','no_medido')),
  at        timestamptz not null default now(),
  unique (tenant_id, periodo, recurso, fuente)
);

create table if not exists users (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenants(id),
  email      text not null,
  nombre     text not null,
  rol        text not null check (rol in ('dueno','admin','vendedor','agente','lector')),
  estado     text not null default 'activo' check (estado in ('activo','inactivo')),
  created_at timestamptz not null default now(),
  unique (tenant_id, email)
);

-- Esquema de dominio de las etapas 2 a 10. Se crea ahora, con RLS desde el primer día, para que
-- ninguna etapa posterior tenga que reformar el aislamiento. Las rutas llegan en su etapa.
create table if not exists empresas (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenants(id),
  nombre       text not null,
  nit          text,
  external_ref text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (tenant_id, external_ref)
);

create table if not exists contactos (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references tenants(id),
  empresa_id     uuid references empresas(id),
  nombre         text not null,
  email          text,
  telefono       text,
  origen         text,
  consentimiento jsonb,
  external_ref   text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (tenant_id, external_ref)
);

create table if not exists negocios (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references tenants(id),
  contacto_id    uuid references contactos(id),
  empresa_id     uuid references empresas(id),
  titulo         text not null,
  etapa          text not null default 'nuevo',
  valor_cents    bigint,
  moneda         text not null default 'COP',
  probabilidad   integer,
  ganado         boolean not null default false,
  perdido        boolean not null default false,
  motivo_perdida text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table if not exists actividades (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants(id),
  negocio_id  uuid references negocios(id),
  contacto_id uuid references contactos(id),
  tipo        text not null,
  descripcion text,
  due_at      timestamptz,
  done_at     timestamptz,
  created_at  timestamptz not null default now()
);

create table if not exists cotizaciones (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants(id),
  negocio_id  uuid references negocios(id),
  numero      text not null,
  estado      text not null default 'borrador',
  total_cents bigint,
  moneda      text not null default 'COP',
  emitida_at  timestamptz,
  aceptada_at timestamptz,
  created_at  timestamptz not null default now(),
  unique (tenant_id, numero)
);

create table if not exists tickets (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants(id),
  contacto_id uuid references contactos(id),
  asunto      text not null,
  estado      text not null default 'abierto',
  prioridad   text not null default 'normal',
  cola        text,
  sla_due_at  timestamptz,
  resuelto_at timestamptz,
  created_at  timestamptz not null default now()
);

create table if not exists mensajes (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants(id),
  ticket_id     uuid references tickets(id),
  contacto_id   uuid references contactos(id),
  canal         text not null default 'whatsapp',
  direccion     text not null check (direccion in ('entrante','saliente')),
  plantilla_id  text,
  categoria     text,
  csw_id        text,
  estado        text not null default 'pendiente',
  costo_cents   bigint,
  costo_reason  text,
  external_id   text,
  created_at    timestamptz not null default now(),
  unique (tenant_id, external_id)
);

create table if not exists campanas (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants(id),
  nombre        text not null,
  estado        text not null default 'borrador',
  segmento      jsonb,
  programada_at timestamptz,
  created_at    timestamptz not null default now()
);

create table if not exists eventos_outbox (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenants(id),
  tipo       text not null,
  payload    jsonb not null,
  trace_id   text,
  dedupe_key text not null,
  estado     text not null default 'pendiente',
  at         timestamptz not null default now(),
  unique (tenant_id, dedupe_key)
);

-- Un índice por tenant para que ninguna etapa posterior pueda justificar un escaneo completo.
do $indices$
declare
  t text;
begin
  foreach t in array array[
    'tenants','usage','users','empresas','contactos','negocios','actividades',
    'cotizaciones','tickets','mensajes','campanas','eventos_outbox'
  ] loop
    execute format('create index if not exists %I on %I (tenant_id)', 'idx_' || t || '_tenant', t);
  end loop;
end
$indices$;

-- RLS: cuatro políticas por tabla, una por operación. current_setting se normaliza con nullif para
-- que un valor vacío no reviente el cast y, al no haber tenant, la comparación dé NULL (fail closed).
do $rls$
declare
  t text;
  cond text;
begin
  cond := 'tenant_id = nullif(current_setting($x$app.tenant_id$x$, true), $x$$x$)::uuid';
  foreach t in array array[
    'tenants','usage','users','empresas','contactos','negocios','actividades',
    'cotizaciones','tickets','mensajes','campanas','eventos_outbox'
  ] loop
    execute format('alter table %I enable row level security', t);

    execute format('drop policy if exists %I on %I', t || '_select', t);
    execute format('create policy %I on %I for select using (%s)', t || '_select', t, cond);

    execute format('drop policy if exists %I on %I', t || '_insert', t);
    execute format('create policy %I on %I for insert with check (%s)', t || '_insert', t, cond);

    execute format('drop policy if exists %I on %I', t || '_update', t);
    execute format('create policy %I on %I for update using (%s) with check (%s)', t || '_update', t, cond, cond);

    execute format('drop policy if exists %I on %I', t || '_delete', t);
    execute format('create policy %I on %I for delete using (%s)', t || '_delete', t, cond);
  end loop;
end
$rls$;

-- api_tokens y audit_log son metadatos de plataforma/registro inmutable. Reciben las cuatro
-- políticas para que la puerta sea uniforme, pero las de escritura son explícitamente falsas:
-- la integridad no depende de que el Worker se porte bien, depende de los GRANT.
drop policy if exists api_tokens_insert on api_tokens;
create policy api_tokens_insert on api_tokens for insert with check (false);
drop policy if exists api_tokens_update on api_tokens;
create policy api_tokens_update on api_tokens for update using (false) with check (false);
drop policy if exists api_tokens_delete on api_tokens;
create policy api_tokens_delete on api_tokens for delete using (false);

drop policy if exists audit_log_update on audit_log;
create policy audit_log_update on audit_log for update using (false) with check (false);
drop policy if exists audit_log_delete on audit_log;
create policy audit_log_delete on audit_log for delete using (false);

-- Corrección del hallazgo local: touchToken() hacía un UPDATE que el GRANT prohíbe y el guard
-- tragaba el error, así que last_used_at nunca se actualizaba. La función es SECURITY DEFINER,
-- con search_path fijo, firma uuid y un único efecto permitido. No expone SQL arbitrario.
create or replace function crm_touch_token(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $touch$
begin
  update api_tokens
     set last_used_at = now()
   where id = p_id
     and revoked_at is null;
end
$touch$;
-- El REVOKE a PUBLIC se aplica más abajo, junto al resto de funciones de plataforma.

-- Operaciones de plataforma. El llamador es el Worker pagos-suscripciones con un token de usuario
-- y scope tenant:admin; el panel usa tokens de servicio de solo lectura y no puede llamarlas.
create or replace function crm_provision_tenant(
  p_id uuid, p_external_ref text, p_nombre text, p_plan text,
  p_niche_id text default null, p_trace_id text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $provision$
declare
  v_existe boolean;
  v_fila tenants%rowtype;
begin
  if p_id is null or nullif(btrim(coalesce(p_external_ref, '')), '') is null
     or nullif(btrim(coalesce(p_nombre, '')), '') is null then
    raise exception 'parametros_invalidos' using errcode = '22023';
  end if;
  if p_plan not in ('inicio', 'pro', 'equipo') then
    raise exception 'plan_desconocido' using errcode = '22023';
  end if;

  select exists (select 1 from tenants where id = p_id) into v_existe;

  insert into tenants (id, external_ref, nombre, plan, niche_id)
  values (p_id, btrim(p_external_ref), btrim(p_nombre), p_plan, p_niche_id)
  on conflict (id) do nothing;

  select * into v_fila from tenants where id = p_id;

  if not v_existe then
    insert into audit_log (tenant_id, actor, action, target, detail, trace_id)
    values (p_id, 'provision', 'tenant.created', p_external_ref,
            jsonb_build_object('plan', p_plan, 'niche_id', p_niche_id), p_trace_id);
  end if;

  return jsonb_build_object(
    'id', v_fila.id,
    'external_ref', v_fila.external_ref,
    'nombre', v_fila.nombre,
    'plan', v_fila.plan,
    'estado', v_fila.estado,
    'idempotente', v_existe
  );
end
$provision$;

create or replace function crm_set_tenant_estado(
  p_id uuid, p_estado text, p_trace_id text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $estado$
declare
  v_antes text;
  v_despues text;
begin
  if p_estado not in ('activo', 'suspendido', 'baja') then
    raise exception 'estado_desconocido' using errcode = '22023';
  end if;
  select estado into v_antes from tenants where id = p_id;
  if v_antes is null then
    raise exception 'tenant_no_existe' using errcode = 'P0002';
  end if;

  v_despues := p_estado;
  -- Reintentos del worker: el mismo estado no genera otra fila de auditoría.
  if v_antes = v_despues then
    return jsonb_build_object('id', p_id, 'antes', v_antes, 'estado', v_despues, 'idempotente', true);
  end if;
  if v_antes = 'baja' then
    raise exception 'tenant_dado_de_baja' using errcode = '23514';
  end if;

  update tenants
     set estado = v_despues,
         updated_at = now(),
         suspended_at = case when v_despues = 'suspendido' then now() else suspended_at end,
         deprovisioned_at = case when v_despues = 'baja' then now() else deprovisioned_at end
   where id = p_id;

  insert into audit_log (tenant_id, actor, action, target, detail, trace_id)
  values (p_id, 'provision', 'tenant.estado', p_id::text,
          jsonb_build_object('antes', v_antes, 'despues', v_despues), p_trace_id);

  return jsonb_build_object('id', p_id, 'antes', v_antes, 'estado', v_despues, 'idempotente', false);
end
$estado$;

create or replace function crm_tenant_estado(p_id uuid) returns text
language sql stable security definer set search_path = public
as $estado$ select estado from tenants where id = p_id $estado$;

-- Lecturas para Ultra Admin: solo agregados. No hay datos personales, y lo que no tiene fuente
-- se entrega como null con una razón explícita.
create or replace function crm_platform_businesses() returns jsonb
language sql stable security definer set search_path = public
as $negocios$
  select coalesce(jsonb_agg(jsonb_build_object(
    'external_ref', t.external_ref,
    'nombre', t.nombre,
    'plan', t.plan,
    'estado', t.estado,
    'contactos', (select count(*) from contactos c where c.tenant_id = t.id),
    'negocios', (select count(*) from negocios n where n.tenant_id = t.id),
    'tickets_abiertos', (select count(*) from tickets k where k.tenant_id = t.id and k.estado = 'abierto'),
    'vence', null,
    'vence_reason', 'sin_fuente'
  ) order by t.external_ref), '[]'::jsonb)
  from tenants t
$negocios$;

create or replace function crm_platform_business(p_ref text) returns jsonb
language sql stable security definer set search_path = public
as $negocio$
  select (select jsonb_build_object(
    'external_ref', t.external_ref,
    'nombre', t.nombre,
    'plan', t.plan,
    'estado', t.estado,
    'niche_id', t.niche_id,
    'contactos', (select count(*) from contactos c where c.tenant_id = t.id),
    'negocios', (select count(*) from negocios n where n.tenant_id = t.id),
    'negocios_ganados', (select count(*) from negocios n where n.tenant_id = t.id and n.ganado),
    'tickets_abiertos', (select count(*) from tickets k where k.tenant_id = t.id and k.estado = 'abierto'),
    'vence', null,
    'vence_reason', 'sin_fuente'
  ) from tenants t where t.external_ref = p_ref)
$negocio$;

create or replace function crm_platform_metrics(p_periodo text) returns jsonb
language sql stable security definer set search_path = public
as $metricas$
  select jsonb_build_object(
    'periodo', p_periodo,
    'negocios_activos', (select count(*) from tenants where estado = 'activo'),
    'negocios_suspendidos', (select count(*) from tenants where estado = 'suspendido'),
    'contactos', (select count(*) from contactos),
    'negocios', (select count(*) from negocios),
    'negocios_ganados', (select count(*) from negocios where ganado),
    'tickets_abiertos', (select count(*) from tickets where estado = 'abierto'),
    'primera_respuesta', null,
    'primera_respuesta_reason', 'sin_fuente: etapa 9',
    'costo_meta_cop', null,
    'costo_meta_cop_reason', 'sin_fuente: tarifa Meta en COP no verificada'
  )
$metricas$;

create or replace function crm_platform_usage(p_periodo text) returns jsonb
language sql stable security definer set search_path = public
as $uso$
  select jsonb_build_object(
    'periodo', p_periodo,
    'por_recurso', coalesce((
      select jsonb_agg(jsonb_build_object('recurso', u.recurso, 'cantidad', u.cantidad, 'fuente', u.fuente)
                       order by u.recurso)
      from (select recurso, sum(cantidad) as cantidad, fuente
              from usage where periodo = p_periodo
             group by recurso, fuente) u
    ), '[]'::jsonb),
    'demos', null,
    'demos_reason', 'sin_fuente: etapa 12'
  )
$uso$;

-- PostgreSQL concede EXECUTE a PUBLIC por defecto. Aunque las funciones son de solo lectura o
-- están acotadas, ninguna debe ser invocable por un rol distinto del Worker autorizado.
revoke all on function crm_touch_token(uuid) from public;
revoke all on function crm_provision_tenant(uuid, text, text, text, text, text) from public;
revoke all on function crm_set_tenant_estado(uuid, text, text) from public;
revoke all on function crm_tenant_estado(uuid) from public;
revoke all on function crm_platform_businesses() from public;
revoke all on function crm_platform_business(text) from public;
revoke all on function crm_platform_metrics(text) from public;
revoke all on function crm_platform_usage(text) from public;

-- GRANTs. No hay DELETE: baja es lógica y la supresión física llega en la etapa 15 con decisión
-- explícita del dueño. Los revoke explícitos evitan que un grant anterior quede colgado.
do $grants$
begin
  if to_regrole('crm_app') is not null then
    grant usage on schema public to crm_app;

    grant select on api_tokens, audit_log, plan_catalog, crm_migrations to crm_app;
    grant insert on audit_log to crm_app;

    grant select, insert, update on
      tenants, usage, users, empresas, contactos, negocios, actividades,
      cotizaciones, tickets, mensajes, campanas, eventos_outbox
    to crm_app;

    revoke insert, update, delete, truncate on api_tokens from crm_app;
    revoke update, delete, truncate on audit_log from crm_app;
    revoke delete, truncate on tenants, usage, users, empresas, contactos, negocios,
      actividades, cotizaciones, tickets, mensajes, campanas, eventos_outbox from crm_app;

    grant execute on function crm_touch_token(uuid) to crm_app;
    grant execute on function crm_provision_tenant(uuid, text, text, text, text, text) to crm_app;
    grant execute on function crm_set_tenant_estado(uuid, text, text) to crm_app;
    grant execute on function crm_tenant_estado(uuid) to crm_app;
    grant execute on function crm_platform_businesses() to crm_app;
    grant execute on function crm_platform_business(text) to crm_app;
    grant execute on function crm_platform_metrics(text) to crm_app;
    grant execute on function crm_platform_usage(text) to crm_app;

    raise notice 'Etapa 1: RLS, GRANTs y funciones de plataforma aplicados a crm_app';
  else
    raise notice 'Falta el rol crm_app: créalo en Neon y reejecuta npm run db:migrate';
  end if;
end
$grants$;

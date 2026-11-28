-- 0003_events_v2 · etapa 2, P1: envelope versionado, outbox con lease/backoff/DLQ, webhooks e
-- idempotencia de consumidor. Aditiva y reejecutable. Las filas antiguas conservan id, tipo,
-- payload y dedupe_key; solo se les asigna versión 1 y un event_id igual a su id.
-- Ninguna función acepta SQL del llamador. Todas son SECURITY DEFINER con search_path fijo.

alter table eventos_outbox add column if not exists event_id uuid;
alter table eventos_outbox add column if not exists event_version integer not null default 1;
alter table eventos_outbox add column if not exists schema_url text;
alter table eventos_outbox add column if not exists occurred_at timestamptz;
alter table eventos_outbox add column if not exists causation_id uuid;
alter table eventos_outbox add column if not exists correlation_id text;
alter table eventos_outbox add column if not exists locked_at timestamptz;
alter table eventos_outbox add column if not exists locked_until timestamptz;
alter table eventos_outbox add column if not exists attempts integer not null default 0;
alter table eventos_outbox add column if not exists next_attempt_at timestamptz;
alter table eventos_outbox add column if not exists last_error text;
alter table eventos_outbox add column if not exists dlq_at timestamptz;

update eventos_outbox
   set event_id = id,
       occurred_at = coalesce(occurred_at, at)
 where event_id is null;

create unique index if not exists idx_outbox_event_id on eventos_outbox (tenant_id, event_id);
create index if not exists idx_outbox_estado_next on eventos_outbox (estado, next_attempt_at, at);

-- Recepción idempotente: un event_id repetido no ejecuta dos veces su efecto. INSERT y efecto están
-- en la misma decisión de la función, no en dos llamadas separadas.
create table if not exists eventos_recibidos (
  tenant_id   uuid not null references tenants(id),
  event_id    uuid not null,
  tipo        text not null,
  trace_id    text,
  processed_at timestamptz not null default now(),
  primary key (tenant_id, event_id)
);

-- Configuración de endpoints salientes. Aquí NO se guarda el secreto de firma: vive en
-- `wrangler secret` y se identifica por `kid`, con dos versiones activas durante la rotación.
create table if not exists webhook_endpoints (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants(id),
  url         text not null check (url ~ '^https://'),
  event_types jsonb not null check (jsonb_typeof(event_types) = 'array'),
  activo      boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (tenant_id, url)
);

-- Bitácora de entrega. El estado de reintento/DLQ vive en eventos_outbox; esta tabla es el rastro
-- observable de cada intento, con el `kid` usado pero nunca el secreto.
create table if not exists webhook_deliveries (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants(id),
  endpoint_id   uuid not null references webhook_endpoints(id),
  event_id      uuid not null,
  status        text not null check (status in ('ok','reintentando','dlq')),
  response_code integer,
  signature_kid text not null,
  at            timestamptz not null default now()
);

do $indices_3$
declare
  t text;
begin
  foreach t in array array['eventos_recibidos','webhook_endpoints','webhook_deliveries'] loop
    execute format('create index if not exists %I on %I (tenant_id)', 'idx_' || t || '_tenant', t);
  end loop;
end
$indices_3$;

do $rls_3$
declare
  t text;
  cond text;
begin
  cond := 'tenant_id = nullif(current_setting($x$app.tenant_id$x$, true), $x$$x$)::uuid';
  foreach t in array array['eventos_recibidos','webhook_endpoints','webhook_deliveries'] loop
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
$rls_3$;

-- Reclamo con lease. SKIP LOCKED evita que dos relays procesen la misma fila; el lease expira a
-- dos minutos y `crm_outbox_liberal` devuelve las filas huérfanas a 'reintentando'.
create or replace function crm_outbox_claim(p_limit integer, p_now timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = public
as $claim$
declare
  v jsonb;
  n integer := least(greatest(coalesce(p_limit, 10), 1), 100);
begin
  with elegidas as (
    select id
      from eventos_outbox
     where estado in ('pendiente','reintentando')
       and dlq_at is null
       and (locked_until is null or locked_until <= p_now)
       and (next_attempt_at is null or next_attempt_at <= p_now)
     order by at
     limit n
       for update skip locked
  ), tomadas as (
    update eventos_outbox o
       set estado = 'en_proceso',
           locked_at = p_now,
           locked_until = p_now + interval '2 minutes'
      from elegidas e
     where o.id = e.id
    returning o.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id,
    'tenant_id', tenant_id,
    'tipo', tipo,
    'payload', payload,
    'event_id', event_id,
    'event_version', event_version,
    'schema_url', schema_url,
    'occurred_at', occurred_at,
    'trace_id', trace_id,
    'causation_id', causation_id,
    'correlation_id', correlation_id,
    'attempts', attempts,
    'dedupe_key', dedupe_key
  ) order by at), '[]'::jsonb)
    into v
    from tomadas;
  return v;
end
$claim$;

create or replace function crm_outbox_finish(
  p_id uuid,
  p_resultado text,
  p_error text,
  p_attempts integer,
  p_next timestamptz,
  p_now timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = public
as $finish$
begin
  if p_resultado not in ('ok','reintentando','dlq') then
    raise exception 'resultado_invalido' using errcode = '22023';
  end if;

  update eventos_outbox
     set estado = case p_resultado
                    when 'ok' then 'entregado'
                    when 'dlq' then 'dlq'
                    else 'reintentando'
                  end,
         attempts = case when p_resultado = 'ok' then attempts
                         else greatest(coalesce(p_attempts, 0), attempts + 1) end,
         last_error = p_error,
         next_attempt_at = case when p_resultado in ('ok','dlq') then null else p_next end,
         dlq_at = case when p_resultado = 'dlq' then p_now else dlq_at end,
         locked_at = null,
         locked_until = null
   where id = p_id and estado = 'en_proceso';
  return found;
end
$finish$;

create or replace function crm_outbox_liberal(p_now timestamptz)
returns integer
language plpgsql
security definer
set search_path = public
as $liberal$
declare
  n integer;
begin
  update eventos_outbox
     set estado = 'reintentando', locked_at = null, locked_until = null
   where estado = 'en_proceso' and locked_until <= p_now;
  get diagnostics n = row_count;
  return n;
end
$liberal$;

create or replace function crm_outbox_metrics()
returns jsonb
language plpgsql
security definer
set search_path = public
as $metrics$
declare
  v jsonb;
begin
  select jsonb_object_agg(coalesce(estado, 'desconocido'), n)
    into v
    from (select estado, count(*)::int as n from eventos_outbox group by estado) e;
  return jsonb_build_object(
    'por_estado', coalesce(v, '{}'::jsonb),
    'dlq_depth', coalesce((v->>'dlq')::int, 0),
    'pendientes', coalesce((v->>'pendiente')::int, 0) + coalesce((v->>'reintentando')::int, 0),
    'en_proceso', coalesce((v->>'en_proceso')::int, 0)
  );
end
$metrics$;

create or replace function crm_recibido(
  p_tenant_id uuid,
  p_event_id uuid,
  p_tipo text,
  p_trace text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $recibido$
declare
  v uuid;
begin
  insert into eventos_recibidos (tenant_id, event_id, tipo, trace_id)
  values (p_tenant_id, p_event_id, p_tipo, p_trace)
  on conflict (tenant_id, event_id) do nothing
  returning event_id into v;
  return v is not null;
end
$recibido$;

create or replace function crm_webhook_endpoint(
  p_tenant_id uuid,
  p_url text,
  p_event_types jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $endpoint$
declare
  v uuid;
begin
  if p_url is null or p_url !~ '^https://' or length(p_url) > 2048
     or jsonb_typeof(p_event_types) is distinct from 'array' then
    raise exception 'endpoint_invalido' using errcode = '22023';
  end if;

  insert into webhook_endpoints (tenant_id, url, event_types)
  values (p_tenant_id, p_url, p_event_types)
  on conflict (tenant_id, url)
  do update set event_types = excluded.event_types, activo = true
  returning id into v;
  return v;
end
$endpoint$;

-- Recepción atómica: el registro de consumidor y la outbox se insertan en UNA transacción. Si falla
-- cualquiera de las dos, se revierte la otra: un reintento vuelve a procesar el evento y no queda un
-- `event_id` marcado como recibido sin su publicación.
create or replace function crm_recibir_evento(
  p_tenant_id uuid,
  p_event_id uuid,
  p_tipo text,
  p_payload jsonb,
  p_trace text,
  p_schema_url text,
  p_occurred_at timestamptz,
  p_causation_id uuid,
  p_correlation_id text,
  p_dedupe_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $recibir$
declare
  v_recibido uuid;
  v_publicado uuid;
begin
  if p_tenant_id is null or p_event_id is null or p_tipo is null
     or jsonb_typeof(p_payload) is distinct from 'object'
     or p_dedupe_key is null or p_schema_url is null then
    raise exception 'evento_invalido' using errcode = '22023';
  end if;

  insert into eventos_recibidos (tenant_id, event_id, tipo, trace_id)
  values (p_tenant_id, p_event_id, p_tipo, p_trace)
  on conflict (tenant_id, event_id) do nothing
  returning event_id into v_recibido;

  if v_recibido is not null then
    insert into eventos_outbox (
      tenant_id, tipo, payload, trace_id, dedupe_key, event_id, event_version,
      schema_url, occurred_at, causation_id, correlation_id
    )
    values (
      p_tenant_id, p_tipo, p_payload, p_trace, p_dedupe_key, p_event_id, 1,
      p_schema_url, coalesce(p_occurred_at, now()), p_causation_id, p_correlation_id
    )
    on conflict (tenant_id, dedupe_key) do nothing
    returning id into v_publicado;
  end if;

  return jsonb_build_object(
    'nuevo', v_recibido is not null,
    'publicado', v_publicado is not null,
    'outbox_id', v_publicado
  );
end
$recibir$;

revoke all on function crm_outbox_claim(integer, timestamptz) from public;
revoke all on function crm_outbox_finish(uuid, text, text, integer, timestamptz, timestamptz) from public;
revoke all on function crm_outbox_liberal(timestamptz) from public;
revoke all on function crm_outbox_metrics() from public;
revoke all on function crm_recibido(uuid, uuid, text, text) from public;
revoke all on function crm_webhook_endpoint(uuid, text, jsonb) from public;
revoke all on function crm_recibir_evento(uuid, uuid, text, jsonb, text, text, timestamptz, uuid, text, text) from public;

do $grants_3$
begin
  if to_regrole('crm_app') is not null then
    grant select, insert, update on
      eventos_outbox, eventos_recibidos, webhook_endpoints, webhook_deliveries
    to crm_app;
    revoke delete, truncate on
      eventos_outbox, eventos_recibidos, webhook_endpoints, webhook_deliveries
    from crm_app;

    grant execute on function crm_outbox_claim(integer, timestamptz) to crm_app;
    grant execute on function crm_outbox_finish(uuid, text, text, integer, timestamptz, timestamptz) to crm_app;
    grant execute on function crm_outbox_liberal(timestamptz) to crm_app;
    grant execute on function crm_outbox_metrics() to crm_app;
    grant execute on function crm_recibido(uuid, uuid, text, text) to crm_app;
    grant execute on function crm_webhook_endpoint(uuid, text, jsonb) to crm_app;
    grant execute on function crm_recibir_evento(uuid, uuid, text, jsonb, text, text, timestamptz, uuid, text, text) to crm_app;

    raise notice 'P1: outbox, consumo idempotente y endpoints de webhook aplicados a crm_app';
  else
    raise notice 'Falta el rol crm_app: créalo en Neon y reejecuta npm run db:migrate';
  end if;
end
$grants_3$;

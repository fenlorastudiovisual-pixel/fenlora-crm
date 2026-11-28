-- 0002_plataforma · etapa 2: enforcement de RBAC, idempotencia, rate limiting y rotación de tokens.
-- Aditiva y reejecutable: toda sentencia usa IF NOT EXISTS / CREATE OR REPLACE. Ninguna función recibe
-- SQL del llamador; todas son SECURITY DEFINER con search_path fijo y firma nominal. Lo que no hay
-- fuente (tarifas, precios, vencimientos) sigue sin inventarse.

-- Enlace opcional entre una credencial de usuario y la fila de `users` que determina su rol.
-- Los tokens de servicio (Ultra Admin) permanecen con user_id NULL: su autoridad son los scopes.
alter table api_tokens add column if not exists user_id uuid;

-- Idempotencia HTTP. La llave es del tenant, no global: dos negocios pueden usar la misma clave sin
-- verse la respuesta del otro. `en_proceso` reserva la clave; `completado` fija el primer status/body.
create table if not exists idempotency_keys (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants(id),
  clave         text not null check (char_length(clave) between 1 and 200),
  metodo        text not null check (metodo in ('POST','PUT','PATCH','DELETE')),
  ruta          text not null,
  estado        text not null default 'en_proceso' check (estado in ('en_proceso','completado')),
  status        integer,
  respuesta     jsonb,
  created_at    timestamptz not null default now(),
  completed_at  timestamptz,
  locked_at     timestamptz not null default now(),
  unique (tenant_id, clave)
);

-- Contador por tenant y ventana. Vive en Neon, nunca en la memoria del Worker: dos instancias del
-- Worker deben ver el mismo contador o el límite se puede esquivar cambiando de instancia.
create table if not exists rate_limits (
  tenant_id  uuid not null references tenants(id),
  ventana    text not null check (ventana in ('write_minuto','read_minuto')),
  inicio     timestamptz not null,
  cantidad   bigint not null default 0,
  primary key (tenant_id, ventana, inicio)
);

do $indices_2$
declare
  t text;
begin
  foreach t in array array['idempotency_keys','rate_limits'] loop
    execute format('create index if not exists %I on %I (tenant_id)', 'idx_' || t || '_tenant', t);
  end loop;
end
$indices_2$;

-- Las cuatro operaciones se cubren también en las tablas nuevas para que check-rls no pueda
-- conformarse con una sola política SELECT. current_setting se normaliza con nullif: sin tenant,
-- el cast da NULL y la comparación no filtra nada (fail closed).
do $rls_2$
declare
  t text;
  cond text;
begin
  cond := 'tenant_id = nullif(current_setting($x$app.tenant_id$x$, true), $x$$x$)::uuid';
  foreach t in array array['idempotency_keys','rate_limits'] loop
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
$rls_2$;

-- Rotación: la credencial anterior se revoca y la nueva se inserto en la misma transacción de la
-- función. El Worker no tiene INSERT/UPDATE sobre api_tokens, así que no puede eludir este flujo.
create or replace function crm_rotate_api_token(
  p_hash_actual text,
  p_hash_nuevo text,
  p_nombre text,
  p_trace text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $rotate$
declare
  v_actual record;
  v_id uuid;
begin
  if p_hash_actual is null or p_hash_nuevo is null or p_hash_actual = p_hash_nuevo then
    raise exception 'hashes_invalidos' using errcode = '22023';
  end if;

  select id, name, kind, scopes, tenant_id, user_id
    into v_actual
    from api_tokens
   where token_hash = p_hash_actual and revoked_at is null;

  if not found then
    raise exception 'token_invalido' using errcode = '22023';
  end if;

  update api_tokens set revoked_at = now()
   where id = v_actual.id and revoked_at is null;

  insert into api_tokens (name, kind, scopes, token_hash, tenant_id, user_id)
  values (
    coalesce(nullif(btrim(coalesce(p_nombre, '')), ''), v_actual.name),
    v_actual.kind,
    v_actual.scopes,
    p_hash_nuevo,
    v_actual.tenant_id,
    v_actual.user_id
  )
  returning id into v_id;

  insert into audit_log (tenant_id, actor, action, target, detail, trace_id)
  values (
    coalesce(v_actual.tenant_id, '00000000-0000-0000-0000-000000000001'::uuid),
    'tokens',
    'token_rotado',
    v_id::text,
    jsonb_build_object('anterior', v_actual.id, 'nuevo', v_id),
    p_trace
  );

  return jsonb_build_object(
    'id', v_id,
    'anterior', v_actual.id,
    'nombre', coalesce(nullif(btrim(coalesce(p_nombre, '')), ''), v_actual.name),
    'tenant_id', v_actual.tenant_id
  );
end
$rotate$;

-- Revocación explícita. La credencial que ejecuta la petición no puede revocarse a sí misma: eso
-- convertiría un endpoint de seguridad en un corte de servicio accidental.
create or replace function crm_revoke_api_token(
  p_id uuid,
  p_tenant_id uuid,
  p_current_id uuid,
  p_trace text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $revoke$
declare
  v record;
begin
  if p_id is null or p_id = p_current_id then
    raise exception 'revocacion_no_permitida' using errcode = '22023';
  end if;

  -- El tenant del llamador acota la revocación: un token no puede revocar credenciales de otro
  -- negocio aunque conozca su UUID. tenant_id NULL es el ámbito de plataforma.
  update api_tokens
     set revoked_at = now()
   where id = p_id
     and revoked_at is null
     and tenant_id is not distinct from p_tenant_id
   returning id, name, tenant_id into v;

  if not found then
    return jsonb_build_object('revocado', false);
  end if;

  insert into audit_log (tenant_id, actor, action, target, detail, trace_id)
  values (
    coalesce(v.tenant_id, '00000000-0000-0000-0000-000000000001'::uuid),
    'tokens',
    'token_revocado',
    v.id::text,
    jsonb_build_object('nombre', v.name),
    p_trace
  );

  return jsonb_build_object('revocado', true, 'id', v.id, 'nombre', v.name);
end
$revoke$;

-- PostgreSQL concede EXECUTE a PUBLIC por defecto. Ninguna función nueva queda expuesta a otro rol.
revoke all on function crm_rotate_api_token(text, text, text, text) from public;
revoke all on function crm_revoke_api_token(uuid, uuid, uuid, text) from public;

do $grants_2$
begin
  if to_regrole('crm_app') is not null then
    grant select, insert, update on idempotency_keys, rate_limits to crm_app;
    revoke delete, truncate on idempotency_keys, rate_limits from crm_app;

    grant execute on function crm_rotate_api_token(text, text, text, text) to crm_app;
    grant execute on function crm_revoke_api_token(uuid, uuid, uuid, text) to crm_app;

    raise notice 'Etapa 2: idempotencia, rate limiting y rotación de tokens aplicados a crm_app';
  else
    raise notice 'Falta el rol crm_app: créalo en Neon y reejecuta npm run db:migrate';
  end if;
end
$grants_2$;

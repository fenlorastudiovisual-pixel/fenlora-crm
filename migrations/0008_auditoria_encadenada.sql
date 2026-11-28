-- 0008 · ETAPA 4 APLICADA EN NEON EL 2026-11-28 · VERIFICADA.
-- El dueño ejecutó las 28 sentencias en el editor SQL de Neon ("Statement executed successfully") y
-- npm run db:migrate la encontró como "ya aplicada" en crm_migrations. No se borraron datos.
-- El resultado de check:rls y check:etapa3 está en README.md y en el apéndice V.15 del informe.
--
-- Alcance propuesto, sin inventar decisiones de negocio:
--   * auditoría encadenada: `audit_log` recibe secuencia por tenant, hash anterior y hash del registro.
--   * field_audit: se documenta como convención dentro de `audit_log` (action = campo.actualizado),
--     no crea una tabla paralela ni fija qué campos deben auditarse.
--   * legal_hold y retencion_politicas: tablas nuevas con RLS en cuatro operaciones. `dias` queda
--     NULL por diseño: la política de retención la decide el dueño. No hay DELETE, TRUNCATE ni job
--     de purga. `crm_evaluar_retencion` solo informa.
-- No fija decisiones de negocio, plazos de retención ni región de datos.

-- 1. Columnas de cadena. Las filas antiguas se sellan más abajo, sin reescribir actor/action/detail.
alter table audit_log add column if not exists secuencia bigint;
alter table audit_log add column if not exists hash_anterior text;
alter table audit_log add column if not exists hash_registro text;

-- 2. Canonicalización compartida: jsonb::text es determinista, concat trata NULL como cadena vacía.
create or replace function crm_hash_audit_registro(
  p_tenant_id uuid, p_secuencia bigint, p_hash_anterior text,
  p_actor text, p_action text, p_target text, p_detail jsonb, p_trace_id text
) returns text
language sql immutable
set search_path = public
as $hash$
  select encode(sha256(convert_to(concat(
    p_tenant_id::text, '|', p_secuencia::text, '|', coalesce(p_hash_anterior, ''), '|',
    coalesce(p_actor, ''), '|', coalesce(p_action, ''), '|', coalesce(p_target, ''), '|',
    coalesce(p_detail::text, ''), '|', coalesce(p_trace_id, '')
  ), 'UTF8')), 'hex');
$hash$;

-- 3. Sello automático en INSERT. El bloqueo por tenant evita dos filas con la misma secuencia.
create or replace function crm_sellar_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $sellar$
declare
  v_seq bigint;
  v_hash text;
begin
  if new.tenant_id is null then
    raise exception 'tenant_requerido' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext(new.tenant_id::text));

  select coalesce(max(a.secuencia), 0) + 1 into v_seq
    from audit_log a where a.tenant_id = new.tenant_id and a.secuencia is not null;
  select a.hash_registro into v_hash
    from audit_log a
   where a.tenant_id = new.tenant_id and a.secuencia is not null
   order by a.secuencia desc limit 1;

  new.secuencia := v_seq;
  new.hash_anterior := coalesce(v_hash, repeat('0', 64));
  new.hash_registro := crm_hash_audit_registro(
    new.tenant_id, new.secuencia, new.hash_anterior,
    new.actor, new.action, new.target, new.detail, new.trace_id
  );
  return new;
end
$sellar$;

drop trigger if exists audit_log_sellar on audit_log;
create trigger audit_log_sellar before insert on audit_log
for each row execute function crm_sellar_audit();

-- 4. Backfill de filas existentes. Se ejecutaría como dueño (no como crm_app) y solo rellena
--    secuencia y hashes; no borra ni modifica el contenido de auditoría ya registrado.
do $backfill$
declare
  r record;
  v_seq bigint;
  v_hash text;
begin
  for r in
    select id, tenant_id from audit_log where secuencia is null order by tenant_id, at, id
  loop
    select coalesce(max(a.secuencia), 0) + 1 into v_seq
      from audit_log a where a.tenant_id = r.tenant_id and a.secuencia is not null;
    select a.hash_registro into v_hash
      from audit_log a
     where a.tenant_id = r.tenant_id and a.secuencia is not null
     order by a.secuencia desc limit 1;

    update audit_log a
       set secuencia = v_seq,
           hash_anterior = coalesce(v_hash, repeat('0', 64)),
           hash_registro = crm_hash_audit_registro(
             r.tenant_id, v_seq, coalesce(v_hash, repeat('0', 64)),
             a.actor, a.action, a.target, a.detail, a.trace_id
           )
     where a.id = r.id;
  end loop;
end
$backfill$;

-- 5. Verificación de la cadena. No reescribe nada: devuelve ok, registros y la primera grieta.
create or replace function crm_verificar_cadena_auditoria(p_tenant_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $verificar$
declare
  r record;
  v_esperado text := repeat('0', 64);
  v_seq bigint := 0;
  v_filas integer := 0;
  v_error text;
begin
  if p_tenant_id is null then
    raise exception 'tenant_requerido' using errcode = '22023';
  end if;

  for r in
    select secuencia, hash_anterior, hash_registro, actor, action, target, detail, trace_id
      from audit_log
     where tenant_id = p_tenant_id
     order by secuencia, at, id
  loop
    v_seq := v_seq + 1;
    if r.secuencia is distinct from v_seq then
      v_error := 'secuencia'; exit;
    end if;
    if coalesce(r.hash_anterior, '') <> v_esperado then
      v_error := 'hash_anterior'; exit;
    end if;
    v_esperado := crm_hash_audit_registro(
      p_tenant_id, v_seq, r.hash_anterior, r.actor, r.action, r.target, r.detail, r.trace_id
    );
    if r.hash_registro is distinct from v_esperado then
      v_error := 'hash_registro'; exit;
    end if;
    v_filas := v_filas + 1;
  end loop;

  return jsonb_build_object(
    'ok', v_error is null, 'registros', v_filas,
    'ultima_secuencia', v_seq, 'error', v_error
  );
end
$verificar$;

-- 6. field_audit como convención sobre audit_log. El dueño decide qué campos se registran.
create or replace function crm_registrar_campo(
  p_tenant_id uuid, p_tabla text, p_registro_id uuid, p_campo text,
  p_anterior jsonb, p_nuevo jsonb, p_actor text, p_trace_id text default null
) returns uuid
language plpgsql
security definer
set search_path = public
as $campo$
declare
  v_id uuid;
begin
  if p_tenant_id is null or nullif(btrim(coalesce(p_tabla, '')), '') is null
     or p_registro_id is null or nullif(btrim(coalesce(p_campo, '')), '') is null then
    raise exception 'parametros_invalidos' using errcode = '22023';
  end if;

  insert into audit_log (tenant_id, actor, action, target, detail, trace_id)
  values (
    p_tenant_id, coalesce(p_actor, 'sistema'), 'campo.actualizado',
    lower(btrim(p_tabla)) || ':' || p_registro_id::text || ':' || lower(btrim(p_campo)),
    jsonb_build_object('campo', lower(btrim(p_campo)), 'anterior', p_anterior, 'nuevo', p_nuevo),
    p_trace_id
  )
  returning id into v_id;
  return v_id;
end
$campo$;

-- 7. Tablas nuevas. `dias` sin valor por defecto: fijar un plazo es decisión del dueño.
create table if not exists legal_hold (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants(id),
  tabla         text not null,
  registro_id   uuid not null,
  motivo        text not null,
  activo        boolean not null default true,
  creado_por    text not null,
  liberado_por  text,
  liberado_at   timestamptz,
  at            timestamptz not null default now()
);

create table if not exists retencion_politicas (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants(id),
  tabla       text not null,
  dias        integer check (dias is null or dias > 0),
  activa      boolean not null default false,
  creado_por  text not null,
  at          timestamptz not null default now(),
  unique (tenant_id, tabla)
);

create index if not exists idx_legal_hold_tenant_activo on legal_hold (tenant_id, activo, at desc);
create index if not exists idx_retencion_politicas_tenant on retencion_politicas (tenant_id);

-- 8. RLS en cuatro operaciones, con el mismo current_setting normalizado de 0001.
do $rls$
declare
  t text;
  cond text;
begin
  cond := 'tenant_id = nullif(current_setting($x$app.tenant_id$x$, true), $x$$x$)::uuid';
  foreach t in array array['legal_hold', 'retencion_politicas'] loop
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

-- 9. Operaciones permitidas sobre retención y hold: crear, liberar y configurar. Nunca purgar.
create or replace function crm_crear_legal_hold(
  p_tenant_id uuid, p_tabla text, p_registro_id uuid, p_motivo text, p_actor text
) returns uuid
language plpgsql
security definer
set search_path = public
as $hold$
declare
  v_id uuid;
begin
  if p_tenant_id is null or p_registro_id is null
     or nullif(btrim(coalesce(p_tabla, '')), '') is null
     or nullif(btrim(coalesce(p_motivo, '')), '') is null then
    raise exception 'parametros_invalidos' using errcode = '22023';
  end if;
  insert into legal_hold (tenant_id, tabla, registro_id, motivo, creado_por)
  values (p_tenant_id, lower(btrim(p_tabla)), p_registro_id, left(btrim(p_motivo), 240), coalesce(p_actor, 'sistema'))
  returning id into v_id;
  return v_id;
end
$hold$;

create or replace function crm_liberar_legal_hold(
  p_tenant_id uuid, p_hold_id uuid, p_actor text
) returns boolean
language plpgsql
security definer
set search_path = public
as $liberar$
declare
  v_n integer;
begin
  if p_tenant_id is null or p_hold_id is null then
    raise exception 'parametros_invalidos' using errcode = '22023';
  end if;
  update legal_hold
     set activo = false, liberado_por = coalesce(p_actor, 'sistema'), liberado_at = now()
   where tenant_id = p_tenant_id and id = p_hold_id and activo;
  get diagnostics v_n = row_count;
  return v_n > 0;
end
$liberar$;

create or replace function crm_configurar_retencion(
  p_tenant_id uuid, p_tabla text, p_dias integer, p_activa boolean, p_actor text
) returns uuid
language plpgsql
security definer
set search_path = public
as $retencion$
declare
  v_id uuid;
begin
  if p_tenant_id is null or nullif(btrim(coalesce(p_tabla, '')), '') is null
     or (p_dias is not null and p_dias <= 0) then
    raise exception 'parametros_invalidos' using errcode = '22023';
  end if;
  insert into retencion_politicas (tenant_id, tabla, dias, activa, creado_por)
  values (p_tenant_id, lower(btrim(p_tabla)), p_dias, coalesce(p_activa, false), coalesce(p_actor, 'sistema'))
  on conflict (tenant_id, tabla) do update
     set dias = excluded.dias, activa = excluded.activa,
         creado_por = excluded.creado_por, at = now()
  returning id into v_id;
  return v_id;
end
$retencion$;

create or replace function crm_evaluar_retencion(p_tenant_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $evaluar$
declare
  v_politicas jsonb;
begin
  if p_tenant_id is null then
    raise exception 'tenant_requerido' using errcode = '22023';
  end if;
  select coalesce(jsonb_agg(
           jsonb_build_object(
             'tabla', tabla, 'dias', dias,
             'estado', case when dias is null then 'sin_decision'
                            when activa then 'configurada' else 'inactiva' end
           ) order by tabla), '[]'::jsonb)
    into v_politicas
    from retencion_politicas
   where tenant_id = p_tenant_id;

  return jsonb_build_object(
    'tenant_id', p_tenant_id, 'politicas', v_politicas,
    'accion', 'solo_informe_no_borrado'
  );
end
$evaluar$;

-- 10. Sin EXECUTE para PUBLIC; el Worker recibe solo lo que necesita.
revoke all on function crm_hash_audit_registro(uuid, bigint, text, text, text, text, jsonb, text) from public;
revoke all on function crm_sellar_audit() from public;
revoke all on function crm_verificar_cadena_auditoria(uuid) from public;
revoke all on function crm_registrar_campo(uuid, text, uuid, text, jsonb, jsonb, text, text) from public;
revoke all on function crm_crear_legal_hold(uuid, text, uuid, text, text) from public;
revoke all on function crm_liberar_legal_hold(uuid, uuid, text) from public;
revoke all on function crm_configurar_retencion(uuid, text, integer, boolean, text) from public;
revoke all on function crm_evaluar_retencion(uuid) from public;

do $permisos$
begin
  if exists (select 1 from pg_roles where rolname = 'crm_app') then
    grant select, insert, update on legal_hold, retencion_politicas to crm_app;
    revoke delete, truncate on legal_hold, retencion_politicas from crm_app;

    grant execute on function
      crm_hash_audit_registro(uuid, bigint, text, text, text, text, jsonb, text),
      crm_sellar_audit(),
      crm_verificar_cadena_auditoria(uuid),
      crm_registrar_campo(uuid, text, uuid, text, jsonb, jsonb, text, text),
      crm_crear_legal_hold(uuid, text, uuid, text, text),
      crm_liberar_legal_hold(uuid, uuid, text),
      crm_configurar_retencion(uuid, text, integer, boolean, text),
      crm_evaluar_retencion(uuid)
    to crm_app;
  end if;
  raise notice '0008 propuesta: cadena de auditoría, convención de campo, hold y retención preparados';
end
$permisos$;

-- 0006_embudo_actividades · etapa 3 del producto.
-- Embudos multiples con etapas configurables, motivos de perdida, historial de movimientos,
-- tareas/calendario y secuencias de seguimiento. Sin precios, monedas nuevas ni integraciones.
-- Regla de oro intacta: toda tabla con datos de cliente lleva tenant_id, RLS en cuatro operaciones
-- y GRANTs explicitos sin DELETE/TRUNCATE para crm_app.

create table if not exists embudos (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants(id),
  nombre      text not null,
  activo      boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (tenant_id, nombre)
);

create table if not exists etapas_embudo (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references tenants(id),
  embudo_id      uuid not null references embudos(id),
  nombre         text not null,
  orden          integer not null check (orden >= 0),
  probabilidad   integer not null default 0 check (probabilidad between 0 and 100),
  es_cierre      boolean not null default false,
  created_at     timestamptz not null default now(),
  unique (embudo_id, nombre),
  unique (embudo_id, orden)
);

create table if not exists motivos_perdida (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenants(id),
  nombre     text not null,
  activo     boolean not null default true,
  created_at timestamptz not null default now(),
  unique (tenant_id, nombre)
);

-- Las tablas de negocio y actividades ya existian en 0001; solo se amplian. Ninguna columna se borra.
alter table negocios add column if not exists embudo_id uuid references embudos(id);
alter table negocios add column if not exists etapa_id uuid references etapas_embudo(id);
alter table actividades add column if not exists responsable_id uuid references users(id);

create table if not exists negocio_movimientos (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenants(id),
  negocio_id   uuid not null references negocios(id),
  desde_etapa  text,
  hasta_etapa  text not null,
  actor        text not null,
  detalle      jsonb,
  trace_id     text,
  at           timestamptz not null default now()
);

create table if not exists secuencias (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants(id),
  nombre      text not null,
  activa      boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (tenant_id, nombre)
);

create table if not exists secuencia_pasos (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references tenants(id),
  secuencia_id   uuid not null references secuencias(id),
  numero         integer not null check (numero >= 1),
  dias           integer not null default 0 check (dias >= 0),
  tipo           text not null check (tipo in ('tarea', 'llamada', 'reunion', 'recordatorio')),
  descripcion    text not null,
  created_at     timestamptz not null default now(),
  unique (secuencia_id, numero)
);

create table if not exists secuencia_inscripciones (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references tenants(id),
  secuencia_id    uuid not null references secuencias(id),
  negocio_id      uuid not null references negocios(id),
  estado          text not null default 'activa' check (estado in ('activa', 'detenida', 'completada')),
  motivo_detencion text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (secuencia_id, negocio_id)
);

create index if not exists idx_embudos_tenant on embudos (tenant_id);
create index if not exists idx_etapas_embudo_tenant on etapas_embudo (tenant_id);
create index if not exists idx_etapas_embudo_orden on etapas_embudo (embudo_id, orden);
create index if not exists idx_motivos_perdida_tenant on motivos_perdida (tenant_id);
create index if not exists idx_negocios_embudo on negocios (tenant_id, embudo_id, etapa_id);
create index if not exists idx_negocio_movimientos_tenant on negocio_movimientos (tenant_id);
create index if not exists idx_negocio_movimientos_negocio on negocio_movimientos (tenant_id, negocio_id, at desc);
create index if not exists idx_secuencias_tenant on secuencias (tenant_id);
create index if not exists idx_secuencia_pasos_secuencia on secuencia_pasos (tenant_id, secuencia_id, numero);
create index if not exists idx_secuencia_inscripciones_tenant on secuencia_inscripciones (tenant_id);
create index if not exists idx_secuencia_inscripciones_negocio on secuencia_inscripciones (tenant_id, negocio_id);
create index if not exists idx_actividades_tenant_due on actividades (tenant_id, due_at);
create index if not exists idx_actividades_responsable on actividades (tenant_id, responsable_id, due_at);

-- Cuatro politicas por tabla, con el mismo current_setting normalizado de 0001 y 0005.
do $rls$
declare
  t text;
  cond text;
begin
  cond := 'tenant_id = nullif(current_setting($x$app.tenant_id$x$, true), $x$$x$)::uuid';
  foreach t in array array[
    'embudos','etapas_embudo','motivos_perdida','negocio_movimientos',
    'secuencias','secuencia_pasos','secuencia_inscripciones'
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

-- Mover una etapa es una sola transaccion: valida que la etapa pertenezca al negocio y al tenant,
-- actualiza probabilidad desde la etapa y deja historial con actor y trace. Sin lecturas del caller.
create or replace function crm_mover_negocio(
  p_tenant_id uuid, p_negocio_id uuid, p_etapa_id uuid,
  p_actor text, p_trace_id text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $mover$
declare
  v_embudo uuid;
  v_nombre text;
  v_desde text;
  v_probabilidad integer;
begin
  if p_tenant_id is null or p_negocio_id is null or p_etapa_id is null then
    raise exception 'parametros_invalidos' using errcode = '22023';
  end if;

  select n.embudo_id, e.nombre into v_embudo, v_nombre
    from etapas_embudo e
    join negocios n on n.embudo_id = e.embudo_id
   where e.id = p_etapa_id and e.tenant_id = p_tenant_id
     and n.id = p_negocio_id and n.tenant_id = p_tenant_id;
  if v_nombre is null then raise exception 'etapa_no_pertenece' using errcode = '22023'; end if;

  select e.nombre into v_desde
    from etapas_embudo e
    join negocios n on n.etapa_id = e.id
   where n.id = p_negocio_id and n.tenant_id = p_tenant_id
     and e.tenant_id = p_tenant_id;
  select probabilidad into v_probabilidad
    from etapas_embudo where id = p_etapa_id and tenant_id = p_tenant_id;

  update negocios
     set etapa_id = p_etapa_id, probabilidad = v_probabilidad, updated_at = now()
   where id = p_negocio_id and tenant_id = p_tenant_id;

  insert into negocio_movimientos (tenant_id, negocio_id, desde_etapa, hasta_etapa, actor, detalle, trace_id)
  values (p_tenant_id, p_negocio_id, v_desde, v_nombre, coalesce(p_actor, 'sistema'),
          jsonb_build_object('embudo_id', v_embudo, 'probabilidad', v_probabilidad), p_trace_id);

  return jsonb_build_object('etapa_id', p_etapa_id, 'etapa', v_nombre,
                            'desde', v_desde, 'probabilidad', v_probabilidad);
end
$mover$;

revoke all on function crm_mover_negocio(uuid, uuid, uuid, text, text) from public;

-- Cierre atomico: escribe estado y motivo, deja historial del cierre y congela las secuencias vivas.
-- SECURITY DEFINER con search_path fijo; ningun mensaje del driver llega al llamador.
create or replace function crm_cerrar_negocio(
  p_tenant_id uuid, p_negocio_id uuid, p_ganado boolean, p_motivo text,
  p_valor_cents bigint, p_moneda text, p_actor text, p_trace_id text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $cerrar$
declare
  v_estado text;
  v_valor bigint;
  v_moneda text;
  v_detenidas integer;
begin
  if p_tenant_id is null or p_negocio_id is null then
    raise exception 'parametros_invalidos' using errcode = '22023';
  end if;
  if p_ganado then
    if p_valor_cents is null or p_valor_cents < 0 then
      raise exception 'valor_final_requerido' using errcode = '22023';
    end if;
  elsif nullif(btrim(coalesce(p_motivo, '')), '') is null then
    raise exception 'motivo_requerido' using errcode = '22023';
  end if;

  update negocios
     set ganado = p_ganado,
         perdido = not p_ganado,
         motivo_perdida = case when p_ganado then null else left(btrim(p_motivo), 160) end,
         valor_cents = case when p_ganado then p_valor_cents else valor_cents end,
         moneda = case when p_ganado and p_moneda is not null then left(btrim(p_moneda), 10) else moneda end,
         updated_at = now()
   where id = p_negocio_id and tenant_id = p_tenant_id
   returning case when p_ganado then 'ganado' else 'perdido' end, valor_cents, moneda
   into v_estado, v_valor, v_moneda;

  if v_estado is null then raise exception 'negocio_no_existe' using errcode = '22023'; end if;

  insert into negocio_movimientos (tenant_id, negocio_id, desde_etapa, hasta_etapa, actor, detalle, trace_id)
  values (p_tenant_id, p_negocio_id, null, v_estado, coalesce(p_actor, 'sistema'),
          jsonb_build_object('motivo', p_motivo, 'valor_cents', p_valor_cents, 'moneda', v_moneda), p_trace_id);

  update secuencia_inscripciones
     set estado = 'detenida',
         motivo_detencion = v_estado,
         updated_at = now()
   where tenant_id = p_tenant_id and negocio_id = p_negocio_id and estado = 'activa';
  get diagnostics v_detenidas = row_count;

  insert into audit_log (tenant_id, actor, action, target, detail, trace_id)
  values (p_tenant_id, coalesce(p_actor, 'sistema'), 'negocio.' || v_estado, p_negocio_id::text,
          jsonb_build_object('motivo', p_motivo, 'valor_cents', p_valor_cents, 'secuencias_detenidas', v_detenidas),
          p_trace_id);

  return jsonb_build_object('estado', v_estado, 'valor_cents', v_valor, 'moneda', v_moneda,
                            'secuencias_detenidas', v_detenidas);
end
$cerrar$;

revoke all on function crm_cerrar_negocio(uuid, uuid, boolean, text, bigint, text, text, text) from public;

-- Genera las tareas de una secuencia en fechas relativas al dia de inscripcion. Si el negocio ya
-- cerro, no genera nada: la puerta esta aqui, no solo en el Worker.
create or replace function crm_materializar_secuencia(
  p_tenant_id uuid, p_inscripcion_id uuid, p_trace_id text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $materializar$
declare
  v_negocio_id uuid;
  v_estado text;
  v_creadas integer := 0;
  v_paso record;
begin
  select negocio_id, estado into v_negocio_id, v_estado
    from secuencia_inscripciones
   where id = p_inscripcion_id and tenant_id = p_tenant_id;
  if v_negocio_id is null then raise exception 'inscripcion_no_existe' using errcode = '22023'; end if;
  if v_estado <> 'activa' then
    return jsonb_build_object('creadas', 0, 'omitida', v_estado);
  end if;
  if exists (select 1 from negocios
              where id = v_negocio_id and tenant_id = p_tenant_id and (ganado or perdido)) then
    update secuencia_inscripciones
       set estado = 'detenida', motivo_detencion = 'negocio_cerrado', updated_at = now()
     where id = p_inscripcion_id and tenant_id = p_tenant_id;
    return jsonb_build_object('creadas', 0, 'omitida', 'negocio_cerrado');
  end if;

  for v_paso in
    select p.tipo, p.descripcion, p.dias
      from secuencia_pasos p
     where p.tenant_id = p_tenant_id and p.secuencia_id = (
             select secuencia_id from secuencia_inscripciones
              where id = p_inscripcion_id and tenant_id = p_tenant_id
           )
     order by p.numero
  loop
    insert into actividades (tenant_id, negocio_id, tipo, descripcion, due_at)
    values (p_tenant_id, v_negocio_id, v_paso.tipo, v_paso.descripcion,
            now() + make_interval(days => v_paso.dias));
    v_creadas := v_creadas + 1;
  end loop;

  update secuencia_inscripciones set estado = 'completada', updated_at = now()
   where id = p_inscripcion_id and tenant_id = p_tenant_id;
  insert into audit_log (tenant_id, actor, action, target, detail, trace_id)
  values (p_tenant_id, 'secuencia', 'secuencia.materializada', p_inscripcion_id::text,
          jsonb_build_object('creadas', v_creadas), p_trace_id);
  return jsonb_build_object('creadas', v_creadas, 'omitida', null);
end
$materializar$;

revoke all on function crm_materializar_secuencia(uuid, uuid, text) from public;

do $grants$
begin
  if to_regrole('crm_app') is not null then
    grant select, insert, update on
      embudos, etapas_embudo, motivos_perdida, negocio_movimientos,
      secuencias, secuencia_pasos, secuencia_inscripciones
    to crm_app;

    revoke delete, truncate on
      embudos, etapas_embudo, motivos_perdida, negocio_movimientos,
      secuencias, secuencia_pasos, secuencia_inscripciones
    from crm_app;

    grant execute on function
      crm_mover_negocio(uuid, uuid, uuid, text, text),
      crm_cerrar_negocio(uuid, uuid, boolean, text, bigint, text, text, text),
      crm_materializar_secuencia(uuid, uuid, text)
    to crm_app;

    raise notice 'Etapa 3: embudo, actividades, secuencias, RLS y GRANTs aplicados a crm_app';
  else
    raise notice 'Falta el rol crm_app: créalo en Neon y reejecuta npm run db:migrate';
  end if;
end
$grants$;

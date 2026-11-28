-- 0005_contactos360 · etapa 2 del producto.
-- Ficha 360, etiquetas, campos personalizados tipados, historial, fusion logica reversible,
-- importacion acotada y exportacion. No introduce precios, monedas nuevas ni integraciones.
-- Regla de oro intacta: toda tabla con datos de cliente lleva tenant_id, RLS en cuatro operaciones
-- y GRANTs explicitos sin DELETE/TRUNCATE para crm_app.

create table if not exists etiquetas (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenants(id),
  nombre     text not null,
  color      text,
  created_at timestamptz not null default now(),
  unique (tenant_id, nombre)
);

create table if not exists contacto_etiquetas (
  tenant_id   uuid not null references tenants(id),
  contacto_id uuid not null references contactos(id),
  etiqueta_id uuid not null references etiquetas(id),
  activo      boolean not null default true,
  created_at  timestamptz not null default now(),
  primary key (tenant_id, contacto_id, etiqueta_id)
);

create table if not exists campos (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenants(id),
  clave      text not null,
  etiqueta   text not null,
  tipo       text not null check (tipo in ('texto', 'numero', 'booleano', 'fecha', 'lista')),
  opciones   jsonb,
  activo     boolean not null default true,
  created_at timestamptz not null default now(),
  unique (tenant_id, clave)
);

create table if not exists campo_valores (
  tenant_id     uuid not null references tenants(id),
  contacto_id   uuid not null references contactos(id),
  campo_id      uuid not null references campos(id),
  valor_texto   text,
  valor_numero  numeric,
  valor_booleano boolean,
  valor_fecha   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  primary key (tenant_id, contacto_id, campo_id)
);

create table if not exists contacto_historial (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants(id),
  contacto_id uuid not null references contactos(id),
  accion      text not null,
  detalle     jsonb,
  trace_id    text,
  at          timestamptz not null default now()
);

create table if not exists contacto_fusiones (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenants(id),
  ganador_id   uuid not null references contactos(id),
  duplicado_id uuid not null references contactos(id),
  snapshot     jsonb not null,
  revertida_at timestamptz,
  created_at   timestamptz not null default now(),
  unique (tenant_id, duplicado_id)
);

-- La fusion es logica y reversible: el duplicado no se borra, se marca con duplicado_de.
alter table contactos add column if not exists duplicado_de uuid references contactos(id);

create index if not exists idx_etiquetas_tenant on etiquetas (tenant_id);
create index if not exists idx_contacto_etiquetas_tenant on contacto_etiquetas (tenant_id);
create index if not exists idx_contacto_etiquetas_contacto on contacto_etiquetas (tenant_id, contacto_id);
create index if not exists idx_campos_tenant on campos (tenant_id);
create index if not exists idx_campo_valores_tenant on campo_valores (tenant_id);
create index if not exists idx_campo_valores_contacto on campo_valores (tenant_id, contacto_id);
create index if not exists idx_contacto_historial_tenant on contacto_historial (tenant_id);
create index if not exists idx_contacto_historial_contacto on contacto_historial (tenant_id, contacto_id, at desc);
create index if not exists idx_contacto_fusiones_tenant on contacto_fusiones (tenant_id);
create index if not exists idx_contactos_email on contactos (tenant_id, lower(email));
create index if not exists idx_contactos_telefono on contactos (tenant_id, lower(telefono));

-- Las mismas cuatro politicas que 0001. current_setting se normaliza con nullif: sin tenant,
-- la comparacion da NULL y la politica no devuelve filas (fail closed).
do $rls$
declare
  t text;
  cond text;
begin
  cond := 'tenant_id = nullif(current_setting($x$app.tenant_id$x$, true), $x$$x$)::uuid';
  foreach t in array array[
    'etiquetas','contacto_etiquetas','campos','campo_valores',
    'contacto_historial','contacto_fusiones'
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

-- Importacion acotada: una sola transaccion, una llamada, sin SQL del llamador. Cada fila se
-- normaliza aqui y se inserta con ON CONFLICT DO NOTHING; nunca se devuelve el mensaje del driver.
create or replace function crm_importar_contactos(
  p_tenant_id uuid, p_filas jsonb, p_trace_id text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $importar$
declare
  v_fila jsonb;
  v_insertadas integer := 0;
  v_omitidas integer := 0;
  v_nombre text;
  v_email text;
  v_telefono text;
  v_origen text;
  v_externo text;
begin
  if p_tenant_id is null or jsonb_typeof(p_filas) <> 'array' then
    raise exception 'parametros_invalidos' using errcode = '22023';
  end if;
  if jsonb_array_length(p_filas) > 500 then
    raise exception 'lote_demasiado_grande' using errcode = '22023';
  end if;

  for v_fila in select value from jsonb_array_elements(p_filas)
  loop
    v_nombre := nullif(btrim(coalesce(v_fila->>'nombre', '')), '');
    if v_nombre is null then
      v_omitidas := v_omitidas + 1;
      continue;
    end if;
    v_email := nullif(btrim(coalesce(v_fila->>'email', '')), '');
    v_telefono := nullif(btrim(coalesce(v_fila->>'telefono', '')), '');
    v_origen := nullif(btrim(coalesce(v_fila->>'origen', '')), '');
    v_externo := nullif(btrim(coalesce(v_fila->>'external_ref', '')), '');

    insert into contactos (tenant_id, nombre, email, telefono, origen, external_ref)
    values (p_tenant_id, left(v_nombre, 160), left(v_email, 160), left(v_telefono, 40),
            left(v_origen, 80), left(v_externo, 120))
    on conflict (tenant_id, external_ref) do nothing;

    if found then
      v_insertadas := v_insertadas + 1;
    else
      v_omitidas := v_omitidas + 1;
    end if;
  end loop;

  insert into audit_log (tenant_id, actor, action, target, detail, trace_id)
  values (p_tenant_id, 'importacion', 'contacto.importado', p_tenant_id::text,
          jsonb_build_object('insertadas', v_insertadas, 'omitidas', v_omitidas), p_trace_id);

  return jsonb_build_object('insertadas', v_insertadas, 'omitidas', v_omitidas,
                            'recibidas', jsonb_array_length(p_filas));
end
$importar$;

revoke all on function crm_importar_contactos(uuid, jsonb, text) from public;

do $grants$
begin
  if to_regrole('crm_app') is not null then
    grant select, insert, update on
      etiquetas, contacto_etiquetas, campos, campo_valores,
      contacto_historial, contacto_fusiones
    to crm_app;

    revoke delete, truncate on
      etiquetas, contacto_etiquetas, campos, campo_valores,
      contacto_historial, contacto_fusiones
    from crm_app;

    grant execute on function crm_importar_contactos(uuid, jsonb, text) to crm_app;

    raise notice 'Etapa 2: ficha 360, RLS, GRANTs e importacion aplicados a crm_app';
  else
    raise notice 'Falta el rol crm_app: créalo en Neon y reejecuta npm run db:migrate';
  end if;
end
$grants$;

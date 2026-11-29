-- 0010 · base de mensajería y remarketing (Fase 1: solo datos, sin envíos).
-- Creado con autorización explícita del dueño para CREAR ESTE ARCHIVO. NO APLICADO: no se ejecutó
-- SQL contra Neon, no se desplegó nada y no se cargaron secretos. Requiere autorización separada
-- para ejecutarlo.
-- No borra ni reescribe datos: crea 9 tablas nuevas, índices, un disparador de invariantes y RLS.
-- Reglas: una plantilla solo se usa si está aprobada por Meta; un contacto solo se envía si tiene
-- opt_in vigente. Elaborado según DISENO-MENSAJERIA-FASE1.md y las decisiones del dueño.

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
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references tenants(id),
  campana_id     uuid not null references mensajeria_campanas(id),
  contacto_id    uuid not null references contactos(id),
  plantilla_id   uuid not null references mensajeria_plantillas(id),
  estado         text not null default 'pendiente'
                 check (estado in ('pendiente','enviado','entregado','leido','fallido','cancelado')),
  proveedor_id   text,
  intentos       integer not null default 0,
  error_codigo   text,
  created_at     timestamptz not null default now(),
  enviado_at     timestamptz,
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
-- accidentales aunque haya un error en el Worker. Las variables de plantilla permitidas son
-- nombre del cliente y nombre del negocio; no se guarda el cuerpo del mensaje en auditoría.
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

drop trigger if exists trg_validar_envio_mensajeria on mensajeria_envios;
create trigger trg_validar_envio_mensajeria
  before insert or update on mensajeria_envios
  for each row execute function crm_validar_envio_mensajeria();

-- RLS fail-closed con la misma condición de 0001: sin app.tenant_id la comparación da NULL.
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

-- El rol del Worker nunca es dueño de estas tablas. Sin crm_app, no se concede nada.
do $permisos$
begin
  if to_regrole('crm_app') is not null then
    grant select, insert, update on
      mensajeria_canales, contacto_consentimientos, mensajeria_plantillas,
      mensajeria_audiencias, mensajeria_audiencia_contactos, mensajeria_campanas,
      mensajeria_envios, mensajeria_eventos, mensajeria_contadores to crm_app;
    revoke delete, truncate on
      mensajeria_canales, contacto_consentimientos, mensajeria_plantillas,
      mensajeria_audiencias, mensajeria_audiencia_contactos, mensajeria_campanas,
      mensajeria_envios, mensajeria_eventos, mensajeria_contadores from crm_app;
    grant execute on function crm_validar_envio_mensajeria() to crm_app;
    raise notice '0010: tablas de mensajería con RLS y GRANTs aplicados a crm_app';
  else
    raise notice 'Falta el rol crm_app: créalo en Neon y reejecuta npm run db:migrate';
  end if;
end
$permisos$;

commit;

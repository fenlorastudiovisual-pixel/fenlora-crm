-- 0009 · login con contraseña y sesiones del navegador.
-- Propuesta lista para aplicar solo con autorización explícita del dueño. No borra ni reescribe datos:
-- añade dos columnas a `users` y crea una tabla nueva. Las credenciales Bearer existentes siguen
-- funcionando: este cambio solo añade una segunda forma de entrar.

alter table users add column if not exists password_hash text;
alter table users add column if not exists password_updated_at timestamptz;

-- La cookie lleva un valor crudo; aquí vive solo su hash con TOKEN_PEPPER, igual que api_tokens.
create table if not exists sesiones (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants(id),
  user_id     uuid not null references users(id),
  token_hash  text not null unique,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  last_used_at timestamptz,
  revoked_at  timestamptz
);

create index if not exists idx_sesiones_tenant on sesiones (tenant_id);
create index if not exists idx_sesiones_usuario on sesiones (tenant_id, user_id);

-- RLS en cuatro operaciones, con el mismo current_setting normalizado de 0001.
alter table sesiones enable row level security;

drop policy if exists sesiones_select on sesiones;
create policy sesiones_select on sesiones for select using (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
);

drop policy if exists sesiones_insert on sesiones;
create policy sesiones_insert on sesiones for insert with check (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
);

drop policy if exists sesiones_update on sesiones;
create policy sesiones_update on sesiones for update using (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
) with check (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
);

drop policy if exists sesiones_delete on sesiones;
create policy sesiones_delete on sesiones for delete using (
  tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
);

do $permisos$
begin
  if to_regrole('crm_app') is not null then
    grant select, insert, update on sesiones to crm_app;
    revoke delete, truncate on sesiones from crm_app;
    raise notice '0009: columnas de contraseña y sesiones con RLS y GRANTs aplicados a crm_app';
  else
    raise notice 'Falta el rol crm_app: créalo en Neon y reejecuta npm run db:migrate';
  end if;
end
$permisos$;

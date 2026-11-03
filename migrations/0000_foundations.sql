-- 0000_foundations · etapa 0
-- Rol de aplicación: lo crea el dueño en Neon (Settings → Roles) y su contraseña vive solo en
-- Neon y en `wrangler secret put DATABASE_URL`. Nunca en el repo ni en una migración.

create table if not exists crm_migrations (
  id          text primary key,
  applied_at  timestamptz not null default now()
);

create table if not exists api_tokens (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  kind          text not null check (kind in ('service', 'user')),
  scopes        jsonb not null check (jsonb_typeof(scopes) = 'array'),
  token_hash    text not null unique,
  tenant_id     uuid,
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz,
  revoked_at    timestamptz
);

create index if not exists api_tokens_active_name on api_tokens (name) where revoked_at is null;

create table if not exists audit_log (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null,
  actor       text not null,
  action      text not null,
  target      text not null,
  detail      jsonb,
  trace_id    text,
  at          timestamptz not null default now()
);

create index if not exists audit_log_tenant_at on audit_log (tenant_id, at desc);

-- El registro de auditoria no se edita ni se borra: sin GRANT de UPDATE/DELETE al rol del Worker.
-- RLS habilitada sin FORCE a proposito: FORCE deja ver cero filas al dueno, y check-rls.mjs
-- comprueba en CI que el rol del Worker no es dueno ni superusuario, que es lo que importa.
alter table audit_log enable row level security;
alter table api_tokens enable row level security;

drop policy if exists audit_log_read on audit_log;
create policy audit_log_read on audit_log
  for select using (tenant_id = current_setting('app.tenant_id', true)::uuid);

drop policy if exists audit_log_insert on audit_log;
create policy audit_log_insert on audit_log
  for insert with check (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- La autenticacion ocurre antes de conocer el tenant: api_tokens es metadato de plataforma, no
-- dato personal. Solo lectura de lo vigente; crear y revocar tokens es potestad del rol dueno.
drop policy if exists api_tokens_auth_read on api_tokens;
create policy api_tokens_auth_read on api_tokens
  for select using (revoked_at is null);

-- Los permisos del rol del Worker van condicionados: si todavia no existe, la migracion no aborta
-- (check-rls.mjs es el que exige que exista antes de desplegar).
do $$
begin
  if to_regrole('crm_app') is not null then
    -- Neon crea el rol de consola con BYPASSRLS y CREATEROLE encendidos. Con BYPASSRLS el rol del
    -- Worker se salta TODAS las politicas de RLS y el aislamiento entre negocios es decorativo, asi
    -- que se apaga aqui. Si el rol dueno no tiene potestad para alterar roles, no se aborta la
    -- migracion: check-rls.mjs mide el atributo y CI falla con el nombre de la causa.
    begin
      alter role crm_app nobypassrls nocreaterole nocreatedb;
      raise notice 'crm_app endurecido: sin BYPASSRLS, sin CREATEROLE, sin CREATEDB';
    exception when others then
      raise warning 'No se pudo endurecer crm_app (%). Si conserva BYPASSRLS el RLS no aplica, y check-rls.mjs lo rechaza en CI.', sqlerrm;
    end;

    grant usage on schema public to crm_app;
    grant select, insert on audit_log to crm_app;
    grant select on api_tokens to crm_app;
    grant select on crm_migrations to crm_app;
    revoke update, delete, truncate on audit_log from crm_app;
    revoke insert, update, delete, truncate on api_tokens from crm_app;
    raise notice 'Permisos aplicados a crm_app';
  else
    raise notice 'Falta el rol crm_app: crea-lo en Neon y reejecuta npm run db:migrate';
  end if;
end
$$;

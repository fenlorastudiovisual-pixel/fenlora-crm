-- 0011 · login multi-tenant (Pieza 2 del alta guiada): dos funciones de solo lectura para que el
-- Worker resuelva, sin relajar el RLS de las tablas, (a) los candidatos de login por correo en
-- cualquier tenant y (b) la sesión por su huella en cualquier tenant.
-- Aditiva: no crea tablas, no borra ni reescribe datos, no toca políticas existentes.
-- Revoca EXECUTE a PUBLIC y lo concede solo a crm_app, como el resto de la plataforma.
-- NO APLICADO al crear este archivo: requiere que el dueño ejecute `npm run db:migrate` en su
-- terminal. El código del Worker cae al login fijo de FENLORA si la función aún no existe.

create or replace function crm_login_candidatos(p_email text) returns jsonb
language sql stable security definer set search_path = public
as $candidatos$
  select coalesce(jsonb_agg(jsonb_build_object(
    'tenant_id', u.tenant_id,
    'tenant_nombre', t.nombre,
    'tenant_estado', t.estado,
    'user_id', u.id,
    'nombre', u.nombre,
    'rol', u.rol,
    'password_hash', u.password_hash
  ) order by t.nombre, u.nombre), '[]'::jsonb)
  from users u
  join tenants t on t.id = u.tenant_id
  where lower(u.email) = lower(p_email) and u.estado = 'activo'
$candidatos$;

create or replace function crm_sesion_por_hash(p_hash text) returns jsonb
language sql stable security definer set search_path = public
as $sesion$
  select jsonb_build_object(
    'id', s.id,
    'tenant_id', s.tenant_id,
    'user_id', s.user_id,
    'expires_at', s.expires_at
  )
  from sesiones s
  where s.token_hash = p_hash and s.revoked_at is null and s.expires_at > now()
  limit 1
$sesion$;

revoke all on function crm_login_candidatos(text) from public;
revoke all on function crm_sesion_por_hash(text) from public;

grant execute on function crm_login_candidatos(text) to crm_app;
grant execute on function crm_sesion_por_hash(text) to crm_app;

-- 0012 · lista de plataforma con id del tenant, para suspender o reactivar desde la consola.
-- Aditiva: reemplaza crm_platform_businesses() agregando el campo 'id'. No borra ni reescribe datos
-- y no cambia los GRANT existentes. El estado se cambia con crm_set_tenant_estado (ya existente),
-- que la ruta nueva solo permite al dueño del tenant de login de la plataforma y nunca sobre sí mismo.
-- NO APLICADO al crear este archivo: requiere `npm run db:migrate` en la terminal del dueño.

create or replace function crm_platform_businesses() returns jsonb
language sql stable security definer set search_path = public
as $negocios$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id,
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

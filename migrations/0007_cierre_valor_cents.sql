-- 0007 · corrige crm_cerrar_negocio. La versión de 0006 escribía un nombre de parámetro inexistente
-- en el historial y en la bitácora: el declarado es `p_valor_cents`. Postgres devolvía 42703 y el
-- Worker lo convertía en 503. Recrea SOLO esta función; no toca datos, tablas ni otras funciones.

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

do $permisos$
begin
  if exists (select 1 from pg_roles where rolname = 'crm_app') then
    grant execute on function
      crm_cerrar_negocio(uuid, uuid, boolean, text, bigint, text, text, text)
    to crm_app;
  end if;
  raise notice '0007: crm_cerrar_negocio corregida y permisos reconciliados';
end
$permisos$;

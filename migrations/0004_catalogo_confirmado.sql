-- 0004_catalogo_confirmado · el dueño confirmó el catálogo el 28-nov-2026.
-- Funciones y topes de Inicio/Pro/Equipo quedan acordados. Nombre y precio siguen siendo de Ultra
-- Admin y NO VERIFICADOS: este cambio no fija tarifas ni converte moneda.
alter table tenants alter column plan_provenance set default 'confirmado_dueno_2026-11-28';
update tenants set plan_provenance = 'confirmado_dueno_2026-11-28'
 where plan_provenance = 'provisional_no_acordado';

alter table plan_catalog alter column provenance set default 'confirmado_dueno_2026-11-28';
update plan_catalog set provenance = 'confirmado_dueno_2026-11-28'
 where provenance = 'provisional_no_acordado';

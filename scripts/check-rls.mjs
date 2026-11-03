import { neon } from "@neondatabase/serverless";

const adminUrl = process.env.DATABASE_ADMIN_URL;
if (!adminUrl) {
  console.error("Falta DATABASE_ADMIN_URL para auditar RLS.");
  process.exit(1);
}

const admin = neon(adminUrl);

const rows = await admin(`
  select c.relname as table_name,
         c.relrowsecurity as rls_enabled,
         c.relforcerowsecurity as rls_forced,
         (select count(*) from pg_policy p where p.polrelid = c.oid) as policies,
         (select case when to_regrole('crm_app') is not null
                      then has_column_privilege('crm_app', c.oid, 'tenant_id', 'SELECT')
                      else null end) as app_can_select
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relkind = 'r'
     and exists (select 1 from pg_attribute a
                  where a.attrelid = c.oid and a.attname = 'tenant_id' and a.attnum > 0)
   order by c.relname
`);

const offenders = rows.filter((r) => !r.rls_enabled || Number(r.policies) === 0);

console.log(`Tablas con datos de cliente (columna tenant_id): ${rows.length}`);
for (const r of rows) {
  console.log(`  ${r.table_name}: rls=${r.rls_enabled} force=${r.rls_forced} politicas=${r.policies}`);
}

if (offenders.length) {
  console.error(`\nRLS incompleta en: ${offenders.map((r) => r.table_name).join(", ")}`);
  process.exit(1);
}

const appUrl = process.env.DATABASE_URL_APP;
if (!appUrl) {
  console.log("Prueba de aislamiento omitida: falta DATABASE_URL_APP.");
  process.exit(0);
}

const app = neon(appUrl);
const who = await app("select current_user as rol, (select rolsuper from pg_roles where rolname = current_user) as super, (select rolinheritance from pg_roles where rolname = current_user) as hereda");
const rol = who[0];
if (rol.super) {
  console.error(`El rol del Worker (${rol.rol}) es superusuario: RLS no aplica.`);
  process.exit(1);
}
const owns = await app(`select count(*)::int as n from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relowner = (select usesysid from pg_user where usename = current_user)`);
if (owns[0].n > 0) {
  console.error(`El rol del Worker (${rol.rol}) es dueno de ${owns[0].n} tablas: RLS se salta por ser dueno.`);
  process.exit(1);
}

const tenantA = crypto.randomUUID();
const tenantB = crypto.randomUUID();
await app(`begin; select set_config('app.tenant_id', '${tenantA}', true);
          insert into audit_log (tenant_id, actor, action, target) values ('${tenantA}', 'check-rls', 'prueba', 'check-rls');
          commit;`);
const visibleComoB = await app(`begin; select set_config('app.tenant_id', '${tenantB}', true);
          select count(*)::int as n from audit_log;
          commit;`);
const visibleComoA = await app(`begin; select set_config('app.tenant_id', '${tenantA}', true);
          select count(*)::int as n from audit_log;
          commit;`);

if (visibleComoB[0].n !== 0 || visibleComoA[0].n !== 1) {
  console.error(`Aislamiento RLS fallido: A ve ${visibleComoA[0].n} (esperado 1), B ve ${visibleComoB[0].n} (esperado 0).`);
  process.exit(1);
}

await admin(`delete from audit_log where actor = 'check-rls'`);
console.log(`Prueba de aislamiento: el rol ${rol.rol} ve su propio tenant y cero filas del vecino.`);
console.log("check-rls en verde.");

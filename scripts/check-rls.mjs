import { neon } from "@neondatabase/serverless";
import { randomUUID } from "node:crypto";
import { urlAdmin, urlAppOEnv } from "./pedir.mjs";
import { reportarFracaso } from "./fracaso.mjs";

reportarFracaso("check-rls");

const adminUrl = await urlAdmin();

// Se piden las dos cadenas seguidas, antes de trabajar: preguntar en medio del informe confunde.
const appUrl = await urlAppOEnv("DATABASE_URL_APP", adminUrl);

const admin = neon(adminUrl);

const rows = await admin.query(`
  select c.relname as table_name,
         c.relrowsecurity as rls_enabled,
         c.relforcerowsecurity as rls_forced,
         (select count(*) from pg_policy p where p.polrelid = c.oid) as policies
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relkind = 'r'
     and exists (select 1 from pg_attribute a
                  where a.attrelid = c.oid and a.attname = 'tenant_id' and a.attnum > 0)
   order by c.relname
`);

console.log(`Tablas con datos de cliente (columna tenant_id): ${rows.length}`);
for (const r of rows) {
  console.log(`  ${r.table_name}: rls=${r.rls_enabled} politicas=${r.policies}`);
}

const offenders = rows.filter((r) => !r.rls_enabled || Number(r.policies) === 0);
if (offenders.length) {
  console.error(`\nRLS incompleta en: ${offenders.map((r) => r.table_name).join(", ")}`);
  process.exit(1);
}

const app = neon(appUrl);

const who = await app.query(`
  select current_user as rol,
         (select rolsuper from pg_roles where rolname = current_user) as super,
         (select rolbypassrls from pg_roles where rolname = current_user) as bypass,
         (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public'
             and c.relowner = (select usesysid from pg_user where usename = current_user)) as propias
`);
const rol = who[0];
if (rol.super) {
  console.error(`El rol del Worker (${rol.rol}) es superusuario: ahi el RLS no aplica.`);
  process.exit(1);
}
if (rol.bypass) {
  console.error(`El rol del Worker (${rol.rol}) tiene BYPASSRLS: se salta todas las politicas y el aislamiento entre negocios es decorativo. La migracion 0000 lo apaga; si sigue aqui, el ALTER no tuvo permiso y hay que hacerlo a mano con el dueno.`);
  process.exit(1);
}
if (rol.propias > 0) {
  console.error(`El rol del Worker (${rol.rol}) es dueno de ${rol.propias} tablas: ahi el RLS se salta.`);
  process.exit(1);
}

const tenantA = randomUUID();
const tenantB = randomUUID();

await app.transaction([
  app.query("select set_config('app.tenant_id', $1, true)", [tenantA]),
  app.query("insert into audit_log (tenant_id, actor, action, target) values ($1, 'check-rls', 'prueba', 'check-rls')", [tenantA]),
]);

const comoB = await app.transaction([
  app.query("select set_config('app.tenant_id', $1, true)", [tenantB]),
  app.query("select count(*)::int as n from audit_log"),
]);
const comoA = await app.transaction([
  app.query("select set_config('app.tenant_id', $1, true)", [tenantA]),
  app.query("select count(*)::int as n from audit_log"),
]);

const leidoB = Number(comoB.at(-1)?.[0]?.n);
const leidoA = Number(comoA.at(-1)?.[0]?.n);
if (leidoB !== 0 || leidoA !== 1) {
  console.error(`Aislamiento RLS fallido: A ve ${leidoA} (esperado 1), B ve ${leidoB} (esperado 0).`);
  process.exit(1);
}

await admin.query(`delete from audit_log where actor = 'check-rls'`);

console.log(`Rol del Worker: ${rol.rol} (no superusuario, no dueno de tablas).`);
console.log(`Aislamiento medido: el tenant A ve 1 fila propia, el tenant B ve 0.`);
console.log("check-rls en verde.");

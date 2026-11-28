import { neon } from "@neondatabase/serverless";
import { randomUUID } from "node:crypto";
import { urlAdmin, urlAppOEnv } from "./pedir.mjs";
import { reportarFracaso } from "./fracaso.mjs";

reportarFracaso("check-rls");

const adminUrl = await urlAdmin();

// Se piden las dos cadenas seguidas, antes de trabajar: preguntar en medio del informe confunde.
const appUrl = await urlAppOEnv("DATABASE_URL_APP", adminUrl);

const admin = neon(adminUrl);

function fracasar(mensaje) {
  console.error(`\n${mensaje}`);
  process.exit(1);
}

const rol = (await admin.query(`select to_regrole('crm_app') is not null as existe`))[0];
if (!rol?.existe) fracasar("Falta el rol crm_app: créalo en Neon antes de exigir RLS.");

// No basta con "hay una política": una sola SELECT deja INSERT, UPDATE y DELETE sin control. Se miden
// las cuatro operaciones (polcmd r/a/w/d, o '*' cuando la política es ALL) y los GRANT efectivos.
const rows = await admin.query(`
  select c.relname as table_name,
         c.relrowsecurity as rls_enabled,
         c.relforcerowsecurity as rls_forced,
         count(p.oid) filter (where p.polcmd in ('r', '*')) as n_select,
         count(p.oid) filter (where p.polcmd in ('a', '*')) as n_insert,
         count(p.oid) filter (where p.polcmd in ('w', '*')) as n_update,
         count(p.oid) filter (where p.polcmd in ('d', '*')) as n_delete,
         has_table_privilege('crm_app', c.oid, 'SELECT') as grant_select,
         has_table_privilege('crm_app', c.oid, 'INSERT') as grant_insert,
         has_table_privilege('crm_app', c.oid, 'UPDATE') as grant_update,
         has_table_privilege('crm_app', c.oid, 'DELETE') as grant_delete,
         has_table_privilege('crm_app', c.oid, 'TRUNCATE') as grant_truncate
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    left join pg_policy p on p.polrelid = c.oid
   where n.nspname = 'public'
     and c.relkind = 'r'
     and exists (select 1 from pg_attribute a
                  where a.attrelid = c.oid and a.attname = 'tenant_id' and a.attnum > 0)
   group by c.oid, c.relname, c.relrowsecurity, c.relforcerowsecurity
   order by c.relname
`);

if (rows.length === 0) fracasar("No hay ninguna tabla con tenant_id: la etapa 1 no está migrada.");

console.log(`Tablas con datos de cliente (columna tenant_id): ${rows.length}`);
for (const r of rows) {
  console.log(
    `  ${r.table_name}: rls=${r.rls_enabled} ` +
      `politicas=S${r.n_select}/I${r.n_insert}/U${r.n_update}/D${r.n_delete} ` +
      `grants=S${r.grant_select}/I${r.grant_insert}/U${r.grant_update}/D${r.grant_delete}/T${r.grant_truncate}`,
  );
}

const problemas = [];
for (const r of rows) {
  if (!r.rls_enabled) problemas.push(`${r.table_name}: RLS desactivada`);
  for (const [nombre, columna] of [
    ["SELECT", "n_select"],
    ["INSERT", "n_insert"],
    ["UPDATE", "n_update"],
    ["DELETE", "n_delete"],
  ]) {
    if (Number(r[columna]) === 0) problemas.push(`${r.table_name}: falta política ${nombre}`);
  }
  if (!r.grant_select) problemas.push(`${r.table_name}: crm_app sin SELECT`);
  if (r.grant_delete) problemas.push(`${r.table_name}: crm_app con DELETE (la baja es lógica)`);
  if (r.grant_truncate) problemas.push(`${r.table_name}: crm_app con TRUNCATE`);

  if (r.table_name === "api_tokens") {
    for (const [nombre, columna] of [
      ["INSERT", "grant_insert"],
      ["UPDATE", "grant_update"],
    ]) {
      if (r[columna]) problemas.push(`api_tokens: crm_app con ${nombre}`);
    }
  } else if (r.table_name === "audit_log") {
    if (!r.grant_insert) problemas.push("audit_log: crm_app sin INSERT");
    if (r.grant_update) problemas.push("audit_log: crm_app con UPDATE");
  } else {
    if (!r.grant_insert) problemas.push(`${r.table_name}: crm_app sin INSERT`);
    if (!r.grant_update) problemas.push(`${r.table_name}: crm_app sin UPDATE`);
  }
}
if (problemas.length) fracasar(problemas.join("\n  "));

// Las funciones de plataforma son la otra mitad del contrato: sin search_path fijo o con EXECUTE
// concedido a PUBLIC, un rol ajeno podría invocarlas fuera del flujo previsto.
const esperadas = {
  crm_touch_token: "crm_touch_token(uuid)",
  crm_provision_tenant: "crm_provision_tenant(uuid, text, text, text, text, text)",
  crm_set_tenant_estado: "crm_set_tenant_estado(uuid, text, text)",
  crm_tenant_estado: "crm_tenant_estado(uuid)",
  crm_platform_businesses: "crm_platform_businesses()",
  crm_platform_business: "crm_platform_business(text)",
  crm_platform_metrics: "crm_platform_metrics(text)",
  crm_platform_usage: "crm_platform_usage(text)",
  crm_rotate_api_token: "crm_rotate_api_token(text, text, text, text)",
  crm_revoke_api_token: "crm_revoke_api_token(uuid, uuid, uuid, text)",
  crm_outbox_claim: "crm_outbox_claim(integer, timestamptz)",
  crm_outbox_finish: "crm_outbox_finish(uuid, text, text, integer, timestamptz, timestamptz)",
  crm_outbox_liberal: "crm_outbox_liberal(timestamptz)",
  crm_outbox_metrics: "crm_outbox_metrics()",
  crm_recibido: "crm_recibido(uuid, uuid, text, text)",
  crm_webhook_endpoint: "crm_webhook_endpoint(uuid, text, jsonb)",
  crm_recibir_evento: "crm_recibir_evento(uuid, uuid, text, jsonb, text, text, timestamptz, uuid, text, text)",
};

const funcs = await admin.query(`
  select p.proname as nombre, p.prosecdef as definer, p.proconfig as config,
         has_function_privilege('crm_app', p.oid, 'EXECUTE') as grant_execute,
         has_function_privilege('public', p.oid, 'EXECUTE') as public_execute
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname like 'crm\\_%'
   order by p.proname
`);

const porNombre = new Map(funcs.map((f) => [f.nombre, f]));
const problemasFunciones = [];
for (const nombre of Object.keys(esperadas)) {
  const f = porNombre.get(nombre);
  if (!f) {
    problemasFunciones.push(`falta la función ${esperadas[nombre]}`);
    continue;
  }
  if (!f.definer) problemasFunciones.push(`${nombre}: no es SECURITY DEFINER`);
  if (!Array.isArray(f.config) || !f.config.some((c) => String(c).startsWith("search_path=public"))) {
    problemasFunciones.push(`${nombre}: search_path no fijado a public`);
  }
  if (!f.grant_execute) problemasFunciones.push(`${nombre}: crm_app sin EXECUTE`);
  if (f.public_execute) problemasFunciones.push(`${nombre}: EXECUTE concedido a PUBLIC`);
}
if (problemasFunciones.length) fracasar(problemasFunciones.join("\n  "));

console.log(`Funciones de plataforma verificadas: ${Object.keys(esperadas).length}`);

const app = neon(appUrl);

const identidad = await app.query(`
  select current_user as rol,
         (select rolsuper from pg_roles where rolname = current_user) as super,
         (select rolbypassrls from pg_roles where rolname = current_user) as bypass,
         (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public'
             and c.relowner = (select usesysid from pg_user where usename = current_user)) as propias
`);
const who = identidad[0];
if (who.super) fracasar(`El rol del Worker (${who.rol}) es superusuario: ahí el RLS no aplica.`);
if (who.bypass) {
  fracasar(
    `El rol del Worker (${who.rol}) tiene BYPASSRLS: se salta todas las políticas. ` +
      "La migración 0000 lo apaga; si sigue aquí, hay que hacerlo a mano con el dueño.",
  );
}
if (who.propias > 0) {
  fracasar(`El rol del Worker (${who.rol}) es dueño de ${who.propias} tablas: ahí el RLS se salta.`);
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
  fracasar(`Aislamiento RLS fallido: A ve ${leidoA} (esperado 1), B ve ${leidoB} (esperado 0).`);
}

await admin.query(`delete from audit_log where actor = 'check-rls'`);

console.log(`Rol del Worker: ${who.rol} (no superusuario, no dueño de tablas).`);
console.log("Aislamiento medido: el tenant A ve 1 fila propia, el tenant B ve 0.");
console.log("check-rls en verde.");

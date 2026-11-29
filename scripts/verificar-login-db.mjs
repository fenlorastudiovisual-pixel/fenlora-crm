import { neon } from "@neondatabase/serverless";
import { requirePgUrl } from "./connection-url.mjs";

// Solo lectura: comprueba la forma de la migración 0009 sin imprimir datos de clientes ni secretos.
const db = neon(requirePgUrl(process.env.DATABASE_ADMIN_URL, "DATABASE_ADMIN_URL"));

const migracion = await db`
  select 1 as existe
  from crm_migrations
  where id = '0009_login_sesiones'
`;
const columnas = await db`
  select column_name as nombre
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'users'
    and column_name in ('password_hash', 'password_updated_at')
`;
const tabla = await db`
  select relrowsecurity as rls
  from pg_class
  where oid = 'public.sesiones'::regclass and relkind = 'r'
`;
const politicas = await db`
  select polcmd as cmd
  from pg_policy
  where polrelid = 'public.sesiones'::regclass
`;
const permisos = await db`
  select has_table_privilege('crm_app', 'public.sesiones', 'SELECT') as seleccionar,
         has_table_privilege('crm_app', 'public.sesiones', 'INSERT') as insertar,
         has_table_privilege('crm_app', 'public.sesiones', 'UPDATE') as actualizar,
         has_table_privilege('crm_app', 'public.sesiones', 'DELETE') as borrar,
         has_table_privilege('crm_app', 'public.sesiones', 'TRUNCATE') as vaciar
`;

const nombres = new Set(columnas.map((f) => f.nombre));
const cmds = new Set(politicas.map((f) => f.cmd));
const p = permisos[0] ?? {};
const problemas = [];
if (!migracion.length) problemas.push("falta 0009 en crm_migrations");
for (const nombre of ["password_hash", "password_updated_at"]) {
  if (!nombres.has(nombre)) problemas.push(`falta users.${nombre}`);
}
if (!tabla[0]?.rls) problemas.push("sesiones sin RLS");
for (const [cmd, letra] of [["SELECT", "r"], ["INSERT", "a"], ["UPDATE", "w"], ["DELETE", "d"]]) {
  if (!cmds.has(letra) && !cmds.has("*")) problemas.push(`falta política ${cmd}`);
}
if (!p.seleccionar) problemas.push("crm_app sin SELECT en sesiones");
if (!p.insertar) problemas.push("crm_app sin INSERT en sesiones");
if (!p.actualizar) problemas.push("crm_app sin UPDATE en sesiones");
if (p.borrar) problemas.push("crm_app con DELETE en sesiones");
if (p.vaciar) problemas.push("crm_app con TRUNCATE en sesiones");

if (problemas.length) {
  console.error(`VERIFICACION_LOGIN_DB_FALLO · ${problemas.join("; ")}`);
  process.exit(1);
}
console.log(
  "VERIFICACION_LOGIN_DB_OK · 0009 aplicada; columnas de contraseña presentes; " +
    "sesiones con RLS y políticas S/I/U/D; crm_app con SELECT/INSERT/UPDATE y sin DELETE/TRUNCATE.",
);

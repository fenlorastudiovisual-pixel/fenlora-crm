import { neon } from "@neondatabase/serverless";
import { requirePgUrl } from "./connection-url.mjs";

// Diagnostico de identidad: con que rol se conecta realmente, sin imprimir la contrasena.
const url = requirePgUrl(process.env.DATABASE_ADMIN_URL, "DATABASE_ADMIN_URL");
const mascarada = url.replace(/\/\/([^:/@]+):([^@]+)@/, "//$1:***@");

console.log(`cadena (contrasena oculta): ${mascarada}`);

const sql = neon(url);
const fila = (
  await sql.query(`
    select current_user as rol,
           (select rolsuper from pg_roles where rolname = current_user) as super,
           (select rolcreaterole from pg_roles where rolname = current_user) as puede_crear_roles,
           (select rolbypassrls from pg_roles where rolname = current_user) as salta_rls,
           (select pg_get_userbyid(d.datdba) from pg_database d where d.datname = current_database()) as dueno_de_la_base,
           (select pg_get_userbyid(n.nspowner) from pg_namespace n where n.nspname = 'public') as dueno_del_schema_public,
           has_schema_privilege(current_user, 'public', 'create') as puede_crear_en_public
  `)
)[0];

console.log(`  rol con el que se conecta : ${fila.rol}`);
console.log(`  superusuario              : ${fila.super}`);
console.log(`  puede crear roles         : ${fila.puede_crear_roles}`);
console.log(`  salta el RLS              : ${fila.salta_rls}`);
console.log(`  dueno de la base          : ${fila.dueno_de_la_base}`);
console.log(`  dueno del schema public   : ${fila.dueno_del_schema_public}`);
console.log(`  puede crear tablas        : ${fila.puede_crear_en_public}`);

if (fila.rol === "crm_app") {
  console.error("\nEse es el rol del Worker. DATABASE_ADMIN_URL debe llevar la cadena de neondb_owner; crm_app no puede crear tablas a proposito.");
  process.exitCode = 1;
}
if (!fila.puede_crear_en_public) {
  console.error("\nEl rol no puede crear en el schema public: ahi ninguna migracion va a pasar.");
  process.exitCode = 1;
}

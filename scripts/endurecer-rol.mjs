import { neon } from "@neondatabase/serverless";
import { requirePgUrl } from "./connection-url.mjs";

// Neon concede BYPASSRLS a todo rol creado desde la consola, la API o la CLI (issue neondatabase/neon#12926).
// Con BYPASSRLS encendido el rol del Worker ignora las politicas de RLS y el aislamiento no existe.
// Este comando intenta apagarlo y, si no puede, muestra el error textual de Postgres en lugar de tragarselo.
const url = requirePgUrl(process.env.DATABASE_ADMIN_URL, "DATABASE_ADMIN_URL");
const rol = process.env.ROL_WORKER ?? "crm_app";
const sql = neon(url);

// El nombre del rol va escrito en la sentencia (los identificadores no se parametrizan), asi que se
// valida antes de armar el SQL.
if (!/^[a-z_][a-z0-9_]{0,62}$/.test(rol)) {
  console.error(`Nombre de rol no valido para este comando: ${rol.replace(/[^\x20-\x7e]/g, "?").slice(0, 40)}`);
  process.exit(1);
}

const atributos = async () =>
  (
    await sql.query(
      `select rolsuper, rolcreaterole, rolcreatedb, rolbypassrls from pg_roles where rolname = $1`,
      [rol],
    )
  )[0];

const antes = await atributos();
if (!antes) {
  console.error(`No existe el rol ${rol}. Creelo primero.`);
  process.exit(1);
}
console.log(`antes  · super=${antes.rolsuper} createrole=${antes.rolcreaterole} createdb=${antes.rolcreatedb} bypassrls=${antes.rolbypassrls}`);
if (antes.rolsuper) {
  console.error(`${rol} es superusuario: este comando no esta hecho para tocar ese rol.`);
  process.exit(1);
}

try {
  await sql.query(`alter role ${rol} nobypassrls nocreaterole nocreatedb`);
  console.log("ALTER ejecutado sin error.");
} catch (e) {
  console.error(`ALTER rechazado por Postgres: ${e.message ?? e}`);
}

const despues = await atributos();
console.log(`despues· super=${despues.rolsuper} createrole=${despues.rolcreaterole} createdb=${despues.rolcreatedb} bypassrls=${despues.rolbypassrls}`);

if (despues.rolbypassrls) {
  console.error(
    "\nEl rol sigue con BYPASSRLS: el aislamiento entre negocios NO aplica para el Worker.\n" +
      "La salida documentada es crear el rol con CREATE ROLE en SQL (no desde la consola) y reasignar los permisos.\n" +
      "Eso implica borrar el rol actual y cambiar su contraseña, asi que se hace solo con tu visto bueno.",
  );
  process.exitCode = 1;
} else {
  console.log("\nBYPASSRLS apagado. Correr npm run check:rls para medir el aislamiento de punta a punta.");
}

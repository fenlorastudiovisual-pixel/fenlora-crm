import { neon } from "@neondatabase/serverless";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { splitStatements } from "./sql-split.mjs";
import { urlAdmin } from "./pedir.mjs";
import { ROL_APP } from "./connection-url.mjs";
import { reportarFracaso } from "./fracaso.mjs";

reportarFracaso("db:crear-rol");

// Neon concede BYPASSRLS a todo rol creado desde su consola, y el rol del dueno no tiene ADMIN OPTION
// sobre el, asi que ni ALTER ni DROP se pueden hacer por SQL (queda medido en endurecer-rol.mjs).
// La salida es borrarlo desde la consola y crearlo aqui con CREATE ROLE: los roles que neondb_owner
// crea por SQL nacen con NOBYPASSRLS y quedan alterables despues.
const url = await urlAdmin();
const rol = ROL_APP;
const sql = neon(url);

const atributos = async () =>
  (
    await sql.query(
      `select rolsuper, rolcreaterole, rolcreatedb, rolbypassrls from pg_roles where rolname = $1`,
      [rol],
    )
  )[0];

let actual = await atributos();

if (actual?.rolbypassrls) {
  console.error(
    `\n${rol} existe y conserva BYPASSRLS. No lo puedo borrar por SQL: hace falta ADMIN OPTION y la consola no se la dio a neondb_owner.\n` +
      `Borralo en Neon > menu izquierdo > Roles > los tres puntos de ${rol} > Delete role, y vuelve a correr este comando.`,
  );
  process.exitCode = 1;
} else if (!actual) {
  // Base64url: solo [A-Za-z0-9_-], sin comillas ni espacios, asi que se puede escribir en el DDL sin escapar.
  const contrasena = randomBytes(24).toString("base64url");
  await sql.query(
    `create role ${rol} with login nobypassrls nocreaterole nocreatedb password '${contrasena}'`,
  );
  console.log(`Rol ${rol} creado por SQL: sin BYPASSRLS, sin CREATEROLE, sin CREATEDB.`);
  console.log(
    "\nCREACION · La contraseña sale una sola vez y no se recupera desde aqui. Guardala en el gestor de\n" +
      "secretos de Ultra Admin. No la pegues en un chat ni en un contrato.\n",
  );
  console.log(`  ${rol}  ·  ${contrasena}\n`);
  actual = await atributos();
} else {
  console.log(`${rol} ya existe sin BYPASSRLS: se re-aplican los permisos y se comprueba.`);
}

// Los permisos los dicta la migracion, no este script: se ejecuta el mismo bloque condicional para
// que no exista una segunda version de la lista de GRANT.
const texto = readFileSync(resolve(import.meta.dirname, "../migrations/0000_foundations.sql"), "utf8");
const bloque = splitStatements(texto).find((s) => s.startsWith("do $$"));
if (!bloque) {
  console.error("No se encontro el bloque de permisos en la migracion 0000.");
  process.exitCode = 1;
} else {
  await sql.query(bloque);
}

const despues = await atributos();
const privilegios = (
  await sql.query(
    `select has_table_privilege($1, 'audit_log', 'select') as lee_audit,
            has_table_privilege($1, 'audit_log', 'insert') as escribe_audit,
            has_table_privilege($1, 'audit_log', 'update') as actualiza_audit,
            has_table_privilege($1, 'api_tokens', 'select') as lee_tokens,
            has_schema_privilege($1, 'public', 'create') as puede_crear_tablas`,
    [rol],
  )
)[0];

console.log(`atributos · super=${despues?.rolsuper} createrole=${despues?.rolcreaterole} createdb=${despues?.rolcreatedb} bypassrls=${despues?.rolbypassrls}`);
console.log(`permisos  · lee_audit=${privilegios.lee_audit} escribe_audit=${privilegios.escribe_audit} actualiza_audit=${privilegios.actualiza_audit} lee_tokens=${privilegios.lee_tokens} puede_crear_tablas=${privilegios.puede_crear_tablas}`);

if (despues?.rolbypassrls || !privilegios.lee_audit || !privilegios.escribe_audit || privilegios.actualiza_audit || privilegios.puede_crear_tablas) {
  console.error("\nEl rol no quedo como lo exige el contrato: sin BYPASSRLS, sin CREATE en public, y con UPDATE/DELETE negados en audit_log.");
  process.exitCode = 1;
} else {
  console.log("\nRol del Worker conforme. Corre npm run check:rls: te pedira la cadena del dueno y esta contrasena, nada que escribir a mano.");
}

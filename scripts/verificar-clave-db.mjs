import { neon } from "@neondatabase/serverless";
import { pbkdf2Sync } from "node:crypto";
import { requirePgUrl } from "./connection-url.mjs";

// Diagnóstico: compara la contraseña escrita en el terminal con la huella guardada.
// Imprime solo booleanos y la forma de la huella. Nunca imprime la contraseña ni la huella.
const partes = [];
for await (const trozo of process.stdin) partes.push(trozo);
const password = Buffer.concat(partes).toString("utf8").replace(/\r?\n$/, "");
if (!password) {
  console.error("DIAGNOSTICO_SIN_CLAVE · no se recibió contraseña.");
  process.exit(2);
}

const db = neon(requirePgUrl(process.env.DATABASE_ADMIN_URL, "DATABASE_ADMIN_URL"));
const filas = await db`
  select password_hash
  from users
  where lower(email) = 'fenlorastudiovisual@gmail.com' and estado = 'activo'
  limit 1
`;
const guardado = filas[0]?.password_hash ?? null;
if (!guardado) {
  console.error("USUARIO_SIN_HUELLA · no se encontró el dueño activo con esa huella.");
  process.exit(1);
}

const [esquema, iteracionesTexto, salTexto, resumenTexto] = guardado.split("$");
const iteraciones = Number(iteracionesTexto);
let sal;
let esperado;
try {
  sal = Buffer.from(salTexto, "base64url");
  esperado = Buffer.from(resumenTexto, "base64url");
} catch {
  console.error("HUELLA_NO_LEIBLE");
  process.exit(1);
}
if (esquema !== "pbkdf2" || !Number.isInteger(iteraciones) || !esperado.length) {
  console.error("HUELLA_FORMATO_NO_VALIDO");
  process.exit(1);
}

function coincide(candidato) {
  try {
    return pbkdf2Sync(candidato, sal, iteraciones, esperado.length, "sha256").equals(esperado)
      ? "true"
      : "false";
  } catch {
    return "false";
  }
}

const variantes = {
  exacta: password,
  con_bom: `\uFEFF${password}`,
  recortada: password.trim(),
  con_espacio_final: `${password} `,
  con_salto: `${password}\n`,
};

console.log(
  `HUELLA esquema=${esquema} iteraciones=${iteraciones} sal_bytes=${sal.length} resumen_bytes=${esperado.length}`,
);
for (const [nombre, candidato] of Object.entries(variantes)) {
  console.log(`COINCIDE_${nombre}=${coincide(candidato)}`);
}
console.log("FIN_DIAGNOSTICO · ningún valor de la contraseña fue impreso.");

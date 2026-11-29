import { neon } from "@neondatabase/serverless";
import { pbkdf2Sync, randomBytes } from "node:crypto";
import { requirePgUrl } from "./connection-url.mjs";

// Recibe la contraseña por stdin (nunca por argumentos: esos quedan en el historial).
// Guarda solo la huella PBKDF2 con el mismo formato que verifica el Worker.
// Cloudflare Workers limita PBKDF2 a 100.000 iteraciones en producción; con 210.000 la verificación
// lanza NotSupportedError y el login responde 401 aunque la contraseña sea correcta.
const ITERACIONES = 100_000;

const partes = [];
for await (const trozo of process.stdin) partes.push(trozo);
const password = Buffer.concat(partes).toString("utf8").replace(/\r?\n$/, "");

if (password.length < 8 || password.length > 200) {
  console.error("La contraseña debe tener entre 8 y 200 caracteres. No se guardó nada.");
  process.exit(1);
}

const db = neon(requirePgUrl(process.env.DATABASE_ADMIN_URL, "DATABASE_ADMIN_URL"));

const filas = await db`
  select t.id as tenant, u.id as user
  from tenants t
  join users u on u.tenant_id = t.id
  where t.nombre = 'FENLORA VISUAL STUDIO' and u.estado = 'activo'
  order by u.created_at asc
  limit 1
`;
if (!filas.length) {
  console.error("No se encontró el tenant real con un usuario dueño activo. No se guardó nada.");
  process.exit(1);
}
const { tenant, user } = filas[0];

const sal = randomBytes(16);
const resumen = pbkdf2Sync(password, sal, ITERACIONES, 32, "sha256");
const guardado = `pbkdf2$${ITERACIONES}$${sal.toString("base64url")}$${resumen.toString("base64url")}`;

try {
  await db`
    update users
       set password_hash = ${guardado}, password_updated_at = now()
     where tenant_id = ${tenant}::uuid and id = ${user}::uuid
  `;
  await db`
    update sesiones
       set revoked_at = now()
     where tenant_id = ${tenant}::uuid and user_id = ${user}::uuid and revoked_at is null
  `;
} catch {
  console.error("No se pudo guardar la contraseña. Comprueba que la migración 0009 esté aplicada.");
  process.exit(1);
}

console.log("OK · contraseña fijada para el dueño de FENLORA VISUAL STUDIO (valor no mostrado).");
console.log("OK · sesiones anteriores cerradas: habrá que entrar de nuevo con correo y contraseña.");

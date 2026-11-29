import { neon } from "@neondatabase/serverless";
import { requirePgUrl } from "./connection-url.mjs";

// Cambia un solo campo: el correo con el que el dueño entra al CRM. No lee ni toca password_hash,
// no revoca sesiones y no modifica clientes ni negocios.
const NUEVO = "fenlorastudiovisual@gmail.com";
const ANTERIOR = "dueno@fenloravisual.test";
const db = neon(requirePgUrl(process.env.DATABASE_ADMIN_URL, "DATABASE_ADMIN_URL"));

const cambiadas = await db`
  update users u
     set email = ${NUEVO}
    from tenants t
   where t.id = u.tenant_id
     and t.nombre = 'FENLORA VISUAL STUDIO'
     and u.rol = 'dueno'
     and u.estado = 'activo'
     and u.email = ${ANTERIOR}
  returning u.id
`;

const ya = await db`
  select 1 as existe
  from users u
  join tenants t on t.id = u.tenant_id
  where t.nombre = 'FENLORA VISUAL STUDIO'
    and u.rol = 'dueno'
    and u.estado = 'activo'
    and u.email = ${NUEVO}
`;

if (!cambiadas.length && !ya.length) {
  console.error("EMAIL_DUENO_FALLO · no se encontró el dueño esperado; no se cambió nada.");
  process.exit(1);
}
console.log(
  cambiadas.length
    ? "EMAIL_DUENO_OK · correo del dueño actualizado; contraseña y datos de clientes sin cambios."
    : "EMAIL_DUENO_OK · el dueño ya tenía ese correo; no se cambió nada.",
);

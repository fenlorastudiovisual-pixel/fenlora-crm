import { neon } from "@neondatabase/serverless";
import { requirePgUrl } from "./connection-url.mjs";

// Solo lectura: muestra qué correos pueden entrar al tenant real. Nunca lee password_hash.
const db = neon(requirePgUrl(process.env.DATABASE_ADMIN_URL, "DATABASE_ADMIN_URL"));

const filas = await db`
  select u.email, u.nombre, u.rol, u.estado,
         (u.password_hash is not null) as con_contrasena
  from users u
  join tenants t on t.id = u.tenant_id
  where t.nombre = 'FENLORA VISUAL STUDIO'
  order by u.created_at asc
`;

console.log(`USUARIOS_DEL_TENANT=${filas.length}`);
for (const fila of filas) {
  console.log(
    `correo=${fila.email} rol=${fila.rol} estado=${fila.estado} contrasena=${fila.con_contrasena ? "fijada" : "sin_fijar"}`,
  );
}

import { neon } from "@neondatabase/serverless";
import { requirePgUrl } from "./connection-url.mjs";

// Solo lectura: resuelve el tenant real y su usuario dueño. No imprime secretos ni cadenas.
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
  console.error("IDS_FALLO · no se encontro el tenant real con un usuario activo");
  process.exit(1);
}
console.log(`VENTAS_IDS tenant=${filas[0].tenant} user=${filas[0].user}`);

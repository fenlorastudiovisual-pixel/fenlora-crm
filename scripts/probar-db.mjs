import { neon } from "@neondatabase/serverless";
import { requirePgUrl } from "./connection-url.mjs";

// Solo imprime conteos; nunca la cadena de conexion ni secretos.
const url = requirePgUrl(process.env.DATABASE_ADMIN_URL, "DATABASE_ADMIN_URL");
const tenantId = process.argv[2];
const userId = process.argv[3];
if (!tenantId || !userId) {
  console.error("Uso: node scripts/probar-db.mjs <tenant-id> <user-id>");
  process.exit(1);
}

const db = neon(url);
try {
  const tenant = await db`select 1 from tenants where id = ${tenantId}::uuid`;
  const usuario = await db`select 1 from users where id = ${userId}::uuid`;
  console.log(`DB_OK tenant=${tenant.length} user=${usuario.length}`);
} catch (error) {
  console.error(`DB_FALLO ${error.code ?? error.message}`);
  process.exit(1);
}

import { neon } from "@neondatabase/serverless";
import { requirePgUrl } from "./connection-url.mjs";

// Solo metadata del login: nunca lee ni imprime password_hash ni la contraseña.
const LOGIN_TENANT_ID = "502c83d8-303d-453b-8165-13524fd8fee6"; // wrangler.toml
const db = neon(requirePgUrl(process.env.DATABASE_ADMIN_URL, "DATABASE_ADMIN_URL"));

const filas = await db`
  select t.id::text as tenant_id, t.nombre as tenant, t.estado as tenant_estado,
         u.id::text as user_id, u.email, u.rol, u.estado as user_estado,
         (u.password_hash is not null) as tiene_hash,
         (u.password_hash like 'pbkdf2$%') as formato_valido,
         split_part(coalesce(u.password_hash, ''), '$', 2) as iteraciones,
         (u.password_updated_at is not null) as tiene_fecha,
         to_char(u.password_updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as actualizada
  from users u
  join tenants t on t.id = u.tenant_id
  where lower(u.email) = 'fenlorastudiovisual@gmail.com'
`;

console.log(`USUARIOS_GMAIL=${filas.length}`);
for (const f of filas) {
  console.log(
    `tenant=${f.tenant} tenant_id=${f.tenant_id} tenant_estado=${f.tenant_estado} ` +
      `rol=${f.rol} user_estado=${f.user_estado} hash=${f.tiene_hash} ` +
      `formato=${f.formato_valido} iteraciones=${f.iteraciones || "0"} fecha=${f.tiene_fecha} ` +
      `actualizada=${f.actualizada ?? "sin_fecha"}`,
  );
}
console.log(`LOGIN_TENANT_ID_worker=${LOGIN_TENANT_ID}`);
console.log(`COINCIDE_TENANT=${filas.some((f) => f.tenant_id === LOGIN_TENANT_ID)}`);

const duenos = await db`
  select count(*)::int as n
  from users u
  join tenants t on t.id = u.tenant_id
  where t.nombre = 'FENLORA VISUAL STUDIO' and u.rol = 'dueno' and u.estado = 'activo'
`;
console.log(`DUENOS_ACTIVOS_EN_TENANT=${duenos[0]?.n ?? 0}`);

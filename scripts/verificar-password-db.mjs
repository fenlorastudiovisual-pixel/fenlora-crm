import { neon } from "@neondatabase/serverless";
import { requirePgUrl } from "./connection-url.mjs";

// Solo metadata: comprueba que el dueño tenga huella de contraseña, sin leer ni imprimir su valor.
const db = neon(requirePgUrl(process.env.DATABASE_ADMIN_URL, "DATABASE_ADMIN_URL"));

const filas = await db`
  select (u.password_hash is not null and u.password_hash like 'pbkdf2$%') as huella_valida,
         (u.password_updated_at is not null) as fecha_guardada,
         (select count(*)::int
            from sesiones s
           where s.tenant_id = u.tenant_id and s.user_id = u.id and s.revoked_at is null) as sesiones_activas
  from users u
  join tenants t on t.id = u.tenant_id
  where t.nombre = 'FENLORA VISUAL STUDIO'
    and u.email = 'fenlorastudiovisual@gmail.com'
    and u.estado = 'activo'
`;

const fila = filas[0];
if (!fila?.huella_valida || !fila?.fecha_guardada || Number(fila.sesiones_activas) !== 0) {
  console.error(
    "VERIFICACION_PASSWORD_DB_FALLO · huella=" + Boolean(fila?.huella_valida) +
      " fecha=" + Boolean(fila?.fecha_guardada) +
      " sesiones_activas=" + Number(fila?.sesiones_activas ?? -1),
  );
  process.exit(1);
}
console.log(
  "VERIFICACION_PASSWORD_DB_OK · huella PBKDF2 guardada, fecha registrada y sin sesiones activas (valor no leído).",
);

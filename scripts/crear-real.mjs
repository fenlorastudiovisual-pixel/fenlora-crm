import { neon } from "@neondatabase/serverless";
import { requirePgUrl } from "./connection-url.mjs";

// Tenant real con el nombre elegido por el dueño. Sin negocios: no se inventan clientes reales.
// El correo del dueño se toma de LOGIN_EMAIL; por defecto el correo real ya corregido en Neon.
// Solo imprime UUID; nunca la cadena de conexion ni secretos.
const url = requirePgUrl(process.env.DATABASE_ADMIN_URL, "DATABASE_ADMIN_URL");
const emailDueno = process.env.LOGIN_EMAIL || "fenlorastudiovisual@gmail.com";
const db = neon(url);
const sufijo = Date.now();

const tenantFilas = await db`
  insert into tenants (external_ref, nombre, plan, estado, niche_id)
  values (${`fenlora-visual-studio-${sufijo}`}, 'FENLORA VISUAL STUDIO', 'inicio', 'activo',
          'estudios-productoras-visuales')
  returning id, external_ref, nombre
`;
const tenant = tenantFilas[0];
if (!tenant) throw new Error("no se pudo crear el tenant real");

const usuarioFilas = await db`
  insert into users (tenant_id, email, nombre, rol, estado)
  values (${tenant.id}::uuid, ${emailDueno}, 'FENLORA VISUAL STUDIO', 'dueno', 'activo')
  returning id
`;
const usuario = usuarioFilas[0];
if (!usuario) throw new Error("no se pudo crear el usuario del tenant real");

const embudoFilas = await db`
  insert into embudos (tenant_id, nombre, activo)
  values (${tenant.id}::uuid, 'Ventas FENLORA', true)
  returning id
`;
const embudo = embudoFilas[0];
if (!embudo) throw new Error("no se pudo crear el embudo del tenant real");

const etapas = [
  ["Nuevo", 0, 20],
  ["Calificado", 1, 40],
  ["Propuesta", 2, 60],
  ["Negociación", 3, 80],
];
let creadas = 0;
for (const [nombre, orden, probabilidad] of etapas) {
  const filas = await db`
    insert into etapas_embudo (tenant_id, embudo_id, nombre, orden, probabilidad)
    values (${tenant.id}::uuid, ${embudo.id}::uuid, ${nombre}, ${orden}, ${probabilidad})
    returning id
  `;
  if (!filas[0]) throw new Error(`no se pudo crear la etapa ${nombre}`);
  creadas += 1;
}

console.log(
  `REAL_OK tenant=${tenant.id} user=${usuario.id} embudo=${embudo.id} ` +
    `etapas=${creadas} negocios=0 externo=${tenant.external_ref}`,
);

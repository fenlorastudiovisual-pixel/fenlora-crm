import { neon } from "@neondatabase/serverless";
import { requirePgUrl } from "./connection-url.mjs";

// Datos explicitamente ficticios para ver el tablero. No son clientes ni cifras reales.
// Solo imprime UUID; nunca la cadena de conexion ni secretos.
const url = requirePgUrl(process.env.DATABASE_ADMIN_URL, "DATABASE_ADMIN_URL");
const db = neon(url);
const sufijo = Date.now();

const tenantFilas = await db`
  insert into tenants (external_ref, nombre, plan, estado)
  values (${`piloto-ui-${sufijo}`}, 'Piloto FENLORA (datos ficticios)', 'inicio', 'activo')
  returning id, external_ref, nombre
`;
const tenant = tenantFilas[0];
if (!tenant) throw new Error("no se pudo crear el tenant piloto");

const usuarioFilas = await db`
  insert into users (tenant_id, email, nombre, rol, estado)
  values (${tenant.id}::uuid, ${`piloto-${sufijo}@fenloravisual.test`}, 'Piloto FENLORA', 'dueno', 'activo')
  returning id
`;
const usuario = usuarioFilas[0];
if (!usuario) throw new Error("no se pudo crear el usuario piloto");

const embudoFilas = await db`
  insert into embudos (tenant_id, nombre, activo)
  values (${tenant.id}::uuid, 'Ventas piloto (FICTICIO)', true)
  returning id
`;
const embudo = embudoFilas[0];
if (!embudo) throw new Error("no se pudo crear el embudo piloto");

const etapas = [
  ["Nuevo", 0, 20],
  ["Calificado", 1, 40],
  ["Propuesta", 2, 60],
  ["Negociación", 3, 80],
];
const etapasCreadas = [];
for (const [nombre, orden, probabilidad] of etapas) {
  const filas = await db`
    insert into etapas_embudo (tenant_id, embudo_id, nombre, orden, probabilidad)
    values (${tenant.id}::uuid, ${embudo.id}::uuid, ${nombre}, ${orden}, ${probabilidad})
    returning id, nombre, probabilidad
  `;
  if (!filas[0]) throw new Error(`no se pudo crear la etapa ${nombre}`);
  etapasCreadas.push(filas[0]);
}

const negocios = [
  [0, "Lenteo · renovación anual (FICTICIO)", 120000000],
  [1, "Estudio Norte · paquete completo (FICTICIO)", 340000000],
  [2, "Taller Aurora · sesión corporativa (FICTICIO)", 85000000],
  [3, "Casa Mora · producido (FICTICIO)", 210000000],
];
let creados = 0;
for (const [indiceEtapa, titulo, valorCents] of negocios) {
  const etapa = etapasCreadas[indiceEtapa];
  await db`
    insert into negocios (tenant_id, titulo, etapa, valor_cents, moneda, probabilidad, embudo_id, etapa_id)
    values (${tenant.id}::uuid, ${titulo}, 'nuevo', ${String(valorCents)}::bigint, 'COP',
            ${etapa.probabilidad}, ${embudo.id}::uuid, ${etapa.id}::uuid)
  `;
  creados += 1;
}

console.log(
  `PILOTO_OK tenant=${tenant.id} user=${usuario.id} embudo=${embudo.id} ` +
    `etapas=${etapasCreadas.length} negocios=${creados} externo=${tenant.external_ref}`,
);

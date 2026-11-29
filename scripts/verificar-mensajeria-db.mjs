import { neon } from "@neondatabase/serverless";
import { requirePgUrl } from "./connection-url.mjs";

// Comprobación de solo lectura de la migración 0010. No imprime secretos ni datos de contacto.
const db = neon(requirePgUrl(process.env.DATABASE_ADMIN_URL, "DATABASE_ADMIN_URL"));

const TABLAS = [
  "mensajeria_canales",
  "contacto_consentimientos",
  "mensajeria_plantillas",
  "mensajeria_audiencias",
  "mensajeria_audiencia_contactos",
  "mensajeria_campanas",
  "mensajeria_envios",
  "mensajeria_eventos",
  "mensajeria_contadores",
];

const existentes = await db`
  select table_name from information_schema.tables
  where table_schema = 'public' and table_name = any(${TABLAS})
`;
const nombres = new Set(existentes.map((f) => f.table_name));
const faltan = TABLAS.filter((t) => !nombres.has(t));

const rls = await db`
  select relname as tabla, relrowsecurity as activo from pg_class
  where relkind = 'r' and relname = any(${TABLAS})
`;
const sinRls = rls.filter((f) => !f.activo).map((f) => f.tabla);

const politicas = await db`
  select tablename as tabla, count(*)::int as n from pg_policies
  where schemaname = 'public' and tablename = any(${TABLAS})
  group by tablename
`;
const politicasPorTabla = new Map(politicas.map((f) => [f.tabla, f.n]));
const politicasMal = TABLAS.filter((t) => (politicasPorTabla.get(t) ?? 0) !== 4);

const disparadores = await db`
  select count(*)::int as n from pg_trigger
  where tgname = 'trg_validar_envio_mensajeria' and not tgisinternal
`;
const funciones = await db`
  select count(*)::int as n from pg_proc where proname = 'crm_validar_envio_mensajeria'
`;

const grants = await db`
  select table_name as tabla, string_agg(privilege_type, ',' order by privilege_type) as privilegios
  from information_schema.role_table_grants
  where grantee = 'crm_app' and table_schema = 'public' and table_name = any(${TABLAS})
  group by table_name
`;
const grantsPorTabla = new Map(grants.map((f) => [f.tabla, f.privilegios ?? ""]));
const sinGrants = TABLAS.filter((t) => {
  const p = grantsPorTabla.get(t) ?? "";
  return !p.includes("SELECT") || !p.includes("INSERT") || !p.includes("UPDATE");
});

const migracion = await db`
  select id from crm_migrations where id = '0010_mensajeria_base'
`;
const envios = await db`
  select count(*)::int as n from mensajeria_envios
`;
const columnasSensibles = await db`
  select column_name from information_schema.columns
  where table_schema = 'public' and table_name = any(${TABLAS})
    and (column_name ilike '%token%' or column_name ilike '%secret%' or column_name ilike '%password%')
`;

console.log(`TABLAS_ESPERADAS=${TABLAS.length} TABLAS_PRESENTES=${nombres.size} FALTAN=${faltan.join(",") || "ninguna"}`);
console.log(`RLS_ACTIVO=${rls.length}/${TABLAS.length} SIN_RLS=${sinRls.join(",") || "ninguna"}`);
console.log(
  `POLITICAS_POR_TABLA=${TABLAS.map((t) => `${t}:${politicasPorTabla.get(t) ?? 0}`).join(" ")} ` +
    `INCORRECTAS=${politicasMal.join(",") || "ninguna"}`,
);
console.log(`DISPARADOR=${disparadores[0]?.n ?? 0} FUNCION=${funciones[0]?.n ?? 0}`);
console.log(`GRANTS_CRM_APP=${grants.length}/${TABLAS.length} INCOMPLETOS=${sinGrants.join(",") || "ninguno"}`);
console.log(`MIGRACION_REGISTRADA=${migracion.length === 1}`);
console.log(`MENSAJERIA_ENVIOS_FILAS=${envios[0]?.n ?? 0}`);
console.log(`COLUMNAS_SENSIBLES=${columnasSensibles.length}`);

const ok =
  faltan.length === 0 &&
  sinRls.length === 0 &&
  politicasMal.length === 0 &&
  (disparadores[0]?.n ?? 0) === 1 &&
  (funciones[0]?.n ?? 0) === 1 &&
  sinGrants.length === 0 &&
  migracion.length === 1 &&
  (envios[0]?.n ?? 0) === 0 &&
  columnasSensibles.length === 0;

console.log(ok ? "VERIFICACION_MENSAJERIA_OK" : "VERIFICACION_MENSAJERIA_FALLO");
if (!ok) process.exitCode = 1;

import { neon } from "@neondatabase/serverless";
import { urlAdmin, urlAppOEnv } from "./pedir.mjs";

// Diagnóstico puntual del 503 en POST /api/v1/negocios/{id}/ganar. Se ejecuta en la terminal del
// dueño. Solo imprime códigos SQL y mensajes cortos: nunca la cadena de conexión ni contraseñas.
// Los ids son los del tenant de prueba que creó check:etapa3; se pueden override con variables.

const TENANT = process.env.DIAG_TENANT ?? "c19d8a1a-34cc-4f7b-9252-725852c8da84";
const NEGOCIO = process.env.DIAG_NEGOCIO ?? "54e0fa5f-c1e0-4a97-808d-8867128bcab5";

function describir(error) {
  const code = error?.code ?? error?.cause?.code ?? "sin_codigo";
  const msg = String(error?.message ?? error).replace(/postgres(ql)?:\/\/\S+/gi, "[cadena-oculta]").slice(0, 240);
  return `${code} · ${msg}`;
}

async function paso(nombre, accion) {
  try {
    const filas = await accion();
    console.log(`OK   ${nombre}: ${JSON.stringify(filas ?? []).slice(0, 300)}`);
  } catch (error) {
    console.log(`FALLO ${nombre}: ${describir(error)}`);
  }
}

const adminUrl = await urlAdmin();
const admin = neon(adminUrl);
console.log(`DIAG tenant=${TENANT} negocio=${NEGOCIO}`);

await paso("funcion como dueno", () => admin`
  select crm_cerrar_negocio(
    ${TENANT}::uuid, ${NEGOCIO}::uuid, true, null::text,
    12000::bigint, 'COP'::text, 'diagnostico'::text, 'diag-trace'::text
  ) as resultado
`);

const appUrl = await urlAppOEnv("DATABASE_URL_APP", adminUrl);
const app = neon(appUrl);

await paso("funcion como crm_app", () => app`
  with cfg as (select set_config('app.tenant_id', ${TENANT}, false))
  select crm_cerrar_negocio(
    ${TENANT}::uuid, ${NEGOCIO}::uuid, true, null::text,
    12000::bigint, 'COP'::text, 'diagnostico'::text, 'diag-trace'::text
  ) as resultado from cfg
`);

await paso("insert outbox como crm_app", () => app`
  with cfg as (select set_config('app.tenant_id', ${TENANT}, false))
  insert into eventos_outbox
    (tenant_id, tipo, payload, trace_id, dedupe_key, event_id, event_version, schema_url, occurred_at)
  select ${TENANT}::uuid, 'deal.won', '{"diagnostico":true}'::jsonb, 'diag-trace',
         'diag-' || gen_random_uuid()::text, gen_random_uuid(), 1,
         '/schemas/events/v1/deal.won.json', now()
  from cfg
  returning id
`);

console.log("FIN DIAG · no se imprimió ninguna credencial.");

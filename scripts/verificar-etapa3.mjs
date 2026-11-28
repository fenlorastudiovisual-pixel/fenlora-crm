import { createHash, randomBytes } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { pedirOculto, urlAdmin } from "./pedir.mjs";

// Verificación de punta a punta del kanban contra el Worker desplegado. Se ejecuta en la terminal
// del dueño: las credenciales se leen del entorno o se piden ocultas, nunca se imprimen ni se
// guardan. Crea un tenant de prueba aislado, emite un token temporal de usuario, recorre las rutas
// de la etapa 3 y revoca el token al final. El tenant de prueba queda (no hay borrado en el modelo).

const BASE = (process.env.CRM_BASE_URL ?? "https://crm.fenloravisual.com").replace(/\/$/, "");
const sufijo = `${Date.now()}`;
let token = null;
let tokenId = null;

function fallar(mensaje) {
  console.error(`\nFALLO: ${mensaje}`);
  process.exit(1);
}

async function pep() {
  if (process.env.TOKEN_PEPPER) {
    console.log("TOKEN_PEPPER: ya estaba en esta terminal, no se pregunta.");
    return process.env.TOKEN_PEPPER;
  }
  try {
    return await pedirOculto("TOKEN_PEPPER (se escribe oculto): ");
  } catch {
    return fallar("esta terminal no permite pedir TOKEN_PEPPER; pásalo por variable de entorno.");
  }
}

async function api(method, ruta, cuerpo, esperado) {
  const respuesta = await fetch(`${BASE}${ruta}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(cuerpo ? { "content-type": "application/json" } : {}),
    },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  let datos = null;
  try {
    datos = await respuesta.json();
  } catch {
    // Algunas respuestas de error no traen cuerpo JSON; el código basta para la puerta.
  }
  const bien = respuesta.status === esperado;
  console.log(`${bien ? "OK  " : "FALLO"} ${method} ${ruta} -> ${respuesta.status} (esperado ${esperado})`);
  if (!bien) {
    throw new Error(`${method} ${ruta}: ${JSON.stringify(datos ?? {}).slice(0, 400)}`);
  }
  return datos;
}

function afirmar(condicion, mensaje) {
  if (!condicion) throw new Error(mensaje);
  console.log(`OK   ${mensaje}`);
}

const adminUrl = await urlAdmin();
const pepper = await pep();
if (!pepper) fallar("sin TOKEN_PEPPER no se puede emitir una credencial válida.");
const admin = neon(adminUrl);

// Teniente aislado: nada de lo que se cree aquí toca los negocios reales del dueño.
const tenantFilas = await admin`
  insert into tenants (external_ref, nombre, plan, estado)
  values (${`verif-etapa3-${sufijo}`}, ${`Verificación Etapa 3 ${sufijo}`}, 'inicio', 'activo')
  returning id
`;
const tenantId = tenantFilas[0]?.id;
if (!tenantId) fallar("no se pudo crear el tenant de prueba.");

const usuarioFilas = await admin`
  insert into users (tenant_id, email, nombre, rol, estado)
  values (${tenantId}::uuid, ${`verif-${sufijo}@fenloravisual.test`}, 'Verificación Etapa 3', 'dueno', 'activo')
  returning id
`;
const userId = usuarioFilas[0]?.id;
if (!userId) fallar("no se pudo crear el usuario de prueba.");

const scopes = ["negocios:read", "negocios:write", "actividades:read", "actividades:write"];
token = `crm_${randomBytes(24).toString("base64url")}`;
const hash = createHash("sha256").update(`${pepper}:${token}`).digest("hex");
const tokenFilas = await admin`
  insert into api_tokens (name, kind, scopes, token_hash, tenant_id, user_id)
  values (${`verificacion-etapa3-${sufijo}`}, 'user', ${JSON.stringify(scopes)}::jsonb,
          ${hash}, ${tenantId}::uuid, ${userId}::uuid)
  returning id
`;
tokenId = tokenFilas[0]?.id;
if (!tokenId) fallar("no se pudo emitir el token temporal.");
console.log(`Tenant de prueba: ${tenantId} · token temporal emitido (la clave no se imprime).`);

try {
  const embudo = await api("POST", "/api/v1/embudos", { nombre: `VERIF-${sufijo}` }, 201);
  const eId = embudo.embudo.id;
  const nueva = await api("POST", `/api/v1/embudos/${eId}/etapas`,
    { nombre: "Nuevo", orden: 0, probabilidad: 20 }, 201);
  const propuesta = await api("POST", `/api/v1/embudos/${eId}/etapas`,
    { nombre: "Propuesta", orden: 1, probabilidad: 80 }, 201);
  const ficha = await api("GET", `/api/v1/embudos/${eId}`, null, 200);
  afirmar(ficha.etapas.length === 2, "el embudo quedó con dos etapas configuradas");

  await api("POST", "/api/v1/motivos-perdida", { nombre: `VERIF-${sufijo}-precio` }, 201);

  const negocio = await api("POST", "/api/v1/negocios", {
    titulo: `VERIF-${sufijo} negocio`, embudo_id: eId, valor_cents: 10_000,
  }, 201);
  const nId = negocio.negocio.id;
  afirmar(negocio.negocio.probabilidad === 20, "la probabilidad inicial se tomó de la etapa (20)");

  const tablero = await api("GET", `/api/v1/negocios?embudo_id=${eId}`, null, 200);
  const fila20 = tablero.resumen.find((r) => Number(r.probabilidad) === 20);
  afirmar(Boolean(fila20) && Number(fila20.valor_cents) === 10_000
    && Number(fila20.valor_ponderado_cents) === 2_000, "el resumen pondera 10.000 al 20% = 2.000");

  const movido = await api("PATCH", `/api/v1/negocios/${nId}/etapa`,
    { etapa_id: propuesta.etapa.id }, 200);
  afirmar(movido.movimiento.probabilidad === 80 && movido.movimiento.desde === "Nuevo",
    "mover la etapa actualizó probabilidad e historial en la misma transacción");
  const historial = await api("GET", `/api/v1/negocios/${nId}/movimientos`, null, 200);
  afirmar(historial.movimientos.length >= 1, "el movimiento quedó en el historial");

  const ayer = new Date(Date.now() - 86_400_000).toISOString();
  const actividad = await api("POST", "/api/v1/actividades", {
    tipo: "tarea", descripcion: `VERIF-${sufijo} vencida`, negocio_id: nId, due_at: ayer,
  }, 201);
  afirmar(actividad.actividad.vencida === true, "una tarea vencida se marca como vencida");
  const vencidas = await api("GET", `/api/v1/actividades?negocio_id=${nId}&vencidas=1`, null, 200);
  afirmar(vencidas.actividades.length >= 1, "«mis tareas» filtra vencidas por negocio");

  const dia = ayer.slice(0, 10);
  const calendario = await api("GET", `/api/v1/calendario?desde=${dia}&hasta=${dia}`, null, 200);
  afirmar(Array.isArray(calendario.dias[dia]) && calendario.dias[dia].length >= 1,
    "el calendario UTC agrupa la tarea en su día");

  const secuencia = await api("POST", "/api/v1/secuencias", { nombre: `VERIF-${sufijo}` }, 201);
  const sId = secuencia.secuencia.id;
  await api("POST", `/api/v1/secuencias/${sId}/pasos`, {
    numero: 1, dias: 2, tipo: "llamada", descripcion: `VERIF-${sufijo} seguimiento`,
  }, 201);
  const inscripcion = await api("POST", `/api/v1/secuencias/${sId}/inscribir`,
    { negocio_id: nId }, 201);
  afirmar(Number(inscripcion.inscripcion.creadas) === 1, "la secuencia materializó su paso con desfase");

  const ganado = await api("POST", `/api/v1/negocios/${nId}/ganar`,
    { valor_cents: 12_000, moneda: "COP" }, 200);
  afirmar(ganado.cierre.estado === "ganado" && ganado.evento?.tipo === "deal.won",
    "ganar guardó el valor y registró deal.won en la outbox");
  const cerrado = await api("GET", `/api/v1/negocios/${nId}`, null, 200);
  // La ficha devuelve el espejo Drizzle: valorCents (camelCase). El resumen del kanban usa
  // valor_cents porque lo proyecta con alias SQL. Se aceptan ambos para no depender del casing.
  const valorFinal = Number(cerrado.negocio.valorCents ?? cerrado.negocio.valor_cents);
  afirmar(cerrado.negocio.ganado === true && valorFinal === 12_000,
    "el negocio conserva el valor final ganado");

  const reabierto = await api("POST", `/api/v1/negocios/${nId}/reabrir`,
    { etapa_id: nueva.etapa.id }, 200);
  afirmar(reabierto.etapa === "Nuevo" && reabierto.aviso === "efecto_en_metas_no_medido",
    "reabrir conservó el historial y avisó del efecto no medido");
  const perdido = await api("POST", `/api/v1/negocios/${nId}/perder`,
    { motivo: `VERIF-${sufijo} sin presupuesto` }, 200);
  afirmar(perdido.cierre.estado === "perdido" && perdido.evento?.tipo === "deal.lost",
    "perder guardó el motivo y registró deal.lost");

  // Etapa 4: la cadena de auditoría se verifica sobre el mismo tenant de prueba, con el admin.
  const cadena = await admin`
    select crm_verificar_cadena_auditoria(${tenantId}::uuid) as resultado
  `;
  afirmar(cadena[0]?.resultado?.ok === true && Number(cadena[0]?.resultado?.registros) >= 1,
    "la cadena de auditoría quedó íntegra");

  console.log("\nVERIFICACION_ETAPA3_OK · la ruta completa respondió como está declarado.");
} catch (error) {
  console.error(`\nFALLO: ${error.message}`);
  process.exitCode = 1;
} finally {
  if (tokenId) {
    await admin`update api_tokens set revoked_at = now() where id = ${tokenId}::uuid`;
    console.log("Token temporal revocado. El tenant de prueba permanece en Neon para su revisión.");
  }
}

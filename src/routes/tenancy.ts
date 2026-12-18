import { sql } from "drizzle-orm";
import type { Env } from "../lib/env";
import { codigoDb, filaPlataforma, type Database } from "../lib/db";
import { jsonBody, read, readError } from "../lib/http";
import type { TokenRecord } from "../lib/auth";
import { embudos, users } from "../db/schema";
import { huellaPassword } from "../lib/passwords";
import { conTenantVarias } from "../lib/tenancy";
import { esPlan } from "../lib/plans";
import type { TenantState } from "./contratos";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function texto(valor: unknown, max = 200): string | null {
  if (typeof valor !== "string") return null;
  const limpio = valor.trim();
  return limpio.length > 0 && limpio.length <= max ? limpio : null;
}

function falloDb(env: Env, error: unknown): Response {
  const codigo = codigoDb(error);
  if (codigo === "23505") return readError(env, "external_ref_duplicado", 409);
  if (codigo === "22023") return readError(env, "parametros_invalidos", 400);
  if (codigo === "P0002") return readError(env, "tenant_no_existe", 404);
  if (codigo === "23514") return readError(env, "transicion_no_permitida", 409);
  return readError(env, "base_inaccesible", 503);
}

type Provision = {
  id: string;
  external_ref: string;
  nombre: string;
  plan: string;
  estado: string;
  idempotente: boolean;
};

type Cambio = { id: string; antes: string; estado: string; idempotente: boolean };

export async function provision(env: Env, db: Database, request: Request, trace: string): Promise<Response> {
  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);

  const tenant = texto(cuerpo.valor.tenant_id, 36);
  const ref = texto(cuerpo.valor.external_ref);
  const nombre = texto(cuerpo.valor.nombre);
  const plan = cuerpo.valor.plan;
  const nicho = cuerpo.valor.niche_id === undefined || cuerpo.valor.niche_id === null
    ? null
    : texto(cuerpo.valor.niche_id, 80);

  if (!tenant || !UUID.test(tenant) || !ref || !nombre || !esPlan(plan) || nicho === undefined) {
    return readError(env, "parametros_invalidos", 400);
  }

  try {
    const fila = await filaPlataforma<{ resultado: Provision }>(
      db,
      sql`select crm_provision_tenant(
        ${tenant}::uuid, ${ref}::text, ${nombre}::text, ${plan}::text,
        ${nicho}::text, ${trace}::text
      ) as resultado`,
    );
    if (!fila?.resultado) return readError(env, "provision_sin_resultado", 503);
    const r = fila.resultado;
    return read(env, { ok: true, tenant: r }, r.idempotente ? 200 : 201);
  } catch (error) {
    return falloDb(env, error);
  }
}

// Lista de tenants para la consola Super Admin del navegador. Solo lectura, solo para el dueño
// del tenant de login de la plataforma (`LOGIN_TENANT_ID`); el RBAC ya exige `dueno`. Reutiliza la
// misma función de plataforma que sirve a `/api/businesses`: no expone datos operativos, solo
// metadatos (referencia, nombre, plan, estado y conteos).
export async function listarTenants(env: Env, db: Database, token: TokenRecord): Promise<Response> {
  if (!token.tenantId || !env.LOGIN_TENANT_ID || token.tenantId !== env.LOGIN_TENANT_ID) {
    return readError(env, "tenant_requerido", 403);
  }
  try {
    const fila = await filaPlataforma<{ resultado: unknown[] }>(
      db,
      sql`select crm_platform_businesses() as resultado`,
    );
    const tenants = (fila?.resultado ?? []) as Array<Record<string, unknown>>;
    return read(env, {
      ok: true,
      tenants: tenants.map((t) => ({ ...t, plataforma: t.id === env.LOGIN_TENANT_ID })),
    });
  } catch {
    return readError(env, "base_inaccesible", 503);
  }
}

const CORREO_OK = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Alta guiada (Pieza 1): crea tenant + usuario dueño + embudo vacío, solo para el dueño del
// tenant de login de la plataforma. La contraseña inicial la escribe ese admin en el formulario y
// solo viaja como huella PBKDF2; nunca vuelve en la respuesta. El tenant se crea con la función SQL
// existente y usuario+embudo van en un mismo lote con RLS. Si el lote falla, el tenant ya existe:
// la respuesta lo nombra para corrección manual, sin prometer atomicidad entre llamadas HTTP.
export async function crearTenant(
  env: Env,
  db: Database,
  request: Request,
  trace: string,
  token: TokenRecord,
): Promise<Response> {
  if (!token.tenantId || !env.LOGIN_TENANT_ID || token.tenantId !== env.LOGIN_TENANT_ID) {
    return readError(env, "tenant_requerido", 403);
  }
  const cuerpo = await jsonBody(request, 4_096);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  const valor = cuerpo.valor;
  const nombre = texto(valor.nombre, 200);
  const email = texto(valor.email, 160)?.toLowerCase() ?? null;
  const nombreDueno = texto(valor.nombre_dueno, 160) ?? nombre;
  const password = typeof valor.password === "string" ? valor.password : "";
  const plan = valor.plan;
  const nicho = valor.niche_id === undefined || valor.niche_id === null
    ? null
    : texto(valor.niche_id, 80);
  // `cliente_crea_password`: el admin no conoce la contraseña; el dueño la crea en su primer
  // acceso por Cloudflare Access. Sin esa opción, se mantiene la contraseña inicial escrita aquí
  // (útil para pruebas donde admin y cliente son la misma persona).
  const clienteCrea = valor.cliente_crea_password === true;
  if (
    !nombre || !email || !CORREO_OK.test(email) || !nombreDueno
    || (!clienteCrea && (password.length < 8 || password.length > 200))
    || password.length > 200
    || !esPlan(plan) || nicho === undefined
  ) {
    return readError(env, "parametros_invalidos", 400);
  }

  const tenantId = crypto.randomUUID();
  const slug = nombre
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "negocio";
  const externalRef = `${slug}-${Date.now()}`;

  try {
    const fila = await filaPlataforma<{ resultado: Provision }>(
      db,
      sql`select crm_provision_tenant(
        ${tenantId}::uuid, ${externalRef}::text, ${nombre}::text, ${plan}::text,
        ${nicho}::text, ${trace}::text
      ) as resultado`,
    );
    const tenant = fila?.resultado;
    if (!tenant) return readError(env, "provision_sin_resultado", 503);

    const passwordHash = clienteCrea ? null : await huellaPassword(password);
    const [usuarioFilas, embudoFilas] = await conTenantVarias<Array<{ id: string }>>(db, tenant.id, [
      db
        .insert(users)
        .values({
          tenantId: tenant.id,
          email,
          nombre: nombreDueno,
          rol: "dueno",
          estado: "activo",
          passwordHash,
          passwordUpdatedAt: new Date(),
        })
        .returning({ id: users.id }),
      db
        .insert(embudos)
        .values({ tenantId: tenant.id, nombre: "Ventas", activo: true })
        .returning({ id: embudos.id }),
    ]);

    return read(
      env,
      {
        ok: true,
        tenant: {
          id: tenant.id,
          external_ref: tenant.external_ref,
          nombre: tenant.nombre,
          plan: tenant.plan,
          estado: tenant.estado,
        },
        usuario: {
          id: usuarioFilas?.[0]?.id ?? null,
          email,
          rol: "dueno",
          password_inicial: clienteCrea ? "cliente" : "admin",
        },
        embudo_id: embudoFilas?.[0]?.id ?? null,
      },
      201,
    );
  } catch (error) {
    return falloDb(env, error);
  }
}

// Suspender o reactivar un tenant desde la consola. Solo el dueño del tenant de plataforma y
// nunca sobre el propio tenant de plataforma, para no bloquear la consola.
export async function cambiarEstadoTenant(
  env: Env,
  db: Database,
  request: Request,
  idCrudo: string,
  trace: string,
  token: TokenRecord,
): Promise<Response> {
  if (!token.tenantId || !env.LOGIN_TENANT_ID || token.tenantId !== env.LOGIN_TENANT_ID) {
    return readError(env, "tenant_requerido", 403);
  }
  const id = texto(idCrudo, 36);
  if (!id || !UUID.test(id)) return readError(env, "parametros_invalidos", 400);
  if (id === env.LOGIN_TENANT_ID) return readError(env, "tenant_plataforma", 400);
  const cuerpo = await jsonBody(request, 1_024);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  const estado = cuerpo.valor.estado === "activo" || cuerpo.valor.estado === "suspendido"
    ? cuerpo.valor.estado
    : null;
  if (!estado) return readError(env, "parametros_invalidos", 400);

  try {
    const fila = await filaPlataforma<{ resultado: Cambio }>(
      db,
      sql`select crm_set_tenant_estado(${id}::uuid, ${estado}::text, ${trace}::text) as resultado`,
    );
    if (!fila?.resultado) return readError(env, "cambio_sin_resultado", 503);
    return read(env, { ok: true, tenant: fila.resultado });
  } catch (error) {
    return falloDb(env, error);
  }
}

export async function cambiarEstado(
  env: Env,
  db: Database,
  request: Request,
  trace: string,
  estado: Extract<TenantState, "activo" | "suspendido" | "baja">,
): Promise<Response> {
  const cuerpo = await jsonBody(request);
  if (!cuerpo.ok) return readError(env, cuerpo.error, 400);
  const tenant = texto(cuerpo.valor.tenant_id, 36);
  if (!tenant || !UUID.test(tenant)) return readError(env, "parametros_invalidos", 400);

  try {
    const fila = await filaPlataforma<{ resultado: Cambio }>(
      db,
      sql`select crm_set_tenant_estado(${tenant}::uuid, ${estado}::text, ${trace}::text) as resultado`,
    );
    if (!fila?.resultado) return readError(env, "cambio_sin_resultado", 503);
    return read(env, { ok: true, tenant: fila.resultado });
  } catch (error) {
    return falloDb(env, error);
  }
}

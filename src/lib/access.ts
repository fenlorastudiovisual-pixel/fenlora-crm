// Verificación del JWT que Cloudflare Access añade a cada petición autenticada.
// Sin dependencias: se valida RS256 con WebCrypto contra los certificados públicos del equipo.
// Si CF_ACCESS_TEAM_DOMAIN o CF_ACCESS_AUD no están configurados, se responde "no_configurado":
// el resto del CRM sigue funcionando con el login normal.

type AccessEnv = { CF_ACCESS_TEAM_DOMAIN?: string; CF_ACCESS_AUD?: string };
type Jwk = { kid?: string; kty?: string; n?: string; e?: string; alg?: string };

let cache: { dominio: string; at: number; claves: Jwk[] } | null = null;

export type ResultadoAccess =
  | { ok: true; email: string }
  | { ok: false; motivo: "no_configurado" | "sin_token" | "invalido" };

function decodificarBase64Url(texto: string): Uint8Array {
  const normalizado = texto.replace(/-/g, "+").replace(/_/g, "/");
  const relleno = "=".repeat((4 - (normalizado.length % 4)) % 4);
  const binario = atob(normalizado + relleno);
  return Uint8Array.from(binario, (caracter) => caracter.charCodeAt(0));
}

async function clavesDe(dominio: string): Promise<Jwk[]> {
  if (cache && cache.dominio === dominio && Date.now() - cache.at < 3_600_000) return cache.claves;
  const respuesta = await fetch(`${dominio}/cdn-cgi/access/certs`);
  if (!respuesta.ok) throw new Error("certificados_no_disponibles");
  const cuerpo = (await respuesta.json()) as { keys?: Jwk[] };
  const claves = Array.isArray(cuerpo.keys) ? cuerpo.keys : [];
  cache = { dominio, at: Date.now(), claves };
  return claves;
}

// El token lo inyecta Cloudflare Access; nunca se acepta por el cuerpo ni por query.
export async function correoDeAccess(request: Request, env: AccessEnv): Promise<ResultadoAccess> {
  const dominio = String(env.CF_ACCESS_TEAM_DOMAIN || "").replace(/\/+$/, "");
  const audiencia = String(env.CF_ACCESS_AUD || "");
  if (!dominio || !audiencia) return { ok: false, motivo: "no_configurado" };

  const token = request.headers.get("cf-access-jwt-assertion");
  if (!token) return { ok: false, motivo: "sin_token" };

  try {
    const partes = token.split(".");
    if (partes.length !== 3) return { ok: false, motivo: "invalido" };
    const [cabeceraTexto, cargaTexto, firmaTexto] = partes as [string, string, string];
    const cabecera = JSON.parse(new TextDecoder().decode(decodificarBase64Url(cabeceraTexto))) as {
      alg?: string;
      kid?: string;
    };
    if (cabecera.alg !== "RS256") return { ok: false, motivo: "invalido" };

    const claves = await clavesDe(dominio);
    const jwk = claves.find((clave) => clave.kid === cabecera.kid) ?? claves[0];
    if (!jwk) return { ok: false, motivo: "invalido" };

    const llave = await crypto.subtle.importKey(
      "jwk",
      jwk as JsonWebKey,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const firmaValida = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      llave,
      decodificarBase64Url(firmaTexto),
      new TextEncoder().encode(`${cabeceraTexto}.${cargaTexto}`),
    );
    if (!firmaValida) return { ok: false, motivo: "invalido" };

    const carga = JSON.parse(new TextDecoder().decode(decodificarBase64Url(cargaTexto))) as {
      aud?: string | string[];
      iss?: string;
      exp?: number;
      email?: string;
    };
    const audiencias = Array.isArray(carga.aud) ? carga.aud : [carga.aud];
    if (carga.iss !== dominio && carga.iss !== `${dominio}/`) return { ok: false, motivo: "invalido" };
    if (!audiencias.includes(audiencia)) return { ok: false, motivo: "invalido" };
    if (typeof carga.exp !== "number" || carga.exp * 1000 < Date.now()) return { ok: false, motivo: "invalido" };

    const email = typeof carga.email === "string" ? carga.email.trim().toLowerCase() : "";
    if (!email) return { ok: false, motivo: "invalido" };
    return { ok: true, email };
  } catch {
    return { ok: false, motivo: "invalido" };
  }
}

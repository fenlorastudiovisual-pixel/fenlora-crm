// Contraseñas: PBKDF2-SHA-256 con sal por usuario. Nunca se guarda la contraseña, solo la huella.
// El formato es `pbkdf2$iteraciones$sal$resumen`, todo en base64url salvo las iteraciones.

// Cloudflare Workers rechaza PBKDF2 por encima de 100.000 iteraciones en producción.
// Las huellas nuevas se fijan con ese máximo (scripts/fijar-clave.mjs).
const ITERACIONES = 100_000;
const MAX_ITERACIONES_WORKERS = 100_000;
const LONGITUD_SAL = 16;
const LONGITUD_RESUMEN = 32;

function aBase64Url(bytes: Uint8Array): string {
  let texto = "";
  for (const byte of bytes) texto += String.fromCharCode(byte);
  return btoa(texto).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function deBase64Url(texto: string): Uint8Array {
  const normalizado = texto.replace(/-/g, "+").replace(/_/g, "/");
  const relleno = "=".repeat((4 - (normalizado.length % 4)) % 4);
  const binario = atob(normalizado + relleno);
  return Uint8Array.from(binario, (caracter) => caracter.charCodeAt(0));
}

async function derivar(password: string, sal: Uint8Array, iteraciones: number): Promise<Uint8Array> {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: sal, iterations: iteraciones, hash: "SHA-256" },
    material,
    LONGITUD_RESUMEN * 8,
  );
  return new Uint8Array(bits);
}

export async function huellaPassword(password: string): Promise<string> {
  const sal = crypto.getRandomValues(new Uint8Array(LONGITUD_SAL));
  const resumen = await derivar(password, sal, ITERACIONES);
  return `pbkdf2$${ITERACIONES}$${aBase64Url(sal)}$${aBase64Url(resumen)}`;
}

export async function verificarPassword(password: string, guardado: string | null): Promise<boolean> {
  if (!guardado) return false;
  const partes = guardado.split("$");
  if (partes.length !== 4) return false;
  const [esquema, iteracionesTexto, salTexto, resumenTexto] = partes;
  if (esquema !== "pbkdf2" || !iteracionesTexto || !salTexto || !resumenTexto) return false;
  const iteraciones = Number(iteracionesTexto);
  if (!Number.isInteger(iteraciones) || iteraciones < ITERACIONES || iteraciones > MAX_ITERACIONES_WORKERS) {
    return false;
  }

  try {
    const sal = deBase64Url(salTexto);
    const esperado = deBase64Url(resumenTexto);
    if (sal.length !== LONGITUD_SAL || esperado.length !== LONGITUD_RESUMEN) return false;
    const obtenido = await derivar(password, sal, iteraciones);
    let diferencia = obtenido.length ^ esperado.length;
    for (let i = 0; i < LONGITUD_RESUMEN; i += 1) {
      diferencia |= (obtenido[i] ?? 0) ^ (esperado[i] ?? 0);
    }
    return diferencia === 0;
  } catch {
    return false;
  }
}

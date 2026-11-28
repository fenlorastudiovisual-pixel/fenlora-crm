import type { Env } from "./env";

export const TOLERANCIA_SEGUNDOS = 300;

export type SecretoFirma = { kid: string; valor: string };

// Los secretos nunca se guardan en la base ni en el repo: llegan como `wrangler secret`. El `kid`
// permite tener el actual y el anterior durante 24 h sin cortar entregas ni recepciones.
export function secretosFirma(env: Env): SecretoFirma[] {
  const lista: SecretoFirma[] = [];
  if (env.WEBHOOK_SIGNING_SECRET) lista.push({ kid: "v1", valor: env.WEBHOOK_SIGNING_SECRET });
  if (env.WEBHOOK_SIGNING_SECRET_PREVIOUS) lista.push({ kid: "v0", valor: env.WEBHOOK_SIGNING_SECRET_PREVIOUS });
  return lista;
}

export function secretosEntrantes(env: Env): SecretoFirma[] {
  const lista: SecretoFirma[] = [];
  if (env.WEBHOOK_INBOUND_SECRET) lista.push({ kid: "v1", valor: env.WEBHOOK_INBOUND_SECRET });
  if (env.WEBHOOK_INBOUND_SECRET_PREVIOUS) lista.push({ kid: "v0", valor: env.WEBHOOK_INBOUND_SECRET_PREVIOUS });
  return lista.length ? lista : secretosFirma(env);
}

export async function hmacHex(secreto: string, cuerpo: string): Promise<string> {
  const clave = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secreto),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const firma = await crypto.subtle.sign("HMAC", clave, new TextEncoder().encode(cuerpo));
  return [...new Uint8Array(firma)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Comparación en tiempo constante sobre la longitud máxima: no revela cuántos bytes coincidieron.
export function compararSeguro(a: string, b: string): boolean {
  const codificar = new TextEncoder();
  const aa = codificar.encode(a);
  const bb = codificar.encode(b);
  const diferencia = (aa.length ^ bb.length) >>> 0;
  let acumulado = 0;
  for (let i = 0; i < Math.max(aa.length, bb.length); i += 1) {
    acumulado |= (aa[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diferencia === 0 && acumulado === 0;
}

export function cabeceraFirma(valor: string | null): string | null {
  if (!valor) return null;
  const coincidencia = /^v1=([0-9a-f]{64})$/i.exec(valor.trim());
  return coincidencia?.[1]?.toLowerCase() ?? null;
}

export async function firmar(
  env: Env,
  cuerpo: string,
  timestamp: string,
): Promise<{ firma: string; kid: string } | null> {
  const [actual] = secretosFirma(env);
  if (!actual) return null;
  // El material firmado incluye el timestamp: moverlo invalidate la firma.
  return { firma: await hmacHex(actual.valor, `${timestamp}.${cuerpo}`), kid: actual.kid };
}

export type Verificacion = { ok: true; kid: string } | { ok: false; razon: string };

export async function verificar(options: {
  env: Env;
  cuerpo: string;
  firma: string | null;
  timestamp: string | null;
  kid?: string | null;
  ahoraMs?: number;
  tolerancia?: number;
  entrante?: boolean;
}): Promise<Verificacion> {
  const firma = cabeceraFirma(options.firma);
  if (!firma) return { ok: false, razon: "firma_mal_formada" };
  if (!options.timestamp || !/^\d{10}$/.test(options.timestamp)) {
    return { ok: false, razon: "timestamp_mal_formado" };
  }
  const ahora = Math.floor((options.ahoraMs ?? Date.now()) / 1000);
  if (Math.abs(ahora - Number(options.timestamp)) > (options.tolerancia ?? TOLERANCIA_SEGUNDOS)) {
    return { ok: false, razon: "timestamp_fuera_de_tolerancia" };
  }

  const secretos = options.entrante ? secretosEntrantes(options.env) : secretosFirma(options.env);
  const candidatos = options.kid ? secretos.filter((s) => s.kid === options.kid) : secretos;
  for (const secreto of candidatos) {
    const esperada = await hmacHex(secreto.valor, `${options.timestamp}.${options.cuerpo}`);
    if (compararSeguro(firma, esperada)) return { ok: true, kid: secreto.kid };
  }
  return { ok: false, razon: "firma_invalida" };
}

export function urlValida(valor: unknown): valor is string {
  if (typeof valor !== "string" || valor.length > 2048 || !valor.startsWith("https://")) return false;
  try {
    const url = new URL(valor);
    return url.protocol === "https:" && url.hostname.length > 0;
  } catch {
    return false;
  }
}

import { describe, expect, it } from "vitest";
import { cookieValor, SESSION_COOKIE } from "../src/lib/auth";
import { huellaPassword, verificarPassword } from "../src/lib/passwords";
import { ponerCookieSesion, quitarCookieSesion, SCOPES_SESION, tokenDeSesion } from "../src/lib/sessions";
import { ROUTES } from "../src/index";

describe("login con contraseña", () => {
  it("guarda una huella PBKDF2 y acepta solo la contraseña correcta", async () => {
    const guardado = await huellaPassword("Clave-De-Prueba-2026");
    expect(guardado).toMatch(/^pbkdf2\$\d+\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
    expect(guardado).not.toContain("Clave-De-Prueba-2026");
    expect(await verificarPassword("Clave-De-Prueba-2026", guardado)).toBe(true);
    expect(await verificarPassword("clave-de-prueba-2026", guardado)).toBe(false);
    expect(await verificarPassword("otra", guardado)).toBe(false);
    expect(await verificarPassword("cualquiera", null)).toBe(false);
    expect(await verificarPassword("cualquiera", "no-es-una-huella")).toBe(false);
  });

  it("respeta el techo de PBKDF2 de Cloudflare Workers", async () => {
    const guardado = await huellaPassword("Clave-De-Prueba-2026");
    const iteraciones = Number(guardado.split("$")[1]);
    expect(iteraciones).toBeLessThanOrEqual(100_000);
    const sobreElLimite = guardado.replace(`pbkdf2$${iteraciones}$`, "pbkdf2$210000$");
    expect(await verificarPassword("Clave-De-Prueba-2026", sobreElLimite)).toBe(false);
  });

  it("lee la cookie de sesión sin confundir otras cookies", () => {
    const request = new Request("https://crm.fenloravisual.com/app", {
      headers: { cookie: `otro=1; ${SESSION_COOKIE}=ses_abc123; mas=2` },
    });
    expect(cookieValor(request, SESSION_COOKIE)).toBe("ses_abc123");
    expect(cookieValor(request, "otro")).toBe("1");
    expect(cookieValor(new Request("https://x/"), SESSION_COOKIE)).toBeNull();
  });

  it("la cookie viaja oculta y se borra al salir", () => {
    const request = new Request("https://crm.fenloravisual.com/app");
    const puesta = ponerCookieSesion(new Response("ok"), request, "ses_abc123");
    const cookie = puesta.headers.get("set-cookie") ?? "";
    expect(cookie).toContain(`${SESSION_COOKIE}=ses_abc123`);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).not.toContain("TOKEN_PEPPER");

    const quitada = quitarCookieSesion(new Response("ok"), request);
    expect(quitada.headers.get("set-cookie")).toContain("Max-Age=0");
  });

  it("la sesión se traduce a scopes del tablero, nunca a administración de tenant", () => {
    const token = tokenDeSesion({
      id: "id-sesion",
      tenantId: "tenant-real",
      userId: "usuario-real",
      expiresAt: new Date(),
    });
    expect(token.kind).toBe("user");
    expect(token.tenantId).toBe("tenant-real");
    for (const scope of SCOPES_SESION) expect(token.scopes).toContain(scope);
    expect(token.scopes).not.toContain("tenant:admin");
    expect(token.scopes).toContain("negocios:write");
    expect(token.scopes).toContain("contactos:read");
  });

  it("las tres rutas de acceso existen y no exigen clave Bearer", () => {
    const rutas = ROUTES.filter((r) => ["/api/v1/login", "/api/v1/logout", "/api/v1/sesion"].includes(r.path));
    expect(rutas).toHaveLength(3);
    expect(rutas.every((r) => r.scope === null)).toBe(true);
    expect(rutas.map((r) => `${r.method} ${r.path}`)).toEqual([
      "POST /api/v1/login",
      "POST /api/v1/logout",
      "GET /api/v1/sesion",
    ]);
  });
});

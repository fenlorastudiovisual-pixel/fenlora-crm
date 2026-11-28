import { describe, expect, it } from "vitest";
import { accepts, isReadOnly, bearer, type TokenRecord } from "../src/lib/auth";

const ultraAdmin: TokenRecord = {
  id: "t1",
  name: "Ultra Admin",
  kind: "service",
  scopes: ["health:read", "status:read", "businesses:read", "metrics:read", "usage:read"],
  tenantId: null,
};

describe("alcances de los tokens", () => {
  it("un token de servicio con solo :read pasa de lectura", () => {
    expect(isReadOnly(ultraAdmin.scopes)).toBe(true);
    expect(accepts(ultraAdmin, "status:read")).toBe(true);
    expect(accepts(ultraAdmin, "health:read")).toBe(true);
  });

  it("el token de Ultra Admin no abre ninguna ruta de escritura", () => {
    for (const needed of ["contacto:write", "deal:delete", "tenant:admin", "provision:write", "usage:write"]) {
      expect(accepts(ultraAdmin, needed)).toBe(false);
    }
  });

  it("no existe clientes:read para el panel", () => {
    expect(ultraAdmin.scopes).not.toContain("clientes:read");
    expect(accepts(ultraAdmin, "clientes:read")).toBe(false);
  });

  it("un token de servicio al que se le cuela un scope de escritura queda inhabilitado", () => {
    const corrupto: TokenRecord = { ...ultraAdmin, scopes: [...ultraAdmin.scopes, "deal:write"] };
    expect(accepts(corrupto, "status:read")).toBe(false);
  });

  it("un token de usuario si puede escribir", () => {
    const vendedor: TokenRecord = { id: "t2", name: "duena", kind: "user", scopes: ["deal:write", "contacto:write"], tenantId: null };
    expect(accepts(vendedor, "deal:write")).toBe(true);
    expect(accepts(vendedor, "status:read")).toBe(false);
  });
});

describe("credencial en la peticion", () => {
  it("lee Bearer con mayusculas o minusculas", () => {
    expect(bearer(new Request("https://crm.fenloravisual.com/api/status", { headers: { authorization: "Bearer abc" } }))).toBe("abc");
    expect(bearer(new Request("https://x/y", { headers: { Authorization: "bearer abc" } }))).toBe("abc");
  });

  it("rechaza encabezados mal formados en vez de adivinar", () => {
    expect(bearer(new Request("https://x/y", { headers: { authorization: "token abc" } }))).toBeNull();
    expect(bearer(new Request("https://x/y"))).toBeNull();
    expect(bearer(new Request("https://x/y", { headers: { authorization: "Bearer " } }))).toBeNull();
  });
});

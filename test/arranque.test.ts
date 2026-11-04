import { describe, expect, it } from "vitest";
import { conCredenciales, isPgUrl } from "../scripts/connection-url.mjs";

describe("forma de la cadena de conexion", () => {
  it("rechaza el texto de ejemplo que se copia literal desde la documentacion", () => {
    expect(isPgUrl("<cadena del rol dueño, en tu terminal>")).toBe(false);
    expect(isPgUrl("pega aqui la cadena")).toBe(false);
  });

  it("rechaza vacio, espacios y lo que no es texto", () => {
    expect(isPgUrl("")).toBe(false);
    expect(isPgUrl("   ")).toBe(false);
    expect(isPgUrl(undefined)).toBe(false);
    expect(isPgUrl(null)).toBe(false);
    expect(isPgUrl(123)).toBe(false);
  });

  it("rechaza una cadena sin esquema, aunque sea de Neon", () => {
    expect(isPgUrl("neondb_owner@ep-fake-pooler.us-east-5.aws.neon.tech/neondb")).toBe(false);
    expect(isPgUrl("http://ep-fake-pooler.us-east-5.aws.neon.tech/neondb")).toBe(false);
  });

  it("acepta las dos formas validas, con o sin espacios alrededor", () => {
    expect(isPgUrl("postgresql://neondb_owner@ep-fake-pooler.us-east-5.aws.neon.tech/neondb?sslmode=require")).toBe(true);
    expect(isPgUrl("postgres://crm_app@ep-fake-pooler.us-east-5.aws.neon.tech/neondb?sslmode=require")).toBe(true);
    expect(isPgUrl("  PostgreSQL://crm_app@ep-fake-pooler.us-east-5.aws.neon.tech/neondb  ")).toBe(true);
  });
});

describe("derivar la cadena de un rol desde la del dueno", () => {
  const base = "postgresql://neondb_owner@ep-fake-pooler.us-east-5.aws.neon.tech/neondb?sslmode=require";

  it("cambia usuario y contrasena y conserva endpoint, base y opciones", () => {
    const derivada = conCredenciales(base, "crm_app", "AbCd_-123");
    expect(derivada).toContain("crm_app:AbCd_-123@ep-fake-pooler.us-east-5.aws.neon.tech/neondb");
    expect(derivada).toContain("sslmode=require");
    expect(derivada).not.toContain("neondb_owner");
  });

  it("escapa una contrasena con caracteres que romperian la cadena", () => {
    const derivada = conCredenciales(base, "crm_app", "p@ss w/2");
    expect(derivada).not.toContain("p@ss");
    expect(new URL(derivada).password).toBe("p%40ss%20w%2F2");
  });
});

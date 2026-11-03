import { describe, expect, it } from "vitest";
import { isPgUrl } from "../scripts/connection-url.mjs";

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

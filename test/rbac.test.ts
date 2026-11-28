import { describe, expect, it } from "vitest";
import { ROLES, alcanceDe, esRol, puede } from "../src/lib/rbac";

describe("matriz de permisos", () => {
  it("solo hay cinco roles conocidos", () => {
    expect(ROLES).toEqual(["dueno", "admin", "vendedor", "agente", "lector"]);
    expect(esRol("vendedor")).toBe(true);
    expect(esRol("root")).toBe(false);
  });

  it("dueño puede todo, incluida la tenencia", () => {
    expect(puede("dueno", "tenants", "admin")).toBe(true);
    expect(puede("dueno", "contactos", "delete")).toBe(true);
  });

  it("admin no puede administrar la tenencia: eso es del worker de suscripciones", () => {
    expect(puede("admin", "contactos", "admin")).toBe(true);
    expect(puede("admin", "tenants", "admin")).toBe(false);
  });

  it("vendedor escribe su equipo pero no toca usuarios", () => {
    expect(puede("vendedor", "negocios", "write", "team")).toBe(true);
    expect(puede("vendedor", "negocios", "write", "tenant")).toBe(false);
    expect(puede("vendedor", "users", "read")).toBe(false);
    expect(puede("vendedor", "tickets", "write")).toBe(false);
  });

  it("agente atiende tickets y mensajes, y solo lee negocios", () => {
    expect(puede("agente", "tickets", "write", "team")).toBe(true);
    expect(puede("agente", "mensajes", "write", "team")).toBe(true);
    expect(puede("agente", "negocios", "write")).toBe(false);
    expect(puede("agente", "negocios", "read")).toBe(true);
  });

  it("lector no alcanza datos operativos de usuarios ni tenencia", () => {
    expect(puede("lector", "contactos", "read")).toBe(true);
    expect(puede("lector", "contactos", "write")).toBe(false);
    expect(puede("lector", "users", "read")).toBe(false);
    expect(puede("lector", "tenants", "read")).toBe(false);
  });

  it("el alcance devuelto es el máximo del permiso", () => {
    expect(alcanceDe("dueno", "negocios", "write")).toBe("tenant");
    expect(alcanceDe("agente", "tickets", "write")).toBe("team");
    expect(alcanceDe("lector", "tickets", "write")).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { splitStatements } from "../scripts/sql-split.mjs";

const raiz = resolve(import.meta.dirname, "..");
const leer = (archivo: string) => readFileSync(resolve(raiz, archivo), "utf8");
const sql = leer("migrations/0008_auditoria_encadenada.sql");

describe("Etapa 4 autorizada · auditoría encadenada", () => {
  it("está en migrations y dice explícitamente que aún no está aplicada", () => {
    expect(existsSync(resolve(raiz, "migrations/0008_auditoria_encadenada.sql"))).toBe(true);
    expect(existsSync(resolve(raiz, "propuestas/0008_auditoria_encadenada.sql"))).toBe(false);
    expect(sql).toContain("AUTORIZADA POR EL DUEÑO");
    expect(sql).toContain("PENDIENTE DE APLICAR EN NEON");
  });

  it("se parte en sentencias completas y no contiene borrado ni tarifas", () => {
    const sentencias = splitStatements(sql);
    expect(sentencias.length).toBeGreaterThan(20);
    for (const sentencia of sentencias) expect(sentencia.trim().length).toBeGreaterThan(0);
    expect(sql).not.toMatch(/delete from|truncate table|drop column/i);
    expect(sql).not.toMatch(/\bCOP\b|\bUSD\b|\bINR\b|\bGBP\b|\bEUR\b|precio|tarifa|conversion/i);
  });

  it("encadena audit_log con sha256 nativo, bloqueo por tenant y backfill sin reescritura", () => {
    expect(sql).toContain("alter table audit_log add column if not exists secuencia bigint");
    expect(sql).toContain("alter table audit_log add column if not exists hash_anterior text");
    expect(sql).toContain("alter table audit_log add column if not exists hash_registro text");
    expect(sql).toContain("create trigger audit_log_sellar before insert on audit_log");
    expect(sql).toContain("pg_advisory_xact_lock(hashtext(new.tenant_id::text))");
    expect(sql).toContain("encode(sha256(convert_to(");
    expect(sql).toContain("repeat('0', 64)");
    expect(sql).toContain("do $backfill$");
    expect(sql).not.toMatch(/pgcrypto|create extension|md5\(/i);
  });

  it("el verificador informa de la grieta sin modificar filas", () => {
    expect(sql).toContain("create or replace function crm_verificar_cadena_auditoria(p_tenant_id uuid)");
    for (const clave of ["'ok'", "'registros'", "'ultima_secuencia'", "'error'"]) {
      expect(sql).toContain(clave);
    }
    expect(sql).toContain("v_error := 'secuencia'");
    expect(sql).toContain("v_error := 'hash_anterior'");
    expect(sql).toContain("v_error := 'hash_registro'");
  });

  it("field_audit es una convención sobre audit_log, no una tabla paralela", () => {
    expect(sql).toContain("'campo.actualizado'");
    expect(sql).toContain("jsonb_build_object('campo'");
    expect(sql).toContain("'anterior', p_anterior, 'nuevo', p_nuevo");
    expect(sql).not.toMatch(/create table if not exists field_audit/i);
  });

  it("las tablas nuevas llevan tenant_id, RLS en cuatro operaciones y GRANTs del Worker", () => {
    for (const tabla of ["legal_hold", "retencion_politicas"]) {
      expect(sql).toContain(`create table if not exists ${tabla} (`);
      expect(sql).toMatch(new RegExp(`create table if not exists ${tabla} \\([^;]*tenant_id`, "s"));
      expect(sql).toContain(`'${tabla}'`);
    }
    for (const operacion of ["select", "insert", "update", "delete"]) {
      expect(sql).toContain(`for ${operacion}`);
    }
    expect(sql).toContain("grant select, insert, update on legal_hold, retencion_politicas to crm_app");
    expect(sql).toContain("revoke delete, truncate on legal_hold, retencion_politicas from crm_app");
  });

  it("la retención no fija días ni ejecuta purga automática", () => {
    expect(sql).toMatch(/dias\s+integer\s+check\s*\(dias is null or dias > 0\)/);
    expect(sql).not.toMatch(/dias integer not null default \d+/i);
    expect(sql).toContain("'sin_decision'");
    expect(sql).toContain("'accion', 'solo_informe_no_borrado'");
    expect(sql).not.toMatch(/delete from retencion_politicas|delete from legal_hold/i);
  });

  it("ninguna función crm_ queda ejecutable por PUBLIC", () => {
    const funciones = [...sql.matchAll(/create or replace function (crm_\w+)\(/g)].map((m) => m[1]);
    expect(funciones.length).toBeGreaterThanOrEqual(8);
    for (const nombre of funciones) {
      expect(sql).toContain(`revoke all on function ${nombre}(`);
      expect(sql).toContain(nombre);
    }
    for (const nombre of funciones.filter((n) => n !== "crm_hash_audit_registro")) {
      expect(sql).toMatch(new RegExp(`create or replace function ${nombre}\\([^$]*?security definer`, "s"));
    }
    expect(sql).toContain("grant execute on function");
  });
});

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { splitStatements } from "../scripts/sql-split.mjs";

const leer = (archivo: string) =>
  readFileSync(resolve(import.meta.dirname, "..", archivo), "utf8");

describe("separador de sentencias", () => {
  it("no parte dentro de un bloque dollar-quoted", () => {
    const sql = "do $$ begin raise notice 'hola'; end $$;\ncreate table t (id int);";
    const out = splitStatements(sql);
    expect(out.length).toBe(2);
    expect(out[0]).toContain("raise notice 'hola'; end");
  });

  it("no parte dentro de una cadena con punto y coma", () => {
    const out = splitStatements("insert into t values ('a;b');select 1;");
    expect(out).toEqual(["insert into t values ('a;b')", "select 1"]);
  });

  it("ignora los punto y coma de los comentarios", () => {
    const out = splitStatements("-- esto; no cuenta;\nselect 1;");
    expect(out).toEqual(["select 1"]);
  });

  it("respeta comillas dobles escapadas", () => {
    const out = splitStatements('select "tabla;rar";select 2;');
    expect(out).toEqual(['select "tabla;rar"', "select 2"]);
  });

  it("la migracion de la etapa 0 queda en sentencias completas", () => {
    const sentencias = splitStatements(leer("migrations/0000_foundations.sql"));
    expect(sentencias.length).toBeGreaterThan(8);
    expect(sentencias.filter((s) => s.startsWith("do $$")).length).toBe(1);
    expect(sentencias.filter((s) => /create table if not exists/.test(s)).length).toBe(3);
    expect(sentencias.filter((s) => /create policy/.test(s)).length).toBe(3);
    expect(sentencias.some((s) => /enable row level security/.test(s))).toBe(true);
    const bloque = sentencias.find((s) => s.startsWith("do $$"));
    expect(bloque).toContain("grant usage on schema public to crm_app;");
    expect(bloque).toContain("revoke insert, update, delete, truncate on api_tokens from crm_app;");
    for (const s of sentencias) expect(s.trim().length).toBeGreaterThan(0);
  });
});

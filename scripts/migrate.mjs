import { neon } from "@neondatabase/serverless";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { splitStatements } from "./sql-split.mjs";

const url = process.env.DATABASE_ADMIN_URL;
if (!url) {
  console.error("Falta DATABASE_ADMIN_URL. Lo usa solo este script; el Worker nunca lo recibe.");
  process.exit(1);
}

const dir = resolve(import.meta.dirname, "../migrations");
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const sql = neon(url);

let applied = [];
try {
  applied = await sql.query("select id from crm_migrations");
} catch {
  console.log("crm_migrations no existe todavia: se crea con la primera migracion.");
}
const done = new Set(applied.map((r) => r.id));

let ejecutadas = 0;
for (const file of files) {
  const id = file.replace(/\.sql$/, "");
  if (done.has(id)) {
    console.log(`ok       ${id} (ya aplicada)`);
    continue;
  }
  const statements = splitStatements(readFileSync(resolve(dir, file), "utf8"));
  await sql.transaction([
    ...statements.map((s) => sql.query(s)),
    sql.query("insert into crm_migrations (id) values ($1) on conflict do nothing", [id]),
  ]);
  console.log(`aplicada ${id} · ${statements.length} sentencias en una transaccion`);
  ejecutadas += 1;
}

console.log(`${files.length} archivos leidos, ${ejecutadas} aplicadas en esta corrida.`);

import { neon } from "@neondatabase/serverless";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

const url = process.env.DATABASE_ADMIN_URL;
if (!url) {
  console.error("Falta DATABASE_ADMIN_URL. Lo usa solo este script; el Worker nunca lo recibe.");
  process.exit(1);
}

const dir = resolve(import.meta.dirname, "../migrations");
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const query = neon(url);

const done = new Set((await query("select id from crm_migrations")).map((r) => r.id));

for (const file of files) {
  const id = file.replace(/\.sql$/, "");
  if (done.has(id)) {
    console.log(`ok      ${id} (ya aplicada)`);
    continue;
  }
  const text = readFileSync(resolve(dir, file), "utf8");
  await query(`${text}\ninsert into crm_migrations (id) values ('${id}') on conflict do nothing;`);
  console.log(`aplicada ${id}`);
}

console.log(`${files.length} archivos, ${done.size} ya estaban aplicadas.`);

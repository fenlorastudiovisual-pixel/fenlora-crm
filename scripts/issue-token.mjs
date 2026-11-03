import { neon } from "@neondatabase/serverless";
import { createHash, randomBytes } from "node:crypto";
import { requirePgUrl } from "./connection-url.mjs";

const READ_SCOPE = /^[a-z0-9][a-z0-9-]*:read$/;

function parse(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i];
    if (!key?.startsWith("--")) continue;
    out[key.slice(2)] = argv[i + 1];
  }
  return out;
}

const args = parse(process.argv.slice(2));
const url = requirePgUrl(process.env.DATABASE_ADMIN_URL, "DATABASE_ADMIN_URL");
const pepper = process.env.TOKEN_PEPPER;
if (!pepper) {
  console.error("Falta TOKEN_PEPPER (se pasa como variable de entorno al comando, nunca en el repo).");
  process.exit(1);
}

const db = neon(url);

if (args.revoke) {
  const res = await db`update api_tokens set revoked_at = now()
                       where name = ${args.revoke} and revoked_at is null
                       returning name, kind`;
  console.log(res.length ? `Revocadas ${res.length} credenciales de "${res[0].name}".` : `No habia activas para "${args.revoke}".`);
  process.exit(0);
}

const name = args.name;
const kind = args.kind ?? "service";
const scopes = (args.scopes ?? "").split(",").map((s) => s.trim()).filter(Boolean);

if (!name || scopes.length === 0) {
  console.error("Uso: --name \"Ultra Admin\" --kind service --scopes health:read,status:read");
  process.exit(1);
}
if (!["service", "user"].includes(kind)) {
  console.error(`kind invalido: ${kind}`);
  process.exit(1);
}
if (kind === "service" && !scopes.every((s) => READ_SCOPE.test(s))) {
  console.error(`Un token de servicio no puede llevar scopes de escritura: ${scopes.filter((s) => !READ_SCOPE.test(s)).join(", ")}`);
  process.exit(1);
}

const raw = `crm_${randomBytes(24).toString("base64url")}`;
const hash = createHash("sha256").update(`${pepper}:${raw}`).digest("hex");

await db`insert into api_tokens (name, kind, scopes, token_hash)
         values (${name}, ${kind}, ${JSON.stringify(scopes)}::jsonb, ${hash})`;

console.log("CREACION · La clave sale una sola vez y no se recupera. Pegarla en el gestor de");
console.log("secretos de Ultra Admin, nunca en un contrato ni en este chat.");
console.log(`  nombre : ${name}`);
console.log(`  tipo   : ${kind}`);
console.log(`  scopes : ${scopes.join(", ")}`);
console.log(`  clave  : ${raw}`);
console.log(`  revoke : node scripts/issue-token.mjs --revoke "${name}"`);

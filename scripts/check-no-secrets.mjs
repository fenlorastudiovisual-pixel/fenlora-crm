import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve, relative } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const SKIP = new Set(["node_modules", ".git", ".wrangler", "dist"]);
const ALLOW = /(\.dev\.vars\.example|check-no-secrets\.mjs)$/;

const CODE = /^(src|scripts)\//;
const CONFIG = /^(wrangler\.toml|\.dev\.vars)$/;

const RULES = [
  { name: "cadena de conexion con usuario y contrasena", re: /postgres(ql)?:\/\/[^\s:@/]+:[^\s@]+@/i, scope: () => true },
  { name: "llave maestra de admin", re: /x-admin-key/i, scope: (rel) => CODE.test(rel) },
  { name: "secret de Cloudflare en claro", re: /cf[at]_[A-Za-z0-9]{20,}/, scope: () => true },
  { name: "token de GitHub", re: /gh[pousr]_[A-Za-z0-9]{20,}/, scope: () => true },
  { name: "token de Resend", re: /re_[A-Za-z0-9]{20,}/, scope: () => true },
  { name: "llave privada", re: /BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY/, scope: () => true },
  { name: "secreto dentro de [vars] de wrangler", re: /^\s*(DATABASE_URL|TOKEN_PEPPER|RESEND_API_KEY|WOMPI)\w*\s*=/, scope: (rel) => CONFIG.test(rel) },
];

function walk(dir, out) {
  for (const entry of readdirSync(dir)) {
    if (SKIP.has(entry)) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const hits = [];
for (const file of walk(ROOT, [])) {
  const rel = relative(ROOT, file).replaceAll("\\", "/");
  if (ALLOW.test(rel)) continue;
  const text = readFileSync(file, "utf8");
  for (const rule of RULES) {
    if (!rule.scope(rel)) continue;
    text.split("\n").forEach((line, i) => {
      if (rule.re.test(line)) hits.push(`${rel}:${i + 1} · ${rule.name}`);
    });
  }
}

if (hits.length) {
  console.error(`Secretos o llaves maestras en el repo:\n${hits.join("\n")}`);
  process.exit(1);
}
console.log("check-no-secrets en verde: ni cadenas de conexion, ni llave maestra, ni tokens.");

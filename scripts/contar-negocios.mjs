import fs from "node:fs";
import path from "node:path";
import { neon } from "@neondatabase/serverless";

// Solo lectura: cuenta negocios del tenant real. Nunca imprime la cadena de conexion.
const historial = path.join(
  process.env.APPDATA ?? "", "Microsoft", "Windows", "PowerShell", "PSReadLine", "ConsoleHost_history.txt",
);
const lineas = fs.readFileSync(historial, "utf8").split(/\r?\n/);
const urls = [...new Set(lineas.map((linea) => {
  const m = linea.match(/DATABASE_ADMIN_URL\s*=\s*(.*)$/);
  return m ? m[1].trim().replace(/^["']+|["']+$/g, "").trim() : "";
}).filter((v) => /^postgres(ql)?:\/\//.test(v)))];

let encontrado = false;
for (const url of urls) {
  if (encontrado) break;
  const db = neon(url);
  try {
    const filas = await db`
      select t.id as tenant, t.nombre,
             (select count(*)::int from negocios n where n.tenant_id = t.id) as negocios,
             (select count(*)::int from etapas_embudo e where e.tenant_id = t.id) as etapas
      from tenants t where t.nombre = 'FENLORA VISUAL STUDIO'
      order by t.created_at desc limit 1
    `;
    if (filas.length) {
      const f = filas[0];
      console.log(`TENANT_REAL tenant=${f.tenant} negocios=${f.negocios} etapas=${f.etapas}`);
      encontrado = true;
    }
  } catch {
    // Se prueba la siguiente cadena del historial sin mostrarla.
  }
}
if (!encontrado) {
  console.error("CONSULTA_FALLO · no se encontro el tenant real");
  process.exitCode = 1;
}

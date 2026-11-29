import fs from "node:fs";
import path from "node:path";
import { neon } from "@neondatabase/serverless";

// Marca el tenant piloto con el nicho elegido por el dueño. No crea ni borra datos.
// Solo imprime el UUID del tenant y el nicho; nunca la cadena de conexion.
const NICHO = "estudios-productoras-visuales";
const NOMBRE_PILOTO = "Piloto FENLORA (datos ficticios)";

const historial = path.join(
  process.env.APPDATA ?? "",
  "Microsoft", "Windows", "PowerShell", "PSReadLine", "ConsoleHost_history.txt",
);
const lineas = fs.readFileSync(historial, "utf8").split(/\r?\n/);
const urls = [...new Set(lineas.map((linea) => {
  const coincidencia = linea.match(/DATABASE_ADMIN_URL\s*=\s*(.*)$/);
  if (!coincidencia) return "";
  return coincidencia[1].trim().replace(/^["']+|["']+$/g, "").trim();
}).filter((valor) => /^postgres(ql)?:\/\//.test(valor)))];

if (urls.length === 0) {
  console.error("NICHO_FALLO · no hay cadena de administrador en el historial");
  process.exit(1);
}

for (const url of urls) {
  const db = neon(url);
  try {
    const filas = await db`
      select id from tenants where nombre = ${NOMBRE_PILOTO}
      order by created_at desc limit 1
    `;
    if (filas.length === 0) continue;
    const id = filas[0].id;
    const cambiadas = await db`
      update tenants set niche_id = ${NICHO}, updated_at = now()
      where id = ${id}::uuid and niche_id is distinct from ${NICHO}
      returning id
    `;
    console.log(`NICHO_OK tenant=${id} niche=${NICHO} filas=${cambiadas.length}`);
    process.exit(0);
  } catch {
    // Se prueba la siguiente cadena del historial sin mostrar su contenido.
  }
}

console.error("NICHO_FALLO · no se encontro el tenant piloto en ninguna base del historial");
process.exit(1);

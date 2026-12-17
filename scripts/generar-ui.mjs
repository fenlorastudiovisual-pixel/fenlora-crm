import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

// El HTML es la única fuente de la interfaz. Este script lo convierte en módulos TS con el texto
// escapado para que el Worker lo sirva sin bindings de assets y Vitest pueda importarlo sin plugins.
const raiz = resolve(import.meta.dirname, "..");

function generar(origen, destino, nombre) {
  const html = readFileSync(resolve(raiz, origen), "utf8");
  writeFileSync(
    resolve(raiz, destino),
    `// Generado por scripts/generar-ui.mjs a partir de ${origen}. No editar a mano.\n` +
      `export const ${nombre} = ${JSON.stringify(html)};\n`,
  );
  console.log(`ui generada: ${html.length} caracteres -> ${destino}`);
}

generar("src/ui/kanban.html", "src/ui/pagina.generada.ts", "paginaKanban");
generar("src/ui/acceso.html", "src/ui/acceso.generada.ts", "paginaAcceso");
generar("src/ui/primer-acceso.html", "src/ui/primer-acceso.generada.ts", "paginaPrimerAcceso");

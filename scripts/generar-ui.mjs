import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

// El HTML es la única fuente de la interfaz. Este script lo convierte en un módulo TS con el texto
// escapado para que el Worker lo sirva sin bindings de assets y Vitest pueda importarlo sin plugins.
const raiz = resolve(import.meta.dirname, "..");
const origen = resolve(raiz, "src/ui/kanban.html");
const destino = resolve(raiz, "src/ui/pagina.generada.ts");
const html = readFileSync(origen, "utf8");

writeFileSync(
  destino,
  "// Generado por scripts/generar-ui.mjs a partir de src/ui/kanban.html. No editar a mano.\n" +
    `export const paginaKanban = ${JSON.stringify(html)};\n`,
);
console.log(`ui generada: ${html.length} caracteres -> ${destino}`);

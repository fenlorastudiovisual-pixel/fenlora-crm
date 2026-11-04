// El driver de Neon pone los campos del error de Postgres fuera del Error estandar, asi que Node
// imprime el objeto completo: quince lineas de "undefined" y ningun dato. Los scripts fallan con
// await en la raiz, y eso llega como excepcion no capturada o promesa rechazada segun el punto.
function unaLinea(nombre, error) {
  const partes = [];
  if (error?.code) partes.push(`codigo ${error.code}`);
  partes.push(error?.message ?? String(error));
  if (error?.detail) partes.push(`detalle: ${error.detail}`);
  if (error?.hint) partes.push(`pista: ${error.hint}`);
  if (error?.where) partes.push(`donde: ${String(error.where).split("\n")[0]}`);
  console.error(`\n${nombre} fallo | ${partes.join(" | ")}`);
  process.exitCode = 1;
}

export function reportarFracaso(nombre) {
  process.on("unhandledRejection", (error) => unaLinea(nombre, error));
  process.on("uncaughtException", (error) => unaLinea(nombre, error));
}

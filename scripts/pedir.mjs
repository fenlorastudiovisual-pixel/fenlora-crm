import { conCredenciales, isPgUrl, requirePgUrl, ROL_APP } from "./connection-url.mjs";

const CTRL_C = 3;
const ESC = 27;

// Se escribe oculto porque lo que se pega lleva la contrasena del rol.
export function pedirOculto(texto) {
  return new Promise((resolver, rechazar) => {
    const stdin = process.stdin;
    if (!stdin.isTTY) {
      rechazar(new Error("Esta terminal no permite preguntar"));
      return;
    }
    let valor = "";
    const apagar = () => {
      stdin.setRawMode(false);
      stdin.removeListener("data", alDato);
      stdin.pause();
    };
    const alDato = (chunk) => {
      if (chunk[0] === ESC) return;
      for (const codigo of chunk) {
        if (codigo === 13 || codigo === 10) {
          apagar();
          process.stdout.write("\n");
          resolver(valor.trim());
          return;
        }
        if (codigo === CTRL_C) {
          apagar();
          process.stdout.write("\n");
          rechazar(new Error("cancelado"));
          return;
        }
        if (codigo === 8 || codigo === 127) {
          valor = valor.slice(0, -1);
          continue;
        }
        if (codigo < 32) continue;
        valor += String.fromCharCode(codigo);
      }
    };
    process.stdout.write(texto);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", alDato);
  });
}

const MAX_INTENTOS = 3;

async function preguntar(texto) {
  try {
    return await pedirOculto(texto);
  } catch (error) {
    console.error(`${error.message}: pasa el valor por variable de entorno.`);
    process.exit(1);
  }
}

export async function pedirUrl(texto) {
  for (let intento = 1; intento <= MAX_INTENTOS; intento++) {
    const valor = await preguntar(texto);
    if (isPgUrl(valor)) return valor;
    console.error(
      "Eso no es una cadena de conexion: debe empezar por el esquema postgres y traer usuario y contrasena antes de la @. " +
        "Copiala entera del boton Connect de Neon, sin comillas sueltas ni saltos de linea.",
    );
  }
  console.error(`${MAX_INTENTOS} intentos sin una cadena valida: se para aqui sin abrir el driver.`);
  process.exit(1);
}

// En CI los valores llegan por secretos del repo y no se pregunta; la pregunta es solo para la
// terminal del dueno, donde nadie quiere reconstruir cadenas a mano.
export async function urlAdmin(varName = "DATABASE_ADMIN_URL") {
  const valor = process.env[varName];
  if (valor) {
    console.log(`${varName}: ya estaba puesta en esta terminal, no se pregunta.`);
    return requirePgUrl(valor, varName);
  }
  return pedirUrl("Pega la cadena del dueno de Neon (se escribe oculta): ");
}

// La cadena del rol del Worker no la genera Neon (el rol nacio por SQL), asi que se deriva de la del
// dueno: mismo endpoint y misma base, cambiando solo usuario y contrasena.
export async function urlAppOEnv(varName = "DATABASE_URL_APP", urlDueno) {
  const valor = process.env[varName];
  if (valor) {
    console.log(`${varName}: ya estaba puesta en esta terminal, no se pregunta.`);
    return requirePgUrl(valor, varName);
  }
  const contrasena = await preguntar(`Contrasena del rol ${ROL_APP} (la que salio al crearlo): `);
  if (!contrasena) {
    console.error(`Falta la contrasena de ${ROL_APP}: sin ella no hay nada que comprobar.`);
    process.exit(1);
  }
  return conCredenciales(urlDueno, ROL_APP, contrasena);
}

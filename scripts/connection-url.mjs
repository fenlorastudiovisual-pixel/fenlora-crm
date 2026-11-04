const PG_URL = /^postgres(ql)?:\/\//i;

export const ROL_APP = "crm_app";

export function conCredenciales(url, rol, contrasena) {
  const u = new URL(url.trim());
  u.username = rol;
  u.password = contrasena;
  return u.toString();
}

export function isPgUrl(value) {
  return typeof value === "string" && PG_URL.test(value.trim());
}

// No se imprime el valor recibido: una cadena real de Neon lleva la contrasena del rol.
export function requirePgUrl(value, varName) {
  if (!value) {
    console.error(`Falta ${varName}. Se pasa como variable de entorno en el mismo comando, no en el repo.`);
    process.exit(1);
  }
  if (!isPgUrl(value)) {
    console.error(
      `${varName} no es una cadena de conexion: debe empezar por postgresql:// o postgres://. ` +
        `Lo que hay ahi parece texto de ejemplo o un pegado roto (comillas, salto de linea). ` +
        `Copiala de Neon > Connection info, entera, dentro de comillas simples en PowerShell.`,
    );
    process.exit(1);
  }
  return value.trim();
}

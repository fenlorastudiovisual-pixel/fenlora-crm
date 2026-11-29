// Comprobación pública posterior al deploy. No usa credenciales ni imprime secretos.
const API = "https://crm.fenloravisual.com";

const healthRes = await fetch(`${API}/api/health`);
const health = await healthRes.json();
console.log(
  `HEALTH status=${healthRes.status} ok=${health.ok} version=${health.version} estado=${health.status}`,
);

const appRes = await fetch(`${API}/app`);
const html = await appRes.text();
const comprobaciones = {
  acceso: html.includes("Entra con tu correo y contraseña"),
  correo: html.includes('id="email"'),
  contrasena: html.includes('id="password"'),
  sinCampoToken: !html.includes('id="token"'),
  sinBearer: !html.includes("Bearer"),
  sinClaveGuardada: !html.includes("fenlora_token") && !html.includes("localStorage"),
  ojito: html.includes('id="verContra"') && html.includes('aria-pressed="false"'),
  ojitoFunciona: html.includes('password.type = mostrar ? "text" : "password"'),
};
console.log(
  `APP status=${appRes.status} cache=${appRes.headers.get("cache-control")} ` +
    Object.entries(comprobaciones).map(([k, v]) => `${k}=${v}`).join(" "),
);

const sesion = await fetch(`${API}/api/v1/sesion`);
const cuerpoSesion = await sesion.json();
console.log(`SESION status=${sesion.status} error=${cuerpoSesion.error ?? "ninguno"}`);

const login = await fetch(`${API}/api/v1/login`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email: "", password: "" }),
});
const cuerpoLogin = await login.json();
console.log(`LOGIN_INVALIDO status=${login.status} error=${cuerpoLogin.error ?? "ninguno"}`);

const correcto =
  healthRes.status === 200 && health.ok === true && health.version === "0.8.1-ui" &&
  appRes.status === 200 && appRes.headers.get("cache-control") === "no-store" &&
  Object.values(comprobaciones).every(Boolean) &&
  sesion.status === 401 && cuerpoSesion.error === "sesion_invalida" &&
  login.status === 401 && cuerpoLogin.error === "credenciales_invalidas";

if (!correcto) {
  console.error("VERIFICACION_PRODUCCION_FALLO");
  process.exit(1);
}
console.log(
  "VERIFICACION_PRODUCCION_OK · 0.8.1-ui sirve acceso con correo y contraseña, ojito para verla; sin token visible.",
);

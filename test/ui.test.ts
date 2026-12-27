import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const leer = (archivo: string) => readFileSync(resolve(import.meta.dirname, "..", archivo), "utf8");
const html = leer("src/ui/kanban.html");
const generado = leer("src/ui/pagina.generada.ts");
const acceso = leer("src/ui/acceso.html");
const accesoGenerado = leer("src/ui/acceso.generada.ts");
const primerAcceso = leer("src/ui/primer-acceso.html");
const primerAccesoGenerado = leer("src/ui/primer-acceso.generada.ts");
const panelTenant = leer("src/ui/panel-tenant.html");
const panelTenantGenerado = leer("src/ui/panel-tenant.generada.ts");
const panelAdmin = leer("src/ui/panel-admin.html");
const panelAdminGenerado = leer("src/ui/panel-admin.generada.ts");
const indice = leer("src/index.ts");

describe("interfaz visible del tablero", () => {
  it("es un único archivo autocontenido, sin CDN ni dependencias externas", () => {
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("<style>");
    expect(html).toContain("<script>");
    expect(html).not.toMatch(/https?:\/\/(?!crm\.fenloravisual\.com)/i);
    expect(html).not.toMatch(/<link\s+(?!rel="icon")|<img\b|@import/i);
    expect(html).toContain('<link rel="icon" href="data:,">');
  });

  it("no contiene secretos ni pide claves: entra con correo y contraseña", () => {
    expect(html).not.toMatch(/postgres(?:ql)?:\/\//i);
    expect(html).not.toMatch(/DATABASE_ADMIN_URL|TOKEN_PEPPER|x-admin-key/i);
    expect(html).not.toMatch(/id="token"|id="borrarToken"|Bearer|localStorage|sessionStorage/i);
    expect(html).toContain('credentials: "same-origin"');
    expect(html).toContain('api("/api/v1/sesion")');
    expect(html).toContain('"/api/v1/logout"');
    expect(acceso).toContain('id="email"');
    expect(acceso).toContain('id="password"');
    expect(acceso).toContain('fetch("/api/v1/login"');
    expect(acceso).not.toMatch(/token|clave de acceso/i);
    expect(acceso).toContain('id="negocios"');
    expect(acceso).toContain("negocio_requerido");
    expect(acceso).toContain('href="/primer-acceso"');
    expect(primerAcceso).toContain('id="password"');
    expect(primerAcceso).toContain('id="verPassword"');
    expect(primerAcceso).toContain('id="verRepetir"');
    expect(primerAcceso).toContain('id="coinciden"');
    expect(primerAcceso).toContain("Las contraseñas coinciden.");
    expect(primerAcceso).toContain("Las contraseñas no coinciden.");
    expect(primerAcceso).toContain('fetch("/api/v1/primer-acceso"');
    expect(primerAcceso).toContain("credentials: \"same-origin\"");
    expect(primerAccesoGenerado).toContain(JSON.stringify(primerAcceso));
  });

  it("permite ver y ocultar la contraseña con un ojito accesible", () => {
    expect(acceso).toContain('id="verContra"');
    expect(acceso).toContain('class="ojito" type="button"');
    expect(acceso).toContain('aria-label="Mostrar contraseña"');
    expect(acceso).toContain('aria-pressed="false"');
    expect(acceso).toContain('aria-controls="password"');
    expect(acceso).toContain('verContra.addEventListener("click"');
    expect(acceso).toContain('password.type = mostrar ? "text" : "password"');
    expect(acceso).toContain('verContra.setAttribute("aria-pressed", String(mostrar))');
    expect(acceso).toContain('$("icono-ver").hidden = mostrar;');
    expect(acceso).toContain('$("icono-ocultar").hidden = !mostrar;');
    expect(acceso).toMatch(/<svg[^>]*aria-hidden="true"/);
    expect(acceso).not.toMatch(/https?:\/\/(?!crm\.fenloravisual\.com)/i);
    expect(accesoGenerado).toContain(JSON.stringify(acceso));
  });

  it("habla solo con los endpoints verificados de la API", () => {
    for (const ruta of [
      "/api/v1/embudos",
      "/api/v1/negocios?",
      '/api/v1/negocios/${encodeURIComponent(id)}/etapa',
      '/api/v1/negocios/${encodeURIComponent(id)}/ganar',
      '/api/v1/negocios/${encodeURIComponent(id)}/perder',
      '/api/v1/negocios/${encodeURIComponent(id)}/reabrir',
    ]) expect(html).toContain(ruta);
    expect(html).toContain('metodo: "PATCH", cuerpo: { etapa_id: e.target.value }');
    expect(html).toContain("valor_cents: Number(datos.valor_cents)");
    expect(html).toContain("motivo: datos.motivo");
    expect(html).toContain('await api("/api/v1/negocios", {');
    expect(html).toContain('metodo: "POST"');
    expect(html).toContain("valor_cents: Math.round(pesos * 100)");
    expect(html).toContain('api("/api/v1/contactos?limite=100").catch(() => null)');
    expect(html).toContain('await api("/api/v1/contactos", {');
  });

  it("no inventa cifras: el ponderado viene de la API", () => {
    expect(html).toContain("valor_ponderado_cents");
    expect(html).toContain("(valor × probabilidad de la etapa + 50) / 100");
    expect(html).toContain("No se convierten monedas ni se inventan tarifas.");
    expect(html).toContain("return `${formato} ${codigo}`;");
  });

  it("los HTML generados coinciden con su fuente y /app elige según la sesión", () => {
    expect(generado).toContain("Generado por scripts/generar-ui.mjs");
    expect(generado).toContain(JSON.stringify(html));
    expect(accesoGenerado).toContain(JSON.stringify(acceso));
    expect(indice).toContain('import { paginaTenant } from "./ui/panel-tenant.generada"');
    expect(indice).toContain('import { paginaAdmin } from "./ui/panel-admin.generada"');
    expect(indice).toContain('import { paginaAcceso } from "./ui/acceso.generada"');
    expect(indice).toContain("sesion ? paginaTenant : paginaAcceso");
    expect(indice).toContain('url.pathname === "/admin" || url.pathname === "/admin/"');
    expect(panelTenantGenerado).toContain(JSON.stringify(panelTenant));
    expect(panelAdminGenerado).toContain(JSON.stringify(panelAdmin));
    expect(panelTenant).toContain("Centro de Comando");
    expect(panelTenant).toContain("Customer 360");
    expect(panelTenant).toContain("cdn.tailwindcss.com");
    expect(panelTenant).toContain("async function cargarDatosReales()");
    expect(panelTenant).toContain("apiReal('/api/v1/embudos')");
    expect(panelTenant).toContain("`/api/v1/negocios/${encodeURIComponent(d.id)}/etapa`");
    expect(panelTenant).toContain('id="kpiConversion"');
    expect(panelTenant).toContain("actualizarGraficaReal");
    expect(panelTenant).toContain("async function cargarCampanasMetaReales()");
    expect(panelTenant).toContain("apiReal('/api/v1/mensajeria/plantillas?limite=100')");
    expect(panelTenant).toContain('id="tplNombre"');
    expect(panelTenant).toContain('id="metaCampaignName"');
    expect(panelTenant).toContain("El envio real aun no esta habilitado (Fase 3)");
    expect(panelTenant).toContain("async function cargarClientes360");
    expect(panelTenant).toContain("mensajeria/consentimientos?contacto_id=");
    expect(panelTenant).toContain("Ventas asociadas");
    expect(panelTenant).toContain("oninput=\"buscarClientes360(this.value)\"");
    expect(panelAdmin).toContain("Resumen Global");
    expect(panelAdmin).toContain("FinOps IA");
    expect(panelAdmin).toContain("async function cargarTenantsReales()");
    expect(panelAdmin).toContain("apiAdmin('/api/v1/tenants')");
    expect(panelAdmin).toContain('id="tmEmail"');
    expect(panelAdmin).toContain("cliente_crea_password: true");
    expect(panelAdmin).toContain('id="kpiPersonas"');
    expect(panelAdmin).not.toContain("gemini.google.com");
    expect(indice).toContain('url.pathname === "/app" || url.pathname === "/app/"');
    expect(indice).toContain('"content-type": "text/html; charset=utf-8"');
    expect(indice).toContain('request.method === "GET"');
  });

  it("escapa lo que viene de la API antes de pintarlo", () => {
    expect(html).toContain('const esc = (valor) =>');
    expect(html).toContain('esc(n.titulo)');
    expect(html).toContain('esc(etapa.nombre)');
    expect(html).toContain('esc(o.etiqueta)');
  });

  it("permite crear negocios desde la interfaz con etapa, valor y moneda del país", () => {
    expect(html).toContain('id="nuevo"');
    expect(html).toContain("+ Nueva venta");
    expect(html).toContain('$("nuevo").addEventListener("click", () => void crear())');
    expect(html).toContain('c.tipo === "select"');
    expect(html).toContain("Paso inicial");
    expect(html).toContain("Valor (opcional)");
    expect(html).toContain('nombre: "valor", etiqueta: "Valor (opcional)", valor: ""');
    expect(html).toContain("pesos === null ? {} : { valor_cents: Math.round(pesos * 100) }");
    expect(html).toContain("const miles = (valor) =>");
    expect(html).toContain('data-miles="1"');
    expect(html).toContain('replace(/\\./g, "")');
    expect(html).toContain("Moneda");
    expect(html).toContain("moneda: datos.moneda");
    expect(html).toContain("embudo_id: estado.embudoId, etapa_id: datos.etapa");
    expect(html).toContain('{ valor: "", etiqueta: "Elige paso" }');
    expect(html).toContain('c.requerido ? " required" : ""');
    expect(html).toContain('aviso("Venta creada.", "ok")');
    expect(html).toContain('aviso("Persona creada.", "ok")');
    expect(html).toContain('{ valor: "", etiqueta: "Elige moneda" }');
    expect(html).toContain("Nueva persona…");
    expect(html).toContain('visibleSi: { campo: "persona", valores: ["__nueva__"] }');
    expect(html).toContain('data-depende="${c.visibleSi.campo}"');
    expect(html).toContain("persona-elegida");
    expect(html).toContain("const iniciales = (nombre) =>");
    expect(html).toContain('entrada.hidden = true');
    expect(html).not.toContain('valor: "0"');
    expect(html).not.toContain('tipo: "select", valor: "COP"');
    expect(html).not.toContain('tipo: "select", valor: "+57"');
  });

  it("no tiene modo ejemplo ni datos inventados: solo muestra el tenant", () => {
    expect(html).not.toMatch(/demo|ejemplo|inventad/i);
    expect(html).toContain("Este tablero muestra únicamente datos reales de tu tenant.");
    expect(html).not.toContain('id="demo"');
    expect(html).not.toContain("estado.demo");
    expect(html).not.toContain("MODO EJEMPLO");
  });

  it("cuando no hay negocios invita a crearlos desde la interfaz", () => {
    expect(html).toContain("El tenant no tiene ventas abiertas. Crea una con + Nueva venta o marca Ver cerradas.");
    expect(html).not.toContain("crea uno desde la API");
  });

  it("permite dar de alta clientes y asociarlos a un negocio", () => {
    expect(html).toContain('id="nuevoCliente"');
    expect(html).toContain("+ Nueva persona");
    expect(html).toContain('id="clientes"');
    expect(html).toContain("Nombre de la persona");
    expect(html).toContain("Indicativo del país");
    expect(html).toContain('{ valor: "", etiqueta: "Elige indicativo" }');
    expect(html).toContain("Colombia +57");
    expect(html).toContain("Emiratos Árabes +971");
    expect(html).toContain('numero.startsWith("+") ? numero : `${indicativo} ${numero}`');
    expect(html).toContain("contacto_id: contactoId");
    expect(html).toContain("Persona: ${esc(n.contactoNombre)}");
    expect(html).toContain("contactoTelefono");
    expect(html).toContain('id="buscarPersonas"');
    expect(html).toContain('consulta.set("q", limpio)');
    expect(html).toContain('tipo: "persona"');
    expect(html).toContain('data-busca-persona="campo_${c.nombre}"');
    expect(html).toContain('id="campo_${c.nombre}_coincidencias"');
    expect(html).toContain('Sin coincidencias.');
    expect(html).toContain('No se pudo buscar. Revisa la sesión.');
  });

  it("ofrece monedas por país sin convertir ni fijar tarifas", () => {
    for (const moneda of ["COP", "USD", "EUR", "MXN", "PEN", "CLP", "ARS", "BRL", "GBP", "INR"]) {
      expect(html).toContain(`{ valor: "${moneda}", etiqueta:`);
    }
    expect(html).not.toMatch(/tasa|cambio|conversion|convertir/i);
  });

  it("tiene shell con menú lateral y vistas reales sin inventar datos", () => {
    expect(html).toContain('class="shell"');
    expect(html).toContain('data-vista="panel"');
    expect(html).toContain('data-vista="personas"');
    expect(html).toContain('data-vista="calendario"');
    expect(html).toContain('id="vista-calendario"');
    expect(html).toContain('id="calDesde"');
    expect(html).toContain('api(`/api/v1/calendario?desde=');
    expect(html).toContain("Esta semana");
    expect(html).toContain('data-vista="mensajeria"');
    expect(html).toContain('data-vista="ajustes"');
    expect(html).toContain('data-vista="admin"');
    expect(html).toContain('id="vista-panel"');
    expect(html).toContain('id="vista-mensajeria"');
    expect(html).toContain('id="vista-admin"');
    expect(html).toContain("Envíos deshabilitados");
    expect(html).toContain('data-tab="resumen"');
    expect(html).toContain('data-tab="canales"');
    expect(html).toContain('data-tab="consentimientos"');
    expect(html).toContain('data-tab="envios"');
    expect(html).toContain('id="tab-envios"');
    expect(html).toContain('id="enviosLista"');
    expect(html).toContain('api("/api/v1/mensajeria/envios")');
    expect(html).toContain('id="tab-resumen"');
    expect(html).toContain('id="resumenCards"');
    expect(html).toContain("function mostrarTabMensajeria(nombre)");
    expect(html).toContain("function fechaCorta(iso)");
    expect(html).toContain('id="guardarCanal"');
    expect(html).toContain('id="guardarPlantilla"');
    expect(html).toContain('id="guardarAudiencia"');
    expect(html).toContain('id="guardarCampana"');
    expect(html).toContain('api("/api/v1/mensajeria/canales", { metodo: "POST"');
    expect(html).toContain('api("/api/v1/mensajeria/plantillas", {');
    expect(html).toContain('api("/api/v1/mensajeria/audiencias", { metodo: "POST"');
    expect(html).toContain('api("/api/v1/mensajeria/campanas", {');
    expect(html).toContain('"/api/v1/mensajeria/whatsapp/preflight"');
    expect(html).toContain('"/api/v1/mensajeria/meta-ads/preflight"');
    expect(html).toContain("data-validar-campana");
    expect(html).toContain('class="msg-layout"');
    expect(html).toContain('class="msg-form"');
    expect(html).toContain('class="msg-lista"');
    expect(html).toContain('.msg-form input[type="checkbox"]');
    expect(html).not.toContain("position: sticky; top: 96px");
    expect(html).toContain('class="vista-cabeza"');
    expect(html).toContain("grid-template-columns: repeat(auto-fill, minmax(250px, 1fr))");
    expect(html).toContain("Sin ventas en este paso.");
    expect(html).toContain('id="etapaNombre"');
    expect(html).toContain('id="guardarEtapa"');
    expect(html).toContain('id="etapasLista"');
    expect(html).toContain("/etapas`");
    expect(html).toContain('id="actDescripcion"');
    expect(html).toContain('id="guardarActividad"');
    expect(html).toContain('api("/api/v1/actividades", {');
    expect(html).toContain("data-completar-actividad");
    expect(html).toContain("data-ver-ficha");
    expect(html).toContain('id="fichaPersona"');
    expect(html).toContain('id="fichaHistorial"');
    expect(html).toContain("api(`/api/v1/contactos/${encodeURIComponent(id)}`)");
    expect(html).toContain('id="fichaVenta"');
    expect(html).toContain('data-accion="ver"');
    expect(html).toContain("api(`/api/v1/negocios/${encodeURIComponent(id)}`)");
    expect(html).toContain('id="toasts"');
    expect(html).toContain("function toast(texto, tipo");
    expect(html).toContain("}, 2500);");
    expect(html).toContain('api("/api/v1/mensajeria/canales")');
    expect(html).toContain('api("/api/v1/mensajeria/plantillas?limite=100")');
    expect(html).toContain('api("/api/v1/mensajeria/campanas")');
    expect(html).toContain('api("/api/v1/mensajeria/consentimientos?limite=100")');
    expect(html).toContain('api("/api/v1/tenants")');
    expect(html).toContain('sesion.plataforma === true');
    expect(html).toContain("[hidden] { display: none !important; }");
    expect(html).toContain("function mostrarVista(nombre)");
    expect(html).toContain('id="buscarTenants"');
    expect(html).toContain('id="altaNombre"');
    expect(html).toContain('id="altaEmail"');
    expect(html).toContain('id="altaPassword"');
    expect(html).toContain('id="guardarTenant"');
    expect(html).toContain('api("/api/v1/tenants", {');
    expect(html).toContain('id="altaClienteCrea"');
    expect(html).toContain("data-suspender");
    expect(html).toContain('id="usuariosBloque"');
    expect(html).toContain('id="guardarUsuario"');
    expect(html).toContain('api("/api/v1/usuarios", {');
    expect(html).toContain('data-vista="empresas"');
    expect(html).toContain('id="vista-empresas"');
    expect(html).toContain('id="guardarEmpresa"');
    expect(html).toContain('id="importArchivo"');
    expect(html).toContain('id="importarPersonas"');
    expect(html).toContain('id="exportarPersonas"');
    expect(html).toContain('api("/api/v1/contactos/importar", { metodo: "POST", cuerpo: { contactos: lote } })');
    expect(html).toContain('api("/api/v1/contactos/exportar")');
    expect(html).toContain("function filasDesdeCsv(texto)");
    expect(html).toContain('api(`/api/v1/empresas?${consulta}`)');
    expect(html).toContain('id="fichaEmpresa"');
    expect(html).toContain("function abrirFichaEmpresa(id)");
    expect(html).toContain("data-ver-persona");
    expect(html).toContain('data-vista="reportes"');
    expect(html).toContain('id="vista-reportes"');
    expect(html).toContain("function renderReportes()");
    expect(html).toContain("Ticket promedio ganado");
    expect(html).toContain('id="reportesMotivos"');
    expect(html).toContain("data-reactivar");
    expect(html).toContain("cliente_crea_password: true");
    expect(html).toContain("function renderTenants(filtro");
    expect(html).toContain('class="badge">Prueba</span>');
    expect(html).toContain('id="tituloVista"');
    expect(html).toContain("Registrar consentimiento");
    expect(html).toContain('id="consentBuscar"');
    expect(html).toContain('id="consentCanal"');
    expect(html).toContain('id="consentEstado"');
    expect(html).toContain('id="guardarConsentimiento"');
    expect(html).toContain('await api("/api/v1/mensajeria/consentimientos", {');
    expect(html).toContain('consentAviso("Consentimiento registrado.", "ok")');
    expect(html).toContain('id="consentAviso"');
    expect(html).toContain("function consentAviso(texto, tipo");
  });

  it("cierra la sesión desde el tablero y vuelve a la pantalla de acceso", () => {
    expect(html).toContain('$("salir").addEventListener("click", async () => {');
    expect(html).toContain('await fetch(BASE + "/api/v1/logout"');
    expect(html).toContain('location.assign("/app")');
    expect(html).toContain("if (respuesta.status === 401)");
    expect(html).toContain("Sesión activa: el tablero carga solo al abrirlo.");
  });
});

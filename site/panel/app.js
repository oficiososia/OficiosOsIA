// Arranque del panel: pestañas, usuario y salida.
import { cargarApis, iniciarApis } from './apis.js';
import { cargarCasaTomas, iniciarCasaTomas } from './casatomas.js';
import { cargarBecarios, iniciarBecarios, mostrarSubBecarios } from './becarios.js';
import { iniciarChat } from './chat.js';
import { cargarClientes, iniciarClientes } from './clientes.js';
import { cargarConexiones, iniciarConexiones } from './conexiones.js';
import { iniciarEnvGuardado } from './env-guardado.js';
import { cargarEspacio, iniciarEspacio, salirDelEspacio } from './espacio.js';
import { iniciarMigrar } from './migrar.js';
import { iniciarAjuste } from './ajuste.js';
import { iniciarModo } from './modo.js';
import { iniciarModulos } from './modulos.js';
import { cargarOficina, iniciarOficina } from './oficina.js';
import { iniciarProducto, mostrarSubpestana } from './producto.js';
import { cargarTablero, iniciarTablero } from './tablero.js';
import { iniciarSuperadmin } from './superadmin.js';
import { abrirTarea, cerrarTarea, iniciarTarea } from './tarea.js';
import { api } from './util.js';

const VISTAS = ['dashboard', 'oficina', 'becarios', 'producto', 'modulos', 'tareas', 'espacio', 'apis', 'swagger', 'clientes', 'casatomas', 'paneles', 'mockup', 'conexiones', 'superadmin'];
// «Paneles» usa la misma vista que «Clientes», con sus propias secciones.
const VISTA_DE = { paneles: 'clientes' };
// Cada vista cuelga de una sección: de ella salen el título de arriba, la barra de apartados y lo que
// se marca en la barra lateral. Las que no están aquí son su propia sección.
const SECCION_DE = { becarios: 'oficina', modulos: 'producto', swagger: 'apis', conexiones: 'configuracion', superadmin: 'configuracion' };
const TITULOS = {
  dashboard: 'Dashboard', oficina: 'Oficina', producto: 'Producto', tareas: 'Tareas', espacio: 'Wiki', apis: 'APIs',
  clientes: 'Clientes', casatomas: 'Casa Tomás', paneles: 'Paneles', mockup: 'MockUp', configuracion: 'Configuración',
};

function mostrarVista() {
  // «#producto/chat»: la vista y, detrás de la barra, la subpestaña.
  const partes = location.hash.slice(1).split('/');
  if (partes[0] === 'configuracion') { location.replace('#conexiones'); return; }
  const base = VISTAS.includes(partes[0]) ? partes[0] : 'dashboard';
  const actual = VISTA_DE[base] || base;
  document.querySelectorAll('[data-vista]').forEach((v) => { v.hidden = v.dataset.vista !== actual; });
  if (actual === 'tareas') {
    cargarTablero();
    // «#tareas/<id>»: la ficha de esa tarea encima del tablero.
    const id = location.hash.slice(1).split('/')[1];
    if (id) abrirTarea(id);
    else cerrarTarea();
  } else cerrarTarea();
  if (actual === 'becarios') {
    mostrarSubBecarios();
    cargarBecarios();
  }
  if (actual === 'conexiones') cargarConexiones();
  if (actual === 'apis') cargarApis();
  // «APIs → Swagger»: la página de Swagger UI dentro del panel, cargada la primera vez que se abre.
  if (actual === 'swagger') {
    const marco = document.querySelector('[data-swagger]');
    if (!marco.getAttribute('src')) marco.src = '/api-docs?embebido';
  }
  if (actual === 'producto') mostrarSubpestana();
  // «#clientes/<id>/<sección>» o «#paneles/<id>/<sección>»: un cliente abierto.
  if (actual === 'clientes') {
    const [, id = '', seccion = ''] = partes;
    cargarClientes(base, id, seccion);
  }
  // «#casatomas/<módulo>/<sección>»: los módulos propios de Casa Tomás.
  if (actual === 'casatomas') cargarCasaTomas(partes[1] || '', partes[2] || '');
  // «#espacio/<id>»: la página abierta del espacio.
  if (actual === 'espacio') cargarEspacio(location.hash.slice(1).split('/')[1] || '');
  else salirDelEspacio();
  marcarSeccion(base, actual);
}

// El título, las acciones y la barra de apartados de la sección abierta, y su sitio en la barra lateral.
function marcarSeccion(base, vista) {
  const seccion = SECCION_DE[base] || base;
  document.querySelector('[data-seccion-titulo]').textContent = TITULOS[seccion];
  document.querySelectorAll('[data-acciones-de]').forEach((a) => { a.hidden = a.dataset.accionesDe !== vista; });
  document.querySelectorAll('[data-barra]').forEach((b) => { b.hidden = b.dataset.barra !== seccion; });
  marcarBarra();
  // Los módulos de Casa Tomás no salen en la barra lateral: se abren desde su ficha, dentro de Clientes.
  const pestana = seccion === 'casatomas' ? 'clientes' : seccion;
  document.querySelectorAll('.pestanas [data-pestana]').forEach((a) => {
    if (a.dataset.pestana === pestana) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

// En las barras fijas (las que están en admin.html) se marca el enlace de la dirección abierta.
function marcarBarra() {
  document.querySelectorAll('[data-barra]:not([hidden]) > a[href]').forEach((a) => {
    if (a.closest('[data-barra="clientes"], [data-barra="paneles"], [data-barra="casatomas"]')) return;
    if (a.getAttribute('href') === location.hash) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

document.addEventListener('oficina:datos', (e) => {
  document.querySelector('[data-usuario]').textContent = e.detail.usuario || '';
  document.querySelector('[data-inicial]').textContent = (e.detail.usuario || '').trim().charAt(0).toUpperCase();
});

document.querySelector('[data-salir]').addEventListener('click', async () => {
  await api('/api/logout', { method: 'POST' }).catch(() => {});
  location.replace('/login');
});

iniciarModo();
iniciarAjuste();
const envListo = iniciarEnvGuardado();
window.addEventListener('hashchange', mostrarVista);
// Las vistas que usan el .env esperan a que llegue el guardado, para no pedir el archivo sin motivo.
if (/^#(clientes|paneles|casatomas|superadmin)\b/.test(location.hash)) envListo.then(mostrarVista);
else mostrarVista();
iniciarOficina();
iniciarProducto();
iniciarModulos();
iniciarChat();
iniciarTablero();
iniciarTarea();
iniciarMigrar();
iniciarBecarios();
iniciarConexiones();
iniciarEspacio();
iniciarClientes();
iniciarCasaTomas();
iniciarApis();
iniciarSuperadmin();
cargarOficina();

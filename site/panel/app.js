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
import { iniciarModo } from './modo.js';
import { iniciarModulos } from './modulos.js';
import { cargarOficina, iniciarOficina } from './oficina.js';
import { iniciarProducto, mostrarSubpestana } from './producto.js';
import { cargarTablero, iniciarTablero } from './tablero.js';
import { iniciarSuperadmin } from './superadmin.js';
import { abrirTarea, cerrarTarea, iniciarTarea } from './tarea.js';
import { api } from './util.js';

const VISTAS = ['dashboard', 'oficina', 'becarios', 'producto', 'modulos', 'tareas', 'espacio', 'apis', 'swagger', 'clientes', 'casatomas', 'paneles', 'mockup', 'configuracion', 'conexiones', 'superadmin'];
// «Paneles» usa la misma vista que «Clientes», con sus propias secciones.
const VISTA_DE = { paneles: 'clientes' };
// La oficina, el tablero, el espacio y el Swagger ocupan la pantalla entera sin scroll de página; producto y becarios sí se desplazan.
const FIJAS = new Set(['oficina', 'tareas', 'espacio', 'swagger']);

function mostrarVista() {
  // «#producto/chat»: la vista y, detrás de la barra, la subpestaña.
  const partes = location.hash.slice(1).split('/');
  const base = VISTAS.includes(partes[0]) ? partes[0] : 'dashboard';
  const actual = VISTA_DE[base] || base;
  document.querySelectorAll('[data-vista]').forEach((v) => { v.hidden = v.dataset.vista !== actual; });
  document.body.classList.toggle('panel--fija', FIJAS.has(actual));
  // «APIs» cabe entera en la pantalla del escritorio (en el móvil se desplaza).
  document.body.classList.toggle('panel--apis', actual === 'apis');
  // «Superadmin de clientes» también cabe entera: un cliente cada vez y desplazamiento solo dentro de cada bloque.
  document.body.classList.toggle('panel--superadmin', actual === 'superadmin');
  // En Ajustes nada desplaza la página en el escritorio: «Nube» también cabe entera.
  document.body.classList.toggle('panel--nube', actual === 'conexiones');
  // La portada de Clientes ocupa todo el ancho; la pone clientes.js cuando hay clientes que enseñar.
  if (actual !== 'clientes') document.body.classList.remove('panel--portada');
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
  marcarPestana(base, partes[2] || '');
}

// Barra lateral: marca el apartado abierto y despliega los subapartados de su grupo.
function marcarPestana(base, seccion) {
  const enlaces = [...document.querySelectorAll('.pestanas [data-pestana]')];
  const claves = new Set(enlaces.map((a) => a.dataset.pestana));
  // Los módulos de Casa Tomás no salen en la barra: se abren desde su ficha, dentro de Clientes.
  if (base === 'casatomas') base = 'clientes';
  const clave = claves.has(`${base}/${seccion}`) ? `${base}/${seccion}` : base;
  const elegido = enlaces.find((a) => a.dataset.pestana === clave);
  const grupo = elegido?.dataset.padre || clave;
  enlaces.forEach((a) => {
    if (a.dataset.pestana === clave) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
    a.classList.toggle('pestanas__padre-activo', a.dataset.pestana === grupo && clave !== grupo);
    if (a.dataset.padre) a.hidden = a.dataset.padre !== grupo;
  });
  // En el móvil los subapartados van en una tira encima de la vista (Paneles ya lleva sus pestañas).
  const hijos = grupo === 'paneles' ? [] : enlaces.filter((a) => a.dataset.padre === grupo);
  const tira = document.querySelector('[data-subnav]');
  tira.hidden = !hijos.length;
  tira.innerHTML = hijos.length
    ? [enlaces.find((a) => a.dataset.pestana === grupo), ...hijos].map((a) => {
      const copia = document.createElement('a');
      copia.href = a.getAttribute('href');
      copia.textContent = a.querySelector('.texto-largo').textContent;
      if (a.dataset.pestana === clave) copia.setAttribute('aria-current', 'page');
      return copia.outerHTML;
    }).join('')
    : '';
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

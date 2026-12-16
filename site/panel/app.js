// Arranque del panel: pestañas, usuario y salida.
import { cargarBecarios, iniciarBecarios, mostrarSubBecarios } from './becarios.js';
import { iniciarChat } from './chat.js';
import { cargarClientes, iniciarClientes } from './clientes.js';
import { cargarConexiones, iniciarConexiones } from './conexiones.js';
import { cargarEspacio, iniciarEspacio, salirDelEspacio } from './espacio.js';
import { iniciarMigrar } from './migrar.js';
import { cargarOficina, iniciarOficina } from './oficina.js';
import { iniciarProducto, mostrarSubpestana } from './producto.js';
import { cargarTablero, iniciarTablero } from './tablero.js';
import { abrirTarea, cerrarTarea, iniciarTarea } from './tarea.js';
import { api } from './util.js';

const VISTAS = ['oficina', 'producto', 'tareas', 'becarios', 'conexiones', 'espacio', 'clientes'];
// La oficina, el tablero y el espacio ocupan la pantalla entera sin scroll de página; producto y becarios sí se desplazan.
const FIJAS = new Set(['oficina', 'tareas', 'espacio']);

function mostrarVista() {
  // «#producto/chat»: la vista y, detrás de la barra, la subpestaña.
  const base = location.hash.slice(1).split('/')[0];
  const actual = VISTAS.includes(base) ? base : 'oficina';
  document.querySelectorAll('[data-vista]').forEach((v) => { v.hidden = v.dataset.vista !== actual; });
  document.body.classList.toggle('panel--fija', FIJAS.has(actual));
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
  if (actual === 'producto') mostrarSubpestana();
  // «#clientes/<id>/<sección>»: un cliente abierto.
  if (actual === 'clientes') {
    const [, id = '', seccion = ''] = location.hash.slice(1).split('/');
    cargarClientes(id, seccion);
  }
  // «#espacio/<id>»: la página abierta del espacio.
  if (actual === 'espacio') cargarEspacio(location.hash.slice(1).split('/')[1] || '');
  else salirDelEspacio();
  document.querySelectorAll('[data-pestana]').forEach((a) => {
    if (a.dataset.pestana === actual) a.setAttribute('aria-current', 'page');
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

window.addEventListener('hashchange', mostrarVista);
mostrarVista();
iniciarOficina();
iniciarProducto();
iniciarChat();
iniciarTablero();
iniciarTarea();
iniciarMigrar();
iniciarBecarios();
iniciarConexiones();
iniciarEspacio();
iniciarClientes();
cargarOficina();

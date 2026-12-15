// «Traer de Notion»: copia de una vez las tareas, proyectos, becarios, peticiones, chat,
// conexiones y registro de entregas de Notion a la base de datos del panel. El botón solo sale
// mientras NOTION_TOKEN siga en Vercel. Se puede repetir: actualiza sin duplicar.
import { api, escapar } from './util.js';

const NOMBRES = { proyectos: 'Proyectos', becarios: 'Fichas de los becarios', tareas: 'Tareas', peticiones: 'Peticiones', entregas: 'Registro de entregas', chat: 'Chat', conexiones: 'Conexiones de la nube', cuerpos: 'Descripción de cada tarea' };

const boton = document.querySelector('[data-migrar]');
const dialogo = document.querySelector('[data-dialogo-migrar]');
const lista = dialogo.querySelector('[data-pasos-migrar]');
const empezar = dialogo.querySelector('[data-empezar-migrar]');
const error = dialogo.querySelector('[data-error-migrar]');
let pasos = [];
let enMarcha = false;

function pintar(estados = {}) {
  lista.innerHTML = pasos.map((p) => {
    const e = estados[p] || { icono: '○', texto: '' };
    return `<li class="migrar__paso"><span aria-hidden="true">${e.icono}</span> <strong>${escapar(NOMBRES[p] || p)}</strong> <span class="migrar__detalle">${escapar(e.texto)}</span></li>`;
  }).join('');
}

async function ejecutar() {
  if (enMarcha) return;
  enMarcha = true;
  empezar.disabled = true;
  error.hidden = true;
  const estados = {};
  try {
    for (const paso of pasos) {
      estados[paso] = { icono: '✱', texto: 'copiando…' };
      pintar(estados);
      let total = 0;
      let desde = 0;
      // «cuerpos» va por lotes: se repite hasta que no queda ninguno.
      for (;;) {
        const r = await api('/api/migrar', { method: 'POST', body: { paso, desde } });
        total += r.hechas;
        if (r.siguiente == null) break;
        desde = r.siguiente;
        estados[paso] = { icono: '✱', texto: `${total} copiadas…` };
        pintar(estados);
      }
      estados[paso] = { icono: '✓', texto: `${total}` };
      pintar(estados);
    }
    empezar.textContent = 'Volver a copiar';
    document.dispatchEvent(new CustomEvent('tareas:cambio'));
  } catch (e) {
    error.textContent = `Se ha parado: ${e.message} Puedes volver a pulsar: lo ya copiado se actualiza, no se duplica.`;
    error.hidden = false;
  } finally {
    enMarcha = false;
    empezar.disabled = false;
  }
}

export async function iniciarMigrar() {
  boton.addEventListener('click', () => { pintar(); dialogo.showModal(); });
  empezar.addEventListener('click', ejecutar);
  dialogo.querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', () => !enMarcha && dialogo.close()));
  dialogo.addEventListener('cancel', (e) => enMarcha && e.preventDefault());
  try {
    const datos = await api('/api/migrar');
    pasos = datos.pasos;
    boton.hidden = !datos.disponible;
  } catch {
    boton.hidden = true;
  }
}

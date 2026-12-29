// «Producto → Módulos»: el catálogo de lo que ya tenemos hecho, con buscador y filtro por área.
import { AREAS, MODULOS } from './catalogo-modulos.js';
import { escapar, normalizar } from './util.js';

const textoDe = (m) => normalizar([m.nombre, m.descripcion, ...m.funciones, m.nota].filter(Boolean).join(' '));

// Todas las palabras tienen que aparecer en el módulo, en cualquier orden y sin mirar tildes.
export function filtrarModulos(modulos, { area = '', texto = '' } = {}) {
  const palabras = normalizar(texto).split(' ').filter(Boolean);
  return modulos.filter((m) => {
    if (area && m.area !== area) return false;
    const contenido = textoDe(m);
    return palabras.every((p) => contenido.includes(p));
  });
}

const htmlModulo = (m) => `<li class="modulo">
  <div class="modulo__cabeza"><h3>${escapar(m.nombre)}</h3>${m.estado === 'pruebas' ? '<span class="estado estado--en-curso">En pruebas</span>' : ''}</div>
  <p class="modulo__descripcion">${escapar(m.descripcion)}</p>
  <ul class="modulo__funciones">${m.funciones.map((f) => `<li>${escapar(f)}</li>`).join('')}</ul>
  ${m.nota ? `<p class="modulo__nota">${escapar(m.nota)}</p>` : ''}</li>`;

export function htmlCatalogo(modulos) {
  if (!modulos.length) return '<p class="cargando">Ningún módulo coincide con la búsqueda.</p>';
  return AREAS.map((a) => {
    const suyos = modulos.filter((m) => m.area === a.id);
    return suyos.length ? `<section class="modulos-area" aria-labelledby="area-${a.id}">
      <h2 id="area-${a.id}">${escapar(a.nombre)}</h2><ul class="modulos-rejilla">${suyos.map(htmlModulo).join('')}</ul></section>` : '';
  }).join('');
}

export function iniciarModulos() {
  const vista = document.querySelector('[data-vista="modulos"]');
  const filtros = vista.querySelector('[data-areas-modulos]');
  const buscador = vista.querySelector('[data-buscar-modulos]');
  const lista = vista.querySelector('[data-lista-modulos]');
  const cuenta = vista.querySelector('[data-cuenta-modulos]');
  let area = '';

  const pintar = () => {
    // El número de cada área cuenta lo que coincide con lo buscado.
    const encontrados = filtrarModulos(MODULOS, { texto: buscador.value });
    filtros.querySelectorAll('[data-area]').forEach((b) => {
      const suyos = b.dataset.area ? encontrados.filter((m) => m.area === b.dataset.area) : encontrados;
      b.setAttribute('aria-pressed', String(b.dataset.area === area));
      b.querySelector('.subpestana__num').textContent = suyos.length;
    });
    const visibles = filtrarModulos(encontrados, { area });
    const funciones = visibles.reduce((t, m) => t + m.funciones.length, 0);
    cuenta.textContent = `${visibles.length} ${visibles.length === 1 ? 'módulo' : 'módulos'} · ${funciones} funcionalidades`;
    lista.innerHTML = htmlCatalogo(visibles);
  };

  filtros.innerHTML = [{ id: '', nombre: 'Todos' }, ...AREAS]
    .map((a) => `<button type="button" data-area="${a.id}">${escapar(a.nombre)} <span class="subpestana__num"></span></button>`).join('');
  filtros.addEventListener('click', (e) => {
    const boton = e.target.closest('[data-area]');
    if (!boton) return;
    area = boton.dataset.area;
    pintar();
  });
  buscador.addEventListener('input', pintar);
  pintar();
}

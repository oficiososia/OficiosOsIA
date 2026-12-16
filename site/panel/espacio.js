// Pestaña «Espacio»: el Notion y el Linear propios del panel. Barra lateral con el árbol de
// páginas, búsqueda y papelera; a la derecha, la página abierta (editor de bloques), la base
// de datos (tabla, kanban o lista) o la fila de una base (propiedades, contenido y comentarios).
// Rutas: #espacio · #espacio/<id> · #espacio/papelera
import { controlPropiedad, identificador, pintarBase } from './base.js';
import { cerrarCajas, pintarCaja } from './caja.js';
import { crearEditor } from './editor.js';
import { api, escapar } from './util.js';

const vista = document.querySelector('[data-vista="espacio"]');
const arbolEl = vista.querySelector('[data-espacio-arbol]');
const principal = vista.querySelector('[data-espacio-principal]');
const buscarEl = vista.querySelector('[data-espacio-buscar]');
const resultadosEl = vista.querySelector('[data-espacio-resultados]');
const lateral = vista.querySelector('[data-espacio-lateral]');

const EMOJIS = ['📄', '📝', '📚', '📌', '🎯', '🗂️', '✅', '🐞', '🚀', '💡', '📊', '📅', '🧭', '🧪', '🔒', '⚙️', '🛠️', '💬', '📣', '🤝', '💼', '🏗️', '🎨', '🧩', '🔥', '⭐', '🏠', '👥', '📦', '🧾', '💶', '📈', '🗒️', '🔗', '🧠', '🤖', '🌐', '📱', '🛒', '🏁'];
const ABIERTOS = 'espacio:abiertos';

const estado = {
  arbol: [],
  personas: [],
  usuario: '',
  abiertos: new Set(JSON.parse(localStorage.getItem(ABIERTOS) || '[]')),
  actual: null, // respuesta de GET ?id=
  editor: null,
  base: null,
  caja: null,
  vistas: JSON.parse(localStorage.getItem('espacio:vistas') || '{}'),
  ruta: null,
};

const porId = () => new Map(estado.arbol.map((p) => [p.id, p]));
const hijosDe = (id) => estado.arbol.filter((p) => (p.padre_id || null) === id).sort((a, b) => a.orden - b.orden);
// Icono por defecto de cada tipo de página.
const iconoDe = (p) => p.icono || (p.tipo === 'base' ? '🗂️' : p.tipo === 'caja' ? '🔐' : '📄');
const ir = (id) => { location.hash = id ? `#espacio/${id}` : '#espacio'; };

function aviso(texto, tipo = 'aviso') {
  const zona = vista.querySelector('[data-espacio-avisos]');
  const p = document.createElement('p');
  p.className = tipo;
  p.setAttribute('role', 'status');
  p.textContent = texto;
  zona.replaceChildren(p);
  setTimeout(() => p.remove(), 6000);
}

function marcarGuardado(texto) {
  const el = principal.querySelector('[data-guardado]');
  if (el) el.textContent = texto;
}

// ── Árbol ──
async function cargarArbol() {
  const datos = await api('/api/espacio');
  estado.arbol = datos.arbol;
  estado.personas = datos.personas;
  estado.usuario = datos.usuario;
  pintarArbol();
}

function pintarArbol() {
  // Una fila abierta marca su base en el árbol.
  const actual = estado.actual?.pagina?.base_id || estado.ruta;
  const nodo = (p, nivel) => {
    const hijos = hijosDe(p.id);
    const abierto = estado.abiertos.has(p.id);
    return `<li data-nodo="${escapar(p.id)}" draggable="true">
      <div class="arbol__fila${p.id === actual ? ' arbol__fila--activa' : ''}" style="--nivel:${nivel}"${p.id === actual ? ' aria-current="page"' : ''}>
        <button type="button" class="arbol__flecha" data-plegar aria-label="${abierto ? 'Plegar' : 'Desplegar'}" aria-expanded="${abierto}"${hijos.length || p.tipo === 'pagina' ? '' : ' disabled'}>${hijos.length ? (abierto ? '▾' : '▸') : '·'}</button>
        <a href="#espacio/${escapar(p.id)}" class="arbol__enlace"><span class="arbol__icono">${escapar(iconoDe(p))}</span><span class="arbol__titulo">${escapar(p.titulo || 'Sin título')}</span></a>
        <button type="button" class="arbol__accion" data-subpagina aria-label="Añadir subpágina" title="Añadir subpágina"${p.tipo !== 'pagina' ? ' hidden' : ''}>＋</button>
        <button type="button" class="arbol__accion" data-archivar aria-label="Mover a la papelera" title="Mover a la papelera">🗑</button>
      </div>
      ${hijos.length && abierto ? `<ul>${hijos.map((h) => nodo(h, nivel + 1)).join('')}</ul>` : ''}
    </li>`;
  };
  const raiz = hijosDe(null);
  arbolEl.innerHTML = raiz.length ? `<ul class="arbol" data-raiz>${raiz.map((p) => nodo(p, 0)).join('')}</ul>` : '<p class="arbol__vacio">Aún no hay páginas.</p>';
}

function guardarAbiertos() {
  localStorage.setItem(ABIERTOS, JSON.stringify([...estado.abiertos]));
}

async function crear(datos, { abrir = true } = {}) {
  const { pagina } = await api('/api/espacio', { method: 'POST', body: datos });
  if (!pagina.base_id) {
    estado.arbol.push({ id: pagina.id, tipo: pagina.tipo, padre_id: pagina.padre_id, titulo: pagina.titulo, icono: pagina.icono, orden: pagina.orden, editada_en: pagina.editada_en });
    if (pagina.padre_id) { estado.abiertos.add(pagina.padre_id); guardarAbiertos(); }
    pintarArbol();
  }
  if (abrir) ir(pagina.id);
  return pagina;
}

async function archivar(id) {
  const p = porId().get(id);
  await api('/api/espacio', { method: 'PATCH', body: { id, cambios: { archivada: true } } });
  // También salen del árbol sus subpáginas (vuelven con ella al restaurarla).
  const fuera = new Set([id]);
  let crecio = true;
  while (crecio) {
    crecio = false;
    for (const x of estado.arbol) if (!fuera.has(x.id) && fuera.has(x.padre_id)) { fuera.add(x.id); crecio = true; }
  }
  estado.arbol = estado.arbol.filter((x) => !fuera.has(x.id));
  pintarArbol();
  if (estado.editor && p?.padre_id === estado.ruta) estado.editor.quitarSubpagina(id);
  if (fuera.has(estado.ruta)) ir(p?.padre_id || null);
  aviso(`«${p?.titulo || 'Sin título'}» está en la papelera.`);
}

arbolEl.addEventListener('click', async (e) => {
  const li = e.target.closest('[data-nodo]');
  if (!li) return;
  const id = li.dataset.nodo;
  if (e.target.closest('[data-plegar]')) {
    if (estado.abiertos.has(id)) estado.abiertos.delete(id); else estado.abiertos.add(id);
    guardarAbiertos();
    pintarArbol();
  } else if (e.target.closest('[data-subpagina]')) {
    try { await crear({ plantilla: 'pagina', padre: id }); } catch (error) { aviso(error.message, 'error'); }
  } else if (e.target.closest('[data-archivar]')) {
    try { await archivar(id); } catch (error) { aviso(error.message, 'error'); }
  }
});

// Arrastrar en el árbol: soltar sobre una página la mete dentro; en el hueco, a la raíz.
let arrastrandoNodo = null;
arbolEl.addEventListener('dragstart', (e) => {
  const li = e.target.closest?.('[data-nodo]');
  if (!li) return;
  arrastrandoNodo = li.dataset.nodo;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', arrastrandoNodo);
  e.stopPropagation();
});
arbolEl.addEventListener('dragover', (e) => {
  if (!arrastrandoNodo) return;
  e.preventDefault();
  arbolEl.querySelectorAll('.arbol__fila--destino').forEach((f) => f.classList.remove('arbol__fila--destino'));
  const fila = e.target.closest('.arbol__fila');
  const destino = fila?.closest('[data-nodo]')?.dataset.nodo;
  if (fila && destino !== arrastrandoNodo && porId().get(destino)?.tipo === 'pagina') fila.classList.add('arbol__fila--destino');
  arbolEl.classList.toggle('espacio__arbol--raiz', !fila);
});
arbolEl.addEventListener('drop', async (e) => {
  if (!arrastrandoNodo) return;
  e.preventDefault();
  const fila = e.target.closest('.arbol__fila');
  const destino = fila ? fila.closest('[data-nodo]').dataset.nodo : null;
  const id = arrastrandoNodo;
  arrastrandoNodo = null;
  arbolEl.classList.remove('espacio__arbol--raiz');
  if (destino === id || (destino && porId().get(destino)?.tipo !== 'pagina')) return pintarArbol();
  if ((porId().get(id)?.padre_id || null) === destino) return pintarArbol();
  try {
    await api('/api/espacio', { method: 'PATCH', body: { id, cambios: { padre_id: destino, orden: Date.now() / 1e6 } } });
    const p = porId().get(id);
    p.padre_id = destino;
    p.orden = Date.now() / 1e6;
    if (destino) { estado.abiertos.add(destino); guardarAbiertos(); }
    pintarArbol();
  } catch (error) { aviso(error.message, 'error'); pintarArbol(); }
});
arbolEl.addEventListener('dragend', () => { arrastrandoNodo = null; arbolEl.classList.remove('espacio__arbol--raiz'); arbolEl.querySelectorAll('.arbol__fila--destino').forEach((f) => f.classList.remove('arbol__fila--destino')); });

vista.querySelectorAll('[data-crear]').forEach((b) => b.addEventListener('click', async () => {
  try {
    const plantilla = b.dataset.crear;
    await crear({ plantilla, ...(plantilla === 'issues' ? { prefijo: 'OSI' } : {}) });
    lateral.classList.remove('espacio__lateral--abierto');
  } catch (error) { aviso(error.message, 'error'); }
}));
vista.querySelector('[data-espacio-menu]').addEventListener('click', () => lateral.classList.toggle('espacio__lateral--abierto'));

// ── Búsqueda ──
let temporizadorBusqueda = null;
buscarEl.addEventListener('input', () => {
  clearTimeout(temporizadorBusqueda);
  const q = buscarEl.value.trim();
  if (!q) { resultadosEl.hidden = true; return; }
  temporizadorBusqueda = setTimeout(async () => {
    try {
      const { resultados } = await api(`/api/espacio?buscar=${encodeURIComponent(q)}`);
      resultadosEl.innerHTML = resultados.length
        ? resultados.map((r) => `<li><a href="#espacio/${escapar(r.id)}">${escapar(iconoDe(r))} ${escapar(r.titulo || 'Sin título')}${r.base_id ? ' <small>fila de una base</small>' : ''}</a></li>`).join('')
        : '<li class="espacio__sin-resultados">Nada con ese título.</li>';
      resultadosEl.hidden = false;
    } catch (error) { aviso(error.message, 'error'); }
  }, 250);
});
buscarEl.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { buscarEl.value = ''; resultadosEl.hidden = true; }
  if (e.key === 'Enter') resultadosEl.querySelector('a')?.click();
});
resultadosEl.addEventListener('click', (e) => {
  if (e.target.closest('a')) { resultadosEl.hidden = true; buscarEl.value = ''; lateral.classList.remove('espacio__lateral--abierto'); }
});

// ── Guardado de la página abierta ──
// Un guardado cada vez; los cambios que llegan mientras tanto se juntan en el siguiente.
let pendientes = {};
let enVuelo = null;
let fallo = null;

function guardarPagina(cambios) {
  Object.assign(pendientes, cambios);
  marcarGuardado('Guardando…');
  if (!enVuelo) enVuelo = vaciar();
  return enVuelo;
}

async function vaciar() {
  while (Object.keys(pendientes).length && estado.actual) {
    const cambios = pendientes;
    pendientes = {};
    const { pagina } = estado.actual;
    try {
      const { pagina: guardada } = await api('/api/espacio', { method: 'PATCH', body: { id: pagina.id, version: pagina.version, cambios } });
      if (estado.actual?.pagina.id !== guardada.id) continue;
      estado.actual.pagina = guardada;
      const nodo = porId().get(guardada.id);
      if (nodo && (nodo.titulo !== guardada.titulo || nodo.icono !== guardada.icono)) {
        nodo.titulo = guardada.titulo;
        nodo.icono = guardada.icono;
        pintarArbol();
      }
      marcarGuardado(`${guardada.tipo === 'caja' ? 'Guardado cifrado' : 'Guardado'} · ${new Date(guardada.editada_en).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`);
    } catch (error) {
      pendientes = {};
      fallo = error;
      if (error.datos?.pagina) {
        aviso(error.message, 'error');
        estado.actual.pagina = error.datos.pagina;
        pintarPagina();
      } else {
        marcarGuardado('Sin guardar');
        aviso(`No se ha guardado: ${error.message}`, 'error');
      }
    }
  }
  enVuelo = null;
}

// Antes de cambiar de página o de pestaña, se guarda lo que falte.
async function soltarPagina() {
  estado.editor?.destruir();
  estado.editor = null;
  estado.base?.destruir();
  estado.base = null;
  estado.caja?.guardarYa();
  if (enVuelo) await enVuelo;
  // Al salir de una caja fuerte se cierra: la llave se olvida.
  estado.caja?.destruir();
  estado.caja = null;
  cerrarCajas();
}

// Guarda el sobre cifrado de la caja abierta por la misma cola que el resto de cambios (así
// el título y el contenido no se pisan la versión). A diferencia de guardarPagina, un fallo se
// devuelve a quien guarda: al crear la caja no se puede dar por buena si no se guardó.
async function guardarCaja(caja) {
  fallo = null;
  await guardarPagina({ caja });
  if (fallo) throw fallo;
}

// ── Pintar la página abierta ──
function cabecera({ pagina, migas, base }) {
  const ruta = [...migas.map((m) => `<a href="#espacio/${escapar(m.id)}">${escapar(iconoDe(m))} ${escapar(m.titulo || 'Sin título')}</a>`)];
  const id = base ? identificador(pagina, base) : '';
  return `<div class="pagina__barra">
      <nav class="pagina__migas" aria-label="Ruta">${ruta.join('<span aria-hidden="true">/</span>') || '<span>Espacio</span>'}</nav>
      <span class="pagina__guardado" data-guardado aria-live="polite">${pagina.editada_por ? `Editada por ${escapar(pagina.editada_por)}` : ''}</span>
      <button type="button" class="boton-texto" data-archivar-pagina>Papelera</button>
    </div>
    <div class="pagina__cabeza">
      <button type="button" class="pagina__icono${!pagina.icono && pagina.base_id ? ' pagina__icono--vacio' : ''}" data-icono aria-label="Cambiar icono">${escapar(pagina.icono || (pagina.base_id ? '☺' : iconoDe(pagina)))}</button>
      ${id ? `<span class="pagina__id">${escapar(id)}</span>` : ''}
      <h1 class="pagina__titulo" contenteditable="plaintext-only" spellcheck="true" data-titulo data-placeholder="Sin título">${escapar(pagina.titulo)}</h1>
    </div>`;
}

function comentarios(lista) {
  return `<section class="comentarios" aria-labelledby="titulo-comentarios">
    <h2 id="titulo-comentarios">Comentarios</h2>
    <ol class="comentarios__lista" data-comentarios>${lista.map(comentario).join('')}</ol>
    <form class="comentarios__form" data-form-comentario>
      <label class="sr-only" for="nuevo-comentario">Comentario</label>
      <textarea id="nuevo-comentario" name="texto" rows="2" maxlength="5000" placeholder="Escribe un comentario…" required></textarea>
      <button type="submit" class="btn btn--amber">Comentar</button>
    </form>
  </section>`;
}

function comentario(c) {
  const fecha = new Date(c.creado_en).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return `<li class="comentario" data-comentario="${escapar(c.id)}"><span class="persona__inicial">${escapar((c.autor || '?').charAt(0).toUpperCase())}</span>
    <div><p class="comentario__meta"><strong>${escapar(c.autor)}</strong> · ${escapar(fecha)}${c.autor === estado.usuario ? ' · <button type="button" class="boton-texto" data-borrar-comentario>Borrar</button>' : ''}</p>
    <p class="comentario__texto">${escapar(c.texto).replace(/\n/g, '<br>')}</p></div></li>`;
}

function pintarPagina() {
  const datos = estado.actual;
  const { pagina, base } = datos;
  estado.editor?.destruir();
  estado.base?.destruir();
  // Si se vuelve a pintar la misma caja (p. ej. tras un aviso de versión), sigue abierta.
  estado.caja?.destruir({ olvidar: false });
  estado.editor = null;
  estado.base = null;
  estado.caja = null;
  const esBase = pagina.tipo === 'base';
  const esCaja = pagina.tipo === 'caja';
  principal.innerHTML = `<article class="pagina${esBase ? ' pagina--base' : ''}${esCaja ? ' pagina--caja' : ''}">
    ${cabecera(datos)}
    ${base ? '<div class="pagina__propiedades" data-propiedades></div>' : ''}
    ${esBase ? '<div class="base" data-base></div>' : esCaja ? '<p class="caja__aviso-titulo">El título y el icono se ven sin contraseña; lo de dentro va cifrado.</p><div data-caja></div>' : '<div class="editor-bloques" data-editor></div>'}
    ${esBase || esCaja ? '' : comentarios(datos.comentarios || [])}
  </article>`;

  const titulo = principal.querySelector('[data-titulo]');
  titulo.addEventListener('input', () => guardarPagina({ titulo: titulo.textContent.replace(/\n/g, ' ') }));
  titulo.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); estado.editor?.enfocarPrimero(); }
  });
  principal.querySelector('[data-icono]').addEventListener('click', (e) => elegirIcono(e.currentTarget));
  principal.querySelector('[data-archivar-pagina]').addEventListener('click', async () => {
    try {
      if (pagina.base_id) {
        await api('/api/espacio', { method: 'PATCH', body: { id: pagina.id, cambios: { archivada: true } } });
        aviso('La fila está en la papelera.');
        ir(pagina.base_id);
      } else await archivar(pagina.id);
    } catch (error) { aviso(error.message, 'error'); }
  });

  if (base) pintarPropiedades(principal.querySelector('[data-propiedades]'), pagina, base);

  if (esCaja) {
    estado.caja = pintarCaja(principal.querySelector('[data-caja]'), { pagina, guardar: guardarCaja, aviso });
  } else if (esBase) {
    const vistaId = estado.vistas[pagina.id];
    estado.base = pintarBase(principal.querySelector('[data-base]'), {
      base: pagina,
      filas: datos.filas || [],
      personas: estado.personas,
      usuario: estado.usuario,
      vistaId: pagina.esquema.vistas.some((v) => v.id === vistaId) ? vistaId : pagina.esquema.vistas[0]?.id,
      alCambiarVista: (id) => { estado.vistas[pagina.id] = id; localStorage.setItem('espacio:vistas', JSON.stringify(estado.vistas)); },
      abrirFila: (id) => ir(id),
      async crearFila(valores) {
        try {
          const fila = await crear({ base: pagina.id, valores, titulo: '' }, { abrir: false });
          datos.filas.push(fila);
          ir(fila.id);
        } catch (error) { aviso(error.message, 'error'); }
      },
      async guardarFila(id, propiedades, extra = {}) {
        const fila = datos.filas.find((f) => f.id === id);
        try {
          const cambios = { ...(propiedades ? { propiedades } : {}), ...extra };
          // El título va con versión; se pide la última si no la tenemos.
          const { pagina: guardada } = await api('/api/espacio', { method: 'PATCH', body: { id, version: fila?.version, cambios } });
          if (fila) Object.assign(fila, { titulo: guardada.titulo, propiedades: guardada.propiedades, version: guardada.version, editada_en: guardada.editada_en });
        } catch (error) {
          aviso(error.message, 'error');
          if (error.datos?.pagina && fila) Object.assign(fila, error.datos.pagina);
        }
      },
      async guardarEsquema(esquema) {
        await guardarPagina({ esquema });
        estado.base?.repintar({ base: estado.actual.pagina });
      },
    });
  } else {
    estado.editor = crearEditor(principal.querySelector('[data-editor]'), {
      bloques: pagina.contenido,
      paginas: porId,
      alCambiar: (contenido) => guardarPagina({ contenido }),
      crearSubpagina: pagina.base_id ? null : () => crear({ plantilla: 'pagina', padre: pagina.id }, { abrir: false }).catch((error) => { aviso(error.message, 'error'); return null; }),
      abrir: (id) => ir(id),
    });
    principal.querySelector('[data-form-comentario]').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      try {
        const { comentario: c } = await api('/api/comentarios', { method: 'POST', body: { pagina: pagina.id, texto: form.texto.value } });
        principal.querySelector('[data-comentarios]').insertAdjacentHTML('beforeend', comentario(c));
        form.reset();
      } catch (error) { aviso(error.message, 'error'); }
    });
    principal.querySelector('[data-comentarios]').addEventListener('click', async (e) => {
      if (!e.target.closest('[data-borrar-comentario]')) return;
      const li = e.target.closest('[data-comentario]');
      try {
        await api(`/api/comentarios?id=${encodeURIComponent(li.dataset.comentario)}`, { method: 'DELETE' });
        li.remove();
      } catch (error) { aviso(error.message, 'error'); }
    });
    if (!pagina.titulo) titulo.focus();
  }
}

function pintarPropiedades(contenedor, pagina, base) {
  contenedor.innerHTML = '';
  for (const prop of base.esquema?.propiedades || []) {
    const fila = document.createElement('div');
    fila.className = 'propiedad';
    fila.innerHTML = `<span class="propiedad__nombre">${escapar(prop.nombre)}</span>`;
    fila.append(controlPropiedad(prop, pagina.propiedades?.[prop.id], {
      personas: estado.personas,
      alCambiar: (v) => guardarPagina({ propiedades: { [prop.id]: v } }),
      nuevaOpcion: async (p, nombre) => {
        // Añadir una opción cambia el esquema de la base, no la fila.
        const { pagina: actual } = await api(`/api/espacio?id=${encodeURIComponent(base.id)}`);
        const esquema = structuredClone(actual.esquema);
        const x = esquema.propiedades.find((y) => y.id === p.id);
        if (!x.opciones.some((o) => o.nombre === nombre)) x.opciones.push({ nombre, color: 'gris', ...(x.tipo === 'estado' ? { grupo: 'pendiente' } : {}) });
        const { pagina: guardada } = await api('/api/espacio', { method: 'PATCH', body: { id: base.id, version: actual.version, cambios: { esquema } } });
        estado.actual.base = { ...base, esquema: guardada.esquema };
      },
    }));
    contenedor.append(fila);
  }
  const meta = document.createElement('p');
  meta.className = 'propiedad__meta';
  meta.textContent = `Creada por ${pagina.creada_por || '—'} el ${new Date(pagina.creada_en).toLocaleDateString('es-ES')} · en «${base.titulo || 'Sin título'}»`;
  contenedor.append(meta);
}

function elegirIcono(boton) {
  document.querySelector('.selector-icono')?.remove();
  const caja = document.createElement('div');
  caja.className = 'selector-icono';
  caja.innerHTML = `${EMOJIS.map((e) => `<button type="button" data-emoji="${e}">${e}</button>`).join('')}<button type="button" class="selector-icono__quitar" data-emoji="">Quitar</button>`;
  document.body.append(caja);
  const r = boton.getBoundingClientRect();
  caja.style.left = `${Math.min(r.left, innerWidth - caja.offsetWidth - 8)}px`;
  caja.style.top = `${r.bottom + 6}px`;
  caja.addEventListener('click', (e) => {
    const b = e.target.closest('[data-emoji]');
    if (!b) return;
    const icono = b.dataset.emoji;
    boton.textContent = icono || (estado.actual.pagina.base_id ? '☺' : iconoDe(estado.actual.pagina));
    boton.classList.toggle('pagina__icono--vacio', !icono && Boolean(estado.actual.pagina.base_id));
    guardarPagina({ icono });
    caja.remove();
  });
  setTimeout(() => document.addEventListener('mousedown', function fuera(e) {
    if (!caja.contains(e.target)) { caja.remove(); document.removeEventListener('mousedown', fuera); }
  }));
}

// ── Inicio y papelera ──
function pintarInicio() {
  const recientes = [...estado.arbol].sort((a, b) => String(b.editada_en).localeCompare(String(a.editada_en))).slice(0, 8);
  principal.innerHTML = `<div class="espacio-inicio">
    <p class="vista__eyebrow">06 · Espacio</p>
    <h1>Todo en un sitio</h1>
    <p>Documentos, bases de datos e issues del equipo, sin Notion ni Linear. Escribe <kbd>/</kbd> dentro de una página para elegir bloques, y en una base de issues pulsa <kbd>C</kbd> para crear una.</p>
    ${estado.arbol.length ? '' : `<div class="aviso"><strong>El espacio está vacío.</strong> Puedes montar el de inicio: una <em>Wiki</em> para la documentación y una base de <em>Issues</em> (OSI-1, OSI-2…) con tablero, «Mis issues» y lista completa.<br><button type="button" class="btn btn--amber espacio-inicio__montar" data-montar>Montar el espacio inicial</button></div>`}
    <div class="espacio-inicio__crear">
      <button type="button" class="tarjeta-crear" data-crear-inicio="pagina"><span>📄</span><strong>Página</strong><small>Documento con bloques</small></button>
      <button type="button" class="tarjeta-crear" data-crear-inicio="base"><span>🗂️</span><strong>Base de datos</strong><small>Tabla y kanban, como Notion</small></button>
      <button type="button" class="tarjeta-crear" data-crear-inicio="issues"><span>🎯</span><strong>Issues</strong><small>Numeradas, como Linear</small></button>
      <button type="button" class="tarjeta-crear" data-crear-inicio="caja"><span>🔐</span><strong>Caja fuerte</strong><small>Cifrada, se abre con contraseña</small></button>
    </div>
    ${recientes.length ? `<h2>Editado hace poco</h2><ul class="espacio-inicio__recientes">${recientes.map((p) => `<li><a href="#espacio/${escapar(p.id)}">${escapar(iconoDe(p))} ${escapar(p.titulo || 'Sin título')}</a><small>${escapar(new Date(p.editada_en).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}</small></li>`).join('')}</ul>` : ''}
  </div>`;
  principal.querySelectorAll('[data-crear-inicio]').forEach((b) => b.addEventListener('click', () => crear({ plantilla: b.dataset.crearInicio, ...(b.dataset.crearInicio === 'issues' ? { prefijo: 'OSI' } : {}) }).catch((error) => aviso(error.message, 'error'))));
  principal.querySelector('[data-montar]')?.addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    try {
      await crear({ plantilla: 'wiki' }, { abrir: false });
      await crear({ plantilla: 'issues', prefijo: 'OSI' });
    } catch (error) { aviso(error.message, 'error'); e.currentTarget.disabled = false; }
  });
}

async function pintarPapelera() {
  principal.innerHTML = '<div class="papelera"><h1>Papelera</h1><p>Lo que borras se queda aquí hasta que lo borres para siempre. Al restaurar una página vuelven también sus subpáginas.</p><ul class="papelera__lista" data-papelera aria-busy="true"><li class="cargando">Cargando…</li></ul></div>';
  const lista = principal.querySelector('[data-papelera]');
  const { paginas } = await api('/api/espacio?papelera=1');
  lista.removeAttribute('aria-busy');
  lista.innerHTML = paginas.length ? paginas.map((p) => `<li data-id="${escapar(p.id)}"><span>${escapar(iconoDe(p))} ${escapar(p.titulo || 'Sin título')}${p.base_id ? ' <small>fila de una base</small>' : ''}</span><small>${escapar(p.editada_por || '')} · ${escapar(new Date(p.editada_en).toLocaleDateString('es-ES'))}</small><button type="button" class="btn btn--ghost" data-restaurar>Restaurar</button><button type="button" class="boton-texto" data-borrar-del-todo>Borrar para siempre</button></li>`).join('') : '<li class="cargando">La papelera está vacía.</li>';
  lista.addEventListener('click', async (e) => {
    const li = e.target.closest('[data-id]');
    if (!li) return;
    try {
      if (e.target.closest('[data-restaurar]')) {
        await api('/api/espacio', { method: 'PATCH', body: { id: li.dataset.id, cambios: { archivada: false } } });
        li.remove();
        await cargarArbol();
        aviso('Restaurada.');
      } else if (e.target.closest('[data-borrar-del-todo]')) {
        const boton = e.target.closest('[data-borrar-del-todo]');
        // Doble clic de seguridad en vez de un confirm().
        if (!boton.dataset.seguro) { boton.dataset.seguro = '1'; boton.textContent = '¿Seguro? Pulsa otra vez'; return; }
        await api(`/api/espacio?id=${encodeURIComponent(li.dataset.id)}`, { method: 'DELETE' });
        li.remove();
      }
    } catch (error) { aviso(error.message, 'error'); }
  });
}

// ── Rutas ──
let cargaActual = 0;
export async function cargarEspacio(ruta = '') {
  const carga = ++cargaActual;
  lateral.classList.remove('espacio__lateral--abierto');
  await soltarPagina();
  estado.ruta = ruta || null;
  try {
    if (!estado.arbol.length || !ruta) await cargarArbol(); else pintarArbol();
    if (carga !== cargaActual) return;
    if (!ruta) { estado.actual = null; pintarInicio(); return; }
    if (ruta === 'papelera') { estado.actual = null; await pintarPapelera(); return; }
    principal.innerHTML = '<p class="cargando">Abriendo…</p>';
    const datos = await api(`/api/espacio?id=${encodeURIComponent(ruta)}`);
    if (carga !== cargaActual) return;
    estado.actual = datos;
    if (datos.pagina.archivada) aviso('Esta página está en la papelera. Restáurala desde la papelera para editarla en el árbol.');
    pintarPagina();
    pintarArbol();
  } catch (error) {
    if (carga !== cargaActual) return;
    principal.innerHTML = error.datos?.configuracion
      ? `<div class="aviso"><strong>Falta configurar el espacio.</strong> ${escapar(error.message)}</div>`
      : `<p class="error">${escapar(error.message)}</p>`;
  }
}

export function iniciarEspacio() {
  addEventListener('beforeunload', (e) => {
    estado.editor?.guardarYa();
    estado.caja?.guardarYa();
    if (enVuelo || Object.keys(pendientes).length) e.preventDefault();
  });
}

export { soltarPagina as salirDelEspacio };

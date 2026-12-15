// Ficha de una tarea (#tareas/<id>): todos sus campos, la descripción en Markdown, subtareas,
// comentarios y el registro de entregas. Cada campo se guarda al cambiarlo, sin botón de guardar.
import { api, enlace, escapar } from './util.js';

const dialogo = document.querySelector('[data-dialogo-tarea]');
const cuerpo = dialogo.querySelector('[data-cuerpo]');
const clave = dialogo.querySelector('[data-clave]');
const estadoGuardado = dialogo.querySelector('[data-guardado]');

let actual = null;
let pedida = null;
let nombres = {};

// ── Markdown mínimo y seguro: todo se escapa antes y solo se aceptan enlaces http(s). ──
function enLinea(texto) {
  return escapar(texto)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<s>$1</s>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
}

export function markdown(texto) {
  const lineas = String(texto || '').replace(/\r/g, '').split('\n');
  const salida = [];
  let lista = null;
  let codigo = null;
  const cerrarLista = () => { if (lista) { salida.push(`</${lista}>`); lista = null; } };
  for (const linea of lineas) {
    if (codigo !== null) {
      if (/^```/.test(linea)) { salida.push(`<pre><code>${escapar(codigo.join('\n'))}</code></pre>`); codigo = null; } else codigo.push(linea);
      continue;
    }
    if (/^```/.test(linea)) { cerrarLista(); codigo = []; continue; }
    let m;
    if ((m = linea.match(/^(#{1,3})\s+(.*)$/))) { cerrarLista(); salida.push(`<h${m[1].length + 2}>${enLinea(m[2])}</h${m[1].length + 2}>`); continue; }
    if ((m = linea.match(/^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/))) {
      if (lista !== 'ul') { cerrarLista(); salida.push('<ul class="md-tareas">'); lista = 'ul'; }
      salida.push(`<li><input type="checkbox" disabled${m[1] === ' ' ? '' : ' checked'}> ${enLinea(m[2])}</li>`);
      continue;
    }
    if ((m = linea.match(/^\s*[-*]\s+(.*)$/))) { if (lista !== 'ul') { cerrarLista(); salida.push('<ul>'); lista = 'ul'; } salida.push(`<li>${enLinea(m[1])}</li>`); continue; }
    if ((m = linea.match(/^\s*\d+[.)]\s+(.*)$/))) { if (lista !== 'ol') { cerrarLista(); salida.push('<ol>'); lista = 'ol'; } salida.push(`<li>${enLinea(m[1])}</li>`); continue; }
    cerrarLista();
    if ((m = linea.match(/^>\s?(.*)$/))) { salida.push(`<blockquote>${enLinea(m[1])}</blockquote>`); continue; }
    if (/^(-{3,}|\*{3,})$/.test(linea.trim())) { salida.push('<hr>'); continue; }
    if (linea.trim()) salida.push(`<p>${enLinea(linea)}</p>`);
  }
  if (codigo !== null) salida.push(`<pre><code>${escapar(codigo.join('\n'))}</code></pre>`);
  cerrarLista();
  return salida.join('');
}

const fecha = (iso) => (iso ? new Date(iso).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', dateStyle: 'short', timeStyle: 'short' }) : '');
const opcionesDe = (lista, valor, vacia = '—') => `<option value="">${vacia}</option>${lista.map((v) => `<option${v === valor ? ' selected' : ''}>${escapar(v)}</option>`).join('')}`;

function campo(etiqueta, control) {
  return `<label class="ficha__campo"><span>${etiqueta}</span>${control}</label>`;
}

function pintar() {
  const { tarea: t, comentarios, entregas, proyectos, opciones } = actual;
  clave.textContent = t.clave || 'Tarea';
  const nombresProyecto = [...new Set([...proyectos.map((p) => p.clave || p.nombre), t.proyecto].filter(Boolean))];
  cuerpo.innerHTML = `
    ${t.padre ? `<p class="ficha__padre">Subtarea de <a href="#tareas/${escapar(t.padre.id)}">${escapar(t.padre.clave)} · ${escapar(t.padre.titulo)}</a></p>` : ''}
    <textarea class="ficha__titulo" data-campo="titulo" rows="1" maxlength="300" aria-label="Título">${escapar(t.titulo)}</textarea>
    <div class="ficha__campos">
      ${campo('Estado', `<select data-campo="estado">${opcionesDe(opciones.estados, t.estado)}</select>`)}
      ${campo('Prioridad', `<select data-campo="prioridad">${opcionesDe(opciones.prioridades, t.prioridad)}</select>`)}
      ${campo('Proyecto', `<select data-campo="proyecto">${opcionesDe(nombresProyecto, t.proyecto, 'Sin proyecto')}</select>`)}
      ${campo('Fase', `<select data-campo="fase">${opcionesDe(opciones.fases, t.fase)}</select>`)}
      ${campo('Becarios', `<input data-campo="becarios" value="${escapar((t.becarios || []).join(', '))}" placeholder="cto, frontend…" title="Ids de los becarios, separados por comas">`)}
      ${campo('Encargado', `<input data-campo="encargado" value="${escapar(t.encargado || '')}" placeholder="Pablo, Miguel…">`)}
      ${campo('Tipo', `<select data-campo="tipo">${opcionesDe(opciones.tipos, t.tipo)}</select>`)}
      ${campo('Área', `<select data-campo="area">${opcionesDe(opciones.areas, t.area)}</select>`)}
      ${campo('Fecha límite', `<input type="date" data-campo="fecha_limite" value="${escapar(t.fecha_limite || '')}">`)}
      ${campo('Estimación (h)', `<input type="number" min="0" step="0.5" data-campo="estimacion" value="${t.estimacion ?? ''}">`)}
      ${campo('Horas reales', `<input type="number" min="0" step="0.5" data-campo="horas" value="${t.horas ?? ''}">`)}
      ${campo('Versión', `<input data-campo="version" value="${escapar(t.version || '')}" placeholder="v1.4.0">`)}
      ${campo(`PR${enlace(t.pr) ? ` <a href="${enlace(t.pr)}" target="_blank" rel="noopener">abrir ↗</a>` : ''}`, `<input type="url" data-campo="pr" value="${escapar(t.pr || '')}" placeholder="https://github.com/…/pull/12">`)}
    </div>
    ${t.estado === 'En espera' || t.bloqueo ? campo('Qué la bloquea', `<textarea data-campo="bloqueo" rows="2">${escapar(t.bloqueo || '')}</textarea>`) : ''}
    <section class="ficha__seccion">
      <header class="ficha__cabeza"><h3>Descripción</h3><button type="button" class="btn btn--ghost btn--mini" data-editar-descripcion>${t.descripcion ? 'Editar' : 'Escribir'}</button></header>
      <div class="ficha__md" data-descripcion>${t.descripcion ? markdown(t.descripcion) : '<p class="ficha__vacio">Sin descripción. Admite Markdown: títulos con #, listas, [ ] tareas, `código` y enlaces.</p>'}</div>
    </section>
    ${t.idea || t.notas ? `<section class="ficha__seccion"><h3>Notas</h3>${t.idea ? `<div class="ficha__md">${markdown(t.idea)}</div>` : ''}${t.notas ? `<div class="ficha__md">${markdown(t.notas)}</div>` : ''}</section>` : ''}
    <section class="ficha__seccion">
      <h3>Subtareas <span class="ficha__num">${t.subtareas.length}</span></h3>
      <ul class="ficha__subtareas">${t.subtareas.map((s) => `<li><span class="etiqueta${s.estado === 'Hecha' ? ' etiqueta--hecha' : ''}">${escapar(s.estado || '')}</span><a href="#tareas/${escapar(s.id)}">${escapar(s.clave)} · ${escapar(s.titulo)}</a></li>`).join('')}</ul>
      ${t.padre ? '' : '<form class="ficha__nueva" data-nueva-subtarea><input name="titulo" maxlength="300" placeholder="Nueva subtarea…" aria-label="Nueva subtarea"><button class="btn btn--ghost btn--mini">Añadir</button></form>'}
    </section>
    <section class="ficha__seccion">
      <h3>Comentarios <span class="ficha__num">${comentarios.length}</span></h3>
      <ul class="ficha__comentarios">${comentarios.map((c) => `<li><header><strong>${escapar(c.autor)}</strong> <time>${fecha(c.creado_en)}</time>${c.autor === actual.usuario ? ` <button type="button" class="ficha__borrar" data-borrar-comentario="${escapar(c.id)}" aria-label="Borrar comentario">×</button>` : ''}</header><div class="ficha__md">${markdown(c.texto)}</div></li>`).join('')}</ul>
      <form class="ficha__comentar" data-comentar><textarea name="texto" rows="2" maxlength="20000" placeholder="Escribe un comentario…" aria-label="Comentario"></textarea><button class="btn btn--amber btn--mini">Comentar</button></form>
    </section>
    ${entregas.length ? `<section class="ficha__seccion"><h3>Registro de entregas <span class="ficha__num">${entregas.length}</span></h3><ul class="ficha__entregas">${entregas.map((e) => `<li><time>${fecha(e.creada_en)}</time> <strong>${escapar(e.fase || e.tipo || '')}</strong> ${escapar(e.becario ? nombres[e.becario] || e.becario : '')} · ${escapar(e.resultado || '')}${e.version ? ` · ${escapar(e.version)}` : ''}${enlace(e.pr) ? ` · <a href="${enlace(e.pr)}" target="_blank" rel="noopener">PR ↗</a>` : ''}${e.titulo ? `<div>${escapar(e.titulo)}</div>` : ''}</li>`).join('')}</ul></section>` : ''}
    <p class="ficha__pie">Creada por ${escapar(t.creada_por || '—')} el ${fecha(t.creada_en)} · última edición ${fecha(t.editada_en)}</p>`;
  ajustarTitulo();
}

function ajustarTitulo() {
  const titulo = cuerpo.querySelector('.ficha__titulo');
  if (!titulo) return;
  titulo.style.height = 'auto';
  titulo.style.height = `${titulo.scrollHeight}px`;
}

function avisar(texto, error = false) {
  estadoGuardado.textContent = texto;
  estadoGuardado.classList.toggle('ficha__guardado--error', error);
}

async function guardar(cambios) {
  avisar('Guardando…');
  try {
    const { tarea } = await api('/api/tareas', { method: 'PATCH', body: { id: actual.tarea.id, cambios } });
    Object.assign(actual.tarea, tarea);
    avisar('Guardado');
    document.dispatchEvent(new CustomEvent('tareas:cambio'));
    return true;
  } catch (error) {
    avisar(error.message, true);
    return false;
  }
}

function valorDe(control) {
  const k = control.dataset.campo;
  const v = control.value;
  if (k === 'becarios') return v.split(/[,\s]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (k === 'titulo') return v.replace(/[\r\n]+/g, ' ').trim();
  return v;
}

function iniciarEventos() {
  cuerpo.addEventListener('input', (e) => { if (e.target.matches('.ficha__titulo')) ajustarTitulo(); });
  cuerpo.addEventListener('keydown', (e) => {
    if (e.target.matches('.ficha__titulo') && e.key === 'Enter') { e.preventDefault(); e.target.blur(); }
  });
  cuerpo.addEventListener('change', async (e) => {
    const control = e.target.closest('[data-campo]');
    if (!control) return;
    const k = control.dataset.campo;
    const valor = valorDe(control);
    if (k === 'titulo' && !valor) { control.value = actual.tarea.titulo; return; }
    if (await guardar({ [k]: valor })) {
      // El bloqueo aparece al pasarla a «En espera».
      if (k === 'estado' || k === 'pr') pintar();
    }
  });

  cuerpo.addEventListener('click', async (e) => {
    if (e.target.closest('[data-editar-descripcion]')) {
      const caja = cuerpo.querySelector('[data-descripcion]');
      if (caja.querySelector('textarea')) return;
      caja.innerHTML = `<textarea class="ficha__editor" rows="14" maxlength="200000">${escapar(actual.tarea.descripcion || '')}</textarea>
        <div class="ficha__acciones"><button type="button" class="btn btn--ghost btn--mini" data-cancelar-descripcion>Cancelar</button><button type="button" class="btn btn--amber btn--mini" data-guardar-descripcion>Guardar</button></div>`;
      caja.querySelector('textarea').focus();
      return;
    }
    if (e.target.closest('[data-cancelar-descripcion]')) { pintar(); return; }
    if (e.target.closest('[data-guardar-descripcion]')) {
      const texto = cuerpo.querySelector('.ficha__editor').value;
      if (await guardar({ descripcion: texto })) pintar();
      return;
    }
    const borrar = e.target.closest('[data-borrar-comentario]');
    if (borrar) {
      try {
        await api(`/api/tareas?comentario=${encodeURIComponent(borrar.dataset.borrarComentario)}`, { method: 'DELETE' });
        actual.comentarios = actual.comentarios.filter((c) => c.id !== borrar.dataset.borrarComentario);
        pintar();
      } catch (error) { avisar(error.message, true); }
    }
  });

  cuerpo.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const boton = form.querySelector('button');
    boton.disabled = true;
    try {
      if (form.matches('[data-comentar]')) {
        const texto = form.texto.value.trim();
        if (!texto) return;
        const { comentario } = await api('/api/tareas', { method: 'POST', body: { id: actual.tarea.id, comentario: texto } });
        actual.comentarios.push(comentario);
        pintar();
        cuerpo.querySelector('[data-comentar] textarea')?.focus();
      }
      if (form.matches('[data-nueva-subtarea]')) {
        const titulo = form.titulo.value.trim();
        if (!titulo) return;
        const { tarea } = await api('/api/tareas', { method: 'POST', body: { tarea: { titulo, padre_id: actual.tarea.id } } });
        actual.tarea.subtareas.push({ ...tarea, clave: tarea.numero ? `OSI-${tarea.numero}` : '' });
        pintar();
        cuerpo.querySelector('[data-nueva-subtarea] input')?.focus();
        document.dispatchEvent(new CustomEvent('tareas:cambio'));
      }
    } catch (error) {
      avisar(error.message, true);
    } finally {
      boton.disabled = false;
    }
  });

  // Ctrl/⌘+Enter en un comentario lo envía.
  cuerpo.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && e.target.closest('[data-comentar]')) e.target.form.requestSubmit();
  });

  dialogo.querySelector('[data-cerrar]').addEventListener('click', () => dialogo.close());
  dialogo.addEventListener('close', () => {
    actual = null;
    pedida = null;
    if (location.hash.startsWith('#tareas/')) history.replaceState(null, '', '#tareas');
  });
}

export async function abrirTarea(id) {
  if (actual?.tarea.id === id && dialogo.open) return;
  pedida = id;
  avisar('');
  clave.textContent = 'Tarea';
  cuerpo.innerHTML = '<p class="cargando">Cargando la tarea…</p>';
  // Si se abre desde otro diálogo (la oficina, el chat…), ese se cierra.
  document.querySelectorAll('dialog[open]').forEach((d) => d !== dialogo && d.close());
  if (!dialogo.open) dialogo.showModal();
  try {
    const datos = await api(`/api/tareas?id=${encodeURIComponent(id)}`);
    // Si se ha cerrado (o se ha abierto otra) mientras cargaba, no se pinta.
    if (!dialogo.open || pedida !== id) return;
    actual = { ...datos, usuario: document.querySelector('[data-usuario]')?.textContent || '' };
    pintar();
  } catch (error) {
    cuerpo.innerHTML = `<div class="aviso"><strong>No se puede abrir la tarea.</strong> ${escapar(error.message)}</div>`;
  }
}

export function cerrarTarea() {
  if (dialogo.open) dialogo.close();
}

export function iniciarTarea() {
  iniciarEventos();
  document.addEventListener('oficina:datos', (e) => {
    nombres = Object.fromEntries(e.detail.becarios.map((b) => [b.id, b.nombre]));
  });
}

// Bases de datos del espacio: vistas de tabla, kanban y lista (como Notion y Linear),
// filtros, orden, propiedades editables y filas que se abren como páginas.
import { escapar } from './util.js';

export const NOMBRES_TIPO = { texto: 'Texto', numero: 'Número', seleccion: 'Selección', multiseleccion: 'Selección múltiple', estado: 'Estado', fecha: 'Fecha', persona: 'Persona', casilla: 'Casilla', url: 'Enlace' };
const COLORES = ['gris', 'marron', 'naranja', 'amarillo', 'verde', 'azul', 'morado', 'rosa', 'rojo'];
const NOMBRES_COLOR = { gris: 'Gris', marron: 'Marrón', naranja: 'Naranja', amarillo: 'Amarillo', verde: 'Verde', azul: 'Azul', morado: 'Morado', rosa: 'Rosa', rojo: 'Rojo' };
const OPERADORES = { es: 'es', 'no-es': 'no es', contiene: 'contiene', vacio: 'está vacío', 'no-vacio': 'no está vacío' };
const ICONO_PRIORIDAD = { Urgente: '🔴', Alta: '🟠', Media: '🟡', Baja: '🔵', 'Sin prioridad': '⚪' };
const nuevoId = () => Math.random().toString(36).slice(2, 10);

export const identificador = (fila, base) => (fila?.numero && base?.esquema?.prefijo ? `${base.esquema.prefijo}-${fila.numero}` : '');
const hoy = () => new Date().toISOString().slice(0, 10);
const fechaCorta = (iso) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }) : '');

export function chip(prop, valor) {
  if (valor == null || valor === '' || (Array.isArray(valor) && !valor.length)) return '';
  const color = (nombre) => prop.opciones?.find((o) => o.nombre === nombre)?.color || 'gris';
  switch (prop.tipo) {
    case 'seleccion':
    case 'estado': return `<span class="chip chip--${color(valor)}">${prop.id === 'prioridad' && ICONO_PRIORIDAD[valor] ? `${ICONO_PRIORIDAD[valor]} ` : ''}${escapar(valor)}</span>`;
    case 'multiseleccion': return valor.map((v) => `<span class="chip chip--${color(v)}">${escapar(v)}</span>`).join('');
    case 'persona': return `<span class="persona" title="${escapar(valor)}"><span class="persona__inicial">${escapar(valor.charAt(0).toUpperCase())}</span>${escapar(valor)}</span>`;
    case 'fecha': return `<span class="fecha${valor < hoy() ? ' fecha--pasada' : ''}">${escapar(fechaCorta(valor))}</span>`;
    case 'casilla': return valor ? '<span class="chip chip--verde">✓</span>' : '';
    case 'url': return `<a href="${escapar(valor)}" target="_blank" rel="noopener noreferrer" class="enlace-corto">${escapar(valor.replace(/^https?:\/\/(www\.)?/, '').slice(0, 40))}</a>`;
    default: return `<span class="valor">${escapar(String(valor))}</span>`;
  }
}

// Control para editar el valor de una propiedad (tabla, página de la fila).
export function controlPropiedad(prop, valor, { personas, alCambiar, nuevaOpcion }) {
  const envolver = document.createElement('div');
  envolver.className = `celda celda--${prop.tipo}`;
  const cambiar = (v) => alCambiar(v);
  switch (prop.tipo) {
    case 'seleccion':
    case 'estado':
    case 'persona': {
      const opciones = prop.tipo === 'persona' ? personas.map((p) => ({ nombre: p })) : prop.opciones || [];
      const select = document.createElement('select');
      select.className = `celda__select${valor ? ` chip--${opciones.find((o) => o.nombre === valor)?.color || 'gris'}` : ''}`;
      select.setAttribute('aria-label', prop.nombre);
      select.innerHTML = `<option value="">—</option>${opciones.map((o) => `<option${o.nombre === valor ? ' selected' : ''}>${escapar(o.nombre)}</option>`).join('')}${prop.tipo !== 'persona' && nuevaOpcion ? '<option value="__nueva">＋ Añadir opción…</option>' : ''}`;
      select.addEventListener('change', async () => {
        if (select.value !== '__nueva') { cambiar(select.value || null); return; }
        const input = document.createElement('input');
        input.className = 'celda__input';
        input.placeholder = 'Nueva opción';
        select.replaceWith(input);
        input.focus();
        const terminar = async (guardar) => {
          const nombre = input.value.trim();
          if (guardar && nombre) { await nuevaOpcion(prop, nombre); cambiar(nombre); } else input.replaceWith(select);
          select.value = valor || '';
        };
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); terminar(true); } if (e.key === 'Escape') terminar(false); });
        input.addEventListener('blur', () => terminar(true), { once: true });
      });
      envolver.append(select);
      break;
    }
    case 'multiseleccion': {
      const detalles = document.createElement('details');
      detalles.className = 'multi';
      const actuales = new Set(valor || []);
      const pintar = () => {
        detalles.innerHTML = `<summary aria-label="${escapar(prop.nombre)}">${chip(prop, [...actuales]) || '<span class="celda__vacia">—</span>'}</summary>
          <div class="multi__opciones">${(prop.opciones || []).map((o) => `<label><input type="checkbox" value="${escapar(o.nombre)}"${actuales.has(o.nombre) ? ' checked' : ''}> <span class="chip chip--${o.color}">${escapar(o.nombre)}</span></label>`).join('')}
          ${nuevaOpcion ? '<input class="celda__input" placeholder="＋ Nueva opción" data-nueva>' : ''}</div>`;
      };
      pintar();
      detalles.addEventListener('change', (e) => {
        if (!e.target.matches('input[type="checkbox"]')) return;
        if (e.target.checked) actuales.add(e.target.value); else actuales.delete(e.target.value);
        detalles.querySelector('summary').innerHTML = chip(prop, [...actuales]) || '<span class="celda__vacia">—</span>';
        cambiar([...actuales]);
      });
      detalles.addEventListener('keydown', async (e) => {
        if (!e.target.matches('[data-nueva]') || e.key !== 'Enter') return;
        e.preventDefault();
        const nombre = e.target.value.trim();
        if (!nombre) return;
        await nuevaOpcion(prop, nombre);
        actuales.add(nombre);
        cambiar([...actuales]);
      });
      envolver.append(detalles);
      break;
    }
    case 'casilla': {
      const c = document.createElement('input');
      c.type = 'checkbox';
      c.checked = valor === true;
      c.setAttribute('aria-label', prop.nombre);
      c.addEventListener('change', () => cambiar(c.checked));
      envolver.append(c);
      break;
    }
    default: {
      const input = document.createElement('input');
      input.className = 'celda__input';
      input.type = { numero: 'number', fecha: 'date', url: 'url' }[prop.tipo] || 'text';
      input.value = valor ?? '';
      input.setAttribute('aria-label', prop.nombre);
      if (prop.tipo === 'fecha' && valor && valor < hoy()) input.classList.add('fecha--pasada');
      input.addEventListener('change', () => cambiar(input.value === '' ? null : prop.tipo === 'numero' ? Number(input.value) : input.value));
      envolver.append(input);
      if (prop.tipo === 'url' && valor) envolver.insertAdjacentHTML('beforeend', `<a href="${escapar(valor)}" target="_blank" rel="noopener noreferrer" class="celda__abrir" aria-label="Abrir enlace">↗</a>`);
    }
  }
  return envolver;
}

// ── Filtros y orden ──
function cumple(fila, filtro, prop, usuario) {
  const v = fila.propiedades?.[filtro.propiedad];
  const objetivo = filtro.valor === '@yo' ? usuario : filtro.valor;
  const vacio = v == null || v === '' || v === false || (Array.isArray(v) && !v.length);
  switch (filtro.operador) {
    case 'vacio': return vacio;
    case 'no-vacio': return !vacio;
    case 'contiene': return String(Array.isArray(v) ? v.join(' ') : v ?? '').toLowerCase().includes(String(objetivo).toLowerCase());
    case 'no-es': return Array.isArray(v) ? !v.includes(objetivo) : String(v ?? '') !== String(objetivo);
    default:
      if (prop?.tipo === 'casilla') return (v === true) === (objetivo === 'true' || objetivo === 'sí');
      return Array.isArray(v) ? v.includes(objetivo) : String(v ?? '') === String(objetivo);
  }
}

export function filasDeVista(filas, vista, esquema, usuario, busqueda = '') {
  const props = new Map(esquema.propiedades.map((p) => [p.id, p]));
  const q = busqueda.trim().toLowerCase();
  let lista = filas.filter((f) => (vista.filtros || []).every((filtro) => cumple(f, filtro, props.get(filtro.propiedad), usuario)));
  if (q) lista = lista.filter((f) => `${f.titulo} ${identificador(f, { esquema })}`.toLowerCase().includes(q));
  const orden = vista.ordenar;
  if (orden) {
    const prop = props.get(orden.propiedad);
    const clave = (f) => {
      if (orden.propiedad === 'titulo') return f.titulo.toLowerCase();
      if (orden.propiedad === 'editada') return f.editada_en || '';
      const v = f.propiedades?.[orden.propiedad];
      if (prop?.opciones) return prop.opciones.findIndex((o) => o.nombre === v) + 1 || 999;
      return v ?? '';
    };
    lista = [...lista].sort((a, b) => {
      const x = clave(a);
      const y = clave(b);
      const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'es', { numeric: true });
      return orden.sentido === 'desc' ? -r : r;
    });
  }
  return lista;
}

function columnasKanban(prop, personas) {
  if (!prop) return [{ valor: null, nombre: 'Todas' }];
  const opciones = prop.tipo === 'persona' ? personas.map((p) => ({ nombre: p, color: 'gris' })) : prop.opciones || [];
  return [...opciones.map((o) => ({ valor: o.nombre, nombre: o.nombre, color: o.color })), { valor: null, nombre: `Sin ${prop.nombre.toLowerCase()}`, color: 'gris' }];
}

// ── Vista de la base ──
export function pintarBase(raiz, ctx) {
  // ctx: { base, filas, personas, usuario, vistaId, abrirFila, crearFila, guardarFila, guardarEsquema, alCambiarVista }
  let busqueda = '';
  const esquema = () => ctx.base.esquema;
  const vista = () => esquema().vistas.find((v) => v.id === ctx.vistaId) || esquema().vistas[0];
  const props = () => esquema().propiedades;
  const visibles = () => props().filter((p) => !(vista().ocultas || []).includes(p.id));

  async function nuevaOpcion(prop, nombre) {
    const copia = structuredClone(esquema());
    const p = copia.propiedades.find((x) => x.id === prop.id);
    if (!p.opciones.some((o) => o.nombre === nombre)) p.opciones.push({ nombre, color: COLORES[p.opciones.length % COLORES.length], ...(p.tipo === 'estado' ? { grupo: 'pendiente' } : {}) });
    await ctx.guardarEsquema(copia);
  }

  // Guarda y, salvo en la tabla (donde cada celda ya muestra su valor), repinta: en el kanban
  // y la lista la fila puede cambiar de columna o de grupo.
  async function guardar(id, propiedades, extra) {
    await ctx.guardarFila(id, propiedades, extra);
    if (vista().tipo !== 'tabla') pintarCuerpo();
  }

  const controlDe = (fila, prop) => controlPropiedad(prop, fila.propiedades?.[prop.id], {
    personas: ctx.personas,
    nuevaOpcion,
    alCambiar: (v) => guardar(fila.id, { [prop.id]: v }),
  });

  function pintarTabla(cuerpo, filas) {
    const prefijo = esquema().prefijo;
    const columnas = visibles();
    cuerpo.innerHTML = `<div class="tabla-base__scroll"><table class="tabla-base">
      <thead><tr>${prefijo ? '<th class="tabla-base__id">ID</th>' : ''}<th class="tabla-base__titulo">Nombre</th>${columnas.map((p) => `<th>${escapar(p.nombre)}</th>`).join('')}</tr></thead>
      <tbody></tbody></table></div>
      <button type="button" class="base__anadir" data-nueva-fila>＋ Nueva</button>`;
    const tbody = cuerpo.querySelector('tbody');
    for (const fila of filas) {
      const tr = document.createElement('tr');
      tr.dataset.fila = fila.id;
      tr.innerHTML = `${prefijo ? `<td class="tabla-base__id">${escapar(identificador(fila, ctx.base))}</td>` : ''}<td class="tabla-base__titulo"><div class="celda-titulo"><input class="celda__input" value="${escapar(fila.titulo)}" placeholder="Sin título" aria-label="Nombre" data-titulo><button type="button" class="celda-titulo__abrir" data-abrir>Abrir</button></div></td>`;
      for (const p of columnas) {
        const td = document.createElement('td');
        td.append(controlDe(fila, p));
        tr.append(td);
      }
      tbody.append(tr);
    }
    if (!filas.length) tbody.innerHTML = `<tr><td colspan="${columnas.length + (prefijo ? 2 : 1)}" class="tabla-base__vacia">No hay nada en esta vista.</td></tr>`;
    tbody.addEventListener('change', (e) => {
      if (!e.target.matches('[data-titulo]')) return;
      guardar(e.target.closest('tr').dataset.fila, null, { titulo: e.target.value });
    });
    tbody.addEventListener('keydown', (e) => { if (e.target.matches('[data-titulo]') && e.key === 'Enter') e.target.blur(); });
  }

  function tarjeta(fila, { compacta = false, agrupar } = {}) {
    const id = identificador(fila, ctx.base);
    const extra = props().filter((p) => p.id !== agrupar && !(vista().ocultas || []).includes(p.id) && ['seleccion', 'multiseleccion', 'persona', 'fecha', 'estado'].includes(p.tipo));
    const chips = extra.map((p) => chip(p, fila.propiedades?.[p.id])).filter(Boolean).join('');
    if (compacta) {
      const prioridad = fila.propiedades?.prioridad;
      const estado = props().find((p) => p.tipo === 'estado');
      return `<li class="fila-lista" data-fila="${escapar(fila.id)}" tabindex="0">
        ${prioridad ? `<span class="fila-lista__prioridad" title="${escapar(prioridad)}">${ICONO_PRIORIDAD[prioridad] || ''}</span>` : '<span class="fila-lista__prioridad"></span>'}
        ${id ? `<span class="fila-lista__id">${escapar(id)}</span>` : ''}
        ${estado && agrupar !== estado.id ? chip(estado, fila.propiedades?.[estado.id]) : ''}
        <span class="fila-lista__titulo">${escapar(fila.titulo || 'Sin título')}</span>
        <span class="fila-lista__chips">${extra.filter((p) => p.id !== 'prioridad' && p.tipo !== 'estado').map((p) => chip(p, fila.propiedades?.[p.id])).join('')}</span>
      </li>`;
    }
    return `<li class="tarjeta-base" data-fila="${escapar(fila.id)}" draggable="true" tabindex="0">
      ${id ? `<span class="tarjeta-base__id">${escapar(id)}</span>` : ''}
      <span class="tarjeta-base__titulo">${escapar(fila.icono ? `${fila.icono} ` : '')}${escapar(fila.titulo || 'Sin título')}</span>
      ${chips ? `<span class="tarjeta-base__chips">${chips}</span>` : ''}
    </li>`;
  }

  function pintarKanban(cuerpo, filas) {
    const prop = props().find((p) => p.id === vista().agrupar);
    const columnas = columnasKanban(prop, ctx.personas);
    cuerpo.innerHTML = `<div class="kanban-base">${columnas.map((c) => {
      const suyas = prop ? filas.filter((f) => (f.propiedades?.[prop.id] ?? null) === c.valor || (c.valor === null && !columnas.some((x) => x.valor && x.valor === f.propiedades?.[prop.id]))) : filas;
      if (c.valor === null && prop && !suyas.length) return '';
      return `<section class="kanban-base__columna" data-valor="${escapar(c.valor ?? '')}">
        <h3><span class="chip chip--${c.color || 'gris'}">${escapar(c.nombre)}</span> <span class="kanban-base__num">${suyas.length}</span></h3>
        <ul>${suyas.map((f) => tarjeta(f, { agrupar: prop?.id })).join('')}</ul>
        <button type="button" class="base__anadir" data-nueva-fila data-en="${escapar(c.valor ?? '')}">＋ Nueva</button>
      </section>`;
    }).join('')}</div>`;
    let arrastrada = null;
    cuerpo.addEventListener('dragstart', (e) => {
      const t = e.target.closest?.('.tarjeta-base');
      if (!t) return;
      arrastrada = t.dataset.fila;
      t.classList.add('tarjeta-base--arrastrando');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', arrastrada);
    });
    cuerpo.addEventListener('dragover', (e) => {
      const col = e.target.closest('.kanban-base__columna');
      if (!arrastrada || !col) return;
      e.preventDefault();
      cuerpo.querySelectorAll('.kanban-base__columna--sobre').forEach((c) => c !== col && c.classList.remove('kanban-base__columna--sobre'));
      col.classList.add('kanban-base__columna--sobre');
    });
    cuerpo.addEventListener('drop', (e) => {
      const col = e.target.closest('.kanban-base__columna');
      if (!arrastrada || !col || !prop) return;
      e.preventDefault();
      guardar(arrastrada, { [prop.id]: col.dataset.valor || null });
    });
    cuerpo.addEventListener('dragend', () => {
      arrastrada = null;
      cuerpo.querySelectorAll('.kanban-base__columna--sobre, .tarjeta-base--arrastrando').forEach((c) => c.classList.remove('kanban-base__columna--sobre', 'tarjeta-base--arrastrando'));
    });
  }

  function pintarLista(cuerpo, filas) {
    const estado = props().find((p) => p.tipo === 'estado');
    const grupos = estado ? columnasKanban(estado, ctx.personas).map((c) => ({ ...c, filas: filas.filter((f) => (f.propiedades?.[estado.id] ?? null) === c.valor) })).filter((g) => g.filas.length) : [{ nombre: '', filas }];
    cuerpo.innerHTML = filas.length ? grupos.map((g) => `<section class="lista-base__grupo">
      ${g.nombre ? `<h3><span class="chip chip--${g.color || 'gris'}">${escapar(g.nombre)}</span> <span class="kanban-base__num">${g.filas.length}</span></h3>` : ''}
      <ul class="lista-base">${g.filas.map((f) => tarjeta(f, { compacta: true, agrupar: estado?.id })).join('')}</ul></section>`).join('') + '<button type="button" class="base__anadir" data-nueva-fila>＋ Nueva</button>'
      : '<p class="tabla-base__vacia">No hay nada en esta vista.</p><button type="button" class="base__anadir" data-nueva-fila>＋ Nueva</button>';
  }

  function pintarCuerpo() {
    const cuerpo = raiz.querySelector('[data-cuerpo-base]');
    const nuevo = cuerpo.cloneNode(false);
    cuerpo.replaceWith(nuevo);
    const v = vista();
    const filas = filasDeVista(ctx.filas, v, esquema(), ctx.usuario, busqueda);
    raiz.querySelector('[data-num-filas]').textContent = `${filas.length} de ${ctx.filas.length}`;
    if (v.tipo === 'kanban') pintarKanban(nuevo, filas);
    else if (v.tipo === 'lista') pintarLista(nuevo, filas);
    else pintarTabla(nuevo, filas);
    nuevo.addEventListener('click', async (e) => {
      const nueva = e.target.closest('[data-nueva-fila]');
      if (nueva) {
        const valores = {};
        // Las nuevas nacen ya con lo que pide la vista: su columna y sus filtros «es».
        if (v.tipo === 'kanban' && v.agrupar && nueva.dataset.en) valores[v.agrupar] = nueva.dataset.en;
        for (const f of v.filtros || []) if (f.operador === 'es' && !(f.propiedad in valores)) {
          const p = props().find((x) => x.id === f.propiedad);
          valores[f.propiedad] = p?.tipo === 'multiseleccion' ? [f.valor] : f.valor === '@yo' ? ctx.usuario : f.valor;
        }
        ctx.crearFila(valores);
        return;
      }
      const abrir = e.target.closest('[data-abrir]') || (!e.target.closest('a, input, select, details, button') && e.target.closest('.tarjeta-base, .fila-lista'));
      if (abrir) ctx.abrirFila((abrir.closest('[data-fila]')).dataset.fila);
    });
    nuevo.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.matches('.tarjeta-base, .fila-lista')) ctx.abrirFila(e.target.dataset.fila);
    });
  }

  function pintarTodo() {
    const v = vista();
    raiz.innerHTML = `
      <div class="base__barra">
        <div class="base__vistas" role="tablist" aria-label="Vistas">
          ${esquema().vistas.map((x) => `<button type="button" role="tab" class="base__vista" aria-selected="${x.id === v.id}" data-vista-id="${escapar(x.id)}">${{ tabla: '▦', kanban: '▥', lista: '☰' }[x.tipo]} ${escapar(x.nombre)}</button>`).join('')}
          <button type="button" class="base__vista base__vista--mas" data-nueva-vista aria-label="Añadir vista">＋</button>
        </div>
        <div class="base__acciones">
          <input type="search" class="base__buscar" placeholder="Buscar" aria-label="Buscar en la base" data-buscar-base value="${escapar(busqueda)}">
          <span class="base__num" data-num-filas></span>
          <button type="button" class="btn btn--ghost" data-config-vista>Vista</button>
          <button type="button" class="btn btn--ghost" data-config-propiedades>Propiedades</button>
          <button type="button" class="btn btn--amber" data-nueva-fila-barra>Nueva <kbd>C</kbd></button>
        </div>
      </div>
      <div class="base__cuerpo" data-cuerpo-base></div>`;
    raiz.querySelectorAll('[data-vista-id]').forEach((b) => b.addEventListener('click', () => { ctx.vistaId = b.dataset.vistaId; ctx.alCambiarVista?.(ctx.vistaId); pintarTodo(); }));
    raiz.querySelector('[data-nueva-vista]').addEventListener('click', async () => {
      const copia = structuredClone(esquema());
      const nueva = { id: nuevoId(), nombre: 'Vista nueva', tipo: 'tabla' };
      copia.vistas.push(nueva);
      await ctx.guardarEsquema(copia);
      ctx.vistaId = nueva.id;
      pintarTodo();
      dialogoVista();
    });
    raiz.querySelector('[data-buscar-base]').addEventListener('input', (e) => { busqueda = e.target.value; pintarCuerpo(); });
    raiz.querySelector('[data-config-vista]').addEventListener('click', dialogoVista);
    raiz.querySelector('[data-config-propiedades]').addEventListener('click', dialogoPropiedades);
    raiz.querySelector('[data-nueva-fila-barra]').addEventListener('click', () => raiz.querySelector('[data-nueva-fila]')?.click());
    pintarCuerpo();
  }

  // ── Diálogos ──
  function dialogo(titulo, cuerpo, alGuardar, { borrar } = {}) {
    const d = document.createElement('dialog');
    d.className = 'dialogo dialogo--ancho';
    d.innerHTML = `<form method="dialog"><div class="dialogo__cabecera"><h2>${escapar(titulo)}</h2><button type="button" class="dialogo__cerrar" data-cerrar aria-label="Cerrar">×</button></div>
      <div class="dialogo__cuerpo">${cuerpo}</div>
      <div class="dialogo__pie">${borrar ? `<button type="button" class="boton-texto dialogo__borrar" data-borrar>${escapar(borrar)}</button>` : ''}<p class="error" data-error hidden></p><button type="button" class="btn btn--ghost" data-cerrar>Cancelar</button><button type="submit" class="btn btn--amber">Guardar</button></div></form>`;
    document.body.append(d);
    d.addEventListener('close', () => d.remove());
    d.querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', () => d.close()));
    d.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await alGuardar(d);
        d.close();
        pintarTodo();
      } catch (error) {
        const p = d.querySelector('[data-error]');
        p.textContent = error.message;
        p.hidden = false;
      }
    });
    d.showModal();
    return d;
  }

  function dialogoVista() {
    const v = vista();
    const agrupables = props().filter((p) => ['seleccion', 'estado', 'persona'].includes(p.tipo));
    const opcionesProp = (sel, incluirFijas) => `${incluirFijas ? `<option value="">Sin orden</option><option value="titulo"${sel === 'titulo' ? ' selected' : ''}>Nombre</option><option value="editada"${sel === 'editada' ? ' selected' : ''}>Última edición</option>` : ''}${props().map((p) => `<option value="${escapar(p.id)}"${p.id === sel ? ' selected' : ''}>${escapar(p.nombre)}</option>`).join('')}`;
    const filaFiltro = (f = {}) => `<div class="filtro-vista" data-filtro>
      <select data-f-prop aria-label="Propiedad">${opcionesProp(f.propiedad, false)}</select>
      <select data-f-op aria-label="Condición">${Object.entries(OPERADORES).map(([k, n]) => `<option value="${k}"${k === f.operador ? ' selected' : ''}>${n}</option>`).join('')}</select>
      <input data-f-valor aria-label="Valor" value="${escapar(f.valor ?? '')}" placeholder="valor (@yo = quien mira)">
      <button type="button" class="boton-texto" data-quitar-filtro aria-label="Quitar filtro">Quitar</button></div>`;
    const d = dialogo('Configurar la vista', `
      <label class="campo">Nombre<input name="nombre" value="${escapar(v.nombre)}" maxlength="60" required></label>
      <div class="dos-campos">
        <label class="campo">Tipo<select name="tipo">${['tabla', 'kanban', 'lista'].map((t) => `<option value="${t}"${t === v.tipo ? ' selected' : ''}>${{ tabla: 'Tabla', kanban: 'Kanban', lista: 'Lista' }[t]}</option>`).join('')}</select></label>
        <label class="campo">Agrupar el kanban por<select name="agrupar">${agrupables.map((p) => `<option value="${escapar(p.id)}"${p.id === v.agrupar ? ' selected' : ''}>${escapar(p.nombre)}</option>`).join('') || '<option value="">(no hay propiedades de selección)</option>'}</select></label>
      </div>
      <div class="dos-campos">
        <label class="campo">Ordenar por<select name="ordenar">${opcionesProp(v.ordenar?.propiedad, true)}</select></label>
        <label class="campo">Sentido<select name="sentido"><option value="asc">Ascendente</option><option value="desc"${v.ordenar?.sentido === 'desc' ? ' selected' : ''}>Descendente</option></select></label>
      </div>
      <fieldset class="grupo"><legend>Filtros</legend><div data-filtros>${(v.filtros || []).map(filaFiltro).join('')}</div><button type="button" class="boton-texto" data-anadir-filtro>＋ Añadir filtro</button></fieldset>
      <fieldset class="grupo"><legend>Propiedades que se ven</legend><div class="casillas">${props().map((p) => `<label><input type="checkbox" name="visible" value="${escapar(p.id)}"${(v.ocultas || []).includes(p.id) ? '' : ' checked'}> ${escapar(p.nombre)}</label>`).join('')}</div></fieldset>`,
    async (dlg) => {
      const f = dlg.querySelector('form');
      const copia = structuredClone(esquema());
      const x = copia.vistas.find((y) => y.id === v.id);
      x.nombre = f.nombre.value.trim() || 'Vista';
      x.tipo = f.tipo.value;
      if (x.tipo === 'kanban') x.agrupar = f.agrupar.value; else delete x.agrupar;
      if (f.ordenar.value) x.ordenar = { propiedad: f.ordenar.value, sentido: f.sentido.value }; else delete x.ordenar;
      x.filtros = [...dlg.querySelectorAll('[data-filtro]')].map((el) => ({ propiedad: el.querySelector('[data-f-prop]').value, operador: el.querySelector('[data-f-op]').value, valor: el.querySelector('[data-f-valor]').value.trim() }));
      const visibles = new Set([...f.querySelectorAll('[name="visible"]:checked')].map((c) => c.value));
      x.ocultas = props().filter((p) => !visibles.has(p.id)).map((p) => p.id);
      await ctx.guardarEsquema(copia);
    }, { borrar: esquema().vistas.length > 1 ? 'Borrar esta vista' : null });
    d.querySelector('[data-anadir-filtro]').addEventListener('click', () => d.querySelector('[data-filtros]').insertAdjacentHTML('beforeend', filaFiltro()));
    d.addEventListener('click', (e) => { if (e.target.closest('[data-quitar-filtro]')) e.target.closest('[data-filtro]').remove(); });
    d.querySelector('[data-borrar]')?.addEventListener('click', async () => {
      const copia = structuredClone(esquema());
      copia.vistas = copia.vistas.filter((y) => y.id !== v.id);
      await ctx.guardarEsquema(copia);
      ctx.vistaId = copia.vistas[0].id;
      d.close();
      pintarTodo();
    });
  }

  function dialogoPropiedades() {
    const filaOpcion = (o = { nombre: '', color: 'gris' }) => `<div class="opcion-prop" data-opcion><input data-o-nombre value="${escapar(o.nombre)}" placeholder="Opción" aria-label="Nombre de la opción"><select data-o-color aria-label="Color">${COLORES.map((c) => `<option value="${c}"${c === o.color ? ' selected' : ''}>${NOMBRES_COLOR[c]}</option>`).join('')}</select>${o.grupo ? `<select data-o-grupo aria-label="Grupo"><option value="pendiente">Pendiente</option><option value="en-curso"${o.grupo === 'en-curso' ? ' selected' : ''}>En curso</option><option value="hecho"${o.grupo === 'hecho' ? ' selected' : ''}>Hecho</option></select>` : ''}<button type="button" class="boton-texto" data-quitar-opcion aria-label="Quitar opción">×</button></div>`;
    const filaProp = (p) => `<div class="prop-editor" data-prop="${escapar(p.id)}">
      <div class="prop-editor__cabeza">
        <input data-p-nombre value="${escapar(p.nombre)}" aria-label="Nombre de la propiedad" maxlength="80">
        <select data-p-tipo aria-label="Tipo">${Object.entries(NOMBRES_TIPO).map(([k, n]) => `<option value="${k}"${k === p.tipo ? ' selected' : ''}>${n}</option>`).join('')}</select>
        <button type="button" class="boton-texto" data-quitar-prop>Borrar</button>
      </div>
      <div class="prop-editor__opciones" data-opciones ${['seleccion', 'multiseleccion', 'estado'].includes(p.tipo) ? '' : 'hidden'}>
        ${(p.opciones || []).map((o) => filaOpcion(p.tipo === 'estado' ? { grupo: 'pendiente', ...o } : o)).join('')}
        <button type="button" class="boton-texto" data-anadir-opcion>＋ Opción</button>
      </div></div>`;
    const d = dialogo('Propiedades', `<p class="dialogo__nota">Si borras una propiedad o una opción, las filas pierden ese valor al guardarlas de nuevo.</p><div data-props>${props().map(filaProp).join('')}</div><button type="button" class="boton-texto" data-anadir-prop>＋ Añadir propiedad</button>`, async (dlg) => {
      const copia = structuredClone(esquema());
      copia.propiedades = [...dlg.querySelectorAll('[data-prop]')].map((el) => {
        const tipo = el.querySelector('[data-p-tipo]').value;
        const p = { id: el.dataset.prop, nombre: el.querySelector('[data-p-nombre]').value.trim() || 'Sin nombre', tipo };
        if (['seleccion', 'multiseleccion', 'estado'].includes(tipo)) {
          p.opciones = [...el.querySelectorAll('[data-opcion]')].map((o) => ({ nombre: o.querySelector('[data-o-nombre]').value.trim(), color: o.querySelector('[data-o-color]').value, ...(tipo === 'estado' ? { grupo: o.querySelector('[data-o-grupo]')?.value || 'pendiente' } : {}) })).filter((o) => o.nombre);
        }
        return p;
      });
      await ctx.guardarEsquema(copia);
    });
    d.querySelector('[data-anadir-prop]').addEventListener('click', () => {
      d.querySelector('[data-props]').insertAdjacentHTML('beforeend', filaProp({ id: nuevoId(), nombre: 'Nueva propiedad', tipo: 'texto' }));
      d.querySelector('[data-props]').lastElementChild.querySelector('[data-p-nombre]').select();
    });
    d.addEventListener('change', (e) => {
      if (!e.target.matches('[data-p-tipo]')) return;
      const caja = e.target.closest('[data-prop]').querySelector('[data-opciones]');
      caja.hidden = !['seleccion', 'multiseleccion', 'estado'].includes(e.target.value);
    });
    d.addEventListener('click', (e) => {
      if (e.target.closest('[data-quitar-prop]')) e.target.closest('[data-prop]').remove();
      if (e.target.closest('[data-quitar-opcion]')) e.target.closest('[data-opcion]').remove();
      if (e.target.closest('[data-anadir-opcion]')) {
        const tipo = e.target.closest('[data-prop]').querySelector('[data-p-tipo]').value;
        e.target.closest('[data-anadir-opcion]').insertAdjacentHTML('beforebegin', filaOpcion({ nombre: '', color: 'gris', ...(tipo === 'estado' ? { grupo: 'pendiente' } : {}) }));
      }
    });
  }

  // «C» crea una fila nueva, como en Linear (fuera de campos de texto).
  const teclas = (e) => {
    if (!raiz.isConnected) { document.removeEventListener('keydown', teclas); return; }
    if (e.key.toLowerCase() !== 'c' || e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input, textarea, select, [contenteditable="true"], dialog')) return;
    e.preventDefault();
    raiz.querySelector('[data-nueva-fila]')?.click();
  };
  document.addEventListener('keydown', teclas);

  pintarTodo();
  return {
    actualizar(cambios) { Object.assign(ctx, cambios); pintarCuerpo(); },
    repintar(cambios) { Object.assign(ctx, cambios); pintarTodo(); },
    destruir() { document.removeEventListener('keydown', teclas); },
    nuevaOpcion,
  };
}

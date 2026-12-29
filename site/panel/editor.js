// Editor de bloques del espacio, al estilo de Notion: cada bloque es un párrafo editable.
// «/» abre el menú de bloques, los atajos de Markdown («# », «- », «[] », «> », «```»…)
// cambian el tipo, Intro parte el bloque, Retroceso al principio lo une con el anterior,
// Tab/Mayús+Tab sangran las listas y al seleccionar texto sale la barra de formato.
import { verEnHoja } from './ajuste.js';
import { escapar, normalizar } from './util.js';

export const TIPOS = [
  { tipo: 'parrafo', nombre: 'Texto', icono: 'T', atajo: '' },
  { tipo: 'h1', nombre: 'Título 1', icono: 'H1', atajo: '#', alias: 'heading titulo encabezado' },
  { tipo: 'h2', nombre: 'Título 2', icono: 'H2', atajo: '##', alias: 'heading titulo encabezado' },
  { tipo: 'h3', nombre: 'Título 3', icono: 'H3', atajo: '###', alias: 'heading titulo encabezado' },
  { tipo: 'lista', nombre: 'Lista', icono: '•', atajo: '-', alias: 'bullet vinetas' },
  { tipo: 'numerada', nombre: 'Lista numerada', icono: '1.', atajo: '1.', alias: 'numbered' },
  { tipo: 'tarea', nombre: 'Lista de tareas', icono: '☐', atajo: '[]', alias: 'todo check casilla' },
  { tipo: 'cita', nombre: 'Cita', icono: '❝', atajo: '>', alias: 'quote' },
  { tipo: 'aviso', nombre: 'Aviso', icono: '💡', atajo: '!', alias: 'callout nota destacado' },
  { tipo: 'codigo', nombre: 'Código', icono: '</>', atajo: '```', alias: 'code' },
  { tipo: 'separador', nombre: 'Separador', icono: '—', atajo: '---', alias: 'divider linea hr' },
  { tipo: 'subpagina', nombre: 'Subpágina', icono: '📄', atajo: '', alias: 'page pagina' },
];
const ATAJOS = { '#': 'h1', '##': 'h2', '###': 'h3', '-': 'lista', '*': 'lista', '1.': 'numerada', '[]': 'tarea', '[ ]': 'tarea', '>': 'cita', '!': 'aviso', '```': 'codigo' };
const LISTAS = new Set(['lista', 'numerada', 'tarea']);
const PERMITIDAS = { B: [], STRONG: [], I: [], EM: [], U: [], S: [], STRIKE: [], DEL: [], CODE: [], A: ['href'], BR: [] };

// Limpia el HTML en el navegador antes de pintarlo (el servidor ya lo limpió al guardar).
export function htmlSeguro(html) {
  const plantilla = document.createElement('template');
  plantilla.innerHTML = String(html || '');
  const limpiar = (nodo) => {
    for (const hijo of [...nodo.childNodes]) {
      if (hijo.nodeType === Node.TEXT_NODE) continue;
      if (hijo.nodeType !== Node.ELEMENT_NODE || !(hijo.tagName in PERMITIDAS)) {
        if (hijo.nodeType === Node.ELEMENT_NODE) { limpiar(hijo); hijo.replaceWith(...hijo.childNodes); } else hijo.remove();
        continue;
      }
      for (const atributo of [...hijo.attributes]) if (!PERMITIDAS[hijo.tagName].includes(atributo.name)) hijo.removeAttribute(atributo.name);
      if (hijo.tagName === 'A') {
        const href = hijo.getAttribute('href') || '';
        if (!/^(https?:\/\/|#)/i.test(href)) hijo.removeAttribute('href');
        else if (/^https?:/i.test(href)) { hijo.target = '_blank'; hijo.rel = 'noopener noreferrer'; }
      }
      limpiar(hijo);
    }
  };
  limpiar(plantilla.content);
  const div = document.createElement('div');
  div.append(plantilla.content);
  return div.innerHTML;
}

const nuevoId = () => Math.random().toString(36).slice(2, 10);
const placeholder = { parrafo: 'Escribe o pulsa «/» para elegir un bloque', h1: 'Título 1', h2: 'Título 2', h3: 'Título 3', lista: 'Lista', numerada: 'Lista', tarea: 'Tarea', cita: 'Cita', aviso: 'Aviso', codigo: 'Código' };

export function crearEditor(contenedor, { bloques, alCambiar, paginas = () => new Map(), crearSubpagina, abrir }) {
  let menu = null;
  let barra = null;

  const editable = (fila) => fila?.querySelector('[data-texto]');

  function pintarBloque(b) {
    const fila = document.createElement('div');
    fila.className = `bloque bloque--${b.tipo}`;
    fila.dataset.id = b.id || nuevoId();
    fila.dataset.tipo = b.tipo;
    fila.dataset.nivel = b.nivel || 0;
    fila.style.setProperty('--nivel', b.nivel || 0);
    const asa = '<button type="button" class="bloque__asa" draggable="true" data-asa aria-label="Mover o cambiar el bloque" title="Arrastra para mover · clic para opciones">⋮⋮</button>';
    if (b.tipo === 'separador') {
      fila.innerHTML = `${asa}<hr class="bloque__hr" tabindex="0" data-texto>`;
      return fila;
    }
    if (b.tipo === 'subpagina') {
      const p = paginas().get(b.pagina);
      fila.dataset.pagina = b.pagina;
      fila.innerHTML = `${asa}<a class="bloque__subpagina" href="#espacio/${escapar(b.pagina)}" data-texto tabindex="0"><span>${escapar(p?.icono || '📄')}</span> <span>${escapar(p?.titulo || 'Sin título')}</span></a>`;
      return fila;
    }
    let previo = '';
    if (b.tipo === 'tarea') previo = `<input type="checkbox" class="bloque__casilla" data-casilla aria-label="Hecha"${b.hecha ? ' checked' : ''}>`;
    if (b.tipo === 'lista') previo = '<span class="bloque__vineta" aria-hidden="true"></span>';
    if (b.tipo === 'numerada') previo = '<span class="bloque__numero" aria-hidden="true"></span>';
    if (b.tipo === 'aviso') previo = `<button type="button" class="bloque__icono" data-icono-aviso aria-label="Cambiar icono">${escapar(b.icono || '💡')}</button>`;
    const etiqueta = b.tipo === 'codigo' ? 'pre' : 'div';
    fila.innerHTML = `${asa}${previo}<${etiqueta} class="bloque__texto" contenteditable="true" spellcheck="${b.tipo === 'codigo' ? 'false' : 'true'}" data-texto data-placeholder="${escapar(placeholder[b.tipo] || '')}"></${etiqueta}>`;
    const texto = editable(fila);
    if (b.tipo === 'codigo') texto.textContent = new DOMParser().parseFromString(`<p>${b.texto || ''}</p>`, 'text/html').body.textContent;
    else texto.innerHTML = htmlSeguro(b.texto);
    if (b.tipo === 'tarea' && b.hecha) fila.classList.add('bloque--hecha');
    return fila;
  }

  function numerar() {
    let n = 0;
    let nivelPrevio = -1;
    const contadores = [];
    for (const fila of contenedor.children) {
      if (fila.dataset.tipo !== 'numerada') { contadores.length = 0; nivelPrevio = -1; continue; }
      const nivel = Number(fila.dataset.nivel) || 0;
      if (nivel > nivelPrevio) contadores[nivel] = 0;
      contadores.length = nivel + 1;
      n = (contadores[nivel] || 0) + 1;
      contadores[nivel] = n;
      nivelPrevio = nivel;
      fila.querySelector('.bloque__numero').textContent = `${n}.`;
    }
  }

  function leerBloques() {
    return [...contenedor.children].map((fila) => {
      const tipo = fila.dataset.tipo;
      const b = { id: fila.dataset.id, tipo };
      if (tipo === 'separador') return b;
      if (tipo === 'subpagina') return { ...b, pagina: fila.dataset.pagina };
      const texto = editable(fila);
      if (tipo === 'codigo') b.texto = escapar(texto.textContent);
      // Sin las etiquetas vacías que dejan las negritas al partir un bloque.
      else b.texto = texto.innerHTML.replace(/<(b|i|u|s|code|strong|em)><\/\1>/g, '').replace(/<br>$/, '');
      if (LISTAS.has(tipo)) b.nivel = Number(fila.dataset.nivel) || 0;
      if (tipo === 'tarea') b.hecha = fila.querySelector('[data-casilla]').checked;
      if (tipo === 'aviso') b.icono = fila.querySelector('[data-icono-aviso]').textContent;
      return b;
    });
  }

  let temporizador = null;
  const cambiado = () => {
    numerar();
    clearTimeout(temporizador);
    temporizador = setTimeout(() => alCambiar(leerBloques()), 700);
  };
  const guardarYa = () => {
    if (!temporizador) return;
    clearTimeout(temporizador);
    temporizador = null;
    alCambiar(leerBloques());
  };

  function pintar(lista) {
    contenedor.replaceChildren(...(lista.length ? lista : [{ id: nuevoId(), tipo: 'parrafo', texto: '' }]).map(pintarBloque));
    numerar();
  }

  // ── Cursor ──
  function enfocar(fila, posicion = 'fin') {
    const el = editable(fila);
    if (!el) return;
    el.focus();
    if (!el.isContentEditable) return;
    const sel = getSelection();
    const rango = document.createRange();
    if (typeof posicion === 'number') {
      // Coloca el cursor a «posicion» caracteres del principio.
      const paseo = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let resto = posicion;
      let nodo;
      while ((nodo = paseo.nextNode())) {
        if (resto <= nodo.length) { rango.setStart(nodo, resto); rango.collapse(true); sel.removeAllRanges(); sel.addRange(rango); return; }
        resto -= nodo.length;
      }
    }
    rango.selectNodeContents(el);
    rango.collapse(posicion === 'inicio');
    sel.removeAllRanges();
    sel.addRange(rango);
  }

  function caretEn(el) {
    const sel = getSelection();
    if (!sel.rangeCount) return { inicio: false, fin: false, offset: 0 };
    const r = sel.getRangeAt(0);
    const antes = document.createRange();
    antes.selectNodeContents(el);
    antes.setEnd(r.startContainer, r.startOffset);
    const despues = document.createRange();
    despues.selectNodeContents(el);
    despues.setStart(r.endContainer, r.endOffset);
    const offset = antes.toString().length;
    return { inicio: r.collapsed && offset === 0, fin: r.collapsed && despues.toString().length === 0 && !despues.cloneContents().querySelector?.('br:not(:last-child)'), offset, colapsado: r.collapsed };
  }

  function insertarDespues(fila, bloque) {
    const nueva = pintarBloque(bloque);
    fila.after(nueva);
    numerar();
    return nueva;
  }

  function cambiarTipo(fila, tipo, extra = {}) {
    const actual = leerBloques().find((b) => b.id === fila.dataset.id) || {};
    let texto = actual.texto || '';
    if (tipo === 'codigo' && fila.dataset.tipo !== 'codigo') texto = escapar(editable(fila)?.textContent || '');
    if (fila.dataset.tipo === 'codigo' && tipo !== 'codigo') texto = escapar(new DOMParser().parseFromString(`<p>${texto}</p>`, 'text/html').body.textContent);
    const nueva = pintarBloque({ ...actual, tipo, texto, nivel: LISTAS.has(tipo) ? actual.nivel || 0 : 0, ...extra });
    fila.replaceWith(nueva);
    numerar();
    if (tipo === 'separador') {
      const siguiente = nueva.nextElementSibling || insertarDespues(nueva, { id: nuevoId(), tipo: 'parrafo', texto: '' });
      enfocar(siguiente, 'inicio');
    } else enfocar(nueva, 'fin');
    cambiado();
    return nueva;
  }

  // ── Menú «/» y menú del asa ──
  function cerrarMenu() {
    menu?.remove();
    menu = null;
  }

  function abrirMenu(fila, { filtro = '', modo = 'barra' } = {}) {
    cerrarMenu();
    menu = document.createElement('div');
    menu.className = 'menu-bloques';
    menu.setAttribute('role', 'listbox');
    const opciones = () => {
      // Sin tildes: «/titulo» y «/título» encuentran lo mismo; también vale el atajo («/h2», «/todo»…).
      const f = normalizar(filtro);
      const tipos = TIPOS.filter((t) => !f || normalizar(`${t.nombre} ${t.tipo} ${t.alias || ''}`).includes(f));
      const extra = modo === 'asa' ? [{ accion: 'duplicar', nombre: 'Duplicar', icono: '⧉' }, { accion: 'borrar', nombre: 'Borrar', icono: '🗑' }] : [];
      return [...tipos, ...extra];
    };
    let activo = 0;
    const pintarMenu = () => {
      const lista = opciones();
      activo = Math.min(activo, Math.max(0, lista.length - 1));
      menu.innerHTML = (modo === 'asa' ? '<p class="menu-bloques__titulo">Convertir en</p>' : '')
        + (lista.length ? lista.map((o, i) => `<button type="button" role="option" class="menu-bloques__opcion" aria-selected="${i === activo}" data-i="${i}"><span class="menu-bloques__icono">${escapar(o.icono)}</span>${escapar(o.nombre)}${o.atajo ? `<kbd>${escapar(o.atajo)}</kbd>` : ''}</button>`).join('') : '<p class="menu-bloques__vacio">Sin resultados</p>');
      verEnHoja(menu.querySelector('[aria-selected="true"]'));
    };
    const elegir = async (i) => {
      const o = opciones()[i];
      if (!o) return;
      if (modo === 'barra') {
        // Quita el «/filtro» que se escribió, justo antes del cursor.
        const sel = getSelection();
        const largo = filtro.length + 1;
        const r = sel.rangeCount ? sel.getRangeAt(0) : null;
        const nodo = r?.startContainer;
        if (nodo?.nodeType === Node.TEXT_NODE && r.startOffset >= largo && nodo.data.slice(r.startOffset - largo, r.startOffset) === `/${filtro}`) {
          nodo.deleteData(r.startOffset - largo, largo);
        }
      }
      cerrarMenu();
      if (o.accion === 'borrar') return borrarBloque(fila);
      if (o.accion === 'duplicar') {
        const b = leerBloques().find((x) => x.id === fila.dataset.id);
        enfocar(insertarDespues(fila, { ...b, id: nuevoId() }));
        return cambiado();
      }
      if (o.tipo === 'subpagina') {
        const pagina = await crearSubpagina?.();
        if (!pagina) return;
        const vacio = !editable(fila)?.textContent.trim() && fila.dataset.tipo === 'parrafo';
        const bloque = { id: nuevoId(), tipo: 'subpagina', pagina: pagina.id };
        if (vacio) fila.replaceWith(pintarBloque(bloque)); else insertarDespues(fila, bloque);
        guardarYa();
        alCambiar(leerBloques());
        abrir?.(pagina.id);
        return;
      }
      cambiarTipo(fila, o.tipo);
    };
    menu.addEventListener('mousedown', (e) => e.preventDefault());
    menu.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) elegir(Number(b.dataset.i)); });
    menu.teclas = (e) => {
      const n = opciones().length;
      if (e.key === 'ArrowDown') { activo = (activo + 1) % Math.max(n, 1); pintarMenu(); return true; }
      if (e.key === 'ArrowUp') { activo = (activo - 1 + n) % Math.max(n, 1); pintarMenu(); return true; }
      if (e.key === 'Enter') {
        if (!n) { cerrarMenu(); return false; }
        elegir(activo);
        return true;
      }
      if (e.key === 'Escape') { cerrarMenu(); return true; }
      return false;
    };
    menu.filtrar = (f) => { filtro = f; activo = 0; pintarMenu(); if (!opciones().length && f.length > 12) cerrarMenu(); };
    menu.fila = fila;
    menu.modo = modo;
    pintarMenu();
    document.body.append(menu);
    const caja = (modo === 'asa' ? fila.querySelector('[data-asa]') : editable(fila)).getBoundingClientRect();
    const alto = Math.min(menu.offsetHeight, 320);
    const arriba = caja.bottom + alto + 8 > innerHeight;
    menu.style.left = `${Math.max(8, Math.min(caja.left, innerWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${arriba ? Math.max(8, caja.top - alto - 4) : caja.bottom + 4}px`;
  }

  function borrarBloque(fila) {
    const anterior = fila.previousElementSibling;
    const siguiente = fila.nextElementSibling;
    fila.remove();
    if (!contenedor.children.length) contenedor.append(pintarBloque({ id: nuevoId(), tipo: 'parrafo', texto: '' }));
    enfocar(anterior || siguiente || contenedor.firstElementChild, 'fin');
    cambiado();
  }

  // ── Barra de formato al seleccionar ──
  function cerrarBarra() {
    barra?.remove();
    barra = null;
  }

  function abrirBarra() {
    const sel = getSelection();
    if (!sel.rangeCount || sel.isCollapsed) return cerrarBarra();
    const el = sel.anchorNode?.parentElement?.closest('[data-texto]');
    if (!el || !contenedor.contains(el) || el.tagName === 'PRE') return cerrarBarra();
    const caja = sel.getRangeAt(0).getBoundingClientRect();
    if (!barra) {
      barra = document.createElement('div');
      barra.className = 'barra-formato';
      barra.innerHTML = `
        <button type="button" data-cmd="bold" title="Negrita (Ctrl+B)"><b>B</b></button>
        <button type="button" data-cmd="italic" title="Cursiva (Ctrl+I)"><i>I</i></button>
        <button type="button" data-cmd="underline" title="Subrayado (Ctrl+U)"><u>U</u></button>
        <button type="button" data-cmd="strikeThrough" title="Tachado"><s>S</s></button>
        <button type="button" data-cmd="code" title="Código (Ctrl+E)"><code>&lt;/&gt;</code></button>
        <button type="button" data-cmd="link" title="Enlace (Ctrl+K)">🔗</button>
        <form class="barra-formato__enlace" data-form-enlace hidden><input type="url" placeholder="https://…" aria-label="Dirección del enlace" required><button type="submit">OK</button></form>`;
      barra.addEventListener('mousedown', (e) => { if (!e.target.closest('input')) e.preventDefault(); });
      barra.addEventListener('click', (e) => {
        const b = e.target.closest('[data-cmd]');
        if (b) formato(b.dataset.cmd);
      });
      barra.querySelector('[data-form-enlace]').addEventListener('submit', (e) => {
        e.preventDefault();
        const url = e.target.querySelector('input').value.trim();
        const r = barra.rango;
        if (r && /^https?:\/\//i.test(url)) {
          const s = getSelection();
          s.removeAllRanges();
          s.addRange(r);
          document.execCommand('createLink', false, url);
          cambiado();
        }
        cerrarBarra();
      });
      document.body.append(barra);
    }
    barra.style.left = `${Math.max(8, Math.min(caja.left + caja.width / 2 - barra.offsetWidth / 2, innerWidth - barra.offsetWidth - 8))}px`;
    barra.style.top = `${Math.max(8, caja.top - barra.offsetHeight - 8)}px`;
  }

  function formato(cmd) {
    if (cmd === 'code') {
      const sel = getSelection();
      if (!sel.rangeCount || sel.isCollapsed) return;
      const r = sel.getRangeAt(0);
      const dentro = r.commonAncestorContainer.parentElement?.closest('code');
      if (dentro) dentro.replaceWith(...dentro.childNodes);
      else { const code = document.createElement('code'); code.append(r.extractContents()); r.insertNode(code); }
      cambiado();
      return;
    }
    if (cmd === 'link') {
      if (!barra) abrirBarra();
      if (!barra) return;
      const sel = getSelection();
      barra.rango = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
      const form = barra.querySelector('[data-form-enlace]');
      form.hidden = false;
      form.querySelector('input').focus();
      return;
    }
    document.execCommand(cmd);
    cambiado();
  }

  // ── Teclado ──
  contenedor.addEventListener('keydown', (e) => {
    const el = e.target.closest('[data-texto]');
    const fila = e.target.closest('.bloque');
    if (!fila) return;
    if (menu?.modo === 'barra' && menu.teclas(e)) { e.preventDefault(); return; }
    const mod = e.ctrlKey || e.metaKey;
    if (mod && ['b', 'i', 'u', 'e', 'k'].includes(e.key.toLowerCase()) && fila.dataset.tipo !== 'codigo') {
      e.preventDefault();
      formato({ b: 'bold', i: 'italic', u: 'underline', e: 'code', k: 'link' }[e.key.toLowerCase()]);
      return;
    }
    const tipo = fila.dataset.tipo;

    if (!el?.isContentEditable) {
      // Separador o subpágina enfocados: Intro abre, Retroceso borra, flechas mueven.
      if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); borrarBloque(fila); }
      else if (e.key === 'Enter' && tipo === 'subpagina') { e.preventDefault(); abrir?.(fila.dataset.pagina); }
      else if (e.key === 'ArrowDown' && fila.nextElementSibling) { e.preventDefault(); enfocar(fila.nextElementSibling, 'inicio'); }
      else if (e.key === 'ArrowUp' && fila.previousElementSibling) { e.preventDefault(); enfocar(fila.previousElementSibling, 'fin'); }
      return;
    }

    const caret = caretEn(el);
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      if (tipo === 'codigo') {
        e.preventDefault();
        document.execCommand('insertText', false, '\n');
        return;
      }
      e.preventDefault();
      // Lista vacía + Intro: deja de ser lista.
      if (LISTAS.has(tipo) && !el.textContent.trim()) {
        if (Number(fila.dataset.nivel) > 0) { fila.dataset.nivel = Number(fila.dataset.nivel) - 1; fila.style.setProperty('--nivel', fila.dataset.nivel); cambiado(); return; }
        cambiarTipo(fila, 'parrafo');
        return;
      }
      const sel = getSelection();
      const r = sel.getRangeAt(0);
      r.deleteContents();
      const resto = document.createRange();
      resto.selectNodeContents(el);
      resto.setStart(r.startContainer, r.startOffset);
      const trozo = resto.extractContents();
      const div = document.createElement('div');
      div.append(trozo);
      const siguienteTipo = LISTAS.has(tipo) ? tipo : 'parrafo';
      const nueva = insertarDespues(fila, { id: nuevoId(), tipo: siguienteTipo, texto: div.innerHTML, nivel: Number(fila.dataset.nivel) || 0 });
      enfocar(nueva, 'inicio');
      cambiado();
      return;
    }
    if (e.key === 'Backspace' && caret.inicio) {
      e.preventDefault();
      if (tipo !== 'parrafo') {
        if (LISTAS.has(tipo) && Number(fila.dataset.nivel) > 0) { fila.dataset.nivel = Number(fila.dataset.nivel) - 1; fila.style.setProperty('--nivel', fila.dataset.nivel); cambiado(); return; }
        cambiarTipo(fila, 'parrafo');
        enfocar(contenedor.querySelector(`[data-id="${CSS.escape(fila.dataset.id)}"]`), 'inicio');
        return;
      }
      const anterior = fila.previousElementSibling;
      if (!anterior) return;
      const destino = editable(anterior);
      if (!destino?.isContentEditable) {
        if (!el.textContent) { borrarBloque(fila); return; }
        anterior.remove();
        cambiado();
        return;
      }
      const largo = destino.textContent.length;
      if (anterior.dataset.tipo === 'codigo') destino.append(el.textContent);
      else destino.insertAdjacentHTML('beforeend', el.innerHTML);
      fila.remove();
      enfocar(anterior, largo);
      cambiado();
      return;
    }
    if (e.key === 'Tab' && LISTAS.has(tipo)) {
      e.preventDefault();
      const nivel = Math.max(0, Math.min(4, (Number(fila.dataset.nivel) || 0) + (e.shiftKey ? -1 : 1)));
      fila.dataset.nivel = nivel;
      fila.style.setProperty('--nivel', nivel);
      cambiado();
      return;
    }
    if (e.key === 'ArrowUp' && caret.offset === 0 && caret.colapsado && fila.previousElementSibling) { e.preventDefault(); enfocar(fila.previousElementSibling, 'fin'); return; }
    if (e.key === 'ArrowDown' && caret.fin && fila.nextElementSibling) { e.preventDefault(); enfocar(fila.nextElementSibling, 'inicio'); }
  });

  contenedor.addEventListener('input', (e) => {
    const fila = e.target.closest('.bloque');
    const el = editable(fila);
    if (!fila || !el?.isContentEditable) return;
    const texto = el.textContent;
    // Atajos de Markdown al principio del bloque.
    if (fila.dataset.tipo !== 'codigo' && e.inputType === 'insertText' && e.data === ' ') {
      const m = texto.match(/^(#{1,3}|[-*]|1\.|\[ ?\]|>|!)\s/);
      if (m && ATAJOS[m[1]] && ATAJOS[m[1]] !== fila.dataset.tipo) {
        el.innerHTML = el.innerHTML.replace(/^(?:#{1,3}|[-*]|1\.|\[ ?\]|&gt;|!)(?:\s|&nbsp;)/, '');
        cambiarTipo(fila, ATAJOS[m[1]]);
        return;
      }
    }
    if (fila.dataset.tipo === 'parrafo' && /^```$/.test(texto)) { el.textContent = ''; cambiarTipo(fila, 'codigo'); return; }
    if (fila.dataset.tipo === 'parrafo' && /^---$/.test(texto)) { el.textContent = ''; cambiarTipo(fila, 'separador'); return; }
    // Menú «/»: al principio del bloque o tras un espacio.
    if (fila.dataset.tipo !== 'codigo') {
      const { offset } = caretEn(el);
      const antes = texto.slice(0, offset);
      const m = antes.match(/(?:^|\s)\/([^\s/]{0,20})$/);
      if (m) {
        if (menu?.fila === fila && menu.modo === 'barra') menu.filtrar(m[1]);
        else abrirMenu(fila, { filtro: m[1] });
      } else if (menu?.modo === 'barra') cerrarMenu();
    }
    cambiado();
  });

  // Pegar: solo texto (sin estilos de otras webs); varias líneas → varios bloques.
  contenedor.addEventListener('paste', (e) => {
    const fila = e.target.closest('.bloque');
    if (!fila || !editable(fila)?.isContentEditable) return;
    e.preventDefault();
    const texto = e.clipboardData.getData('text/plain');
    const lineas = texto.replace(/\r/g, '').split('\n');
    if (fila.dataset.tipo === 'codigo' || lineas.length === 1) { document.execCommand('insertText', false, texto); return; }
    document.execCommand('insertText', false, lineas.shift());
    let ultima = fila;
    for (const linea of lineas) {
      const m = linea.match(/^\s*(#{1,3}|[-*]|\d+\.|\[ ?\]|\[x\]|>)\s+(.*)$/i);
      const tipo = m ? (ATAJOS[m[1].replace(/^\d+\./, '1.').replace(/\[x\]/i, '[]')] || 'parrafo') : 'parrafo';
      ultima = insertarDespues(ultima, { id: nuevoId(), tipo, texto: escapar(m ? m[2] : linea), hecha: m ? /\[x\]/i.test(m[1]) : false });
    }
    enfocar(ultima, 'fin');
    cambiado();
  });

  contenedor.addEventListener('change', (e) => {
    if (e.target.matches('[data-casilla]')) {
      e.target.closest('.bloque').classList.toggle('bloque--hecha', e.target.checked);
      cambiado();
    }
  });

  contenedor.addEventListener('click', (e) => {
    const asa = e.target.closest('[data-asa]');
    if (asa) { abrirMenu(asa.closest('.bloque'), { modo: 'asa' }); return; }
    const icono = e.target.closest('[data-icono-aviso]');
    if (icono) {
      const opciones = ['💡', '📌', '⚠️', '✅', '❗', 'ℹ️', '🔥', '🧪', '🔒', '💬'];
      icono.textContent = opciones[(opciones.indexOf(icono.textContent) + 1) % opciones.length];
      cambiado();
      return;
    }
    const sub = e.target.closest('.bloque__subpagina');
    if (sub) { e.preventDefault(); abrir?.(sub.closest('.bloque').dataset.pagina); }
  });

  // Clic en el hueco de debajo: enfoca el último bloque o crea uno.
  contenedor.addEventListener('mousedown', (e) => {
    if (e.target !== contenedor) return;
    const ultimo = contenedor.lastElementChild;
    if (e.clientY < ultimo.getBoundingClientRect().bottom) return;
    e.preventDefault();
    if (ultimo.dataset.tipo === 'parrafo' && !editable(ultimo).textContent) enfocar(ultimo);
    else { enfocar(insertarDespues(ultimo, { id: nuevoId(), tipo: 'parrafo', texto: '' })); cambiado(); }
  });

  // Arrastrar bloques por el asa.
  let arrastrando = null;
  contenedor.addEventListener('dragstart', (e) => {
    const asa = e.target.closest?.('[data-asa]');
    if (!asa) return;
    arrastrando = asa.closest('.bloque');
    arrastrando.classList.add('bloque--arrastrando');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', arrastrando.dataset.id);
  });
  contenedor.addEventListener('dragover', (e) => {
    if (!arrastrando) return;
    e.preventDefault();
    const fila = e.target.closest('.bloque');
    contenedor.querySelectorAll('.bloque--encima, .bloque--debajo').forEach((f) => f.classList.remove('bloque--encima', 'bloque--debajo'));
    if (!fila || fila === arrastrando) return;
    const caja = fila.getBoundingClientRect();
    fila.classList.add(e.clientY < caja.top + caja.height / 2 ? 'bloque--encima' : 'bloque--debajo');
  });
  contenedor.addEventListener('drop', (e) => {
    if (!arrastrando) return;
    e.preventDefault();
    const fila = contenedor.querySelector('.bloque--encima, .bloque--debajo');
    if (fila) {
      if (fila.classList.contains('bloque--encima')) fila.before(arrastrando); else fila.after(arrastrando);
      cambiado();
    }
  });
  contenedor.addEventListener('dragend', () => {
    arrastrando?.classList.remove('bloque--arrastrando');
    arrastrando = null;
    contenedor.querySelectorAll('.bloque--encima, .bloque--debajo').forEach((f) => f.classList.remove('bloque--encima', 'bloque--debajo'));
  });

  const alSeleccionar = () => abrirBarra();
  const alClicFuera = (e) => {
    if (menu && !menu.contains(e.target) && !e.target.closest('[data-asa]')) cerrarMenu();
    if (barra && !barra.contains(e.target)) setTimeout(() => { if (getSelection().isCollapsed) cerrarBarra(); });
  };
  document.addEventListener('selectionchange', alSeleccionar);
  document.addEventListener('mousedown', alClicFuera);

  pintar(bloques || []);

  return {
    leer: leerBloques,
    pintar,
    guardarYa,
    enfocarPrimero: () => enfocar(contenedor.firstElementChild, 'inicio'),
    // Para quitar del contenido el enlace a una subpágina borrada.
    quitarSubpagina(id) {
      const fila = contenedor.querySelector(`[data-pagina="${CSS.escape(id)}"]`);
      if (fila) { fila.remove(); cambiado(); }
    },
    destruir() {
      guardarYa();
      cerrarMenu();
      cerrarBarra();
      document.removeEventListener('selectionchange', alSeleccionar);
      document.removeEventListener('mousedown', alClicFuera);
    },
  };
}

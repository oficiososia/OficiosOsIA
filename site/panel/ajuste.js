// Ajuste a la pantalla: en el panel nada se desplaza. Cada vista ocupa justo la pantalla y, si lo que
// lleva dentro no cabe, se reparte en hojas («‹ 1 de 4 ›») con tantas filas como quepan a lo alto.
// Se pasa de hoja con los botones, la rueda, deslizando el dedo o con AvPág y RePág.
//
// Qué se reparte lo dice el CSS (ajuste.css) con la propiedad --hoja del elemento:
//   1  por piezas: filas, tarjetas, campos… (se mide y se esconde lo que va en otra hoja)
//   2  como un libro: el documento sigue en columnas (la wiki, que se edita y no se puede esconder)
//   3  por columnas: el kanban enseña las que caben a lo ancho
// Además: las tablas que no caben a lo ancho pasan a fichas, y las pestañas que no caben, a un «Más».

const FUERA = 'data-fuera';
const CON_HOJAS = 'data-con-hojas';
const REGIONES = [
  '[data-vista]', '[data-hojas]', '.dialogo__cuerpo', '.menu-bloques', '.sala__suelo', '.tablero', '.columna__lista', '.kanban-base', '.kanban-base__columna ul',
  '.chat__mensajes', '.espacio__arbol', '.espacio__resultados', '.espacio__principal', '.pagina', '.conexiones__lista', '.conexiones__guia', '.servicio', '.superadmin__desliza', '.cuenta-api',
].join(',');
// Lo que se queda a la vista en todas las hojas: las pestañas siempre; los filtros, las cabeceras y los
// botones de guardar, si no se comen la hoja (en pantallas bajas salen solo en la suya).
const PESTANAS_FIJAS = '.superadmin__pestanas, .selector-clientes, .cliente__cabeza, .subpestanas, .gasto__pestanas, .ct-sub, .pagina__barra';
const FIJOS = [
  '.avisos', '.web-filtros', '.web-acciones--fijas', '.web-paginador', '.ct-filtros', '.ct-modo', '.auditoria__filtros', '.auditoria__pie', '.gasto__barra',
  '.usuarios-cliente__barra', '.informe__form', '.bandeja-tickets__cabeza', '.portada__cabeza', '.tarjeta-cliente__cabeza', '.base__barra', '.editor__vista',
  '.matriz__comun', '.filtro-departamentos', '[data-fijo]',
].join(',');
// Dibujos y botones con varias piezas: nunca se parten por dentro.
const INDIVISIBLES = '.puesto, .escena, label, a, button, summary, .estado, .interruptor';
// Se reparten siempre por dentro, aunque quepan en media hoja.
const LISTAS = 'ul, ol, table, tbody, .portada__tarjetas';
// No se parten salvo que no quepan ni solos.
const ENTEROS = 'tr, label, p, h1, h2, h3, h4, h5, h6, button, a, svg, pre, .campo, .campo-fila, .ficha, .ticket, .conexion, .portada__tarjeta, .modulo-control, .modulo, .permiso, .tarjeta, .tarjeta-base, .mensaje, .acceso, .grafica, .gasto-dias, .web-grafica';
const TITULOS = 'h1, h2, h3, h4, h5, legend, header, .ficha__cabeza, .conexion__cabeza, .tarjeta-cliente__cabeza, .fichas__grupo, .matriz__grupo, .asignar__titulo, .opblock-section-header';
const PESTANAS = '.barra, .selector-clientes, .pestanas-oficina, .base__vistas, .web-pestanas, .gasto__pestanas, .resenas__pestanas, .ct-sub, .filtro-departamentos, .superadmin__pestanas, .pestanas';

const estados = new WeakMap(); // región → { pagina, paginas, unidades, clave, primera }
// checkVisibility descarta también lo que hay dentro de un desplegable cerrado.
const seVe = (el) => el.getClientRects().length > 0 && (el.checkVisibility?.() ?? true);
const hoja = (el) => Number(getComputedStyle(el).getPropertyValue('--hoja')) || 0;
const textoPropio = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
const alternar = (el, fuera) => { if (el.hasAttribute(FUERA) !== fuera) el.toggleAttribute(FUERA, fuera); };
const poner = (el, prop, valor) => { if (el.style.getPropertyValue(prop) !== valor) el.style.setProperty(prop, valor); };
// Al cambiar de apartado se empieza por la primera hoja; abrir una tarea encima del tablero no lo mueve.
// Lo que se lee en una pieza, sin números (que cambian al actualizar: «hace 3 min»).
const huella = (u) => u.map((el) => el.textContent).join(' ').replace(/[\d\s]+/g, ' ').trim().slice(0, 160);
let tocado = null; // lo último que se ha pulsado: si al abrirse empuja el resto, se sigue viendo
let buscado = null; // lo que hay que enseñar en el próximo ajuste, esté en la hoja que esté
const claveDe = (region) => (region.closest('dialog:not(.dialogo--tarea), [data-hojas]') ? '' : region.closest('dialog') ? location.hash : location.hash.replace(/^(#tareas)\/.*/, '$1'));

// ── Botones de cada región ──

const HOJAS_CON_LISTA = 5;
function pie(region, padre = region) {
  let nav = [...padre.children].find((h) => h.classList.contains('hojas'));
  if (nav) return nav;
  nav = document.createElement(/^(UL|OL)$/.test(padre.tagName) ? 'li' : 'div');
  nav.className = 'hojas';
  nav.innerHTML = '<button type="button" class="hojas__boton" data-hoja="-1" aria-label="Hoja anterior">‹</button><span class="hojas__num" aria-live="polite"></span><button type="button" class="hojas__boton" data-hoja="1" aria-label="Hoja siguiente">›</button>';
  // Con muchas hojas, el número es una lista para ir directamente a una.
  const ir = document.createElement('select');
  ir.className = 'hojas__ir';
  ir.setAttribute('aria-label', 'Ir a la hoja');
  ir.hidden = true;
  ir.addEventListener('change', (ev) => {
    ev.stopPropagation();
    const r = regionDe(nav.parentElement);
    mover(r, ir.selectedIndex - estados.get(r).pagina);
  });
  nav.children[1].after(ir);
  padre.append(nav);
  return nav;
}

function pintarPie(region, padre) {
  const e = estados.get(region);
  const nav = pie(region, padre);
  if (padre.lastElementChild !== nav) padre.append(nav);
  nav.hidden = e.total < 2;
  if (nav.hidden) return;
  const texto = `${e.pagina + 1} de ${e.total}`;
  const num = nav.querySelector('.hojas__num');
  if (num.textContent !== texto) num.textContent = texto;
  const ir = nav.querySelector('.hojas__ir');
  ir.hidden = num.hidden = false;
  if (e.total < HOJAS_CON_LISTA) ir.hidden = true;
  else {
    num.hidden = true;
    if (ir.options.length !== e.total) ir.replaceChildren(...Array.from({ length: e.total }, (_, i) => new Option(`${i + 1} de ${e.total}`)));
    ir.selectedIndex = e.pagina;
  }
  nav.querySelector('[data-hoja="-1"]').disabled = e.pagina === 0;
  nav.querySelector('[data-hoja="1"]').disabled = e.pagina === e.total - 1;
}

const quitarPie = (padre) => { [...padre.children].filter((h) => h.classList.contains('hojas')).forEach((n) => n.remove()); };

// ── Repartir por piezas ──

// Las piezas en que se divide un elemento, o null si no se puede dividir. Una pieza es una lista de
// elementos que se enseñan a la vez: los bloques que van lado a lado se reparten en paralelo.
function partir(el, ctx) {
  if (textoPropio(el) || el.matches(INDIVISIBLES) || el.matches(PESTANAS) || /^(SVG|SELECT|TEXTAREA|INPUT|BUTTON|IMG|IFRAME|PRE)$/i.test(el.tagName)) return null;
  const hijos = [...el.children].filter((h) => !h.classList.contains('hojas') && !ctx.fijo(h, el) && (seVe(h) || getComputedStyle(h).display === 'contents'));
  if (!hijos.length) return null;
  if (hijos.length === 1) return ctx.entero(hijos[0]) ? [[hijos[0]]] : partir(hijos[0], ctx) || [[hijos[0]]];
  const cajas = hijos.map((h) => h.getBoundingClientRect());
  const enFila = el !== ctx.region && cajas.every((c, i) => Math.abs(c.top - cajas[0].top) < 2 && (!i || c.left >= cajas[i - 1].right - 1));
  if (enFila && cajas.some((c) => c.height > ctx.alto * 0.5)) {
    const columnas = hijos.map((h) => partir(h, ctx) || [[h]]);
    return Array.from({ length: Math.max(...columnas.map((c) => c.length)) }, (_, i) => columnas.flatMap((c) => c[i] || []));
  }
  return hijos.flatMap((h) => {
    if (ctx.entero(h)) return [[h]];
    return (h.matches(LISTAS) || h.getBoundingClientRect().height > ctx.alto * 0.5) ? partir(h, ctx) || [[h]] : [[h]];
  });
}

// `suelta`: 1 si los filtros y cabeceras no se repiten en cada hoja, 2 si tampoco las pestañas (cuando
// con ellos arriba no cabe ni una ficha).
function contexto(region, suelta = 0) {
  const alto = region.clientHeight;
  const ocupan = (sel) => {
    const marcados = [...region.querySelectorAll(sel)].filter(seVe);
    return marcados.reduce((t, f) => t + (marcados.some((o) => o !== f && o.contains(f)) ? 0 : f.offsetHeight), 0) / alto;
  };
  const dePestanas = ocupan(PESTANAS_FIJAS);
  const deTodos = ocupan(`${PESTANAS_FIJAS},${FIJOS}`);
  const pestanas = suelta < 2 && dePestanas < 0.35;
  const todos = suelta < 1 && pestanas && deTodos < 0.36;
  return {
    region,
    alto,
    soltable: (todos && deTodos > dePestanas ? 1 : 0) || (pestanas && dePestanas ? 2 : 0),
    entero: (el) => el.matches(ENTEROS),
    fijo: (el, padre) => {
      if (hoja(el)) return true;
      if (el.matches('thead, .habitacion__cartel, .portada__tarjeta > summary') || (pestanas && el.matches(PESTANAS_FIJAS))) return true;
      if (todos && el.matches(FIJOS)) return true;
      // El título de un bloque partido se repite en cada hoja.
      return padre !== region && el.matches('h2, h3, h4, legend') && el === padre.firstElementChild
        && ![...padre.children].some((h) => h !== el && h.matches('h2, h3, h4'));
    },
  };
}

function ensenar(e, a, b) {
  const { unidades, region } = e;
  const dentro = new Set();
  const cajas = new Set();
  unidades.forEach((u, i) => u.forEach((el) => {
    const toca = i >= a && i < b;
    if (toca) dentro.add(el);
    for (let p = el.parentElement; p && p !== region; p = p.parentElement) { cajas.add(p); if (toca) dentro.add(p); }
  }));
  unidades.forEach((u) => u.forEach((el) => alternar(el, !dentro.has(el))));
  cajas.forEach((p) => alternar(p, !dentro.has(p)));
}

const cabe = (region) => region.scrollHeight <= region.clientHeight + 1;
const limpiar = (region) => region.querySelectorAll(`[${FUERA}]`).forEach((el) => {
  // Lo de una región de dentro lo limpia ella.
  const suya = el.closest(`[${CON_HOJAS}]`);
  if ((suya === region || !region.contains(suya)) && !el.parentElement.matches(PESTANAS)) el.removeAttribute(FUERA);
});

function repartir(region) {
  const e = estados.get(region) || { region, pagina: 0, total: 1, paginas: [], unidades: [] };
  estados.set(region, e);
  const clave = claveDe(region);
  if (e.clave !== clave) Object.assign(e, { clave, pagina: 0, primera: null, huellas: null, paginas: [], unidades: [], iniciada: false });
  const alReves = region.matches('.chat__mensajes');
  const antes = e.paginas[e.pagina];
  const primera = e.unidades[antes?.[0]]?.[0] || e.primera;
  const desdeElFinal = e.total - 1 - e.pagina;
  const { huellas } = e;
  const cuantasHabia = e.unidades.length;
  soltarLargas(region);
  limpiar(region);
  region.removeAttribute(CON_HOJAS);
  quitarPie(region);
  if (cabe(region)) {
    Object.assign(e, { pagina: 0, total: 1, paginas: [], unidades: [], primera: null, huellas: null });
    return;
  }
  region.setAttribute(CON_HOJAS, '');
  pie(region).hidden = false;
  let ctx = contexto(region);
  let u = partir(region, ctx) || [];
  e.unidades = u;
  if (!u.length) { region.removeAttribute(CON_HOJAS); quitarPie(region); e.total = 1; return; }

  // Dónde cae cada pieza con todo a la vista: da la primera estimación de cuántas caben.
  let cotas = [];
  const cota = (x) => { const c = x.map((el) => el.getBoundingClientRect()); return [Math.min(...c.map((k) => k.top)), Math.max(...c.map((k) => k.bottom))]; };
  const medir = () => { ensenar(e, 0, u.length); cotas = u.map(cota); };
  // Al partir una pieza solo se miden sus trozos: enseñar de nuevo la lista entera es lo que más tarda.
  const cambiar = (k, trozos) => {
    u.splice(k, 1, ...trozos);
    ensenar(e, k, k + trozos.length);
    const nuevas = trozos.map(cota);
    const salto = cotas[k][0] - nuevas[0][0];
    cotas.splice(k, 1, ...nuevas.map(([a, b]) => [a + salto, b + salto]));
  };
  medir();
  const prueba = (a, b) => { ensenar(e, a, b); return cabe(region); };
  // Cuántas piezas caben desde `i` (hacia delante, o hacia atrás en el chat).
  const cuantas = (i) => {
    const quedan = alReves ? i : u.length - i;
    const rango = (n) => (alReves ? [i - n, i] : [i, i + n]);
    const mide = (n) => { const [a, b] = rango(n); return Math.max(...cotas.slice(a, b).map((c) => c[1])) - Math.min(...cotas.slice(a, b).map((c) => c[0])); };
    let n = 1;
    while (n < quedan && mide(n + 1) < ctx.alto * 0.95) n++;
    if (prueba(...rango(n))) {
      let paso = 1;
      while (n < quedan && prueba(...rango(Math.min(quedan, n + paso)))) { n = Math.min(quedan, n + paso); paso *= 2; }
      while (paso > 1 && n < quedan) { paso = Math.ceil(paso / 2); if (n + paso <= quedan && prueba(...rango(n + paso))) n += paso; else if (paso === 1) break; }
      return n;
    }
    let malo = n;
    let bueno = 0;
    while (malo - bueno > 1) { const m = (malo + bueno) >> 1; if (prueba(...rango(m))) bueno = m; else malo = m; }
    return bueno;
  };
  const sobra = (a, b) => {
    ensenar(e, a, b);
    const fondo = Math.max(...u.slice(a, b).flat().map((el) => el.getBoundingClientRect().bottom));
    return region.getBoundingClientRect().bottom - pie(region).offsetHeight - fondo;
  };
  const partible = (k) => { ensenar(e, k, k + 1); return u[k].length > 1 || !!partir(u[k][0], ctx); };
  const partirUna = (k) => {
    ensenar(e, k, k + 1); // para dividirla hay que verla
    if (u[k].length !== 1) {
      // Bloques en paralelo que no caben juntos: se parte cada uno.
      const trozos = u[k].map((el) => partir(el, ctx) || [[el]]);
      if (trozos.every((t) => t.length === 1 && t[0].length === 1)) { cambiar(k, u[k].map((el) => [el])); return true; }
      cambiar(k, Array.from({ length: Math.max(...trozos.map((t) => t.length)) }, (_, i) => trozos.flatMap((t) => t[i] || [])));
      return true;
    }
    const trozos = partir(u[k][0], ctx);
    if (!trozos || (trozos.length === 1 && trozos[0][0] === u[k][0])) return false;
    cambiar(k, trozos);
    return true;
  };

  // Las fichas y lo pequeño pasan enteros a la hoja siguiente, salvo que no quepan ni en una o que
  // la hoja se quede casi vacía.
  const seParte = (k, hueco) => {
    const mide = cotas[k][1] - cotas[k][0];
    if (u[k].length !== 1 || mide > ctx.alto * 0.9 || (hueco > ctx.alto * 0.6 && mide > ctx.alto * 0.4)) return true;
    return !u[k][0].matches(ENTEROS) && mide > ctx.alto * 0.22;
  };

  let paginas = [];
  let i = alReves ? u.length : 0;
  // Se empieza de nuevo sin repetir lo de arriba en cada hoja.
  const soltar = () => {
    limpiar(region);
    ctx = contexto(region, ctx.soltable);
    u = partir(region, ctx) || [];
    e.unidades = u;
    medir();
    paginas = [];
    i = alReves ? u.length : 0;
  };
  for (let vueltas = 0; vueltas < 4000; vueltas++) {
    if (alReves ? i <= 0 : i >= u.length) {
      // Con los filtros repetidos cabe una ficha por hoja: mejor solo en la primera.
      if (ctx.soltable !== 1 || paginas.length < 4 || u.length > paginas.length * 1.7) break;
      soltar();
    }
    const n = cuantas(i);
    const k = alReves ? i - 1 : i;
    if (!n) {
      const antesDe = u.length;
      const entera = u[k].every((el) => el.matches(ENTEROS) || el.matches(INDIVISIBLES)) && cotas[k][1] - cotas[k][0] < ctx.alto * 0.85;
      if (ctx.soltable && (entera || !partible(k))) {
        soltar();
        continue;
      }
      if (partirUna(k)) {
        if (alReves) {
          // Las hojas ya hechas son de más abajo: sus piezas se corren.
          const corre = u.length - antesDe;
          i += corre;
          paginas = paginas.map(([a, b, trozo]) => [a + corre, b + corre, ...(trozo === undefined ? [] : [trozo])]);
        }
        continue;
      }
      // Ni partida cabe (un texto muy largo): va sola y se lee por columnas.
      for (let s = 0, t = larga(region, e, k); s < t; s++) alReves ? paginas.unshift([k, k + 1, t - 1 - s]) : paginas.push([k, k + 1, s]);
      soltarLargas(region);
      i += alReves ? -1 : 1;
      continue;
    }
    if (alReves) { paginas.unshift([i - n, i]); i -= n; continue; }
    let fin = i + n;
    if (fin < u.length) {
      // Si queda mucho hueco y lo siguiente se puede dividir, se aprovecha.
      const hueco = sobra(i, fin);
      if (hueco > ctx.alto * 0.16 && seParte(fin, hueco) && partirUna(fin)) continue;
      // Un título no se queda solo al final de la hoja.
      while (fin - i > 1 && u[fin - 1].length === 1 && u[fin - 1][0].matches(TITULOS)) fin--;
    }
    paginas.push([i, fin]);
    i = fin;
  }
  e.paginas = paginas;
  e.total = paginas.length;

  // En qué hoja se queda: la de lo que se busca, la del foco o la que se estaba viendo.
  const donde = (el) => paginas.findIndex(([a, b]) => u.slice(a, b).flat().some((x) => x === el || x.contains(el) || el.contains(x)));
  const activo = document.activeElement;
  let ir = -1;
  if (buscado && region.contains(buscado)) ir = donde(buscado);
  else if (tocado && region.contains(tocado) && seVe(tocado)) ir = donde(tocado);
  else if (activo && activo !== region && region.contains(activo) && !activo.closest('.hojas')) ir = donde(activo);
  if (ir < 0 && alReves) ir = e.total - 1 - (e.iniciada ? desdeElFinal : 0);
  // Quien no se ha movido del principio, sigue al principio.
  if (ir < 0 && !e.pagina) ir = 0;
  if (ir < 0 && primera && region.contains(primera)) ir = donde(primera);
  // Si se ha vuelto a pintar, se busca lo mismo que se estaba viendo; si es otra cosa, se empieza de nuevo.
  if (ir < 0 && huellas?.length) ir = paginas.findIndex(([a, b]) => huellas.some((h) => u.slice(a, b).some((x) => huella(x) === h)));
  if (ir < 0) ir = u.length === cuantasHabia ? e.pagina : 0;
  e.iniciada = true;
  pasar(region, ir);
}

// Un texto más alto que la hoja se lee en columnas, una por hoja. Devuelve cuántas ocupa.
function larga(region, e, k) {
  ensenar(e, k, k + 1);
  const el = e.unidades[k][0];
  const alto = Math.max(60, el.offsetHeight - (region.scrollHeight - region.clientHeight));
  el.setAttribute('data-larga', '');
  poner(el, '--alto-hoja', `${Math.floor(alto)}px`);
  poner(el, '--ancho-hoja', `${el.clientWidth}px`);
  // Sin ancho (un adorno, algo en línea) no hay columnas que contar.
  return el.clientWidth ? Math.min(200, Math.max(1, Math.round(el.scrollWidth / el.clientWidth))) : 1;
}
const soltarLargas = (region) => region.querySelectorAll('[data-larga]').forEach((el) => {
  el.removeAttribute('data-larga');
  el.style.removeProperty('--alto-hoja');
  el.style.removeProperty('--ancho-hoja');
});

// ── Como un libro (wiki) y por columnas (kanban) ──

function libro(region) {
  const e = estados.get(region) || { region, pagina: 0, total: 1, libro: true };
  if (!estados.has(region)) {
    estados.set(region, e);
    // El cursor puede llevar el texto a otra columna: se encaja en la hoja entera.
    region.addEventListener('scroll', () => {
      e.pagina = Math.min(e.total - 1, Math.round(region.scrollLeft / region.clientWidth));
      const x = e.pagina * region.clientWidth;
      if (Math.abs(region.scrollLeft - x) > 1) region.scrollLeft = x;
      if (region.scrollTop) region.scrollTop = 0;
      pintarPie(region, region.parentElement);
      mo.takeRecords();
    });
  }
  if (!region.clientWidth) return;
  region.parentElement.toggleAttribute(CON_HOJAS, true);
  // Los botones quitan altura y pueden hacer falta más hojas: se cuenta otra vez con ellos puestos.
  for (let vuelta = 0, antes = -1; vuelta < 3 && antes !== e.total; vuelta++) {
    if (vuelta) antes = e.total;
    e.total = Math.max(1, Math.ceil((region.scrollWidth - 1) / region.clientWidth));
    pintarPie(region, region.parentElement);
  }
  e.pagina = Math.min(e.pagina, e.total - 1);
  region.scrollLeft = e.pagina * region.clientWidth;
  pintarPie(region, region.parentElement);
}

const ANCHO_COLUMNA = 215;
const ANCHO_CARRIL = 46;
function columnas(region) {
  const e = estados.get(region) || { region, pagina: 0, total: 1 };
  estados.set(region, e);
  if (e.clave !== claveDe(region)) { e.clave = claveDe(region); e.pagina = 0; }
  const cols = [...region.children].filter((c) => !c.matches('.hojas, .cargando, .base__anadir'));
  cols.forEach((c) => alternar(c, false));
  if (!cols.length) { quitarPie(region); region.removeAttribute(CON_HOJAS); e.total = 1; return; }
  const estilo = getComputedStyle(region);
  const hueco = parseFloat(estilo.columnGap) || 0;
  const ancho = region.clientWidth - parseFloat(estilo.paddingLeft) - parseFloat(estilo.paddingRight);
  const minimo = Math.min(ANCHO_COLUMNA, ancho);
  const vacias = cols.map((c) => !c.querySelector('.tarjeta, .tarjeta-base'));
  // Si no caben todas a su ancho, las fases vacías se quedan en un carril estrecho.
  const carriles = cols.length * (minimo + hueco) - hueco > ancho && !vacias.every(Boolean);
  const paginas = [];
  let a = 0;
  let suma = -hueco;
  cols.forEach((c, i) => {
    c.classList.toggle('columna--carril', carriles && vacias[i]);
    const w = (carriles && vacias[i] ? ANCHO_CARRIL : minimo) + hueco;
    if (i > a && suma + w > ancho) { paginas.push([a, i]); a = i; suma = -hueco; }
    suma += w;
  });
  paginas.push([a, cols.length]);
  Object.assign(e, { unidades: cols.map((c) => [c]), paginas, total: paginas.length });
  region.toggleAttribute(CON_HOJAS, e.total > 1);
  if (e.total < 2) { quitarPie(region); e.pagina = 0; return; }
  pasar(region, e.pagina);
}

// ── Pasar de hoja ──

// La región de unos botones: el documento de al lado (wiki) o el elemento que los lleva dentro.
const regionDe = (padre) => [...padre.children].find((h) => estados.get(h)?.libro) || padre;

function pasar(region, n) {
  const e = estados.get(region);
  e.pagina = Math.max(0, Math.min(e.total - 1, n));
  if (e.libro) { region.scrollLeft = e.pagina * region.clientWidth; pintarPie(region, region.parentElement); return; }
  const [a, b, trozo] = e.paginas[e.pagina];
  soltarLargas(region);
  if (region.matches('[data-con-hojas]') && hoja(region) === 1) e.huellas = e.unidades.slice(a, b).map(huella).filter(Boolean);
  if (trozo === undefined) ensenar(e, a, b);
  else {
    larga(region, e, a);
    const el = e.unidades[a][0];
    el.scrollLeft = trozo * el.clientWidth;
  }
  pintarPie(region, region);
}

// Pasa de hoja a mano: lo que se enseña puede llevar dentro tablas o listas que ajustar.
function mover(region, paso) {
  tocado = null;
  const e = estados.get(region);
  const n = e.pagina + paso;
  if (n < 0 || n >= e.total) return false;
  if (region.contains(document.activeElement) && !document.activeElement.closest('.hojas')) document.activeElement.blur();
  pasar(region, n);
  const primera = e.unidades?.[e.paginas?.[e.pagina]?.[0]]?.[0];
  e.primera = primera || null;
  regionesDe(region).forEach((r) => r !== region && ajustarRegion(r));
  mo.takeRecords();
  return true;
}

// Enseña la hoja donde está un elemento (un campo sin rellenar, un aviso, la opción elegida…).
export function verEnHoja(el) {
  buscado = el;
  programar();
}

// El chat vuelve al último mensaje al enviar uno o al abrirlo.
export function verElFinal(region) {
  const e = estados.get(region);
  if (e) e.iniciada = false;
  programar();
}

// ── Tablas ──

function etiquetar(tabla) {
  const titulos = [...(tabla.tHead?.rows[0]?.cells || [])].flatMap((c) => Array.from({ length: c.colSpan }, () => c.textContent.trim()));
  for (const cuerpo of tabla.tBodies) {
    for (const fila of cuerpo.rows) {
      let i = 0;
      for (const celda of fila.cells) {
        const texto = celda.colSpan > 1 ? '' : titulos[i] || '';
        if ((celda.dataset.etiqueta || '') !== texto) celda.dataset.etiqueta = texto;
        i += celda.colSpan;
      }
    }
  }
}

// A lo ancho si cabe; si no, más apretada; y si tampoco, una ficha por fila.
function ajustarTablas(raiz) {
  raiz.querySelectorAll('table').forEach((tabla) => {
    if (!seVe(tabla) || tabla.closest('.dias-mes, [data-sin-ajuste]')) return;
    const caja = tabla.parentElement;
    const noCabe = () => {
      const s = getComputedStyle(caja);
      return tabla.offsetWidth > caja.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) + 1;
    };
    tabla.classList.remove('tabla--justa', 'tabla--fichas');
    if (!noCabe()) return;
    tabla.classList.add('tabla--justa');
    if (!noCabe()) return;
    etiquetar(tabla);
    tabla.classList.replace('tabla--justa', 'tabla--fichas');
  });
}

// ── Pestañas: las que no caben van a un desplegable «Más» ──

function ajustarPestanas(tira) {
  if (!seVe(tira)) return;
  // La barra lateral del escritorio va en vertical y cabe siempre.
  const enColumna = getComputedStyle(tira).flexDirection === 'column';
  let mas = [...tira.children].find((h) => h.classList.contains('mas'));
  const todas = [...tira.children].filter((h) => h !== mas && !h.hidden);
  todas.forEach((h) => alternar(h, false));
  if (mas) mas.hidden = true;
  if (enColumna || tira.scrollWidth <= tira.clientWidth + 1) return;
  if (!mas) {
    mas = document.createElement('select');
    mas.className = 'mas';
    mas.setAttribute('aria-label', 'Más apartados');
    mas.addEventListener('change', (ev) => {
      ev.stopPropagation();
      const elegida = mas.opciones?.[mas.selectedIndex - 1];
      mas.selectedIndex = 0;
      elegida?.click();
      programar();
    });
    tira.append(mas);
  }
  mas.hidden = false;
  const activa = todas.find((h) => h.matches('[aria-current], [aria-selected="true"], [aria-pressed="true"]'));
  const ocultas = [];
  for (const h of [...todas].reverse()) {
    if (tira.scrollWidth <= tira.clientWidth + 1) break;
    if (h === activa) continue;
    alternar(h, true);
    ocultas.unshift(h);
  }
  mas.opciones = ocultas;
  const nombre = (h) => (h.querySelector('.texto-largo') || h).textContent.trim();
  const html = ['Más', ...ocultas.map(nombre)];
  if (html.join('|') !== [...mas.options].map((o) => o.textContent).join('|')) mas.replaceChildren(...html.map((t) => new Option(t)));
  mas.selectedIndex = 0;
  return tira.scrollWidth > tira.clientWidth + 1;
}

// Si en la cabecera no caben ni la pestaña abierta y el «Más», las acciones bajan a otra línea.
function ajustarBarra(tira) {
  if (!seVe(tira)) return;
  const cabecera = tira.closest('.seccion');
  cabecera?.removeAttribute('data-apretada');
  if (!ajustarPestanas(tira) || !cabecera) return;
  cabecera.setAttribute('data-apretada', '');
  ajustarPestanas(tira);
}

// ── Menús que se abren encima: se colocan donde quepan enteros ──

function colocarMenus() {
  document.querySelectorAll('.menu-usuario[open], .multi[open]').forEach((d) => {
    const menu = d.querySelector('.menu-usuario__lista, .multi__opciones');
    if (!menu || !seVe(d)) return;
    const ancla = d.querySelector('summary').getBoundingClientRect();
    const alto = Math.min(menu.scrollHeight, innerHeight - 16);
    const abajo = innerHeight - ancla.bottom - 8;
    poner(menu, 'left', `${Math.max(8, Math.min(menu.classList.contains('menu-usuario__lista') ? ancla.right - menu.offsetWidth : ancla.left, innerWidth - menu.offsetWidth - 8))}px`);
    poner(menu, 'top', `${abajo >= alto ? ancla.bottom + 4 : Math.max(8, ancla.top - 4 - alto)}px`);
  });
}

// ── Orquesta ──

const regionesDe = (raiz) => [...(raiz.matches?.(REGIONES) ? [raiz] : []), ...raiz.querySelectorAll(REGIONES)].filter((el) => seVe(el) && hoja(el));
function ajustarRegion(region) {
  const modo = hoja(region);
  if (modo === 2) libro(region);
  else if (modo === 3) columnas(region);
  else repartir(region);
}

// Con una ventana abierta solo se ajusta ella, salvo que lo de detrás haya cambiado.
let fondo = true;
const raices = () => {
  const ventanas = [...document.querySelectorAll('dialog[open], .menu-bloques')];
  return !fondo && ventanas.some((v) => v.matches('dialog')) ? ventanas : [...document.querySelectorAll('[data-vista]:not([hidden]), body > [data-hojas]'), ...ventanas];
};

function ajustar() {
  pendiente = 0;
  const partes = raices();
  // Primero todo a la vista: una tira de pestañas que estaba en otra hoja también se mide.
  partes.forEach((raiz) => raiz.querySelectorAll(`[${FUERA}]`).forEach((el) => { if (!el.parentElement.matches(PESTANAS)) el.removeAttribute(FUERA); }));
  document.querySelectorAll(PESTANAS).forEach(ajustarBarra);
  for (const raiz of partes) {
    ajustarTablas(raiz);
    // De fuera adentro: el hueco de las de dentro depende de las de fuera.
    regionesDe(raiz).forEach((r) => { if (seVe(r)) ajustarRegion(r); });
  }
  buscado = null;
  fondo = false;
  colocarMenus();
  mo.takeRecords();
  observar();
}

let pendiente = 0;
function programar() { if (!pendiente) pendiente = requestAnimationFrame(ajustar); }

const mio = (n) => n.nodeType === 1 && n.matches('.hojas, .mas');
const mo = new MutationObserver((cambios) => {
  let toca = false;
  for (const c of cambios) {
    if (c.type === 'childList' && [...c.addedNodes, ...c.removedNodes].every(mio)) continue;
    toca = true;
    // Una ventana que se abre empieza por su primera hoja, aunque la última vez se dejara en otra.
    if (c.attributeName === 'open' && c.target.matches('dialog[open]')) {
      c.target.querySelectorAll(REGIONES).forEach((r) => estados.delete(r));
      tocado = null;
    }
    // Un aviso o un error que acaba de salir se tiene que ver, esté en la hoja que esté.
    const el = c.target.nodeType === 1 ? c.target : c.target.parentElement;
    const aviso = el?.closest('.error, .enviada, .resultado, [role="alert"], [role="status"]');
    if (!el?.closest('dialog')) fondo = true;
    if (aviso && !aviso.hidden && aviso.textContent.trim() && !aviso.matches('.avisos *')) buscado = aviso;
  }
  if (toca) programar();
});
const ro = new ResizeObserver((cambios) => {
  if (cambios.some((c) => !c.target.closest('dialog'))) fondo = true;
  programar();
});
const vistas = new WeakSet();
function observar() {
  raices().forEach((r) => { if (!vistas.has(r)) { vistas.add(r); ro.observe(r); } });
}

// Rueda y dedo: pasan de hoja la región que hay debajo; si está en el tope, la de fuera.
function moverDesde(origen, paso) {
  for (let r = origen?.closest?.(`[${CON_HOJAS}]`); r; r = r.parentElement?.closest(`[${CON_HOJAS}]`)) {
    const region = regionDe(r);
    if (estados.get(region)?.total > 1 && mover(region, paso)) return true;
  }
  return false;
}
const conTextoDentro = (el) => el.closest?.('textarea') && el.closest('textarea').scrollHeight > el.closest('textarea').clientHeight + 2;

// En un kanban, de lado se cambia de columnas y hacia abajo se ven más tarjetas de la columna.
const origen = (el, deLado) => (deLado && el.closest?.('.tablero, .kanban-base')) || el;

function gestos() {
  let suma = 0;
  let ultima = 0;
  let bloqueo = 0;
  document.addEventListener('wheel', (ev) => {
    if (ev.ctrlKey || conTextoDentro(ev.target)) return;
    const ahora = Date.now();
    if (ahora - ultima > 180) suma = 0;
    // Con la inercia del panel táctil llegan muchos avisos seguidos: una hoja por gesto.
    if (ahora < bloqueo) { ultima = ahora; if (ahora - ultima < 60) return; }
    ultima = ahora;
    suma += Math.abs(ev.deltaY) >= Math.abs(ev.deltaX) ? ev.deltaY : ev.deltaX;
    if (Math.abs(suma) < 40 || ahora < bloqueo) return;
    moverDesde(origen(ev.target, Math.abs(ev.deltaX) > Math.abs(ev.deltaY)), Math.sign(suma));
    suma = 0;
    bloqueo = ahora + 320;
  }, { passive: true });

  let toque = null;
  document.addEventListener('touchstart', (ev) => {
    toque = ev.touches.length === 1 && !ev.target.closest('input[type="range"], textarea') ? { x: ev.touches[0].clientX, y: ev.touches[0].clientY, en: ev.target } : null;
  }, { passive: true });
  document.addEventListener('touchend', (ev) => {
    if (!toque) return;
    const dx = ev.changedTouches[0].clientX - toque.x;
    const dy = ev.changedTouches[0].clientY - toque.y;
    const deLado = Math.abs(dx) > Math.abs(dy);
    if (Math.max(Math.abs(dx), Math.abs(dy)) > 48) moverDesde(origen(toque.en, deLado), -Math.sign(deLado ? dx : dy));
    toque = null;
  }, { passive: true });
  // Al mantener pulsada una tarjeta para arrastrarla, el navegador corta el toque.
  document.addEventListener('touchcancel', () => { toque = null; }, { passive: true });

  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'PageDown' && ev.key !== 'PageUp') return;
    const paso = ev.key === 'PageDown' ? 1 : -1;
    const abierto = [...document.querySelectorAll('dialog[open]')].at(-1);
    const raiz = abierto || document.querySelector('[data-vista]:not([hidden])') || document.body;
    const foco = document.activeElement !== document.body && raiz.contains(document.activeElement) ? document.activeElement : null;
    if (moverDesde(foco, paso) || moverDesde([...raiz.querySelectorAll(`[${CON_HOJAS}]`), raiz].find((r) => r.matches?.(`[${CON_HOJAS}]`)), paso)) ev.preventDefault();
  });

  document.addEventListener('click', (ev) => {
    const boton = ev.target.closest?.('[data-hoja]');
    tocado = boton ? null : ev.target;
    if (!boton) return;
    ev.preventDefault();
    ev.stopPropagation();
    mover(regionDe(boton.closest('.hojas').parentElement), Number(boton.dataset.hoja));
  }, true);
  // Al arrastrar una tarjeta sobre los botones se pasa de hoja, para soltarla en otra columna.
  let espera = 0;
  document.addEventListener('dragover', (ev) => {
    const boton = ev.target.closest?.('[data-hoja]');
    if (!boton || Date.now() < espera) return;
    espera = Date.now() + 700;
    boton.click();
  });
  // Al enviar un formulario con un campo sin rellenar en otra hoja, se abre esa hoja.
  let avisado = false;
  document.addEventListener('invalid', (ev) => {
    if (avisado) return;
    avisado = true;
    verEnHoja(ev.target);
    setTimeout(() => { avisado = false; });
  }, true);
  document.addEventListener('toggle', programar, true);
}

export function iniciarAjuste() {
  mo.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'open', 'aria-current', 'aria-selected', 'aria-pressed', 'data-reparto'] });
  addEventListener('resize', programar);
  addEventListener('hashchange', programar);
  document.fonts?.ready.then(programar);
  document.addEventListener('load', (e) => { if (e.target.tagName === 'IMG') programar(); }, true);
  gestos();
  programar();
}

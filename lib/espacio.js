// Espacio propio del panel: páginas con bloques, bases de datos con vistas e issues tipo Linear.
// Aquí solo va la lógica pura (validar, limpiar y plantillas); el acceso a la base está en
// api/espacio.js y lib/supabase.js. Así se prueba sin red.
import { randomUUID } from 'node:crypto';
import { ErrorPeticion } from './http.js';
import { leerUsuarios } from './usuarios.js';

export const TIPOS_BLOQUE = ['parrafo', 'h1', 'h2', 'h3', 'lista', 'numerada', 'tarea', 'cita', 'aviso', 'codigo', 'separador', 'subpagina'];
export const TIPOS_PROPIEDAD = ['texto', 'numero', 'seleccion', 'multiseleccion', 'estado', 'fecha', 'persona', 'casilla', 'url'];
export const TIPOS_VISTA = ['tabla', 'kanban', 'lista'];
export const COLORES = ['gris', 'marron', 'naranja', 'amarillo', 'verde', 'azul', 'morado', 'rosa', 'rojo'];

export const MAX_BLOQUES = 2000;
export const MAX_TEXTO_BLOQUE = 20000;
export const MAX_PROPIEDADES = 40;
// Una caja fuerte cifrada guarda como mucho unos 3 MB de texto cifrado.
export const MAX_CAJA = 3_000_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const esId = (valor) => typeof valor === 'string' && UUID.test(valor);
const idCorto = (valor) => (typeof valor === 'string' && /^[a-z0-9_-]{1,40}$/i.test(valor) ? valor : randomUUID().slice(0, 8));
const textoPlano = (valor, max) => (typeof valor === 'string' ? valor.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, max) : '');

// ── Texto con formato ────────────────────────────────────────────────────────
// Los bloques guardan su texto como HTML muy limitado (negrita, cursiva, subrayado,
// tachado, código y enlaces http/https). Todo lo demás se quita o se escapa. El navegador
// lo vuelve a limpiar al pintarlo.
const ETIQUETAS = { b: 'b', strong: 'b', i: 'i', em: 'i', u: 'u', s: 's', strike: 's', del: 's', code: 'code', a: 'a', br: 'br' };
const ENTIDAD = /^&(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,31});/i;

function escaparTexto(trozo) {
  let salida = '';
  for (let i = 0; i < trozo.length; i++) {
    const c = trozo[i];
    if (c === '&') {
      const m = trozo.slice(i).match(ENTIDAD);
      if (m) { salida += m[0]; i += m[0].length - 1; } else salida += '&amp;';
    } else if (c === '<') salida += '&lt;';
    else if (c === '>') salida += '&gt;';
    else if (c === '"') salida += '&quot;';
    else salida += c;
  }
  return salida;
}

function hrefSeguro(atributos) {
  const m = atributos.match(/\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
  const href = (m ? m[1] ?? m[2] ?? m[3] : '').replace(/&amp;/g, '&').trim();
  if (/^https?:\/\/[^\s"'<>]+$/i.test(href)) return href;
  if (/^#[a-z0-9/_-]*$/i.test(href)) return href;
  return null;
}

export function limpiarHtml(entrada) {
  const html = textoPlano(entrada, MAX_TEXTO_BLOQUE);
  const abiertas = [];
  let salida = '';
  let ultimo = 0;
  const reEtiqueta = /<(\/?)([a-z][a-z0-9]*)\b([^<>]*)>/gi;
  for (const m of html.matchAll(reEtiqueta)) {
    salida += escaparTexto(html.slice(ultimo, m.index));
    ultimo = m.index + m[0].length;
    const [, cierre, nombre, atributos] = m;
    const etiqueta = ETIQUETAS[nombre.toLowerCase()];
    if (!etiqueta) continue;
    if (etiqueta === 'br') { if (!cierre) salida += '<br>'; continue; }
    if (cierre) {
      const pos = abiertas.lastIndexOf(etiqueta);
      if (pos === -1) continue;
      // Cierra lo que quedó abierto dentro, para que el HTML siempre quede bien anidado.
      while (abiertas.length > pos) salida += `</${abiertas.pop()}>`;
      continue;
    }
    if (etiqueta === 'a') {
      const href = hrefSeguro(atributos);
      if (!href) continue;
      const externo = /^https?:/i.test(href);
      salida += `<a href="${escaparTexto(href)}"${externo ? ' target="_blank" rel="noopener noreferrer"' : ''}>`;
    } else salida += `<${etiqueta}>`;
    abiertas.push(etiqueta);
  }
  salida += escaparTexto(html.slice(ultimo));
  while (abiertas.length) salida += `</${abiertas.pop()}>`;
  return salida;
}

// ── Bloques ──────────────────────────────────────────────────────────────────
export function limpiarBloques(bloques) {
  if (!Array.isArray(bloques)) throw new ErrorPeticion('El contenido de la página no es válido.');
  if (bloques.length > MAX_BLOQUES) throw new ErrorPeticion(`Una página admite como mucho ${MAX_BLOQUES} bloques.`);
  return bloques.map((b) => {
    const tipo = TIPOS_BLOQUE.includes(b?.tipo) ? b.tipo : 'parrafo';
    const bloque = { id: idCorto(b?.id), tipo };
    if (tipo === 'separador') return bloque;
    if (tipo === 'subpagina') {
      if (!esId(b.pagina)) throw new ErrorPeticion('Un enlace a subpágina no es válido.');
      return { ...bloque, pagina: b.pagina };
    }
    // El código es texto plano escapado (sin formato): cualquier «<» que llegue sin escapar se escapa.
    if (tipo === 'codigo') return { ...bloque, texto: escaparTexto(textoPlano(b.texto, MAX_TEXTO_BLOQUE)), lenguaje: textoPlano(b.lenguaje, 30) };
    bloque.texto = limpiarHtml(b.texto ?? '');
    if (tipo === 'tarea') bloque.hecha = b.hecha === true;
    if (tipo === 'aviso') bloque.icono = textoPlano(b.icono, 16) || '💡';
    if (['lista', 'numerada', 'tarea'].includes(tipo)) bloque.nivel = Math.max(0, Math.min(4, Number.parseInt(b.nivel, 10) || 0));
    return bloque;
  });
}

// ── Caja fuerte ──────────────────────────────────────────────────────────────
// El contenido de una caja fuerte se cifra en el navegador (AES-256-GCM) con una clave que
// sale de la contraseña (PBKDF2-SHA256). Al servidor y a la base solo llega el sobre cifrado:
// ni el panel, ni Supabase, ni Vercel ven la contraseña ni el texto. Aquí solo se comprueba
// que el sobre tiene la forma esperada, para que no se cuele otra cosa en la columna.
const B64 = /^[A-Za-z0-9_-]+$/;
const trozo = (valor, min, max) => typeof valor === 'string' && B64.test(valor) && valor.length >= min && valor.length <= max;
const llaveEnvuelta = (k) => k && typeof k === 'object' && trozo(k.sal, 16, 64) && trozo(k.iv, 16, 16) && trozo(k.dato, 40, 80);

export function limpiarCaja(caja) {
  if (!caja || typeof caja !== 'object' || Array.isArray(caja)) throw new ErrorPeticion('La caja fuerte no es válida.');
  const iter = Number(caja.iter);
  const valida = caja.v === 1
    && Number.isInteger(iter) && iter >= 100_000 && iter <= 5_000_000
    && llaveEnvuelta(caja.clave)
    && (caja.recuperacion == null || llaveEnvuelta(caja.recuperacion))
    && trozo(caja.iv, 16, 16)
    && trozo(caja.datos, 22, MAX_CAJA);
  if (!valida) throw new ErrorPeticion('La caja fuerte no es válida: solo se guarda contenido cifrado.');
  const llave = (k) => ({ sal: k.sal, iv: k.iv, dato: k.dato });
  return { v: 1, iter, clave: llave(caja.clave), recuperacion: caja.recuperacion ? llave(caja.recuperacion) : null, iv: caja.iv, datos: caja.datos };
}

// ── Esquema de las bases ─────────────────────────────────────────────────────
function limpiarOpciones(opciones) {
  if (!Array.isArray(opciones)) return [];
  const vistas = new Set();
  return opciones
    .map((o) => ({ nombre: textoPlano(o?.nombre, 60).trim(), color: COLORES.includes(o?.color) ? o.color : 'gris', ...(o?.grupo ? { grupo: ['pendiente', 'en-curso', 'hecho'].includes(o.grupo) ? o.grupo : 'pendiente' } : {}) }))
    .filter((o) => o.nombre && !vistas.has(o.nombre) && vistas.add(o.nombre))
    .slice(0, 100);
}

export function limpiarEsquema(esquema) {
  if (!esquema || typeof esquema !== 'object') throw new ErrorPeticion('El esquema de la base no es válido.');
  const propiedades = (Array.isArray(esquema.propiedades) ? esquema.propiedades : []).slice(0, MAX_PROPIEDADES).map((p) => {
    const tipo = TIPOS_PROPIEDAD.includes(p?.tipo) ? p.tipo : 'texto';
    const propiedad = { id: idCorto(p?.id), nombre: textoPlano(p?.nombre, 80).trim() || 'Sin nombre', tipo };
    if (['seleccion', 'multiseleccion', 'estado'].includes(tipo)) propiedad.opciones = limpiarOpciones(p.opciones);
    return propiedad;
  });
  const ids = new Set(propiedades.map((p) => p.id));
  if (ids.size !== propiedades.length) throw new ErrorPeticion('Hay dos propiedades con el mismo id.');
  const agrupables = new Set(propiedades.filter((p) => ['seleccion', 'estado', 'persona'].includes(p.tipo)).map((p) => p.id));
  const vistas = (Array.isArray(esquema.vistas) ? esquema.vistas : []).slice(0, 20).map((v) => {
    const tipo = TIPOS_VISTA.includes(v?.tipo) ? v.tipo : 'tabla';
    const vista = { id: idCorto(v?.id), nombre: textoPlano(v?.nombre, 60).trim() || 'Vista', tipo };
    if (tipo === 'kanban') vista.agrupar = agrupables.has(v.agrupar) ? v.agrupar : [...agrupables][0] || null;
    if (ids.has(v?.ordenar?.propiedad) || v?.ordenar?.propiedad === 'titulo' || v?.ordenar?.propiedad === 'editada') {
      vista.ordenar = { propiedad: v.ordenar.propiedad, sentido: v.ordenar.sentido === 'desc' ? 'desc' : 'asc' };
    }
    if (Array.isArray(v?.filtros)) {
      vista.filtros = v.filtros.filter((f) => ids.has(f?.propiedad)).slice(0, 10)
        .map((f) => ({ propiedad: f.propiedad, operador: ['es', 'no-es', 'contiene', 'vacio', 'no-vacio'].includes(f.operador) ? f.operador : 'es', valor: textoPlano(String(f.valor ?? ''), 200) }));
    }
    if (Array.isArray(v?.ocultas)) vista.ocultas = v.ocultas.filter((id) => ids.has(id));
    return vista;
  });
  if (!vistas.length) vistas.push({ id: 'tabla', nombre: 'Tabla', tipo: 'tabla' });
  const prefijo = textoPlano(esquema.prefijo, 8).toUpperCase().replace(/[^A-Z0-9]/g, '');
  return { propiedades, vistas, ...(prefijo ? { prefijo } : {}) };
}

// Los valores de una fila, comprobados contra el esquema de su base.
export function limpiarValores(valores, esquema, personas = []) {
  if (!valores || typeof valores !== 'object') return {};
  const limpio = {};
  for (const p of esquema?.propiedades || []) {
    if (!(p.id in valores)) continue;
    const v = valores[p.id];
    if (v === null || v === '') { limpio[p.id] = null; continue; }
    const opciones = new Set((p.opciones || []).map((o) => o.nombre));
    switch (p.tipo) {
      case 'texto': limpio[p.id] = textoPlano(String(v), 5000); break;
      case 'numero': { const n = Number(v); limpio[p.id] = Number.isFinite(n) ? n : null; break; }
      case 'seleccion':
      case 'estado': limpio[p.id] = opciones.has(v) ? v : null; break;
      case 'multiseleccion': limpio[p.id] = Array.isArray(v) ? [...new Set(v.filter((x) => opciones.has(x)))] : []; break;
      case 'fecha': limpio[p.id] = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null; break;
      case 'persona': limpio[p.id] = personas.includes(v) ? v : null; break;
      case 'casilla': limpio[p.id] = v === true; break;
      case 'url': limpio[p.id] = typeof v === 'string' && /^https?:\/\/\S+$/i.test(v.trim()) ? v.trim().slice(0, 2000) : null; break;
      default: break;
    }
  }
  return limpio;
}

// Al cambiar el esquema, las filas pierden los valores de propiedades borradas u opciones quitadas.
export const valoresSegunEsquema = (valores, esquema, personas) => limpiarValores(valores, esquema, personas);

// Personas que se pueden asignar en el espacio. Con el login de Supabase ya no hace falta
// PANEL_USUARIOS; si no está, son Miguel y Pablo.
export function personasDelPanel(valor = process.env.PANEL_USUARIOS) {
  const nombres = [...leerUsuarios(valor || '').values()].map((u) => u.nombre);
  return nombres.length ? nombres : ['Miguel', 'Pablo'];
}

// ── Plantillas ───────────────────────────────────────────────────────────────
const opcion = (nombre, color, grupo) => ({ nombre, color, ...(grupo ? { grupo } : {}) });

export const PLANTILLAS = {
  pagina: () => ({ tipo: 'pagina', titulo: '', icono: '', contenido: [{ id: 'p1', tipo: 'parrafo', texto: '' }] }),

  // Caja fuerte: nace vacía y sin contraseña; la primera persona que la abre la pone.
  caja: () => ({ tipo: 'caja', titulo: 'Caja fuerte', icono: '🔐', contenido: [] }),

  base: () => ({
    tipo: 'base',
    titulo: 'Base sin título',
    icono: '🗂️',
    esquema: {
      propiedades: [
        { id: 'estado', nombre: 'Estado', tipo: 'estado', opciones: [opcion('Por hacer', 'gris', 'pendiente'), opcion('En curso', 'azul', 'en-curso'), opcion('Hecho', 'verde', 'hecho')] },
        { id: 'etiquetas', nombre: 'Etiquetas', tipo: 'multiseleccion', opciones: [] },
        { id: 'responsable', nombre: 'Responsable', tipo: 'persona' },
      ],
      vistas: [
        { id: 'tabla', nombre: 'Tabla', tipo: 'tabla' },
        { id: 'tablero', nombre: 'Tablero', tipo: 'kanban', agrupar: 'estado' },
      ],
    },
  }),

  // Issues tipo Linear: numeradas (OSI-1…), con estado, prioridad, asignado, proyecto y ciclo.
  issues: ({ prefijo = 'OSI' } = {}) => ({
    tipo: 'base',
    titulo: 'Issues',
    icono: '🎯',
    esquema: {
      prefijo,
      propiedades: [
        { id: 'estado', nombre: 'Estado', tipo: 'estado', opciones: [opcion('Backlog', 'gris', 'pendiente'), opcion('Por hacer', 'gris', 'pendiente'), opcion('En curso', 'amarillo', 'en-curso'), opcion('En revisión', 'morado', 'en-curso'), opcion('Hecho', 'verde', 'hecho'), opcion('Cancelado', 'rojo', 'hecho')] },
        { id: 'prioridad', nombre: 'Prioridad', tipo: 'seleccion', opciones: [opcion('Urgente', 'rojo'), opcion('Alta', 'naranja'), opcion('Media', 'amarillo'), opcion('Baja', 'azul'), opcion('Sin prioridad', 'gris')] },
        { id: 'asignado', nombre: 'Asignado', tipo: 'persona' },
        { id: 'proyecto', nombre: 'Proyecto', tipo: 'seleccion', opciones: [] },
        { id: 'etiquetas', nombre: 'Etiquetas', tipo: 'multiseleccion', opciones: [opcion('Bug', 'rojo'), opcion('Mejora', 'azul'), opcion('Funcionalidad', 'verde')] },
        { id: 'ciclo', nombre: 'Ciclo', tipo: 'seleccion', opciones: [] },
        { id: 'estimacion', nombre: 'Estimación', tipo: 'numero' },
        { id: 'limite', nombre: 'Fecha límite', tipo: 'fecha' },
        { id: 'pr', nombre: 'PR', tipo: 'url' },
      ],
      vistas: [
        { id: 'tablero', nombre: 'Tablero', tipo: 'kanban', agrupar: 'estado' },
        { id: 'mias', nombre: 'Mis issues', tipo: 'lista', filtros: [{ propiedad: 'asignado', operador: 'es', valor: '@yo' }] },
        { id: 'todas', nombre: 'Todas', tipo: 'tabla', ordenar: { propiedad: 'editada', sentido: 'desc' } },
      ],
    },
  }),

  wiki: () => ({
    tipo: 'pagina',
    titulo: 'Wiki',
    icono: '📚',
    contenido: [
      { id: 'w1', tipo: 'aviso', icono: '📌', texto: 'Documentación del equipo: procesos, accesos, clientes y decisiones. Crea subpáginas con el botón «+» o escribiendo <code>/</code>.' },
      { id: 'w2', tipo: 'h2', texto: 'Cómo trabajamos' },
      { id: 'w3', tipo: 'lista', texto: '' },
    ],
  }),
};

export function nuevaPagina({ plantilla = 'pagina', padre = null, base = null, titulo, icono, valores, prefijo, usuario = '' }, baseFila = null, personas = []) {
  const crear = PLANTILLAS[plantilla];
  if (!crear) throw new ErrorPeticion('Esa plantilla no existe.');
  if (padre != null && !esId(padre)) throw new ErrorPeticion('La página padre no es válida.');
  if (base != null && !esId(base)) throw new ErrorPeticion('La base no es válida.');
  if (base && plantilla === 'caja') throw new ErrorPeticion('Una caja fuerte no puede ser una fila de una base.');
  const datos = crear({ prefijo: textoPlano(prefijo, 8).toUpperCase().replace(/[^A-Z0-9]/g, '') || undefined });
  const fila = {
    tipo: base ? 'pagina' : datos.tipo,
    padre_id: base || padre || null,
    base_id: base || null,
    titulo: textoPlano(titulo ?? datos.titulo, 300).trim(),
    icono: textoPlano(icono ?? datos.icono, 16),
    contenido: limpiarBloques(base ? [] : datos.contenido || []),
    esquema: !base && datos.esquema ? limpiarEsquema(datos.esquema) : null,
    propiedades: base ? limpiarValores(valores || {}, baseFila?.esquema, personas) : {},
    creada_por: usuario,
    editada_por: usuario,
  };
  return fila;
}

// Qué columnas se pueden cambiar en un guardado y cómo se limpian.
export function cambiosPermitidos(cambios, pagina, { personas = [], baseFila = null } = {}) {
  if (!cambios || typeof cambios !== 'object') throw new ErrorPeticion('No hay cambios.');
  const salida = {};
  if ('titulo' in cambios) salida.titulo = textoPlano(cambios.titulo, 300);
  if ('icono' in cambios) salida.icono = textoPlano(cambios.icono, 16);
  if ('contenido' in cambios) {
    // El contenido de una caja fuerte solo viaja cifrado, en «caja».
    if (pagina.tipo === 'caja') throw new ErrorPeticion('El contenido de una caja fuerte solo se guarda cifrado.');
    salida.contenido = limpiarBloques(cambios.contenido);
  }
  if ('caja' in cambios) {
    if (pagina.tipo !== 'caja') throw new ErrorPeticion('Solo una caja fuerte guarda contenido cifrado.');
    salida.caja = limpiarCaja(cambios.caja);
  }
  if ('archivada' in cambios) salida.archivada = cambios.archivada === true;
  if ('orden' in cambios && Number.isFinite(Number(cambios.orden))) salida.orden = Number(cambios.orden);
  if ('esquema' in cambios) {
    if (pagina.tipo !== 'base') throw new ErrorPeticion('Solo las bases tienen esquema.');
    salida.esquema = limpiarEsquema(cambios.esquema);
    // El prefijo no se puede quitar ni cambiar después: los números ya dados se quedan.
    if (pagina.esquema?.prefijo) salida.esquema.prefijo = pagina.esquema.prefijo;
    else delete salida.esquema.prefijo;
  }
  if ('propiedades' in cambios) {
    if (!pagina.base_id || !baseFila) throw new ErrorPeticion('Solo las filas de una base tienen propiedades.');
    salida.propiedades = { ...(pagina.propiedades || {}), ...limpiarValores(cambios.propiedades, baseFila.esquema, personas) };
  }
  if ('padre_id' in cambios) {
    if (pagina.base_id) throw new ErrorPeticion('Una fila no se puede sacar de su base.');
    if (cambios.padre_id !== null && !esId(cambios.padre_id)) throw new ErrorPeticion('La página padre no es válida.');
    if (cambios.padre_id === pagina.id) throw new ErrorPeticion('Una página no puede estar dentro de sí misma.');
    salida.padre_id = cambios.padre_id;
  }
  if (!Object.keys(salida).length) throw new ErrorPeticion('No hay cambios.');
  return salida;
}

// ¿Mover «id» dentro de «destino» crearía un ciclo? padres: Map id → padre_id.
export function creaCiclo(id, destino, padres) {
  let actual = destino;
  for (let i = 0; actual && i < 1000; i++) {
    if (actual === id) return true;
    actual = padres.get(actual) ?? null;
  }
  return false;
}

// Identificador visible de una fila numerada: «OSI-12».
export const identificador = (fila, base) => (fila?.numero && base?.esquema?.prefijo ? `${base.esquema.prefijo}-${fila.numero}` : null);

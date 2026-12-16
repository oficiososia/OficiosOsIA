// Supabase de mentira para las pruebas: imita lo poco de PostgREST que usa el panel (filtros
// eq/neq/is/gte, or=(…), embebidos con (count), insertar, upsert con on_conflict, actualizar y
// borrar) sobre tablas en memoria. Se engancha a globalThis.fetch y deja pasar lo demás.
import { randomUUID } from 'node:crypto';

export const URL_FALSA = 'https://falso.supabase.co';

const valorDe = (texto) => {
  const v = decodeURIComponent(texto);
  if (v === 'null') return null;
  if (v === 'true') return true;
  if (v === 'false') return false;
  return v;
};

function cumple(fila, columna, condicion) {
  const [op, ...resto] = condicion.split('.');
  const crudo = resto.join('.');
  const v = fila[columna];
  if (op === 'is') return crudo === 'null' ? v == null : v === valorDe(crudo);
  if (op === 'eq') {
    if (crudo === '%7B%7D' || crudo === '{}') return Array.isArray(v) && v.length === 0;
    return String(v ?? '') === String(valorDe(crudo));
  }
  if (op === 'neq') return String(v ?? '') !== String(valorDe(crudo));
  if (op === 'gte') return String(v ?? '') >= String(valorDe(crudo));
  if (op === 'ilike') {
    const patron = valorDe(crudo).toLowerCase().replace(/\*/g, '');
    return String(v ?? '').toLowerCase().includes(patron);
  }
  throw new Error(`Filtro no simulado: ${columna}=${condicion}`);
}

function filtrar(filas, parametros) {
  return filas.filter((f) => {
    for (const [clave, valor] of parametros) {
      if (['select', 'order', 'limit', 'on_conflict'].includes(clave)) continue;
      if (clave === 'or') {
        const partes = decodeURIComponent(valor).replace(/^\(|\)$/g, '').split(',');
        if (!partes.some((p) => { const i = p.indexOf('.'); return cumple(f, p.slice(0, i), p.slice(i + 1)); })) return false;
        continue;
      }
      if (!cumple(f, clave, valor)) return false;
    }
    return true;
  });
}

export function supabaseFalso(tablas = {}, { siguiente } = {}) {
  const datos = Object.fromEntries(Object.entries(tablas).map(([k, v]) => [k, v.map((f) => ({ ...f }))]));
  const llamadas = [];
  process.env.SUPABASE_URL = URL_FALSA;
  process.env.SUPABASE_SECRET_KEY = 'sb_secret_de_pruebas';
  const original = globalThis.fetch;
  globalThis.fetch = async (url, opciones = {}) => {
    if (!String(url).startsWith(`${URL_FALSA}/rest/v1/`)) {
      if (siguiente) return siguiente(url, opciones);
      return original(url, opciones);
    }
    const u = new URL(url);
    const tabla = u.pathname.replace('/rest/v1/', '');
    const metodo = opciones.method || 'GET';
    const cuerpo = opciones.body ? JSON.parse(opciones.body) : null;
    llamadas.push({ tabla, metodo, parametros: Object.fromEntries(u.searchParams), cuerpo });
    datos[tabla] ||= [];
    const parametros = [...u.search.slice(1).split('&').filter(Boolean).map((p) => { const i = p.indexOf('='); return [p.slice(0, i), p.slice(i + 1)]; })];
    const ahora = new Date().toISOString();
    const conEmbebidos = (filas) => {
      const select = decodeURIComponent(u.searchParams.get('select') || '*');
      return filas.map((f) => {
        const salida = { ...f };
        for (const m of select.matchAll(/(?:(\w+):)?(\w+)(?:!(\w+))?\(count\)/g)) {
          const [, alias, otra, columna] = m;
          const fk = columna || `${tabla.replace(/s$/, '')}_id`;
          salida[alias || otra] = [{ count: (datos[otra] || []).filter((x) => x[fk] === f.id).length }];
        }
        return salida;
      });
    };
    if (metodo === 'GET') {
      let filas = filtrar(datos[tabla], parametros);
      const limite = Number(u.searchParams.get('limit'));
      if (limite) filas = filas.slice(0, limite);
      return Response.json(conEmbebidos(filas));
    }
    if (metodo === 'POST') {
      const nuevas = (Array.isArray(cuerpo) ? cuerpo : [cuerpo]).map((c) => ({ id: randomUUID(), creada_en: ahora, creado_en: ahora, editada_en: ahora, ...c }));
      const conflicto = u.searchParams.get('on_conflict')?.split(',');
      const salida = [];
      for (const n of nuevas) {
        const existente = conflicto && datos[tabla].find((f) => conflicto.every((c) => f[c] === n[c]));
        if (existente) { Object.assign(existente, { ...n, id: existente.id, editada_en: ahora }); salida.push(existente); } else { datos[tabla].push(n); salida.push(n); }
      }
      return Response.json(salida, { status: 201 });
    }
    if (metodo === 'PATCH') {
      const filas = filtrar(datos[tabla], parametros);
      for (const f of filas) Object.assign(f, cuerpo, { editada_en: ahora });
      return Response.json(filas);
    }
    if (metodo === 'DELETE') {
      const filas = filtrar(datos[tabla], parametros);
      datos[tabla] = datos[tabla].filter((f) => !filas.includes(f));
      return Response.json(filas);
    }
    return new Response('no', { status: 405 });
  };
  return { datos, llamadas, restaurar: () => { globalThis.fetch = original; } };
}

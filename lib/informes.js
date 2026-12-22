// Clientes › Informes: los informes del Super Admin de cada cliente corren en el navegador con su
// propio código (site/panel/informes/<cliente>/, ver scripts/informes.mjs), y cada lectura de su
// base de datos pasa por aquí: el navegador manda la petición que haría supabase-js y el servidor
// la hace con la clave secreta del cliente (que no llega nunca al navegador).
//
// Solo se lee: tablas con GET/HEAD y funciones (RPC). Algunas funciones de informes solo dejan
// entrar a un super admin (miran auth.uid()); con la clave secreta no hay usuario, así que si una
// RPC dice «no tienes permiso», se repite como su super admin a través de la API de Supabase
// (con el token sbp_ del .env), en una sola consulta y sin tocar nada de su base de datos.
import { ErrorPeticion } from './http.js';
import { cabeceras as cabecerasClave } from './supabase.js';
import { abrirServicio, claveSupabase, ErrorServicio, validarCredenciales } from './superadmin.js';

const NOMBRE = '[A-Za-z_][A-Za-z0-9_]{0,62}';
const RUTA_TABLA = new RegExp(`^rest/v1/(${NOMBRE})$`);
const RUTA_RPC = new RegExp(`^rest/v1/rpc/(${NOMBRE})$`);
const CABECERAS = ['accept', 'prefer', 'range', 'range-unit', 'accept-profile', 'content-profile', 'content-type'];
const MAX_RESPUESTA = 4_000_000;
const MAX_CUERPO = 200_000;

// ── Validación de lo que manda el navegador ──

export function validarPeticion(c = {}) {
  const metodo = String(c.metodo ?? 'GET').toUpperCase();
  const ruta = String(c.ruta ?? '').replace(/^\/+/, '');
  const consulta = String(c.consulta ?? '').replace(/^\?/, '');
  if (consulta.length > 8000) throw new ErrorPeticion('Consulta demasiado larga.');
  const cuerpo = c.cuerpo == null ? null : String(c.cuerpo);
  if (cuerpo && cuerpo.length > MAX_CUERPO) throw new ErrorPeticion('Petición demasiado grande.');
  const cabeceras = {};
  for (const k of CABECERAS) {
    const v = c.cabeceras?.[k];
    if (typeof v === 'string' && v.length < 500 && !/[\r\n]/.test(v)) cabeceras[k] = v;
  }
  if (ruta === 'auth/v1/user' && metodo === 'GET') return { tipo: 'usuario', metodo, ruta, consulta, cabeceras, cuerpo: null };
  const rpc = ruta.match(RUTA_RPC);
  if (rpc) {
    if (!['GET', 'HEAD', 'POST'].includes(metodo)) throw new ErrorPeticion('Los informes solo leen.', 405);
    let args = {};
    if (metodo === 'POST' && cuerpo) {
      try { args = JSON.parse(cuerpo); } catch { throw new ErrorPeticion('Argumentos de la función no válidos.'); }
    } else if (metodo !== 'POST') {
      args = Object.fromEntries(new URLSearchParams(consulta));
    }
    if (!args || typeof args !== 'object' || Array.isArray(args)) throw new ErrorPeticion('Argumentos de la función no válidos.');
    return { tipo: 'rpc', funcion: rpc[1], args, metodo, ruta, consulta, cabeceras, cuerpo };
  }
  const tabla = ruta.match(RUTA_TABLA);
  if (tabla) {
    if (!['GET', 'HEAD'].includes(metodo)) throw new ErrorPeticion('Los informes solo leen: no se puede cambiar nada de su base de datos desde aquí.', 405);
    return { tipo: 'tabla', tabla: tabla[1], metodo, ruta, consulta, cabeceras, cuerpo: null };
  }
  throw new ErrorPeticion('Esa dirección no es de los informes.', 400);
}

// ── Llamadas a su base de datos ──

async function llamarRest(cliente, clave, p) {
  const base = cliente.supabase_url.replace(/\/+$/, '');
  const url = `${base}/${p.ruta}${p.consulta ? `?${p.consulta}` : ''}`;
  let respuesta;
  try {
    respuesta = await fetch(url, {
      method: p.metodo,
      headers: { ...p.cabeceras, ...cabecerasClave(clave) },
      body: p.metodo === 'POST' ? (p.cuerpo ?? '{}') : undefined,
      signal: AbortSignal.timeout(55_000),
    });
  } catch (error) {
    return errorComoPostgrest(502, error.name === 'TimeoutError' ? 'Su base de datos tarda demasiado en contestar.' : 'No se llega a su base de datos.');
  }
  const texto = p.metodo === 'HEAD' ? '' : await respuesta.text();
  if (texto.length > MAX_RESPUESTA) return errorComoPostgrest(413, 'La respuesta es demasiado grande para el panel. Prueba con un periodo más corto.');
  const salida = {};
  for (const k of ['content-type', 'content-range', 'preference-applied']) {
    const v = respuesta.headers.get(k);
    if (v) salida[k] = v;
  }
  return { estado: respuesta.status, cabeceras: salida, cuerpo: texto };
}

const errorComoPostgrest = (estado, message, code = 'PANEL') => ({
  estado,
  cabeceras: { 'content-type': 'application/json' },
  cuerpo: JSON.stringify({ message, code, details: null, hint: null }),
});

// ¿La función ha dicho que hace falta ser super admin (o tener un permiso)?
export function esFaltaDePermiso(r) {
  if (r.estado !== 401 && r.estado !== 403 && r.estado !== 400) return false;
  let e = null;
  try { e = JSON.parse(r.cuerpo || 'null'); } catch { return false; }
  if (e?.code === '42501') return true;
  return r.estado !== 400 && /permis|super ?admin|not allowed|permission denied/i.test(String(e?.message || ''));
}

// ── RPC como su super admin, con la API de Supabase ──

// Literal SQL de un valor JSON, para el tipo del argumento.
export function literalSql(valor, tipo) {
  if (valor === null || valor === undefined) return `NULL::${tipo}`;
  const texto = (t) => `'${String(t).replace(/'/g, "''")}'`;
  if (/^jsonb?$/.test(tipo)) return `${texto(JSON.stringify(valor))}::${tipo}`;
  if (tipo.endsWith('[]') && Array.isArray(valor)) {
    return `(select coalesce(array_agg(x), '{}') from jsonb_array_elements_text(${texto(JSON.stringify(valor))}::jsonb) x)::${tipo}`;
  }
  if (typeof valor === 'object') return `${texto(JSON.stringify(valor))}::${tipo}`;
  return `${texto(valor)}::${tipo}`;
}

const TIPO = /^[a-z_][a-z0-9_ ]*(\(\d+(,\d+)?\))?(\[\])?$/i;

// La firma de la función (en el esquema public) que encaja con los argumentos que llegan.
export function elegirFirma(firmas, args) {
  const nombres = Object.keys(args);
  for (const f of firmas) {
    const entrada = f.nombres_entrada || [];
    const obligatorios = entrada.slice(0, Math.max(0, entrada.length - (f.por_defecto || 0)));
    if (nombres.every((n) => entrada.includes(n)) && obligatorios.every((n) => nombres.includes(n))) return f;
  }
  return null;
}

// La consulta que llama a la función como su super admin y devuelve lo mismo que PostgREST.
export function sqlComoSuperAdmin(funcion, firma, args) {
  if (!new RegExp(`^${NOMBRE}$`).test(funcion)) throw new ErrorPeticion('Función no válida.');
  const entrada = firma.nombres_entrada || [];
  const tipos = firma.tipos_entrada || [];
  const partes = Object.entries(args).map(([nombre, valor]) => {
    const tipo = tipos[entrada.indexOf(nombre)];
    if (!new RegExp(`^${NOMBRE}$`).test(nombre) || !tipo || !TIPO.test(tipo)) throw new ErrorPeticion(`Argumento no válido: ${nombre}.`);
    // Cada argumento pasa por _yo: así la sesión de su super admin está puesta antes de llamar.
    return `"${nombre}" => (select case when ok is not null then ${literalSql(valor, tipo)} end from _yo)`;
  });
  // Sin argumentos no hay por dónde colar _yo antes de la llamada: se pone en la misma consulta.
  const llamada = `public."${funcion}"(${partes.join(', ')})`;
  let expresion;
  if (firma.conjunto) {
    expresion = ['c', 'p'].includes(firma.clase)
      ? `(select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) from ${llamada} r)`
      : `(select coalesce(jsonb_agg(to_jsonb(r.v)), '[]'::jsonb) from ${llamada} as r(v))`;
  } else if (firma.devuelve === 'void') {
    expresion = `(select null::jsonb from (select ${llamada}) x)`;
  } else {
    expresion = `to_jsonb(${llamada})`;
  }
  return [
    'with _yo as materialized (',
    "  select set_config('request.jwt.claims', json_build_object('sub', s.user_id::text, 'role', 'authenticated', 'email', coalesce(u.email, ''))::text, true) as ok",
    '  from public.super_admins s left join auth.users u on u.id = s.user_id',
    '  order by u.created_at nulls last limit 1',
    `)`,
    `select ${partes.length ? '' : '(select ok from _yo) as _sesion, '}${expresion} as resultado`,
  ].join('\n');
}

const SQL_FIRMAS = (funcion) => `
select coalesce(
  (select array_agg(n order by i) from unnest(p.proargnames, coalesce(p.proargmodes, array_fill('i'::"char", array[coalesce(cardinality(p.proargnames), 0)]))) with ordinality as a(n, m, i) where m in ('i', 'b', 'v')),
  '{}') as nombres_entrada,
  array(select format_type(t, null) from unnest(p.proargtypes::oid[]) t) as tipos_entrada,
  p.pronargdefaults as por_defecto,
  p.proretset as conjunto,
  format_type(p.prorettype, null) as devuelve,
  t.typtype as clase
from pg_proc p join pg_type t on t.oid = p.prorettype
where p.pronamespace = 'public'::regnamespace and p.proname = '${funcion}'
order by p.pronargs desc`;

const firmasRecientes = new Map();

async function rpcComoSuperAdmin(credenciales, p) {
  const s = abrirServicio(credenciales, 'supabase');
  const clave = `${s.cliente.supabase_url}:${p.funcion}`;
  let firmas = firmasRecientes.get(clave);
  if (!firmas || firmas.hasta < Date.now()) {
    firmas = { lista: await s.llamar('/database/query', { method: 'POST', body: { query: SQL_FIRMAS(p.funcion) } }), hasta: Date.now() + 10 * 60_000 };
    firmasRecientes.set(clave, firmas);
  }
  const firma = elegirFirma(firmas.lista || [], p.args);
  if (!firma) return errorComoPostgrest(404, `Su base de datos no tiene la función ${p.funcion} con esos argumentos.`, 'PGRST202');
  let filas;
  try {
    filas = await s.llamar('/database/query', { method: 'POST', body: { query: sqlComoSuperAdmin(p.funcion, firma, p.args) } });
  } catch (error) {
    if (!(error instanceof ErrorServicio)) throw error;
    // «ERROR: 42501: Solo el super admin…» → mismo formato que PostgREST.
    const codigo = error.message.match(/ERROR:\s*([0-9A-Z]{5}):/)?.[1] || 'P0001';
    const mensaje = error.message.replace(/^Supabase:\s*/, '').replace(/^ERROR:\s*([0-9A-Z]{5}:\s*)?/, '').replace(/\.$/, '');
    return errorComoPostgrest(codigo === '42501' ? 403 : 400, mensaje, codigo);
  }
  let resultado = Array.isArray(filas) ? (filas[0]?.resultado ?? null) : null;
  if (/vnd\.pgrst\.object/.test(p.cabeceras.accept || '') && Array.isArray(resultado)) {
    if (resultado.length !== 1) return errorComoPostgrest(406, 'JSON object requested, multiple (or no) rows returned', 'PGRST116');
    [resultado] = resultado;
  }
  const cuerpo = JSON.stringify(resultado);
  if (cuerpo.length > MAX_RESPUESTA) return errorComoPostgrest(413, 'La respuesta es demasiado grande para el panel. Prueba con un periodo más corto.');
  return { estado: 200, cabeceras: { 'content-type': 'application/json' }, cuerpo };
}

// ── El usuario que «mira» (supabase.auth.getUser): su super admin ──

async function superAdmin(cliente, clave) {
  const filas = await llamarRest(cliente, clave, { metodo: 'GET', ruta: 'rest/v1/super_admins', consulta: 'select=user_id&limit=1', cabeceras: { accept: 'application/json' } });
  const id = filas.estado === 200 ? JSON.parse(filas.cuerpo || '[]')[0]?.user_id : null;
  if (!id) return errorComoPostgrest(401, 'Ese cliente no tiene ningún super admin.');
  return llamarRest(cliente, clave, { metodo: 'GET', ruta: `auth/v1/admin/users/${encodeURIComponent(id)}`, consulta: '', cabeceras: { accept: 'application/json' } });
}

// ── Entrada ──

export async function proxyInforme(credenciales, peticion) {
  const p = validarPeticion(peticion);
  const { cliente, clave } = await claveSupabase(credenciales);
  if (p.tipo === 'usuario') return superAdmin(cliente, clave);
  const r = await llamarRest(cliente, clave, p);
  if (p.tipo !== 'rpc' || !esFaltaDePermiso(r)) return r;
  const { tokens } = validarCredenciales(credenciales);
  if (!tokens.SUPABASE_ACCESS_TOKEN) {
    let e = {};
    try { e = JSON.parse(r.cuerpo); } catch { /* sin cuerpo */ }
    return errorComoPostgrest(r.estado, `${e.message || 'Sin permiso.'} Este informe solo lo puede sacar su super admin: añade SUPABASE_ACCESS_TOKEN de este cliente a tu .env.`, e.code || '42501');
  }
  return rpcComoSuperAdmin(credenciales, p);
}

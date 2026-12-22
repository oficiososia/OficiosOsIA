// Clientes › Informes: el navegador corre los informes del Super Admin de cada cliente y cada lectura
// de su base pasa por /api/clientes {accion: 'proxy'} (lib/informes.js). Solo se lee; las RPC que
// exigen ser su super admin se repiten como él con la API de Supabase. Todo se simula con fetch.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import clientesApi from '../lib/api/clientes.js';
import { elegirFirma, esFaltaDePermiso, literalSql, proxyInforme, sqlComoSuperAdmin, validarPeticion } from '../lib/informes.js';
import { cookieSesion, firmar } from '../lib/sesion.js';
import { olvidarClavesRecientes } from '../lib/superadmin.js';

const fetchOriginal = globalThis.fetch;
const REF = 'abcdefghijklmnopqrst';
const URL_CLIENTE = `https://${REF}.supabase.co`;
const TOKEN = `sbp_${'f'.repeat(40)}`; // se monta aquí para que no parezca un token real
const CLAVE = `sb_secret_${'a'.repeat(30)}`; // se monta aquí para que no parezca una clave real
const CRED = { SUPABASE_URL: URL_CLIENTE, SUPABASE_ACCESS_TOKEN: TOKEN };
const ADMIN = '11111111-1111-4111-8111-111111111111';

beforeEach(() => {
  process.env.SESION_SECRETO = 'secreto-de-prueba';
  process.env.PANEL_USUARIOS = 'Miguel:clave-de-prueba,Pablo:clave-de-prueba';
  olvidarClavesRecientes();
});
afterEach(() => { globalThis.fetch = fetchOriginal; });

// Firma de informe_auditoria_mensual(p_mes text) returns jsonb, como la devuelve pg_proc.
const FIRMA_AUDITORIA = { nombres_entrada: ['p_mes'], tipos_entrada: ['text'], por_defecto: 0, conjunto: false, devuelve: 'jsonb', clase: 'b' };

function montar({ rpc = {}, firmas = { informe_auditoria_mensual: [FIRMA_AUDITORIA] }, resultado = { usuarios: [] }, errorSql = null } = {}) {
  const llamadas = [];
  globalThis.fetch = async (url, opciones = {}) => {
    const u = new URL(url);
    const metodo = opciones.method || 'GET';
    const cuerpo = opciones.body ? String(opciones.body) : null;
    llamadas.push({ host: u.host, ruta: u.pathname, consulta: u.search, metodo, cuerpo, cabeceras: opciones.headers });
    if (u.host === 'api.supabase.com') {
      if (opciones.headers.Authorization !== `Bearer ${TOKEN}`) return Response.json({ message: 'Unauthorized' }, { status: 401 });
      if (u.pathname === `/v1/projects/${REF}/api-keys`) return Response.json([{ type: 'secret', name: 'default', api_key: CLAVE }]);
      if (u.pathname === `/v1/projects/${REF}/database/query`) {
        const { query } = JSON.parse(cuerpo);
        if (query.includes('from pg_proc')) {
          const nombre = query.match(/p\.proname = '([a-z_]+)'/)[1];
          return Response.json(firmas[nombre] || []);
        }
        if (errorSql) return Response.json({ message: errorSql }, { status: 400 });
        return Response.json([{ resultado }]);
      }
      return Response.json({ message: 'no simulado' }, { status: 404 });
    }
    if (opciones.headers.apikey !== CLAVE) return Response.json({ message: 'Invalid API key' }, { status: 401 });
    if (u.pathname.startsWith('/rest/v1/rpc/')) {
      const r = rpc[u.pathname.slice('/rest/v1/rpc/'.length)];
      if (r) return r(cuerpo);
      return Response.json({ code: '42501', message: 'Solo el super admin puede generar este informe' }, { status: 403 });
    }
    if (u.pathname === '/rest/v1/super_admins') return Response.json([{ user_id: ADMIN }]);
    if (u.pathname === `/auth/v1/admin/users/${ADMIN}`) return Response.json({ id: ADMIN, email: 'dueno@cliente.es' });
    if (u.pathname === '/rest/v1/votos') {
      return new Response(metodo === 'HEAD' ? null : JSON.stringify([{ id: 1 }]), { headers: { 'content-type': 'application/json', 'content-range': '0-0/1' } });
    }
    return Response.json({ message: 'no simulado' }, { status: 404 });
  };
  return llamadas;
}

const cookie = async () => cookieSesion(await firmar('Pablo', process.env.SESION_SECRETO)).split(';')[0];
async function proxy(peticion, credenciales = CRED) {
  const r = await clientesApi.fetch(new Request('https://panel.test/api/clientes', {
    method: 'POST',
    headers: { cookie: await cookie(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ accion: 'proxy', credenciales, ...peticion }),
  }));
  return { estado: r.status, datos: await r.json() };
}

test('una tabla se lee con la clave secreta del cliente, con su consulta, sus cabeceras y el total', async () => {
  const llamadas = montar();
  const { estado, datos } = await proxy({ metodo: 'GET', ruta: 'rest/v1/votos', consulta: 'select=id&order=id.asc', cabeceras: { accept: 'application/json', prefer: 'count=exact', cookie: 'x' } });
  assert.equal(estado, 200);
  assert.equal(datos.estado, 200);
  assert.deepEqual(JSON.parse(datos.cuerpo), [{ id: 1 }]);
  assert.equal(datos.cabeceras['content-range'], '0-0/1');
  const lectura = llamadas.find((l) => l.ruta === '/rest/v1/votos');
  assert.equal(lectura.consulta, '?select=id&order=id.asc');
  assert.equal(lectura.cabeceras.prefer, 'count=exact');
  assert.equal(lectura.cabeceras.cookie, undefined, 'solo pasan las cabeceras de PostgREST');
  assert.ok(!JSON.stringify(datos).includes(CLAVE), 'la clave no vuelve al navegador');
});

test('los informes solo leen: nada de escribir en tablas ni de ir a otras direcciones', async () => {
  montar();
  for (const metodo of ['POST', 'PATCH', 'DELETE', 'PUT']) {
    const { estado, datos } = await proxy({ metodo, ruta: 'rest/v1/votos', cuerpo: '{}' });
    assert.equal(estado, 405, metodo);
    assert.match(datos.error, /solo leen/);
  }
  for (const ruta of ['functions/v1/rebuild-webs', 'auth/v1/admin/users', 'rest/v1/../auth', 'storage/v1/object/x', 'rest/v1/rpc/x;drop']) {
    const { estado } = await proxy({ metodo: 'GET', ruta });
    assert.equal(estado, 400, ruta);
  }
  assert.equal((await proxy({ metodo: 'DELETE', ruta: 'rest/v1/rpc/borrar_todo' })).estado, 405);
});

test('una RPC que deja entrar con la clave secreta va directa', async () => {
  const llamadas = montar({ rpc: { explorar_compras: () => Response.json([{ nombre: 'Makro', valor: 10 }]) } });
  const { datos } = await proxy({ metodo: 'POST', ruta: 'rest/v1/rpc/explorar_compras', cuerpo: JSON.stringify({ p_desde: '2026-11-01' }) });
  assert.equal(datos.estado, 200);
  assert.deepEqual(JSON.parse(datos.cuerpo), [{ nombre: 'Makro', valor: 10 }]);
  assert.ok(!llamadas.some((l) => l.ruta.endsWith('/database/query')), 'no hace falta la API de Supabase');
});

test('si la RPC exige ser su super admin, se repite como él con la API de Supabase, en una sola consulta', async () => {
  const llamadas = montar({ resultado: { usuarios: [{ email: 'ana@cliente.es' }] } });
  const { datos } = await proxy({ metodo: 'POST', ruta: 'rest/v1/rpc/informe_auditoria_mensual', cuerpo: JSON.stringify({ p_mes: "2026-11'; drop table x; --" }) });
  assert.equal(datos.estado, 200);
  assert.deepEqual(JSON.parse(datos.cuerpo), { usuarios: [{ email: 'ana@cliente.es' }] });
  const sql = JSON.parse(llamadas.filter((l) => l.ruta.endsWith('/database/query')).at(-1).cuerpo).query;
  assert.match(sql, /set_config\('request\.jwt\.claims'/);
  assert.match(sql, /from public\.super_admins/);
  assert.match(sql, /to_jsonb\(public\."informe_auditoria_mensual"\("p_mes" => \(select case when ok is not null then '2026-11''; drop table x; --'::text end from _yo\)\)\)/);
});

test('sin token sbp_ no se puede ser su super admin: se dice qué falta', async () => {
  montar();
  const { datos } = await proxy({ metodo: 'POST', ruta: 'rest/v1/rpc/informe_auditoria_mensual', cuerpo: '{"p_mes":"2026-11"}' }, { SUPABASE_URL: URL_CLIENTE, SUPABASE_SECRET_KEY: CLAVE });
  assert.equal(datos.estado, 403);
  const e = JSON.parse(datos.cuerpo);
  assert.equal(e.code, '42501');
  assert.match(e.message, /SUPABASE_ACCESS_TOKEN/);
});

test('el error de la función como su super admin sale como el de PostgREST', async () => {
  montar({ errorSql: 'ERROR: 22023: Mes inválido (se espera AAAA-MM)' });
  const { datos } = await proxy({ metodo: 'POST', ruta: 'rest/v1/rpc/informe_auditoria_mensual', cuerpo: '{"p_mes":"x"}' });
  assert.equal(datos.estado, 400);
  assert.deepEqual(JSON.parse(datos.cuerpo), { message: 'Mes inválido (se espera AAAA-MM)', code: '22023', details: null, hint: null });
});

test('si su base no tiene la función, PGRST202 (como PostgREST)', async () => {
  montar({ firmas: {} });
  const { datos } = await proxy({ metodo: 'POST', ruta: 'rest/v1/rpc/informe_cheques_regalo', cuerpo: '{"p_desde":"2026-10-01","p_hasta":"2026-11-30"}' });
  assert.equal(datos.estado, 404);
  assert.equal(JSON.parse(datos.cuerpo).code, 'PGRST202');
});

test('supabase.auth.getUser() es su super admin', async () => {
  montar();
  const { datos } = await proxy({ metodo: 'GET', ruta: 'auth/v1/user' });
  assert.equal(datos.estado, 200);
  assert.equal(JSON.parse(datos.cuerpo).email, 'dueno@cliente.es');
});

test('sin credenciales del cliente, error claro', async () => {
  montar();
  const { estado, datos } = await proxy({ metodo: 'GET', ruta: 'rest/v1/votos' }, { SUPABASE_URL: URL_CLIENTE });
  assert.equal(estado, 409);
  assert.match(datos.error, /SUPABASE_ACCESS_TOKEN/);
});

test('SQL como su super admin: conjuntos, escalares, objeto único y sin argumentos', () => {
  const tabla = { nombres_entrada: ['p_desde', 'p_hasta'], tipos_entrada: ['date', 'date'], por_defecto: 0, conjunto: true, devuelve: 'record', clase: 'p' };
  assert.match(sqlComoSuperAdmin('f', tabla, { p_desde: '2026-10-01', p_hasta: '2026-11-30' }), /coalesce\(jsonb_agg\(to_jsonb\(r\)\), '\[\]'::jsonb\) from public\."f"\("p_desde" => .*'2026-10-01'::date.*"p_hasta" => .*'2026-11-30'::date/);
  const textos = { ...tabla, nombres_entrada: [], tipos_entrada: [], devuelve: 'text', clase: 'b' };
  const sql = sqlComoSuperAdmin('g', textos, {});
  assert.match(sql, /jsonb_agg\(to_jsonb\(r\.v\)\).* as r\(v\)/);
  assert.match(sql, /select \(select ok from _yo\) as _sesion, /, 'sin argumentos, la sesión se pone en la misma consulta');
  assert.throws(() => sqlComoSuperAdmin('f', tabla, { 'p_desde" => 1); --': 1 }), /Argumento no válido/);
  assert.throws(() => sqlComoSuperAdmin('f"; drop', tabla, {}), /Función no válida/);
});

test('literales SQL: comillas, nulos, JSON y listas', () => {
  assert.equal(literalSql("O'Brien", 'text'), "'O''Brien'::text");
  assert.equal(literalSql(null, 'date'), 'NULL::date');
  assert.equal(literalSql(3, 'integer'), "'3'::integer");
  assert.equal(literalSql({ a: "b'c" }, 'jsonb'), `'{"a":"b''c"}'::jsonb`);
  assert.match(literalSql(['a', 'b'], 'text[]'), /jsonb_array_elements_text\('\["a","b"\]'::jsonb\) x\)::text\[\]$/);
});

test('elegir la firma por los nombres de los argumentos (con valores por defecto)', () => {
  const a = { nombres_entrada: ['p_mes'], por_defecto: 0 };
  const b = { nombres_entrada: ['p_desde', 'p_hasta', 'p_limite'], por_defecto: 1 };
  assert.equal(elegirFirma([b, a], { p_mes: '2026-11' }), a);
  assert.equal(elegirFirma([b, a], { p_desde: 'x', p_hasta: 'y' }), b);
  assert.equal(elegirFirma([b, a], { p_desde: 'x' }), null);
});

test('qué cuenta como «hace falta ser su super admin»', () => {
  const r = (estado, cuerpo) => ({ estado, cuerpo: JSON.stringify(cuerpo) });
  assert.equal(esFaltaDePermiso(r(403, { code: '42501', message: 'x' })), true);
  assert.equal(esFaltaDePermiso(r(400, { code: '42501', message: 'x' })), true);
  assert.equal(esFaltaDePermiso(r(401, { message: 'No tienes permiso para ver esto' })), true);
  assert.equal(esFaltaDePermiso(r(400, { code: '22023', message: 'Mes inválido' })), false);
  assert.equal(esFaltaDePermiso(r(404, { code: 'PGRST202', message: 'x' })), false);
  assert.equal(esFaltaDePermiso(r(200, [])), false);
});

test('validarPeticion: GET de una RPC lleva los argumentos en la consulta', () => {
  const p = validarPeticion({ metodo: 'GET', ruta: '/rest/v1/rpc/margenes_carta', consulta: '?p_hoy=2026-12-17' });
  assert.equal(p.tipo, 'rpc');
  assert.deepEqual(p.args, { p_hoy: '2026-12-17' });
});

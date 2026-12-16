// Vista «APIs»: gasto de la API de Claude de cada cuenta. Anthropic se simula con fetch.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import apis from '../lib/api/apis.js';
import { cuentasConfiguradas, resumir, vaciarCache } from '../lib/gasto-claude.js';
import { cookieSesion, firmar } from '../lib/sesion.js';

process.env.SESION_SECRETO ||= 'secreto-de-prueba';
const conSesion = async (url) =>
  new Request(url, { headers: { cookie: cookieSesion(await firmar('Pablo', process.env.SESION_SECRETO)).split(';')[0] } });

const fetchOriginal = globalThis.fetch;
const CLAVE_1 = 'sk-ant-admin01-abcdefghijklmnopqrstuvwxyz012345';
const CLAVE_2 = 'sk-ant-admin01-zyxwvutsrqponmlkjihgfedcba543210';
const VARIABLES = ['CLAUDE_ADMIN_1_NOMBRE', 'CLAUDE_ADMIN_1_CLAVE', 'CLAUDE_ADMIN_1_LIMITE', 'CLAUDE_ADMIN_2_NOMBRE', 'CLAUDE_ADMIN_2_CLAVE', 'CLAUDE_ADMIN_2_LIMITE'];

beforeEach(() => {
  for (const v of VARIABLES) delete process.env[v];
  vaciarCache();
});
afterEach(() => {
  globalThis.fetch = fetchOriginal;
  for (const v of VARIABLES) delete process.env[v];
});

const fila = (dia, hora, modelo, centimos) => ({
  starting_at: `${dia}T${hora}:00:00Z`,
  ending_at: `${dia}T${hora}:59:59Z`,
  group: { model: modelo },
  cost: { currency: 'USD', amount: centimos.toFixed(6), list_amount: centimos.toFixed(6), requests: 1 },
});

test('lee las cuentas de Vercel y comprueba que la clave es de administrador', () => {
  const cuentas = cuentasConfiguradas({
    CLAUDE_ADMIN_1_NOMBRE: 'OficiosOsIA', CLAUDE_ADMIN_1_CLAVE: CLAVE_1, CLAUDE_ADMIN_1_LIMITE: '150,5',
    CLAUDE_ADMIN_2_CLAVE: 'sk-ant-api03-normalnormalnormalnormal',
  });
  assert.equal(cuentas.length, 2);
  assert.deepEqual(cuentas.map((c) => [c.nombre, c.limite, c.claveValida]), [['OficiosOsIA', 150.5, true], ['Cuenta 2', null, false]]);
});

const uso = (modelo, clave, peticiones, entrada, salida) => ({
  group: { model: modelo, api_key_id: clave },
  usage: { uncached_input_tokens: entrada, cache_creation: { ephemeral_5m_input_tokens: 10, ephemeral_1h_input_tokens: 0 }, cache_read_input_tokens: 100, output_tokens: salida, server_tool_use: { web_search_requests: 1 }, requests: peticiones },
});

test('resume por día, modelo y clave, con llamadas, tokens, coste por llamada y previsión', () => {
  const ahora = new Date('2026-12-10T12:00:00Z');
  const r = resumir([
    { ...fila('2026-12-01', '10', 'claude-opus-5-5', 4000), group: { model: 'claude-opus-5-5', api_key_id: 'apikey_1' } },
    { ...fila('2026-12-01', '11', 'claude-sonnet-5-5', 1000), group: { model: 'claude-sonnet-5-5', api_key_id: 'apikey_2' } },
    { ...fila('2026-12-10', '09', 'claude-opus-5-5', 2500), group: { model: 'claude-opus-5-5', api_key_id: 'apikey_1' } },
    { starting_at: '2026-12-09T10:00:00Z', group: { model: null, api_key_id: null }, cost: { amount: '500.000000', requests: 0 } },
  ], {
    limite: 100,
    ahora,
    filasUso: [uso('claude-opus-5-5', 'apikey_1', 40, 1000, 500), uso('claude-sonnet-5-5', 'apikey_2', 10, 200, 50)],
    claves: new Map([['apikey_1', { nombre: 'Web', activa: true, pista: 'sk-ant-api03-ab…cd' }]]),
  });
  assert.equal(r.total, 80);
  assert.equal(r.hoy, 25);
  assert.equal(r.dias.length, 10);
  assert.deepEqual(r.dias[0], { fecha: '2026-12-01', importe: 50, llamadas: 2 });
  assert.equal(r.llamadas, 50);
  assert.equal(r.porLlamada, 1.6);
  assert.deepEqual(r.tokens, { entrada: 1200, cacheEscritura: 20, cacheLectura: 200, salida: 550, total: 1970 });
  assert.equal(r.busquedasWeb, 2);
  assert.equal(r.modelos[0].modelo, 'claude-opus-5-5');
  assert.equal(r.modelos[0].importe, 65);
  assert.equal(r.modelos[0].llamadas, 40);
  assert.equal(r.modelos[0].porLlamada, 1.625);
  assert.equal(r.claves[0].nombre, 'Web');
  assert.equal(r.claves.find((k) => k.id === 'apikey_2').nombre, 'Clave …ikey_2');
  assert.match(r.claves.find((k) => k.id === '').nombre, /Sin clave/);
  assert.equal(r.porcentaje, 80);
  assert.equal(r.estado, 'aviso');
  assert.equal(r.prevision, Math.round((80 / 9.5) * 31 * 100) / 100);
  assert.equal(resumir([fila('2026-12-01', '10', 'x', 20000)], { limite: 100, ahora }).estado, 'superado');
  assert.equal(resumir([fila('2026-12-01', '10', 'x', 100)], { limite: 100, ahora }).estado, 'ok');
  assert.equal(resumir([], { ahora }).porLlamada, null);
});

test('/api/apis consulta a Anthropic por cuenta, sigue las páginas y no devuelve la clave', async () => {
  process.env.CLAUDE_ADMIN_1_NOMBRE = 'Empresa';
  process.env.CLAUDE_ADMIN_1_CLAVE = CLAVE_1;
  process.env.CLAUDE_ADMIN_1_LIMITE = '1000';
  process.env.CLAUDE_ADMIN_2_NOMBRE = 'Personal';
  process.env.CLAUDE_ADMIN_2_CLAVE = CLAVE_2;
  const llamadas = [];
  globalThis.fetch = async (url, opciones) => {
    const u = new URL(url);
    llamadas.push({ u, clave: opciones.headers['x-api-key'], beta: opciones.headers['anthropic-beta'] });
    if (opciones.headers['x-api-key'] === CLAVE_2) return Response.json({ error: { message: 'invalid x-api-key' } }, { status: 401 });
    const hoy = new Date().toISOString().slice(0, 8);
    if (u.pathname === '/v1/organizations/api_keys') return Response.json({ data: [{ id: 'apikey_1', name: 'Web clientes', status: 'active', partial_key_hint: 'sk-ant-api03-R2D…igAA' }], has_more: false, last_id: 'apikey_1' });
    if (u.pathname === '/v1/organizations/analytics/usage') return Response.json({ data: [uso('claude-opus-5-5', 'apikey_1', 20, 5000, 900)], has_more: false, next_page: null, data_refreshed_at: '2026-12-16T18:00:00Z' });
    assert.equal(u.pathname, '/v1/organizations/analytics/cost');
    const conClave = (f) => ({ ...f, group: { ...f.group, api_key_id: 'apikey_1' } });
    if (!u.searchParams.get('page')) return Response.json({ data: [conClave(fila(`${hoy}01`, '10', 'claude-opus-5-5', 1234))], has_more: true, next_page: 'p2', data_refreshed_at: '2026-12-16T18:00:00Z' });
    return Response.json({ data: [conClave(fila(`${hoy}01`, '11', 'claude-haiku-5-5', 66))], has_more: false, next_page: null, data_refreshed_at: '2026-12-16T18:00:00Z' });
  };
  const respuesta = await apis.fetch(await conSesion('https://panel.test/api/apis'));
  assert.equal(respuesta.status, 200);
  const texto = await respuesta.text();
  assert.ok(!texto.includes('sk-ant-admin'), 'la clave de administrador no sale del servidor');
  const { cuentas, avisos } = JSON.parse(texto);
  assert.deepEqual(avisos, []);
  assert.equal(cuentas[0].nombre, 'Empresa');
  assert.equal(cuentas[0].total, 13);
  assert.equal(cuentas[0].llamadas, 20);
  assert.equal(cuentas[0].porLlamada, 0.65);
  assert.equal(cuentas[0].modelos.length, 2);
  assert.equal(cuentas[0].claves[0].nombre, 'Web clientes');
  assert.match(cuentas[1].error, /La clave no vale/);
  const coste = llamadas.find((l) => l.u.pathname.endsWith('/cost')).u;
  assert.equal(coste.searchParams.get('time_bucket_width'), '1h');
  assert.deepEqual(coste.searchParams.getAll('group_by[]'), ['model', 'api_key_id']);
  assert.match(coste.searchParams.get('starting_at'), /^\d{4}-\d{2}-01T00:00:00Z$/);
  assert.equal(llamadas[0].beta, 'analytics-usage-cost-2026-08-24');
  const deEmpresa = () => llamadas.filter((l) => l.clave === CLAVE_1).length;
  assert.equal(deEmpresa(), 4, 'dos páginas de coste, uso y claves');

  // La segunda vez sale de la caché salvo que se pida recargar.
  await apis.fetch(await conSesion('https://panel.test/api/apis'));
  assert.equal(deEmpresa(), 4);
  await apis.fetch(await conSesion('https://panel.test/api/apis?recargar=1'));
  assert.equal(deEmpresa(), 8);
});

test('sin cuentas configuradas explica qué poner en Vercel', async () => {
  const { cuentas, avisos } = await (await apis.fetch(await conSesion('https://panel.test/api/apis'))).json();
  assert.deepEqual(cuentas, []);
  assert.match(avisos[0], /CLAUDE_ADMIN_1_CLAVE/);
});

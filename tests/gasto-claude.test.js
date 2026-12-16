// Vista «APIs»: gasto de la API de Claude de cada cuenta. Anthropic se simula con fetch.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import apis from '../lib/api/apis.js';
import { cuentasConfiguradas, resumir, vaciarCache } from '../lib/gasto-claude.js';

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

test('resume por día y por modelo, prevé el mes y avisa cerca del límite', () => {
  const ahora = new Date('2026-12-10T12:00:00Z');
  const r = resumir([
    fila('2026-12-01', '10', 'claude-opus-5-5', 4000),
    fila('2026-12-01', '11', 'claude-sonnet-5-5', 1000),
    fila('2026-12-09', '09', 'claude-opus-5-5', 2500),
    { starting_at: '2026-12-09T10:00:00Z', group: { model: null }, cost: { amount: '500.000000' } },
  ], { limite: 100, ahora });
  assert.equal(r.total, 80);
  assert.equal(r.dias.length, 10);
  assert.equal(r.dias[0].importe, 50);
  assert.equal(r.dias[8].importe, 30);
  assert.equal(r.modelos[0].modelo, 'claude-opus-5-5');
  assert.equal(r.modelos[0].importe, 65);
  assert.equal(r.porcentaje, 80);
  assert.equal(r.estado, 'aviso');
  assert.equal(r.prevision, Math.round((80 / 9.5) * 31 * 100) / 100);
  assert.equal(resumir([fila('2026-12-01', '10', 'x', 20000)], { limite: 100, ahora }).estado, 'superado');
  assert.equal(resumir([fila('2026-12-01', '10', 'x', 100)], { limite: 100, ahora }).estado, 'ok');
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
    assert.equal(u.pathname, '/v1/organizations/analytics/cost');
    if (opciones.headers['x-api-key'] === CLAVE_2) return Response.json({ error: { message: 'invalid x-api-key' } }, { status: 401 });
    const hoy = new Date().toISOString().slice(0, 8);
    if (!u.searchParams.get('page')) return Response.json({ data: [fila(`${hoy}01`, '10', 'claude-opus-5-5', 1234)], has_more: true, next_page: 'p2', data_refreshed_at: '2026-12-16T18:00:00Z' });
    return Response.json({ data: [fila(`${hoy}01`, '11', 'claude-haiku-5-5', 66)], has_more: false, next_page: null, data_refreshed_at: '2026-12-16T18:00:00Z' });
  };
  const respuesta = await apis.fetch(new Request('https://panel.test/api/apis'));
  assert.equal(respuesta.status, 200);
  const texto = await respuesta.text();
  assert.ok(!texto.includes('sk-ant-admin'), 'la clave no sale del servidor');
  const { cuentas, avisos } = JSON.parse(texto);
  assert.deepEqual(avisos, []);
  assert.equal(cuentas[0].nombre, 'Empresa');
  assert.equal(cuentas[0].total, 13);
  assert.equal(cuentas[0].modelos.length, 2);
  assert.match(cuentas[1].error, /La clave no vale/);
  const primera = llamadas[0].u;
  assert.equal(primera.searchParams.get('time_bucket_width'), '1h');
  assert.deepEqual(primera.searchParams.getAll('group_by[]'), ['model']);
  assert.match(primera.searchParams.get('starting_at'), /^\d{4}-\d{2}-01T00:00:00Z$/);
  assert.equal(llamadas[0].beta, 'analytics-usage-cost-2026-08-24');
  assert.equal(llamadas.filter((l) => l.clave === CLAVE_1).length, 2, 'dos páginas');

  // La segunda vez sale de la caché salvo que se pida recargar.
  await apis.fetch(new Request('https://panel.test/api/apis'));
  assert.equal(llamadas.filter((l) => l.clave === CLAVE_1).length, 2);
  await apis.fetch(new Request('https://panel.test/api/apis?recargar=1'));
  assert.equal(llamadas.filter((l) => l.clave === CLAVE_1).length, 4);
});

test('sin cuentas configuradas explica qué poner en Vercel', async () => {
  const { cuentas, avisos } = await (await apis.fetch(new Request('https://panel.test/api/apis'))).json();
  assert.deepEqual(cuentas, []);
  assert.match(avisos[0], /CLAUDE_ADMIN_1_CLAVE/);
});

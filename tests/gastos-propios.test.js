// Lo que gastan OficiosOsIA y Nexo: qué cuenta cada mes, la ruta y su tarjeta.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import gastos from '../lib/api/gastos.js';
import { costeEnMes, resumirPropio, validarGasto } from '../lib/gastos-propios.js';
import { cookieSesion, firmar } from '../lib/sesion.js';
import { htmlPortada } from '../site/panel/portada-clientes.js';
import { supabaseFalso } from './supabase-falso.js';

let base;
beforeEach(() => { process.env.SESION_SECRETO = 'secreto-de-prueba'; });
afterEach(() => { base?.restaurar(); base = null; });

async function llamar(method, body) {
  const cookie = cookieSesion(await firmar('Pablo', 'secreto-de-prueba')).split(';')[0];
  const r = await gastos.fetch(new Request('https://panel.test/api/gastos', {
    method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
  }));
  return { estado: r.status, datos: await r.json() };
}
const g = (x) => ({ nombre: 'Vercel', importe: 20, moneda: 'EUR', ciclo: 'mensual', desde: '2026-11-10', hasta: null, ...x });

test('cada mes cuenta lo que toca: mensual, anual, de una vez, en dólares y de baja', () => {
  assert.equal(costeEnMes(g(), '2026-12'), 20);
  assert.equal(costeEnMes(g(), '2026-10'), null);
  assert.equal(costeEnMes(g({ ciclo: 'anual', importe: 120 }), '2027-03'), 10);
  assert.equal(costeEnMes(g({ ciclo: 'puntual' }), '2026-11'), 20);
  assert.equal(costeEnMes(g({ ciclo: 'puntual' }), '2026-12'), null);
  assert.equal(costeEnMes(g({ moneda: 'USD', importe: 100 }), '2026-12'), 92);
  assert.equal(costeEnMes(g({ hasta: '2026-12-29' }), '2026-12'), 20);
  assert.equal(costeEnMes(g({ hasta: '2026-12-29' }), '2027-01'), null);
});

test('compara con el mes anterior, salvo si suma Claude, del que solo se sabe este mes', () => {
  const lista = [g(), g({ nombre: 'Dominio', importe: 5, desde: '2026-12-01' })];
  assert.deepEqual([resumirPropio(lista, '2026-12').totalEur, resumirPropio(lista, '2026-12').diferenciaEur], [25, 5]);
  const con = resumirPropio(lista, '2026-12', { total: 100 });
  assert.deepEqual([con.totalEur, con.diferenciaEur, con.servicios[0].nombre], [117, null, 'API de Claude']);
  assert.equal(resumirPropio(lista, '2026-12', { error: 'x' }).totalEur, 25);
});

test('valida lo que se apunta', () => {
  const bien = { proyecto: 'nexo', nombre: ' Vercel ', importe: '20,50', moneda: 'USD', ciclo: 'mensual' };
  assert.deepEqual(validarGasto(bien, new Date('2026-12-31T23:30:00Z')), { ...bien, nombre: 'Vercel', importe: 20.5, desde: '2027-01-01' });
  for (const mal of [{ proyecto: 'otro' }, { nombre: '' }, { importe: '0' }, { importe: 'abc' }, { moneda: 'GBP' }, { ciclo: 'x' }]) assert.throws(() => validarGasto({ ...bien, ...mal }));
});

test('la ruta apunta, da de baja y borra', async () => {
  base = supabaseFalso({ gastos_propios: [] });
  const r = await llamar('POST', { proyecto: 'nexo', nombre: 'Supabase', importe: '25', moneda: 'EUR', ciclo: 'mensual' });
  assert.equal(r.estado, 200);
  const fila = base.datos.gastos_propios[0];
  assert.equal(fila.creado_por, 'Pablo');
  assert.equal(r.datos.proyectos.find((p) => p.id === 'nexo').gasto.totalEur, 25);
  assert.equal(r.datos.proyectos.find((p) => p.id === 'oficiososia').gasto.totalEur, 0);
  // La base de verdad pone ella el id; la de mentira puede darle otra forma.
  fila.id = '11111111-2222-4333-8444-555555555555';
  assert.equal((await llamar('PATCH', { id: fila.id })).estado, 200);
  assert.ok(base.datos.gastos_propios[0].hasta);
  assert.equal((await llamar('DELETE', { id: fila.id })).estado, 200);
  assert.equal(base.datos.gastos_propios.length, 0);
  assert.equal((await llamar('DELETE', { id: fila.id })).estado, 404);
  assert.equal((await llamar('DELETE', { id: 'x' })).estado, 400);
});

test('sus tarjetas salen solo en Control de gasto, escapadas y sin repetir un cliente del .env', () => {
  const proyecto = (id, nombre) => ({ id, nombre, avisoClaude: null, gasto: resumirPropio([g({ nombre: '<b>x</b>' })], '2026-12'), apuntados: [{ id: '1', ...g({ nombre: '<b>x</b>' }) }] });
  const propios = { disponible: true, proyectos: [proyecto('oficiososia', 'OficiosOsIA'), proyecto('nexo', 'Nexo')] };
  const pinta = (seccion, clientes = []) => htmlPortada(clientes, new Map(), seccion, propios);
  assert.ok(pinta('gasto').includes('data-form-gasto="nexo"') && !pinta('gasto').includes('<b>x</b>'));
  // En los demás apartados solo están en la barra de arriba.
  assert.ok(!pinta('tickets').includes('<h3>Nexo'));
  // Abierto uno, sale él solo, sin los clientes ni los apartados que no tiene.
  const nexo = htmlPortada([{ prefijo: 'BV', nombre: 'Cristalería BV', datos: {} }], new Map(), 'gasto', propios, 'nexo');
  assert.deepEqual([...nexo.matchAll(/<h3>(.*?)<\/h3>/g)].map((m) => m[1]), ['Nexo']);
  assert.ok(!nexo.includes('Tráfico web'));
  assert.ok(!pinta('gasto', [{ prefijo: 'NEXO', nombre: 'Nexo', datos: {} }]).includes('data-form-gasto="nexo"'));
  assert.ok(htmlPortada([], new Map(), 'gasto', { ...propios, disponible: false }).includes('sql/gastos-propios.sql'));
});

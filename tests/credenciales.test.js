// El .env guardado: se cifra en el servidor, vuelve al iniciar sesión y cada persona tiene el suyo.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import credenciales from '../lib/api/credenciales.js';
import { cookieSesion, firmar } from '../lib/sesion.js';
import { supabaseFalso } from './supabase-falso.js';

let base;
beforeEach(() => {
  process.env.SESION_SECRETO = 'secreto-de-prueba';
  delete process.env.CONEXIONES_SECRETO;
  base = supabaseFalso({ credenciales_env: [] });
});
afterEach(() => { base.restaurar(); delete process.env.CONEXIONES_SECRETO; });

const TEXTO = 'CASATOMAS__NOMBRE="Casa Tomás"\nCASATOMAS__VERCEL_TOKEN=valor-de-prueba\n';

async function llamar(usuario, method, body) {
  const cookie = usuario ? cookieSesion(await firmar(usuario, 'secreto-de-prueba')).split(';')[0] : '';
  const respuesta = await credenciales.fetch(new Request('https://panel.test/api/credenciales', {
    method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
  }));
  return { estado: respuesta.status, datos: await respuesta.json(), cabeceras: respuesta.headers };
}

test('lo guardado vuelve entero y en la base solo hay texto cifrado', async () => {
  assert.equal((await llamar('Pablo', 'PUT', { texto: TEXTO })).estado, 200);
  const fila = JSON.stringify(base.datos.credenciales_env);
  assert.ok(!fila.includes('valor-de-prueba') && !fila.includes('CASATOMAS'));
  const r = await llamar('Pablo', 'GET');
  assert.equal(r.datos.texto, TEXTO);
  assert.equal(r.cabeceras.get('cache-control'), 'no-store');
});

test('cada persona ve, sustituye y borra solo el suyo; sin sesión, nada', async () => {
  await llamar('Pablo', 'PUT', { texto: TEXTO, usuario: 'Miguel' });
  assert.equal((await llamar('Miguel', 'GET')).datos.texto, null);
  assert.equal((await llamar('Miguel', 'DELETE')).datos.borrado, false);
  // Ni copiando la fila de otro se puede leer: el cifrado va atado a la persona.
  base.datos.credenciales_env.push({ ...base.datos.credenciales_env[0], usuario: 'Miguel' });
  assert.equal((await llamar('Miguel', 'GET')).datos.texto, null);
  await llamar('Pablo', 'PUT', { texto: `${TEXTO}X__Y=1\n` });
  assert.equal((await llamar('Pablo', 'GET')).datos.texto, `${TEXTO}X__Y=1\n`);
  assert.equal((await llamar(null, 'GET')).estado, 401);
  assert.equal((await llamar('Pablo', 'DELETE')).datos.borrado, true);
  assert.equal((await llamar('Pablo', 'GET')).datos.texto, null);
});

test('añadir CONEXIONES_SECRETO más tarde no pierde lo guardado; con otros secretos no se lee', async () => {
  await llamar('Pablo', 'PUT', { texto: TEXTO });
  process.env.CONEXIONES_SECRETO = 'otro-secreto-de-prueba-largo';
  assert.equal((await llamar('Pablo', 'GET')).datos.texto, TEXTO);
  await llamar('Pablo', 'PUT', { texto: TEXTO });
  delete process.env.CONEXIONES_SECRETO;
  assert.equal((await llamar('Pablo', 'GET')).datos.texto, null);
});

test('no se guarda algo que no sea un .env de clientes', async () => {
  for (const texto of [undefined, '', 'hola', 'SIN_PREFIJO=1', `A__B=${'x'.repeat(520 * 1024)}`]) {
    assert.equal((await llamar('Pablo', 'PUT', { texto })).estado, 400);
  }
  assert.equal(base.datos.credenciales_env.length, 0);
});

test('lo guardado antes con contraseña se trata como si no hubiera, y al cargar el archivo se sustituye', async () => {
  base.datos.credenciales_env.push({ usuario: 'Pablo', sobre: { v: 1, iter: 600000, sal: 'x', iv: 'x', datos: 'x' }, editada_en: 'x' });
  assert.deepEqual((await llamar('Pablo', 'GET')).datos, { texto: null, guardado: null });
  await llamar('Pablo', 'PUT', { texto: TEXTO });
  assert.equal(base.datos.credenciales_env.length, 1);
  assert.equal((await llamar('Pablo', 'GET')).datos.texto, TEXTO);
});

test('sin la tabla, el panel sigue funcionando y guardar dice qué falta', async () => {
  globalThis.fetch = async () => Response.json({ message: "Could not find the table 'public.credenciales_env'" }, { status: 404 });
  assert.equal((await llamar('Pablo', 'GET')).datos.texto, null);
  const r = await llamar('Pablo', 'PUT', { texto: TEXTO });
  assert.equal(r.estado, 409);
  assert.match(r.datos.error, /credenciales\.sql/);
});

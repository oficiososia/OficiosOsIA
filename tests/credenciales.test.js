// El .env guardado cifrado: el cifrado del navegador y la ruta que solo guarda el sobre.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import credenciales, { validarSobre } from '../lib/api/credenciales.js';
import { cookieSesion, firmar } from '../lib/sesion.js';
import { cifrarEnv, descifrarEnv } from '../site/panel/env-cifrado.js';
import { supabaseFalso } from './supabase-falso.js';

let base;
beforeEach(() => { process.env.SESION_SECRETO = 'secreto-de-prueba'; });
afterEach(() => { base?.restaurar(); base = null; });

const TEXTO = 'CASATOMAS__NOMBRE="Casa Tomás"\nCASATOMAS__VERCEL_TOKEN=valor-de-prueba\n';
const CLAVE = 'una contraseña larga';

async function llamar(usuario, method, body) {
  const cookie = cookieSesion(await firmar(usuario, 'secreto-de-prueba')).split(';')[0];
  const respuesta = await credenciales.fetch(new Request('https://panel.test/api/credenciales', {
    method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
  }));
  return { estado: respuesta.status, datos: await respuesta.json() };
}

test('se cifra y se abre con la contraseña; con otra, o en otra persona, no', async () => {
  const sobre = await cifrarEnv(TEXTO, CLAVE, 'Pablo');
  assert.ok(!JSON.stringify(sobre).includes('valor-de-prueba'));
  assert.equal(await descifrarEnv(sobre, CLAVE, 'Pablo'), TEXTO);
  await assert.rejects(descifrarEnv(sobre, 'otra contraseña larga', 'Pablo'), /Contraseña incorrecta/);
  await assert.rejects(descifrarEnv(sobre, CLAVE, 'Miguel'), /Contraseña incorrecta/);
  const otro = await cifrarEnv(TEXTO, CLAVE, 'Pablo');
  assert.notEqual(otro.datos, sobre.datos, 'sal e iv nuevos cada vez');
});

test('cada persona guarda, lee, sustituye y borra solo el suyo', async () => {
  base = supabaseFalso({ credenciales_env: [] });
  const sobre = await cifrarEnv(TEXTO, CLAVE, 'Pablo');
  assert.deepEqual((await llamar('Pablo', 'GET')).datos, { usuario: 'Pablo', disponible: true, sobre: null, guardado: null });
  assert.equal((await llamar('Pablo', 'PUT', { sobre })).estado, 200);
  assert.deepEqual((await llamar('Pablo', 'GET')).datos.sobre, sobre);
  assert.equal((await llamar('Miguel', 'GET')).datos.sobre, null);
  assert.equal((await llamar('Miguel', 'DELETE')).datos.borrado, false);
  const nuevo = await cifrarEnv(`${TEXTO}X__Y=1\n`, CLAVE, 'Pablo');
  await llamar('Pablo', 'PUT', { sobre: nuevo, usuario: 'Miguel' });
  assert.equal(base.datos.credenciales_env.length, 1);
  assert.deepEqual((await llamar('Pablo', 'GET')).datos.sobre, nuevo);
  assert.equal((await llamar('Pablo', 'DELETE')).datos.borrado, true);
  assert.equal((await llamar('Pablo', 'GET')).datos.sobre, null);
});

test('no se guarda nada que no sea un sobre cifrado, ni campos de más', async () => {
  base = supabaseFalso({ credenciales_env: [] });
  const sobre = await cifrarEnv(TEXTO, CLAVE, 'Pablo');
  for (const malo of [undefined, TEXTO, { ...sobre, v: 2 }, { ...sobre, iter: 1000 }, { ...sobre, datos: TEXTO }, { ...sobre, sal: 'x' }]) {
    assert.equal((await llamar('Pablo', 'PUT', { sobre: malo })).estado, 400);
  }
  assert.equal(base.datos.credenciales_env.length, 0);
  assert.deepEqual(validarSobre({ ...sobre, contrasena: CLAVE }), sobre);
});

test('sin la tabla, el panel sigue funcionando y guardar dice qué falta', async () => {
  base = supabaseFalso({});
  const falso = globalThis.fetch;
  globalThis.fetch = async (url) => (String(url).includes('credenciales_env') ? Response.json({ message: "Could not find the table 'public.credenciales_env'" }, { status: 404 }) : falso(url));
  assert.equal((await llamar('Pablo', 'GET')).datos.disponible, false);
  const r = await llamar('Pablo', 'PUT', { sobre: await cifrarEnv(TEXTO, CLAVE, 'Pablo') });
  assert.equal(r.estado, 409);
  assert.match(r.datos.error, /credenciales\.sql/);
});

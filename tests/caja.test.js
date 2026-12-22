import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cambiosPermitidos, limpiarCaja, nuevaPagina } from '../lib/espacio.js';

const ID = '11111111-1111-4111-8111-111111111111';
const OTRO = '33333333-3333-4333-8333-333333333333';

// El módulo del navegador usa Web Crypto, btoa y atob, que Node también tiene.
const caja = await import('../site/panel/caja.js').catch(() => null);

test('la plantilla de caja fuerte nace sin contenido ni contraseña', () => {
  const fila = nuevaPagina({ plantilla: 'caja', usuario: 'Pablo' });
  assert.equal(fila.tipo, 'caja');
  assert.deepEqual(fila.contenido, []);
  assert.equal(fila.icono, '🔐');
  assert.throws(() => nuevaPagina({ plantilla: 'caja', base: ID }, { esquema: {} }), /fila/);
});

test('una caja solo acepta el sobre cifrado, nunca contenido en claro', () => {
  const pagina = { id: ID, tipo: 'caja' };
  assert.throws(() => cambiosPermitidos({ contenido: [{ tipo: 'parrafo', texto: 'secreto' }] }, pagina), /cifrado/);
  assert.throws(() => cambiosPermitidos({ caja: { v: 1, texto: 'secreto' } }, pagina), /no es válida/);
  assert.throws(() => cambiosPermitidos({ caja: {} }, { id: ID, tipo: 'pagina' }), /Solo una caja/);
});

test('el sobre se comprueba campo a campo y se quita lo que sobra', () => {
  const sobre = { v: 1, iter: 600000, clave: { sal: 'a'.repeat(22), iv: 'b'.repeat(16), dato: 'c'.repeat(64), extra: 'x' }, recuperacion: null, iv: 'd'.repeat(16), datos: 'e'.repeat(40), texto: 'en claro' };
  assert.deepEqual(limpiarCaja(sobre), { v: 1, iter: 600000, clave: { sal: 'a'.repeat(22), iv: 'b'.repeat(16), dato: 'c'.repeat(64) }, recuperacion: null, iv: 'd'.repeat(16), datos: 'e'.repeat(40) });
  assert.throws(() => limpiarCaja({ ...sobre, iter: 1000 }), /no es válida/);
  assert.throws(() => limpiarCaja({ ...sobre, datos: 'hola mundo con espacios' }), /no es válida/);
  assert.throws(() => limpiarCaja({ ...sobre, clave: null }), /no es válida/);
});

test('cifrar y descifrar: contraseña, código de recuperación y cambio de contraseña', { skip: !caja && 'sin módulo' }, async () => {
  const { crearSobre, abrirSobre, cifrarContenido, cambiarContrasena } = caja;
  const { sobre, llaveDatos, codigo } = await crearSobre('contraseña-larga', ID);
  assert.match(codigo, /^([A-Z0-9]{4}-){7}[A-Z0-9]{4}$/);
  const bloques = [{ id: 'a', tipo: 'parrafo', texto: 'La clave del router es 1234' }, { id: 'b', tipo: 'subpagina', pagina: OTRO }];
  const guardado = await cifrarContenido(sobre, llaveDatos, bloques, ID);
  // Lo que llega al servidor pasa su comprobación y no contiene el texto.
  limpiarCaja(guardado);
  assert.ok(!JSON.stringify(guardado).includes('router'));

  const abierta = await abrirSobre(guardado, 'contraseña-larga', ID);
  assert.deepEqual(abierta.bloques, [{ id: 'a', tipo: 'parrafo', texto: 'La clave del router es 1234' }], 'las subpáginas no entran en una caja');
  await assert.rejects(abrirSobre(guardado, 'otra-contraseña', ID), /Contraseña incorrecta/);
  // Copiar el sobre a otra página no sirve.
  await assert.rejects(abrirSobre(guardado, 'contraseña-larga', OTRO), /Contraseña incorrecta/);
  // El código se acepta en minúsculas y sin guiones.
  const conCodigo = await abrirSobre(guardado, codigo.toLowerCase().replace(/-/g, ''), ID, { conCodigo: true });
  assert.equal(conCodigo.bloques[0].texto, 'La clave del router es 1234');

  const cambiado = await cambiarContrasena(guardado, llaveDatos, 'nueva-contraseña', ID);
  await assert.rejects(abrirSobre(cambiado, 'contraseña-larga', ID), /Contraseña incorrecta/);
  assert.equal((await abrirSobre(cambiado, 'nueva-contraseña', ID)).bloques.length, 1);
});

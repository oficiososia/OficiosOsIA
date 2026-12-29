// Clientes › Reseñas: lectura de las reseñas del cliente, acciones que van a su Edge Function
// (resenas-contestador) y las que van directas a su base. La base del cliente se simula.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCliente } from '../lib/clientes.js';
import { ErrorPeticion } from '../lib/http.js';
import { ACCIONES_RESENAS as A, estadoDe, textoFuncion, volverPermitido } from '../lib/resenas.js';
import { enFiltro, urlGoogle } from '../site/panel/resenas.js';

const R1 = '11111111-1111-4111-8111-111111111111';
const R2 = '22222222-2222-4222-8222-222222222222';

function dbFalsa({ tablas = {}, funcion } = {}) {
  const llamadas = { rest: [], funcion: [] };
  const datos = {
    resenas: [
      { id: R1, nombre_cliente: 'Ana', valoracion: 5, comentario: 'Rico', fecha: '2026-12-01', estado: 'publicada', respuesta: null, respuesta_estado: 'propuesta', respuesta_propuesta: 'Gracias, Ana.' },
      { id: R2, nombre_cliente: 'Luis', valoracion: 2, comentario: null, fecha: '2026-11-01', estado: 'publicada', respuesta: 'Gracias', respuesta_estado: null },
    ],
    config_google_places: [{ id: 'c1', place_id: 'ChIJabcdefghijk', place_name: 'Casa Tomás', rating_promedio: 4.6, total_resenas: 812, ultima_sincronizacion: '2026-12-17T09:10:00Z' }],
    resenas_ajustes: [{ proponer_automatico: true, autorespuesta_activa: false, autorespuesta_estrellas: [4, 5], autorespuesta_sin_texto: true, firma: 'El equipo de Casa Tomás', indicaciones: '' }],
    ...tablas,
  };
  return {
    llamadas,
    datos,
    db: {
      rest: async (ruta, opciones = {}) => {
        llamadas.rest.push({ ruta, ...opciones });
        const tabla = ruta.split('?')[0];
        if (!(tabla in datos)) throw new ErrorCliente(404, `relation "public.${tabla}" does not exist`);
        if (opciones.method === 'PATCH') {
          const id = new URLSearchParams(ruta.split('?')[1]).get('id')?.replace('eq.', '');
          const filas = tabla === 'resenas_ajustes' ? datos[tabla] : datos[tabla].filter((f) => f.id === id);
          filas.forEach((f) => Object.assign(f, opciones.body));
          return filas;
        }
        return datos[tabla];
      },
      funcion: async (nombre, cuerpo) => {
        llamadas.funcion.push({ nombre, cuerpo });
        if (funcion) return funcion(cuerpo);
        if (cuerpo.accion === 'estado') return { ok: true, ia: true, google: { configurada: true, conectada: false } };
        return { ok: true };
      },
    },
  };
}

test('estado de la respuesta como en su admin', () => {
  assert.equal(estadoDe({ respuesta: 'Hola' }), 'publicada');
  assert.equal(estadoDe({ respuesta: '  ', respuesta_estado: 'aprobada' }), 'aprobada');
  assert.equal(estadoDe({}), 'pendiente');
  assert.ok(enFiltro({ estadoRespuesta: 'error' }, 'por_responder'));
  assert.ok(!enFiltro({ estadoRespuesta: 'publicada' }, 'por_responder'));
  assert.ok(enFiltro({ estadoRespuesta: 'aprobada' }, 'aprobadas'));
});

test('lee reseñas, Places, ajustes y el estado del contestador', async () => {
  const { db, llamadas } = dbFalsa();
  const r = await A.resenas(db);
  assert.equal(r.sinModulo, false);
  assert.deepEqual(r.datos.resenas.map((x) => x.estadoRespuesta), ['propuesta', 'publicada']);
  assert.equal(r.datos.config.total_resenas, 812);
  assert.equal(r.datos.ajustes.firma, 'El equipo de Casa Tomás');
  assert.deepEqual(r.datos.contestador, { ia: true, google: { configurada: true, conectada: false } });
  assert.equal(r.datos.avisoFuncion, null);
  assert.deepEqual(llamadas.funcion, [{ nombre: 'resenas-contestador', cuerpo: { accion: 'estado' } }]);
});

test('sin tabla de reseñas el cliente no tiene el módulo', async () => {
  const { db, datos } = dbFalsa();
  delete datos.resenas;
  assert.deepEqual(await A.resenas(db), { vista: 'resenas', datos: null, sinModulo: true });
});

test('si su función aún no acepta al panel, se ven las reseñas con un aviso claro', async () => {
  const { db } = dbFalsa({ funcion: () => { throw new ErrorCliente(401, 'Se requiere un usuario autenticado'); } });
  const r = await A.resenas(db);
  assert.equal(r.datos.contestador, null);
  assert.match(r.datos.avisoFuncion, /falta desplegar la versión nueva de resenas-contestador/);
  assert.equal(r.datos.resenas.length, 2);
});

test('los códigos de error de su función salen en castellano', () => {
  assert.match(textoFuncion(new ErrorCliente(503, 'sin_clave_ia')), /OPENAI_API_KEY/);
  assert.match(textoFuncion(new ErrorCliente(404, 'Not found')), /no tiene desplegada/);
  assert.equal(textoFuncion(new Error('x')), null);
});

test('proponer, aprobar, marcar y descartar van a su función con lo justo', async () => {
  const { db, llamadas } = dbFalsa({ funcion: (c) => ({ ok: true, eco: c }) });
  await A.resenaProponer(db, { resenaId: R1, indicacion: '  más corta ' });
  await A.resenaAprobar(db, { resenaId: R1, texto: ' Gracias, Ana. ' });
  await A.resenaRespondida(db, { resenaId: R1, texto: 'Gracias' });
  await A.resenaDescartar(db, { resenaId: R1, otro: 'no viaja' });
  await A.resenasSincronizar(db, {});
  assert.deepEqual(llamadas.funcion.map((l) => l.cuerpo), [
    { accion: 'proponer', id: R1, indicacion: 'más corta' },
    { accion: 'aprobar', id: R1, texto: 'Gracias, Ana.', publicar: true },
    { accion: 'marcar_respondida', id: R1, texto: 'Gracias' },
    { accion: 'descartar', id: R1 },
    { accion: 'ciclo' },
  ]);
});

test('valida antes de llamar: reseña, texto, indicación, ficha y vuelta de Google', async () => {
  const { db, llamadas } = dbFalsa();
  await assert.rejects(A.resenaAprobar(db, { resenaId: 'x', texto: 'a' }), ErrorPeticion);
  await assert.rejects(A.resenaAprobar(db, { resenaId: R1, texto: '   ' }), /vacía/);
  await assert.rejects(A.resenaGuardar(db, { resenaId: R1, texto: 'a'.repeat(4097) }), /4\.096/);
  await assert.rejects(A.resenaProponer(db, { resenaId: R1, indicacion: 'a'.repeat(501) }), /500/);
  await assert.rejects(A.resenasGoogleFicha(db, { ubicacion: 'https://evil' }), /ficha/);
  await assert.rejects(A.resenasGoogleConectar(db, { volver: 'https://evil.com' }), /panel publicado/);
  assert.equal(llamadas.funcion.length, 0);
  assert.ok(volverPermitido('https://oficiosos-ia.vercel.app'));
  assert.ok(volverPermitido('https://oficios-os-ia.vercel.app'));
  assert.ok(!volverPermitido('https://oficiosos-ia.vercel.app.evil.com'));
  assert.ok(!volverPermitido('https://oficiososxia.vercel.app'));
  assert.ok(!volverPermitido('https://oficios-os-ia.vercel.app.evil.com'));
  await A.resenasGoogleConectar(db, { volver: 'https://oficiosos-ia.vercel.app' });
  assert.deepEqual(llamadas.funcion[0].cuerpo, { accion: 'google_conectar', volver: 'https://oficiosos-ia.vercel.app' });
});

test('un 401 de su función al actuar se explica (409), no se tumba el panel', async () => {
  const { db } = dbFalsa({ funcion: () => { throw new ErrorCliente(401, 'x'); } });
  await assert.rejects(A.resenaDescartar(db, { resenaId: R1 }), (e) => e instanceof ErrorPeticion && e.estado === 409);
});

test('ocultar y mostrar en su web cambia la columna estado', async () => {
  const { db, datos } = dbFalsa();
  await A.resenaWeb(db, { resenaId: R1, mostrar: false });
  assert.equal(datos.resenas[0].estado, 'oculta');
  await A.resenaWeb(db, { resenaId: R1, mostrar: true });
  assert.equal(datos.resenas[0].estado, 'publicada');
});

test('ajustes del contestador: limpia estrellas y exige alguna para responder solas', async () => {
  const { db, datos } = dbFalsa();
  await A.resenasAjustes(db, { ajustes: { proponer_automatico: true, autorespuesta_activa: true, autorespuesta_estrellas: [5, '4', 9, 5], firma: '  ', indicaciones: ' tutea ' } });
  assert.deepEqual(datos.resenas_ajustes[0].autorespuesta_estrellas, [4, 5]);
  assert.equal(datos.resenas_ajustes[0].firma, 'El equipo de Casa Tomás');
  assert.equal(datos.resenas_ajustes[0].indicaciones, 'tutea');
  await assert.rejects(A.resenasAjustes(db, { ajustes: { autorespuesta_activa: true, autorespuesta_estrellas: [] } }), /estrellas/);
});

test('Place ID: solo uno con pinta de Google', async () => {
  const { db, datos } = dbFalsa();
  await assert.rejects(A.resenasPlaceId(db, { placeId: 'ab' }), /ChIJ/);
  await A.resenasPlaceId(db, { placeId: 'ChIJnuevo1234567' });
  assert.equal(datos.config_google_places[0].place_id, 'ChIJnuevo1234567');
});

test('enlace para abrir en Google: el directo o las reseñas de la ficha', () => {
  assert.equal(urlGoogle({ google_maps_uri: 'https://maps.google.com/x' }, 'ChIJabcdefghijk'), 'https://maps.google.com/x');
  assert.equal(urlGoogle({ google_maps_uri: 'javascript:alert(1)' }, 'ChIJabcdefghijk'), 'https://search.google.com/local/reviews?placeid=ChIJabcdefghijk');
  assert.equal(urlGoogle({}, null), null);
});

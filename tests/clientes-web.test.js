// Clientes › Tráfico web y Logs: lo que se pide a la base del cliente (RPC y tablas web_*) y las
// acciones (pesos, incidencias, pedir ticket, configuración, funciones). La base se simula con un `db` falso.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCliente } from '../lib/clientes.js';
import {
  ACCIONES_WEB, borrarPeso, cambiarIncidencia, filtrosIncidencias, guardarConfig, guardarPeso, hoyMadrid, incidencias,
  logsInicio, MOTIVO_A_MANO, pedirTicket, probarLinear, resumenIa, sesion, trafico, validarCambiosConfig,
} from '../lib/clientes-web.js';
import { ErrorPeticion } from '../lib/http.js';

// db falso: cada llamada se apunta; `respuestas` decide qué devuelve según la ruta.
function dbFalso(respuestas = {}) {
  const llamadas = [];
  const responder = (tipo, ruta, opciones) => {
    llamadas.push({ tipo, ruta, ...opciones });
    for (const [patron, r] of Object.entries(respuestas)) {
      if (ruta.startsWith(patron)) return typeof r === 'function' ? r(ruta, opciones) : r;
    }
    return [];
  };
  return {
    llamadas,
    rest: async (ruta, opciones = {}) => responder('rest', ruta, opciones),
    contar: async (ruta) => responder('contar', ruta, {}),
    funcion: async (nombre, body) => responder('funcion', nombre, { body }),
  };
}
const sinTabla = () => { throw new ErrorCliente(404, 'relation "public.x" does not exist'); };
const AHORA = new Date('2026-12-17T21:00:00Z');

test('hoyMadrid usa el día de Madrid, no el de UTC', () => {
  assert.equal(hoyMadrid(new Date('2026-12-17T23:30:00Z')), '2026-12-18');
  assert.equal(hoyMadrid(new Date('2026-07-01T21:59:00Z')), '2026-07-01');
});

test('trafico: sin tablas de tráfico, la sección sale como «no tiene el módulo»', async () => {
  assert.equal(await trafico(dbFalso({ trafico_web_sync_estado: sinTabla }), {}, AHORA), null);
});

test('trafico: serie con el periodo anterior, Δ, anomalías, tendencia y transferencia', async () => {
  const serie = [
    { fecha: '2026-12-08', visitas: 10, visitantes: 8, media_7: '9.5', es_anomalia: false },
    { fecha: '2026-12-09', visitas: 20, visitantes: 15, media_7: 11, es_anomalia: false },
    { fecha: '2026-12-10', visitas: 30, visitantes: null, z_dow: '3.1', desviacion_pct: '80', es_anomalia: true },
    { fecha: '2026-12-16', visitas: 40, visitantes: 30, es_anomalia: false },
  ];
  const db = dbFalso({
    'trafico_web_sync_estado': [{ proyecto: 'casa-tomas-story', ultimo_ok_en: '2026-12-17T03:31:00Z' }],
    'peso_paginas': [{ proyecto: 'touza-restaurant-website' }],
    'rpc/trafico_web_serie': serie,
    'rpc/trafico_web_tendencia': [{ pendiente: '1.5', r2: '0.6', n: 14, fiable: true, total_30d: '900', proyeccion: [{ fecha: '2026-12-17', visitas: 31 }, { fecha: null }] }],
    'rpc/trafico_web_fdt_mes': [{ proyecto: 'casa-tomas-story', visitas_mes: 400, bytes_acumulados: '1200000000', dias_con_dato: 16 }],
    'trafico_web_diario': [{ fecha: '2026-09-23' }],
  });
  const t = await trafico(db, { proyecto: 'casa-tomas-story', dias: 7 }, AHORA);
  assert.deepEqual(t.webs, ['casa-tomas-story', 'touza-restaurant-website']);
  assert.equal(t.desde, '2026-12-10');
  assert.equal(t.hasta, '2026-12-16');
  assert.deepEqual(t.serie.map((f) => f.fecha), ['2026-12-10', '2026-12-16']);
  assert.deepEqual(t.resumen.actual, { visitas: 70, visitantes: 30, dias: 2 });
  assert.equal(t.resumen.anterior.visitas, 30);
  assert.equal(t.anomalias.length, 1);
  assert.equal(t.anomalias[0].z_dow, 3.1);
  assert.equal(t.tendencia.pendiente, 1.5);
  assert.deepEqual(t.tendencia.proyeccion, [{ fecha: '2026-12-17', visitas: 31 }]);
  assert.equal(t.fdt[0].bytes, 1_200_000_000);
  assert.equal(t.datosDesde, '2026-09-23');
  const pedida = db.llamadas.find((l) => l.ruta === 'rpc/trafico_web_serie');
  assert.deepEqual(pedida.body, { p_proyecto: 'casa-tomas-story', p_desde: '2026-12-03', p_hasta: '2026-12-16' });
  assert.equal(pedida.method, 'POST');
  // «ambos» va a las RPC como NULL (todas las webs).
  await trafico(db, { proyecto: 'ambos', dias: 30 }, AHORA);
  assert.equal(db.llamadas.filter((l) => l.ruta === 'rpc/trafico_web_tendencia').at(-1).body.p_proyecto, null);
  await assert.rejects(trafico(db, { proyecto: "x');drop", dias: 7 }, AHORA), ErrorPeticion);
});

test('pesos: se guardan con upsert y la ruta * no se borra', async () => {
  const db = dbFalso();
  await guardarPeso(db, { proyecto: 'cristaleriabv', ruta: '/tarifas', bytes: 812345.6, nota: ' medido con Lighthouse ' });
  const l = db.llamadas[0];
  assert.equal(l.ruta, 'peso_paginas?on_conflict=proyecto,ruta');
  assert.equal(l.prefer, 'resolution=merge-duplicates,return=minimal');
  assert.equal(l.body.bytes_por_visita, 812346);
  assert.equal(l.body.nota, 'medido con Lighthouse');
  await assert.rejects(guardarPeso(db, { proyecto: 'cristaleriabv', ruta: 'tarifas', bytes: 10 }), /empezar por \//);
  await assert.rejects(guardarPeso(db, { proyecto: 'cristaleriabv', ruta: '/', bytes: 0 }), /mayor que 0/);
  await assert.rejects(borrarPeso(db, { proyecto: 'cristaleriabv', ruta: '*' }), /no se puede borrar/);
  await borrarPeso(db, { proyecto: 'cristaleriabv', ruta: '/a b' });
  assert.equal(db.llamadas.at(-1).ruta, 'peso_paginas?proyecto=eq.cristaleriabv&ruta=eq.%2Fa%20b');
  assert.equal(db.llamadas.at(-1).method, 'DELETE');
});

test('filtros de incidencias: los mismos que el panel del cliente, y el texto no rompe la consulta', () => {
  assert.equal(filtrosIncidencias({ entorno: 'produccion', estado: 'activas', ocultarRuido: true, origen: 'web_externos' }),
    'entorno=eq.produccion&estado=in.(nueva,abierta,reabierta)&ocurrencias=gt.0&origen_prioridad=lte.2');
  assert.equal(filtrosIncidencias({ origen: 'todos', ocultarRuido: true }), 'ocurrencias=gt.0&origen=neq.bots');
  assert.equal(filtrosIncidencias({ origen: 'no_depende' }), 'origen_prioridad=eq.3');
  assert.equal(filtrosIncidencias({ entorno: 'pro;duccion', estado: 'x', gravedad: 'error' }, { conOrigen: false }), 'gravedad=eq.error');
  const conTexto = filtrosIncidencias({ texto: 'a,b)(*%c', origen: 'web' });
  assert.match(conTexto, /^origen=eq\.web&or=\(titulo\.ilike\.\*a%20b%20c\*,mensaje\.ilike/);
});

test('incidencias: sin la migración del origen, lista como antes', async () => {
  let intentos = 0;
  const db = dbFalso({
    web_incidencias: (ruta) => {
      if (ruta.includes('origen')) { intentos += 1; throw new ErrorCliente(400, 'column web_incidencias.origen does not exist'); }
      return [{ id: 1, titulo: 'TypeError' }];
    },
  });
  db.contar = async (ruta) => { if (ruta.includes('origen')) throw new ErrorCliente(400, 'column web_incidencias.origen does not exist'); return 1; };
  const r = await incidencias(db, { estado: 'activas', conteos: true });
  assert.equal(r.sinOrigen, true);
  assert.equal(r.total, 1);
  assert.equal(r.filas[0].titulo, 'TypeError');
  assert.ok(intentos >= 1);
});

test('incidencias: pide la página y cuenta cada clase', async () => {
  const db = dbFalso({ web_incidencias: [{ id: 7 }] });
  db.contar = async (ruta) => (ruta.includes('origen=eq.web') ? 3 : ruta.includes('origen=eq.externo') ? 2 : ruta.includes('origen_prioridad=eq.3') ? 5 : 40);
  const r = await incidencias(db, { pagina: 2, orden: 'ocurrencias', conteos: true });
  assert.equal(r.total, 40);
  assert.deepEqual(r.conteos, { web: 3, externo: 2, no_depende: 5 });
  const lista = db.llamadas.find((l) => l.ruta.startsWith('web_incidencias?select='));
  assert.match(lista.ruta, /order=origen_prioridad\.asc,ocurrencias\.desc,ultima_vez\.desc&limit=25&offset=50$/);
});

test('cambiar incidencia: solo estado y nota, y estados válidos', async () => {
  const db = dbFalso({ 'web_incidencias?id=eq.9': [{ id: 9, estado: 'resuelta', nota: null }] });
  assert.equal((await cambiarIncidencia(db, { id: 9, estado: 'resuelta', nota: '  ' })).estado, 'resuelta');
  assert.deepEqual(db.llamadas[0].body, { estado: 'resuelta', nota: null });
  await assert.rejects(cambiarIncidencia(db, { id: 9, estado: 'borrada' }), /Estado no válido/);
  await assert.rejects(cambiarIncidencia(db, { id: 'x', estado: 'resuelta' }), /Falta la incidencia/);
  await assert.rejects(cambiarIncidencia(db, { id: 9 }), /nada que cambiar/);
});

test('pedir ticket: como web_incidencia_pedir_ticket, y con otro destino usa un id nuevo', async () => {
  const fila = { id: 4, estado: 'ignorada', linear_estado: 'creado', linear_destino: 'prueba', linear_uuid: 'u-viejo', linear_issue_id: 'i-viejo', motivo_ticket: 'Supera el umbral' };
  const db = dbFalso({ web_logs_config: [{ linear_modo: 'real' }], 'web_incidencias?select=': [fila] });
  assert.deepEqual(await pedirTicket(db, { id: 4 }), { pedido: true });
  const patch = db.llamadas.find((l) => l.method === 'PATCH');
  assert.equal(patch.ruta, 'web_incidencias?id=eq.4');
  assert.equal(patch.body.linear_estado, 'pendiente');
  assert.equal(patch.body.requiere_ticket, true);
  assert.equal(patch.body.linear_intentos, 0);
  assert.equal(patch.body.estado, 'abierta');
  assert.equal(patch.body.linear_issue_id, null);
  assert.notEqual(patch.body.linear_uuid, 'u-viejo');
  assert.equal(patch.body.motivo_ticket, `${MOTIVO_A_MANO} · Supera el umbral`);
  // Ya creado en el mismo destino: no se toca.
  const db2 = dbFalso({ web_logs_config: [{ linear_modo: 'real' }], 'web_incidencias?select=': [{ ...fila, linear_destino: 'real' }] });
  assert.equal((await pedirTicket(db2, { id: 4 })).pedido, false);
  assert.ok(!db2.llamadas.some((l) => l.method === 'PATCH'));
});

test('configuración: solo los campos conocidos, con su tipo; las columnas de la base no se mandan', async () => {
  assert.deepEqual(validarCambiosConfig({ id: true, entorno_bd: 'demo', umbral_ocurrencias: 5, rutas_excluidas: [' /admin ', ''], linear_tanda_hora: null, linear_modo: 'prueba' }),
    { umbral_ocurrencias: 5, rutas_excluidas: ['/admin'], linear_tanda_hora: null, linear_modo: 'prueba' });
  assert.throws(() => validarCambiosConfig({ linear_modo: 'todo' }), /no es válido/);
  assert.throws(() => validarCambiosConfig({ umbral_sesiones: 1.5 }), /no es válido/);
  assert.throws(() => validarCambiosConfig({ entornos_ticket: ['produccion', 'otro'] }), /no es válido/);
  assert.throws(() => validarCambiosConfig({ clave_secreta: 'x' }), /no se puede cambiar/);
  assert.throws(() => validarCambiosConfig({ id: true }), /No hay cambios/);
  const db = dbFalso({ web_logs_config: [{ id: true, umbral_ocurrencias: 5 }] });
  assert.equal((await guardarConfig(db, { cambios: { umbral_ocurrencias: 5 } })).umbral_ocurrencias, 5);
  assert.equal(db.llamadas[0].ruta, 'web_logs_config?id=eq.true&select=*');
  assert.equal(db.llamadas[0].method, 'PATCH');
});

test('logsInicio: sin la migración de logs sale null; con ella, entorno de su base, estado y activas', async () => {
  assert.equal(await logsInicio(dbFalso({ web_logs_config: sinTabla })), null);
  const db = dbFalso({
    web_logs_config: [{ id: true, entorno_bd: 'demo', linear_modo: 'prueba' }],
    'rpc/web_logs_estado_recogida': { fuentes: [] },
    fallos_internos: sinTabla,
  });
  db.contar = async () => 6;
  const r = await logsInicio(db, {});
  assert.equal(r.entorno, 'demo');
  assert.equal(r.activas, 6);
  assert.deepEqual(r.fallos, []);
  assert.deepEqual(db.llamadas.find((l) => l.ruta === 'rpc/web_logs_estado_recogida').body, { p_entorno: 'demo' });
});

test('sesión: el id tiene que ser un uuid', async () => {
  await assert.rejects(sesion(dbFalso(), { sesionId: "1' or 1=1" }), /Falta la sesión/);
  const db = dbFalso({ web_sesiones: [{ sesion_id: 'a' }], web_eventos: [{ id: 1 }] });
  const r = await sesion(db, { sesionId: '11111111-1111-4111-8111-111111111111' });
  assert.equal(r.eventos.length, 1);
});

test('funciones del cliente: procesar, probar Linear y resumen con IA; los fallos se explican', async () => {
  const db = dbFalso({ 'procesar-logs-web': (n, { body }) => (body.accion === 'probar_linear' ? { ok: true, estado: 'ok', equipos: [] } : { procesadas: 3 }) });
  assert.deepEqual(await ACCIONES_WEB.logs_procesar(db), { resultado: { procesadas: 3 } });
  assert.equal((await probarLinear(db)).estado, 'ok');
  await resumenIa(db, { dias: 7, entorno: 'produccion' }, AHORA);
  assert.deepEqual(db.llamadas.at(-1).body, { desde: '2026-12-11', hasta: '2026-12-17', entorno: 'produccion', forzar: false });
  const fallando = dbFalso();
  fallando.funcion = async () => { throw new ErrorCliente(401, 'no_autorizado'); };
  await assert.rejects(ACCIONES_WEB.logs_procesar(fallando), /no deja entrar al panel/);
  fallando.funcion = async () => { throw new ErrorCliente(409, 'sin_datos'); };
  await assert.rejects(resumenIa(fallando, {}), /No hay sesiones/);
});

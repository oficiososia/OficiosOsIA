// Casa Tomás: Ecommerce, Asistente telefónico, Espacios y Bot web desde OficiosOsIA. Las
// credenciales llegan del .env en cada petición; Supabase y su base se simulan con fetch.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import casatomasApi from '../lib/api/casatomas.js';
import { metricasLlamadas, validarHorario, validarProducto } from '../lib/casatomas.js';
import { cookieSesion, firmar } from '../lib/sesion.js';
import { olvidarClavesRecientes } from '../lib/superadmin.js';
import {
  B1, baseCasaTomas, C1, CLAVE, CRED, E1, L1, P1,
} from './casatomas-falso.js';

const fetchOriginal = globalThis.fetch;

beforeEach(() => {
  process.env.SESION_SECRETO = 'secreto-de-prueba';
  olvidarClavesRecientes();
});
afterEach(() => { globalThis.fetch = fetchOriginal; });

const pedir = async (accion, extra = {}, credenciales = CRED) => {
  const cookie = cookieSesion(await firmar('Pablo', process.env.SESION_SECRETO)).split(';')[0];
  const r = await casatomasApi.fetch(new Request('https://panel.test/api/casatomas', {
    method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ accion, credenciales, ...extra }),
  }));
  return { estado: r.status, datos: await r.json() };
};

test('sin sesión no entra nadie', async () => {
  const r = await casatomasApi.fetch(new Request('https://panel.test/api/casatomas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }));
  assert.equal(r.status, 401);
});

test('ecommerce: el resumen no cuenta los cancelados, avisa del stock bajo y no devuelve la clave', async () => {
  baseCasaTomas();
  const { estado, datos } = await pedir('ecommerce');
  assert.equal(estado, 200, JSON.stringify(datos));
  assert.equal(datos.resumen.hoy.ventas, 42.5);
  assert.equal(datos.resumen.hoy.pedidos, 1);
  assert.equal(datos.resumen.pendientes, 1);
  assert.equal(datos.resumen.porDia.length, 30);
  assert.deepEqual(datos.resumen.stockBajo.map((s) => s.nombre), ['Rioja']);
  assert.ok(!JSON.stringify(datos).includes(CLAVE));
});

test('ecommerce: pedidos con filtros, ficha con líneas, cambio de estado y seguimiento', async () => {
  const { datos: base } = baseCasaTomas();
  const lista = await pedir('pedidos', { estado: 'pendiente', buscar: 'ana' });
  assert.deepEqual(lista.datos.pedidos.map((p) => p.numero_pedido), ['CT-001']);
  const ficha = await pedir('pedido', { pedidoId: P1 });
  assert.equal(ficha.datos.pedido.lineas.length, 1);
  const enviado = await pedir('pedidoEstado', { pedidoId: P1, estado: 'enviado' });
  assert.equal(enviado.estado, 200, JSON.stringify(enviado.datos));
  assert.equal(base.pedidos_ecommerce[0].estado, 'enviado');
  assert.ok(base.pedidos_ecommerce[0].fecha_envio, 'apunta la fecha de envío');
  assert.equal((await pedir('pedidoEstado', { pedidoId: P1, estado: 'perdido' })).estado, 400);
  const seg = await pedir('pedidoSeguimiento', { pedidoId: P1, transportista: 'SEUR', numeroSeguimiento: 'X1', pagado: true });
  assert.equal(seg.datos.pedido.transportista, 'SEUR');
  assert.equal(base.pedidos_ecommerce[0].pagado, true);
});

test('ecommerce: productos (crear, editar, borrar) y stock con su historial', async () => {
  const { datos: base, llamadas } = baseCasaTomas();
  assert.equal((await pedir('productos', { tipo: 'comida' })).datos.productos[0].nombre, 'Jamón');
  const nuevo = await pedir('producto', { tipo: 'bebida', producto: { nombre: 'Albariño', precio_eur: '18,5', activado: true } });
  assert.equal(nuevo.estado, 200, JSON.stringify(nuevo.datos));
  assert.equal(base.BebidasVENTA.at(-1).precio_eur, 18.5);
  assert.equal(base.BebidasVENTA.at(-1).stock, 0, 'empieza sin stock');
  await pedir('producto', { tipo: 'bebida', productoId: B1, producto: { nombre: 'Rioja Crianza', precio_eur: 23, activado: false } });
  assert.equal(base.BebidasVENTA[0].nombre, 'Rioja Crianza');
  assert.equal(base.BebidasVENTA[0].activado, false);
  assert.equal(base.BebidasVENTA[0].stock, 3, 'editar no toca el stock');
  assert.equal((await pedir('producto', { tipo: 'licor', producto: { nombre: 'x' } })).estado, 400);

  const entrada = await pedir('stock', { tipo: 'bebida', productoId: B1, movimiento: 'entrada', cantidad: 6 });
  assert.deepEqual([entrada.datos.stock.anterior, entrada.datos.stock.nuevo], [3, 9]);
  await pedir('stock', { tipo: 'bebida', productoId: B1, movimiento: 'salida', cantidad: 20 });
  assert.equal(base.BebidasVENTA[0].stock, 0, 'una salida no deja stock negativo');
  await pedir('stock', { tipo: 'bebida', productoId: B1, movimiento: 'ajuste', cantidad: 12, motivo: 'Recuento' });
  assert.equal(base.BebidasVENTA[0].stock, 12);
  assert.equal(base.movimientos_stock.length, 3);
  assert.match(base.movimientos_stock[0].referencia, /OficiosOsIA · Pablo/);
  const hist = await pedir('movimientos');
  assert.equal(hist.datos.movimientos.length, 3);

  await pedir('borrarProducto', { tipo: 'comida', productoId: C1 });
  assert.equal(base.ComidaVENTA.length, 0);
  assert.ok(llamadas.some((l) => l.metodo === 'DELETE' && l.tabla === 'ComidaVENTA'));
});

test('asistente: métricas, modo, horario, textos y datos', async () => {
  const { datos: base } = baseCasaTomas();
  const { datos } = await pedir('asistente', { dias: 7 });
  const m = datos.asistente.metricas;
  assert.equal(m.total, 2);
  assert.equal(m.exito, 50);
  assert.equal(m.reservas, 50);
  assert.equal(m.transferidas, 50);
  assert.equal(m.duracionMedia, 90);
  assert.deepEqual(m.porMotivoFallo, [{ nombre: 'sin hueco', n: 1 }]);
  assert.equal(datos.asistente.llamadas[0].reserva, true);
  assert.equal(datos.asistente.llamadas[0].structured_data, undefined, 'la lista no lleva todo el detalle');
  assert.equal(datos.asistente.alertas.length, 1);

  assert.equal((await pedir('llamada', { llamadaId: L1 })).datos.llamada.structured_data.intent, 'reservar');
  await pedir('modo', { modo: 'bot' });
  assert.equal(base.phone_system_config[0].mode, 'bot');
  assert.equal((await pedir('modo', { modo: 'robot' })).estado, 400);

  const horario = Array.from({ length: 7 }, (_, day) => ({ day, ranges: day === 5 ? [{ start: '13:00', end: '16:00', mode: 'human' }] : [] }));
  assert.equal((await pedir('horario', { activo: true, horario })).estado, 200);
  assert.equal(base.phone_system_config[0].schedule_enabled, true);
  assert.equal(base.phone_system_config[0].schedule[5].ranges[0].start, '13:00');

  await pedir('respuestas', { respuestas: { transfer_call: 'Un momento', cancel_error: '  ' } });
  assert.deepEqual(base.phone_system_config[0].bot_responses, { transfer_call: 'Un momento' }, 'un texto vacío vuelve al de siempre');
  await pedir('datosTelefono', { datos: { nombre: 'Casa Tomás', desvio: '600000000', maxComensales: '10' } });
  assert.equal(base.phone_system_config[0].max_party_size, 10);
});

test('validaciones del horario y de los productos', () => {
  const dias = (ranges) => Array.from({ length: 7 }, (_, day) => ({ day, ranges: day === 1 ? ranges : [] }));
  assert.throws(() => validarHorario([]), /7 días/);
  assert.throws(() => validarHorario(dias([{ start: '16:00', end: '13:00', mode: 'bot' }])), /acabar después/);
  assert.throws(() => validarHorario(dias([{ start: '9:00', end: '13:00', mode: 'bot' }])), /09:30/);
  assert.throws(() => validarProducto('bebida', { nombre: '' }), /nombre/);
  assert.throws(() => validarProducto('bebida', { nombre: 'x', imagen_url: 'http://a' }), /https/);
  assert.throws(() => validarProducto('comida', { nombre: 'x', precio_eur: -1 }), /precio/i);
  assert.equal(metricasLlamadas([]).total, 0);
});

test('espacios: solo los de Casa Tomás, aforo sin salas privadas, crear, editar y borrar con sus mesas', async () => {
  const { datos: base } = baseCasaTomas();
  const lista = await pedir('espacios');
  assert.deepEqual(lista.datos.espacios.map((e) => e.nombre), ['Salón', 'Reservado']);
  assert.equal(lista.datos.aforo, 40, 'la sala privada no cuenta');
  assert.equal(lista.datos.espacios[0].mesas, 1, 'las mesas juntadas no cuentan');

  const creado = await pedir('espacio', { espacio: { nombre: 'Bodega', capacidad: '16', activa: true } });
  assert.equal(creado.estado, 200, JSON.stringify(creado.datos));
  assert.equal(base.espacios_reserva.at(-1).caracteristicas.marca, 'casa_tomas');
  await pedir('espacio', { espacioId: '99999999-9999-4999-8999-999999999999', espacio: { nombre: 'Reservado', capacidad: 14, activa: false } });
  const reservado = base.espacios_reserva.find((e) => e.nombre === 'Reservado');
  assert.equal(reservado.capacidad_maxima, 14);
  assert.equal(reservado.caracteristicas.privada, true, 'conserva lo que tenía');
  assert.equal((await pedir('espacio', { espacio: { nombre: 'X', capacidad: 0 } })).estado, 400);

  await pedir('borrarEspacio', { espacioId: E1 });
  assert.equal(base.mesas.length, 0);
  assert.equal(base.planos_espacio.length, 0);
  assert.ok(!base.espacios_reserva.some((e) => e.id === E1));
});

test('bot web: textos por idioma (crea el que falta) y protección con límites', async () => {
  const { datos: base } = baseCasaTomas();
  const { datos } = await pedir('botWeb');
  assert.equal(datos.bot.textos.es.tono, 'Cercano');
  assert.equal(datos.bot.textos.en, null);
  assert.equal(datos.bot.uso30.peticiones, 12);

  await pedir('textosBot', { idioma: 'es', textos: { tono: 'Elegante', mensaje_bienvenida: 'Bienvenido' } });
  assert.equal(base.configBotWeb[0].tono, 'Elegante');
  await pedir('textosBot', { idioma: 'fr', textos: { tono: 'Chaleureux' } });
  assert.equal(base.configBotWeb.find((f) => f.idioma === 'fr').tono, 'Chaleureux');
  assert.equal((await pedir('textosBot', { idioma: 'de', textos: {} })).estado, 400);

  const prot = await pedir('proteccionBot', { proteccion: { activo: false, max_req_dia: '300', presupuesto_dia_usd: '1.5' } });
  assert.equal(prot.estado, 200, JSON.stringify(prot.datos));
  assert.deepEqual([base.chat_web_config[0].activo, base.chat_web_config[0].max_req_dia, base.chat_web_config[0].presupuesto_dia_usd], [false, 300, 1.5]);
  await pedir('proteccionBot', { proteccion: { max_req_dia: '', max_turnos: '20' } });
  assert.equal(base.chat_web_config[0].max_req_dia, 300, 'un campo vacío se queda como estaba');
  assert.equal((await pedir('proteccionBot', { proteccion: { alerta_pct: 300 } })).estado, 400);
});

test('si falta el .env o el token no vale, lo dice claro', async () => {
  baseCasaTomas();
  const sinUrl = await pedir('ecommerce', {}, {});
  assert.equal(sinUrl.estado >= 400, true);
  const malo = await pedir('ecommerce', {}, { ...CRED, SUPABASE_ACCESS_TOKEN: `sbp_${'x'.repeat(40)}` });
  assert.equal(malo.estado, 502);
  assert.match(malo.datos.error, /SUPABASE_ACCESS_TOKEN/);
  const desconocida = await pedir('borrarTodo');
  assert.equal(desconocida.estado, 400);
});

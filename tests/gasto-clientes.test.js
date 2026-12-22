// Clientes › Control de gasto: coste del mes por servicio (lo metido a mano manda; si no, cuota +
// uso), servicios con su consumo, IA, acciones (coste a mano, editar servicio, cambio, consumo) y
// recibos. La base del cliente se simula con un `db` en memoria y, de punta a punta, con fetch.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import clientesApi from '../lib/api/clientes.js';
import {
  actualizarConsumo, borrarRecibo, costeServicioMes, gasto, gastoIa, guardarCambio, guardarCosteMes, guardarRecibo,
  guardarServicio, informeMes, nuevoRecibo, recibos, siguienteNumero, totalesRecibo, validarRecibo,
} from '../lib/gasto-clientes.js';
import { cookieSesion, firmar } from '../lib/sesion.js';
import { olvidarClavesRecientes } from '../lib/superadmin.js';

const AHORA = new Date('2026-12-17T10:00:00Z');
const SERVICIOS = [
  { proveedor: 'vercel', nombre: 'Vercel', plan: 'Pro', precio_mensual: '20', moneda: 'USD', ciclo: 'mensual', categoria: 'alojamiento', orden: 10, activo: true, limites: {} },
  { proveedor: 'openai', nombre: 'OpenAI (IA)', plan: null, precio_mensual: null, moneda: 'USD', ciclo: 'por_uso', categoria: 'ia', orden: 20, activo: true, limites: {} },
  { proveedor: 'dominio', nombre: 'Dominio', plan: 'Anual', precio_mensual: null, precio_anual: '24', moneda: 'EUR', ciclo: 'anual', categoria: 'dominio', orden: 30, activo: true, limites: {} },
  { proveedor: 'github', nombre: 'GitHub', plan: 'Free', precio_mensual: 0, moneda: 'USD', ciclo: 'gratuito', categoria: 'codigo', orden: 40, activo: true, limites: {} },
  { proveedor: 'mapbox', nombre: 'Mapbox', plan: null, precio_mensual: null, moneda: 'USD', ciclo: 'mensual', categoria: 'mapas', orden: 50, activo: false, limites: {} },
];

class ErrorFalso extends Error {
  constructor(estado, mensaje) { super(mensaje); this.estado = estado; }
}

// Una base de cliente en memoria con lo que usa Control de gasto.
function dbFalsa({ sinColumnasNuevas = false, sinServicios = false, funcion } = {}) {
  const tablas = {
    servicios_contratados: SERVICIOS.map((s) => ({ ...s })),
    servicios_config: [{ id: true, eur_por_usd: '0.9', actualizado_en: '2026-12-01T00:00:00Z' }],
    tipo_cambio_usd_eur: [{ fecha: '2026-12-16', eur_por_usd: '0.95' }],
    servicios_costes_mes: [{ proveedor: 'vercel', mes: '2026-11-01', importe: '19', moneda: 'EUR', nota: 'Factura 1' }],
    oficiososia_facturacion_config: [{ id: true, documento: { emisor: { nombre: 'OficiosOsIA' }, cliente: { nombre: 'Cristalería BV' }, pago: 'Transferencia', catalogo: { cuotaMensual: 50, productos: [], paquetes: [] } }, actualizado_en: '2026-12-01T00:00:00Z' }],
    oficiososia_facturas: [{ id: '11111111-1111-4111-8111-111111111111', numero: 'R-2026-004', documento: { numero: 'R-2026-004', fecha: '2026-11-30', cliente: { nombre: 'Cristalería BV' }, tipo: 'mensual', mes: '2026-11', lineas: [{ cantidad: 1, precio: 50, descuento: 10 }] }, creado_en: '2026-11-30T00:00:00Z', actualizado_en: '2026-11-30T00:00:00Z' }],
    oficiososia_borradores: [],
  };
  const llamadas = [];
  const db = {
    tablas,
    llamadas,
    async rest(ruta, { method = 'GET', body } = {}) {
      llamadas.push({ ruta, method, body });
      const u = new URL(`https://x/${ruta}`);
      const nombre = u.pathname.slice(1);
      if (nombre.startsWith('rpc/')) {
        const f = nombre.slice(4);
        if (f === 'servicios_resumen_mes') {
          const mes = body.p_mes;
          return tablas.servicios_contratados.map((s) => {
            const manual = tablas.servicios_costes_mes.find((c) => c.proveedor === s.proveedor && c.mes === mes);
            const uso = s.proveedor === 'openai' && mes === '2026-12-01' ? { importe: 12.5, moneda: 'USD' } : null;
            return { proveedor: s.proveedor, manual_importe: manual?.importe ?? null, manual_moneda: manual?.moneda ?? null, manual_nota: manual?.nota ?? null, coste_variable: uso, ultima_lectura: null, lecturas: uso ? 3 : mes === '2026-11-01' ? 1 : 0 };
          });
        }
        if (f === 'servicios_uso_ultimas') return [{ proveedor: 'vercel', tomado_en: '2026-12-17T09:00:00Z', error: null, detalles: {}, metricas: { ancho: { etiqueta: 'Ancho de banda', valor: 95, unidad: 'GB', limite: 100, orden: 1 } } }, { proveedor: 'github', tomado_en: '2026-12-17T09:00:00Z', error: 'falta_secreto', detalles: { secreto: 'SERVICIOS_GITHUB_TOKEN' }, metricas: {} }];
        if (f === 'ia_coste_mes') return [{ coste_acumulado_usd: '10', proy_media7_usd: '20', peticiones: 40, dias_restantes: 14 }];
        if (f === 'ia_coste_por_funcion') return [{ funcion: 'ocr', descripcion: 'Leer facturas', instrumentada: true, llamadas: 5, peticiones: 5, errores: 1, coste_usd: '2', pct: 80 }, { funcion: 'chat', instrumentada: true, llamadas: 1, coste_usd: '0.5', pct: 20 }];
        if (f === 'ia_coste_por_modelo') return [{ modelo: 'gpt-x', llamadas: 6, prompt_tokens: 1000, completion_tokens: 200, coste_usd: '2.5', pct: 100, tarifado: true }, { modelo: 'raro', llamadas: 1, coste_usd: '0', tarifado: false }];
        if (f === 'ia_funciones_sin_registro') return [{ funcion: 'resumen', instrumentada: true, ultima_fila: null, dias_sin_registro: null }, { funcion: 'ocr', instrumentada: true, ultima_fila: '2026-12-16T00:00:00Z', dias_sin_registro: 1 }];
        throw new ErrorFalso(404, `Could not find the function public.${f}`);
      }
      if (nombre === 'servicios_contratados' && sinServicios) throw new ErrorFalso(404, 'relation "public.servicios_contratados" does not exist');
      if (nombre === 'servicios_contratados' && method === 'GET' && sinColumnasNuevas && /categoria/.test(u.searchParams.get('select'))) throw new ErrorFalso(400, 'column servicios_contratados.categoria does not exist');
      const filas = tablas[nombre];
      if (!filas) throw new ErrorFalso(404, `relation "public.${nombre}" does not exist`);
      const filtros = [...u.searchParams].filter(([k]) => !['select', 'order', 'limit', 'on_conflict'].includes(k));
      const cumple = (f) => filtros.every(([k, v]) => String(f[k]) === decodeURIComponent(v.replace(/^eq\./, '')));
      if (method === 'GET') return filas.filter(cumple);
      if (method === 'PATCH') { const hechas = filas.filter(cumple); hechas.forEach((f) => Object.assign(f, body)); return hechas; }
      if (method === 'DELETE') { tablas[nombre] = filas.filter((f) => !cumple(f)); return null; }
      if (method === 'POST') {
        const claves = (u.searchParams.get('on_conflict') || 'id').split(',');
        const i = filas.findIndex((f) => claves.every((k) => String(f[k]) === String(body[k])));
        const fila = { creado_en: '2026-12-17T10:00:00Z', ...(i >= 0 ? filas[i] : {}), ...body };
        if (i >= 0) filas[i] = fila; else filas.push(fila);
        return [fila];
      }
      throw new Error(`Método no simulado: ${method}`);
    },
    async funcion(nombre, body) {
      llamadas.push({ funcion: nombre, body });
      if (funcion) return funcion(nombre, body);
      return { lecturas: [{}, {}], generado_en: '2026-12-17T10:00:00Z' };
    },
  };
  return db;
}

test('el coste de un mes: lo metido a mano manda, si no cuota + uso, y avisa de lo que falta', () => {
  const [vercel, openai, dominio, github, mapbox] = SERVICIOS.map((s) => ({ ...s, precio_mensual: s.precio_mensual == null ? null : Number(s.precio_mensual), precio_anual: s.precio_anual == null ? null : Number(s.precio_anual) }));
  assert.deepEqual(
    (({ totalEur, origen }) => ({ totalEur, origen }))(costeServicioMes(vercel, { manual_importe: 19, manual_moneda: 'EUR' }, 0.9)),
    { totalEur: 19, origen: 'manual' },
  );
  assert.equal(costeServicioMes(vercel, null, 0.9).totalEur, 18);
  assert.equal(costeServicioMes(openai, null, 0.9).falta, 'sin_coste_uso');
  assert.equal(costeServicioMes(openai, { coste_variable: { importe: 10, moneda: 'USD' } }, 0.9).totalEur, 9);
  assert.equal(costeServicioMes(dominio, null, 0.9).totalEur, 2);
  assert.equal(costeServicioMes(github, null, 0.9).origen, 'gratis');
  const inf = informeMes({ mes: '2026-12', servicios: [vercel, openai, mapbox], resumen: [], resumenAnterior: null, eurPorUsd: 0.9 });
  assert.equal(inf.filas.length, 2, 'lo que no se usa no suma');
  assert.equal(inf.faltan, 1);
  assert.equal(inf.totalAnteriorEur, null);
});

test('gasto: resumen del mes con el anterior, consumo de cada servicio y la IA del mes en curso', async () => {
  const db = dbFalsa();
  const d = await gasto(db, { mes: '2026-12', ahora: AHORA });
  assert.equal(d.enCurso, true);
  assert.equal(d.cambio.eurPorUsd, 0.9);
  assert.equal(d.cambio.bce.eurPorUsd, 0.95);
  const fila = (p) => d.informe.filas.find((f) => f.proveedor === p);
  assert.equal(fila('vercel').totalEur, 18);
  assert.equal(fila('vercel').anteriorEur, 19, 'en noviembre se metió la factura a mano');
  assert.equal(fila('openai').totalEur, 11.25);
  assert.equal(d.informe.totalEur, 18 + 11.25 + 2);
  assert.equal(d.informe.faltan, 0);
  assert.equal(d.informe.filas.some((f) => f.proveedor === 'mapbox'), false);
  const vercel = d.servicios.find((s) => s.proveedor === 'vercel');
  assert.equal(vercel.estado, 'rojo');
  assert.equal(vercel.lectura.metricas[0].porcentaje, 95);
  assert.equal(d.servicios.find((s) => s.proveedor === 'github').estado, 'error');
  assert.deepEqual(d.ia, { acumuladoUsd: 10, proyeccionUsd: 20, peticiones: 40, diasRestantes: 14, acumuladoEur: 9, proyeccionEur: 18 });
  const pasado = await gasto(db, { mes: '2026-11', ahora: AHORA });
  assert.equal(pasado.ia, null, 'la IA del mes solo sale en el mes en curso');
  await assert.rejects(gasto(db, { mes: '2026-13', ahora: AHORA }), /AAAA-MM/);
});

test('gasto: con un admin sin las columnas nuevas o sin Servicios no rompe', async () => {
  const viejo = await gasto(dbFalsa({ sinColumnasNuevas: true }), { ahora: AHORA });
  assert.equal(viejo.costes, false);
  assert.equal(viejo.informe, null);
  assert.equal(viejo.servicios.length, 5);
  assert.equal(await gasto(dbFalsa({ sinServicios: true }), { ahora: AHORA }), null);
});

test('gastoIa: por función y por modelo en euros, con avisos de lo que no apunta su gasto', async () => {
  const d = await gastoIa(dbFalsa(), { desde: '2026-12-01', hasta: '2026-12-17' });
  assert.equal(d.totalUsd, 2.5);
  assert.equal(d.totalEur, 2.25);
  assert.equal(d.porFuncion[0].funcion, 'ocr');
  assert.equal(d.porFuncion[0].costeEur, 1.8);
  assert.deepEqual(d.sinRegistro.map((f) => f.funcion), ['resumen']);
  assert.deepEqual(d.modelosSinTarifa, ['raro']);
  const porDefecto = await gastoIa(dbFalsa(), { ahora: AHORA });
  assert.equal(porDefecto.desde, '2026-11-18');
  assert.equal(porDefecto.hasta, '2026-12-17');
  await assert.rejects(gastoIa(dbFalsa(), { desde: '2026-12-10', hasta: '2026-12-01' }), /inicio/);
});

test('acciones: coste a mano (y quitarlo), editar un servicio, tipo de cambio y actualizar consumo', async () => {
  const db = dbFalsa();
  await guardarCosteMes(db, { proveedor: 'openai', mes: '2026-12', importe: '13,40', moneda: 'usd', nota: 'Factura' });
  assert.deepEqual(db.tablas.servicios_costes_mes.at(-1), { creado_en: '2026-12-17T10:00:00Z', proveedor: 'openai', mes: '2026-12-01', importe: 13.4, moneda: 'USD', nota: 'Factura' });
  await guardarCosteMes(db, { proveedor: 'openai', mes: '2026-12', importe: '' });
  assert.equal(db.tablas.servicios_costes_mes.some((c) => c.proveedor === 'openai'), false);
  await assert.rejects(guardarCosteMes(db, { proveedor: 'openai', mes: '2026-12', importe: '-3' }), /número/);
  await assert.rejects(guardarCosteMes(db, { proveedor: 'Open AI', mes: '2026-12', importe: '3' }), /servicio/);

  await guardarServicio(db, { proveedor: 'vercel', cambios: { plan: 'Hobby', precio_mensual: '0', ciclo: 'gratuito', activo: false, desconocido: 'x' } });
  const v = db.tablas.servicios_contratados.find((s) => s.proveedor === 'vercel');
  assert.equal(v.plan, 'Hobby');
  assert.equal(v.precio_mensual, 0);
  assert.equal(v.activo, false);
  assert.equal('desconocido' in v, false);
  await assert.rejects(guardarServicio(db, { proveedor: 'vercel', cambios: { ciclo: 'semanal' } }), /ciclo/);
  await assert.rejects(guardarServicio(db, { proveedor: 'nadie', cambios: { plan: 'x' } }), /ya no existe/);

  assert.deepEqual(await guardarCambio(db, { eurPorUsd: '0,93' }), { eurPorUsd: 0.93 });
  await assert.rejects(guardarCambio(db, { eurPorUsd: '9' }), /entre/);

  assert.deepEqual(await actualizarConsumo(db, {}), { lecturas: 2, generadoEn: '2026-12-17T10:00:00Z' });
  assert.deepEqual(db.llamadas.at(-1), { funcion: 'servicios-uso', body: { forzar: true } });
  const cerrada = dbFalsa({ funcion: () => { throw new ErrorFalso(401, 'No autorizado'); } });
  await assert.rejects(actualizarConsumo(cerrada, { proveedor: 'vercel' }), /aún no acepta llamadas del panel/);
});

test('recibos: lista, nuevo pago mensual con la cuota y los gastos del mes, borrador, emitir y borrar', async () => {
  const db = dbFalsa();
  const lista = await recibos(db, { ahora: AHORA });
  assert.equal(lista.emitidos[0].total, 45);
  assert.equal(lista.siguienteNumero, 'R-2026-005');
  assert.equal(lista.plantilla.cuotaMensual, 50);

  const { documento, gastos } = await nuevoRecibo(db, { tipo: 'mensual', mes: '2026-12', ahora: AHORA });
  assert.equal(documento.numero, 'R-2026-005');
  assert.equal(documento.cliente.nombre, 'Cristalería BV');
  assert.deepEqual(documento.lineas.map((l) => [l.concepto, l.precio]), [
    ['Cuota mensual · diciembre de 2026', 50], ['Vercel · Webs y alojamiento', 18], ['OpenAI · Inteligencia artificial', 11.25], ['Dominio · Dominio y correo propio', 2],
  ]);
  assert.equal(gastos.length, 4, 'GitHub sale en los gastos (0 €) pero no en el recibo');

  documento.lineas[1].descuento = 50;
  const { recibo: borrador } = await guardarRecibo(db, { documento });
  assert.equal(borrador.estado, 'borrador');
  assert.equal(borrador.total, 50 + 9 + 11.25 + 2);
  assert.equal(db.tablas.oficiososia_borradores.length, 1);

  const { recibo: emitido } = await guardarRecibo(db, { documento, emitir: true, borradorId: borrador.id, version: borrador.actualizadoEn });
  assert.equal(emitido.estado, 'emitida');
  assert.equal(db.tablas.oficiososia_borradores.length, 0, 'al emitir se quita el borrador');
  assert.equal(db.tablas.oficiososia_facturas.length, 2);
  assert.equal(db.tablas.oficiososia_facturacion_config[0].documento.numero, 'R-2026-005');
  await assert.rejects(guardarRecibo(db, { documento: { ...documento }, emitir: true }), /Ya hay un recibo emitido con el número R-2026-005/);

  await borrarRecibo(db, { id: emitido.id, estado: 'emitida' });
  assert.equal(db.tablas.oficiososia_facturas.length, 1);
  await assert.rejects(borrarRecibo(db, { id: emitido.id, estado: 'otra' }), /no válido/);
});

test('recibos: validación del documento y totales sin IVA', () => {
  const base = { numero: 'R-1', fecha: '2026-12-17', cliente: { nombre: 'X', nif: 'B123' }, tipo: 'licencia', lineas: [{ concepto: 'Licencia', cantidad: 2, precio: 100, descuento: 10, iva: 21 }], descuentoGlobal: 10, aplicarIva: true, retencion: 15 };
  const limpio = validarRecibo(base);
  assert.equal(limpio.cliente.nif, '', 'sin datos fiscales');
  assert.equal(limpio.aplicarIva, false);
  assert.equal(limpio.retencion, 0);
  assert.equal(limpio.lineas[0].iva, 0);
  assert.equal(totalesRecibo(limpio).total, 162);
  assert.throws(() => validarRecibo({ ...base, numero: '' }), /número/);
  assert.throws(() => validarRecibo({ ...base, tipo: 'mensual' }), /mes/);
  assert.throws(() => validarRecibo({ ...base, lineas: [] }), /entre 1 y 100/);
  assert.throws(() => validarRecibo({ ...base, lineas: [{ concepto: 'x', cantidad: 1, precio: 1, descuento: 120 }] }), /descuento/);
  assert.equal(siguienteNumero(['R-2026-009', 'FO-2026-100', 'R-2025-040'], '2026-01-02'), 'R-2026-010');
});

// De punta a punta: /api/clientes con las credenciales del .env y la base del cliente por fetch.
const fetchOriginal = globalThis.fetch;
beforeEach(() => {
  process.env.SESION_SECRETO = 'secreto-de-prueba';
  process.env.PANEL_USUARIOS = 'Miguel:clave-de-prueba,Pablo:clave-de-prueba';
  olvidarClavesRecientes();
});
afterEach(() => { globalThis.fetch = fetchOriginal; });

test('/api/clientes acción «gasto» lee la base del cliente con su clave y no la devuelve', async () => {
  const CLAVE = 'sb_secret_abcdefghijklmnopqrstuvwxyz0123';
  const db = dbFalsa();
  const vistas = [];
  globalThis.fetch = async (url, opciones = {}) => {
    const u = new URL(url);
    if (opciones.headers?.apikey !== CLAVE) return Response.json({ message: 'Invalid API key' }, { status: 401 });
    vistas.push(u.pathname);
    try {
      const ruta = u.pathname.replace('/rest/v1/', '') + u.search;
      const datos = await db.rest(ruta, { method: opciones.method || 'GET', body: opciones.body ? JSON.parse(opciones.body) : undefined });
      return Response.json(datos);
    } catch (e) {
      return Response.json({ message: e.message }, { status: e.estado || 500 });
    }
  };
  const cookie = cookieSesion(await firmar('Pablo', process.env.SESION_SECRETO)).split(';')[0];
  const r = await clientesApi.fetch(new Request('https://panel.test/api/clientes', {
    method: 'POST',
    headers: { cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ accion: 'gasto', mes: '2026-11', credenciales: { SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co', SUPABASE_SECRET_KEY: CLAVE } }),
  }));
  const cuerpo = await r.json();
  assert.equal(r.status, 200, JSON.stringify(cuerpo));
  assert.equal(cuerpo.datos.mes, '2026-11');
  assert.equal(cuerpo.datos.informe.filas.find((f) => f.proveedor === 'vercel').totalEur, 19);
  assert.equal(JSON.stringify(cuerpo).includes(CLAVE), false);
  assert.ok(vistas.includes('/rest/v1/rpc/servicios_resumen_mes'));
});

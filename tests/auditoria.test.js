// Clientes → Auditoría: lista filtrada y paginada de la auditoría del admin de un cliente y
// «Deshacer» con su función revertir_cambio_auditoria. La base del cliente y el Supabase Auth del
// panel se simulan con fetch.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import clientesApi from '../lib/api/clientes.js';
import { entrada, leerFiltros } from '../lib/auditoria.js';
import { cookieSesion, firmar } from '../lib/sesion.js';

const fetchOriginal = globalThis.fetch;
const URL_CLIENTE = 'https://abcdefghijklmnopqrst.supabase.co';
const URL_PANEL = 'https://panelpanelpanelpanel.supabase.co';
const CLAVE = 'sb_secret_abcdefghijklmnopqrstuvwxyz0123';
const E1 = '11111111-1111-4111-8111-111111111111';
const E2 = '22222222-2222-4222-8222-222222222222';
const SUPER = '33333333-3333-4333-8333-333333333333';
const OTRO = '44444444-4444-4444-8444-444444444444';
const credenciales = { SUPABASE_URL: URL_CLIENTE, SUPABASE_SECRET_KEY: CLAVE };

beforeEach(() => {
  process.env.SESION_SECRETO = 'secreto-de-prueba';
  process.env.SUPABASE_URL = URL_PANEL;
  process.env.SUPABASE_SECRET_KEY = ['sb', 'secret', 'clave-falsa-del-panel'].join('_');
});
afterEach(() => { globalThis.fetch = fetchOriginal; });

function montar({ vista = true, revertir } = {}) {
  const llamadas = [];
  const audit = [
    { id: E1, created_at: '2026-12-10T10:00:00Z', actor_user_id: OTRO, actor_email: 'ana@cliente.es', actor_label: 'Ana', accion: 'actualizar', tabla: 'Platos', registro_id: '7', tipo_evento: 'cambiar_precio', resultado: 'completada',
      detalles: { antes: { id: 7, nombre: 'Arroz', precio_eur: 12, updated_at: 'a' }, despues: { id: 7, nombre: 'Arroz', precio_eur: 14, updated_at: 'b' } } },
    { id: E2, created_at: '2026-12-09T10:00:00Z', actor_user_id: OTRO, actor_email: 'ana@cliente.es', actor_label: 'Ana', accion: 'crear', tabla: 'tapas', registro_id: '9', tipo_evento: 'crear', resultado: 'completada',
      detalles: { despues: { id: 9, nombre: 'Bravas' } } },
  ];
  globalThis.fetch = async (url, opciones = {}) => {
    const u = new URL(url);
    const metodo = opciones.method || 'GET';
    const cuerpo = opciones.body ? JSON.parse(opciones.body) : null;
    llamadas.push({ host: u.host, ruta: u.pathname, query: u.searchParams, metodo, cuerpo, cabeceras: opciones.headers });
    if (u.origin === URL_PANEL) {
      if (u.pathname === '/auth/v1/admin/users') return Response.json({ users: [{ id: 'p', email: 'pablo@oficiososia.com', user_metadata: { nombre: 'Pablo' } }] });
      if (u.pathname === '/auth/v1/token') return cuerpo.password === 'buena' ? Response.json({ access_token: 'x', user: { id: 'p' } }) : Response.json({ error: 'invalid_grant' }, { status: 400 });
    }
    assert.equal(u.origin, URL_CLIENTE);
    assert.equal(opciones.headers.apikey, CLAVE);
    const ruta = u.pathname.replace('/rest/v1/', '');
    if (ruta === 'audit_log_visible' && !vista) return Response.json({ message: 'relation "public.audit_log_visible" does not exist' }, { status: 404 });
    if (ruta === 'audit_log_visible' || (ruta === 'audit_log' && !u.searchParams.has('detalles->>evento_original_id'))) {
      const filas = audit.filter((f) => !u.searchParams.get('tabla') || f.tabla === u.searchParams.get('tabla').slice(3));
      if (opciones.headers.Prefer === 'count=exact') return Response.json([], { headers: { 'Content-Range': `0-0/${filas.length}` } });
      return Response.json(filas);
    }
    if (ruta === 'audit_log') return Response.json([{ original: E2 }]);
    if (ruta === 'rpc/listar_tablas_auditoria_panel') return Response.json([{ tabla: 'Platos' }, { tabla: 'tapas' }]);
    if (ruta === 'super_admins') return Response.json([{ user_id: SUPER, email: 'pablo@oficiososia.com' }]);
    if (ruta === 'rpc/revertir_cambio_auditoria') return revertir ? revertir(cuerpo, opciones.headers) : Response.json(cuerpo.p_confirmar
      ? { success: true, evento_reversion_id: '55555555-5555-4555-8555-555555555555' }
      : { evento_id: cuerpo.p_evento, tabla: 'Platos', operacion: 'restaurar_valores', actual: { precio_eur: 14 }, restaurado: { precio_eur: 12 } });
    return Response.json({ message: `no existe ${ruta}` }, { status: 404 });
  };
  return llamadas;
}

const llamar = async (cuerpo) => {
  const c = cookieSesion(await firmar('Pablo', process.env.SESION_SECRETO)).split(';')[0];
  const r = await clientesApi.fetch(new Request('https://panel.test/api/clientes', {
    method: 'POST', headers: { cookie: c, 'Content-Type': 'application/json' }, body: JSON.stringify({ credenciales, ...cuerpo }),
  }));
  return { estado: r.status, datos: await r.json() };
};

test('filtros: fechas por defecto (30 días), tipo «cambios» y texto sin caracteres de PostgREST', () => {
  const f = leerFiltros({ texto: 'arroz,(x)*', pagina: '2', tipo: 'raro', tabla: 'Platos; drop' });
  assert.equal(f.tipo, 'cambios');
  assert.equal(f.texto, 'arroz x');
  assert.equal(f.pagina, 2);
  assert.equal(f.tabla, '');
  assert.match(f.desde, /^\d{4}-\d{2}-\d{2}$/);
  assert.throws(() => leerFiltros({ desde: '2026-12-10', hasta: '2026-12-01' }), /desde/);
});

test('cada movimiento sale con los campos que cambiaron (sin las fechas internas)', () => {
  const e = entrada({ id: E1, accion: 'actualizar', detalles: { antes: { precio_eur: 12, updated_at: 'a', nombre: 'Arroz' }, despues: { precio_eur: 14, updated_at: 'b', nombre: 'Arroz' } } });
  assert.deepEqual(e.campos, [{ campo: 'precio_eur', antes: 12, despues: 14 }]);
  assert.equal(e.nombre, 'Arroz');
  assert.equal(e.deshacible, true);
  const r = entrada({ id: E2, accion: 'ejecutar', detalles: { tipo_evento: 'reversion', evento_original_id: E1 } });
  assert.equal(r.deshacible, false);
  assert.deepEqual(r.reversion, { de: E1 });
});

test('lista: lee la vista del admin, cuenta el total, marca lo ya deshecho y trae las tablas', async () => {
  const llamadas = montar();
  const { estado, datos } = await llamar({ accion: 'auditoria', tabla: 'Platos', texto: 'arroz', desde: '2026-12-01', hasta: '2026-12-17' });
  assert.equal(estado, 200, JSON.stringify(datos));
  assert.equal(datos.datos.total, 1);
  assert.equal(datos.datos.entradas[0].quien, 'Ana');
  assert.equal(datos.datos.entradas[0].tipo, 'cambiar_precio');
  assert.deepEqual(datos.datos.tablas, ['Platos', 'tapas']);
  const lista = llamadas.find((l) => l.ruta.endsWith('/audit_log_visible') && !l.cabeceras.Prefer);
  assert.equal(lista.query.get('texto_busqueda'), 'ilike.*arroz*');
  assert.deepEqual(lista.query.getAll('created_at'), ['gte.2026-12-01', 'lt.2026-12-18']);
  assert.equal(lista.query.get('limit'), '50');
  const todos = await llamar({ accion: 'auditoria', desde: '2026-12-01', hasta: '2026-12-17' });
  const crear = todos.datos.datos.entradas.find((e) => e.id === E2);
  assert.equal(crear.deshecho, true);
  assert.equal(crear.deshacible, false, 'lo ya deshecho no se vuelve a deshacer');
});

test('lista: un admin sin la vista usa audit_log tal cual y avisa de que la búsqueda es limitada', async () => {
  montar({ vista: false });
  const { datos } = await llamar({ accion: 'auditoria' });
  assert.equal(datos.datos.busquedaCompleta, false);
  assert.equal(datos.datos.entradas.length, 2);
});

test('deshacer: la vista previa no cambia nada y dice a nombre de quién quedará', async () => {
  const llamadas = montar();
  const { estado, datos } = await llamar({ accion: 'previaDeshacer', eventoId: E1 });
  assert.equal(estado, 200, JSON.stringify(datos));
  assert.equal(datos.previa.operacion, 'restaurar_valores');
  assert.deepEqual(datos.actor, { email: 'pablo@oficiososia.com', mismoCorreo: true });
  const rpc = llamadas.find((l) => l.ruta.endsWith('/rpc/revertir_cambio_auditoria'));
  assert.deepEqual(rpc.cuerpo, { p_evento: E1, p_actor: SUPER, p_confirmar: false });
});

test('deshacer: sin la contraseña correcta del panel no se toca nada', async () => {
  const llamadas = montar();
  const sin = await llamar({ accion: 'deshacer', eventoId: E1 });
  assert.equal(sin.estado, 400);
  const mala = await llamar({ accion: 'deshacer', eventoId: E1, contrasena: 'mala' });
  assert.equal(mala.estado, 403);
  assert.match(mala.datos.error, /contraseña/);
  assert.ok(!llamadas.some((l) => l.ruta.endsWith('/rpc/revertir_cambio_auditoria')));
});

test('deshacer: con la contraseña, lo deshace a nombre de su super admin (y su auditoría lo apunta)', async () => {
  const llamadas = montar();
  const { estado, datos } = await llamar({ accion: 'deshacer', eventoId: E1, contrasena: 'buena' });
  assert.equal(estado, 200, JSON.stringify(datos));
  assert.equal(datos.hecho, true);
  const rpc = llamadas.find((l) => l.ruta.endsWith('/rpc/revertir_cambio_auditoria'));
  assert.deepEqual(rpc.cuerpo, { p_evento: E1, p_actor: SUPER, p_confirmar: true });
  assert.equal(rpc.cabeceras['x-audit-actor-id'], SUPER);
  assert.ok(rpc.cabeceras['x-audit-request-id']);
});

test('deshacer: los avisos de su función salen tal cual; un id raro ni se intenta', async () => {
  montar({ revertir: () => Response.json({ code: 'P0001', message: 'Hay cambios posteriores. No se han sobrescrito' }, { status: 400 }) });
  const r = await llamar({ accion: 'previaDeshacer', eventoId: E1 });
  assert.equal(r.estado, 409);
  assert.equal(r.datos.error, 'Hay cambios posteriores. No se han sobrescrito');
  const raro = await llamar({ accion: 'previaDeshacer', eventoId: 'x' });
  assert.equal(raro.estado, 400);
});

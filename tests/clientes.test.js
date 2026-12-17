// Clientes: alta con la clave cifrada, lectura de la base de cada cliente (usuarios, tickets,
// auditoría, tráfico, logs, informe) y acciones (estado de un ticket, bloquear). El panel y la
// base del cliente se simulan con fetch.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import clientesApi from '../lib/api/clientes.js';
import { cookieSesion, firmar } from '../lib/sesion.js';
import { supabaseFalso } from './supabase-falso.js';

const fetchOriginal = globalThis.fetch;
const URL_CLIENTE = 'https://cristaleria.supabase.co';
const CLAVE = 'sb_secret_abcdefghijklmnopqrstuvwxyz0123';
const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const T1 = '33333333-3333-4333-8333-333333333333';

beforeEach(() => {
  process.env.SESION_SECRETO = 'secreto-de-prueba';
  process.env.PANEL_USUARIOS = 'Miguel:clave-de-prueba,Pablo:clave-de-prueba';
  process.env.CONEXIONES_SECRETO = 'un-secreto-de-pruebas-bastante-largo';
});
afterEach(() => { globalThis.fetch = fetchOriginal; });

// Base de datos del cliente: lo justo de PostgREST y de la administración de usuarios.
function baseCliente({ claveValida = CLAVE, tablas = {} } = {}) {
  const llamadas = [];
  const datos = {
    admin_feature_toggles: [{ section_key: 'facturas' }],
    user_roles: [{ user_id: U1, role: 'admin' }, { user_id: U2, role: 'staff' }],
    super_admins: [{ user_id: U1, email: 'dueno@cliente.es' }],
    user_access_status: [{ user_id: U2, access_blocked: false }],
    user_permissions: [{ user_id: U2, section_key: 'facturas', can_view: true, can_edit: false }],
    peticiones: [{ id: T1, titulo: 'No sale el PDF', estado: 'nueva', created_at: '2026-12-01T10:00:00Z' }],
    audit_log: [{ id: 'a1', accion: 'login', actor_email: 'ana@cliente.es', created_at: '2026-11-03T10:00:00Z' }, { id: 'a2', accion: 'login', actor_email: 'ana@cliente.es', created_at: '2026-11-04T10:00:00Z' }],
    trafico_web_diario: [{ fecha: '2026-11-02', ruta: '*', visitas: 40 }, { fecha: '2026-11-03', ruta: '*', visitas: 60 }, { fecha: '2026-11-03', ruta: '/contacto', visitas: 12 }],
    trafico_web_desglose: [{ dimension: 'device', valor: 'movil', visitas: 70 }],
    ...tablas,
  };
  globalThis.fetch = async (url, opciones = {}) => {
    const u = new URL(url);
    const metodo = opciones.method || 'GET';
    llamadas.push({ ruta: u.pathname + u.search, metodo, cuerpo: opciones.body ? JSON.parse(opciones.body) : null, cabeceras: opciones.headers });
    if (opciones.headers.apikey !== claveValida) return Response.json({ message: 'Invalid API key' }, { status: 401 });
    if (u.pathname === '/auth/v1/admin/users') {
      return Response.json({ users: [
        { id: U1, email: 'dueno@cliente.es', created_at: '2026-10-01T00:00:00Z', last_sign_in_at: '2026-12-10T00:00:00Z', user_metadata: { nombre: 'Dueño' } },
        { id: U2, email: 'ana@cliente.es', created_at: '2026-10-02T00:00:00Z', last_sign_in_at: '2026-12-12T00:00:00Z', user_metadata: {} },
      ] });
    }
    const tabla = u.pathname.replace('/rest/v1/', '');
    if (!(tabla in datos)) return Response.json({ message: `relation "public.${tabla}" does not exist` }, { status: 404 });
    let filas = datos[tabla];
    const ruta = u.searchParams.get('ruta');
    if (ruta === 'eq.*') filas = filas.filter((f) => f.ruta === '*');
    if (ruta === 'neq.*') filas = filas.filter((f) => f.ruta !== '*');
    if (metodo === 'PATCH') {
      const id = u.searchParams.get('id')?.replace('eq.', '');
      const fila = filas.find((f) => f.id === id);
      if (fila) Object.assign(fila, JSON.parse(opciones.body));
      return Response.json(fila ? [fila] : []);
    }
    if (metodo === 'POST') return new Response(null, { status: 201 });
    const usuario = u.searchParams.get('user_id');
    if (usuario?.startsWith('eq.')) filas = filas.filter((f) => f.user_id === usuario.slice(3));
    const accion = u.searchParams.get('accion');
    if (accion?.startsWith('eq.')) filas = filas.filter((f) => f.accion === accion.slice(3));
    if (opciones.headers.Prefer === 'count=exact') return Response.json(filas.slice(0, 1), { headers: { 'Content-Range': `0-0/${filas.length}` } });
    return Response.json(filas);
  };
  return { datos, llamadas };
}

// El panel (supabaseFalso) y el cliente (baseCliente) a la vez: lo que no es del panel va al cliente.
function montar(opciones) {
  const cliente = baseCliente(opciones);
  const panel = supabaseFalso({ clientes: [], proyectos: [{ id: '44444444-4444-4444-8444-444444444444', nombre: 'Cristalería BV' }] }, { siguiente: globalThis.fetch });
  return { cliente, panel };
}

const cookie = async () => cookieSesion(await firmar('Pablo', process.env.SESION_SECRETO)).split(';')[0];
const llamar = async (metodo, cuerpo, query = '') => {
  const r = await clientesApi.fetch(new Request(`https://panel.test/api/clientes${query}`, {
    method: metodo, headers: { cookie: await cookie(), 'Content-Type': 'application/json' }, body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  }));
  return { estado: r.status, datos: await r.json() };
};
const alta = () => llamar('PUT', { nombre: 'Cristalería BV', supabaseUrl: URL_CLIENTE, clave: CLAVE, proyectoId: '44444444-4444-4444-8444-444444444444' });

test('dar de alta un cliente: comprueba la clave, la guarda cifrada y no la devuelve', async () => {
  const { panel } = montar();
  const { estado, datos } = await alta();
  assert.equal(estado, 200, JSON.stringify(datos));
  const fila = panel.datos.clientes[0];
  assert.ok(fila.clave.startsWith('v1.') && !fila.clave.includes(CLAVE), 'cifrada');
  assert.equal(fila.pista, '…0123');
  assert.equal(datos.cliente.clave, undefined);
  assert.equal(datos.cliente.resumen.usuarios, 2);
  assert.equal(datos.cliente.resumen.visitas30 >= 0, true);
  const lista = await llamar('GET');
  assert.equal(lista.datos.clientes.length, 1);
  assert.ok(!JSON.stringify(lista.datos).includes('v1.'), 'ni la cifrada sale al navegador');
  assert.equal(lista.datos.proyectos[0].nombre, 'Cristalería BV');
});

test('una clave que su base no acepta, o la pública, no se guarda', async () => {
  const { panel } = montar({ claveValida: 'otra' });
  const mala = await alta();
  assert.equal(mala.estado, 400);
  assert.match(mala.datos.error, /no acepta esa clave/);
  const anon = await llamar('PUT', { nombre: 'X', supabaseUrl: URL_CLIENTE, clave: `eyJhbGciOiJIUzI1NiJ9.${Buffer.from('{"role":"anon"}').toString('base64url')}.firma` });
  assert.match(anon.datos.error, /pública/);
  const url = await llamar('PUT', { nombre: 'X', supabaseUrl: 'https://evil.com', clave: CLAVE });
  assert.match(url.datos.error, /supabase\.co/);
  assert.equal(panel.datos.clientes.length, 0);
});

test('secciones: usuarios con su rol y bloqueo, tickets, tráfico y logs sin módulo', async () => {
  montar();
  const { datos: { cliente } } = await alta();
  const u = await llamar('GET', null, `?id=${cliente.id}&vista=usuarios`);
  assert.equal(u.datos.datos.length, 2);
  const dueno = u.datos.datos.find((x) => x.id === U1);
  assert.equal(dueno.superAdmin, true);
  const ana = u.datos.datos.find((x) => x.id === U2);
  assert.deepEqual(ana.secciones, [{ clave: 'facturas', editar: false }]);
  assert.equal(ana.bloqueado, false);
  const t = await llamar('GET', null, `?id=${cliente.id}&vista=tickets`);
  assert.equal(t.datos.datos[0].titulo, 'No sale el PDF');
  const tr = await llamar('GET', null, `?id=${cliente.id}&vista=trafico`);
  assert.equal(tr.datos.datos.diario.length, 2);
  assert.deepEqual(tr.datos.datos.paginas, [{ nombre: '/contacto', visitas: 12 }]);
  const l = await llamar('GET', null, `?id=${cliente.id}&vista=logs`);
  assert.equal(l.estado, 200);
  assert.equal(l.datos.datos.incidencias, null, 'sin la tabla, sin módulo (no error)');
});

test('informe del mes: accesos, usuarios que entraron y visitas', async () => {
  montar();
  const { datos: { cliente } } = await alta();
  const r = await llamar('GET', null, `?id=${cliente.id}&vista=informe&mes=2026-11`);
  assert.equal(r.estado, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.informe.accesos, 2);
  assert.equal(r.datos.informe.usuariosActivos, 1);
  assert.equal(r.datos.informe.visitas, 100);
  assert.equal(r.datos.informe.incidenciasNuevas, null);
  const malo = await llamar('GET', null, `?id=${cliente.id}&vista=informe&mes=noviembre`);
  assert.equal(malo.estado, 502);
});

test('acciones: cambiar el estado de un ticket (descartar pide motivo) y bloquear', async () => {
  const { cliente: base } = montar();
  const { datos: { cliente } } = await alta();
  const sinMotivo = await llamar('POST', { id: cliente.id, accion: 'ticket', ticketId: T1, estado: 'descartada' });
  assert.equal(sinMotivo.estado, 400);
  const ok = await llamar('POST', { id: cliente.id, accion: 'ticket', ticketId: T1, estado: 'aceptada' });
  assert.equal(ok.datos.ticket.estado, 'aceptada');
  assert.equal(base.datos.peticiones[0].estado, 'aceptada');
  const superAdmin = await llamar('POST', { id: cliente.id, accion: 'bloqueo', usuarioId: U1, bloquear: true });
  assert.match(superAdmin.datos.error, /super admin/);
  const bloqueo = await llamar('POST', { id: cliente.id, accion: 'bloqueo', usuarioId: U2, bloquear: true });
  assert.equal(bloqueo.datos.usuario.bloqueado, true);
  const upsert = base.llamadas.find((l) => l.ruta.startsWith('/rest/v1/user_access_status?on_conflict') && l.metodo === 'POST');
  assert.equal(upsert.cuerpo.access_blocked, true);
});

test('sin sesión no se entra', async () => {
  const r = await clientesApi.fetch(new Request('https://panel.test/api/clientes'));
  assert.equal(r.status, 401);
});

test('bandeja: los tickets de todos los clientes juntos, con su cliente, y el estado se cambia desde ahí', async () => {
  const { cliente: base } = montar({ tablas: { peticiones: [
    { id: T1, titulo: 'No sale el PDF', estado: 'hecha', created_at: '2026-12-01T10:00:00Z' },
    { id: '55555555-5555-4555-8555-555555555555', titulo: 'Falta un botón', estado: 'nueva', created_at: '2026-11-01T10:00:00Z' },
  ] } });
  const { datos: { cliente } } = await alta();
  const r = await llamar('GET', null, '?vista=tickets');
  assert.equal(r.estado, 200);
  assert.deepEqual(r.datos.tickets.map((t) => t.estado), ['nueva', 'hecha'], 'primero los abiertos');
  assert.equal(r.datos.tickets[0].cliente_nombre, 'Cristalería BV');
  assert.equal(r.datos.tickets[0].cliente_id, cliente.id);
  assert.deepEqual(r.datos.avisos, []);
  const cambio = await llamar('POST', { id: cliente.id, accion: 'ticket', ticketId: '55555555-5555-4555-8555-555555555555', estado: 'aceptada' });
  assert.equal(cambio.estado, 200);
  assert.equal(base.datos.peticiones[1].estado, 'aceptada');
});

test('bandeja: un cliente que no responde sale como aviso y no tumba la bandeja', async () => {
  montar();
  await alta();
  globalThis.fetch = ((siguiente) => async (url, o) => (String(url).startsWith(URL_CLIENTE) ? Response.json({ message: 'caído' }, { status: 500 }) : siguiente(url, o)))(globalThis.fetch);
  const r = await llamar('GET', null, '?vista=tickets');
  assert.equal(r.estado, 200);
  assert.deepEqual(r.datos.tickets, []);
  assert.match(r.datos.avisos[0], /Cristalería BV/);
});

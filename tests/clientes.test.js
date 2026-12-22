// Clientes y Paneles: las credenciales llegan del .env en cada petición. La clave secreta se saca
// con el token sbp_ (API de Supabase) o viene en SUPABASE_SECRET_KEY; con ella se lee la base de
// cada cliente (usuarios, tickets, auditoría, tráfico, logs, informe) y se actúa (ticket, bloqueo).
// Supabase y la base del cliente se simulan con fetch.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import clientesApi from '../lib/api/clientes.js';
import { abrirCliente } from '../lib/clientes.js';
import { cookieSesion, firmar } from '../lib/sesion.js';
import { elegirClaveSecreta, olvidarClavesRecientes } from '../lib/superadmin.js';
import { supabaseFalso } from './supabase-falso.js';

const fetchOriginal = globalThis.fetch;
const REF = 'abcdefghijklmnopqrst';
const URL_CLIENTE = `https://${REF}.supabase.co`;
const TOKEN = `sbp_${'f'.repeat(40)}`; // se monta aquí para que no parezca un token real
const CLAVE = `sb_secret_${'a'.repeat(30)}`; // se monta aquí para que no parezca una clave real
const JWT = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from('{"role":"service_role"}').toString('base64url')}.firma`;
const CRED = { SUPABASE_URL: URL_CLIENTE, SUPABASE_ACCESS_TOKEN: TOKEN };
const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const T1 = '33333333-3333-4333-8333-333333333333';

beforeEach(() => {
  process.env.SESION_SECRETO = 'secreto-de-prueba';
  process.env.PANEL_USUARIOS = 'Miguel:clave-de-prueba,Pablo:clave-de-prueba';
  olvidarClavesRecientes();
});
afterEach(() => { globalThis.fetch = fetchOriginal; });

// Base de datos del cliente: lo justo de PostgREST y de la administración de usuarios.
function baseCliente({ claveValida = CLAVE, tablas = {}, claves = [{ type: 'secret', name: 'default', api_key: CLAVE }, { type: 'legacy', name: 'service_role', api_key: JWT }] } = {}) {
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
    llamadas.push({ host: u.host, ruta: u.pathname + u.search, metodo, cuerpo: opciones.body ? JSON.parse(opciones.body) : null, cabeceras: opciones.headers });
    if (u.host === 'api.supabase.com') {
      if (opciones.headers.Authorization !== `Bearer ${TOKEN}`) return Response.json({ message: 'Unauthorized' }, { status: 401 });
      if (u.pathname === `/v1/projects/${REF}/api-keys` && u.searchParams.get('reveal') === 'true') return Response.json(claves);
      return Response.json({ message: 'no simulado' }, { status: 404 });
    }
    if (u.pathname.startsWith('/functions/v1/')) return Response.json({ ok: true, auth: opciones.headers.Authorization });
    if (opciones.headers.apikey !== claveValida) return Response.json({ message: 'Invalid API key' }, { status: 401 });
    if (u.pathname.startsWith('/auth/v1/admin/users/') && metodo === 'PUT') {
      return Response.json({ id: u.pathname.split('/').pop(), ...JSON.parse(opciones.body) });
    }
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
  const panel = supabaseFalso({ proyectos: [{ id: '44444444-4444-4444-8444-444444444444', nombre: 'Cristalería BV' }] }, { siguiente: globalThis.fetch });
  return { cliente, panel };
}

const cookie = async () => cookieSesion(await firmar('Pablo', process.env.SESION_SECRETO)).split(';')[0];
const llamar = async (metodo, cuerpo) => {
  const r = await clientesApi.fetch(new Request('https://panel.test/api/clientes', {
    method: metodo, headers: { cookie: await cookie(), 'Content-Type': 'application/json' }, body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  }));
  return { estado: r.status, datos: await r.json() };
};
const pedir = (accion, extra = {}, credenciales = CRED) => llamar('POST', { accion, credenciales, ...extra });

test('el resumen saca la clave secreta con el token sbp_ y no la devuelve; se recuerda unos minutos', async () => {
  const { cliente } = montar();
  const { estado, datos } = await pedir('resumen');
  assert.equal(estado, 200, JSON.stringify(datos));
  assert.equal(datos.resumen.usuarios, 2);
  assert.ok(!JSON.stringify(datos).includes(CLAVE), 'la clave no sale al navegador');
  const aBase = cliente.llamadas.filter((l) => l.host === `${REF}.supabase.co`);
  assert.ok(aBase.every((l) => l.cabeceras.apikey === CLAVE), 'la base se lee con la sb_secret_');
  await pedir('usuarios.leer');
  assert.equal(cliente.llamadas.filter((l) => l.host === 'api.supabase.com').length, 1, 'la clave se pide una vez');
  const lista = await llamar('GET');
  assert.equal(lista.datos.proyectos[0].nombre, 'Cristalería BV');
  assert.equal(lista.datos.clientes, undefined, 'el panel ya no guarda clientes');
});

test('con SUPABASE_SECRET_KEY en el .env no hace falta el token', async () => {
  const { cliente } = montar();
  const r = await pedir('resumen', {}, { SUPABASE_URL: URL_CLIENTE, SUPABASE_SECRET_KEY: CLAVE });
  assert.equal(r.estado, 200, JSON.stringify(r.datos));
  assert.equal(cliente.llamadas.filter((l) => l.host === 'api.supabase.com').length, 0);
});

test('faltan datos o no valen: errores claros que dicen qué tocar del .env', async () => {
  montar();
  const sinToken = await pedir('resumen', {}, { SUPABASE_URL: URL_CLIENTE });
  assert.equal(sinToken.estado, 409);
  assert.match(sinToken.datos.error, /SUPABASE_ACCESS_TOKEN/);
  const sinUrl = await pedir('resumen', {}, { SUPABASE_ACCESS_TOKEN: TOKEN });
  assert.match(sinUrl.datos.error, /SUPABASE_URL/);
  const url = await pedir('resumen', {}, { ...CRED, SUPABASE_URL: 'https://evil.com' });
  assert.match(url.datos.error, /supabase\.co/);
  const token = await pedir('resumen', {}, { ...CRED, SUPABASE_ACCESS_TOKEN: `sbp_${'0'.repeat(40)}` });
  assert.equal(token.estado, 502);
  assert.match(token.datos.error, /token no vale/);
  const anon = await pedir('resumen', {}, { SUPABASE_URL: URL_CLIENTE, SUPABASE_SECRET_KEY: `eyJhbGciOiJIUzI1NiJ9.${Buffer.from('{"role":"anon"}').toString('base64url')}.firma` });
  assert.match(anon.datos.error, /pública/);
  const rara = await pedir('nada');
  assert.equal(rara.estado, 400);
});

test('una clave que su base no acepta sale como aviso, no como fallo del panel', async () => {
  montar({ claveValida: 'otra' });
  const r = await pedir('resumen');
  assert.equal(r.estado, 502);
  assert.match(r.datos.error, /no acepta la clave/);
});

test('la clave: primero la sb_secret_, si no la service_role; la JWT va aparte para sus funciones', async () => {
  assert.deepEqual(elegirClaveSecreta([{ type: 'publishable', api_key: 'sb_publishable_x' }, { type: 'legacy', name: 'anon', api_key: 'eyJa.b.c' }]), { clave: null, claveJwt: null });
  assert.deepEqual(elegirClaveSecreta([{ type: 'legacy', name: 'service_role', api_key: JWT }]), { clave: JWT, claveJwt: JWT });
  const { cliente } = montar();
  const { db } = await abrirCliente(CRED, { cabeceras: { 'x-audit-source': 'oficiososia' } });
  const r = await db.funcion('procesar-logs-web', { ahora: true });
  assert.equal(r.auth, `Bearer ${JWT}`);
  await db.rest('peticiones?select=id');
  assert.ok(cliente.llamadas.filter((l) => l.host === `${REF}.supabase.co`).every((l) => l.cabeceras['x-audit-source'] === 'oficiososia'));
  await assert.rejects(db.funcion('../x', {}), /no válido/);
});

test('secciones: usuarios con su rol y bloqueo, tickets, tráfico y logs sin módulo', async () => {
  montar();
  const u = await pedir('usuarios.leer', { cliente: { prefijo: 'CRISTALERIABV', nombre: 'Cristalería BV' } });
  assert.equal(u.estado, 200, JSON.stringify(u.datos));
  assert.equal(u.datos.perfil.id, 'cristaleriabv');
  assert.equal(u.datos.usuarios.length, 2);
  const dueno = u.datos.usuarios.find((x) => x.id === U1);
  assert.equal(dueno.superAdmin, true);
  assert.equal(u.datos.actor.id, U1, 'los cambios se apuntan a nombre de su super admin');
  const ana = u.datos.usuarios.find((x) => x.id === U2);
  // En Cristalería, Facturas es solo del super admin: no se da desde Usuarios, pero se conserva.
  assert.deepEqual(ana.permisos.filter((p) => p.can_view), []);
  assert.deepEqual(ana.otros, ['facturas']);
  assert.equal(ana.bloqueado, false);
  const t = await pedir('tickets');
  assert.equal(t.datos.datos[0].titulo, 'No sale el PDF');
  const tr = await pedir('trafico');
  assert.equal(tr.datos.datos.diario.length, 2);
  assert.deepEqual(tr.datos.datos.paginas, [{ nombre: '/contacto', visitas: 12 }]);
  const l = await pedir('logs');
  assert.equal(l.estado, 200);
  assert.equal(l.datos.datos.incidencias, null, 'sin la tabla, sin módulo (no error)');
});

test('informe del mes: accesos, usuarios que entraron y visitas', async () => {
  montar();
  const r = await pedir('informe', { mes: '2026-11' });
  assert.equal(r.estado, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.informe.accesos, 2);
  assert.equal(r.datos.informe.usuariosActivos, 1);
  assert.equal(r.datos.informe.visitas, 100);
  assert.equal(r.datos.informe.incidenciasNuevas, null);
  const malo = await pedir('informe', { mes: 'noviembre' });
  assert.equal(malo.estado, 400);
});

test('acciones: cambiar el estado de un ticket (descartar pide motivo) y bloquear', async () => {
  const { cliente: base } = montar();
  const sinMotivo = await pedir('ticket', { ticketId: T1, estado: 'descartada' });
  assert.equal(sinMotivo.estado, 400);
  const ok = await pedir('ticket', { ticketId: T1, estado: 'aceptada' });
  assert.equal(ok.datos.ticket.estado, 'aceptada');
  assert.equal(base.datos.peticiones[0].estado, 'aceptada');
  const superAdmin = await pedir('usuarios.bloqueo', { usuarioId: U1, bloquear: true });
  assert.match(superAdmin.datos.error, /super admin/);
  const bloqueo = await pedir('usuarios.bloqueo', { usuarioId: U2, bloquear: true });
  assert.equal(bloqueo.datos.bloqueado, true, JSON.stringify(bloqueo.datos));
  // El bloqueo de verdad es el de Auth (banned_until): su base cierra sus sesiones.
  const ban = base.llamadas.find((l) => l.ruta === `/auth/v1/admin/users/${U2}` && l.metodo === 'PUT');
  assert.equal(ban.cuerpo.ban_duration, '876000h');
  assert.equal(ban.cabeceras['x-audit-actor-id'], U1, 'con el autor para su auditoría');
  assert.equal(ban.cabeceras['x-audit-source'], 'oficiososia-panel');
});

test('sin sesión no se entra', async () => {
  const r = await clientesApi.fetch(new Request('https://panel.test/api/clientes', { method: 'POST', body: '{}' }));
  assert.equal(r.status, 401);
});

test('Control paneles: lee los módulos de su admin y guarda un cambio en su admin_feature_toggles', async () => {
  const { cliente } = montar({ tablas: { admin_feature_toggles: [{ section_key: 'reservas', label: 'Reservas', enabled: false, updated_at: null }] } });
  const leido = await pedir('control', { nombre: 'Casa Tomás', prefijo: 'CASATOMAS' });
  assert.equal(leido.estado, 200, JSON.stringify(leido.datos));
  assert.equal(leido.datos.control.catalogo.id, 'casatomas');
  assert.equal(leido.datos.control.modulos.find((m) => m.clave === 'reservas').interruptores[0].activo, false);
  const cambio = await pedir('modulo', { nombre: 'Casa Tomás', prefijo: 'CASATOMAS', clave: 'reservas', activo: true });
  assert.equal(cambio.estado, 200, JSON.stringify(cambio.datos));
  const post = cliente.llamadas.find((l) => l.metodo === 'POST' && l.ruta.startsWith('/rest/v1/admin_feature_toggles'));
  assert.equal(post.ruta, '/rest/v1/admin_feature_toggles?on_conflict=section_key');
  assert.equal(post.cabeceras.apikey, CLAVE);
  assert.deepEqual(post.cuerpo.map((f) => [f.section_key, f.enabled]), [['reservas', true]]);
  const fijo = await pedir('modulo', { nombre: 'Casa Tomás', prefijo: 'CASATOMAS', clave: 'dashboard', activo: false });
  assert.equal(fijo.estado, 400);
});

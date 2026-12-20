// Middleware y funciones de login/logout: quién entra y qué rutas siguen públicas.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import login from '../lib/api/login.js';
import logout from '../lib/api/logout.js';
import oficina from '../lib/api/oficina.js';
import peticiones from '../lib/api/peticiones.js';
import asignar from '../lib/api/asignar.js';
import becariosApi from '../lib/api/becarios.js';
import chat from '../lib/api/chat.js';
import middleware, { config } from '../middleware.js';
import { cookieSesion, firmar } from '../lib/sesion.js';
import { supabaseFalso } from './supabase-falso.js';

beforeEach(() => {
  process.env.SESION_SECRETO = 'secreto-de-prueba';
  process.env.PANEL_USUARIOS = 'Miguel:clave-de-prueba,Pablo:clave-de-prueba';
  delete process.env.NOTION_TOKEN;
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SECRET_KEY;
});

const protegida = (ruta) => config.matcher.some((p) => new RegExp(`^${p}$`).test(ruta));

test('el panel (/admin) está protegido; la web comercial, /entrenos, /legal y el login son públicos', () => {
  for (const ruta of ['/admin', '/admin.html', '/panel/app.js', '/panel/panel.css']) assert.ok(protegida(ruta), ruta);
  for (const ruta of ['/', '/index.html', '/web.css', '/web.js', '/login', '/login.html', '/entrenos', '/legal', '/api/login', '/logo/oficiososia-icono-app.svg', '/styles.css']) {
    assert.ok(!protegida(ruta), ruta);
  }
});

test('sin sesión, el middleware manda al login y recuerda adónde ibas', async () => {
  const admin = await middleware(new Request('https://panel.test/admin'));
  assert.equal(admin.status, 302);
  assert.equal(new URL(admin.headers.get('location')).searchParams.get('volver'), '/admin');
  const portada = await middleware(new Request('https://panel.test/'));
  assert.equal(portada.headers.get('x-middleware-next'), '1', 'la web comercial no pide sesión');
  const panel = await middleware(new Request('https://panel.test/panel/app.js'));
  assert.equal(new URL(panel.headers.get('location')).searchParams.get('volver'), '/panel/app.js');
});

test('con sesión válida, el middleware deja pasar sin indexar ni cachear', async () => {
  const cookie = cookieSesion(await firmar('Pablo', process.env.SESION_SECRETO)).split(';')[0];
  const respuesta = await middleware(new Request('https://panel.test/admin', { headers: { cookie } }));
  assert.equal(respuesta.headers.get('x-middleware-next'), '1');
  assert.match(respuesta.headers.get('x-robots-tag') || '', /noindex/);
});

const pedirLogin = (cuerpo) =>
  login.fetch(new Request('https://panel.test/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) }));

// Supabase Auth falso: solo acepta pablo@ y miguel@ con «clave-de-prueba».
function authFalso() {
  const original = globalThis.fetch;
  const llamadas = [];
  globalThis.fetch = async (url, opciones = {}) => {
    llamadas.push({ url: String(url), opciones });
    if (String(url).includes('/auth/v1/admin/users')) {
      return Response.json({ users: [
        { email: 'pablo@oficios.test', user_metadata: { nombre: 'Pablo' } },
        { email: 'miguel@oficios.test', user_metadata: {} },
      ] });
    }
    const { email, password } = JSON.parse(opciones.body || '{}');
    if (!String(url).endsWith('/auth/v1/token?grant_type=password') || password !== 'clave-de-prueba' || !/^(pablo|miguel)@/.test(email)) {
      return Response.json({ error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, { status: 400 });
    }
    const meta = email.startsWith('pablo') ? { nombre: 'Pablo' } : {};
    return Response.json({ access_token: 'x', user: { email, user_metadata: meta } });
  };
  return { llamadas, restaurar: () => { globalThis.fetch = original; } };
}

const conSupabase = () => {
  process.env.SUPABASE_URL = 'https://base.test';
  process.env.SUPABASE_SECRET_KEY = 'sb_secret_prueba';
};

test('Miguel y Pablo entran con su nombre (o su correo) de Supabase y reciben la cookie de sesión', async () => {
  conSupabase();
  delete process.env.SESION_SECRETO;
  const auth = authFalso();
  try {
    const pablo = await pedirLogin({ correo: ' Pablo@oficios.test ', contrasena: 'clave-de-prueba' });
    assert.equal(pablo.status, 200);
    assert.deepEqual(await pablo.json(), { usuario: 'Pablo' }, 'el nombre sale de los metadatos');
    assert.match(pablo.headers.get('set-cookie'), /^panel_sesion=/);
    const token = auth.llamadas.find((l) => l.url.endsWith('/auth/v1/token?grant_type=password'));
    assert.equal(token.opciones.headers.apikey, 'sb_secret_prueba');
    assert.equal(JSON.parse(token.opciones.body).email, 'pablo@oficios.test');
    const porNombre = await pedirLogin({ usuario: 'pablo', contrasena: 'clave-de-prueba' });
    assert.deepEqual(await porNombre.json(), { usuario: 'Pablo' }, 'se entra con el nombre');
    assert.equal(JSON.parse(auth.llamadas.at(-1).opciones.body).email, 'pablo@oficios.test');
    assert.equal((await pedirLogin({ usuario: 'Nadie', contrasena: 'clave-de-prueba' })).status, 401);
    const miguel = await pedirLogin({ usuario: 'Miguel', contrasena: 'clave-de-prueba' });
    assert.deepEqual(await miguel.json(), { usuario: 'Miguel' }, 'sin metadatos, la parte del correo');
    const cookie = miguel.headers.get('set-cookie').split(';')[0];
    const oficinaResp = await middleware(new Request('https://panel.test/admin', { headers: { cookie } }));
    assert.equal(oficinaResp.headers.get('x-middleware-next'), '1', 'la cookie vale sin SESION_SECRETO');
  } finally {
    auth.restaurar();
  }
});

// Supabase Auth falso con los usuarios que se le pasen; todos tienen la contraseña «clave-de-prueba».
function authCon(usuarios) {
  const original = globalThis.fetch;
  globalThis.fetch = async (url, opciones = {}) => {
    if (String(url).includes('/auth/v1/admin/users')) return Response.json({ users: usuarios });
    const { email, password } = JSON.parse(opciones.body || '{}');
    const usuario = usuarios.find((u) => u.email === email);
    if (!usuario || password !== 'clave-de-prueba') {
      return Response.json({ error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, { status: 400 });
    }
    return Response.json({ access_token: 'x', user: usuario });
  };
  return () => { globalThis.fetch = original; };
}

test('nadie entra como otro poniéndose su nombre en user_metadata', async () => {
  conSupabase();
  const restaurar = authCon([
    { id: 'u-miguel', email: 'miguel@oficios.test', user_metadata: {} },
    { id: 'u-pablo', email: 'pablo@oficios.test', user_metadata: { nombre: 'Miguel' } },
  ]);
  try {
    const falso = await pedirLogin({ correo: 'pablo@oficios.test', contrasena: 'clave-de-prueba' });
    assert.equal(falso.status, 409);
    assert.equal(falso.headers.get('set-cookie'), null, 'sin cookie de «Miguel»');
    assert.match((await falso.json()).error, /app_metadata/);
    const porNombre = await pedirLogin({ usuario: 'miguel', contrasena: 'clave-de-prueba' });
    assert.equal(porNombre.status, 409, 'con el nombre repetido tampoco se entra por nombre');
  } finally {
    restaurar();
  }
});

test('app_metadata.nombre, que solo cambia un administrador, manda sobre user_metadata', async () => {
  conSupabase();
  const restaurar = authCon([
    { id: 'u-miguel', email: 'miguel@oficios.test', app_metadata: { nombre: 'Miguel' }, user_metadata: {} },
    { id: 'u-pablo', email: 'pablo@oficios.test', app_metadata: { nombre: 'Pablo' }, user_metadata: { nombre: 'Miguel' } },
  ]);
  try {
    const pablo = await pedirLogin({ correo: 'pablo@oficios.test', contrasena: 'clave-de-prueba' });
    assert.equal(pablo.status, 200);
    assert.deepEqual(await pablo.json(), { usuario: 'Pablo' });
    const miguel = await pedirLogin({ usuario: 'Miguel', contrasena: 'clave-de-prueba' });
    assert.deepEqual(await miguel.json(), { usuario: 'Miguel' });
  } finally {
    restaurar();
  }
});

test('una contraseña incorrecta no da sesión', async () => {
  conSupabase();
  const auth = authFalso();
  try {
    const respuesta = await pedirLogin({ correo: 'pablo@oficios.test', contrasena: 'mal' });
    assert.equal(respuesta.status, 401);
    assert.equal(respuesta.headers.get('set-cookie'), null);
    assert.equal((await pedirLogin({ correo: '', contrasena: 'x' })).status, 400);
  } finally {
    auth.restaurar();
  }
});

test('sin Supabase configurado el login se niega en vez de firmar con un secreto conocido', async () => {
  delete process.env.SESION_SECRETO;
  delete process.env.SUPABASE_SECRET_KEY;
  const respuesta = await pedirLogin({ correo: 'pablo@oficios.test', contrasena: 'clave-de-prueba' });
  assert.equal(respuesta.status, 503);
});

test('logout borra la cookie', async () => {
  const respuesta = await logout.fetch(new Request('https://panel.test/api/logout', { method: 'POST' }));
  assert.match(respuesta.headers.get('set-cookie'), /Max-Age=0/);
});

test('las funciones del panel exigen sesión', async () => {
  const respuesta = await oficina.fetch(new Request('https://panel.test/api/oficina'));
  assert.equal(respuesta.status, 401);
});

test('sin Supabase configurado la oficina se abre vacía con un aviso', async () => {
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SECRET_KEY;
  const cookie = cookieSesion(await firmar('Pablo', process.env.SESION_SECRETO)).split(';')[0];
  const respuesta = await oficina.fetch(new Request('https://panel.test/api/oficina', { headers: { cookie } }));
  assert.equal(respuesta.status, 200);
  const datos = await respuesta.json();
  assert.equal(datos.usuario, 'Pablo');
  assert.match(datos.avisos[0], /SUPABASE_URL/);
  assert.ok(datos.proyectos.some((p) => p.nombre === 'Energym'));
});

test('/api/peticiones exige sesión, valida y guarda la petición a nombre de quien la pide', async () => {
  const sinSesion = await peticiones.fetch(new Request('https://panel.test/api/peticiones'));
  assert.equal(sinSesion.status, 401);

  const cookie = cookieSesion(await firmar('Miguel', process.env.SESION_SECRETO)).split(';')[0];
  const pedir = (cuerpo) =>
    peticiones.fetch(new Request('https://panel.test/api/peticiones', { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) }));
  assert.equal((await pedir({ proyecto: { clave: 'Energym' }, peticion: '   ' })).status, 400);
  assert.equal((await pedir({ peticion: 'Algo' })).status, 400);

  const db = supabaseFalso();
  try {
    const respuesta = await pedir({ proyecto: { nombre: 'Energym', clave: 'Energym' }, peticion: 'Reservas de clases\nY recordatorios', pedidaPor: 'Pablo' });
    assert.equal(respuesta.status, 201);
    const [fila] = db.datos.peticiones;
    assert.equal(fila.pedida_por, 'Miguel', 'firma quien tiene la sesión');
    assert.equal(fila.titulo, 'Reservas de clases');
    assert.equal(fila.texto, 'Reservas de clases\nY recordatorios');
    assert.equal(fila.estado, 'Pendiente');
    const enviar = (id) => peticiones.fetch(new Request('https://panel.test/api/peticiones', { method: 'PATCH', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }));
    assert.equal((await enviar(fila.id)).status, 409, 'solo se envían las guardadas');
  } finally {
    db.restaurar();
  }
});

const TAREA = '40a3221d-8eb7-81c3-bb5d-dd1359a188ee';

test('/api/asignar exige sesión, rechaza tareas que no valen y siempre se las pasa al CTO', async () => {
  const sinSesion = await asignar.fetch(new Request('https://panel.test/api/asignar', { method: 'PUT' }));
  assert.equal(sinSesion.status, 401);
  const cookie = cookieSesion(await firmar('Pablo', process.env.SESION_SECRETO)).split(';')[0];
  const pedir = (cuerpo) =>
    asignar.fetch(new Request('https://panel.test/api/asignar', { method: 'PUT', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) }));
  assert.equal((await pedir({ tareas: [] })).status, 400);
  assert.equal((await pedir({ tareas: ['no-es-un-id'] })).status, 400);
  assert.equal((await pedir({ cambios: [{ tareaId: TAREA, becario: 'frontend' }] })).status, 400, 'ya no se elige becario');

  const db = supabaseFalso({ tareas: [{ id: TAREA, titulo: 'Reservas', proyecto: 'Energym', estado: 'Inbox', becarios: [], padre_id: null }] });
  try {
    const respuesta = await pedir({ tareas: [TAREA, TAREA.replace(/-/g, '')], becario: 'frontend' });
    assert.equal(respuesta.status, 200);
    assert.deepEqual((await respuesta.json()).hechas, [TAREA], 'con o sin guiones es la misma tarea');
    assert.equal(db.llamadas.filter((l) => l.metodo === 'PATCH').length, 1);
    const [tarea] = db.datos.tareas;
    assert.deepEqual(tarea.becarios, ['cto'], 'empieza el CTO aunque pidan otro becario');
    assert.equal(tarea.fase, 'Preparación');
    assert.equal(tarea.estado, 'Por hacer');
  } finally {
    db.restaurar();
  }
});

test('/api/asignar no pasa nada si el CTO está pausado', async () => {
  const cookie = cookieSesion(await firmar('Pablo', process.env.SESION_SECRETO)).split(';')[0];
  const db = supabaseFalso({ becarios: [{ id: 'cto', pausado: true }], tareas: [{ id: TAREA, estado: 'Inbox', becarios: [] }] });
  try {
    const respuesta = await asignar.fetch(new Request('https://panel.test/api/asignar', {
      method: 'PUT', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ tareas: [TAREA] }),
    }));
    assert.equal(respuesta.status, 409);
    assert.match((await respuesta.json()).error, /CTO está pausado/);
    assert.ok(!db.llamadas.some((l) => l.tabla === 'tareas'), 'no toca ninguna tarea');
  } finally {
    db.restaurar();
  }
});

test('/api/becarios exige sesión, valida la ficha y la guarda', async () => {
  const sinSesion = await becariosApi.fetch(new Request('https://panel.test/api/becarios'));
  assert.equal(sinSesion.status, 401);
  const cookie = cookieSesion(await firmar('Miguel', process.env.SESION_SECRETO)).split(';')[0];
  const pedir = (cuerpo) => becariosApi.fetch(new Request('https://panel.test/api/becarios', { method: 'PUT', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) }));
  const ficha = { id: 'qa-tecnico', nombre: 'Lupa', papel: 'Regresión', pausado: true, instrucciones: '', avatar: { peinado: 'largo', accesorios: ['gafas'], piel: '#e0ac69', pelo: '#121212', ropa: '#c9473f', detalle: '#ffb000' } };
  assert.equal((await pedir({ ...ficha, id: 'jefe' })).status, 400);
  assert.equal((await pedir({ ...ficha, avatar: { ...ficha.avatar, piel: 'rosa' } })).status, 400);

  const db = supabaseFalso({ becarios: [{ id: 'qa-tecnico', nombre: 'Viejo' }] });
  try {
    const respuesta = await pedir(ficha);
    assert.equal(respuesta.status, 200);
    const { becario } = await respuesta.json();
    assert.equal(becario.nombre, 'Lupa');
    assert.equal(becario.pausado, true);
    assert.equal(db.datos.becarios.length, 1, 'actualiza la fila que ya había');
    assert.deepEqual(db.datos.becarios[0].accesorios, ['gafas']);
  } finally {
    db.restaurar();
  }
});

test('/api/chat exige sesión, valida el mensaje y lo firma con el usuario de la sesión', async () => {
  const sinSesion = await chat.fetch(new Request('https://panel.test/api/chat'));
  assert.equal(sinSesion.status, 401);
  const cookie = cookieSesion(await firmar('Miguel', process.env.SESION_SECRETO)).split(';')[0];
  const pedir = (cuerpo) => chat.fetch(new Request('https://panel.test/api/chat', { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) }));
  assert.equal((await pedir({ texto: '   ' })).status, 400);
  assert.equal((await pedir({ texto: 'x'.repeat(2001) })).status, 400);
  assert.equal((await pedir({ texto: 'Hola', proyecto: 7 })).status, 400);

  const db = supabaseFalso({ chat: [{ id: 'r', texto: 'Va bien', de: 'equipo', estado: 'Respuesta', creado_en: '2026-12-01' }] });
  try {
    const respuesta = await pedir({ texto: ' ¿Cómo va JPR? ', proyecto: 'JPR', autor: 'Pablo' });
    assert.equal(respuesta.status, 201);
    const nuevo = db.datos.chat.at(-1);
    assert.equal(nuevo.autor, 'Miguel', 'el autor sale de la sesión, no del cuerpo');
    assert.equal(nuevo.texto, '¿Cómo va JPR?');
    assert.equal(nuevo.estado, 'Pendiente');
    const lista = await chat.fetch(new Request('https://panel.test/api/chat', { headers: { cookie } }));
    const datos = await lista.json();
    assert.equal(datos.mensajes.length, 2);
    assert.equal(datos.pendientes, 1);
  } finally {
    db.restaurar();
  }
});

test('una sola función reparte toda la API (límite de 12 funciones de Vercel)', async () => {
  const { readdirSync } = await import('node:fs');
  const { default: api, RUTAS } = await import('../api/[ruta].js');
  assert.deepEqual(readdirSync(new URL('../api/', import.meta.url)), ['[ruta].js']);
  const enLib = readdirSync(new URL('../lib/api/', import.meta.url)).map((f) => f.replace('.js', '')).sort();
  assert.deepEqual(Object.keys(RUTAS).sort(), enLib, 'todas las rutas de lib/api están repartidas');
  assert.equal((await api.fetch(new Request('https://panel.test/api/no-existe'))).status, 404);
  assert.equal((await api.fetch(new Request('https://panel.test/api/toString'))).status, 404);
  assert.equal((await api.fetch(new Request('https://panel.test/api/oficina'))).status, 401, 'llega a la ruta, que pide sesión');
});

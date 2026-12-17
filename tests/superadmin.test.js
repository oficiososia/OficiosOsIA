// Superadmin de clientes: el .env se lee en el navegador y las credenciales llegan en cada
// petición. Se comprueba el lector del .env, la validación (los tokens solo van a las APIs de
// Supabase, GitHub y Vercel) y cada acción contra esas APIs simuladas con fetch.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import superadminApi from '../lib/api/superadmin.js';
import { cookieSesion, firmar } from '../lib/sesion.js';
import { validarCredenciales } from '../lib/superadmin.js';
import { leerEnv } from '../site/panel/env.js';

const fetchOriginal = globalThis.fetch;
const CRED = {
  SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co',
  SUPABASE_ACCESS_TOKEN: `sbp_${'f'.repeat(40)}`, // se monta aquí para que no parezca un token real
  GITHUB_REPO: 'pablocandela15-droid/admin-cristaleriabv',
  GITHUB_TOKEN: `github_pat_${'X'.repeat(30)}`,
  VERCEL_PROJECT: 'admin-cristaleriabv',
  VERCEL_TEAM: 'team_abc123',
  VERCEL_TOKEN: 'vercelTokenDePruebas1234',
};

beforeEach(() => {
  process.env.SESION_SECRETO = 'secreto-de-prueba';
  process.env.PANEL_USUARIOS = 'Pablo:clave-de-prueba';
});
afterEach(() => { globalThis.fetch = fetchOriginal; });

// Las tres APIs, con lo justo. Guarda cada llamada para comprobar host, token y cuerpo.
function apisFalsas() {
  const llamadas = [];
  const envs = [{ id: 'env1', key: 'RESEND_API_KEY', target: ['production'], type: 'encrypted', value: 'SECRETO-NO-SALE', updatedAt: 1765000000000 }];
  globalThis.fetch = async (url, opciones = {}) => {
    const u = new URL(url);
    const metodo = opciones.method || 'GET';
    const cuerpo = opciones.body ? JSON.parse(opciones.body) : null;
    llamadas.push({ host: u.host, ruta: u.pathname + u.search, metodo, cuerpo, auth: opciones.headers.Authorization });
    const r = (datos, status = 200) => Response.json(datos, { status });
    if (u.host === 'api.supabase.com') {
      if (opciones.headers.Authorization !== `Bearer ${CRED.SUPABASE_ACCESS_TOKEN}`) return r({ message: 'Unauthorized' }, 401);
      if (u.pathname === '/v1/projects/abcdefghijklmnopqrst') return r({ name: 'cristaleria', region: 'eu-west-3', status: 'ACTIVE_HEALTHY' });
      if (u.pathname === '/v1/projects/abcdefghijklmnopqrst/database/query') return r([{ total: 3 }]);
    }
    if (u.host === 'api.github.com') {
      const base = `/repos/${CRED.GITHUB_REPO}`;
      if (u.pathname === base) return r({ default_branch: 'main', private: true });
      if (u.pathname === `${base}/pulls`) return r([{ number: 7, title: 'Arreglo', user: { login: 'pablo' }, html_url: 'https://github.com/x/y/pull/7', draft: false }]);
      if (u.pathname === `${base}/commits/main`) return r({ sha: 'abcdef1234567', commit: { message: 'Último\n\ncuerpo', author: { date: '2026-12-16T10:00:00Z' } }, html_url: 'https://github.com/x/y/commit/abc' });
      if (u.pathname === `${base}/pulls/7/merge`) return r({ merged: true, sha: '1234567890' });
    }
    if (u.host === 'api.vercel.com') {
      assert.equal(u.searchParams.get('teamId'), 'team_abc123');
      if (u.pathname === '/v9/projects/admin-cristaleriabv') return r({ id: 'prj_1', name: 'admin-cristaleriabv' });
      if (u.pathname === '/v6/deployments') return r({ deployments: [{ uid: 'dpl_1', url: 'x.vercel.app', state: 'READY', created: 1765000000000 }] });
      if (u.pathname === '/v10/projects/admin-cristaleriabv/env' && metodo === 'GET') return r({ envs });
      if (u.pathname === '/v10/projects/admin-cristaleriabv/env' && metodo === 'POST') return r({ created: cuerpo });
      if (u.pathname === '/v9/projects/admin-cristaleriabv/env/env1') return r({});
      if (u.pathname === '/v13/deployments') return r({ id: 'dpl_2', url: 'y.vercel.app', readyState: 'QUEUED' });
    }
    return r({ message: 'no simulado' }, 404);
  };
  return llamadas;
}

const cookie = async () => cookieSesion(await firmar('Pablo', process.env.SESION_SECRETO)).split(';')[0];
async function pedir(cuerpo) {
  const r = await superadminApi.fetch(new Request('https://panel.test/api/superadmin', {
    method: 'POST', headers: { cookie: await cookie(), 'content-type': 'application/json' }, body: JSON.stringify(cuerpo),
  }));
  return { status: r.status, datos: await r.json() };
}

test('el .env se agrupa por cliente con su prefijo', () => {
  const { clientes, ignoradas } = leerEnv([
    '# comentario',
    'CRISTALERIABV__NOMBRE="Cristalería BV"',
    'export CRISTALERIABV__GITHUB_TOKEN=ghp_abc # nota',
    "CRISTALERIABV__STRIPE_SECRET_KEY='sk_live#1'",
    'CASATOMAS__VERCEL_TOKEN=tok',
    'CASATOMAS__WEB=https://casatomas.es',
    'CASATOMAS__OFICINA="Casa Tomás"',
    'CASATOMAS__SUPABASE_SECRET_KEY=sb_secret_x',
    'SUELTA=1',
    '',
  ].join('\n'));
  assert.deepEqual(ignoradas, ['SUELTA']);
  assert.equal(clientes.length, 2);
  assert.deepEqual(clientes[0], { prefijo: 'CRISTALERIABV', nombre: 'Cristalería BV', credenciales: { GITHUB_TOKEN: 'ghp_abc' }, variables: { STRIPE_SECRET_KEY: 'sk_live#1' }, datos: {} });
  assert.equal(clientes[1].nombre, 'CASATOMAS');
  assert.deepEqual(clientes[1].datos, { web: 'https://casatomas.es', oficina: 'Casa Tomás' }, 'web, admin y oficina no son credenciales');
  assert.deepEqual(clientes[1].variables, {}, 'la clave secreta no sale como variable de Vercel');
  assert.equal(clientes[1].credenciales.SUPABASE_SECRET_KEY, 'sb_secret_x');
});

test('las credenciales solo apuntan a Supabase, GitHub y Vercel', () => {
  assert.throws(() => validarCredenciales({ SUPABASE_URL: 'https://evil.com/x.supabase.co' }), /SUPABASE_URL/);
  assert.throws(() => validarCredenciales({ GITHUB_REPO: '../../orgs/x' }), /GITHUB_REPO/);
  assert.throws(() => validarCredenciales({ VERCEL_PROJECT: 'a/b?c' }), /VERCEL_PROJECT/);
  assert.throws(() => validarCredenciales({ SUPABASE_ACCESS_TOKEN: 'eyJ.anon.key' }), /sbp_/);
  assert.throws(() => validarCredenciales(null), /carga tu .env/);
  assert.throws(() => validarCredenciales({ VERCEL_TEAM: 'prj_kKpoblv2W7' }), /Team ID/);
  const { cliente } = validarCredenciales({ ...CRED, GITHUB_REPO: 'https://github.com/a/b.git' });
  assert.equal(cliente.github_repo, 'a/b');
});

test('estado: salud de Supabase, repo con PRs y último despliegue', async () => {
  const llamadas = apisFalsas();
  const { status, datos } = await pedir({ accion: 'estado', credenciales: CRED });
  assert.equal(status, 200);
  assert.equal(datos.supabase.estado, 'ACTIVE_HEALTHY');
  assert.equal(datos.github.prsAbiertos, 1);
  assert.equal(datos.github.ultimoCommit.mensaje, 'Último');
  assert.equal(datos.vercel.despliegue.estado, 'READY');
  assert.ok(llamadas.every((l) => ['api.supabase.com', 'api.github.com', 'api.vercel.com'].includes(l.host)));
  assert.ok(!JSON.stringify(datos).includes(CRED.GITHUB_TOKEN), 'los tokens no vuelven');
});

test('estado sin datos: cada servicio dice lo que falta y no se llama a nada', async () => {
  const llamadas = apisFalsas();
  const { datos } = await pedir({ accion: 'estado', credenciales: { GITHUB_REPO: CRED.GITHUB_REPO } });
  assert.equal(datos.supabase.sinConfig, true);
  assert.match(datos.github.error, /GITHUB_TOKEN/);
  assert.match(datos.vercel.error, /VERCEL_PROJECT/);
  assert.equal(llamadas.length, 0);
});

test('un token que no vale sale como error del servicio, no del panel', async () => {
  apisFalsas();
  const { datos } = await pedir({ accion: 'estado', credenciales: { ...CRED, SUPABASE_ACCESS_TOKEN: 'sbp_otrotokenquenovale000000000' } });
  assert.equal(datos.supabase.ok, false);
  assert.match(datos.supabase.error, /no vale/);
  assert.equal(datos.github.ok, true);
});

test('variables de Vercel: se listan sin valores, se guardan cifradas y se quitan', async () => {
  const llamadas = apisFalsas();
  const lista = await pedir({ accion: 'variables', credenciales: CRED });
  assert.deepEqual(lista.datos.variables.map((v) => v.nombre), ['RESEND_API_KEY']);
  assert.ok(!JSON.stringify(lista.datos).includes('SECRETO-NO-SALE'));
  const guardada = await pedir({ accion: 'guardarVariable', credenciales: CRED, nombre: 'STRIPE_KEY', valor: 'sk_1', entornos: ['production', 'hackeo'] });
  assert.equal(guardada.status, 200);
  const post = llamadas.find((l) => l.metodo === 'POST');
  assert.deepEqual(post.cuerpo, { key: 'STRIPE_KEY', value: 'sk_1', type: 'encrypted', target: ['production'] });
  assert.match(post.ruta, /upsert=true/);
  assert.equal((await pedir({ accion: 'borrarVariable', credenciales: CRED, variableId: 'env1' })).status, 200);
  assert.equal((await pedir({ accion: 'borrarVariable', credenciales: CRED, variableId: '../x' })).status, 400);
});

test('redesplegar, SQL y fusionar', async () => {
  const llamadas = apisFalsas();
  const re = await pedir({ accion: 'redesplegar', credenciales: CRED });
  assert.equal(re.datos.despliegue.id, 'dpl_2');
  assert.deepEqual(llamadas.find((l) => l.ruta.startsWith('/v13/deployments')).cuerpo, { name: 'admin-cristaleriabv', deploymentId: 'dpl_1', target: 'production' });
  const sql = await pedir({ accion: 'sql', credenciales: CRED, sql: 'select 3 as total' });
  assert.deepEqual(sql.datos, { filas: [{ total: 3 }], total: 1 });
  const pr = await pedir({ accion: 'fusionar', credenciales: CRED, numero: 7 });
  assert.deepEqual(pr.datos, { fusionado: true, sha: '1234567', mensaje: '' });
  assert.equal(llamadas.find((l) => l.ruta.endsWith('/merge')).cuerpo.merge_method, 'squash');
});

test('acciones sin lo necesario o desconocidas', async () => {
  apisFalsas();
  const sinToken = await pedir({ accion: 'sql', credenciales: { SUPABASE_URL: CRED.SUPABASE_URL }, sql: 'select 1' });
  assert.equal(sinToken.status, 409);
  assert.match(sinToken.datos.error, /SUPABASE_ACCESS_TOKEN/);
  assert.equal((await pedir({ accion: 'toString', credenciales: CRED })).status, 400);
  assert.equal((await pedir({ accion: 'fusionar', credenciales: CRED, numero: 'x' })).status, 400);
});

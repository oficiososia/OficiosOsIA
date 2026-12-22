// Clientes → Redes sociales y Facturas: todo va por la API de gestión de Supabase con el token sbp_
// del .env. Se comprueba qué se lee (sin tokens ni valores de secretos), qué se sube y cómo se dejan
// listas las tareas programadas, con la API simulada con fetch.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import superadminApi from '../lib/api/superadmin.js';
import { arreglarTareas, estadoModulos, lanzar, subirSecretos } from '../lib/modulos-cliente.js';
import { cookieSesion, firmar } from '../lib/sesion.js';

const fetchOriginal = globalThis.fetch;
const REF = 'abcdefghijklmnopqrst';
const CRED = { SUPABASE_URL: `https://${REF}.supabase.co`, SUPABASE_ACCESS_TOKEN: `sbp_${'f'.repeat(40)}` };

beforeEach(() => {
  process.env.SESION_SECRETO = 'secreto-de-prueba';
  process.env.PANEL_USUARIOS = 'Pablo:clave-de-prueba';
});
afterEach(() => { globalThis.fetch = fetchOriginal; });

// Base de un cliente con RRSS y Facturas. `opciones` cambia lo que tiene.
function supabaseFalso({ rrss = true, facturas = true, vault = ['project_url', 'ocr_trabajos_secret'], secretos = ['META_APP_ID', 'OPENAI_API_KEY', 'OCR_TRABAJOS_SECRET'], disparar = 'llamada' } = {}) {
  const llamadas = [];
  globalThis.fetch = async (url, opciones = {}) => {
    const u = new URL(url);
    const metodo = opciones.method || 'GET';
    const cuerpo = opciones.body ? JSON.parse(opciones.body) : null;
    llamadas.push({ host: u.host, ruta: u.pathname, metodo, cuerpo, auth: opciones.headers.Authorization });
    const r = (datos, status = 200) => Response.json(datos, { status });
    assert.equal(u.host, 'api.supabase.com');
    if (opciones.headers.Authorization !== `Bearer ${CRED.SUPABASE_ACCESS_TOKEN}`) return r({ message: 'Unauthorized' }, 401);
    const base = `/v1/projects/${REF}`;
    if (u.pathname === `${base}/secrets` && metodo === 'GET') return r(secretos.map((name) => ({ name, value: 'HUELLA-QUE-NO-SALE' })));
    if (u.pathname === `${base}/secrets` && metodo === 'POST') return r({}, 201);
    if (u.pathname === `${base}/functions`) {
      return r([{ slug: 'rrss-publicar', status: 'ACTIVE', version: 4, updated_at: 1765000000000 }, { slug: 'ocr-trabajo', status: 'ACTIVE', version: 9, updated_at: 1765000000000 }]);
    }
    if (u.pathname === `${base}/database/query`) {
      const q = cuerpo.query;
      if (q.includes("to_regclass('public.rrss_piezas')")) return r([{ rrss, facturas, cron: true, vault: true }]);
      if (q.includes("'cuenta'")) {
        return r([{ datos: {
          cuenta: { estado: 'conectada', igUsuario: 'cristaleriabv', fbPagina: 'Cristalería BV', permisos: ['a', 'b'] },
          piezas: { publicada: 12, error: 1, borrador: 2 },
          publicadas30: 5,
          proximas: [{ id: 'p1', red: 'instagram', para: '2026-12-20T10:00:00Z', formato: 'foto', titulo: 'Mampara' }],
          errores: [],
          seguidores: { fecha: '2026-12-16', seguidores: 812 },
          iaHoy: 3,
        } }]);
      }
      if (q.includes("'facturas'")) return r([{ datos: { facturas: { total: 40, mes: 6, sinRevisar: 2, conAvisos: 1 }, trabajos30: { completado: 30, fallido: 1 }, coste30: 0.31, enMarcha: 0, parados: 0, duplicados: 1, sinClasificar: 3, fallidos: [] } }]);
      if (q.includes('from cron.job')) return r([{ datos: [{ nombre: 'rrss-programador', cuando: '*/5 * * * *', activa: true, ultimo_estado: 'succeeded' }, { nombre: 'reanudar-trabajos-ocr', cuando: '* * * * *', activa: true, ultimo_estado: 'failed', mensaje: 'boom' }] }]);
      if (q.includes('from vault.secrets')) return r([{ datos: vault }]);
      if (q.includes('rrss_disparar')) return r([{ resultado: disparar }]);
      if (q.includes('reanudar_trabajos_ocr')) return r([{ resultado: '2' }]);
      if (q.includes('vault.create_secret') || q.includes('vault.update_secret')) return r([{ create_secret: 'uuid' }]);
    }
    return r({ message: 'no simulado' }, 404);
  };
  return llamadas;
}

test('estado: lee RRSS y Facturas sin tokens ni valores de secretos', async () => {
  const llamadas = supabaseFalso();
  const e = await estadoModulos(CRED);
  assert.deepEqual(e.modulos, { rrss: true, facturas: true });
  assert.equal(e.rrss.cuenta.igUsuario, 'cristaleriabv');
  assert.equal(e.facturas.facturas.total, 40);
  assert.ok(llamadas.every((l) => l.host === 'api.supabase.com'));
  assert.doesNotMatch(JSON.stringify(e), /HUELLA-QUE-NO-SALE|sbp_/);
  const secreto = (lista, n) => lista.find((s) => s.nombre === n);
  assert.equal(secreto(e.secretos.rrss, 'META_APP_ID').esta, true);
  assert.equal(secreto(e.secretos.rrss, 'META_APP_SECRET').esta, false);
  assert.equal(secreto(e.secretos.comun, 'OCR_TRABAJOS_SECRET').esta, true);
  assert.equal(e.funciones.rrss.find((f) => f.slug === 'rrss-publicar').version, 4);
  assert.equal(e.funciones.rrss.find((f) => f.slug === 'rrss-oauth').esta, false);
  assert.equal(e.tareas.find((t) => t.nombre === 'reanudar-trabajos-ocr').modulo, 'facturas');
  assert.ok(e.faltanTareas.includes('rrss-metricas'));
  assert.deepEqual(e.vault, { projectUrl: true, secreto: true });
});

test('estado: un cliente sin los módulos no hace más consultas', async () => {
  const llamadas = supabaseFalso({ rrss: false, facturas: false });
  const e = await estadoModulos(CRED);
  assert.equal(e.sinModulos, true);
  assert.equal(llamadas.length, 1);
});

test('estado: solo Facturas no lee lo de RRSS', async () => {
  supabaseFalso({ rrss: false });
  const e = await estadoModulos(CRED);
  assert.equal(e.rrss, null);
  assert.deepEqual(e.secretos.rrss, []);
  assert.deepEqual(e.funciones.rrss, []);
  assert.ok(!e.faltanTareas.some((n) => n.startsWith('rrss-')));
});

test('lanzar: solo tareas conocidas; sin Vault avisa', async () => {
  supabaseFalso();
  assert.equal((await lanzar(CRED, { tarea: 'rescatar' })).resultado, '2');
  await assert.rejects(lanzar(CRED, { tarea: 'drop table facturas' }), /no existe/);
  supabaseFalso({ disparar: 'sin_vault' });
  await assert.rejects(lanzar(CRED, { tarea: 'programar' }), /Vault/);
});

test('subir secretos: solo los de RRSS y Facturas, y nunca vacíos', async () => {
  const llamadas = supabaseFalso();
  const r = await subirSecretos(CRED, { valores: { META_APP_ID: '123', META_APP_SECRET: 'abc' } });
  assert.deepEqual(r.subidos, ['META_APP_ID', 'META_APP_SECRET']);
  const post = llamadas.find((l) => l.metodo === 'POST' && l.ruta.endsWith('/secrets'));
  assert.deepEqual(post.cuerpo, [{ name: 'META_APP_ID', value: '123' }, { name: 'META_APP_SECRET', value: 'abc' }]);
  await assert.rejects(subirSecretos(CRED, { valores: { SUPABASE_SERVICE_ROLE_KEY: 'x' } }), /no es un secreto/);
  await assert.rejects(subirSecretos(CRED, { valores: { OCR_TRABAJOS_SECRET: 'x' } }), /no es un secreto/);
  await assert.rejects(subirSecretos(CRED, { valores: { META_APP_ID: '  ' } }), /vacío/);
});

test('arreglar tareas: si todo está, no toca nada', async () => {
  const llamadas = supabaseFalso();
  const r = await arreglarTareas(CRED);
  assert.deepEqual(r.hecho, []);
  assert.ok(!llamadas.some((l) => l.metodo === 'POST' && l.ruta.endsWith('/secrets')));
});

test('arreglar tareas: crea project_url y pone el mismo secreto en el Vault y en las funciones', async () => {
  const llamadas = supabaseFalso({ vault: [], secretos: [] });
  const r = await arreglarTareas(CRED);
  assert.equal(r.hecho.length, 2);
  const consultas = llamadas.filter((l) => l.ruta.endsWith('/database/query')).map((l) => l.cuerpo.query);
  assert.ok(consultas.some((q) => q.includes(`vault.create_secret('https://${REF}.supabase.co', 'project_url')`)));
  const enVault = consultas.find((q) => q.includes('create_secret') && q.includes("'ocr_trabajos_secret')")).match(/create_secret\('([^']+)'/)[1];
  const post = llamadas.find((l) => l.metodo === 'POST' && l.ruta.endsWith('/secrets'));
  assert.deepEqual(post.cuerpo, [{ name: 'OCR_TRABAJOS_SECRET', value: enVault }]);
  assert.ok(enVault.length >= 40);
});

test('arreglar tareas: si el secreto solo está en el Vault, lo cambia en los dos', async () => {
  const llamadas = supabaseFalso({ secretos: [] });
  await arreglarTareas(CRED);
  assert.ok(llamadas.some((l) => l.cuerpo?.query?.includes('vault.update_secret')));
  assert.ok(llamadas.some((l) => l.metodo === 'POST' && l.ruta.endsWith('/secrets')));
});

test('API: /api/superadmin responde a «modulos» con sesión', async () => {
  supabaseFalso();
  const cookie = cookieSesion(await firmar('Pablo', process.env.SESION_SECRETO));
  const peticion = new Request('https://panel.test/api/superadmin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie.split(';')[0] },
    body: JSON.stringify({ accion: 'modulos', credenciales: CRED }),
  });
  const respuesta = await superadminApi.fetch(peticion);
  assert.equal(respuesta.status, 200);
  assert.equal((await respuesta.json()).modulos.rrss, true);
});

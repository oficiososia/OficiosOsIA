// El Swagger (site/openapi.json) tiene que contar exactamente las rutas y los métodos que hay de verdad.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, test } from 'node:test';
import { RUTAS } from '../api/[ruta].js';
import { config } from '../middleware.js';

const spec = JSON.parse(readFileSync(new URL('../site/openapi.json', import.meta.url), 'utf8'));
const METODOS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

beforeEach(() => {
  process.env.SESION_SECRETO = 'secreto-de-prueba';
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SECRET_KEY;
});

test('el Swagger documenta todas las rutas de /api y ninguna que no exista', () => {
  const documentadas = Object.keys(spec.paths).map((p) => p.replace(/^\/api\//, '')).sort();
  assert.deepEqual(documentadas, Object.keys(RUTAS).sort());
});

test('cada ruta responde a los métodos del Swagger y a ningún otro', async () => {
  for (const [nombre, ruta] of Object.entries(RUTAS)) {
    const documentados = Object.keys(spec.paths[`/api/${nombre}`] || {}).map((m) => m.toUpperCase());
    for (const metodo of METODOS) {
      const respuesta = await ruta.fetch(new Request(`https://panel.test/api/${nombre}`, { method: metodo }));
      if (documentados.includes(metodo)) assert.notEqual(respuesta.status, 405, `${metodo} /api/${nombre} está en el Swagger pero la ruta no lo acepta`);
      else assert.equal(respuesta.status, 405, `${metodo} /api/${nombre} lo acepta la ruta pero falta en el Swagger`);
    }
  }
});

test('el Swagger y su especificación piden sesión', () => {
  const protegida = (ruta) => config.matcher.some((p) => new RegExp(`^${p}$`).test(ruta));
  for (const ruta of ['/api-docs', '/api-docs.html', '/openapi.json']) assert.ok(protegida(ruta), ruta);
});

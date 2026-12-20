// Cabeceras de seguridad de vercel.json: la CSP solo deja ejecutar los <script> en línea cuyo
// hash lleva. Si se edita uno de esos scripts sin actualizar su hash, el navegador lo bloquea
// en producción; este test lo avisa antes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';

const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
const cabeceras = Object.fromEntries(vercel.headers.find((h) => h.source === '/(.*)').headers.map((h) => [h.key, h.value]));
const csp = cabeceras['Content-Security-Policy'];
const directiva = (nombre) => csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${nombre} `)) || '';

test('todas las páginas llevan las cabeceras de seguridad', () => {
  for (const clave of ['Content-Security-Policy', 'Strict-Transport-Security', 'X-Content-Type-Options', 'X-Frame-Options', 'Referrer-Policy']) {
    assert.ok(cabeceras[clave], `falta ${clave}`);
  }
  assert.match(directiva('frame-ancestors'), /'none'/);
  assert.match(directiva('object-src'), /'none'/);
  assert.doesNotMatch(directiva('script-src'), /unsafe-inline|unsafe-eval/, 'los scripts en línea van por hash');
});

test('la CSP lleva el hash de cada <script> en línea de site/ y ninguno de más', () => {
  const sitio = new URL('../site/', import.meta.url);
  const esperados = new Set();
  for (const fichero of readdirSync(sitio).filter((f) => f.endsWith('.html'))) {
    const html = readFileSync(new URL(fichero, sitio), 'utf8');
    for (const [, atributos = '', codigo] of html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/g)) {
      if (/\ssrc=|application\/ld\+json/.test(atributos)) continue;
      const hash = `'sha256-${createHash('sha256').update(codigo).digest('base64')}'`;
      assert.ok(directiva('script-src').includes(hash), `${fichero}: su <script> en línea cambió; pon ${hash} en script-src de vercel.json`);
      esperados.add(hash);
    }
  }
  const sobran = directiva('script-src').split(/\s+/).filter((t) => t.startsWith("'sha256-") && !esperados.has(t));
  assert.deepEqual(sobran, [], 'hashes que ya no corresponden a ningún script');
});

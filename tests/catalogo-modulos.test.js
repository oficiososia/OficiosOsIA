import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AREAS, MODULOS } from '../site/panel/catalogo-modulos.js';
import { filtrarModulos, htmlCatalogo } from '../site/panel/modulos.js';

test('el catálogo está completo: ids únicos, área conocida y funcionalidades', () => {
  const areas = new Set(AREAS.map((a) => a.id));
  assert.equal(new Set(MODULOS.map((m) => m.id)).size, MODULOS.length);
  for (const m of MODULOS) {
    assert.ok(areas.has(m.area), `${m.id}: área desconocida`);
    assert.ok(m.nombre && m.descripcion && m.funciones.length, `${m.id}: le falta algo`);
  }
  for (const a of areas) assert.ok(MODULOS.some((m) => m.area === a), `${a}: área vacía`);
});

test('no nombra a ningún cliente', () => {
  assert.doesNotMatch(JSON.stringify(MODULOS), /casa tom[aá]s|touza|cristaler[ií]a|nexo|factuglass|contaglass/i);
});

test('se busca sin tildes, por funcionalidad y por área', () => {
  const ids = (f) => filtrarModulos(MODULOS, f).map((m) => m.id);
  assert.ok(ids({ texto: 'CONTABILIDAD diario' }).includes('contabilidad'));
  assert.deepEqual(ids({ texto: 'strava' }), ['conexiones-deporte']);
  assert.ok(ids({ area: 'web' }).every((id) => MODULOS.find((m) => m.id === id).area === 'web'));
  assert.match(htmlCatalogo(filtrarModulos(MODULOS, { texto: 'zzzz' })), /Ningún módulo/);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cambiosPermitidos, creaCiclo, identificador, limpiarBloques, limpiarEsquema, limpiarHtml, limpiarValores, nuevaPagina, PLANTILLAS } from '../lib/espacio.js';

const ID = '11111111-1111-4111-8111-111111111111';
const BASE = '22222222-2222-4222-8222-222222222222';

test('el texto con formato solo deja negrita, cursiva, subrayado, tachado, código y enlaces seguros', () => {
  assert.equal(limpiarHtml('<b>hola</b> <script>alert(1)</script><img src=x onerror=alert(1)>'), '<b>hola</b> alert(1)');
  assert.equal(limpiarHtml('<a href="javascript:alert(1)">x</a>'), 'x');
  assert.equal(limpiarHtml('<a href="https://ejemplo.com/?a=1&amp;b=2" onclick="x()">web</a>'), '<a href="https://ejemplo.com/?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">web</a>');
  assert.equal(limpiarHtml('<strong>a<em>b</strong>'), '<b>a<i>b</i></b>');
  assert.equal(limpiarHtml('1 < 2 & 3 &gt; 2 "x"'), '1 &lt; 2 &amp; 3 &gt; 2 &quot;x&quot;');
  assert.equal(limpiarHtml('<span style="color:red">rojo</span><br/>'), 'rojo<br>');
  assert.equal(limpiarHtml('<a href="#espacio/abc">interno</a>'), '<a href="#espacio/abc">interno</a>');
});

test('los bloques se limpian según su tipo', () => {
  const [p, t, c, s, h, x] = limpiarBloques([
    { id: 'a', tipo: 'parrafo', texto: '<i>x</i>', extra: 1 },
    { id: 'b', tipo: 'tarea', texto: 'hacer', hecha: true, nivel: 9 },
    { id: 'c', tipo: 'codigo', texto: '<b>if (a < b)</b>', lenguaje: 'js' },
    { id: 'd', tipo: 'subpagina', pagina: ID },
    { id: 'e', tipo: 'separador', texto: 'no' },
    { id: 'f', tipo: 'raro', texto: 'y' },
  ]);
  assert.deepEqual(p, { id: 'a', tipo: 'parrafo', texto: '<i>x</i>' });
  assert.deepEqual(t, { id: 'b', tipo: 'tarea', texto: 'hacer', hecha: true, nivel: 4 });
  assert.equal(c.texto, '&lt;b&gt;if (a &lt; b)&lt;/b&gt;');
  assert.deepEqual(s, { id: 'd', tipo: 'subpagina', pagina: ID });
  assert.deepEqual(h, { id: 'e', tipo: 'separador' });
  assert.equal(x.tipo, 'parrafo');
  assert.throws(() => limpiarBloques([{ tipo: 'subpagina', pagina: 'x' }]), /subpágina/);
  assert.throws(() => limpiarBloques('nada'), /contenido/);
});

test('la plantilla de issues numera con prefijo y trae tablero, «Mis issues» y lista completa', () => {
  const fila = nuevaPagina({ plantilla: 'issues', prefijo: 'osi-2', usuario: 'Pablo' });
  assert.equal(fila.tipo, 'base');
  assert.equal(fila.esquema.prefijo, 'OSI2');
  assert.deepEqual(fila.esquema.vistas.map((v) => [v.nombre, v.tipo]), [['Tablero', 'kanban'], ['Mis issues', 'lista'], ['Todas', 'tabla']]);
  assert.equal(fila.esquema.vistas[0].agrupar, 'estado');
  assert.deepEqual(fila.esquema.vistas[1].filtros, [{ propiedad: 'asignado', operador: 'es', valor: '@yo' }]);
  assert.equal(fila.creada_por, 'Pablo');
  assert.equal(identificador({ numero: 7 }, { esquema: { prefijo: 'OSI' } }), 'OSI-7');
  assert.equal(identificador({ numero: null }, { esquema: { prefijo: 'OSI' } }), null);
});

test('los valores de una fila se comprueban contra el esquema de su base', () => {
  const { esquema } = PLANTILLAS.issues();
  const limpio = limpiarValores({ estado: 'En curso', prioridad: 'Inventada', asignado: 'Pepe', etiquetas: ['Bug', 'Bug', 'Otra'], estimacion: '3', limite: '2026-13-45', pr: 'javascript:x', sobra: 1 }, limpiarEsquema(esquema), ['Pablo', 'Miguel']);
  assert.deepEqual(limpio, { estado: 'En curso', prioridad: null, asignado: null, etiquetas: ['Bug'], estimacion: 3, limite: null, pr: null });
  assert.deepEqual(limpiarValores({ asignado: 'Miguel', limite: '2026-12-31' }, limpiarEsquema(esquema), ['Pablo', 'Miguel']), { asignado: 'Miguel', limite: '2026-12-31' });
});

test('una fila nueva hereda la base como padre y solo guarda valores válidos', () => {
  const base = { id: BASE, esquema: limpiarEsquema(PLANTILLAS.issues().esquema) };
  const fila = nuevaPagina({ base: BASE, titulo: ' Bug en Safari ', valores: { estado: 'Hecho', prioridad: 'x' } }, base, ['Pablo']);
  assert.equal(fila.padre_id, BASE);
  assert.equal(fila.base_id, BASE);
  assert.equal(fila.titulo, 'Bug en Safari');
  assert.equal(fila.esquema, null);
  assert.deepEqual(fila.propiedades, { estado: 'Hecho', prioridad: null });
  assert.throws(() => nuevaPagina({ plantilla: 'no-existe' }), /plantilla/);
  assert.throws(() => nuevaPagina({ padre: 'x' }), /padre/);
});

test('el esquema arregla las vistas: kanban sin agrupación válida y filtros de propiedades que no existen', () => {
  const e = limpiarEsquema({ propiedades: [{ id: 'e', nombre: 'Estado', tipo: 'estado', opciones: [{ nombre: 'A', color: 'fucsia' }, { nombre: 'A' }, { nombre: '' }] }], vistas: [{ id: 'k', tipo: 'kanban', agrupar: 'no', filtros: [{ propiedad: 'no', valor: 1 }, { propiedad: 'e', operador: 'raro', valor: 'A' }] }] });
  assert.deepEqual(e.propiedades[0].opciones, [{ nombre: 'A', color: 'gris' }]);
  assert.equal(e.vistas[0].agrupar, 'e');
  assert.deepEqual(e.vistas[0].filtros, [{ propiedad: 'e', operador: 'es', valor: 'A' }]);
  assert.deepEqual(limpiarEsquema({}).vistas, [{ id: 'tabla', nombre: 'Tabla', tipo: 'tabla' }]);
  assert.throws(() => limpiarEsquema({ propiedades: [{ id: 'a' }, { id: 'a' }] }), /mismo id/);
});

test('al guardar no se puede cambiar el prefijo, sacar una fila de su base ni meter una página en sí misma', () => {
  const base = { id: BASE, tipo: 'base', esquema: { prefijo: 'OSI', propiedades: [], vistas: [] } };
  assert.equal(cambiosPermitidos({ esquema: { prefijo: 'XYZ', propiedades: [] } }, base).esquema.prefijo, 'OSI');
  assert.equal(cambiosPermitidos({ esquema: { prefijo: 'XYZ' } }, { ...base, esquema: {} }).esquema.prefijo, undefined);
  assert.throws(() => cambiosPermitidos({ padre_id: null }, { id: ID, base_id: BASE }), /fila/);
  assert.throws(() => cambiosPermitidos({ padre_id: ID }, { id: ID }), /sí misma/);
  assert.throws(() => cambiosPermitidos({ esquema: {} }, { id: ID, tipo: 'pagina' }), /bases/);
  assert.throws(() => cambiosPermitidos({ otra: 1 }, { id: ID }), /No hay cambios/);
  const fila = { id: ID, base_id: BASE, propiedades: { estado: 'Backlog', prioridad: 'Alta' } };
  const baseFila = { esquema: limpiarEsquema(PLANTILLAS.issues().esquema) };
  assert.deepEqual(cambiosPermitidos({ propiedades: { estado: 'Hecho' } }, fila, { baseFila }).propiedades, { estado: 'Hecho', prioridad: 'Alta' });
});

test('mover una página dentro de una de sus subpáginas es un ciclo', () => {
  const padres = new Map([['b', 'a'], ['c', 'b'], ['d', null]]);
  assert.equal(creaCiclo('a', 'c', padres), true);
  assert.equal(creaCiclo('a', 'a', padres), true);
  assert.equal(creaCiclo('c', 'd', padres), false);
});

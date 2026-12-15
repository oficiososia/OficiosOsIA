// Copia desde Notion: cómo se traduce cada tarea a una fila de la base de datos.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filaTarea } from '../lib/migrar.js';

const ID = '2ad3221d8eb780e98cb3d3e45b98ab27';
const PADRE = '40a3221d-8eb7-81c3-bb5d-dd1359a188ee';
const pagina = (props) => ({ id: ID, created_time: '2025-01-01T00:00:00.000Z', last_edited_time: '2025-01-02T00:00:00.000Z', properties: props });

test('una tarea de Notion conserva su id, sus columnas y su padre', () => {
  const fila = filaTarea(pagina({
    'Título de la tarea': { title: [{ plain_text: 'Reservas' }] },
    'Proyecto relacionado': { rich_text: [{ plain_text: 'Energym' }] },
    Estado: { status: { name: 'En espera' } },
    Fase: { select: { name: 'QA DEMO' } },
    Becario: { multi_select: [{ name: 'qa-funcional' }, { name: 'qa-tecnico' }] },
    Prioridad: { select: { name: 'Alta' } },
    'Total (horas) ': { number: 5 },
    'Fecha límite': { date: { start: '2025-03-01T10:00:00.000+01:00' } },
    Bloqueo: { rich_text: [{ plain_text: 'Falta ' }, { plain_text: 'la clave' }] },
    'Tarea padre': { relation: [{ id: PADRE.replace(/-/g, '') }] },
  }), new Set([PADRE]), new Map([['2ad3221d-8eb7-80e9-8cb3-d3e45b98ab27', 'p1']]));
  assert.equal(fila.id, '2ad3221d-8eb7-80e9-8cb3-d3e45b98ab27');
  assert.equal(fila.estado, 'En espera');
  assert.deepEqual(fila.becarios, ['qa-funcional', 'qa-tecnico']);
  assert.equal(fila.horas, 5);
  assert.equal(fila.fecha_limite, '2025-03-01');
  assert.equal(fila.bloqueo, 'Falta la clave');
  assert.equal(fila.padre_id, PADRE);
  assert.equal(fila.peticion_id, 'p1');
  assert.equal(fila.editada_en, '2025-01-02T00:00:00.000Z', 'no queda como editada hoy');
});

test('los valores que no existen en la base nueva no rompen la copia', () => {
  const fila = filaTarea(pagina({ Estado: { status: { name: 'Archivada' } }, Fase: { select: { name: 'Otra' } }, 'Tarea padre': { relation: [{ id: PADRE }] } }), new Set());
  assert.equal(fila.titulo, 'Sin título');
  assert.equal(fila.estado, 'Inbox');
  assert.equal(fila.fase, null);
  assert.equal(fila.padre_id, null, 'un padre que no se copia no se enlaza');
});

// La ficha de tareas del panel: crear, editar, comentar y subtareas, contra la base simulada.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import tareas from '../lib/api/tareas.js';
import { camposTarea, uuid } from '../lib/datos.js';
import { cookieSesion, firmar } from '../lib/sesion.js';
import { supabaseFalso } from './supabase-falso.js';

const TAREA = '40a3221d-8eb7-81c3-bb5d-dd1359a188ee';
let db;
beforeEach(() => {
  process.env.SESION_SECRETO = 'secreto-de-prueba';
  process.env.PANEL_USUARIOS = 'Miguel:clave,Pablo:clave';
  db = supabaseFalso({ tareas: [{ id: TAREA, numero: 5, titulo: 'Reservas', proyecto: 'Energym', estado: 'Inbox', becarios: [], padre_id: null }], proyectos: [{ id: 'p', nombre: 'Energym', clave: 'Energym' }] });
});
afterEach(() => db.restaurar());

const pedir = async (metodo, ruta, cuerpo, usuario = 'Pablo') => {
  const cookie = cookieSesion(await firmar(usuario, process.env.SESION_SECRETO)).split(';')[0];
  return tareas.fetch(new Request(`https://panel.test${ruta}`, { method: metodo, headers: { cookie, 'Content-Type': 'application/json' }, body: cuerpo ? JSON.stringify(cuerpo) : undefined }));
};

test('uuid acepta ids con y sin guiones y rechaza lo demás', () => {
  assert.equal(uuid(TAREA.replace(/-/g, '').toUpperCase()), TAREA);
  assert.equal(uuid('no'), null);
});

test('camposTarea valida cada campo y solo deja pasar los que llegan', () => {
  assert.deepEqual(camposTarea({ titulo: ' Uno\ndos ', prioridad: 'Alta' }), { titulo: 'Uno dos', prioridad: 'Alta' });
  assert.throws(() => camposTarea({ estado: 'Rara' }), /no es un valor/);
  assert.throws(() => camposTarea({ pr: 'javascript:alert(1)' }), /https/);
  assert.throws(() => camposTarea({ fecha_limite: '2026-13-40' }), /fecha/);
  assert.throws(() => camposTarea({ becarios: ['Con Espacio'] }), /becarios/);
  assert.throws(() => camposTarea({}, { nueva: true }), /título/);
  assert.throws(() => camposTarea({}), /No hay cambios/);
  assert.deepEqual(camposTarea({ estimacion: '', horas: '2.5' }), { estimacion: null, horas: 2.5 });
});

test('/api/tareas exige sesión', async () => {
  assert.equal((await tareas.fetch(new Request(`https://panel.test/api/tareas?id=${TAREA}`))).status, 401);
});

test('crear una tarea la deja en Inbox a nombre de quien la crea; una subtarea hereda el proyecto', async () => {
  let r = await pedir('POST', '/api/tareas', { tarea: { titulo: 'Nueva', proyecto: 'Energym', estado: 'Hecha' } }, 'Miguel');
  assert.equal(r.status, 201);
  const { tarea } = await r.json();
  assert.equal(tarea.creada_por, 'Miguel');
  assert.equal(tarea.estado, 'Hecha', 'si se elige estado, se respeta');
  r = await pedir('POST', '/api/tareas', { tarea: { titulo: 'Hija', padre_id: TAREA.replace(/-/g, '') } });
  const hija = (await r.json()).tarea;
  assert.equal(hija.padre_id, TAREA);
  assert.equal(hija.proyecto, 'Energym');
  assert.equal(hija.estado, 'Inbox');
  assert.equal((await pedir('POST', '/api/tareas', { tarea: { titulo: 'x', padre_id: 'e3b0c442-98fc-1c14-9afb-f4c8996fb924' } })).status, 404);
});

test('editar cambia solo lo que llega y la ficha trae subtareas y comentarios', async () => {
  let r = await pedir('PATCH', '/api/tareas', { id: TAREA, cambios: { prioridad: 'Media', descripcion: '# Hola' } });
  assert.equal(r.status, 200);
  assert.equal(db.datos.tareas[0].prioridad, 'Media');
  assert.equal(db.datos.tareas[0].titulo, 'Reservas');
  assert.equal((await pedir('PATCH', '/api/tareas', { id: TAREA, cambios: { padre_id: TAREA } })).status, 400);
  assert.equal((await pedir('PATCH', '/api/tareas', { id: 'e3b0c442-98fc-1c14-9afb-f4c8996fb924', cambios: { prioridad: 'Alta' } })).status, 404);

  await pedir('POST', '/api/tareas', { tarea: { titulo: 'Hija', padre_id: TAREA } });
  r = await pedir('POST', '/api/tareas', { id: TAREA, comentario: '  Ojo  ' });
  assert.equal(r.status, 201);
  const { comentario } = await r.json();
  assert.equal(comentario.texto, 'Ojo');
  assert.equal((await pedir('POST', '/api/tareas', { id: TAREA, comentario: ' ' })).status, 400);

  r = await pedir('GET', `/api/tareas?id=${TAREA}`);
  const ficha = await r.json();
  assert.equal(ficha.tarea.clave, 'OSI-5');
  assert.deepEqual(ficha.tarea.subtareas.map((s) => s.titulo), ['Hija']);
  assert.equal(ficha.comentarios.length, 1);
  assert.deepEqual(ficha.proyectos, [{ nombre: 'Energym', clave: 'Energym' }]);
  assert.ok(ficha.opciones.estados.includes('En espera'));

  assert.equal((await pedir('DELETE', `/api/tareas?comentario=${comentario.id}`, null, 'Miguel')).status, 403, 'solo los propios');
  assert.equal((await pedir('DELETE', `/api/tareas?comentario=${comentario.id}`)).status, 200);
  assert.equal(db.datos.tarea_comentarios.length, 0);
});

test('/api/proyectos crea y edita proyectos validando repositorio y color', async () => {
  const { default: proyectos } = await import('../lib/api/proyectos.js');
  const cookie = cookieSesion(await firmar('Pablo', process.env.SESION_SECRETO)).split(';')[0];
  const pedir = (metodo, cuerpo) => proyectos.fetch(new Request('https://panel.test/api/proyectos', { method: metodo, headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) }));
  assert.equal((await pedir('POST', { nombre: ' ' })).status, 400);
  assert.equal((await pedir('POST', { nombre: 'X', repo: 'https://gitlab.com/a/b' })).status, 400);
  assert.equal((await pedir('POST', { nombre: 'X', color: 'rojo' })).status, 400);
  let r = await pedir('POST', { nombre: 'Cristalería', repo: 'https://github.com/a/b', color: '#aabbcc', orden: '2' });
  assert.equal(r.status, 201);
  const { proyecto } = await r.json();
  assert.equal(proyecto.clave, 'Cristalería', 'sin clave, la clave es el nombre');
  assert.equal(proyecto.orden, 2);
  r = await pedir('PATCH', { id: proyecto.id, nombre: 'Cristalería Ruiz', clave: 'Cristalería' });
  assert.equal((await r.json()).proyecto.nombre, 'Cristalería Ruiz');
  assert.equal((await pedir('PATCH', { nombre: 'Sin id' })).status, 400);
});

// Datos del panel en Supabase (sql/panel.sql): proyectos, tareas, becarios, peticiones, chat y
// conexiones. Sustituye a las bases de Notion con las mismas funciones que tenía lib/notion.js,
// más las que hacen falta para crear y editar tareas desde el panel.
import { ErrorPeticion } from './http.js';
import { ErrorBase, eq, rest } from './supabase.js';

export { ErrorBase as ErrorDatos };

export const ESTADOS = ['Inbox', 'Por hacer', 'En progreso', 'En espera', 'Hecha'];
export const FASES = ['Preparación', 'Cimientos', 'Desarrollo y unitarias', 'Auditoría', 'Producción', 'Intervención', 'Pruebas', 'Despliegue DEMO', 'QA DEMO', 'PR y revisión', 'Despliegue PROD', 'QA PROD', 'Cerrada'];
export const PRIORIDADES = ['Alta', 'Media', 'Baja'];
export const TIPOS = ['Profunda', 'Rápida', 'Administrativa'];
export const AREAS = ['Producto', 'Negocio', 'Marketing', 'Ventas', 'Administración', 'Personal'];

const UUID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
// Acepta ids con o sin guiones (los de Notion venían sin) y los deja en formato UUID.
export function uuid(valor) {
  const s = String(valor || '').trim();
  if (!UUID.test(s)) return null;
  const h = s.replace(/-/g, '').toLowerCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
const idValido = (valor, que = 'id') => {
  const id = uuid(valor);
  if (!id) throw new ErrorPeticion(`${que} no válido.`);
  return id;
};

export const urlTarea = (id) => `#tareas/${id}`;
export const identificadorTarea = (numero) => (numero ? `OSI-${numero}` : '');

// ── Tareas ──
const CAMPOS_LISTA = 'id,numero,titulo,proyecto,estado,fase,becarios,prioridad,bloqueo,pr,editada_en,padre_id,hijas:tareas!padre_id(count)';

export function aTarea(fila) {
  return {
    id: fila.id,
    numero: fila.numero ?? null,
    clave: identificadorTarea(fila.numero),
    url: urlTarea(fila.id),
    titulo: fila.titulo || 'Sin título',
    proyecto: fila.proyecto || '',
    becarios: fila.becarios || [],
    fase: fila.fase || null,
    estado: fila.estado || null,
    prioridad: fila.prioridad || null,
    bloqueo: fila.bloqueo || '',
    pr: fila.pr || null,
    editada: fila.editada_en || null,
    subtareas: Array.isArray(fila.hijas) ? fila.hijas[0]?.count || 0 : 0,
  };
}

// Solo tareas padre: las subtareas (con padre) no salen ni en la oficina ni en el kanban.
export async function tareasAbiertas() {
  const filas = await rest(`tareas?padre_id=is.null&estado=neq.Hecha&select=${CAMPOS_LISTA}&order=editada_en.desc&limit=2000`);
  return filas.map(aTarea);
}

// Para el kanban: las abiertas y las cerradas en el último mes.
export async function tareasTablero(ahora = new Date()) {
  const hace = new Date(ahora.getTime() - 31 * 864e5).toISOString();
  const filas = await rest(`tareas?padre_id=is.null&or=(estado.neq.Hecha,editada_en.gte.${encodeURIComponent(hace)})&select=${CAMPOS_LISTA}&order=editada_en.desc&limit=3000`);
  return filas.map(aTarea);
}

async function filaTarea(id) {
  const [fila] = await rest(`tareas?id=${eq(idValido(id, 'Tarea'))}&select=*,hijas:tareas!padre_id(count)`);
  if (!fila) throw new ErrorPeticion('Esa tarea no existe.', 404);
  return fila;
}

// Una tarea padre (las subtareas no se asignan ni se lanzan).
export async function leerTarea(id) {
  const fila = await filaTarea(id);
  if (fila.padre_id) throw new ErrorPeticion('Es una subtarea: se asigna su tarea padre.', 400);
  return aTarea(fila);
}

// La tarea entera para su ficha: todos los campos, descripción, subtareas, comentarios y registro.
export async function fichaTarea(id) {
  const fila = await filaTarea(id);
  const [subtareas, comentarios, entregas, padre] = await Promise.all([
    rest(`tareas?padre_id=${eq(fila.id)}&select=id,numero,titulo,estado,becarios,fase&order=creada_en.asc`),
    rest(`tarea_comentarios?tarea_id=${eq(fila.id)}&select=*&order=creado_en.asc&limit=500`),
    rest(`entregas?tarea_id=${eq(fila.id)}&select=*&order=creada_en.desc&limit=200`),
    fila.padre_id ? rest(`tareas?id=${eq(fila.padre_id)}&select=id,numero,titulo`).then((r) => r[0] || null) : null,
  ]);
  const { hijas, ...resto } = fila;
  return { tarea: { ...resto, clave: identificadorTarea(fila.numero), subtareas: subtareas.map((s) => ({ ...s, clave: identificadorTarea(s.numero) })), padre: padre ? { ...padre, clave: identificadorTarea(padre.numero) } : null }, comentarios, entregas };
}

// Lo que se puede escribir en una tarea desde el panel, comprobado.
export function camposTarea(entrada, { nueva = false } = {}) {
  if (!entrada || typeof entrada !== 'object') throw new ErrorPeticion('Faltan los datos de la tarea.');
  const salida = {};
  const texto = (k, max, col = k) => {
    if (!(k in entrada)) return;
    if (entrada[k] != null && typeof entrada[k] !== 'string') throw new ErrorPeticion(`«${k}» no es válido.`);
    salida[col] = String(entrada[k] ?? '').slice(0, max);
  };
  const opcion = (k, lista, col = k) => {
    if (!(k in entrada)) return;
    const v = entrada[k] || null;
    if (v !== null && !lista.includes(v)) throw new ErrorPeticion(`«${v}» no es un valor de ${k}.`);
    salida[col] = v;
  };
  texto('titulo', 300);
  if ('titulo' in salida) salida.titulo = salida.titulo.replace(/[\r\n]+/g, ' ').trim();
  texto('proyecto', 120);
  texto('bloqueo', 2000);
  texto('notas', 5000);
  texto('idea', 2000);
  texto('descripcion', 200000);
  texto('encargado', 60);
  texto('version', 40);
  opcion('estado', ESTADOS);
  opcion('fase', FASES);
  opcion('prioridad', PRIORIDADES);
  opcion('tipo', TIPOS);
  opcion('area', AREAS);
  for (const [k, col] of [['estimacion', 'estimacion'], ['horas', 'horas']]) {
    if (!(k in entrada)) continue;
    const v = entrada[k] === '' || entrada[k] == null ? null : Number(entrada[k]);
    if (v !== null && (!Number.isFinite(v) || v < 0 || v > 10000)) throw new ErrorPeticion(`«${k}» tiene que ser un número de horas.`);
    salida[col] = v;
  }
  if ('fecha_limite' in entrada) {
    const v = entrada.fecha_limite || null;
    if (v !== null && !(/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)))) throw new ErrorPeticion('La fecha límite no es válida.');
    salida.fecha_limite = v;
  }
  if ('pr' in entrada) {
    const v = entrada.pr ? String(entrada.pr).trim() : null;
    if (v && !/^https:\/\/\S+$/i.test(v)) throw new ErrorPeticion('El PR tiene que ser un enlace https.');
    salida.pr = v;
  }
  if ('becarios' in entrada) {
    if (!Array.isArray(entrada.becarios) || entrada.becarios.some((b) => typeof b !== 'string' || !/^[a-z][a-z0-9-]{1,40}$/.test(b))) throw new ErrorPeticion('Los becarios no son válidos.');
    salida.becarios = [...new Set(entrada.becarios)];
  }
  if ('padre_id' in entrada) salida.padre_id = entrada.padre_id ? idValido(entrada.padre_id, 'Tarea padre') : null;
  if (nueva && !salida.titulo) throw new ErrorPeticion('Escribe el título de la tarea.');
  if (!nueva && !Object.keys(salida).length) throw new ErrorPeticion('No hay cambios.');
  return salida;
}

export async function crearTarea(entrada, usuario) {
  const campos = camposTarea(entrada, { nueva: true });
  if (campos.padre_id) {
    const padre = await filaTarea(campos.padre_id);
    // Las subtareas heredan el proyecto de su tarea padre.
    campos.proyecto = campos.proyecto || padre.proyecto;
  }
  const [fila] = await rest('tareas', { method: 'POST', body: { estado: 'Inbox', ...campos, creada_por: usuario }, prefer: 'return=representation' });
  return fila;
}

export async function actualizarTarea(id, entrada) {
  const campos = camposTarea(entrada);
  const tareaId = idValido(id, 'Tarea');
  if (campos.padre_id === tareaId) throw new ErrorPeticion('Una tarea no puede ser su propia tarea padre.');
  // Una tarea que pasa a «Hecha» cierra su fase si estaba en un flujo.
  const [fila] = await rest(`tareas?id=${eq(tareaId)}`, { method: 'PATCH', body: campos, prefer: 'return=representation' });
  if (!fila) throw new ErrorPeticion('Esa tarea no existe.', 404);
  return fila;
}

export async function comentarTarea(id, autor, textoComentario) {
  if (typeof textoComentario !== 'string' || !textoComentario.trim()) throw new ErrorPeticion('Escribe un comentario.');
  if (textoComentario.length > 20000) throw new ErrorPeticion('El comentario es demasiado largo.');
  const [c] = await rest('tarea_comentarios', { method: 'POST', body: { tarea_id: idValido(id, 'Tarea'), autor, texto: textoComentario.trim() }, prefer: 'return=representation' });
  return c;
}

export async function borrarComentarioTarea(id, autor) {
  const borrados = await rest(`tarea_comentarios?id=${eq(idValido(id, 'Comentario'))}&autor=${eq(autor)}`, { method: 'DELETE', prefer: 'return=representation' });
  if (!borrados?.length) throw new ErrorPeticion('Solo puedes borrar tus comentarios.', 403);
}

// Pasa una tarea a un departamento: entra por su `entrada` (ar-lead, cto, qa-lead, sec-lead,
// mk-lead o it-lead) en Preparación y es ella quien decide quién la coge después. Si estaba en
// Inbox, pasa a «Por hacer». Una tarea que ya tiene becario está en un flujo y no se toca.
export async function pasarAlEquipo(tareaId, entrada = 'cto') {
  const fila = await filaTarea(tareaId);
  if (fila.padre_id) throw new ErrorPeticion('Es una subtarea: se asigna su tarea padre.', 400);
  if ((fila.becarios || []).length) throw new ErrorPeticion(`La tarea ya está en el flujo (la tiene ${fila.becarios.join(', ')}).`, 409);
  const cambios = { becarios: [entrada], fase: 'Preparación', ...(fila.estado === 'Inbox' ? { estado: 'Por hacer' } : {}) };
  // Solo si sigue sin becario: así dos personas no la pasan a la vez a dos departamentos.
  const [guardada] = await rest(`tareas?id=${eq(fila.id)}&becarios=eq.%7B%7D`, { method: 'PATCH', body: cambios, prefer: 'return=representation' });
  if (!guardada) throw new ErrorPeticion('Otra persona acaba de pasar esta tarea a un departamento.', 409);
  return aTarea({ ...guardada, hijas: fila.hijas });
}

// Deja constancia en la tarea de que se ha lanzado en la nube y la pasa a «En progreso».
export async function anotarLanzamiento(tareaId, { usuario, sesionUrl, departamento, ahora = new Date() }) {
  const fecha = ahora.toLocaleString('es-ES', { timeZone: 'Europe/Madrid', dateStyle: 'short', timeStyle: 'short' });
  await rest('tarea_comentarios', { method: 'POST', body: { tarea_id: tareaId, autor: usuario, texto: `☁️ Lanzada en la nube por ${usuario} (${departamento}) el ${fecha}. Sesión: ${sesionUrl}` } });
  await rest(`tareas?id=${eq(tareaId)}`, { method: 'PATCH', body: { estado: 'En progreso' } });
}

// ── Proyectos ──
export function aProyecto(fila) {
  return { id: fila.id, url: null, nombre: fila.nombre, clave: fila.clave || fila.nombre, equipo: fila.equipo || [], repo: fila.repo || null, orden: fila.orden ?? null, logo: fila.logo || null, color: fila.color || null };
}

export async function leerProyectos() {
  const filas = await rest('proyectos?select=*&order=orden.asc.nullslast,nombre.asc');
  return filas.map(aProyecto).filter((p) => p.nombre);
}

export async function guardarEquipo(proyectoId, equipo) {
  const filas = await rest(`proyectos?id=${eq(idValido(proyectoId, 'Proyecto'))}`, { method: 'PATCH', body: { equipo }, prefer: 'return=representation' });
  if (!filas.length) throw new ErrorPeticion('Ese proyecto no existe.', 404);
}

// Crear o editar un proyecto (oficina) desde el panel.
export async function guardarProyecto(entrada) {
  const nombre = String(entrada?.nombre || '').trim().slice(0, 120);
  if (!nombre) throw new ErrorPeticion('El proyecto necesita un nombre.');
  const repo = entrada.repo ? String(entrada.repo).trim() : null;
  if (repo && !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?$/i.test(repo)) throw new ErrorPeticion('El repositorio tiene que ser una URL de GitHub (https://github.com/dueño/repo).');
  const color = entrada.color ? String(entrada.color).trim() : null;
  if (color && !/^#[0-9a-f]{6}$/i.test(color)) throw new ErrorPeticion('El color tiene que ser del tipo #ffb000.');
  const logo = entrada.logo ? String(entrada.logo).trim() : null;
  if (logo && !/^(https:\/\/\S+|\/\S+)$/i.test(logo)) throw new ErrorPeticion('El logo tiene que ser un enlace.');
  const orden = entrada.orden === '' || entrada.orden == null ? null : Number.parseInt(entrada.orden, 10);
  const campos = { nombre, clave: String(entrada.clave || '').trim().slice(0, 120) || nombre, repo, color, logo, orden: Number.isFinite(orden) ? orden : null };
  if (entrada.id) {
    const [fila] = await rest(`proyectos?id=${eq(idValido(entrada.id, 'Proyecto'))}`, { method: 'PATCH', body: campos, prefer: 'return=representation' });
    if (!fila) throw new ErrorPeticion('Ese proyecto no existe.', 404);
    return aProyecto(fila);
  }
  const [fila] = await rest('proyectos', { method: 'POST', body: campos, prefer: 'return=representation' });
  return aProyecto(fila);
}

// ── Becarios ──
export function aBecario(fila) {
  return {
    notionId: null,
    url: null,
    id: fila.id,
    nombre: fila.nombre || '',
    papel: fila.papel || '',
    pausado: Boolean(fila.pausado),
    instrucciones: fila.instrucciones || '',
    modelo: fila.modelo || null,
    esfuerzo: fila.esfuerzo || null,
    avatar: { peinado: fila.peinado || null, accesorios: fila.accesorios ?? null, piel: fila.piel || '', pelo: fila.pelo || '', ropa: fila.ropa || '', detalle: fila.detalle || '' },
  };
}

export async function leerBecarios() {
  return (await rest('becarios?select=*')).map(aBecario);
}

export async function guardarBecario({ id, nombre, papel, pausado, instrucciones, avatar, modelo = null, esfuerzo = null }) {
  const fila = { id, nombre, papel, pausado, instrucciones, modelo, esfuerzo, peinado: avatar.peinado, accesorios: avatar.accesorios, piel: avatar.piel, pelo: avatar.pelo, ropa: avatar.ropa, detalle: avatar.detalle };
  const [guardada] = await rest('becarios?on_conflict=id', { method: 'POST', body: fila, prefer: 'resolution=merge-duplicates,return=representation' });
  return aBecario(guardada);
}

// ── Peticiones ──
export function aPeticion(fila, tareas = 0) {
  return { id: fila.id, url: null, titulo: fila.titulo || 'Sin título', texto: fila.texto || '', proyecto: fila.proyecto || '', estado: fila.estado || null, pedidaPor: fila.pedida_por || '', resumen: fila.resumen || '', tareas, creada: fila.creada_en || null };
}

export async function leerPeticiones() {
  const filas = await rest('peticiones?select=*,tareas(count)&order=creada_en.desc&limit=30');
  return filas.map((f) => aPeticion(f, f.tareas?.[0]?.count || 0));
}

// El título es la primera línea; el texto completo es lo que lee /producto.
export function tituloPeticion(textoPeticion) {
  const linea = textoPeticion.trim().split('\n')[0].trim();
  return linea.length > 90 ? `${linea.slice(0, 89).trimEnd()}…` : linea;
}

// `guardar`: queda en «Guardada» y /producto no la toca hasta que se envía al equipo.
export async function crearPeticion({ proyecto, textoPeticion, usuario, guardar = false }) {
  const [fila] = await rest('peticiones', { method: 'POST', body: { titulo: tituloPeticion(textoPeticion), texto: textoPeticion, proyecto, pedida_por: usuario, estado: guardar ? 'Guardada' : 'Pendiente' }, prefer: 'return=representation' });
  return aPeticion(fila);
}

export async function enviarPeticion(peticionId) {
  const id = idValido(peticionId, 'Petición');
  const filas = await rest(`peticiones?id=${eq(id)}&estado=eq.Guardada`, { method: 'PATCH', body: { estado: 'Pendiente' }, prefer: 'return=representation' });
  if (!filas.length) throw new ErrorPeticion('La petición ya no está guardada.', 409);
}

// ── Chat ──
export function aMensaje(fila) {
  return { id: fila.id, url: null, texto: fila.texto || '', autor: fila.autor || '', deEquipo: fila.de === 'equipo', estado: fila.estado || null, proyecto: fila.proyecto || '', tareas: fila.tareas || [], creado: fila.creado_en || null };
}

export async function leerChat(cuantos = 60) {
  const filas = await rest(`chat?select=*&order=creado_en.desc&limit=${cuantos}`);
  return filas.map(aMensaje).reverse();
}

export async function escribirMensaje({ textoMensaje, usuario, proyecto = '' }) {
  const [fila] = await rest('chat', { method: 'POST', body: { texto: textoMensaje, autor: usuario, de: 'persona', estado: 'Pendiente', proyecto }, prefer: 'return=representation' });
  return aMensaje(fila);
}

// ── Conexiones (siempre filtradas por la persona de la sesión) ──
export function aConexion(fila) {
  return { notionId: fila.id, usuario: fila.usuario, proyectoId: fila.proyecto_id, disparador: fila.disparador || '', token: fila.token || '', pista: fila.pista || '', actualizada: fila.editada_en || null };
}

export async function leerConexiones(usuario) {
  return (await rest(`conexiones?usuario=${eq(usuario)}&select=*`)).map(aConexion);
}

export async function guardarConexion({ usuario, proyectoId, disparador, token, pista }) {
  const [fila] = await rest('conexiones?on_conflict=usuario,proyecto_id', { method: 'POST', body: { usuario, proyecto_id: idValido(proyectoId, 'Proyecto'), disparador, token, pista }, prefer: 'resolution=merge-duplicates,return=representation' });
  return aConexion(fila);
}

export async function borrarConexion(usuario, proyectoId) {
  const borradas = await rest(`conexiones?usuario=${eq(usuario)}&proyecto_id=${eq(idValido(proyectoId, 'Proyecto'))}`, { method: 'DELETE', prefer: 'return=representation' });
  return Boolean(borradas?.length);
}

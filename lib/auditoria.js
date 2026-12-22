// Clientes → Auditoría: el registro de cambios del admin de cada cliente (su tabla audit_log) y el
// botón «Deshacer», igual que en el Super Admin de cada cliente. Se lee y se deshace desde el
// servidor del panel con la clave secreta del cliente; la reversión la hace SU propia función
// `revertir_cambio_auditoria`, que comprueba que no haya cambios posteriores, que no se borre nada
// relacionado y deja apuntado quién deshizo qué. Para confirmar hay que volver a escribir la
// contraseña del panel.
import { randomUUID } from 'node:crypto';
import { correoDeNombre } from './api/login.js';
import { ErrorCliente, esId } from './clientes.js';
import { ErrorPeticion } from './http.js';
import { cabeceras, eq } from './supabase.js';

export const POR_PAGINA = 50;
// Tabla o vista que ese cliente aún no tiene.
const sinTabla = (error) => error instanceof ErrorCliente && (error.estado === 404 || /does not exist|Could not find the table/i.test(error.message));
const CAMBIOS = ['crear', 'actualizar', 'eliminar'];
const TIPOS = {
  cambios: 'accion=in.(crear,actualizar,eliminar)',
  accesos: 'accion=in.(login,logout,login_fallido,acceso_denegado)',
  deshechos: 'accion=eq.ejecutar&detalles->>tipo_evento=eq.reversion',
  todo: '',
};
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const TABLA = /^[A-Za-z0-9_.]{1,80}$/;
// En los filtros de PostgREST estos caracteres tienen significado: se quitan del texto buscado.
const limpio = (v) => String(v ?? '').replace(/[,()*%"\\:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
const diaSiguiente = (dia) => new Date(Date.parse(`${dia}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);

export function leerFiltros(p = {}) {
  const valor = (k) => (typeof p.get === 'function' ? p.get(k) : p[k]) ?? '';
  const hoy = new Date().toISOString().slice(0, 10);
  const hace30 = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const desde = FECHA.test(valor('desde')) ? valor('desde') : hace30;
  const hasta = FECHA.test(valor('hasta')) ? valor('hasta') : hoy;
  if (desde > hasta) throw new ErrorPeticion('La fecha «desde» va después de «hasta».');
  const tipo = Object.hasOwn(TIPOS, valor('tipo')) ? valor('tipo') : 'cambios';
  const tabla = TABLA.test(valor('tabla')) ? valor('tabla') : '';
  const pagina = Math.min(Math.max(Number.parseInt(valor('pagina'), 10) || 0, 0), 1000);
  return { desde, hasta, tipo, tabla, actor: limpio(valor('actor')), texto: limpio(valor('texto')), pagina };
}

function consulta(f, { vista }) {
  const partes = [`created_at=gte.${f.desde}`, `created_at=lt.${diaSiguiente(f.hasta)}`];
  if (TIPOS[f.tipo]) partes.push(TIPOS[f.tipo]);
  else if (vista) partes.push('visible_por_defecto=is.true');
  if (f.tabla) partes.push(`tabla=${eq(f.tabla)}`);
  if (f.actor) {
    const a = encodeURIComponent(`*${f.actor}*`);
    partes.push(vista ? `or=(actor_label.ilike.${a},actor_email.ilike.${a})` : `actor_email=ilike.${a}`);
  }
  if (f.texto && vista) partes.push(`texto_busqueda=ilike.${encodeURIComponent(`*${f.texto}*`)}`);
  return partes.join('&');
}
const pagina = (f) => `order=created_at.desc&limit=${POR_PAGINA}&offset=${f.pagina * POR_PAGINA}`;

async function leerPagina(db, origen, columnas, f, vista) {
  const filtro = consulta(f, { vista });
  const [filas, total] = await Promise.all([
    db.rest(`${origen}?select=${columnas}&${filtro}&${pagina(f)}`),
    db.contar(`${origen}?select=id&${filtro}`),
  ]);
  return { filas, total };
}

const COLUMNAS = 'id,created_at,actor_user_id,actor_email,accion,tabla,registro_id,detalles';

// Lo que necesita la pantalla de cada movimiento: quién, qué, dónde y qué campos cambiaron.
export function entrada(f, deshechos = new Set()) {
  const d = f.detalles && typeof f.detalles === 'object' ? f.detalles : {};
  const antes = d.antes && typeof d.antes === 'object' ? d.antes : null;
  const despues = d.despues && typeof d.despues === 'object' ? d.despues : null;
  const ignorar = new Set(['created_at', 'updated_at', 'actualizado_en', 'modified_at']);
  let campos = [];
  if (antes && despues) {
    campos = Object.keys({ ...antes, ...despues })
      .filter((k) => !ignorar.has(k) && JSON.stringify(antes[k]) !== JSON.stringify(despues[k]))
      .map((k) => ({ campo: k, antes: antes[k] ?? null, despues: despues[k] ?? null }));
  } else if (antes || despues) {
    const fila = antes || despues;
    campos = Object.keys(fila).filter((k) => !ignorar.has(k) && fila[k] !== null && fila[k] !== '')
      .map((k) => ({ campo: k, antes: antes ? fila[k] : null, despues: despues ? fila[k] : null }));
  }
  const tipoEvento = f.tipo_evento || d.tipo_evento || f.accion;
  const esReversion = f.accion === 'ejecutar' && d.tipo_evento === 'reversion';
  return {
    id: f.id,
    fecha: f.created_at,
    quien: f.actor_label || f.actor_email || (f.actor_user_id ? 'Usuario sin correo' : 'Sistema'),
    accion: f.accion,
    tipo: tipoEvento,
    resultado: f.resultado || d.resultado || 'completada',
    tabla: f.tabla || null,
    registro: f.registro_id || null,
    nombre: String((despues || antes || {}).nombre ?? (despues || antes || {}).titulo ?? (despues || antes || {}).email ?? '').slice(0, 120) || null,
    campos: campos.slice(0, 60),
    reversion: esReversion ? { de: d.evento_original_id || null } : null,
    deshecho: deshechos.has(f.id),
    deshacible: CAMBIOS.includes(f.accion) && !deshechos.has(f.id),
  };
}

// Lista paginada con filtros. Usa la vista `audit_log_visible` del admin (la que lee su Super
// Admin); si un cliente aún no la tiene, la tabla `audit_log` tal cual.
export async function listarAuditoria(db, filtros) {
  const f = leerFiltros(filtros);
  let filas;
  let total;
  let vista = true;
  try {
    ({ filas, total } = await leerPagina(db, 'audit_log_visible', `${COLUMNAS},actor_label,tipo_evento,resultado`, f, true));
  } catch (error) {
    if (!sinTabla(error)) throw error;
    vista = false;
    try {
      ({ filas, total } = await leerPagina(db, 'audit_log', COLUMNAS, f, false));
    } catch (e) {
      if (sinTabla(e)) return null;
      throw e;
    }
  }
  filas = Array.isArray(filas) ? filas : [];
  const ids = filas.filter((x) => CAMBIOS.includes(x.accion) && esId(x.id)).map((x) => x.id);
  const deshechos = new Set();
  if (ids.length) {
    const rev = await db.rest(`audit_log?select=original:detalles->>evento_original_id&accion=eq.ejecutar&detalles->>tipo_evento=eq.reversion&detalles->>evento_original_id=in.(${ids.join(',')})`).catch(() => []);
    for (const r of rev || []) if (r.original) deshechos.add(r.original);
  }
  let tablas = [];
  try {
    const t = await db.rest('rpc/listar_tablas_auditoria_panel', { method: 'POST', body: {} });
    tablas = (t || []).map((x) => x.tabla).filter(Boolean);
  } catch { /* sin la función, el filtro de tabla se escribe a mano */ }
  return {
    filtros: f,
    porPagina: POR_PAGINA,
    total: Number.isFinite(total) ? total : filas.length,
    busquedaCompleta: vista,
    tablas,
    entradas: filas.map((x) => entrada(x, deshechos)),
  };
}

// ── Deshacer ──

// El cambio se deshace en nombre de un super admin del cliente (su función lo exige). Se usa el que
// tenga el mismo correo que quien está en el panel; si no hay ninguno, el primero que tenga.
async function actorDelCliente(db, correoPanel) {
  let supers = [];
  try {
    supers = await db.rest('super_admins?select=user_id,email&user_id=not.is.null&order=created_at.asc');
  } catch (error) {
    if (sinTabla(error)) throw new ErrorPeticion('Este cliente no tiene super admins en su admin: no se puede deshacer desde aquí.', 409);
    throw error;
  }
  if (!supers.length) throw new ErrorPeticion('Este cliente no tiene ningún super admin: no se puede deshacer desde aquí.', 409);
  const mio = correoPanel && supers.find((s) => String(s.email || '').toLowerCase() === correoPanel);
  const elegido = mio || supers[0];
  return { id: elegido.user_id, email: elegido.email, mismoCorreo: Boolean(mio) };
}

async function correoPanel(usuario) {
  const url = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const clave = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !clave || !usuario) return '';
  if (String(usuario).includes('@')) return String(usuario).toLowerCase();
  return correoDeNombre(url, clave, usuario).catch(() => '');
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

// Vuelve a pedir la contraseña del panel de quien está dentro (Supabase Auth del panel).
export async function comprobarContrasena(usuario, contrasena) {
  if (!contrasena || contrasena.length > 4096) throw new ErrorPeticion('Escribe tu contraseña del panel para confirmar.');
  const url = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const clave = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const correo = await correoPanel(usuario);
  if (!url || !clave || !correo) throw new ErrorPeticion('No se ha podido comprobar tu usuario del panel.', 503);
  let r;
  try {
    r = await fetch(`${url}/auth/v1/token?grant_type=password`, { method: 'POST', headers: cabeceras(clave), body: JSON.stringify({ email: correo, password: contrasena }) });
  } catch {
    throw new ErrorPeticion('No se ha podido hablar con Supabase. Inténtalo de nuevo.', 502);
  }
  if (!r.ok) {
    await esperar(600);
    throw new ErrorPeticion('La contraseña no es correcta.', 403);
  }
  return correo;
}

// Mensajes de la función del cliente que se enseñan tal cual (los demás, genéricos).
const CLAROS = /^(Hay cambios posteriores|Este cambio ya|El registro|Ya existe un registro|Hay registros relacionados|Este registro requiere|No se conservan|No se puede restaurar|No hay campos restaurables|No se puede identificar|Operación no restaurable)/;

async function llamarReversion(db, eventoId, actor, confirmar, extra) {
  try {
    return await db.rest('rpc/revertir_cambio_auditoria', { method: 'POST', body: { p_evento: eventoId, p_actor: actor.id, p_confirmar: confirmar }, extra });
  } catch (error) {
    if (!(error instanceof ErrorCliente)) throw error;
    if (CLAROS.test(error.message)) throw new ErrorPeticion(error.message, 409);
    if (/Solo superadmin/i.test(error.message)) throw new ErrorPeticion(`${actor.email} no es super admin en el admin de este cliente.`, 409);
    if (error.estado === 404 || /Could not find the function/i.test(error.message)) throw new ErrorPeticion('El admin de este cliente aún no tiene «Deshacer» en su auditoría.', 409);
    throw error;
  }
}

function validarEvento(eventoId) {
  if (!esId(eventoId)) throw new ErrorPeticion('Falta el movimiento de la auditoría.');
}

// Paso 1: qué va a pasar si se deshace (no cambia nada).
export async function previaDeshacer(db, { eventoId }, usuario) {
  validarEvento(eventoId);
  const actor = await actorDelCliente(db, await correoPanel(usuario));
  const previa = await llamarReversion(db, eventoId, actor, false);
  return { previa, actor: { email: actor.email, mismoCorreo: actor.mismoCorreo } };
}

// Paso 2: con la contraseña del panel, se deshace de verdad.
export async function deshacer(db, { eventoId, contrasena }, usuario) {
  validarEvento(eventoId);
  const correo = await comprobarContrasena(usuario, String(contrasena ?? ''));
  const actor = await actorDelCliente(db, correo);
  // El disparador de auditoría del cliente apunta la escritura a nombre de este super admin.
  const extra = { 'x-audit-actor-id': actor.id, 'x-audit-request-id': randomUUID() };
  const r = await llamarReversion(db, eventoId, actor, true, extra);
  return { hecho: Boolean(r?.success), eventoReversion: r?.evento_reversion_id || null, actor: actor.email };
}

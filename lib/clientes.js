// Clientes de OficiosOsIA: la gestión común (usuarios, tickets, auditoría, tráfico, logs e
// informes) de cada admin de cliente, hecha desde el panel. Cada cliente tiene su Supabase; el
// panel guarda su URL y su clave secreta cifrada (tabla «clientes») y lee y escribe en ella desde
// el servidor. La clave no llega nunca al navegador.
import { cifrar, descifrar } from './cifrado.js';
import { ErrorPeticion } from './http.js';
import { cabeceras, eq, rest } from './supabase.js';

const ID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
const URL_SUPABASE = /^https:\/\/[a-z0-9-]+\.supabase\.co$/;
// Datos asociados del cifrado: la clave de un cliente solo vale para ese cliente.
const atadura = (id) => ({ usuario: 'clientes', proyectoId: id });

export const esId = (v) => typeof v === 'string' && ID.test(v);
const httpsONull = (v) => {
  const t = String(v ?? '').trim();
  if (!t) return null;
  if (!/^https:\/\/[^\s]+$/i.test(t)) throw new ErrorPeticion('Las direcciones tienen que empezar por https://.');
  return t.replace(/\/+$/, '');
};

// ── La tabla «clientes» del panel ──

const COLUMNAS = 'id,nombre,proyecto_id,web,admin_url,supabase_url,pista,orden,creada_en,editada_en';

// La clave cifrada no sale nunca de este fichero (ni siquiera cifrada).
const publico = ({ clave: _clave, ...cliente }) => cliente;

export async function leerClientes() {
  return (await rest(`clientes?select=${COLUMNAS}&order=orden.asc.nullslast,nombre.asc`)).map(publico);
}

async function filaCliente(id) {
  if (!esId(id)) throw new ErrorPeticion('Falta el cliente.');
  const [fila] = await rest(`clientes?select=${COLUMNAS},clave&id=${eq(id)}`);
  if (!fila) throw new ErrorPeticion('Ese cliente no existe.', 404);
  return fila;
}

export function validarCliente(cuerpo, { nuevo }) {
  const nombre = String(cuerpo?.nombre ?? '').trim();
  if (!nombre || nombre.length > 120) throw new ErrorPeticion('Pon el nombre del cliente (hasta 120 caracteres).');
  const supabaseUrl = String(cuerpo?.supabaseUrl ?? '').trim().replace(/\/+$/, '').toLowerCase();
  if (!URL_SUPABASE.test(supabaseUrl)) throw new ErrorPeticion('La URL de Supabase tiene que ser como https://xxxx.supabase.co.');
  const clave = String(cuerpo?.clave ?? '').trim();
  if (nuevo && !clave) throw new ErrorPeticion('Falta la clave secreta de su Supabase.');
  if (clave && !/^(sb_secret_[\w-]{20,}|eyJ[\w-]+\.[\w-]+\.[\w-]+)$/.test(clave)) {
    throw new ErrorPeticion('La clave tiene que ser la secreta (sb_secret_…) o la service_role (eyJ…), no la pública.');
  }
  if (clave.startsWith('eyJ') && !/"role"\s*:\s*"service_role"/.test(Buffer.from(clave.split('.')[1], 'base64url').toString())) {
    throw new ErrorPeticion('Esa clave es la pública (anon). Hace falta la service_role o la secreta.');
  }
  const proyectoId = cuerpo?.proyectoId ? String(cuerpo.proyectoId) : null;
  if (proyectoId && !esId(proyectoId)) throw new ErrorPeticion('La oficina elegida no es válida.');
  return { nombre, supabaseUrl, clave, proyectoId, web: httpsONull(cuerpo?.web), adminUrl: httpsONull(cuerpo?.adminUrl) };
}

export async function guardarCliente(cuerpo, usuario) {
  const nuevo = !cuerpo?.id;
  if (!nuevo && !esId(cuerpo.id)) throw new ErrorPeticion('Falta el cliente.');
  const v = validarCliente(cuerpo, { nuevo });
  const fila = { nombre: v.nombre, supabase_url: v.supabaseUrl, proyecto_id: v.proyectoId, web: v.web, admin_url: v.adminUrl };
  const id = nuevo ? crypto.randomUUID() : cuerpo.id;
  if (v.clave) {
    // Antes de guardar, se comprueba que la clave entra de verdad en esa base de datos.
    await probarConexion({ supabase_url: v.supabaseUrl }, v.clave);
    fila.clave = await cifrar(v.clave, atadura(id));
    fila.pista = `…${v.clave.slice(-4)}`;
  }
  if (nuevo) {
    const [creada] = await rest(`clientes?select=${COLUMNAS}`, { method: 'POST', body: { id, ...fila, creada_por: usuario }, prefer: 'return=representation' });
    return publico(creada);
  }
  if (!v.clave) await filaCliente(id);
  const [editada] = await rest(`clientes?id=${eq(id)}&select=${COLUMNAS}`, { method: 'PATCH', body: fila, prefer: 'return=representation' });
  if (!editada) throw new ErrorPeticion('Ese cliente no existe.', 404);
  return publico(editada);
}

export async function borrarCliente(id) {
  if (!esId(id)) throw new ErrorPeticion('Falta el cliente.');
  await rest(`clientes?id=${eq(id)}`, { method: 'DELETE' });
  return true;
}

// ── La base de datos del cliente ──

export class ErrorCliente extends Error {
  constructor(estado, mensaje) {
    super(mensaje);
    this.estado = estado;
  }
}

async function pedir(base, clave, ruta, { method = 'GET', body, prefer } = {}) {
  const h = cabeceras(clave);
  if (prefer) h.Prefer = prefer;
  let respuesta;
  try {
    respuesta = await fetch(`${base}${ruta}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new ErrorCliente(0, 'No se llega a su base de datos.');
  }
  const texto = await respuesta.text();
  let datos = null;
  try { datos = texto ? JSON.parse(texto) : null; } catch { datos = texto; }
  if (!respuesta.ok) {
    const mensaje = datos?.message || datos?.msg || datos?.error_description || datos?.error || respuesta.statusText;
    throw new ErrorCliente(respuesta.status, String(mensaje || `Respondió ${respuesta.status}`));
  }
  return { datos, total: Number(respuesta.headers.get('content-range')?.split('/')[1]) };
}

// Acceso a la base de un cliente: `rest` (PostgREST) y `auth` (administración de usuarios).
export function remoto(cliente, clave) {
  const base = cliente.supabase_url.replace(/\/+$/, '');
  return {
    rest: async (ruta, opciones) => (await pedir(base, clave, `/rest/v1/${ruta}`, opciones)).datos,
    contar: async (ruta) => (await pedir(base, clave, `/rest/v1/${ruta}${ruta.includes('?') ? '&' : '?'}limit=1`, { prefer: 'count=exact' })).total || 0,
    auth: async (ruta, opciones) => (await pedir(base, clave, `/auth/v1/${ruta}`, opciones)).datos,
  };
}

async function probarConexion(cliente, clave) {
  try {
    await remoto(cliente, clave).rest('admin_feature_toggles?select=section_key&limit=1');
  } catch (error) {
    if (error.estado === 401 || error.estado === 403) throw new ErrorPeticion('Su base de datos no acepta esa clave. Copia la clave secreta (o la service_role) de Supabase → Project Settings → API Keys.');
    if (error.estado === 404) throw new ErrorPeticion('En esa base de datos no está el admin de OficiosOsIA (no tiene la tabla admin_feature_toggles).');
    throw new ErrorPeticion(`No se ha podido entrar en su base de datos: ${error.message}`);
  }
}

export async function abrirCliente(id) {
  const fila = await filaCliente(id);
  const clave = await descifrar(fila.clave, atadura(fila.id));
  if (!clave) throw new ErrorPeticion(`No se puede usar la clave guardada de ${fila.nombre} (ha cambiado CONEXIONES_SECRETO). Vuelve a pegarla en «Editar».`, 409);
  return { cliente: publico(fila), db: remoto(fila, clave) };
}

// Si una tabla no existe en ese cliente (módulo que no tiene), la sección sale vacía con aviso.
const sinTabla = (error) => error instanceof ErrorCliente && (error.estado === 404 || /does not exist|Could not find the table/i.test(error.message));
async function opcional(promesa, defecto) {
  try {
    return await promesa;
  } catch (error) {
    if (sinTabla(error)) return defecto;
    throw error;
  }
}

const haceDias = (dias, ahora = new Date()) => new Date(ahora.getTime() - dias * 86400000).toISOString();
const ABIERTOS = 'in.(nueva,en_analisis,aceptada)';
const INCIDENCIAS_ABIERTAS = 'in.(nueva,abierta,reabierta)';

// ── Secciones ──

export async function resumen(db, ahora = new Date()) {
  const desde = haceDias(30, ahora).slice(0, 10);
  const [usuarios, tickets, incidencias, trafico, accesos] = await Promise.all([
    db.auth('admin/users?page=1&per_page=1000').then((r) => (r?.users || []).length),
    opcional(db.contar(`peticiones?select=id&estado=${ABIERTOS}`), null),
    opcional(db.contar(`web_incidencias?select=id&estado=${INCIDENCIAS_ABIERTAS}`), null),
    opcional(db.rest(`trafico_web_diario?select=visitas&ruta=eq.*&fecha=gte.${desde}`), null),
    opcional(db.contar(`audit_log?select=id&accion=eq.login&created_at=gte.${haceDias(7, ahora)}`), null),
  ]);
  return {
    usuarios,
    ticketsAbiertos: tickets,
    incidenciasAbiertas: incidencias,
    visitas30: trafico ? trafico.reduce((s, f) => s + (f.visitas || 0), 0) : null,
    accesos7: accesos,
  };
}

export async function usuarios(db) {
  const [auth, roles, supers, bloqueos, permisos] = await Promise.all([
    db.auth('admin/users?page=1&per_page=1000'),
    opcional(db.rest('user_roles?select=user_id,role'), []),
    opcional(db.rest('super_admins?select=user_id,email'), []),
    opcional(db.rest('user_access_status?select=user_id,access_blocked'), []),
    opcional(db.rest('user_permissions?select=user_id,section_key,can_view,can_edit'), []),
  ]);
  const superIds = new Set(supers.map((s) => s.user_id));
  const bloqueados = new Set(bloqueos.filter((b) => b.access_blocked).map((b) => b.user_id));
  return (auth?.users || [])
    .map((u) => ({
      id: u.id,
      email: u.email || '',
      nombre: u.user_metadata?.nombre || u.user_metadata?.full_name || u.user_metadata?.username || '',
      creado: u.created_at,
      ultimoAcceso: u.last_sign_in_at || null,
      roles: roles.filter((r) => r.user_id === u.id).map((r) => r.role),
      superAdmin: superIds.has(u.id),
      bloqueado: bloqueados.has(u.id) || Boolean(u.banned_until && new Date(u.banned_until) > new Date()),
      secciones: permisos.filter((p) => p.user_id === u.id && (p.can_view || p.can_edit)).map((p) => ({ clave: p.section_key, editar: Boolean(p.can_edit) })),
    }))
    .sort((a, b) => String(b.ultimoAcceso || '').localeCompare(String(a.ultimoAcceso || '')));
}

export async function tickets(db) {
  return opcional(db.rest('peticiones?select=id,titulo,descripcion,prioridad,modulo,estado,motivo_descarte,creado_por_nombre,creado_por_email,ruta,created_at,estado_cambiado_en,analisis_estado,analisis,linear_url&order=created_at.desc&limit=200'), null);
}

export async function auditoria(db, { dias = 30 } = {}) {
  return opcional(db.rest(`audit_log?select=id,created_at,actor_email,accion,tabla,registro_id,detalles&created_at=gte.${haceDias(dias)}&order=created_at.desc&limit=300`), null);
}

export async function trafico(db, { dias = 30 } = {}) {
  const desde = haceDias(dias).slice(0, 10);
  const [diario, paginas, desglose] = await Promise.all([
    opcional(db.rest(`trafico_web_diario?select=fecha,visitas,visitantes&ruta=eq.*&fecha=gte.${desde}&order=fecha.asc`), null),
    opcional(db.rest(`trafico_web_diario?select=ruta,visitas&ruta=neq.*&fecha=gte.${desde}`), []),
    opcional(db.rest(`trafico_web_desglose?select=dimension,valor,visitas&fecha=gte.${desde}`), []),
  ]);
  if (!diario) return null;
  const sumar = (filas, clave) => Object.entries(filas.reduce((acc, f) => ({ ...acc, [f[clave]]: (acc[f[clave]] || 0) + (f.visitas || 0) }), {}))
    .map(([nombre, visitas]) => ({ nombre, visitas }))
    .sort((a, b) => b.visitas - a.visitas)
    .slice(0, 10);
  return {
    diario,
    paginas: sumar(paginas, 'ruta'),
    dispositivos: sumar(desglose.filter((d) => d.dimension === 'device'), 'valor'),
    paises: sumar(desglose.filter((d) => d.dimension === 'country'), 'valor'),
    origenes: sumar(desglose.filter((d) => d.dimension === 'referrer'), 'valor'),
  };
}

export async function logs(db) {
  const [incidencias, fallos] = await Promise.all([
    opcional(db.rest('web_incidencias?select=id,titulo,tipo,fuente,gravedad,estado,entorno,primera_vez,ultima_vez,ocurrencias,sesiones_afectadas,mensaje&order=ultima_vez.desc&limit=100'), null),
    opcional(db.rest('fallos_internos?select=id,tipo,usuario,created_at,ultimo_error&order=created_at.desc&limit=50'), []),
  ]);
  return { incidencias, fallos };
}

// Informe de un mes (AAAA-MM) de un cliente: lo que hace falta para el informe mensual.
export async function informe(db, mes) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(mes))) throw new ErrorPeticion('El mes tiene que ser AAAA-MM.');
  const [a, m] = mes.split('-').map(Number);
  const desde = `${mes}-01`;
  const hasta = new Date(Date.UTC(a, m, 1)).toISOString().slice(0, 10);
  const enMes = (col) => `${col}=gte.${desde}&${col}=lt.${hasta}`;
  const [accesos, cambios, ticketsNuevos, ticketsHechos, visitas, incidencias, usuariosActivos] = await Promise.all([
    opcional(db.contar(`audit_log?select=id&accion=eq.login&${enMes('created_at')}`), null),
    opcional(db.contar(`audit_log?select=id&accion=in.(crear,actualizar,eliminar)&${enMes('created_at')}`), null),
    opcional(db.contar(`peticiones?select=id&${enMes('created_at')}`), null),
    opcional(db.contar(`peticiones?select=id&estado=eq.hecha&${enMes('estado_cambiado_en')}`), null),
    opcional(db.rest(`trafico_web_diario?select=visitas&ruta=eq.*&${enMes('fecha')}`), null),
    opcional(db.contar(`web_incidencias?select=id&${enMes('primera_vez')}`), null),
    opcional(db.rest(`audit_log?select=actor_email&accion=eq.login&${enMes('created_at')}&limit=5000`), null),
  ]);
  return {
    mes,
    accesos,
    usuariosActivos: usuariosActivos ? new Set(usuariosActivos.map((f) => f.actor_email).filter(Boolean)).size : null,
    cambios,
    ticketsNuevos,
    ticketsHechos,
    visitas: visitas ? visitas.reduce((s, f) => s + (f.visitas || 0), 0) : null,
    incidenciasNuevas: incidencias,
  };
}

// ── Acciones ──

const ESTADOS_TICKET = ['nueva', 'en_analisis', 'aceptada', 'hecha', 'descartada'];

export async function cambiarTicket(db, { ticketId, estado, motivo }) {
  if (!esId(ticketId)) throw new ErrorPeticion('Falta el ticket.');
  if (!ESTADOS_TICKET.includes(estado)) throw new ErrorPeticion('Estado de ticket no válido.');
  const cuerpo = { estado };
  if (estado === 'descartada') {
    const texto = String(motivo ?? '').trim();
    if (texto.length < 3 || texto.length > 500) throw new ErrorPeticion('Para descartar un ticket hay que poner el motivo (lo ve quien lo envió).');
    cuerpo.motivo_descarte = texto;
  }
  const [fila] = await db.rest(`peticiones?id=${eq(ticketId)}&select=id,estado,motivo_descarte`, { method: 'PATCH', body: cuerpo, prefer: 'return=representation' });
  if (!fila) throw new ErrorPeticion('Ese ticket ya no existe.', 404);
  return fila;
}

// Bloquear o desbloquear el acceso al admin del cliente (igual que su pantalla de Usuarios).
export async function bloquearUsuario(db, { usuarioId, bloquear }) {
  if (!esId(usuarioId)) throw new ErrorPeticion('Falta el usuario.');
  const supers = await opcional(db.rest(`super_admins?select=user_id&user_id=${eq(usuarioId)}`), []);
  if (bloquear && supers.length) throw new ErrorPeticion('A un super admin no se le bloquea desde aquí.');
  await db.rest('user_access_status?on_conflict=user_id', {
    method: 'POST',
    body: { user_id: usuarioId, access_blocked: Boolean(bloquear), updated_at: new Date().toISOString() },
    prefer: 'resolution=merge-duplicates,return=minimal',
  });
  return { id: usuarioId, bloqueado: Boolean(bloquear) };
}

// Paneles › Usuarios: la gestión completa de los usuarios del admin de cada cliente desde
// OficiosOsIA, igual que la pantalla «Usuarios» de su Super Admin: alta, tipos de usuario y roles
// preconfigurados, permisos por sección, sección de inicio, contraseña, bloqueo, super admin y baja.
//
// Se hace con la clave secreta de su Supabase (desde el servidor, nunca en el navegador) y con las
// MISMAS reglas que sus funciones admin-create-user, admin-set-user-access, admin-set-super-admin,
// admin-update-user-password y admin-delete-user (supabase/functions de cada repo):
//   · usuario de letras, números, puntos y guiones bajos; entra como <usuario>@staff.local;
//   · contraseña de 10 caracteres o más;
//   · a un super admin no se le bloquea, ni se le cambia la contraseña, ni se le borra: antes hay
//     que quitarle el super admin (y siempre tiene que quedar uno);
//   · para hacer super admin a alguien bloqueado, antes hay que desbloquearlo.
// Su auditoría exige saber quién hace cada cambio. Como OficiosOsIA no es un usuario de su admin,
// cada cambio se apunta a nombre de uno de sus super admins (el que se llama como quien está en el
// panel, «Pablo» o «Miguel», o si no el primero) y con origen «oficiososia-panel».
import { ErrorCliente, esId } from './clientes.js';
import { ErrorPeticion } from './http.js';
import { perfilDe, perfilGenerico } from './perfiles-paneles.js';
import { eq } from './supabase.js';

// Una función de su base (PostgREST): POST /rest/v1/rpc/<nombre>.
const rpc = (db, nombre, args = {}) => db.rest(`rpc/${nombre}`, { method: 'POST', body: args });

export const LONGITUD_MINIMA_CONTRASENA = 10;
const LONGITUD_MAXIMA_CONTRASENA = 72; // Lo más que admite Supabase Auth.
const DOMINIO = '@staff.local';
const ORIGEN = 'oficiososia-panel';
const ROLES = ['admin', 'manager', 'staff'];
const BLOQUEO = '876000h'; // 100 años, como en su admin.
export const NOMBRE_ROL = { admin: 'Admin', manager: 'Manager', staff: 'Staff' };

// ── Permisos (la misma lógica que src/components/usuarios/permisosSecciones.ts de cada admin) ──

const porClave = (perfil) => new Map(perfil.secciones.map((s) => [s.clave, s]));

// Todas las secciones del perfil con su «Ver» y «Puede editar» a partir de lo guardado.
export function permisosCompletos(perfil, origen = []) {
  return perfil.secciones.map((s) => {
    const guardado = origen.find((p) => p.section_key === s.clave);
    const editar = Boolean(guardado?.can_edit);
    const ver = Boolean(guardado?.can_view) || editar;
    if (s.interruptor) return { section_key: s.clave, can_view: ver, can_edit: false };
    if (s.soloEdicion) return { section_key: s.clave, can_view: editar, can_edit: editar };
    return { section_key: s.clave, can_view: ver, can_edit: editar };
  });
}

// Lo que llega del navegador: solo secciones del perfil, editar implica ver, y las reglas de cada sección.
export function validarPermisos(perfil, lista) {
  if (!Array.isArray(lista) || lista.length > 64) throw new ErrorPeticion('Los permisos enviados no son válidos.');
  const secciones = porClave(perfil);
  const vistos = new Set();
  for (const p of lista) {
    if (!p || typeof p !== 'object' || typeof p.section_key !== 'string' || !secciones.has(p.section_key) || vistos.has(p.section_key)) {
      throw new ErrorPeticion('Los permisos enviados no son válidos.');
    }
    vistos.add(p.section_key);
  }
  const permisos = permisosCompletos(perfil, lista.map((p) => ({ section_key: p.section_key, can_view: p.can_view === true, can_edit: p.can_edit === true })));
  // «Necesita ver»: si está la dependiente, se activa «Ver» en la otra.
  for (const s of perfil.secciones) {
    if (!s.necesitaVer) continue;
    const dependiente = permisos.find((p) => p.section_key === s.clave);
    const base = permisos.find((p) => p.section_key === s.necesitaVer);
    if (dependiente?.can_view && base) base.can_view = true;
  }
  return permisos;
}

export function mismosPermisos(perfil, a, b) {
  const pa = permisosCompletos(perfil, a);
  const pb = permisosCompletos(perfil, b);
  return pa.every((p, i) => p.can_view === pb[i].can_view && p.can_edit === pb[i].can_edit);
}

// Edita en todas las que cuentan → admin; en alguna → manager; si no → staff.
export function rolSegunPermisos(perfil, origen) {
  const permisos = permisosCompletos(perfil, origen);
  const secciones = porClave(perfil);
  const cuentan = permisos.filter((p) => !secciones.get(p.section_key)?.fueraDelRol);
  if (cuentan.length > 0 && cuentan.every((p) => p.can_edit)) return 'admin';
  if (permisos.some((p) => p.can_edit)) return 'manager';
  return 'staff';
}

// El rol del preconfigurado elegido; si no, el de uno con estos mismos permisos; si no, el que toca.
export function rolAlGuardar(perfil, permisos, presets = [], presetId = null) {
  const elegido = presetId ? presets.find((p) => p.id === presetId) : null;
  if (elegido) return elegido.base_role;
  const igual = presets.find((p) => mismosPermisos(perfil, permisos, p.permissions));
  return igual ? igual.base_role : rolSegunPermisos(perfil, permisos);
}

const tipoQueCoincide = (perfil, permisos) => perfil.tipos.find((t) => mismosPermisos(perfil, permisos, t.permisos)) || null;
const presetQueCoincide = (perfil, permisos, presets) => presets.find((p) => mismosPermisos(perfil, permisos, p.permissions)) || null;

const leerPermisosPreset = (valor) => (Array.isArray(valor) ? valor : [])
  .filter((p) => p && typeof p.section_key === 'string' && p.section_key)
  .map((p) => ({ section_key: p.section_key, can_view: Boolean(p.can_view) || Boolean(p.can_edit), can_edit: Boolean(p.can_edit) }));

// ── Lectura ──

const sinTabla = (error) => error instanceof ErrorCliente && (error.estado === 404 || /does not exist|Could not find/i.test(error.message));
async function opcional(promesa, defecto) {
  try {
    return await promesa;
  } catch (error) {
    if (sinTabla(error)) return defecto;
    throw error;
  }
}

async function todosLosUsuariosAuth(db) {
  const usuarios = [];
  for (let pagina = 1; pagina <= 20; pagina++) {
    const r = await db.auth(`admin/users?page=${pagina}&per_page=1000`);
    const lote = r?.users || [];
    usuarios.push(...lote);
    if (lote.length < 1000) break;
  }
  return usuarios;
}

async function leerRoles(db) {
  try {
    return await db.rest('user_roles?select=user_id,role,seccion_inicio');
  } catch (error) {
    // Sin la columna seccion_inicio (migración aún sin aplicar), como hace su admin.
    if (error instanceof ErrorCliente && error.estado === 400) return opcional(db.rest('user_roles?select=user_id,role'), []);
    if (sinTabla(error)) return [];
    throw error;
  }
}

const bloqueadoAuth = (u, ahora = Date.now()) => Boolean(u?.banned_until && new Date(u.banned_until).getTime() > ahora);
const nombreUsuario = (u) => (typeof u.user_metadata?.display_name === 'string' && u.user_metadata.display_name)
  || String(u.email || '').replace(DOMINIO, '') || u.id;

// Lo que necesita la pantalla: el perfil del admin, los usuarios, los roles preconfigurados y a
// nombre de quién se apuntan los cambios.
export async function leerUsuarios(db, { cliente = {}, panel = '' } = {}) {
  const [auth, roles, supers, permisos, presetsCrudos] = await Promise.all([
    todosLosUsuariosAuth(db),
    leerRoles(db),
    opcional(db.rest('super_admins?select=user_id,email'), []),
    opcional(db.rest('user_permissions?select=user_id,section_key,can_view,can_edit'), []),
    opcional(db.rest('user_role_presets?select=id,name,base_role,permissions,updated_at&order=name.asc'), null),
  ]);
  const perfil = perfilDe(cliente) || perfilGenerico([
    ...permisos.map((p) => p.section_key),
    ...(presetsCrudos || []).flatMap((p) => leerPermisosPreset(p.permissions).map((x) => x.section_key)),
  ]);
  const presets = (presetsCrudos || []).map((p) => ({ id: p.id, name: p.name, base_role: p.base_role, permissions: permisosCompletos(perfil, leerPermisosPreset(p.permissions)) }));
  const superIds = new Set(supers.map((s) => s.user_id).filter(Boolean));
  const conocidas = new Set(perfil.secciones.map((s) => s.clave));
  const usuarios = auth.map((u) => {
    const suyos = permisos.filter((p) => p.user_id === u.id);
    const rol = roles.find((r) => r.user_id === u.id);
    const completos = permisosCompletos(perfil, suyos);
    const tipo = tipoQueCoincide(perfil, completos);
    const preset = tipo ? null : presetQueCoincide(perfil, completos, presets);
    return {
      id: u.id,
      usuario: nombreUsuario(u),
      email: u.email || '',
      interno: String(u.email || '').endsWith(DOMINIO),
      rol: rol?.role || null,
      seccionInicio: rol?.seccion_inicio ?? null,
      superAdmin: superIds.has(u.id),
      bloqueado: bloqueadoAuth(u),
      creado: u.created_at || null,
      ultimoAcceso: u.last_sign_in_at || null,
      permisos: completos,
      // Permisos guardados de secciones que no se dan desde Usuarios (módulos antiguos o solo del super admin): se conservan.
      otros: suyos.filter((p) => !conocidas.has(p.section_key) && (p.can_view || p.can_edit)).map((p) => p.section_key),
      tipo: tipo?.id || null,
      preset: preset?.id || null,
    };
  }).sort((a, b) => String(b.creado || '').localeCompare(String(a.creado || '')));
  const actor = elegirActor(auth, superIds, panel);
  return {
    perfil: { id: perfil.id, nombre: perfil.nombre, generico: Boolean(perfil.generico), secciones: perfil.secciones, tipos: perfil.tipos, inicio: perfil.inicio },
    usuarios,
    presets: presetsCrudos === null ? null : presets,
    actor: actor ? { id: actor.id, usuario: nombreUsuario(actor), email: actor.email || '' } : null,
  };
}

// ── Quién firma los cambios en su auditoría ──

const plano = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function elegirActor(usuariosAuth, superIds, panel = '') {
  const supers = usuariosAuth
    .filter((u) => superIds.has(u.id) && !bloqueadoAuth(u))
    .sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
  const quien = plano(panel);
  if (quien) {
    const suyo = supers.find((u) => plano(u.email).split('@')[0].includes(quien) || plano(u.user_metadata?.display_name).includes(quien));
    if (suyo) return suyo;
  }
  return supers[0] || null;
}

// Abre el cliente para escribir: su perfil, sus roles preconfigurados, el actor y `db` con las
// cabeceras de su auditoría. `abrir(cabeceras)` vuelve a abrir su base mandando esas cabeceras en
// cada llamada (si no se da, se usa la misma `db`, p. ej. en las pruebas).
async function preparar(db, { cliente = {}, panel = '', abrir = null } = {}) {
  const [auth, supers, permisos, presetsCrudos] = await Promise.all([
    todosLosUsuariosAuth(db),
    db.rest('super_admins?select=user_id,email'),
    opcional(db.rest('user_permissions?select=section_key'), []),
    opcional(db.rest('user_role_presets?select=id,name,base_role,permissions'), []),
  ]);
  const perfil = perfilDe(cliente) || perfilGenerico([
    ...permisos.map((p) => p.section_key),
    ...presetsCrudos.flatMap((p) => leerPermisosPreset(p.permissions).map((x) => x.section_key)),
  ]);
  const superIds = new Set(supers.map((s) => s.user_id).filter(Boolean));
  const actor = elegirActor(auth, superIds, panel);
  if (!actor) throw new ErrorPeticion('Este admin no tiene ningún super admin activo a cuyo nombre apuntar los cambios en su auditoría.', 409);
  const presets = presetsCrudos.map((p) => ({ id: p.id, name: p.name, base_role: p.base_role, permissions: permisosCompletos(perfil, leerPermisosPreset(p.permissions)) }));
  const cabeceras = {
    'x-audit-actor-id': actor.id,
    'x-audit-actor-email': actor.email || '',
    'x-audit-source': ORIGEN,
    'x-audit-request-id': crypto.randomUUID(),
    'x-audit-user-agent': `OficiosOsIA (${plano(panel) || 'panel'})`,
  };
  const dbAuditada = abrir ? await abrir(cabeceras) : db;
  const usuario = (id) => auth.find((u) => u.id === id) || null;
  return { perfil, presets, actor, superIds, usuario, db: dbAuditada, auth };
}

// Las operaciones de Auth (crear, contraseña, bloqueo, borrar) necesitan antes dejar dicho quién las
// hace (preparar_contexto_auditoria_auth), o su base las rechaza. Si su admin no tiene esa auditoría,
// se hacen sin más.
async function conContextoAuth(ctx, operacion, sujeto, hacer) {
  let contexto = null;
  try {
    contexto = await rpc(ctx.db, 'preparar_contexto_auditoria_auth', {
      p_actor_id: ctx.actor.id, p_operacion: operacion, p_user_id: sujeto.userId ?? null, p_email: sujeto.email ?? null,
    });
  } catch (error) {
    const noExiste = error instanceof ErrorCliente && (error.estado === 404 || error.codigo === 'PGRST202');
    if (!noExiste) throw new ErrorPeticion('No se ha podido preparar su auditoría para este cambio. No se ha cambiado nada; vuelve a intentarlo.', 503);
  }
  try {
    return await hacer();
  } finally {
    if (contexto) await ctx.db.rest(`audit_auth_context?id=${eq(contexto)}`, { method: 'DELETE' }).catch(() => {});
  }
}

// Los errores de Auth, en castellano (como _shared/gestion-usuarios.ts de su admin).
function errorAuth(error, alternativa) {
  if (!(error instanceof ErrorCliente)) throw error;
  if (error.codigo === 'same_password') return new ErrorPeticion('La nueva contraseña debe ser diferente de la actual.');
  if (error.codigo === 'weak_password') return new ErrorPeticion('La contraseña no cumple los requisitos de seguridad. Usa una más larga con letras, números y símbolos.');
  if (['email_exists', 'user_already_exists'].includes(error.codigo) || /already been registered/i.test(error.message)) return new ErrorPeticion('Ese nombre de usuario ya está registrado.', 409);
  if (error.codigo === 'user_not_found' || error.estado === 404) return new ErrorPeticion('El usuario ya no existe. Recarga la lista.', 404);
  return new ErrorPeticion(`${alternativa} (${error.message})`, 502);
}

function objetivo(ctx, usuarioId) {
  if (!esId(usuarioId)) throw new ErrorPeticion('Falta el usuario.');
  const u = ctx.usuario(usuarioId);
  if (!u) throw new ErrorPeticion('El usuario ya no existe. Recarga la lista.', 404);
  return u;
}

function validarContrasena(contrasena) {
  if (typeof contrasena !== 'string' || contrasena.length < LONGITUD_MINIMA_CONTRASENA) {
    throw new ErrorPeticion(`La contraseña debe tener al menos ${LONGITUD_MINIMA_CONTRASENA} caracteres.`);
  }
  if (new TextEncoder().encode(contrasena).length > LONGITUD_MAXIMA_CONTRASENA) throw new ErrorPeticion('La contraseña es demasiado larga (máximo 72 caracteres).');
}

function validarInicio(perfil, inicio) {
  if (inicio === null || inicio === undefined || inicio === '') return null;
  if (typeof inicio !== 'string' || !/^[a-z][a-z_]{0,39}$/.test(inicio)) throw new ErrorPeticion('La sección de inicio no es válida.');
  if (perfil.inicio.length && !perfil.inicio.some((o) => o.clave === inicio)) throw new ErrorPeticion('Esa sección de inicio no existe en este admin.');
  return inicio;
}

// Guarda los permisos de las secciones del perfil sin dejar nunca al usuario con menos de los que
// tenía a medias: primero el upsert de las marcadas (todo o nada) y después se borran las desmarcadas.
// Las secciones que este panel no conoce no se tocan.
async function guardarPermisos(ctx, usuarioId, permisos) {
  const marcadas = permisos.filter((p) => p.can_view || p.can_edit);
  const desmarcadas = permisos.filter((p) => !p.can_view && !p.can_edit).map((p) => p.section_key);
  const ahora = new Date().toISOString();
  if (marcadas.length) {
    await ctx.db.rest('user_permissions?on_conflict=user_id,section_key', {
      method: 'POST',
      body: marcadas.map((p) => ({ user_id: usuarioId, section_key: p.section_key, can_view: true, can_edit: p.can_edit, updated_at: ahora })),
      prefer: 'resolution=merge-duplicates,return=minimal',
    });
  }
  if (desmarcadas.length) {
    await ctx.db.rest(`user_permissions?user_id=${eq(usuarioId)}&section_key=in.(${desmarcadas.map(encodeURIComponent).join(',')})`, { method: 'DELETE' });
  }
}

async function guardarRol(ctx, usuarioId, rol, inicio) {
  const fila = { user_id: usuarioId, role: rol };
  if (inicio !== undefined) fila.seccion_inicio = inicio;
  await ctx.db.rest('user_roles?on_conflict=user_id', { method: 'POST', body: fila, prefer: 'resolution=merge-duplicates,return=minimal' });
}

const elegirPreset = (ctx, presetId) => {
  if (presetId == null || presetId === '') return null;
  const p = ctx.presets.find((x) => x.id === presetId);
  if (!p) throw new ErrorPeticion('Ese rol preconfigurado ya no existe. Recarga la lista.', 404);
  return p;
};

// Lo que se marca en el alta o en «Permisos»: un tipo de usuario, un rol preconfigurado o a mano.
function permisosElegidos(ctx, { tipo, presetId, permisos }) {
  if (tipo) {
    const t = ctx.perfil.tipos.find((x) => x.id === tipo);
    if (!t) throw new ErrorPeticion('Ese tipo de usuario no existe en este admin.');
    const completos = permisosCompletos(ctx.perfil, t.permisos);
    return { permisos: completos, rol: rolSegunPermisos(ctx.perfil, completos), inicio: t.inicio };
  }
  const preset = elegirPreset(ctx, presetId);
  if (preset) return { permisos: preset.permissions, rol: preset.base_role };
  const validados = validarPermisos(ctx.perfil, permisos);
  return { permisos: validados, rol: rolAlGuardar(ctx.perfil, validados, ctx.presets) };
}

// ── Acciones ──

export async function crearUsuario(db, opciones, cuerpo) {
  const ctx = await preparar(db, opciones);
  const usuario = String(cuerpo?.usuario ?? '').trim();
  if (!usuario || usuario.length > 64 || !/^[a-zA-Z0-9._]+$/.test(usuario) || usuario.startsWith('.') || usuario.endsWith('.') || usuario.includes('..')) {
    throw new ErrorPeticion('El nombre de usuario solo puede llevar letras, números, puntos y guiones bajos (hasta 64).');
  }
  validarContrasena(cuerpo?.contrasena);
  const eleccion = permisosElegidos(ctx, cuerpo || {});
  const inicio = validarInicio(ctx.perfil, cuerpo?.seccionInicio !== undefined ? cuerpo.seccionInicio : eleccion.inicio);
  const email = `${usuario.toLowerCase()}${DOMINIO}`;

  let creado;
  try {
    creado = await conContextoAuth(ctx, 'crear', { email }, () => ctx.db.auth('admin/users', {
      method: 'POST',
      body: { email, password: cuerpo.contrasena, email_confirm: true, user_metadata: { display_name: usuario } },
    }));
  } catch (error) {
    throw error instanceof ErrorPeticion ? error : errorAuth(error, 'No se ha podido crear el usuario');
  }
  const id = creado?.id || creado?.user?.id;
  if (!id) throw new ErrorPeticion('Su Supabase no ha devuelto el usuario creado. Recarga la lista antes de repetir el alta.', 502);
  ctx.usuario = (x) => (x === id ? { id, email } : null);

  try {
    // Su trigger le pone «staff» y el Dashboard; aquí se deja lo elegido.
    await guardarRol(ctx, id, eleccion.rol, inicio);
    await ctx.db.rest(`user_permissions?user_id=${eq(id)}`, { method: 'DELETE' });
    const marcadas = eleccion.permisos.filter((p) => p.can_view || p.can_edit);
    if (marcadas.length) {
      await ctx.db.rest('user_permissions', { method: 'POST', body: marcadas.map((p) => ({ user_id: id, section_key: p.section_key, can_view: true, can_edit: p.can_edit })), prefer: 'return=minimal' });
    }
  } catch (error) {
    // Como su admin: si no se pueden guardar los accesos, se cancela el alta (o, si ni eso, se bloquea).
    try {
      await conContextoAuth(ctx, 'eliminar', { userId: id }, () => ctx.db.auth(`admin/users/${id}`, { method: 'DELETE' }));
      throw new ErrorPeticion(`No se han podido guardar sus accesos y se ha cancelado el alta. Vuelve a intentarlo. (${error.message})`, 502);
    } catch (cancelar) {
      if (cancelar instanceof ErrorPeticion) throw cancelar;
      await conContextoAuth(ctx, 'actualizar', { userId: id }, () => ctx.db.auth(`admin/users/${id}`, { method: 'PUT', body: { ban_duration: BLOQUEO } })).catch(() => {});
      throw new ErrorPeticion('No se ha podido completar ni cancelar el alta: el usuario ha quedado bloqueado. Revisa sus accesos en la lista antes de desbloquearlo.', 502);
    }
  }

  let aviso = null;
  if (cuerpo?.superAdmin === true) {
    try {
      await rpc(ctx.db, 'establecer_superadmin_panel', { p_user_id: id, p_make_super_admin: true, p_email: email });
    } catch (error) {
      aviso = `Usuario creado, pero no se ha podido hacer super admin: ${error.message}. Vuelve a intentarlo desde la lista.`;
    }
  }
  return { id, usuario, rol: eleccion.rol, aviso };
}

export async function cambiarPermisos(db, opciones, cuerpo) {
  const ctx = await preparar(db, opciones);
  const u = objetivo(ctx, cuerpo?.usuarioId);
  const eleccion = permisosElegidos(ctx, cuerpo || {});
  const inicio = cuerpo && Object.hasOwn(cuerpo, 'seccionInicio') ? validarInicio(ctx.perfil, cuerpo.seccionInicio) : undefined;
  await guardarPermisos(ctx, u.id, eleccion.permisos);
  await guardarRol(ctx, u.id, eleccion.rol, inicio);
  return { id: u.id, rol: eleccion.rol };
}

export async function cambiarContrasena(db, opciones, cuerpo) {
  const ctx = await preparar(db, opciones);
  const u = objetivo(ctx, cuerpo?.usuarioId);
  validarContrasena(cuerpo?.contrasena);
  if (ctx.superIds.has(u.id)) throw new ErrorPeticion('La contraseña de un super admin no se cambia desde aquí: tiene que usar su propia recuperación de contraseña (o quítale antes el super admin).', 403);
  try {
    await conContextoAuth(ctx, 'actualizar', { userId: u.id }, () => ctx.db.auth(`admin/users/${u.id}`, { method: 'PUT', body: { password: cuerpo.contrasena } }));
  } catch (error) {
    throw error instanceof ErrorPeticion ? error : errorAuth(error, 'No se ha podido cambiar la contraseña');
  }
  return { id: u.id };
}

export async function cambiarBloqueo(db, opciones, cuerpo) {
  const ctx = await preparar(db, opciones);
  const u = objetivo(ctx, cuerpo?.usuarioId);
  if (typeof cuerpo?.bloquear !== 'boolean') throw new ErrorPeticion('Indica si hay que bloquearlo o desbloquearlo.');
  if (cuerpo.bloquear && ctx.superIds.has(u.id)) throw new ErrorPeticion('Quítale antes el super admin para poder bloquearlo.');
  try {
    // Su base, al cambiar banned_until, cierra sus sesiones y avisa a sus pantallas abiertas.
    await conContextoAuth(ctx, 'actualizar', { userId: u.id }, () => ctx.db.auth(`admin/users/${u.id}`, { method: 'PUT', body: { ban_duration: cuerpo.bloquear ? BLOQUEO : 'none' } }));
  } catch (error) {
    throw error instanceof ErrorPeticion ? error : errorAuth(error, 'No se ha podido cambiar el acceso');
  }
  return { id: u.id, bloqueado: cuerpo.bloquear };
}

export async function cambiarSuperAdmin(db, opciones, cuerpo) {
  const ctx = await preparar(db, opciones);
  const u = objetivo(ctx, cuerpo?.usuarioId);
  if (typeof cuerpo?.activar !== 'boolean') throw new ErrorPeticion('Indica si se le da o se le quita el super admin.');
  if (!cuerpo.activar && u.id === ctx.actor.id) {
    throw new ErrorPeticion(`Los cambios que haces desde OficiosOsIA se apuntan en su auditoría a nombre de ${nombreUsuario(u)}: no se le puede quitar el super admin desde aquí.`);
  }
  if (cuerpo.activar && bloqueadoAuth(u)) throw new ErrorPeticion('Desbloquéalo antes de hacerlo super admin.');
  if (!u.email) throw new ErrorPeticion('Ese usuario no tiene correo y su admin no deja hacerlo super admin.');
  try {
    await rpc(ctx.db, 'establecer_superadmin_panel', { p_user_id: u.id, p_make_super_admin: cuerpo.activar, p_email: u.email });
  } catch (error) {
    if (!(error instanceof ErrorCliente)) throw error;
    if (error.codigo === 'P0002') throw new ErrorPeticion('El usuario ya no existe. Recarga la lista.', 404);
    if (error.codigo === '22023') throw new ErrorPeticion('Desbloquéalo antes de hacerlo super admin.');
    if (error.codigo === '23514') throw new ErrorPeticion('Tiene que quedar al menos un super admin.', 409);
    throw new ErrorPeticion(`No se ha podido cambiar el super admin. No se ha cambiado nada. (${error.message})`, 502);
  }
  return { id: u.id, superAdmin: cuerpo.activar };
}

export async function borrarUsuario(db, opciones, cuerpo) {
  const ctx = await preparar(db, opciones);
  const u = objetivo(ctx, cuerpo?.usuarioId);
  if (ctx.superIds.has(u.id)) throw new ErrorPeticion('A un super admin no se le puede borrar: quítale antes el super admin.');
  try {
    await conContextoAuth(ctx, 'eliminar', { userId: u.id }, () => ctx.db.auth(`admin/users/${u.id}`, { method: 'DELETE' }));
  } catch (error) {
    throw error instanceof ErrorPeticion ? error : errorAuth(error, 'No se ha podido borrar el usuario');
  }
  return { id: u.id, borrado: true };
}

// Roles preconfigurados (tabla user_role_presets): crear, cambiar y borrar.
export async function guardarPreset(db, opciones, cuerpo) {
  const ctx = await preparar(db, opciones);
  const nombre = String(cuerpo?.nombre ?? '').trim();
  if (!nombre || nombre.length > 60) throw new ErrorPeticion('Ponle un nombre al rol (hasta 60 caracteres).');
  const permisos = validarPermisos(ctx.perfil, cuerpo?.permisos);
  const rol = cuerpo?.rol == null || cuerpo.rol === '' ? rolSegunPermisos(ctx.perfil, permisos) : cuerpo.rol;
  if (!ROLES.includes(rol)) throw new ErrorPeticion('El rol base tiene que ser Admin, Manager o Staff.');
  if (ctx.presets.some((p) => p.name.toLowerCase() === nombre.toLowerCase() && p.id !== cuerpo?.id)) throw new ErrorPeticion('Ya hay un rol con ese nombre.', 409);
  const fila = { name: nombre, base_role: rol, permissions: permisos.filter((p) => p.can_view || p.can_edit), updated_at: new Date().toISOString() };
  if (cuerpo?.id) {
    elegirPreset(ctx, cuerpo.id);
    const [cambiado] = await ctx.db.rest(`user_role_presets?id=${eq(cuerpo.id)}&select=id`, { method: 'PATCH', body: fila, prefer: 'return=representation' });
    if (!cambiado) throw new ErrorPeticion('Ese rol preconfigurado ya no existe. Recarga la lista.', 404);
    return { id: cambiado.id };
  }
  const [creado] = await ctx.db.rest('user_role_presets?select=id', { method: 'POST', body: { ...fila, created_by: ctx.actor.id }, prefer: 'return=representation' });
  return { id: creado?.id };
}

export async function borrarPreset(db, opciones, cuerpo) {
  const ctx = await preparar(db, opciones);
  elegirPreset(ctx, cuerpo?.id);
  await ctx.db.rest(`user_role_presets?id=${eq(cuerpo.id)}`, { method: 'DELETE' });
  return { id: cuerpo.id, borrado: true };
}

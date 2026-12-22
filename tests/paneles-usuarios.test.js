// Paneles › Usuarios: la gestión de usuarios del admin de cada cliente con las reglas de su Super
// Admin. La base del cliente se simula en memoria con lo justo de PostgREST, sus RPC y Auth.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCliente } from '../lib/clientes.js';
import {
  borrarPreset, borrarUsuario, cambiarBloqueo, cambiarContrasena, cambiarPermisos, cambiarSuperAdmin, crearUsuario,
  elegirActor, guardarPreset, leerUsuarios, permisosCompletos, rolSegunPermisos, validarPermisos,
} from '../lib/paneles-usuarios.js';
import { PERFILES, perfilDe } from '../lib/perfiles-paneles.js';

const PABLO = '11111111-1111-4111-8111-111111111111';
const DUENO = '22222222-2222-4222-8222-222222222222';
const ANA = '33333333-3333-4333-8333-333333333333';
const CASA = { cliente: { prefijo: 'CASATOMAS', nombre: 'Casa Tomás' }, panel: 'Pablo' };
const CRISTAL = { cliente: { prefijo: 'CRISTALERIABV', nombre: 'Cristalería BV' }, panel: 'Pablo' };

function baseFalsa({ sinAuditoria = false } = {}) {
  const datos = {
    usuarios: [
      { id: DUENO, email: 'dueno@casatomas.es', created_at: '2026-01-01T00:00:00Z', user_metadata: {} },
      { id: PABLO, email: 'pablo@oficiososia.com', created_at: '2026-02-01T00:00:00Z', user_metadata: { display_name: 'Pablo' } },
      { id: ANA, email: 'ana@staff.local', created_at: '2026-03-01T00:00:00Z', user_metadata: { display_name: 'ana' } },
    ],
    user_roles: [{ user_id: DUENO, role: 'admin', seccion_inicio: null }, { user_id: PABLO, role: 'admin', seccion_inicio: null }, { user_id: ANA, role: 'staff', seccion_inicio: null }],
    super_admins: [{ user_id: DUENO, email: 'dueno@casatomas.es' }, { user_id: PABLO, email: 'pablo@oficiososia.com' }],
    user_permissions: [
      { user_id: ANA, section_key: 'dashboard', can_view: true, can_edit: false },
      { user_id: ANA, section_key: 'trabajadores', can_view: true, can_edit: false },
    ],
    user_role_presets: [{ id: 'p1', name: 'Cocina', base_role: 'staff', permissions: [{ section_key: 'reservas', can_view: true, can_edit: false }] }],
    audit_auth_context: [],
  };
  const llamadas = [];
  const filtro = (ruta) => new URLSearchParams(ruta.split('?')[1] || '');
  const tabla = (ruta) => ruta.split('?')[0];
  const db = {
    llamadas,
    datos,
    async rest(ruta, { method = 'GET', body } = {}) {
      llamadas.push({ tipo: 'rest', ruta, method, body });
      const t = tabla(ruta);
      const q = filtro(ruta);
      if (t === 'rpc/preparar_contexto_auditoria_auth') {
        if (sinAuditoria) throw new ErrorCliente(404, 'Could not find the function', 'PGRST202');
        const id = `ctx-${datos.audit_auth_context.length + 1}`;
        datos.audit_auth_context.push({ id, ...body });
        return id;
      }
      if (t === 'rpc/establecer_superadmin_panel') {
        if (body.p_make_super_admin) datos.super_admins.push({ user_id: body.p_user_id, email: body.p_email });
        else {
          if (datos.super_admins.length === 1) throw new ErrorCliente(400, 'Debe quedar al menos un superadmin', '23514');
          datos.super_admins = datos.super_admins.filter((s) => s.user_id !== body.p_user_id);
        }
        return null;
      }
      if (!(t in datos)) throw new ErrorCliente(404, `relation "public.${t}" does not exist`);
      const coincide = (f) => [...q.entries()].every(([k, v]) => {
        if (['select', 'order', 'on_conflict'].includes(k)) return true;
        if (v.startsWith('eq.')) return String(f[k]) === decodeURIComponent(v.slice(3));
        if (v.startsWith('in.(')) return v.slice(4, -1).split(',').map(decodeURIComponent).includes(f[k]);
        return true;
      });
      if (method === 'GET') return datos[t].filter(coincide).map((f) => ({ ...f }));
      if (method === 'DELETE') {
        datos[t] = datos[t].filter((f) => !coincide(f));
        return null;
      }
      if (method === 'PATCH') {
        const filas = datos[t].filter(coincide);
        filas.forEach((f) => Object.assign(f, body));
        return filas;
      }
      if (method === 'POST') {
        const claves = (q.get('on_conflict') || '').split(',').filter(Boolean);
        const nuevas = (Array.isArray(body) ? body : [body]).map((fila) => {
          const existente = claves.length ? datos[t].find((f) => claves.every((k) => f[k] === fila[k])) : null;
          if (existente) return Object.assign(existente, fila);
          const nueva = { id: fila.id || `id-${Math.random().toString(16).slice(2)}`, ...fila };
          datos[t].push(nueva);
          return nueva;
        });
        return nuevas;
      }
      throw new Error(`Sin simular: ${method} ${ruta}`);
    },
    async auth(ruta, { method = 'GET', body } = {}) {
      llamadas.push({ tipo: 'auth', ruta, method, body });
      if (method === 'GET' && ruta.startsWith('admin/users?')) return { users: datos.usuarios.map((u) => ({ ...u })) };
      if (method === 'POST' && ruta === 'admin/users') {
        if (datos.usuarios.some((u) => u.email === body.email)) throw new ErrorCliente(422, 'A user with this email address has already been registered', 'email_exists');
        const u = { id: '44444444-4444-4444-8444-444444444444', email: body.email, created_at: '2026-12-17T00:00:00Z', user_metadata: body.user_metadata };
        datos.usuarios.push(u);
        datos.user_roles.push({ user_id: u.id, role: 'staff' });
        datos.user_permissions.push({ user_id: u.id, section_key: 'dashboard', can_view: true, can_edit: false });
        return u;
      }
      const id = ruta.split('/')[2];
      const u = datos.usuarios.find((x) => x.id === id);
      if (!u) throw new ErrorCliente(404, 'User not found', 'user_not_found');
      if (method === 'PUT') {
        if (body.ban_duration) u.banned_until = body.ban_duration === 'none' ? null : '2126-01-01T00:00:00Z';
        if (body.password) u.password = body.password;
        return u;
      }
      if (method === 'DELETE') {
        datos.usuarios = datos.usuarios.filter((x) => x.id !== id);
        return {};
      }
      throw new Error(`Sin simular: ${method} ${ruta}`);
    },
  };
  return db;
}

const permisosDe = (db, id) => db.datos.user_permissions.filter((p) => p.user_id === id).map(({ section_key, can_view, can_edit }) => ({ section_key, can_view, can_edit }));

test('perfilDe reconoce cada admin por su nombre o su prefijo', () => {
  assert.equal(perfilDe({ nombre: 'Casa Tomás' }).id, 'casatomas');
  assert.equal(perfilDe({ prefijo: 'CRISTALERIABV' }).id, 'cristaleriabv');
  assert.equal(perfilDe({ github_repo: 'restcasatomascrevillent/admin-casatomas' }).id, 'casatomas');
  assert.equal(perfilDe({ nombre: 'Otro' }), null);
});

test('las reglas de permisos son las de su admin', () => {
  const p = PERFILES.casatomas;
  // Un solo interruptor: nunca guarda «Puede editar».
  const subida = validarPermisos(p, [{ section_key: 'facturas_subida', can_view: true, can_edit: true }]);
  assert.deepEqual(subida.find((x) => x.section_key === 'facturas_subida'), { section_key: 'facturas_subida', can_view: true, can_edit: false });
  // «Reservas · Crear» enciende «Ver» en Reservas.
  const crear = validarPermisos(p, [{ section_key: 'reservas_crear', can_view: true, can_edit: false }]);
  assert.equal(crear.find((x) => x.section_key === 'reservas').can_view, true);
  // «Reservas · Configuración» solo vale con «Editar».
  const conf = validarPermisos(p, [{ section_key: 'reservas_configuracion', can_view: true, can_edit: false }]);
  assert.deepEqual(conf.find((x) => x.section_key === 'reservas_configuracion'), { section_key: 'reservas_configuracion', can_view: false, can_edit: false });
  // Secciones que no son de este admin: fuera.
  assert.throws(() => validarPermisos(p, [{ section_key: 'presupuestos', can_view: true }]), /no son válidos/);
  // Rol según permisos.
  assert.equal(rolSegunPermisos(p, []), 'staff');
  assert.equal(rolSegunPermisos(p, [{ section_key: 'cheques', can_view: true, can_edit: true }]), 'manager');
  const todo = p.secciones.filter((s) => !s.fueraDelRol).map((s) => ({ section_key: s.clave, can_view: true, can_edit: true }));
  assert.equal(rolSegunPermisos(p, todo), 'admin');
  assert.equal(permisosCompletos(PERFILES.cristaleriabv, []).length, PERFILES.cristaleriabv.secciones.length);
});

test('leerUsuarios: perfil, usuarios con su tipo y rol, presets y actor', async () => {
  const db = baseFalsa();
  db.datos.user_permissions.push({ user_id: DUENO, section_key: 'reservas', can_view: true, can_edit: false });
  const r = await leerUsuarios(db, CASA);
  assert.equal(r.perfil.id, 'casatomas');
  assert.equal(r.usuarios.length, 3);
  const ana = r.usuarios.find((u) => u.id === ANA);
  assert.equal(ana.usuario, 'ana');
  assert.equal(ana.interno, true);
  assert.deepEqual(ana.otros, ['trabajadores']);
  assert.equal(r.usuarios.find((u) => u.id === DUENO).preset, 'p1');
  assert.equal(r.actor.id, PABLO);
  assert.equal(r.presets.length, 1);
});

test('el actor es el super admin que se llama como quien está en el panel; si no, el más antiguo', () => {
  const usuarios = baseFalsa().datos.usuarios;
  const supers = new Set([DUENO, PABLO]);
  assert.equal(elegirActor(usuarios, supers, 'Pablo').id, PABLO);
  assert.equal(elegirActor(usuarios, supers, 'Miguel').id, DUENO);
  assert.equal(elegirActor(usuarios, new Set(), 'Pablo'), null);
});

test('alta con un tipo de usuario: usuario@staff.local, permisos del tipo, rol y pantalla de inicio, con su auditoría', async () => {
  const db = baseFalsa();
  const r = await crearUsuario(db, CASA, { usuario: 'Barra.1', contrasena: 'una-clave-larga', tipo: 'reservas' });
  assert.equal(r.rol, 'staff');
  const nuevo = db.datos.usuarios.find((u) => u.id === r.id);
  assert.equal(nuevo.email, 'barra.1@staff.local');
  assert.deepEqual(permisosDe(db, r.id).map((p) => p.section_key).sort(), ['reservas', 'reservas_crear']);
  assert.equal(db.datos.user_roles.find((f) => f.user_id === r.id).seccion_inicio, 'reservas');
  const ctx = db.llamadas.find((l) => l.ruta === 'rpc/preparar_contexto_auditoria_auth');
  assert.equal(ctx.body.p_actor_id, PABLO);
  assert.equal(ctx.body.p_email, 'barra.1@staff.local');
  assert.equal(db.datos.audit_auth_context.length, 0, 'el contexto se limpia después');
});

test('alta: valida usuario, contraseña y nombres repetidos, y puede hacerlo super admin', async () => {
  const db = baseFalsa();
  await assert.rejects(crearUsuario(db, CASA, { usuario: 'con espacio', contrasena: 'una-clave-larga', permisos: [] }), /letras, números/);
  await assert.rejects(crearUsuario(db, CASA, { usuario: 'corto', contrasena: 'corta', permisos: [] }), /al menos 10/);
  await assert.rejects(crearUsuario(db, CASA, { usuario: 'ana', contrasena: 'una-clave-larga', permisos: [] }), /ya está registrado/);
  const r = await crearUsuario(db, CASA, { usuario: 'jefe', contrasena: 'una-clave-larga', permisos: [{ section_key: 'cheques', can_view: true, can_edit: true }], superAdmin: true });
  assert.equal(r.rol, 'manager');
  assert.equal(r.aviso, null);
  assert.ok(db.datos.super_admins.some((s) => s.user_id === r.id));
});

test('alta: si no se pueden guardar los accesos, se cancela', async () => {
  const db = baseFalsa();
  const rest = db.rest;
  db.rest = async (ruta, opciones) => {
    if (ruta.startsWith('user_roles') && opciones?.method === 'POST') throw new ErrorCliente(500, 'fallo');
    return rest(ruta, opciones);
  };
  await assert.rejects(crearUsuario(db, CASA, { usuario: 'nuevo', contrasena: 'una-clave-larga', permisos: [] }), /se ha cancelado el alta/);
  assert.equal(db.datos.usuarios.some((u) => u.email === 'nuevo@staff.local'), false);
});

test('permisos: guarda lo marcado, quita lo desmarcado, respeta secciones desconocidas y recalcula el rol', async () => {
  const db = baseFalsa();
  const r = await cambiarPermisos(db, CASA, {
    usuarioId: ANA,
    permisos: [{ section_key: 'facturas', can_view: true, can_edit: true }, { section_key: 'dashboard', can_view: false, can_edit: false }],
    seccionInicio: 'facturas',
  });
  assert.equal(r.rol, 'manager');
  const suyos = permisosDe(db, ANA);
  assert.deepEqual(suyos.map((p) => p.section_key).sort(), ['facturas', 'trabajadores']);
  assert.equal(db.datos.user_roles.find((f) => f.user_id === ANA).seccion_inicio, 'facturas');
  // Con un rol preconfigurado: sus permisos y su rol.
  await cambiarPermisos(db, CASA, { usuarioId: ANA, presetId: 'p1' });
  assert.deepEqual(permisosDe(db, ANA).map((p) => p.section_key).sort(), ['reservas', 'trabajadores']);
  await assert.rejects(cambiarPermisos(db, CASA, { usuarioId: ANA, permisos: [], seccionInicio: 'presupuestos' }), /no existe en este admin/);
});

test('contraseña: mínimo 10 y nunca la de un super admin', async () => {
  const db = baseFalsa();
  await cambiarContrasena(db, CASA, { usuarioId: ANA, contrasena: 'otra-clave-larga' });
  assert.equal(db.datos.usuarios.find((u) => u.id === ANA).password, 'otra-clave-larga');
  await assert.rejects(cambiarContrasena(db, CASA, { usuarioId: DUENO, contrasena: 'otra-clave-larga' }), /super admin/);
  await assert.rejects(cambiarContrasena(db, CASA, { usuarioId: ANA, contrasena: 'corta' }), /al menos 10/);
});

test('bloqueo con banned_until (no solo la marca) y nunca a un super admin', async () => {
  const db = baseFalsa();
  await cambiarBloqueo(db, CASA, { usuarioId: ANA, bloquear: true });
  assert.ok(db.datos.usuarios.find((u) => u.id === ANA).banned_until);
  const r = await leerUsuarios(db, CASA);
  assert.equal(r.usuarios.find((u) => u.id === ANA).bloqueado, true);
  await assert.rejects(cambiarSuperAdmin(db, CASA, { usuarioId: ANA, activar: true }), /Desbloquéalo/);
  await cambiarBloqueo(db, CASA, { usuarioId: ANA, bloquear: false });
  assert.equal(db.datos.usuarios.find((u) => u.id === ANA).banned_until, null);
  await assert.rejects(cambiarBloqueo(db, CASA, { usuarioId: DUENO, bloquear: true }), /super admin/);
});

test('super admin: dar y quitar, sin quitárselo a quien firma ni dejar cero', async () => {
  const db = baseFalsa();
  await cambiarSuperAdmin(db, CASA, { usuarioId: ANA, activar: true });
  assert.ok(db.datos.super_admins.some((s) => s.user_id === ANA));
  await cambiarSuperAdmin(db, CASA, { usuarioId: ANA, activar: false });
  assert.equal(db.datos.super_admins.some((s) => s.user_id === ANA), false);
  await assert.rejects(cambiarSuperAdmin(db, CASA, { usuarioId: PABLO, activar: false }), /a nombre de Pablo/);
  await cambiarSuperAdmin(db, CASA, { usuarioId: DUENO, activar: false });
  assert.deepEqual(db.datos.super_admins.map((s) => s.user_id), [PABLO]);
});

test('borrar: nunca a un super admin', async () => {
  const db = baseFalsa();
  await assert.rejects(borrarUsuario(db, CASA, { usuarioId: DUENO }), /quítale antes/);
  await borrarUsuario(db, CASA, { usuarioId: ANA });
  assert.equal(db.datos.usuarios.some((u) => u.id === ANA), false);
  await assert.rejects(borrarUsuario(db, CASA, { usuarioId: ANA }), /ya no existe/);
});

test('roles preconfigurados: crear, cambiar y borrar', async () => {
  const db = baseFalsa();
  const { id } = await guardarPreset(db, CASA, { nombre: 'Encargado', permisos: [{ section_key: 'reservas', can_view: true, can_edit: true }] });
  const creado = db.datos.user_role_presets.find((p) => p.id === id);
  assert.equal(creado.base_role, 'manager');
  assert.equal(creado.created_by, PABLO);
  await assert.rejects(guardarPreset(db, CASA, { nombre: 'cocina', permisos: [] }), /Ya hay un rol/);
  await guardarPreset(db, CASA, { id, nombre: 'Encargado', rol: 'staff', permisos: [] });
  assert.equal(creado.base_role, 'staff');
  await borrarPreset(db, CASA, { id });
  assert.equal(db.datos.user_role_presets.some((p) => p.id === id), false);
});

test('un admin sin la auditoría de Auth también funciona, y Cristalería tiene sus secciones', async () => {
  const db = baseFalsa({ sinAuditoria: true });
  await cambiarContrasena(db, CRISTAL, { usuarioId: ANA, contrasena: 'otra-clave-larga' });
  const r = await leerUsuarios(db, CRISTAL);
  assert.equal(r.perfil.id, 'cristaleriabv');
  assert.ok(r.perfil.secciones.some((s) => s.clave === 'presupuestos'));
  assert.deepEqual(r.perfil.tipos, []);
});

test('un admin desconocido saca las secciones de lo que hay guardado', async () => {
  const db = baseFalsa();
  const r = await leerUsuarios(db, { cliente: { nombre: 'Otro' }, panel: 'Pablo' });
  assert.equal(r.perfil.generico, true);
  assert.deepEqual(r.perfil.secciones.map((s) => s.clave).sort(), ['dashboard', 'reservas', 'trabajadores']);
});

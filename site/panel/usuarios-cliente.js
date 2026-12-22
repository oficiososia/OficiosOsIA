// Paneles › Usuarios: los usuarios del admin de un cliente, gestionados desde OficiosOsIA igual que
// en la pantalla «Usuarios» de su Super Admin: alta con tipo de usuario, rol preconfigurado o
// permisos a mano, permisos por sección («Ver» y «Puede editar»), pantalla al entrar, contraseña,
// bloqueo, super admin, baja y roles preconfigurados. El servidor aplica las mismas reglas que su
// admin (lib/paneles-usuarios.js); aquí solo se ayudan a marcar bien las casillas.
import { api, escapar } from './util.js';

const NOMBRE_ROL = { admin: 'Admin', manager: 'Manager', staff: 'Staff' };
const MANUAL = 'manual';

let estado = null; // { contenedor, cliente, vigente, datos }

const fecha = (iso, conHora = true) => (iso
  ? new Date(iso).toLocaleString('es-ES', conHora ? { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short', year: 'numeric' })
  : '—');

function pedir(accion, extra = {}) {
  const { cliente } = estado;
  return api('/api/clientes', { method: 'POST', body: { accion, credenciales: cliente.credenciales, cliente: { prefijo: cliente.prefijo, nombre: cliente.nombre }, ...extra } });
}

// ── Permisos en el navegador (lo mismo que hace el servidor, para que las casillas digan la verdad) ──

const secciones = () => estado.datos.perfil.secciones;
const seccion = (clave) => secciones().find((s) => s.clave === clave);

function completos(origen = []) {
  return secciones().map((s) => {
    const g = origen.find((p) => p.section_key === s.clave);
    const editar = Boolean(g?.can_edit);
    const ver = Boolean(g?.can_view) || editar;
    if (s.interruptor) return { section_key: s.clave, can_view: ver, can_edit: false };
    if (s.soloEdicion) return { section_key: s.clave, can_view: editar, can_edit: editar };
    return { section_key: s.clave, can_view: ver, can_edit: editar };
  });
}

const iguales = (a, b) => {
  const pa = completos(a);
  const pb = completos(b);
  return pa.every((p, i) => p.can_view === pb[i].can_view && p.can_edit === pb[i].can_edit);
};

function rolSegun(permisos) {
  const p = completos(permisos);
  const cuentan = p.filter((x) => !seccion(x.section_key)?.fueraDelRol);
  if (cuentan.length && cuentan.every((x) => x.can_edit)) return 'admin';
  return p.some((x) => x.can_edit) ? 'manager' : 'staff';
}

// Lo que dice una casilla al cambiarla, con las reglas de cada sección.
function cambiar(permisos, clave, campo, valor) {
  const s = seccion(clave);
  const dependientes = secciones().filter((x) => x.necesitaVer === clave).map((x) => x.clave);
  return permisos.map((p) => {
    if (p.section_key === clave) {
      if (s.interruptor) return { ...p, can_view: valor, can_edit: false };
      if (s.soloEdicion) return { ...p, can_view: valor, can_edit: valor };
      if (campo === 'ver') return { ...p, can_view: valor, can_edit: valor && p.can_edit };
      return { ...p, can_edit: valor, can_view: valor || p.can_view };
    }
    if (valor && s.necesitaVer === p.section_key) return { ...p, can_view: true };
    const quitaVer = !valor && (campo === 'ver' || s.soloEdicion || s.interruptor);
    if (quitaVer && dependientes.includes(p.section_key)) return { ...p, can_view: false, can_edit: false };
    return p;
  });
}

function tablaPermisos(permisos, { soloLectura = false } = {}) {
  const casilla = (clave, campo, marcada, etiqueta) => `<label class="permiso__casilla"><input type="checkbox" data-permiso="${escapar(clave)}" data-campo="${campo}"${marcada ? ' checked' : ''}${soloLectura ? ' disabled' : ''}> ${escapar(etiqueta)}</label>`;
  return `<div class="permisos" role="group" aria-label="Permisos por sección">${secciones().map((s) => {
    const p = permisos.find((x) => x.section_key === s.clave) || { can_view: false, can_edit: false };
    let casillas;
    if (s.interruptor) casillas = casilla(s.clave, 'ver', p.can_view, s.interruptor);
    else if (s.soloEdicion) casillas = casilla(s.clave, 'editar', p.can_edit, 'Puede editar');
    else casillas = casilla(s.clave, 'ver', p.can_view, 'Ver') + casilla(s.clave, 'editar', p.can_edit, 'Puede editar');
    return `<div class="permiso"><div class="permiso__nombre"><strong>${escapar(s.nombre)}</strong>${s.ayuda ? `<small>${escapar(`${s.interruptor || 'Editar'}: ${s.ayuda}`)}</small>` : ''}</div>
      <div class="permiso__casillas">${casillas}</div></div>`;
  }).join('')}</div>`;
}

// ── Lista ──

const nombreAcceso = (u) => {
  const { perfil, presets } = estado.datos;
  const tipo = perfil.tipos.find((t) => t.id === u.tipo);
  if (tipo) return `Tipo ${tipo.nombre}`;
  const preset = (presets || []).find((p) => p.id === u.preset);
  return preset ? preset.name : 'A mano';
};

function resumenPermisos(u) {
  if (u.superAdmin) return 'Todas (super admin)';
  const activas = u.permisos.filter((p) => p.can_view || p.can_edit);
  if (!activas.length) return 'Ninguna';
  return activas.map((p) => `${seccion(p.section_key)?.nombre || p.section_key}${p.can_edit ? ' ✎' : ''}`).join(' · ');
}

function htmlLista() {
  const { usuarios, actor, perfil, presets } = estado.datos;
  const inicio = (clave) => perfil.inicio.find((o) => o.clave === clave)?.titulo || clave;
  const filas = usuarios.map((u) => `<tr data-usuario="${escapar(u.id)}">
      <td><strong>${escapar(u.usuario)}</strong>${u.interno ? '' : `<br><small>${escapar(u.email)}</small>`}</td>
      <td data-etiqueta="Rol">${u.superAdmin ? '<span class="estado estado--en-curso">Super admin</span><br>' : ''}${escapar(NOMBRE_ROL[u.rol] || '—')}<br><small>${escapar(nombreAcceso(u))}</small></td>
      <td class="usuarios-cliente__permisos" data-etiqueta="Permisos"><small>${escapar(resumenPermisos(u))}</small>${u.otros.length ? `<br><small title="Permisos guardados de secciones que no se dan desde Usuarios (de módulos antiguos o solo del super admin). Se conservan tal cual.">Además: ${escapar(u.otros.join(', '))}</small>` : ''}</td>
      <td data-etiqueta="Al entrar"><small>${u.seccionInicio ? escapar(inicio(u.seccionInicio)) : 'Lo de siempre'}</small></td>
      <td data-etiqueta="Último acceso"><small>${fecha(u.ultimoAcceso)}</small>${u.bloqueado ? '<br><span class="estado estado--dudas">Bloqueado</span>' : ''}</td>
      <td class="usuarios-cliente__acciones">
        <button type="button" class="btn btn--ghost btn--mini" data-accion="permisos">Permisos</button>
        <details class="menu-usuario"><summary class="btn btn--ghost btn--mini" aria-label="Más acciones de ${escapar(u.usuario)}">⋯</summary><div class="menu-usuario__lista">
          ${u.superAdmin ? '' : '<button type="button" data-accion="contrasena">Cambiar contraseña</button>'}
          ${u.superAdmin ? '' : `<button type="button" data-accion="bloqueo">${u.bloqueado ? 'Desbloquear' : 'Bloquear acceso'}</button>`}
          ${u.bloqueado ? '' : `<button type="button" data-accion="superadmin">${u.superAdmin ? 'Quitar super admin' : 'Hacer super admin'}</button>`}
          ${u.superAdmin ? '' : '<button type="button" class="peligro" data-accion="borrar">Borrar usuario</button>'}
        </div></details>
      </td></tr>`).join('');
  return `<div class="usuarios-cliente__barra">
      <button type="button" class="btn btn--amber btn--mini" data-accion="nuevo">＋ Usuario</button>
      ${presets === null ? '' : `<button type="button" class="btn btn--ghost btn--mini" data-accion="presets">Roles preconfigurados (${presets.length})</button>`}
      <span class="usuarios-cliente__cuenta">${usuarios.length} usuario${usuarios.length === 1 ? '' : 's'}</span>
    </div>
    ${perfil.generico ? '<div class="aviso">El panel aún no conoce las secciones de este admin: salen con su nombre interno, a partir de lo que tiene guardado.</div>' : ''}
    ${usuarios.length ? `<div class="usuarios-cliente__tabla"><table class="tabla-cliente usuarios-cliente">
      <thead><tr><th>Usuario</th><th>Rol</th><th>Permisos</th><th>Al entrar</th><th>Último acceso</th><th></th></tr></thead>
      <tbody>${filas}</tbody></table></div>` : '<p class="cliente__vacio">Este admin no tiene usuarios.</p>'}
    <p class="cliente__nota">${actor ? `Los cambios quedan en su auditoría a nombre de <strong>${escapar(actor.usuario)}</strong>, con origen «oficiososia-panel».` : 'Este admin no tiene ningún super admin activo: hasta que lo tenga no se pueden hacer cambios.'}
      ✎ = puede editar. A un super admin no se le bloquea, ni se le cambia la contraseña, ni se le borra: antes hay que quitarle el super admin.</p>`;
}

// `vigente()` dice si la vista sigue siendo esta (si se ha cambiado de sección o de cliente mientras
// se leía, no se pinta encima).
export async function pintarUsuariosCliente(contenedor, cliente, vigente = () => true) {
  if (!cliente) {
    contenedor.innerHTML = '<div class="aviso">Ese cliente no está en el .env cargado.</div>';
    return;
  }
  const yo = { contenedor, cliente, vigente, datos: null };
  estado = yo;
  contenedor.innerHTML = '<p class="cargando">Leyendo sus usuarios…</p>';
  contenedor.setAttribute('aria-busy', 'true');
  try {
    const datos = await pedir('usuarios.leer');
    if (estado !== yo || !vigente()) return;
    estado.datos = datos;
    contenedor.innerHTML = `<div class="usuarios-cliente__vista">${htmlLista()}</div>`;
    const vistaUsuarios = contenedor.querySelector('.usuarios-cliente__vista');
    vistaUsuarios.addEventListener('click', alPulsar);
    // Un solo menú «⋯» abierto a la vez.
    vistaUsuarios.addEventListener('toggle', (e) => {
      if (e.target.open) vistaUsuarios.querySelectorAll('details[open]').forEach((d) => { if (d !== e.target) d.open = false; });
    }, true);
  } catch (error) {
    if (estado !== yo || !vigente()) return;
    contenedor.innerHTML = `<div class="aviso"><strong>No se han podido leer sus usuarios.</strong> ${escapar(error.message)}</div>`;
  } finally {
    if (estado === yo) contenedor.setAttribute('aria-busy', 'false');
  }
}

const recargar = () => (estado.vigente() ? pintarUsuariosCliente(estado.contenedor, estado.cliente, estado.vigente) : null);

async function alPulsar(e) {
  const boton = e.target.closest('[data-accion]');
  if (!boton) return;
  const accion = boton.dataset.accion;
  boton.closest('details')?.removeAttribute('open');
  if (accion === 'nuevo') return abrirUsuario(null);
  if (accion === 'presets') return abrirPresets();
  const u = estado.datos.usuarios.find((x) => x.id === boton.closest('[data-usuario]')?.dataset.usuario);
  if (!u) return;
  if (accion === 'permisos') return abrirUsuario(u);
  if (accion === 'contrasena') return abrirContrasena(u);
  const preguntas = {
    bloqueo: u.bloqueado ? `¿Desbloquear a ${u.usuario}? Podrá volver a entrar en su admin.` : `¿Bloquear a ${u.usuario}? Se cierran sus sesiones y no podrá entrar hasta que lo desbloquees. No se borra nada suyo.`,
    superadmin: u.superAdmin ? `¿Quitar el super admin a ${u.usuario}? Seguirá con los permisos que tenga marcados.` : `¿Hacer super admin a ${u.usuario}? Podrá verlo y cambiarlo todo en su admin, también los usuarios.`,
    borrar: `¿Borrar a ${u.usuario}? No se puede deshacer: su cuenta desaparece y tendría que darse de alta otra vez.`,
  };
  if (!preguntas[accion] || !confirm(preguntas[accion])) return;
  const cuerpo = accion === 'bloqueo' ? { bloquear: !u.bloqueado } : accion === 'superadmin' ? { activar: !u.superAdmin } : {};
  boton.disabled = true;
  try {
    await pedir(`usuarios.${accion}`, { usuarioId: u.id, ...cuerpo });
    await recargar();
  } catch (error) {
    alert(error.message);
    boton.disabled = false;
  }
}

// ── Diálogos ──

function dialogo(html, { ancho = false } = {}) {
  const d = document.createElement('dialog');
  d.className = `dialogo${ancho ? ' dialogo--ancho' : ''} dialogo-usuarios`;
  d.innerHTML = html;
  document.body.append(d);
  d.addEventListener('close', () => d.remove());
  d.querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', () => d.close()));
  d.showModal();
  return d;
}

const cabecera = (titulo) => `<div class="dialogo__cabecera"><h2>${escapar(titulo)}</h2><button type="button" class="dialogo__cerrar" data-cerrar aria-label="Cerrar">×</button></div>`;

function opcionesAcceso(elegida) {
  const { perfil, presets } = estado.datos;
  const op = (valor, texto) => `<option value="${escapar(valor)}"${valor === elegida ? ' selected' : ''}>${escapar(texto)}</option>`;
  return op(MANUAL, 'A mano (marca abajo)')
    + (perfil.tipos.length ? `<optgroup label="Tipos de usuario">${perfil.tipos.map((t) => op(`tipo:${t.id}`, `${t.nombre}: ${t.descripcion}`)).join('')}</optgroup>` : '')
    + ((presets || []).length ? `<optgroup label="Roles preconfigurados">${presets.map((p) => op(`preset:${p.id}`, `${p.name} (${NOMBRE_ROL[p.base_role] || p.base_role})`)).join('')}</optgroup>` : '');
}

function opcionesInicio(elegida) {
  const { perfil } = estado.datos;
  return `<option value="">Lo de siempre (el Dashboard o su primera sección)</option>${perfil.inicio.map((o) => `<option value="${escapar(o.clave)}"${o.clave === elegida ? ' selected' : ''}>${escapar(o.titulo)}</option>`).join('')}`;
}

const accesoDe = (u) => (u?.tipo ? `tipo:${u.tipo}` : u?.preset ? `preset:${u.preset}` : MANUAL);
const permisosDeAcceso = (valor, actuales) => {
  const { perfil, presets } = estado.datos;
  if (valor.startsWith('tipo:')) return completos(perfil.tipos.find((t) => `tipo:${t.id}` === valor)?.permisos);
  if (valor.startsWith('preset:')) return completos((presets || []).find((p) => `preset:${p.id}` === valor)?.permissions);
  return actuales;
};
// Si lo marcado a mano coincide con un tipo o un rol, se elige solo (como en su admin).
const accesoQueCoincide = (permisos) => {
  const { perfil, presets } = estado.datos;
  const tipo = perfil.tipos.find((t) => iguales(permisos, t.permisos));
  if (tipo) return `tipo:${tipo.id}`;
  const preset = (presets || []).find((p) => iguales(permisos, p.permissions));
  return preset ? `preset:${preset.id}` : MANUAL;
};

// Las casillas de permisos de un diálogo (la tabla se vuelve a pintar en cada cambio).
function enlazarPermisos(d, obtener, poner, alCambiar = () => {}) {
  d.addEventListener('change', (e) => {
    const c = e.target.closest('[data-zona-permisos] [data-permiso]');
    if (!c) return;
    poner(cambiar(obtener(), c.dataset.permiso, c.dataset.campo, c.checked));
    d.querySelector('[data-zona-permisos]').innerHTML = tablaPermisos(obtener());
    alCambiar();
  });
}

function abrirUsuario(u) {
  const nuevo = !u;
  const { perfil } = estado.datos;
  let permisos = completos(u ? u.permisos : [{ section_key: 'dashboard', can_view: true, can_edit: false }]);
  const d = dialogo(`<form method="dialog">${cabecera(nuevo ? 'Nuevo usuario' : `Permisos de ${u.usuario}`)}
    <div class="dialogo__cuerpo">
      ${nuevo ? `<div class="campo-fila">
        <label class="campo">Usuario<input name="usuario" required maxlength="64" pattern="[A-Za-z0-9._]+" autocomplete="off" spellcheck="false" placeholder="barra"></label>
        <label class="campo">Contraseña<span class="campo__con-boton"><input name="contrasena" type="text" required minlength="10" maxlength="72" autocomplete="new-password" spellcheck="false"><button type="button" class="btn btn--ghost btn--mini" data-generar>Generar</button></span></label>
      </div>
      <p class="dialogo__nota">Entra en su admin con ese usuario (sin @) y la contraseña, de 10 caracteres o más. Apúntala ahora: después no se puede ver.</p>` : ''}
      ${u?.superAdmin ? '<div class="aviso">Es super admin: puede verlo y cambiarlo todo pase lo que pase aquí. Estos permisos cuentan si algún día se le quita el super admin.</div>' : ''}
      <label class="campo">Acceso<select name="acceso">${opcionesAcceso(accesoDe(u))}</select></label>
      <p class="dialogo__nota" data-rol></p>
      <div data-zona-permisos>${tablaPermisos(permisos)}</div>
      ${perfil.inicio.length ? `<label class="campo">Al iniciar sesión, abrir<select name="inicio">${opcionesInicio(u?.seccionInicio ?? null)}</select></label>` : ''}
      ${nuevo ? '<label class="permiso__casilla"><input type="checkbox" name="superAdmin"> Hacerlo también super admin</label>' : ''}
      <p class="error" data-error role="alert" hidden></p>
    </div>
    <div class="dialogo__pie"><button type="button" class="btn btn--ghost" data-cerrar>Cancelar</button>
      <button type="submit" class="btn btn--amber">${nuevo ? 'Crear usuario' : 'Guardar permisos'}</button></div></form>`, { ancho: true });
  const form = d.querySelector('form');
  const select = form.elements.acceso;
  const pintarRol = () => {
    const { presets } = estado.datos;
    const preset = (presets || []).find((p) => `preset:${p.id}` === select.value);
    const rol = preset ? preset.base_role : rolSegun(permisos);
    d.querySelector('[data-rol]').textContent = `Rol: ${NOMBRE_ROL[rol]}. Edita en todas las secciones → Admin; en alguna → Manager; si solo ve → Staff.`;
  };
  select.addEventListener('change', () => {
    permisos = permisosDeAcceso(select.value, permisos);
    d.querySelector('[data-zona-permisos]').innerHTML = tablaPermisos(permisos);
    const tipo = perfil.tipos.find((t) => `tipo:${t.id}` === select.value);
    if (tipo?.inicio && form.elements.inicio) form.elements.inicio.value = tipo.inicio;
    pintarRol();
  });
  enlazarPermisos(d, () => permisos, (p) => { permisos = p; }, () => { select.value = accesoQueCoincide(permisos); pintarRol(); });
  d.querySelector('[data-generar]')?.addEventListener('click', () => { form.elements.contrasena.value = generarContrasena(); });
  pintarRol();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const error = d.querySelector('[data-error]');
    const boton = form.querySelector('button[type="submit"]');
    error.hidden = true;
    boton.disabled = true;
    const acceso = select.value;
    const eleccion = acceso.startsWith('tipo:') ? { tipo: acceso.slice(5) } : acceso.startsWith('preset:') ? { presetId: acceso.slice(7) } : { permisos };
    const inicio = form.elements.inicio ? { seccionInicio: form.elements.inicio.value || null } : {};
    try {
      if (nuevo) {
        const r = await pedir('usuarios.crear', { usuario: form.elements.usuario.value.trim(), contrasena: form.elements.contrasena.value, superAdmin: form.elements.superAdmin.checked, ...eleccion, ...inicio });
        if (r.aviso) alert(r.aviso);
      } else {
        await pedir('usuarios.permisos', { usuarioId: u.id, ...eleccion, ...inicio });
      }
      d.close();
      await recargar();
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
      boton.disabled = false;
    }
  });
}

function generarContrasena() {
  const letras = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const azar = crypto.getRandomValues(new Uint32Array(14));
  return Array.from(azar, (n) => letras[n % letras.length]).join('');
}

function abrirContrasena(u) {
  const d = dialogo(`<form method="dialog">${cabecera(`Contraseña de ${u.usuario}`)}
    <div class="dialogo__cuerpo">
      <label class="campo">Contraseña nueva<span class="campo__con-boton"><input name="contrasena" type="text" required minlength="10" maxlength="72" autocomplete="new-password" spellcheck="false"><button type="button" class="btn btn--ghost btn--mini" data-generar>Generar</button></span></label>
      <p class="dialogo__nota">De 10 caracteres o más. Apúntala y pásasela: después no se puede ver. Sus sesiones abiertas siguen abiertas; si quieres echarlo ya, bloquéalo y desbloquéalo.</p>
      <p class="error" data-error role="alert" hidden></p>
    </div>
    <div class="dialogo__pie"><button type="button" class="btn btn--ghost" data-cerrar>Cancelar</button><button type="submit" class="btn btn--amber">Cambiar contraseña</button></div></form>`);
  const form = d.querySelector('form');
  d.querySelector('[data-generar]').addEventListener('click', () => { form.elements.contrasena.value = generarContrasena(); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const error = d.querySelector('[data-error]');
    error.hidden = true;
    try {
      await pedir('usuarios.contrasena', { usuarioId: u.id, contrasena: form.elements.contrasena.value });
      d.close();
      alert(`Contraseña de ${u.usuario} cambiada.`);
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
    }
  });
}

function abrirPresets() {
  let editando = null; // null = lista; {} = nuevo; preset = editar
  let permisos = [];
  const d = dialogo(`<form method="dialog">${cabecera('Roles preconfigurados')}<div class="dialogo__cuerpo" data-cuerpo></div>
    <div class="dialogo__pie" data-pie></div></form>`, { ancho: true });
  const cuerpoD = d.querySelector('[data-cuerpo]');
  const pie = d.querySelector('[data-pie]');

  const pintar = () => {
    const { presets } = estado.datos;
    if (!editando) {
      cuerpoD.innerHTML = `<p class="dialogo__nota">Plantillas de permisos de su admin. Al dar de alta un usuario o en sus permisos, se eligen en «Acceso».</p>
        ${presets.length ? `<ul class="presets">${presets.map((p) => `<li data-preset="${escapar(p.id)}"><div><strong>${escapar(p.name)}</strong> <small>${escapar(NOMBRE_ROL[p.base_role] || p.base_role)} · ${p.permissions.filter((x) => x.can_view).length} secciones</small></div>
          <span><button type="button" class="btn btn--ghost btn--mini" data-editar>Cambiar</button> <button type="button" class="btn btn--ghost btn--mini" data-borrar>Borrar</button></span></li>`).join('')}</ul>` : '<p class="cliente__vacio">Aún no hay ninguno.</p>'}
        <p class="error" data-error role="alert" hidden></p>`;
      pie.innerHTML = '<button type="button" class="btn btn--ghost" data-cerrar>Cerrar</button><button type="button" class="btn btn--amber" data-nuevo>＋ Rol</button>';
    } else {
      cuerpoD.innerHTML = `<div class="campo-fila"><label class="campo">Nombre<input name="nombre" required maxlength="60" value="${escapar(editando.name || '')}"></label>
        <label class="campo">Rol base<select name="rol"><option value="">Según los permisos</option>${Object.entries(NOMBRE_ROL).map(([v, t]) => `<option value="${v}"${editando.base_role === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label></div>
        <div data-zona-permisos>${tablaPermisos(permisos)}</div><p class="error" data-error role="alert" hidden></p>`;
      pie.innerHTML = '<button type="button" class="btn btn--ghost" data-volver>Volver</button><button type="submit" class="btn btn--amber">Guardar rol</button>';
    }
    pie.querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', () => d.close()));
  };
  enlazarPermisos(d, () => permisos, (p) => { permisos = p; });
  const fallo = (err) => {
    const error = cuerpoD.querySelector('[data-error]');
    error.textContent = err.message;
    error.hidden = false;
  };
  d.addEventListener('click', async (e) => {
    if (e.target.closest('[data-nuevo]')) { editando = {}; permisos = completos([{ section_key: 'dashboard', can_view: true }]); pintar(); return; }
    if (e.target.closest('[data-volver]')) { editando = null; pintar(); return; }
    const li = e.target.closest('[data-preset]');
    if (!li) return;
    const preset = estado.datos.presets.find((p) => p.id === li.dataset.preset);
    if (e.target.closest('[data-editar]')) { editando = preset; permisos = completos(preset.permissions); pintar(); return; }
    if (e.target.closest('[data-borrar]') && confirm(`¿Borrar el rol «${preset.name}»? Los usuarios que lo tienen conservan sus permisos.`)) {
      try {
        await pedir('usuarios.borrarPreset', { id: preset.id });
        await refrescarDatos();
        pintar();
      } catch (err) { fallo(err); }
    }
  });
  d.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    try {
      await pedir('usuarios.preset', { id: editando.id, nombre: form.elements.nombre.value.trim(), rol: form.elements.rol.value || null, permisos });
      editando = null;
      await refrescarDatos();
      pintar();
    } catch (err) { fallo(err); }
  });
  d.addEventListener('close', () => recargar());
  pintar();
}

async function refrescarDatos() {
  estado.datos = await pedir('usuarios.leer');
}

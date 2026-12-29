// Clientes → Auditoría: lo que se ha hecho en el admin de cada cliente (quién, cuándo, qué y en
// qué), con filtros, páginas y el botón «Deshacer», como en el Super Admin de cada cliente.
// Deshacer va en dos pasos: primero se ve qué va a pasar y luego se confirma con la contraseña del panel.
import { clienteEnv } from './credenciales.js';
import { api, escapar } from './util.js';

const TIPOS = [['cambios', 'Cambios'], ['accesos', 'Accesos'], ['deshechos', 'Deshechos'], ['todo', 'Todo']];
const ACCIONES = {
  crear: 'Crea', actualizar: 'Cambia', eliminar: 'Borra', ejecutar: 'Ejecuta', login: 'Entra', logout: 'Sale',
  login_fallido: 'Falla al entrar', acceso_denegado: 'Acceso denegado', acceso: 'Abre', intento_login: 'Intenta entrar',
};
const TIPOS_EVENTO = {
  reversion: 'Deshace un cambio', cambiar_permisos: 'Cambia permisos', cambiar_roles: 'Cambia roles', bloquear_acceso: 'Bloquea el acceso',
  desbloquear_acceso: 'Desbloquea el acceso', cambiar_credenciales: 'Cambia la contraseña', cambiar_precio: 'Cambia el precio', cambiar_visibilidad: 'Muestra u oculta',
  consulta_ia: 'Consulta a la IA', mensaje_ia: 'Mensaje a la IA',
};
const TABLAS = {
  Platos: 'Platos', Vinos: 'Vinos', Bebidas: 'Bebidas', Cocteles: 'Cócteles', menus_diarios: 'Menús del día', tapas: 'Tapas', novedades: 'Novedades',
  resenas: 'Reseñas', configuracion_web: 'Configuración de la web', configuracion_reservas: 'Configuración de reservas', configuracion_turnos: 'Turnos',
  dashboard_config: 'Inicio del panel', configBotWeb: 'Bot de la web', chat_web_config: 'Chat de la web', user_permissions: 'Permisos de usuario',
  user_roles: 'Roles de usuario', super_admins: 'Super admins', admin_feature_toggles: 'Módulos del panel', user_role_presets: 'Plantillas de roles',
  oficiososia_borradores: 'Borradores', reservas: 'Reservas', facturas: 'Facturas', peticiones: 'Tickets', 'auth.users': 'Usuarios',
  plantilla_cheques_regalo: 'Cheques regalo', plantillas_email_reserva: 'Correos de reserva',
};
const OPERACIONES = { eliminar: 'Se borrará lo que se creó', restaurar: 'Se volverá a crear lo que se borró', restaurar_valores: 'Se volverán a poner estos valores' };

// `id` es el prefijo del cliente en el .env (CASATOMAS, CRISTALERIABV…).
let estado = { id: null, filtros: {}, datos: null };
let contenedor = null;
let dialogo = null;

const fecha = (iso) => (iso ? new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const nombreTabla = (t) => (t ? TABLAS[t] || t.replace(/^public\./, '').replace(/_/g, ' ') : '');
const nombreCampo = (c) => c.replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase());
const valor = (v) => {
  if (v === null || v === undefined || v === '') return '<span class="auditoria__vacio">vacío</span>';
  if (typeof v === 'boolean') return v ? 'Sí' : 'No';
  const texto = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return escapar(texto.length > 300 ? `${texto.slice(0, 300)}…` : texto);
};
const que = (e) => (e.reversion ? TIPOS_EVENTO.reversion : TIPOS_EVENTO[e.tipo] && e.tipo !== e.accion ? TIPOS_EVENTO[e.tipo] : ACCIONES[e.accion] || e.accion);
// Un movimiento en una frase, para la portada de Clientes: «Cambia · Vinos · Viña Real».
export const textoMovimiento = (e) => [que(e), nombreTabla(e.tabla), e.nombre].filter(Boolean).join(' · ');

function htmlFiltros(f, tablas) {
  const opcionesTabla = ['', ...new Set([...(tablas || []), ...(f.tabla ? [f.tabla] : [])])]
    .map((t) => `<option value="${escapar(t)}"${t === f.tabla ? ' selected' : ''}>${t ? escapar(nombreTabla(t)) : 'Todas'}</option>`).join('');
  return `<form class="auditoria__filtros" data-filtros-auditoria>
    <label class="filtro">Desde <input type="date" name="desde" value="${escapar(f.desde)}"></label>
    <label class="filtro">Hasta <input type="date" name="hasta" value="${escapar(f.hasta)}"></label>
    <label class="filtro">Ver <select name="tipo">${TIPOS.map(([v, t]) => `<option value="${v}"${v === f.tipo ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
    <label class="filtro">Dónde <select name="tabla">${opcionesTabla}</select></label>
    <label class="filtro">Quién <input name="actor" value="${escapar(f.actor)}" placeholder="correo o nombre" autocomplete="off"></label>
    <label class="filtro">Buscar <input type="search" name="texto" value="${escapar(f.texto)}" placeholder="nombre, texto…" autocomplete="off"></label>
    <button type="submit" class="btn btn--ghost btn--mini">Filtrar</button>
  </form>`;
}

function htmlCampos(e) {
  if (!e.campos.length) return '<p class="cliente__nota">No hay detalle de campos en este movimiento.</p>';
  const ambos = e.accion === 'actualizar' || e.campos.some((c) => c.antes !== null && c.despues !== null);
  return `<table class="tabla-cliente auditoria__campos"><thead><tr><th>Campo</th>${ambos ? '<th>Antes</th><th>Después</th>' : '<th>Valor</th>'}</tr></thead>
    <tbody>${e.campos.map((c) => `<tr><th scope="row">${escapar(nombreCampo(c.campo))}</th>${ambos
    ? `<td class="auditoria__antes">${valor(c.antes)}</td><td class="auditoria__despues">${valor(c.despues)}</td>`
    : `<td>${valor(c.despues ?? c.antes)}</td>`}</tr>`).join('')}</tbody></table>`;
}

function htmlEntrada(e) {
  const estadoTxt = e.deshecho ? '<span class="estado estado--descartada">Deshecho</span>'
    : e.resultado === 'fallida' ? '<span class="estado estado--dudas">Fallido</span>' : '';
  return `<li class="auditoria__fila" data-evento="${escapar(e.id)}">
    <details>
      <summary>
        <span class="auditoria__cuando">${fecha(e.fecha)}</span>
        <span class="auditoria__quien">${escapar(e.quien)}</span>
        <span class="auditoria__que"><strong>${escapar(que(e))}</strong>${e.tabla ? ` · ${escapar(nombreTabla(e.tabla))}` : ''}${e.nombre ? ` · <em>${escapar(e.nombre)}</em>` : ''}</span>
        <span class="auditoria__estado">${estadoTxt}</span>
      </summary>
      <div class="auditoria__detalle">
        ${htmlCampos(e)}
        <p class="cliente__nota">${e.registro ? `Registro ${escapar(String(e.registro).slice(0, 40))} · ` : ''}Movimiento ${escapar(e.id)}</p>
      </div>
    </details>
    ${e.deshacible ? '<button type="button" class="btn btn--ghost btn--mini auditoria__deshacer" data-deshacer>Deshacer</button>' : ''}
  </li>`;
}

function pintar() {
  const d = estado.datos;
  if (d === null) {
    contenedor.innerHTML = '<p class="cliente__vacio">Este cliente no tiene auditoría en su admin.</p>';
    return;
  }
  const { filtros: f, total, porPagina } = d;
  const desde = total ? f.pagina * porPagina + 1 : 0;
  const hasta = Math.min(total, (f.pagina + 1) * porPagina);
  contenedor.innerHTML = `${htmlFiltros(f, d.tablas)}
    ${d.busquedaCompleta ? '' : '<div class="aviso">El admin de este cliente aún no tiene la auditoría completa: no se puede buscar por texto ni por nombre.</div>'}
    ${d.entradas.length ? `<ol class="auditoria">${d.entradas.map(htmlEntrada).join('')}</ol>` : '<p class="cliente__vacio">No hay movimientos con estos filtros.</p>'}
    <div class="auditoria__pie">
      <span>${total ? `${desde}–${hasta} de ${total.toLocaleString('es-ES')}` : ''}</span>
      <button type="button" class="btn btn--ghost btn--mini" data-pagina-auditoria="-1"${f.pagina ? '' : ' disabled'}>← Más nuevos</button>
      <button type="button" class="btn btn--ghost btn--mini" data-pagina-auditoria="1"${hasta < total ? '' : ' disabled'}>Más antiguos →</button>
    </div>
    <p class="cliente__nota">Pulsa un movimiento para ver qué cambió. «Deshacer» deja el dato como estaba y lo apunta en su auditoría; si después alguien lo volvió a cambiar, no se pisa.</p>`;
}

// Cada petición lleva solo las credenciales de este cliente, sacadas del .env cargado en la pestaña.
function pedir(accion, datos = {}) {
  const c = clienteEnv(estado.id);
  if (!c) return Promise.reject(new Error('Carga tu .env para ver la auditoría de este cliente.'));
  return api('/api/clientes', { method: 'POST', body: { accion, credenciales: c.credenciales, ...datos } });
}

let vigente = () => true; // si se cambia de sección mientras carga, no se pinta encima

async function cargar() {
  contenedor.setAttribute('aria-busy', 'true');
  const yo = estado;
  const caduca = () => yo !== estado || !vigente();
  try {
    const r = await pedir('auditoria', estado.filtros);
    if (caduca()) return;
    estado.datos = r.datos;
    if (r.datos) estado.filtros = { ...r.datos.filtros };
    pintar();
  } catch (error) {
    if (caduca()) return;
    contenedor.innerHTML = `${estado.datos ? htmlFiltros(estado.datos.filtros, estado.datos.tablas) : ''}<div class="aviso"><strong>No se ha podido leer.</strong> ${escapar(error.message)}</div>`;
  } finally {
    if (!caduca()) contenedor.setAttribute('aria-busy', 'false');
  }
}

// Lo llama clientes.js al abrir «Auditoría» de un cliente.
export function pintarAuditoria(elemento, id, sigueAbierta = () => true) {
  vigente = sigueAbierta;
  contenedor = elemento;
  const mismoCliente = estado.id === id;
  estado = { id, filtros: mismoCliente ? estado.filtros : {}, datos: null };
  contenedor.innerHTML = '<p class="cargando">Leyendo su auditoría…</p>';
  return cargar();
}

// ── Deshacer ──

function crearDialogo() {
  dialogo = document.createElement('dialog');
  dialogo.className = 'dialogo';
  dialogo.setAttribute('aria-labelledby', 'dialogo-deshacer-titulo');
  dialogo.innerHTML = `<form method="dialog" data-form-deshacer>
    <div class="dialogo__cabecera"><h2 id="dialogo-deshacer-titulo">Deshacer cambio</h2>
      <button type="button" class="dialogo__cerrar" data-cerrar aria-label="Cerrar">×</button></div>
    <div class="dialogo__cuerpo">
      <div data-previa><p class="cargando">Comprobando cómo está ahora…</p></div>
      <label class="campo">Tu contraseña del panel<input type="password" name="contrasena" autocomplete="current-password" required disabled></label>
      <p class="error" data-error-deshacer role="alert" hidden></p>
    </div>
    <div class="dialogo__pie">
      <button type="button" class="btn btn--ghost" data-cerrar>Cancelar</button>
      <button type="submit" class="btn btn--amber" disabled>Deshacer</button>
    </div></form>`;
  document.body.append(dialogo);
  dialogo.querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', () => { if (!dialogo.dataset.ocupado) dialogo.close(); }));
  dialogo.addEventListener('cancel', (e) => { if (dialogo.dataset.ocupado) e.preventDefault(); });
  dialogo.querySelector('form').addEventListener('submit', confirmar);
}

function htmlPrevia(previa, actor, entrada) {
  const filas = previa.restaurado || previa.actual || {};
  const ignorar = new Set(['created_at', 'updated_at', 'actualizado_en', 'modified_at']);
  const campos = previa.operacion === 'restaurar_valores' && entrada?.campos.length
    ? entrada.campos.map((c) => [c.campo, c.antes])
    : Object.entries(filas).filter(([k, v]) => !ignorar.has(k) && v !== null && v !== '');
  return `<p><strong>${escapar(OPERACIONES[previa.operacion] || 'Se deshará este cambio')}</strong>${previa.tabla ? ` en ${escapar(nombreTabla(previa.tabla))}` : ''}.</p>
    <dl class="auditoria__previa">${campos.slice(0, 40).map(([k, v]) => `<div><dt>${escapar(nombreCampo(k))}</dt><dd>${valor(v)}</dd></div>`).join('')}</dl>
    <p class="dialogo__nota">Quedará apuntado en su auditoría a nombre de <strong>${escapar(actor.email)}</strong>${actor.mismoCorreo ? '' : ' (su super admin; no hay ninguno con tu correo)'}.</p>`;
}

async function abrirDeshacer(li) {
  if (!dialogo) crearDialogo();
  const eventoId = li.dataset.evento;
  const entrada = estado.datos?.entradas.find((e) => e.id === eventoId);
  const form = dialogo.querySelector('form');
  const previa = dialogo.querySelector('[data-previa]');
  const error = dialogo.querySelector('[data-error-deshacer]');
  const boton = form.querySelector('button[type="submit"]');
  form.reset();
  form.dataset.evento = eventoId;
  form.elements.contrasena.disabled = true;
  boton.disabled = true;
  error.hidden = true;
  previa.innerHTML = '<p class="cargando">Comprobando cómo está ahora…</p>';
  dialogo.showModal();
  try {
    const r = await pedir('previaDeshacer', { eventoId });
    if (form.dataset.evento !== eventoId) return;
    previa.innerHTML = htmlPrevia(r.previa, r.actor, entrada);
    form.elements.contrasena.disabled = false;
    boton.disabled = false;
    form.elements.contrasena.focus();
  } catch (err) {
    if (form.dataset.evento !== eventoId) return;
    previa.innerHTML = '';
    error.textContent = err.message;
    error.hidden = false;
  }
}

async function confirmar(e) {
  e.preventDefault();
  const form = e.target;
  const error = dialogo.querySelector('[data-error-deshacer]');
  const boton = form.querySelector('button[type="submit"]');
  const contrasena = form.elements.contrasena.value;
  if (!contrasena) return;
  dialogo.dataset.ocupado = '1';
  boton.disabled = true;
  boton.textContent = 'Deshaciendo…';
  error.hidden = true;
  try {
    await pedir('deshacer', { eventoId: form.dataset.evento, contrasena });
    delete dialogo.dataset.ocupado;
    dialogo.close();
    await cargar();
  } catch (err) {
    error.textContent = err.message;
    error.hidden = false;
    boton.disabled = false;
  } finally {
    delete dialogo.dataset.ocupado;
    form.elements.contrasena.value = '';
    boton.textContent = 'Deshacer';
  }
}

export function iniciarAuditoria(cuerpo) {
  cuerpo.addEventListener('submit', (e) => {
    if (!e.target.matches('[data-filtros-auditoria]')) return;
    e.preventDefault();
    estado.filtros = { ...Object.fromEntries(new FormData(e.target)), pagina: 0 };
    cargar();
  });
  cuerpo.addEventListener('click', (e) => {
    const pag = e.target.closest('[data-pagina-auditoria]');
    if (pag && estado.datos) {
      estado.filtros = { ...estado.filtros, pagina: Math.max(0, (estado.filtros.pagina || 0) + Number(pag.dataset.paginaAuditoria)) };
      cargar();
    }
    const b = e.target.closest('[data-deshacer]');
    if (b) abrirDeshacer(b.closest('[data-evento]'));
  });
}

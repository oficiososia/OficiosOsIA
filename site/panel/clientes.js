// Apartados «Clientes» y «Paneles»: la gestión común de los admins de cliente. La lista enseña cada
// cliente con su resumen; «#clientes/<id>/<sección>» abre uno con su gasto, informes, logs, auditoría,
// tráfico, reseñas y tickets, y «#paneles/<id>/<sección>» con los usuarios y el control de su panel.
// Todo se lee al momento de la base de datos de ese cliente. Los clientes y sus credenciales salen del
// .env del portátil (credenciales.js): el cliente se identifica por su prefijo (CASATOMAS…) y cada
// petición lleva solo las credenciales de ese cliente. El panel no guarda ninguna.
import { alCambiarEnv, cargarArchivoEnv, clienteEnv, clientesEnv, envCargado } from './credenciales.js';
import { olvidarEnvGuardado } from './env-guardado.js';
import { pintarUsuariosCliente } from './usuarios-cliente.js';
import { iniciarAuditoria, pintarAuditoria } from './auditoria.js';
import { desmontarInformes, pintarInformes } from './informes-cliente.js';
import { abrirLogs, abrirTraficoWeb } from './clientes-web.js';
import { montarResenas } from './resenas.js';
import { APARTADOS, esPropio, faviconCargado, faviconFallido, htmlPortada, htmlSelector } from './portada-clientes.js';
import { olvidarModulos, pintarModulo } from './modulos-cliente.js';
import { esCasaTomas } from './casatomas.js';
import { api, enlace, escapar, normalizar } from './util.js';
import { montarGasto } from './gasto.js';

const vista = document.querySelector('[data-vista="clientes"]');
const lista = vista.querySelector('[data-clientes]');
const contenedorLista = vista.querySelector('[data-clientes-lista]');
const avisos = vista.querySelector('[data-avisos-clientes]');
const ficha = vista.querySelector('[data-cliente]');
const cuerpo = vista.querySelector('[data-cliente-cuerpo]');
const archivoEnv = vista.querySelector('[data-env-clientes]');
const cabecera = vista.querySelector('.vista__cabecera');
const selector = vista.querySelector('[data-selector-clientes]');
const olvidar = vista.querySelector('[data-env-olvidar-clientes]');

// Clientes y Paneles llevan sus secciones en pestañas arriba.
const GRUPOS = {
  clientes: {
    eyebrow: '07 · Clientes',
    titulo: 'Clientes',
    texto: '',
    secciones: [['gasto', 'Control de gasto'], ['informe', 'Informes'], ['logs', 'Logs'], ['auditoria', 'Auditoría'], ['trafico', 'Tráfico web'], ['resenas', 'Reseñas'], ['rrss', 'Redes sociales'], ['facturas', 'Facturas'], ['tickets', 'Tickets']],
    porDefecto: 'gasto',
  },
  paneles: {
    eyebrow: '08 · Paneles',
    titulo: 'Paneles',
    texto: 'Los usuarios de cada cliente y el control de su panel: qué módulos ve su equipo y cuáles salen en el menú de su Super Admin.',
    secciones: [['usuarios', 'Usuarios'], ['control', 'Control paneles']],
    porDefecto: 'usuarios',
  },
};
const ESTADOS_TICKET = { nueva: 'Nueva', en_analisis: 'En análisis', aceptada: 'Aceptada', hecha: 'Hecha', descartada: 'Descartada' };
const CLASE_TICKET = { nueva: 'pendiente', en_analisis: 'en-curso', aceptada: 'en-curso', hecha: 'hecha', descartada: 'descartada' };

let datos = null; // { proyectos } del panel, para enlazar cada cliente con su oficina
const resumenes = new Map(); // prefijo → { resumen } o { error } (tarjetas de Paneles)
const portadas = new Map(); // prefijo → { portada, leida } o { error } (tarjetas de Clientes)
let propios = null; // lo que gastan OficiosOsIA y Nexo (/api/gastos), para Control de gasto
const PORTADA_VALE = 60000; // al volver a la portada, lo leído hace más de un minuto se vuelve a pedir
let actual = { grupo: 'clientes', id: null, seccion: 'gasto' };
let ultimoId = '';
let peticion = 0;

const num = (n) => (n == null ? '—' : Number(n).toLocaleString('es-ES'));
const fecha = (iso, conHora = true) => (iso
  ? new Date(iso).toLocaleString('es-ES', conHora ? { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short', year: 'numeric' })
  : '—');
const vacio = (texto) => `<p class="cliente__vacio">${escapar(texto)}</p>`;
const sinModulo = (que) => vacio(`Este cliente no tiene ${que} en su admin.`);
// Cada petición a /api/clientes lleva las credenciales del .env de ese cliente.
const pedir = (prefijo, accion, extra = {}) => api('/api/clientes', { method: 'POST', body: { accion, credenciales: clienteEnv(prefijo)?.credenciales, ...extra } });
const oficinaDe = (c) => (c.datos?.oficina ? (datos?.proyectos || []).find((p) => normalizar(p.nombre) === normalizar(c.datos.oficina)) : null);
const ayudaEnv = `Carga tu <code>.env</code> de clientes con el botón «Cargar .env» (o suéltalo aquí). Solo hace falta la primera vez: se guarda cifrado y después sale cargado al iniciar sesión, en cualquier dispositivo. Cómo es el .env y cómo sacar cada dato: <a href="#superadmin">Superadmin de clientes</a>.`;

// ── Lista ──

function htmlTarjeta(c, grupo, seccion) {
  const estado = resumenes.get(c.prefijo);
  const r = estado?.resumen;
  const oficina = oficinaDe(c);
  const cifras = r
    ? `<dl class="tarjeta-cliente__cifras">
        <div><dt>Usuarios</dt><dd>${num(r.usuarios)}</dd></div>
        <div><dt>Tickets abiertos</dt><dd class="${r.ticketsAbiertos ? 'destaca' : ''}">${num(r.ticketsAbiertos)}</dd></div>
        <div><dt>Incidencias</dt><dd class="${r.incidenciasAbiertas ? 'alerta' : ''}">${num(r.incidenciasAbiertas)}</dd></div>
        <div><dt>Visitas 30 días</dt><dd>${num(r.visitas30)}</dd></div>
        <div><dt>Accesos 7 días</dt><dd>${num(r.accesos7)}</dd></div>
      </dl>`
    : estado ? `<p class="tarjeta-cliente__error">${escapar(estado.error || 'No se ha podido leer.')}</p>` : '<p class="cargando">Leyendo su base de datos…</p>';
  const marca = !estado ? '<span class="estado estado--pausado">Conectando…</span>'
    : r ? '<span class="estado estado--activo">Conectado</span>' : '<span class="estado estado--dudas">Sin conexión</span>';
  const url = c.credenciales.SUPABASE_URL || '';
  return `<li><a class="tarjeta-cliente" href="#${grupo}/${escapar(c.prefijo)}/${seccion}">
    <div class="tarjeta-cliente__cabeza"><h2>${escapar(c.nombre)}</h2>${marca}</div>
    <p class="tarjeta-cliente__sub">${oficina ? `Oficina ${escapar(oficina.nombre)} · ` : ''}${url ? escapar(url.replace('https://', '')) : 'Falta SUPABASE_URL en el .env'}</p>
    ${cifras}</a></li>`;
}

// En Clientes la cabecera no lleva título ni texto; con el .env cargado, sus botones van en la portada.
function marcarPortada(activa) {
  document.body.classList.toggle('panel--portada', activa && !vista.hidden);
  cabecera.classList.toggle('vista__cabecera--sin-texto', actual.grupo === 'clientes' && !envCargado());
  cabecera.classList.toggle('vista__cabecera--oculta', actual.grupo === 'clientes' && envCargado());
}

// Repintar no puede borrar un gasto a medio escribir: devuelve la función que lo repone.
function guardarEscrito() {
  const form = [...lista.querySelectorAll('[data-form-gasto]')].find((f) => f.closest('details').open);
  if (!form) return () => {};
  const valores = Object.fromEntries(new FormData(form));
  const foco = form.contains(document.activeElement) ? document.activeElement.name : '';
  return () => {
    const nuevo = lista.querySelector(`[data-form-gasto="${form.dataset.formGasto}"]`);
    if (!nuevo) return;
    nuevo.closest('details').open = true;
    Object.entries(valores).forEach(([k, v]) => { nuevo.elements[k].value = v; });
    if (foco) nuevo.elements[foco].focus();
  };
}

function pintarLista(seccionPedida = '') {
  const { grupo } = actual;
  const conf = GRUPOS[grupo];
  const seccion = conf.secciones.some(([s]) => s === seccionPedida) ? seccionPedida : conf.porDefecto;
  const nombre = conf.secciones.find(([s]) => s === seccion)[1];
  const clientes = clientesEnv();
  olvidar.hidden = !clientes.length;
  marcarPortada(grupo === 'clientes' && clientes.length > 0);
  avisos.innerHTML = clientes.length && seccionPedida && grupo === 'paneles' ? `<div class="aviso">Elige un cliente para ver <strong>${escapar(nombre)}</strong>.</div>` : '';
  const escrito = guardarEscrito();
  lista.innerHTML = clientes.length
    ? grupo === 'clientes' ? htmlPortada(clientes, portadas, seccion, propios, actual.propio) : clientes.map((c) => htmlTarjeta(c, grupo, seccion)).join('')
    : `<li class="aviso">${ayudaEnv}</li>`;
  escrito();
  // En el móvil los apartados van en una tira que se desliza: el abierto tiene que verse.
  verActual(lista.querySelector('.portada__apartados'));
  verActual(lista.querySelector('.selector-clientes'));
}
function verActual(tira) {
  const abierto = tira?.querySelector('[aria-current]');
  if (abierto) tira.scrollLeft = abierto.offsetLeft - tira.offsetLeft - 20;
}

async function leerPortada(c) {
  try {
    portadas.set(c.prefijo, { ...await pedir(c.prefijo, 'portada'), leida: Date.now() });
  } catch (error) {
    portadas.set(c.prefijo, { error: error.message });
  }
}

async function leerPropios() {
  try {
    propios = { ...await api('/api/gastos'), leida: Date.now() };
  } catch (error) {
    propios = { fallo: error.message };
  }
}

// Apuntar, dar de baja o borrar un gasto propio; la respuesta trae todo ya actualizado.
async function cambiarPropio(proyecto, method, body) {
  try {
    propios = { ...await api('/api/gastos', { method, body }), leida: Date.now(), editando: proyecto };
    if (method === 'POST') lista.querySelector(`[data-form-gasto="${proyecto}"]`)?.reset();
  } catch (error) {
    propios = { ...propios, editando: proyecto, error: error.message };
  }
  if (actual.grupo === 'clientes' && !actual.id && actual.seccion === 'gasto') pintarLista('gasto');
}

async function leerResumen(c) {
  try {
    resumenes.set(c.prefijo, await pedir(c.prefijo, 'resumen'));
  } catch (error) {
    resumenes.set(c.prefijo, { error: error.message });
  }
}

async function cargarLista(seccionPedida = '') {
  const yo = ++peticion;
  lista.setAttribute('aria-busy', 'true');
  try {
    if (!datos) datos = await api('/api/clientes').catch(() => ({ proyectos: [] }));
    if (yo !== peticion) return;
    pintarLista(seccionPedida);
    const enPortada = actual.grupo === 'clientes';
    const pendientes = clientesEnv().filter((c) => (enPortada ? !(Date.now() - portadas.get(c.prefijo)?.leida < PORTADA_VALE) : !resumenes.has(c.prefijo)));
    const leer = pendientes.map((c) => () => (enPortada ? leerPortada(c) : leerResumen(c)));
    if (enPortada && envCargado() && seccionPedida === 'gasto' && !(Date.now() - propios?.leida < PORTADA_VALE)) leer.push(leerPropios);
    await Promise.all(leer.map(async (hacer) => {
      await hacer();
      if (yo === peticion) pintarLista(seccionPedida);
    }));
  } finally {
    if (yo === peticion) lista.setAttribute('aria-busy', 'false');
  }
}

// ── Bandeja de tickets: los de todos los clientes, atendidos desde OficiosOsIA ──

let filtroBandeja = 'abiertos';
let ticketsBandeja = null;
const ABIERTO = new Set(['nueva', 'en_analisis', 'aceptada']);

function pintarBandeja() {
  const r = ticketsBandeja;
  const visibles = filtroBandeja === 'abiertos' ? r.tickets.filter((t) => ABIERTO.has(t.estado)) : r.tickets;
  const nuevos = r.tickets.filter((t) => t.estado === 'nueva').length;
  avisos.innerHTML = [
    ...r.avisos.map((a) => `<div class="aviso">${escapar(a)}</div>`),
    r.sinModulo.length ? `<div class="aviso">Sin módulo de tickets: ${r.sinModulo.map(escapar).join(', ')}.</div>` : '',
  ].join('');
  lista.innerHTML = `<li class="bandeja-tickets">
    <div class="bandeja-tickets__cabeza"><h2>Tickets de los clientes</h2><a href="#clientes//tickets" class="boton-texto">← Por cliente</a>
      <span class="estado ${nuevos ? 'estado--pendiente' : 'estado--activo'}">${nuevos} nuevo${nuevos === 1 ? '' : 's'}</span>
      <label class="filtro">Ver <select data-filtro-bandeja>
        <option value="abiertos"${filtroBandeja === 'abiertos' ? ' selected' : ''}>Abiertos</option>
        <option value="todos"${filtroBandeja === 'todos' ? ' selected' : ''}>Todos</option></select></label>
      <button type="button" class="boton-texto" data-recargar-bandeja>Actualizar</button></div>
    ${visibles.length ? htmlTickets(visibles) : vacio(filtroBandeja === 'abiertos' ? 'No hay tickets abiertos.' : 'No hay tickets.')}
  </li>`;
}

// Se piden a la vez a la base de cada cliente del .env; si una falla, sale su aviso y las demás siguen.
const ORDEN_ESTADO = { nueva: 0, en_analisis: 1, aceptada: 2, hecha: 3, descartada: 4 };
async function leerBandeja() {
  const leidos = await Promise.all(clientesEnv().map(async (c) => {
    try {
      return { cliente: c, tickets: (await pedir(c.prefijo, 'tickets')).datos };
    } catch (error) {
      return { cliente: c, error: error.message };
    }
  }));
  return {
    tickets: leidos.flatMap(({ cliente, tickets }) => (tickets || []).map((t) => ({ ...t, cliente_id: cliente.prefijo, cliente_nombre: cliente.nombre })))
      .sort((a, b) => (ORDEN_ESTADO[a.estado] ?? 9) - (ORDEN_ESTADO[b.estado] ?? 9) || String(b.created_at).localeCompare(String(a.created_at))),
    avisos: leidos.filter((l) => l.error).map((l) => `${l.cliente.nombre}: ${l.error}`),
    sinModulo: leidos.filter((l) => !l.error && l.tickets === null).map((l) => l.cliente.nombre),
  };
}

async function cargarBandeja() {
  const yo = ++peticion;
  olvidar.hidden = !envCargado();
  avisos.innerHTML = '';
  if (!envCargado()) {
    ticketsBandeja = null;
    lista.innerHTML = `<li class="aviso">${ayudaEnv}</li>`;
    lista.setAttribute('aria-busy', 'false');
    return;
  }
  lista.setAttribute('aria-busy', 'true');
  if (!ticketsBandeja) lista.innerHTML = '<li class="cargando">Leyendo los tickets de cada cliente…</li>';
  try {
    const leida = await leerBandeja();
    if (yo !== peticion) return;
    ticketsBandeja = leida;
    pintarBandeja();
  } catch (error) {
    if (yo !== peticion) return;
    avisos.innerHTML = `<div class="aviso"><strong>No se pueden leer los tickets.</strong> ${escapar(error.message)}</div>`;
  } finally {
    if (yo === peticion) lista.setAttribute('aria-busy', 'false');
  }
}

// ── Secciones de un cliente ──

function htmlTickets(tickets) {
  if (tickets === null) return sinModulo('tickets');
  if (!tickets.length) return vacio('No hay tickets.');
  const opciones = (estado) => Object.entries(ESTADOS_TICKET).map(([v, t]) => `<option value="${v}"${v === estado ? ' selected' : ''}>${t}</option>`).join('');
  return `<ul class="tickets">${tickets.map((t) => `<li class="ticket" data-ticket="${escapar(t.id)}"${t.cliente_id ? ` data-cliente-ticket="${escapar(t.cliente_id)}"` : ''}>
    <div class="ticket__cabeza"><strong>${escapar(t.titulo)}</strong>
      <span class="estado estado--${CLASE_TICKET[t.estado] || 'pendiente'}">${escapar(ESTADOS_TICKET[t.estado] || t.estado)}</span>
      ${['alta', 'urgente'].includes(t.prioridad) ? `<span class="estado estado--dudas">${escapar(t.prioridad)}</span>` : ''}</div>
    <p class="ticket__meta">${t.cliente_nombre ? `<strong>${escapar(t.cliente_nombre)}</strong> · ` : ''}${escapar(t.creado_por_nombre || t.creado_por_email || 'Alguien')} · ${escapar(t.modulo)} · ${fecha(t.created_at)}${enlace(t.linear_url) ? ` · <a href="${enlace(t.linear_url)}" target="_blank" rel="noopener">Linear</a>` : ''}</p>
    <details><summary>Ver descripción${t.analisis?.resumen ? ' y análisis' : ''}</summary>
      <p class="ticket__texto">${escapar(t.descripcion)}</p>
      ${t.analisis?.resumen ? `<p class="ticket__texto"><strong>Análisis de la IA:</strong> ${escapar(t.analisis.resumen)}</p>` : ''}</details>
    <div class="ticket__acciones">
      <label class="filtro">Estado <select data-estado-ticket>${opciones(t.estado)}</select></label>
      ${t.estado === 'descartada' && t.motivo_descarte ? `<small>Motivo: ${escapar(t.motivo_descarte)}</small>` : ''}
      <p class="error" data-error-ticket role="alert" hidden></p>
    </div></li>`).join('')}</ul>`;
}

// ── Control paneles: los módulos de su admin (como el «Control del Panel» de su Super Admin) ──

const ETIQUETAS_INTERRUPTOR = {
  equipo: { nombre: 'Equipo', si: 'Lo ve el equipo', no: 'Oculto para el equipo' },
  menu: { nombre: 'En tu menú', si: 'Sale en el menú del super admin', no: 'Quitado del menú (se abre con su dirección)' },
};

function htmlInterruptor(modulo, i) {
  const e = ETIQUETAS_INTERRUPTOR[i.tipo];
  return `<label class="llave" title="${i.editado ? `Último cambio: ${escapar(fecha(i.editado))}` : 'Sin cambios guardados'}">
    <input type="checkbox" role="switch" data-modulo="${escapar(i.clave)}"${i.activo ? ' checked' : ''} aria-label="${escapar(modulo.nombre)}: ${escapar(e.nombre)}">
    <span class="llave__pista" aria-hidden="true"></span>
    <span class="llave__texto"><strong>${e.nombre}</strong><small>${i.activo ? e.si : e.no}</small></span></label>`;
}

function htmlModulo(m, admin) {
  const abrir = admin && m.ruta ? ` <a href="${escapar(admin + m.ruta)}" target="_blank" rel="noopener" class="modulo-control__abrir">abrir</a>` : '';
  return `<li class="modulo-control">
    <div class="modulo-control__texto"><strong>${escapar(m.nombre)}</strong>${abrir}<p>${escapar(m.descripcion)}</p>
      ${m.motivo ? `<p class="modulo-control__fijo">Siempre activo: ${escapar(m.motivo)}</p>` : ''}</div>
    <div class="modulo-control__interruptores">${m.interruptores.map((i) => htmlInterruptor(m, i)).join('')}</div></li>`;
}

function htmlBloques(grupos, modulos, admin) {
  return grupos.map((g) => {
    const deGrupo = modulos.filter((m) => m.grupo === g.id);
    return deGrupo.length ? `<section class="control__grupo"><h4>${escapar(g.titulo)}</h4><ul class="control__lista">${deGrupo.map((m) => htmlModulo(m, admin)).join('')}</ul></section>` : '';
  }).join('');
}

function htmlControl(c) {
  const admin = enlace(clienteEnv(actual.id)?.datos?.adminUrl);
  const cabeza = `<p class="control__resumen"><strong>${c.cuenta.activos}</strong> de ${c.cuenta.desactivables} módulos encendidos para el equipo${c.catalogo?.conMenu ? ` · ${c.cuenta.ocultosMenu} quitados del menú del super admin` : ''}${c.ultimoCambio ? ` · último cambio ${escapar(fecha(c.ultimoCambio))}` : ''}</p>
    <p class="error" data-error-control role="alert" hidden></p>`;
  if (!c.catalogo) {
    return `${cabeza}<div class="aviso">No se reconoce qué admin es este cliente, así que solo salen los interruptores que ya tiene guardados.</div>
      ${c.otros.length ? `<ul class="control__lista">${c.otros.map((o) => htmlModulo({ nombre: o.nombre, descripcion: o.clave, interruptores: [{ tipo: 'equipo', clave: o.clave, activo: o.activo, editado: o.editado }] }, null)).join('')}</ul>` : vacio('No tiene interruptores guardados.')}`;
  }
  const otros = c.otros.length
    ? `<section class="control__grupo"><h4>Otros interruptores guardados</h4><p class="cliente__nota">Están en su tabla pero no en el catálogo de su admin (módulos retirados o nuevos que aún no conoce OficiosOsIA).</p>
      <ul class="control__lista">${c.otros.map((o) => htmlModulo({ nombre: o.nombre, descripcion: o.clave, interruptores: [{ tipo: 'equipo', clave: o.clave, activo: o.activo, editado: o.editado }] }, null)).join('')}</ul></section>`
    : '';
  return `${cabeza}
    <h3>Módulos del Admin Panel</h3>
    <p class="cliente__nota">«Equipo»: si el equipo lo ve en su menú y puede abrirlo (el super admin entra siempre). Los permisos de cada usuario siguen valiendo por debajo.${c.catalogo.conMenu ? ' «En tu menú»: si sale en el menú del super admin; quitarlo no cierra la página.' : ''}</p>
    ${htmlBloques(c.catalogo.grupos, c.modulos, admin)}
    ${c.superAdmin.length ? `<h3>Módulos del Super Admin</h3><p class="cliente__nota">El equipo no los ve nunca. Aquí se elige si salen en el menú del super admin.</p>${htmlBloques(c.catalogo.gruposSuperAdmin, c.superAdmin, admin)}` : ''}
    ${otros}
    <p class="cliente__nota">Se guarda en su base de datos al momento. Quien tenga su admin abierto lo verá al recargar o al volver a entrar.</p>`;
}

// Nombre y prefijo del .env: con ellos el servidor sabe qué admin es (Casa Tomás o Cristalería BV).
const delCliente = (prefijo) => ({ nombre: clienteEnv(prefijo)?.nombre || '', prefijo });

async function cambiarModulo(casilla) {
  const valor = casilla.checked;
  const error = cuerpo.querySelector('[data-error-control]');
  const nombre = casilla.getAttribute('aria-label');
  if (!valor && !confirm(`¿Apagar «${nombre}»?`)) { casilla.checked = true; return; }
  cuerpo.querySelectorAll('[data-modulo]').forEach((c) => { c.disabled = true; });
  if (error) error.hidden = true;
  try {
    const { control } = await pedir(actual.id, 'modulo', { ...delCliente(actual.id), clave: casilla.dataset.modulo, activo: valor });
    cuerpo.innerHTML = htmlControl(control);
  } catch (err) {
    casilla.checked = !valor;
    cuerpo.querySelectorAll('[data-modulo]').forEach((c) => { c.disabled = false; });
    if (error) { error.textContent = err.message; error.hidden = false; }
  }
}

const mesAnterior = () => {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const FILAS_INFORME = [
  ['accesos', 'Accesos al admin'], ['usuariosActivos', 'Usuarios que entraron'], ['cambios', 'Cambios guardados'],
  ['ticketsNuevos', 'Tickets nuevos'], ['ticketsHechos', 'Tickets resueltos'], ['visitas', 'Visitas a la web'], ['incidenciasNuevas', 'Incidencias nuevas en la web'],
];

function htmlInforme(inf, mes) {
  return `<form class="informe__form" data-form-informe><label class="filtro">Mes <input type="month" name="mes" value="${escapar(mes)}" required></label>
      <button type="submit" class="btn btn--ghost btn--mini">Ver</button>
      ${inf ? '<button type="button" class="btn btn--amber btn--mini" data-csv-informe>Descargar CSV</button>' : ''}</form>
    ${inf ? `<table class="tabla-cliente informe"><tbody>${FILAS_INFORME.map(([k, t]) => `<tr><th>${t}</th><td>${num(inf[k])}</td></tr>`).join('')}</tbody></table>
      <p class="cliente__nota">«—» es que este cliente no tiene ese módulo.</p>` : ''}`;
}

let ultimoInforme = null;

async function cargarSeccion() {
  const { id, seccion } = actual;
  const yo = ++peticion;
  desmontarInformes();
  vista.querySelectorAll('[data-sub-cliente]').forEach((b) => {
    const activa = b.dataset.subCliente === seccion;
    b.setAttribute('aria-selected', String(activa));
    b.tabIndex = activa ? 0 : -1;
  });
  if (seccion === 'usuarios') {
    // Paneles › Usuarios: alta, permisos, contraseñas, bloqueo y super admin (usuarios-cliente.js).
    await pintarUsuariosCliente(cuerpo, clienteEnv(id), () => yo === peticion);
    return;
  }
  // La auditoría (filtros, páginas y «Deshacer») vive en auditoria.js.
  if (seccion === 'auditoria') {
    await pintarAuditoria(cuerpo, id, () => yo === peticion);
    return;
  }
  if (seccion === 'gasto') {
    // Control de gasto: servicios, costes del mes, IA y recibos (site/panel/gasto.js).
    montarGasto(cuerpo, (accion, extra) => pedir(id, accion, extra));
    cuerpo.setAttribute('aria-busy', 'false');
    return;
  }
  // Redes sociales y Facturas van por su API de gestión de Supabase (site/panel/modulos-cliente.js).
  if (seccion === 'rrss' || seccion === 'facturas') {
    const c = clienteEnv(id);
    if (c) await pintarModulo(cuerpo, c, seccion, { esVigente: () => yo === peticion });
    return;
  }
  // Tráfico web y Logs llevan sus pestañas, filtros y acciones (clientes-web.js).
  if (seccion === 'trafico' || seccion === 'logs') {
    (seccion === 'trafico' ? abrirTraficoWeb : abrirLogs)(cuerpo, (accion, extra) => pedir(id, accion, extra));
    cuerpo.setAttribute('aria-busy', 'false');
    return;
  }
  if (seccion === 'resenas') {
    cuerpo.setAttribute('aria-busy', 'false');
    montarResenas(cuerpo, (accion, extra) => pedir(id, accion, extra));
    return;
  }
  cuerpo.setAttribute('aria-busy', 'true');
  cuerpo.innerHTML = '<p class="cargando">Leyendo su base de datos…</p>';
  try {
    // Los informes de su Super Admin (Casa Tomás, Cristalería BV…), con su propio código.
    if (seccion === 'informe') {
      const opciones = { inicial: actual.informe, alElegir: (informe) => { actual.informe = informe; }, vigente: () => yo === peticion };
      if (await pintarInformes(cuerpo, clienteEnv(id), opciones)) return;
    }
    if (seccion === 'informe') {
      const mes = actual.mes || mesAnterior();
      const r = await pedir(id, 'informe', { mes });
      if (yo !== peticion) return;
      ultimoInforme = r.informe;
      cuerpo.innerHTML = htmlInforme(r.informe, mes);
      return;
    }
    if (seccion === 'control') {
      const r = await pedir(id, 'control', delCliente(id));
      if (yo !== peticion) return;
      cuerpo.innerHTML = htmlControl(r.control);
      return;
    }
    const r = await pedir(id, seccion);
    if (yo !== peticion) return;
    const pintores = { tickets: htmlTickets };
    cuerpo.innerHTML = pintores[seccion](r.datos);
  } catch (error) {
    if (yo !== peticion) return;
    cuerpo.innerHTML = `<div class="aviso"><strong>No se ha podido leer.</strong> ${escapar(error.message)}</div>`;
  } finally {
    if (yo === peticion) cuerpo.setAttribute('aria-busy', 'false');
  }
}

function pintarCabecera(c) {
  vista.querySelector('[data-cliente-nombre]').textContent = c.nombre;
  const { web, adminUrl } = c.datos || {};
  vista.querySelector('[data-cliente-enlaces]').innerHTML = [
    enlace(web) ? `<a href="${enlace(web)}" target="_blank" rel="noopener">Web</a>` : '',
    enlace(adminUrl) ? `<a href="${enlace(adminUrl)}" target="_blank" rel="noopener">Su admin</a>` : '',
  ].filter(Boolean).join(' · ');
}

function pintarGrupo(grupo) {
  const conf = GRUPOS[grupo];
  vista.querySelector('[data-clientes-eyebrow]').textContent = conf.eyebrow;
  vista.querySelector('[data-clientes-titulo]').textContent = conf.titulo;
  vista.querySelector('[data-clientes-texto]').textContent = conf.texto;
  const sub = vista.querySelector('[data-subpestanas-cliente]');
  if (sub.dataset.grupo !== grupo) {
    sub.dataset.grupo = grupo;
    sub.innerHTML = conf.secciones.map(([s, nombre]) => `<button type="button" role="tab" aria-selected="false" tabindex="-1" data-sub-cliente="${s}">${escapar(nombre)}</button>`).join('');
  }
}

// «#clientes», «#clientes/<id>/<sección>» y «#clientes//<sección>» (lo mismo con «#paneles»).
// Sin cliente, Clientes enseña las tarjetas de esa sección; Paneles abre el último cliente visto o pide elegir uno.
export async function cargarClientes(grupo = 'clientes', id = '', seccion = '') {
  if (!GRUPOS[grupo]) grupo = 'clientes';
  const cambiaGrupo = actual.grupo !== grupo;
  pintarGrupo(grupo);
  // Cada apartado de Clientes enseña siempre las tarjetas de todos: «#clientes» abre el primero.
  if (!id && grupo === 'clientes' && seccion !== 'bandeja' && !APARTADOS[seccion]) {
    location.replace(`#clientes//${GRUPOS.clientes.porDefecto}`);
    return;
  }
  // «#clientes//bandeja»: los tickets de todos los clientes en una sola lista.
  if (!id && grupo === 'clientes' && seccion === 'bandeja') {
    actual = { grupo, id: null, seccion };
    marcarPortada(false);
    ficha.hidden = true;
    contenedorLista.hidden = false;
    await cargarBandeja();
    return;
  }
  if (!id && grupo === 'paneles' && seccion && ultimoId) {
    location.replace(`#${grupo}/${ultimoId}/${seccion}`);
    return;
  }
  if (!id) {
    actual = { grupo, id: null, seccion: seccion || GRUPOS[grupo].porDefecto };
    ficha.hidden = true;
    contenedorLista.hidden = false;
    await cargarLista(seccion);
    return;
  }
  // «#clientes/nexo/gasto»: un proyecto propio, que no tiene ficha sino su tarjeta de gasto.
  if (grupo === 'clientes' && esPropio(id, clientesEnv())) {
    actual = { grupo, id: null, propio: id, seccion: 'gasto' };
    ficha.hidden = true;
    contenedorLista.hidden = false;
    await cargarLista('gasto');
    return;
  }
  ultimoId = id;
  actual.grupo = grupo;
  actual.propio = '';
  marcarPortada(false);
  contenedorLista.hidden = true;
  ficha.hidden = false;
  if (!datos) datos = await api('/api/clientes').catch(() => ({ proyectos: [] }));
  const cliente = clienteEnv(id);
  if (!cliente) {
    actual = { ...actual, grupo, id: null };
    vista.querySelector('[data-cliente-nombre]').textContent = '';
    selector.innerHTML = htmlSelector(clientesEnv(), grupo, id, GRUPOS[grupo].porDefecto);
    vista.querySelector('[data-cliente-enlaces]').innerHTML = '';
    cuerpo.innerHTML = `<div class="aviso">${envCargado() ? `En tu .env no hay ningún cliente con el prefijo <code>${escapar(id)}</code>.` : ayudaEnv}</div>`;
    return;
  }
  pintarCabecera(cliente);
  const conf = GRUPOS[grupo];
  const valida = conf.secciones.some(([s]) => s === seccion) ? seccion : conf.porDefecto;
  selector.innerHTML = htmlSelector(clientesEnv(), grupo, id, valida);
  verActual(selector);
  // Casa Tomás tiene además sus propios módulos (ecommerce, asistente, espacios y bot): una pestaña más.
  const sub = vista.querySelector('[data-subpestanas-cliente]');
  sub.querySelector('[data-modulos-propios]')?.remove();
  if (grupo === 'clientes' && esCasaTomas(cliente)) sub.insertAdjacentHTML('beforeend', '<a href="#casatomas" role="tab" aria-selected="false" data-modulos-propios>Módulos propios</a>');
  const cambia = cambiaGrupo || actual.id !== id || actual.seccion !== valida;
  actual = { ...actual, grupo, id, seccion: valida };
  if (cambia) cargarSeccion();
}

// ── Acciones ──

const recargarTickets = () => (actual.id ? cargarSeccion() : cargarBandeja());

async function cambiarEstadoTicket(select) {
  const li = select.closest('[data-ticket]');
  const error = li.querySelector('[data-error-ticket]');
  let motivo = null;
  if (select.value === 'descartada') {
    motivo = prompt('¿Por qué se descarta? Lo verá quien lo envió.');
    if (!motivo) { recargarTickets(); return; }
  }
  select.disabled = true;
  error.hidden = true;
  try {
    await pedir(li.dataset.clienteTicket || actual.id, 'ticket', { ticketId: li.dataset.ticket, estado: select.value, motivo });
    recargarTickets();
  } catch (err) {
    error.textContent = err.message;
    error.hidden = false;
    select.disabled = false;
  }
}

function descargarCsv() {
  const cliente = clienteEnv(actual.id);
  const filas = [['Cliente', 'Mes', ...FILAS_INFORME.map(([, t]) => t)], [cliente.nombre, ultimoInforme.mes, ...FILAS_INFORME.map(([k]) => ultimoInforme[k] ?? '')]];
  const csv = filas.map((f) => f.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }));
  a.download = `informe-${cliente.nombre.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${ultimoInforme.mes}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

// Al cargar u olvidar el .env (aquí, en Paneles o en Superadmin) se vuelve a pintar lo que se ve.
function alCambiar() {
  resumenes.clear();
  portadas.clear();
  ticketsBandeja = null;
  if (vista.hidden) return;
  const { grupo, id, propio, seccion } = actual;
  actual = { ...actual, id: null };
  cargarClientes(grupo, id || propio || '', id || grupo === 'clientes' ? seccion : '');
}

async function leerArchivo(file) {
  try {
    await cargarArchivoEnv(file);
  } catch (error) {
    avisos.innerHTML = `<div class="aviso">${escapar(error.message)}</div>`;
  }
}

export function iniciarClientes() {
  iniciarAuditoria(cuerpo);
  archivoEnv.addEventListener('change', () => { leerArchivo(archivoEnv.files[0]); archivoEnv.value = ''; });
  olvidar.addEventListener('click', olvidarEnvGuardado);
  alCambiarEnv(alCambiar);
  vista.addEventListener('dragover', (e) => e.preventDefault());
  vista.addEventListener('drop', (e) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    leerArchivo(e.dataTransfer.files[0]);
  });
  vista.querySelector('[data-recargar-cliente]').addEventListener('click', () => { olvidarModulos(); cargarSeccion(); });
  vista.querySelector('[data-subpestanas-cliente]').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sub-cliente]');
    if (b) location.hash = `#${actual.grupo}/${actual.id}/${b.dataset.subCliente}`;
  });
  cuerpo.addEventListener('change', (e) => {
    if (e.target.matches('[data-estado-ticket]')) cambiarEstadoTicket(e.target);
    if (e.target.matches('[data-modulo]')) cambiarModulo(e.target);
  });
  cuerpo.addEventListener('click', (e) => {
    if (e.target.closest('[data-csv-informe]')) descargarCsv();
  });
  cuerpo.addEventListener('submit', (e) => {
    if (!e.target.matches('[data-form-informe]')) return;
    e.preventDefault();
    actual.mes = e.target.elements.mes.value;
    cargarSeccion();
  });
  lista.addEventListener('change', (e) => {
    if (e.target.matches('[data-estado-ticket]')) cambiarEstadoTicket(e.target);
    if (e.target.matches('[data-filtro-bandeja]')) { filtroBandeja = e.target.value; pintarBandeja(); }
  });
  // «load» y «error» no burbujean: se escuchan en la captura.
  document.addEventListener('load', (e) => { if (e.target.matches?.('img[data-favicon]')) faviconCargado(e.target); }, true);
  document.addEventListener('error', (e) => { if (e.target.matches?.('img[data-favicon]')) faviconFallido(e.target); }, true);
  lista.addEventListener('submit', (e) => {
    if (!e.target.matches('[data-form-gasto]')) return;
    e.preventDefault();
    const boton = e.target.querySelector('[type="submit"]');
    if (boton.disabled) return;
    boton.disabled = true;
    const proyecto = e.target.dataset.formGasto;
    cambiarPropio(proyecto, 'POST', { proyecto, ...Object.fromEntries(new FormData(e.target)) });
  });
  lista.addEventListener('click', (e) => {
    const gasto = e.target.closest('[data-gasto-baja], [data-gasto-borrar]');
    if (gasto) {
      gasto.disabled = true;
      const { gastoBaja, gastoBorrar } = gasto.dataset;
      cambiarPropio(gasto.closest('[data-editor]').dataset.editor, gastoBaja ? 'PATCH' : 'DELETE', { id: gastoBaja || gastoBorrar });
    }
    if (e.target.closest('[data-recargar-bandeja]')) cargarBandeja();
    const accion = e.target.closest('[data-portada]')?.dataset.portada;
    if (accion === 'actualizar') { portadas.clear(); propios = null; cargarLista(actual.seccion); }
    if (accion === 'cargar') archivoEnv.click();
    if (accion === 'olvidar') olvidarEnvGuardado();
  });
}

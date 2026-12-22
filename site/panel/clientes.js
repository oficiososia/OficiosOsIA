// Apartados «Clientes» y «Paneles»: la gestión común de los admins de cliente. La lista enseña cada
// cliente con su resumen; «#clientes/<id>/<sección>» abre uno con su gasto, informes, logs, auditoría,
// tráfico, reseñas y tickets, y «#paneles/<id>/<sección>» con los usuarios y el control de su panel.
// Todo se lee al momento de la base de datos de ese cliente. Los clientes y sus credenciales salen del
// .env del portátil (credenciales.js): el cliente se identifica por su prefijo (CASATOMAS…) y cada
// petición lleva solo las credenciales de ese cliente. El panel no guarda ninguna.
import { alCambiarEnv, cargarArchivoEnv, clienteEnv, clientesEnv, envCargado, olvidarEnv } from './credenciales.js';
import { api, enlace, escapar, normalizar } from './util.js';

const vista = document.querySelector('[data-vista="clientes"]');
const lista = vista.querySelector('[data-clientes]');
const contenedorLista = vista.querySelector('[data-clientes-lista]');
const avisos = vista.querySelector('[data-avisos-clientes]');
const ficha = vista.querySelector('[data-cliente]');
const cuerpo = vista.querySelector('[data-cliente-cuerpo]');
const archivoEnv = vista.querySelector('[data-env-clientes]');
const olvidar = vista.querySelector('[data-env-olvidar-clientes]');

// Cada apartado de la barra lateral enseña sus secciones; «Tickets» queda dentro de Clientes.
const GRUPOS = {
  clientes: {
    eyebrow: '07 · Clientes',
    titulo: 'Clientes',
    texto: 'Control de gasto, informes, logs, auditoría, tráfico web y reseñas de cada cliente, desde un mismo sitio.',
    secciones: [['gasto', 'Control de gasto'], ['informe', 'Informes'], ['logs', 'Logs'], ['auditoria', 'Auditoría'], ['trafico', 'Tráfico web'], ['resenas', 'Reseñas'], ['tickets', 'Tickets']],
    porDefecto: 'informe',
  },
  paneles: {
    eyebrow: '08 · Paneles',
    titulo: 'Paneles',
    texto: 'Los usuarios de cada cliente y el control de su panel: qué módulos ve su equipo y cuáles salen en el menú de su Super Admin.',
    secciones: [['usuarios', 'Usuarios'], ['control', 'Control paneles']],
    porDefecto: 'usuarios',
  },
};
// Secciones que aún no tienen contenido: se preparan cada una en su propia tarea.
const PRONTO = { gasto: 'El control de gasto', resenas: 'Las reseñas' };
const ESTADOS_TICKET = { nueva: 'Nueva', en_analisis: 'En análisis', aceptada: 'Aceptada', hecha: 'Hecha', descartada: 'Descartada' };
const CLASE_TICKET = { nueva: 'pendiente', en_analisis: 'en-curso', aceptada: 'en-curso', hecha: 'hecha', descartada: 'descartada' };
const ACCIONES = { login: 'Entra', logout: 'Sale', crear: 'Crea', actualizar: 'Cambia', eliminar: 'Borra' };

let datos = null; // { proyectos } del panel, para enlazar cada cliente con su oficina
const resumenes = new Map(); // prefijo → { resumen } o { error }
let actual = { grupo: 'clientes', id: null, seccion: 'informe' };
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
const ayudaEnv = `Carga tu <code>.env</code> de clientes con el botón «Cargar .env» (o suéltalo aquí). Se lee en tu navegador y no se guarda en ningún sitio; al recargar la página hay que volver a cargarlo. Cómo es el .env y cómo sacar cada dato: <a href="#superadmin">Superadmin de clientes</a>.`;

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

function pintarLista(seccionPedida = '') {
  const { grupo } = actual;
  const conf = GRUPOS[grupo];
  const seccion = conf.secciones.some(([s]) => s === seccionPedida) ? seccionPedida : conf.porDefecto;
  const nombre = conf.secciones.find(([s]) => s === seccion)[1];
  const clientes = clientesEnv();
  olvidar.hidden = !clientes.length;
  avisos.innerHTML = clientes.length && seccionPedida ? `<div class="aviso">Elige un cliente para ver <strong>${escapar(nombre)}</strong>.</div>` : '';
  lista.innerHTML = clientes.length
    ? clientes.map((c) => htmlTarjeta(c, grupo, seccion)).join('')
    : `<li class="aviso">${ayudaEnv}</li>`;
}

async function leerResumen(c) {
  try {
    resumenes.set(c.prefijo, await pedir(c.prefijo, 'resumen'));
  } catch (error) {
    resumenes.set(c.prefijo, { error: error.message });
  }
}

async function cargarLista(seccionPedida = '') {
  lista.setAttribute('aria-busy', 'true');
  try {
    if (!datos) datos = await api('/api/clientes').catch(() => ({ proyectos: [] }));
    pintarLista(seccionPedida);
    const pendientes = clientesEnv().filter((c) => !resumenes.has(c.prefijo));
    await Promise.all(pendientes.map(async (c) => {
      await leerResumen(c);
      if (!contenedorLista.hidden) pintarLista(seccionPedida);
    }));
  } finally {
    lista.setAttribute('aria-busy', 'false');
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
  lista.innerHTML = `<li class="bandeja">
    <div class="bandeja__cabeza"><h2>Tickets de los clientes</h2>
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

function htmlUsuarios(usuarios) {
  if (!usuarios.length) return vacio('Este cliente no tiene usuarios.');
  return `<div class="tabla-scroll"><table class="tabla-cliente">
    <thead><tr><th>Usuario</th><th>Rol</th><th>Secciones</th><th>Último acceso</th><th>Alta</th><th></th></tr></thead>
    <tbody>${usuarios.map((u) => `<tr data-usuario-cliente="${escapar(u.id)}">
      <td><strong>${escapar(u.nombre || u.email)}</strong>${u.nombre ? `<br><small>${escapar(u.email)}</small>` : ''}</td>
      <td>${u.superAdmin ? '<span class="estado estado--en-curso">Super admin</span> ' : ''}${escapar(u.roles.join(', ') || '—')}</td>
      <td><small>${u.superAdmin ? 'Todas' : escapar(u.secciones.map((s) => s.clave + (s.editar ? '' : ' (ver)')).join(', ') || 'Ninguna')}</small></td>
      <td>${fecha(u.ultimoAcceso)}</td>
      <td>${fecha(u.creado, false)}</td>
      <td>${u.superAdmin ? '' : `<button type="button" class="btn btn--ghost btn--mini" data-bloquear="${u.bloqueado ? '0' : '1'}">${u.bloqueado ? 'Desbloquear' : 'Bloquear'}</button>`}
        ${u.bloqueado ? '<span class="estado estado--dudas">Bloqueado</span>' : ''}</td>
    </tr>`).join('')}</tbody></table></div>
    <p class="cliente__nota">Para dar de alta usuarios o cambiar sus permisos sigue valiendo la pantalla «Usuarios» de su admin; aquí se ve todo y se bloquea el acceso.</p>`;
}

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

function htmlAuditoria(filas) {
  if (filas === null) return sinModulo('auditoría');
  if (!filas.length) return vacio('Nada en los últimos 30 días.');
  return `<div class="tabla-scroll"><table class="tabla-cliente">
    <thead><tr><th>Cuándo</th><th>Quién</th><th>Qué</th><th>Dónde</th></tr></thead>
    <tbody>${filas.map((f) => `<tr><td>${fecha(f.created_at)}</td><td>${escapar(f.actor_email || 'Sistema')}</td>
      <td>${escapar(ACCIONES[f.accion] || f.accion)}</td><td><small>${escapar(f.tabla || '')}${f.registro_id ? ` · ${escapar(String(f.registro_id).slice(0, 8))}` : ''}</small></td></tr>`).join('')}</tbody></table></div>
    <p class="cliente__nota">Últimos 30 días (hasta 300 movimientos).</p>`;
}

const barras = (filas) => {
  const max = Math.max(1, ...filas.map((f) => f.visitas));
  return `<ol class="barras">${filas.map((f) => `<li><span class="barras__nombre" title="${escapar(f.nombre)}">${escapar(f.nombre)}</span>
    <span class="barras__barra" style="--ancho:${Math.round((f.visitas / max) * 100)}%"></span><span class="barras__num">${num(f.visitas)}</span></li>`).join('')}</ol>`;
};

function htmlTrafico(t) {
  if (t === null) return sinModulo('tráfico web');
  if (!t.diario.length) return vacio('Sin visitas en los últimos 30 días (o aún no se ha sincronizado).');
  const total = t.diario.reduce((s, d) => s + d.visitas, 0);
  const max = Math.max(1, ...t.diario.map((d) => d.visitas));
  const bloque = (titulo, filas) => (filas.length ? `<section class="trafico__bloque"><h3>${titulo}</h3>${barras(filas)}</section>` : '');
  return `<p class="trafico__total"><strong>${num(total)}</strong> visitas en 30 días</p>
    <div class="grafica" role="img" aria-label="Visitas por día">${t.diario.map((d) => `<span style="--alto:${Math.max(2, Math.round((d.visitas / max) * 100))}%" title="${escapar(d.fecha)}: ${num(d.visitas)} visitas"></span>`).join('')}</div>
    <div class="trafico">${bloque('Páginas', t.paginas)}${bloque('Dispositivos', t.dispositivos)}${bloque('Países', t.paises)}${bloque('De dónde vienen', t.origenes)}</div>`;
}

function htmlLogs({ incidencias, fallos }) {
  if (incidencias === null && !fallos.length) return sinModulo('logs');
  const inc = incidencias === null ? '' : incidencias.length
    ? `<div class="tabla-scroll"><table class="tabla-cliente"><thead><tr><th>Incidencia</th><th>Gravedad</th><th>Estado</th><th>Veces</th><th>Última</th></tr></thead>
      <tbody>${incidencias.map((i) => `<tr><td><strong>${escapar(i.titulo)}</strong><br><small>${escapar(i.tipo)} · ${escapar(i.fuente)} · ${escapar(i.entorno)}</small></td>
        <td><span class="estado ${['error', 'critico'].includes(i.gravedad) ? 'estado--dudas' : ''}">${escapar(i.gravedad)}</span></td><td>${escapar(i.estado)}</td>
        <td>${num(i.ocurrencias)}</td><td>${fecha(i.ultima_vez)}</td></tr>`).join('')}</tbody></table></div>`
    : vacio('Sin incidencias en la web.');
  const fal = fallos.length
    ? `<h3>Fallos internos del admin</h3><ul class="lista-simple">${fallos.map((f) => `<li>${fecha(f.created_at)} · <strong>${escapar(f.tipo)}</strong>${f.usuario ? ` · ${escapar(f.usuario)}` : ''}${f.ultimo_error ? `<br><small>${escapar(f.ultimo_error)}</small>` : ''}</li>`).join('')}</ul>`
    : '';
  return `${incidencias === null ? '' : '<h3>Incidencias de la web</h3>'}${inc}${fal}`;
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
  vista.querySelectorAll('[data-sub-cliente]').forEach((b) => {
    const activa = b.dataset.subCliente === seccion;
    b.setAttribute('aria-selected', String(activa));
    b.tabIndex = activa ? 0 : -1;
  });
  if (PRONTO[seccion]) {
    cuerpo.innerHTML = `<p class="pronto">${PRONTO[seccion]} de cada cliente llegará pronto. Se preparará en su propia tarea.</p>`;
    cuerpo.setAttribute('aria-busy', 'false');
    return;
  }
  cuerpo.setAttribute('aria-busy', 'true');
  cuerpo.innerHTML = '<p class="cargando">Leyendo su base de datos…</p>';
  try {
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
    const pintores = { usuarios: htmlUsuarios, tickets: htmlTickets, auditoria: htmlAuditoria, trafico: htmlTrafico, logs: htmlLogs };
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
  const volver = vista.querySelector('[data-volver-clientes]');
  volver.href = `#${grupo}`;
  volver.textContent = '← Todos los clientes';
  const sub = vista.querySelector('[data-subpestanas-cliente]');
  if (sub.dataset.grupo !== grupo) {
    sub.dataset.grupo = grupo;
    sub.innerHTML = conf.secciones.map(([s, nombre]) => `<button type="button" role="tab" aria-selected="false" tabindex="-1" data-sub-cliente="${s}">${escapar(nombre)}</button>`).join('');
  }
}

// «#clientes», «#clientes/<id>/<sección>» y «#clientes//<sección>» (lo mismo con «#paneles»).
// Sin cliente pero con sección (desde la barra lateral), abre el último cliente visto o pide elegir uno.
export async function cargarClientes(grupo = 'clientes', id = '', seccion = '') {
  if (!GRUPOS[grupo]) grupo = 'clientes';
  const cambiaGrupo = actual.grupo !== grupo;
  pintarGrupo(grupo);
  // «#clientes//tickets»: la bandeja con los tickets de todos los clientes.
  if (!id && grupo === 'clientes' && seccion === 'tickets') {
    actual = { grupo, id: null, seccion: 'tickets' };
    ficha.hidden = true;
    contenedorLista.hidden = false;
    await cargarBandeja();
    return;
  }
  if (!id && seccion && ultimoId) {
    location.replace(`#${grupo}/${ultimoId}/${seccion}`);
    return;
  }
  if (!id) {
    actual = { grupo, id: null, seccion: GRUPOS[grupo].porDefecto };
    ficha.hidden = true;
    contenedorLista.hidden = false;
    await cargarLista(seccion);
    return;
  }
  ultimoId = id;
  contenedorLista.hidden = true;
  ficha.hidden = false;
  if (!datos) datos = await api('/api/clientes').catch(() => ({ proyectos: [] }));
  const cliente = clienteEnv(id);
  if (!cliente) {
    actual = { ...actual, grupo, id: null };
    vista.querySelector('[data-cliente-nombre]').textContent = '';
    vista.querySelector('[data-cliente-enlaces]').innerHTML = '';
    cuerpo.innerHTML = `<div class="aviso">${envCargado() ? `En tu .env no hay ningún cliente con el prefijo <code>${escapar(id)}</code>.` : ayudaEnv}</div>`;
    return;
  }
  pintarCabecera(cliente);
  const conf = GRUPOS[grupo];
  const valida = conf.secciones.some(([s]) => s === seccion) ? seccion : conf.porDefecto;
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

async function bloquear(boton) {
  const fila = boton.closest('[data-usuario-cliente]');
  const bloquearlo = boton.dataset.bloquear === '1';
  if (bloquearlo && !confirm('¿Bloquear a este usuario? No podrá entrar en el admin del cliente hasta que lo desbloquees.')) return;
  boton.disabled = true;
  try {
    await pedir(actual.id, 'bloqueo', { usuarioId: fila.dataset.usuarioCliente, bloquear: bloquearlo });
    cargarSeccion();
  } catch (err) {
    alert(err.message);
    boton.disabled = false;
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
  if (vista.hidden) return;
  const { grupo, id, seccion } = actual;
  actual = { ...actual, id: null };
  cargarClientes(grupo, id || '', id ? seccion : '');
}

async function leerArchivo(file) {
  try {
    await cargarArchivoEnv(file);
  } catch (error) {
    avisos.innerHTML = `<div class="aviso">${escapar(error.message)}</div>`;
  }
}

export function iniciarClientes() {
  archivoEnv.addEventListener('change', () => { leerArchivo(archivoEnv.files[0]); archivoEnv.value = ''; });
  olvidar.addEventListener('click', olvidarEnv);
  alCambiarEnv(alCambiar);
  vista.addEventListener('dragover', (e) => e.preventDefault());
  vista.addEventListener('drop', (e) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    leerArchivo(e.dataTransfer.files[0]);
  });
  vista.querySelector('[data-recargar-cliente]').addEventListener('click', cargarSeccion);
  vista.querySelector('[data-subpestanas-cliente]').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sub-cliente]');
    if (b) location.hash = `#${actual.grupo}/${actual.id}/${b.dataset.subCliente}`;
  });
  cuerpo.addEventListener('change', (e) => {
    if (e.target.matches('[data-estado-ticket]')) cambiarEstadoTicket(e.target);
    if (e.target.matches('[data-modulo]')) cambiarModulo(e.target);
  });
  cuerpo.addEventListener('click', (e) => {
    const b = e.target.closest('[data-bloquear]');
    if (b) bloquear(b);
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
  lista.addEventListener('click', (e) => {
    if (e.target.closest('[data-recargar-bandeja]')) cargarBandeja();
  });
}

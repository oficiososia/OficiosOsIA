// Apartado «Casa Tomás» (Clientes › Casa Tomás): sus módulos propios gestionados desde OficiosOsIA.
//   #casatomas/ecommerce/<resumen|pedidos|productos|stock>
//   #casatomas/asistente/<resumen|llamadas|configuracion>
//   #casatomas/espacios
//   #casatomas/bot/<textos|proteccion>
// Las credenciales salen del .env cargado en esta pestaña (prefijo CASATOMAS): cada petición manda
// solo las de Casa Tomás y el servidor abre su base con su clave secreta.
import { alCambiarEnv, cargarArchivoEnv, clientesEnv } from './credenciales.js';
import { htmlSelector } from './portada-clientes.js';
import { api, enlace, escapar } from './util.js';

const vista = document.querySelector('[data-vista="casatomas"]');
const avisos = vista.querySelector('[data-avisos-casatomas]');
const modulosNav = vista.querySelector('[data-casatomas-modulos]');
const subNav = vista.querySelector('[data-casatomas-sub]');
const cuerpo = vista.querySelector('[data-casatomas-cuerpo]');
const sinEnv = vista.querySelector('[data-casatomas-sin-env]');
const archivo = vista.querySelector('[data-casatomas-env]');
const dialogo = document.querySelector('[data-dialogo-casatomas]');

const MODULOS = {
  ecommerce: { nombre: 'Ecommerce', subs: [['resumen', 'Resumen'], ['pedidos', 'Pedidos'], ['productos', 'Productos'], ['stock', 'Stock']] },
  asistente: { nombre: 'Asistente telefónico', subs: [['resumen', 'Resumen'], ['llamadas', 'Llamadas'], ['configuracion', 'Configuración']] },
  espacios: { nombre: 'Espacios', subs: [] },
  bot: { nombre: 'Bot web', subs: [['textos', 'Textos'], ['proteccion', 'Protección y gasto']] },
};
const ESTADOS_PEDIDO = { pendiente: 'Pendiente', confirmado: 'Confirmado', preparando: 'Preparando', enviado: 'Enviado', entregado: 'Entregado', cancelado: 'Cancelado', devuelto: 'Devuelto' };
const CLASE_PEDIDO = { pendiente: 'pendiente', confirmado: 'en-curso', preparando: 'en-curso', enviado: 'en-curso', entregado: 'hecha', cancelado: 'descartada', devuelto: 'dudas' };
const MOVIMIENTOS = { entrada: 'Entrada', salida: 'Salida', ajuste: 'Ajuste (fijar stock)', devolucion: 'Devolución', venta: 'Venta' };
const IDIOMAS = { es: 'Español', en: 'Inglés', fr: 'Francés' };
const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

let actual = { modulo: 'ecommerce', sub: 'resumen' };
let peticion = 0;
// Lo último que se pintó, para no volver a pedirlo al abrir una ficha.
let cache = {};
let filtros = { estado: '', tipo: '', buscar: '', productos: 'bebida', dias: 7, llamadas: '' };

const euros = (n) => (n == null ? '—' : Number(n).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' }));
const num = (n) => (n == null ? '—' : Number(n).toLocaleString('es-ES'));
const fecha = (iso, conHora = true) => (iso ? new Date(iso).toLocaleString('es-ES', conHora
  ? { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const duracion = (s) => (s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '—');
const vacio = (texto) => `<p class="cliente__vacio">${escapar(texto)}</p>`;
const cifras = (lista) => `<dl class="tarjeta-cliente__cifras ct-cifras">${lista.map(([t, v, clase = '']) => `<div><dt>${escapar(t)}</dt><dd class="${clase}">${v}</dd></div>`).join('')}</dl>`;
const opciones = (pares, elegido) => pares.map(([v, t]) => `<option value="${escapar(v)}"${String(v) === String(elegido ?? '') ? ' selected' : ''}>${escapar(t)}</option>`).join('');

// ── Credenciales de Casa Tomás ──

export const esCasaTomas = (c) => c.prefijo === 'CASATOMAS' || /casa\s*tom[aá]s/i.test(c.nombre || '');
const cliente = () => clientesEnv().find((x) => x.prefijo === 'CASATOMAS') || clientesEnv().find(esCasaTomas);
function credenciales() {
  const c = cliente();
  return c?.credenciales?.SUPABASE_URL ? c.credenciales : null;
}

const pedir = (accion, extra = {}) => api('/api/casatomas', { method: 'POST', body: { accion, credenciales: credenciales(), ...extra } });

// ── Pintar ──

function pintarNav() {
  vista.querySelector('[data-selector-clientes]').innerHTML = clientesEnv().length ? htmlSelector(clientesEnv(), 'clientes', cliente()?.prefijo || '', 'gasto') : '';
  modulosNav.innerHTML = Object.entries(MODULOS).map(([m, { nombre }]) => `<a href="#casatomas/${m}" role="tab" aria-selected="${m === actual.modulo}"${m === actual.modulo ? ' aria-current="page"' : ''}>${escapar(nombre)}</a>`).join('');
  const subs = MODULOS[actual.modulo].subs;
  subNav.hidden = !subs.length;
  subNav.innerHTML = subs.map(([s, nombre]) => `<a href="#casatomas/${actual.modulo}/${s}" class="ct-chip"${s === actual.sub ? ' aria-current="page"' : ''}>${escapar(nombre)}</a>`).join('');
}

const PINTORES = {
  'ecommerce/resumen': async () => htmlResumenEcommerce((await pedir('ecommerce')).resumen),
  'ecommerce/pedidos': async () => htmlPedidos((cache.pedidos = (await pedir('pedidos', filtros)).pedidos)),
  'ecommerce/productos': async () => htmlProductos((cache.productos = (await pedir('productos', { tipo: filtros.productos })).productos)),
  'ecommerce/stock': async () => {
    const [b, c, m] = await Promise.all([pedir('productos', { tipo: 'bebida' }), pedir('productos', { tipo: 'comida' }), pedir('movimientos')]);
    cache.stock = [...b.productos, ...c.productos];
    return htmlStock(cache.stock, m.movimientos);
  },
  'asistente/resumen': async () => htmlResumenAsistente((cache.asistente = (await pedir('asistente', { dias: filtros.dias, tipo: filtros.llamadas })).asistente)),
  'asistente/llamadas': async () => htmlLlamadas((cache.asistente = (await pedir('asistente', { dias: filtros.dias, tipo: filtros.llamadas })).asistente)),
  'asistente/configuracion': async () => htmlConfigAsistente((cache.asistente = (await pedir('asistente', { dias: 1 })).asistente)),
  espacios: async () => htmlEspacios((cache.espacios = await pedir('espacios'))),
  'bot/textos': async () => htmlTextosBot((cache.bot = (await pedir('botWeb')).bot)),
  'bot/proteccion': async () => htmlProteccionBot((cache.bot = (await pedir('botWeb')).bot)),
};

async function pintar() {
  pintarNav();
  const listo = Boolean(credenciales());
  sinEnv.hidden = listo;
  cuerpo.hidden = !listo;
  if (!listo) return;
  const clave = MODULOS[actual.modulo].subs.length ? `${actual.modulo}/${actual.sub}` : actual.modulo;
  const yo = ++peticion;
  cuerpo.setAttribute('aria-busy', 'true');
  cuerpo.innerHTML = '<p class="cargando">Leyendo de la base de Casa Tomás…</p>';
  try {
    const html = await PINTORES[clave]();
    if (yo === peticion) cuerpo.innerHTML = html;
  } catch (error) {
    if (yo === peticion) cuerpo.innerHTML = `<p class="tarjeta-cliente__error" role="alert">${escapar(error.message)}</p>`;
  } finally {
    if (yo === peticion) cuerpo.removeAttribute('aria-busy');
  }
}

// ── Ecommerce ──

function barrasDias(dias, campo, formato) {
  const max = Math.max(1, ...dias.map((d) => d[campo]));
  return `<div class="grafica" role="img" aria-label="Ventas por día, últimos 30 días">${dias.map((d) => `<span style="--alto:${Math.max(2, Math.round((d[campo] / max) * 100))}%" title="${escapar(d.fecha)}: ${escapar(formato(d[campo]))}"></span>`).join('')}</div>`;
}

function htmlResumenEcommerce(r) {
  return `${cifras([
    ['Ventas hoy', euros(r.hoy.ventas), 'destaca'], ['Pedidos hoy', num(r.hoy.pedidos)],
    ['Esta semana', euros(r.semana.ventas)], ['Este mes', euros(r.mes.ventas)],
    ['Ticket medio (mes)', euros(r.ticketMedio)], ['Pendientes', num(r.pendientes), r.pendientes ? 'alerta' : ''],
  ])}
  <h3>Ventas de los últimos 30 días</h3>${barrasDias(r.porDia, 'ventas', euros)}
  <div class="trafico">
    <section class="trafico__bloque"><h3>Lo más vendido</h3>${r.masVendidos.length ? `<ol class="lista-simple">${r.masVendidos.map((p) => `<li><strong>${escapar(p.nombre)}</strong> · ${num(p.unidades)} uds · ${euros(p.ingresos)}</li>`).join('')}</ol>` : vacio('Aún no hay ventas.')}</section>
    <section class="trafico__bloque"><h3>Stock bajo (5 o menos)</h3>${r.stockBajo.length ? `<ul class="lista-simple">${r.stockBajo.map((s) => `<li>${escapar(s.nombre)} · <strong class="${s.stock ? '' : 'alerta'}">${num(s.stock)}</strong></li>`).join('')}</ul>` : vacio('Todo con stock.')}</section>
  </div>`;
}

function htmlPedidos(lista) {
  const barra = `<form class="ct-filtros" data-ct-filtro-pedidos>
    <label class="filtro">Estado <select name="estado"><option value="">Todos</option>${opciones(Object.entries(ESTADOS_PEDIDO), filtros.estado)}</select></label>
    <label class="filtro">Venta <select name="tipo">${opciones([['', 'Todas'], ['online', 'Online'], ['presencial', 'En tienda (TPV)']], filtros.tipo)}</select></label>
    <label class="filtro ct-buscar">Buscar <input type="search" name="buscar" value="${escapar(filtros.buscar)}" placeholder="Nº, nombre, email o ticket"></label>
    <button type="submit" class="btn btn--ghost btn--mini">Filtrar</button></form>`;
  if (!lista.length) return barra + vacio('No hay pedidos con esos filtros.');
  return `${barra}<div class="tabla-scroll"><table class="tabla-cliente">
    <thead><tr><th>Pedido</th><th>Cliente</th><th>Fecha</th><th>Total</th><th>Pago</th><th>Estado</th><th></th></tr></thead>
    <tbody>${lista.map((p) => `<tr data-pedido="${escapar(p.id)}">
      <td><strong>${escapar(p.numero_pedido || p.numero_ticket || '—')}</strong><br><small>${p.tipo_venta === 'presencial' ? 'En tienda' : 'Online'}</small></td>
      <td>${escapar(p.nombre_completo || '—')}${p.email ? `<br><small>${escapar(p.email)}</small>` : ''}</td>
      <td>${fecha(p.created_at)}</td><td>${euros(p.total)}</td>
      <td>${p.pagado ? '<span class="estado estado--hecha">Pagado</span>' : '<span class="estado estado--pendiente">Sin pagar</span>'}<br><small>${escapar(p.metodo_pago || '')}</small></td>
      <td><select data-estado-pedido aria-label="Estado del pedido ${escapar(p.numero_pedido || '')}">${opciones(Object.entries(ESTADOS_PEDIDO), p.estado)}</select></td>
      <td><button type="button" class="btn btn--ghost btn--mini" data-ver-pedido>Ver</button></td></tr>`).join('')}</tbody></table></div>
    <p class="cliente__nota">Los 300 últimos. Al pasar a «Enviado» o «Entregado» se apunta la fecha.</p>`;
}

function htmlPedido(p) {
  return `<div class="ct-ficha">
    ${cifras([['Total', euros(p.total), 'destaca'], ['Subtotal', euros(p.subtotal)], ['Envío', euros(p.gastos_envio)], ['IVA', euros(p.iva)], ['Descuento', euros(p.descuento)]])}
    <p><strong>${escapar(p.nombre_completo || 'Sin nombre')}</strong>${p.email ? ` · ${escapar(p.email)}` : ''}${p.telefono ? ` · ${escapar(p.telefono)}` : ''}<br>
      ${escapar([p.direccion_envio, p.codigo_postal_envio, p.ciudad_envio, p.pais_envio].filter(Boolean).join(', ') || 'Sin dirección de envío')}</p>
    <p class="cliente__nota">${escapar(ESTADOS_PEDIDO[p.estado] || p.estado || '')} · creado ${fecha(p.created_at)}${p.fecha_envio ? ` · enviado ${fecha(p.fecha_envio)}` : ''}${p.fecha_entrega ? ` · entregado ${fecha(p.fecha_entrega)}` : ''}${p.metodo_pago ? ` · ${escapar(p.metodo_pago)}` : ''}</p>
    <table class="tabla-cliente"><thead><tr><th>Producto</th><th>Uds</th><th>Precio</th><th>Total</th></tr></thead>
      <tbody>${p.lineas.map((l) => `<tr><td>${escapar(l.nombre_producto)}</td><td>${num(l.cantidad)}</td><td>${euros(l.precio_unitario)}</td><td>${euros(l.total_linea)}</td></tr>`).join('') || '<tr><td colspan="4">Sin líneas.</td></tr>'}</tbody></table>
    ${p.notas_cliente ? `<p><strong>Nota del cliente:</strong> ${escapar(p.notas_cliente)}</p>` : ''}
    <form class="ct-form" data-ct-seguimiento="${escapar(p.id)}">
      <div class="campo-fila"><label class="campo">Transportista<input name="transportista" maxlength="120" value="${escapar(p.transportista || '')}"></label>
        <label class="campo">Nº de seguimiento<input name="numeroSeguimiento" maxlength="120" value="${escapar(p.numero_seguimiento || '')}"></label></div>
      <label class="campo">Notas internas<textarea name="notasInternas" maxlength="4000" rows="3">${escapar(p.notas_internas || '')}</textarea></label>
      <label class="ct-check"><input type="checkbox" name="pagado"${p.pagado ? ' checked' : ''}> Pagado</label>
      <p class="error" data-ct-error role="alert" hidden></p>
      <div class="dialogo__pie ct-pie"><button type="submit" class="btn btn--amber">Guardar</button></div>
    </form></div>`;
}

function htmlProductos(lista) {
  const barra = `<div class="ct-filtros"><div class="ct-chips" role="group" aria-label="Tipo de producto">
      ${[['bebida', 'Bebidas'], ['comida', 'Comida']].map(([t, n]) => `<button type="button" class="ct-chip" data-ct-tipo="${t}" aria-pressed="${filtros.productos === t}">${n}</button>`).join('')}</div>
    <button type="button" class="btn btn--amber btn--mini" data-ct-nuevo-producto>＋ Producto</button></div>`;
  if (!lista.length) return barra + vacio('No hay productos.');
  return `${barra}<div class="tabla-scroll"><table class="tabla-cliente">
    <thead><tr><th>Producto</th><th>Categoría</th><th>Precio</th><th>Coste</th><th>Stock</th><th>En la tienda</th><th></th></tr></thead>
    <tbody>${lista.map((p) => `<tr data-producto="${escapar(p.id)}">
      <td>${enlace(p.imagen_url) ? `<img class="ct-foto" src="${enlace(p.imagen_url)}" alt="" loading="lazy">` : ''}<strong>${escapar(p.nombre)}</strong>${p.featured ? ' <span class="estado estado--en-curso">Destacado</span>' : ''}</td>
      <td>${escapar(p.categoria || '—')}</td><td>${euros(p.precio_eur)}</td><td>${euros(p.precio_coste)}</td>
      <td class="${(p.stock || 0) <= 5 ? 'alerta' : ''}">${num(p.stock ?? 0)}</td>
      <td>${p.activado === false ? '<span class="estado estado--pausado">Oculto</span>' : '<span class="estado estado--activo">Visible</span>'}</td>
      <td><button type="button" class="btn btn--ghost btn--mini" data-editar-producto>Editar</button></td></tr>`).join('')}</tbody></table></div>`;
}

function htmlFormProducto(p, tipo) {
  const extra = tipo === 'bebida'
    ? `<div class="campo-fila"><label class="campo">Denominación de origen<input name="denominacion_origen" value="${escapar(p.denominacion_origen || '')}"></label>
        <label class="campo">Región<input name="ubicacion_region" value="${escapar(p.ubicacion_region || '')}"></label></div>
       <label class="campo">País<input name="ubicacion_pais" value="${escapar(p.ubicacion_pais || '')}"></label>`
    : `<div class="campo-fila"><label class="campo">Origen<input name="origen" value="${escapar(p.origen || '')}"></label>
        <label class="campo">Peso<input name="peso" value="${escapar(p.peso || '')}" placeholder="p. ej. 500 g"></label></div>`;
  return `<form class="ct-form" data-ct-producto="${escapar(p.id || '')}" data-tipo="${tipo}">
    <label class="campo">Nombre<input name="nombre" required maxlength="200" value="${escapar(p.nombre || '')}"></label>
    <div class="campo-fila"><label class="campo">Categoría<input name="categoria" maxlength="120" value="${escapar(p.categoria || '')}" list="ct-categorias"></label>
      <label class="campo">Orden<input name="orden" type="number" min="0" step="1" value="${escapar(p.orden ?? '')}"></label></div>
    <datalist id="ct-categorias">${[...new Set((cache.productos || []).map((x) => x.categoria).filter(Boolean))].map((c) => `<option value="${escapar(c)}">`).join('')}</datalist>
    <div class="campo-fila"><label class="campo">Precio de venta (€)<input name="precio_eur" type="number" min="0" step="0.01" value="${escapar(p.precio_eur ?? '')}"></label>
      <label class="campo">Precio de coste (€)<input name="precio_coste" type="number" min="0" step="0.01" value="${escapar(p.precio_coste ?? '')}"></label></div>
    ${extra}
    <label class="campo">Descripción<textarea name="descripcion" rows="3" maxlength="4000">${escapar(p.descripcion || '')}</textarea></label>
    <label class="campo">Foto (dirección https://)<input name="imagen_url" type="url" maxlength="1000" value="${escapar(p.imagen_url || '')}"></label>
    <label class="ct-check"><input type="checkbox" name="activado"${p.activado === false ? '' : ' checked'}> Visible en la tienda</label>
    <label class="ct-check"><input type="checkbox" name="featured"${p.featured ? ' checked' : ''}> Destacado</label>
    ${p.id ? '' : '<p class="cliente__nota">Empieza con stock 0: súbelo en «Stock» con una entrada.</p>'}
    <p class="error" data-ct-error role="alert" hidden></p>
    <div class="dialogo__pie ct-pie">${p.id ? '<button type="button" class="btn btn--ghost" data-borrar-producto>Borrar</button>' : ''}<button type="submit" class="btn btn--amber">Guardar</button></div>
  </form>`;
}

function htmlStock(lista, movimientos) {
  const filas = [...lista].sort((a, b) => (a.stock ?? 0) - (b.stock ?? 0));
  return `<form class="ct-form ct-stock" data-ct-stock>
      <label class="campo">Producto<select name="producto" required>${filas.map((p) => `<option value="${escapar(`${p.tipo}:${p.id}`)}">${escapar(p.nombre)} (${num(p.stock ?? 0)})</option>`).join('')}</select></label>
      <label class="campo">Movimiento<select name="movimiento">${opciones(Object.entries(MOVIMIENTOS).filter(([k]) => k !== 'venta'), 'entrada')}</select></label>
      <label class="campo">Cantidad<input name="cantidad" type="number" min="0" step="1" required></label>
      <label class="campo">Motivo<input name="motivo" maxlength="500" placeholder="Opcional"></label>
      <button type="submit" class="btn btn--amber">Apuntar</button>
      <p class="error" data-ct-error role="alert" hidden></p></form>
    <div class="trafico">
      <section class="trafico__bloque"><h3>Inventario</h3><div class="tabla-scroll ct-alto"><table class="tabla-cliente"><thead><tr><th>Producto</th><th>Tipo</th><th>Stock</th></tr></thead>
        <tbody>${filas.map((p) => `<tr><td>${escapar(p.nombre)}${p.activado === false ? ' <small>(oculto)</small>' : ''}</td><td>${p.tipo === 'bebida' ? 'Bebida' : 'Comida'}</td><td class="${(p.stock || 0) <= 5 ? 'alerta' : ''}"><strong>${num(p.stock ?? 0)}</strong></td></tr>`).join('')}</tbody></table></div></section>
      <section class="trafico__bloque"><h3>Historial</h3>${movimientos.length ? `<div class="tabla-scroll ct-alto"><table class="tabla-cliente"><thead><tr><th>Cuándo</th><th>Producto</th><th>Movimiento</th><th>Stock</th></tr></thead>
        <tbody>${movimientos.map((m) => `<tr><td>${fecha(m.created_at)}</td><td>${escapar(m.nombre)}<br><small>${escapar(m.motivo || '')}</small></td><td>${escapar(MOVIMIENTOS[m.tipo_movimiento] || m.tipo_movimiento)} · ${num(m.cantidad)}</td><td>${num(m.stock_anterior)} → <strong>${num(m.stock_nuevo)}</strong></td></tr>`).join('')}</tbody></table></div>` : vacio('Sin movimientos.')}</section>
    </div>`;
}

// ── Asistente telefónico ──

function htmlModo(a) {
  const bot = a.config.modo === 'bot';
  return `<div class="ct-modo"><span>Ahora atiende: <strong>${bot ? '🤖 el bot' : '👤 una persona'}</strong>${a.config.horarioActivo ? ' <small>(con horario automático)</small>' : ''}</span>
    <button type="button" class="btn ${bot ? 'btn--ghost' : 'btn--amber'} btn--mini" data-ct-modo="${bot ? 'human' : 'bot'}">${bot ? 'Pasar a persona' : 'Pasar al bot'}</button></div>`;
}

const filtroLlamadas = () => `<form class="ct-filtros" data-ct-filtro-llamadas>
  <label class="filtro">Periodo <select name="dias">${opciones([[1, 'Hoy'], [7, '7 días'], [30, '30 días'], [90, '90 días']], filtros.dias)}</select></label>
  <label class="filtro">Atendidas por <select name="tipo">${opciones([['', 'Todas'], ['bot', 'Bot'], ['human', 'Persona']], filtros.llamadas)}</select></label>
  <button type="submit" class="btn btn--ghost btn--mini">Ver</button></form>`;

const listaBarras = (filas) => {
  if (!filas.length) return vacio('Sin datos.');
  const max = Math.max(1, ...filas.map((f) => f.n));
  return `<ol class="barras">${filas.slice(0, 8).map((f) => `<li><span class="barras__nombre" title="${escapar(f.nombre)}">${escapar(f.nombre)}</span><span class="barras__barra" style="--ancho:${Math.round((f.n / max) * 100)}%"></span><span class="barras__num">${num(f.n)}</span></li>`).join('')}</ol>`;
};

function htmlResumenAsistente(a) {
  const m = a.metricas;
  return `${htmlModo(a)}${filtroLlamadas()}
    ${cifras([['Llamadas', num(m.total), 'destaca'], ['Duración media', duracion(m.duracionMedia)], ['Coste', euros(m.costeEur)],
    ['Con éxito', `${num(m.exito)} %`], ['Acaban en reserva', `${num(m.reservas)} %`], ['Pasadas a persona', `${num(m.transferidas)} %`]])}
    ${m.porDia.length ? `<h3>Llamadas por día</h3><div class="grafica" role="img" aria-label="Llamadas por día">${m.porDia.map((d) => `<span style="--alto:${Math.max(2, Math.round((d.n / Math.max(1, ...m.porDia.map((x) => x.n))) * 100))}%" title="${escapar(d.fecha)}: ${num(d.n)}"></span>`).join('')}</div>` : ''}
    <div class="trafico">
      <section class="trafico__bloque"><h3>Para qué llaman</h3>${listaBarras(m.porIntencion)}</section>
      <section class="trafico__bloque"><h3>Cómo acaban</h3>${listaBarras(m.porFinal)}</section>
      <section class="trafico__bloque"><h3>Sentimiento</h3>${listaBarras(m.porSentimiento)}</section>
      <section class="trafico__bloque"><h3>Por qué fallan</h3>${listaBarras(m.porMotivoFallo)}</section>
    </div>
    <h3>Alertas</h3>${a.alertas.length ? `<ul class="lista-simple">${a.alertas.map((x) => `<li>${fecha(x.created_at)} · <strong>${escapar(x.titulo)}</strong>${x.mensaje ? `<br><small>${escapar(x.mensaje)}</small>` : ''}</li>`).join('')}</ul>` : vacio('Sin alertas de llamadas.')}`;
}

function htmlLlamadas(a) {
  return `${filtroLlamadas()}${a.llamadas.length ? `<div class="tabla-scroll"><table class="tabla-cliente">
    <thead><tr><th>Cuándo</th><th>Quién llama</th><th>Atiende</th><th>Duración</th><th>Resultado</th><th>Resumen</th><th></th></tr></thead>
    <tbody>${a.llamadas.map((l) => `<tr data-llamada="${escapar(l.id)}"><td>${fecha(l.started_at || l.created_at)}</td><td>${escapar(l.caller_number || 'Oculto')}</td>
      <td>${l.call_type === 'bot' ? 'Bot' : l.call_type === 'human' ? 'Persona' : escapar(l.call_type || '—')}</td><td>${duracion(l.duration_seconds)}</td>
      <td>${l.reserva ? '<span class="estado estado--hecha">Reserva</span> ' : ''}${l.success_evaluation === 'Pass' ? '<span class="estado estado--activo">Bien</span>' : l.success_evaluation === 'Fail' ? '<span class="estado estado--dudas">Mal</span>' : ''}<br><small>${escapar(l.ended_reason || '')}</small></td>
      <td><small>${escapar((l.summary || '').slice(0, 140))}${(l.summary || '').length > 140 ? '…' : ''}</small></td>
      <td><button type="button" class="btn btn--ghost btn--mini" data-ver-llamada>Ver</button></td></tr>`).join('')}</tbody></table></div>
    <p class="cliente__nota">Las 200 últimas del periodo.</p>` : vacio('Sin llamadas en ese periodo.')}`;
}

function htmlLlamada(l) {
  const json = (v) => (v && (Array.isArray(v) ? v.length : Object.keys(v).length) ? `<pre class="ct-json">${escapar(JSON.stringify(v, null, 2))}</pre>` : '<p class="cliente__nota">—</p>');
  return `<div class="ct-ficha">${cifras([['Duración', duracion(l.duration_seconds)], ['Coste', euros(l.cost_total_eur)], ['Sentimiento', escapar(l.sentiment || '—')], ['Evaluación', escapar(l.success_evaluation || '—')]])}
    <p>${fecha(l.started_at)} · ${escapar(l.caller_number || 'Número oculto')} · ${escapar(l.ended_reason || '')}</p>
    <h3>Resumen</h3><p>${escapar(l.summary || 'Sin resumen.')}</p>
    <h3>Datos sacados de la llamada</h3>${json(l.structured_data)}
    <details><summary>Herramientas usadas y extracción de la reserva</summary>${json(l.tool_calls)}${json(l.reservation_extraction)}</details></div>`;
}

function htmlConfigAsistente(a) {
  const c = a.config;
  const horario = DIAS.map((nombre, i) => c.horario.find((d) => d.day === i) || { day: i, ranges: [] });
  cache.horario = horario.map((d) => ({ day: d.day, ranges: (d.ranges || []).map((r) => ({ ...r })) }));
  return `${htmlModo(a)}
    <form class="ct-form" data-ct-datos-telefono><h3>Datos que usa el bot</h3>
      <div class="campo-fila"><label class="campo">Nombre del restaurante<input name="nombre" required maxlength="120" value="${escapar(c.nombre || '')}"></label>
        <label class="campo">Teléfono al que pasa las llamadas<input name="desvio" maxlength="30" value="${escapar(c.desvio || '')}"></label></div>
      <div class="campo-fila"><label class="campo">Dirección<input name="direccion" maxlength="300" value="${escapar(c.direccion || '')}"></label>
        <label class="campo">Máximo de comensales por reserva<input name="maxComensales" type="number" min="1" max="200" value="${escapar(c.maxComensales ?? '')}"></label></div>
      <label class="campo">Horario de apertura (lo que dice el bot)<textarea name="horarioApertura" rows="2" maxlength="500">${escapar(c.horarioApertura || '')}</textarea></label>
      <label class="campo">Saludo<textarea name="saludo" rows="2" maxlength="1000">${escapar(c.saludo || '')}</textarea></label>
      <p class="cliente__nota">Número del asistente: ${escapar(c.telefono || '—')}</p>
      <p class="error" data-ct-error role="alert" hidden></p>
      <div class="ct-pie"><button type="submit" class="btn btn--amber btn--mini">Guardar datos</button></div></form>
    <form class="ct-form" data-ct-horario><h3>Horario automático (bot o persona según la hora)</h3>
      <label class="ct-check"><input type="checkbox" name="activo"${c.horarioActivo ? ' checked' : ''}> Activar el cambio automático (mientras esté encendido, el botón «Pasar al bot / a persona» no manda; fuera de las franjas atiende el bot)</label>
      <div data-ct-dias>${htmlDias()}</div>
      <p class="error" data-ct-error role="alert" hidden></p>
      <div class="ct-pie"><button type="submit" class="btn btn--amber btn--mini">Guardar horario</button></div></form>
    <form class="ct-form" data-ct-respuestas><h3>Textos del bot</h3>
      <p class="cliente__nota">Deja vacío un texto para que use el de siempre. Las palabras entre llaves, como {fecha}, las rellena el bot.</p>
      ${htmlRespuestas(c.respuestas)}
      <p class="error" data-ct-error role="alert" hidden></p>
      <div class="ct-pie"><button type="submit" class="btn btn--amber btn--mini">Guardar textos</button></div></form>`;
}

function htmlDias() {
  return cache.horario.map((d) => `<div class="ct-dia" data-dia="${d.day}"><strong>${DIAS[d.day]}</strong>
    ${d.ranges.length ? d.ranges.map((r, j) => `<span class="ct-franja" data-franja="${j}"><input type="time" name="start" value="${escapar(r.start)}" aria-label="Desde"> – <input type="time" name="end" value="${escapar(r.end)}" aria-label="Hasta">
      <select name="mode" aria-label="Quién atiende">${opciones([['human', 'Persona'], ['bot', 'Bot']], r.mode)}</select>
      <button type="button" class="boton-texto" data-quitar-franja aria-label="Quitar franja">×</button></span>`).join('') : '<small>Sin franjas: atiende el bot</small>'}
    <button type="button" class="boton-texto" data-anadir-franja>＋ Franja</button></div>`).join('');
}

// Claves de los textos del bot (las mismas que en el panel de Casa Tomás).
const TEXTOS_BOT = [
  ['General', [['transfer_to_human', 'Transferir a humano'], ['transfer_call', 'Pasar llamada']]],
  ['Disponibilidad', [['availability_found', 'Hay disponibilidad'], ['availability_not_found', 'Sin disponibilidad']]],
  ['Crear reserva', [['reservation_created', 'Reserva creada'], ['reservation_blacklist', 'Cliente en lista negra'], ['reservation_group_large', 'Grupo demasiado grande'], ['reservation_today', 'Reserva para hoy'], ['reservation_cutoff', 'Demasiado tarde'], ['reservation_max_phone', 'Límite por teléfono'], ['reservation_max_email', 'Límite por email'], ['reservation_no_availability', 'Sin disponibilidad al crear'], ['reservation_no_phone', 'Sin teléfono'], ['reservation_error', 'Error al crear']]],
  ['Buscar reserva', [['find_no_phone', 'Sin número verificado'], ['find_not_found', 'No encontrada'], ['find_found_one', 'Una reserva'], ['find_found_many', 'Varias reservas'], ['find_error', 'Error al buscar']]],
  ['Modificar reserva', [['modify_not_found', 'No encontrada'], ['modify_24h', 'Regla de 24 h'], ['modify_no_availability', 'Sin disponibilidad'], ['modify_success', 'Modificada'], ['modify_error', 'Error al modificar']]],
  ['Cancelar reserva', [['cancel_not_found', 'No encontrada'], ['cancel_24h', 'Regla de 24 h'], ['cancel_success', 'Cancelada'], ['cancel_error', 'Error al cancelar']]],
  ['Validaciones', [['validation_date_past', 'Fecha pasada'], ['validation_date_today', 'Fecha de hoy'], ['validation_date_too_far', 'Fecha muy lejana'], ['validation_cutoff', 'Corte horario'], ['validation_party_range', 'Número de comensales']]],
];

const htmlRespuestas = (r) => TEXTOS_BOT.map(([grupo, claves]) => `<details class="ct-grupo"><summary>${escapar(grupo)} <small>(${claves.filter(([k]) => r[k]).length}/${claves.length} cambiados)</small></summary>
  ${claves.map(([k, t]) => `<label class="campo">${escapar(t)}<textarea name="${k}" rows="2" maxlength="1000" placeholder="Texto de siempre">${escapar(r[k] || '')}</textarea></label>`).join('')}</details>`).join('');

// ── Espacios ──

function htmlEspacios({ espacios, aforo }) {
  return `<div class="ct-filtros"><p class="trafico__total">Aforo por turno: <strong>${num(aforo)}</strong> plazas${espacios.some((e) => e.activa && e.privada) ? ' <small>(sin las salas privadas)</small>' : ''}</p>
    <button type="button" class="btn btn--amber btn--mini" data-ct-nuevo-espacio>＋ Espacio</button></div>
    ${espacios.length ? `<div class="tabla-scroll"><table class="tabla-cliente"><thead><tr><th>Sala</th><th>Capacidad</th><th>Mesas</th><th>Estado</th><th></th></tr></thead>
      <tbody>${espacios.map((e) => `<tr data-espacio="${escapar(e.id)}"><td><strong>${escapar(e.nombre)}</strong>${e.privada ? ' <span class="estado estado--en-curso">Privada</span>' : ''}<br><small>${escapar(e.descripcion || 'Sin descripción')}</small></td>
        <td>${num(e.capacidad)}</td><td>${num(e.mesas)} <small>(${num(e.plazasMesas)} plazas)</small>${e.mesas && e.plazasMesas !== e.capacidad ? '<br><small class="alerta">No cuadra con la capacidad</small>' : ''}</td>
        <td>${e.activa ? '<span class="estado estado--activo">Activo</span>' : '<span class="estado estado--pausado">Inactivo</span>'}</td>
        <td><button type="button" class="btn btn--ghost btn--mini" data-editar-espacio>Editar</button></td></tr>`).join('')}</tbody></table></div>` : vacio('No hay espacios.')}
    <p class="cliente__nota">La capacidad es el aforo que se ofrece por turno. El plano y las mesas se dibujan en el panel de Casa Tomás.</p>`;
}

function htmlFormEspacio(e = {}) {
  return `<form class="ct-form" data-ct-espacio="${escapar(e.id || '')}">
    <label class="campo">Nombre<input name="nombre" required maxlength="120" value="${escapar(e.nombre || '')}"></label>
    <label class="campo">Descripción<textarea name="descripcion" rows="2" maxlength="1000">${escapar(e.descripcion || '')}</textarea></label>
    <label class="campo">Capacidad (plazas por turno)<input name="capacidad" type="number" min="1" max="500" required value="${escapar(e.capacidad ?? '')}"></label>
    <label class="ct-check"><input type="checkbox" name="activa"${e.activa === false ? '' : ' checked'}> Activo (admite reservas)</label>
    <p class="error" data-ct-error role="alert" hidden></p>
    <div class="dialogo__pie ct-pie">${e.id ? '<button type="button" class="btn btn--ghost" data-borrar-espacio>Borrar</button>' : ''}<button type="submit" class="btn btn--amber">Guardar</button></div></form>`;
}

// ── Bot web ──

function htmlTextosBot(b) {
  return Object.entries(IDIOMAS).map(([idioma, nombre]) => {
    const t = b.textos[idioma] || {};
    return `<details class="ct-grupo"${idioma === 'es' ? ' open' : ''}><summary>${nombre}${t.actualizada ? ` <small>· cambiado ${fecha(t.actualizada)}</small>` : ' <small>· sin textos</small>'}</summary>
      <form class="ct-form" data-ct-textos-bot="${idioma}">
        <label class="campo">Tono<input name="tono" maxlength="4000" value="${escapar(t.tono || '')}" placeholder="Cercano, elegante…"></label>
        <label class="campo">Mensaje de bienvenida<textarea name="mensaje_bienvenida" rows="2" maxlength="4000">${escapar(t.mensaje_bienvenida || '')}</textarea></label>
        <label class="campo">Platos recomendados (separados por comas)<textarea name="platos_recomendados" rows="2" maxlength="4000">${escapar(t.platos_recomendados || '')}</textarea></label>
        <label class="campo">Vinos recomendados (separados por comas)<textarea name="vinos_recomendados" rows="2" maxlength="4000">${escapar(t.vinos_recomendados || '')}</textarea></label>
        <label class="campo">Instrucciones (horario, contacto, dirección…)<textarea name="instrucciones_extra" rows="5" maxlength="8000">${escapar(t.instrucciones_extra || '')}</textarea></label>
        <label class="campo">Frases propias<textarea name="frases_personalizadas" rows="3" maxlength="4000">${escapar(t.frases_personalizadas || '')}</textarea></label>
        <p class="error" data-ct-error role="alert" hidden></p>
        <div class="ct-pie"><button type="submit" class="btn btn--amber btn--mini">Guardar ${nombre.toLowerCase()}</button></div></form></details>`;
  }).join('') + '<p class="cliente__nota">El bot de la web usa estos textos en la siguiente conversación. Si cambias el español, revisa también inglés y francés.</p>';
}

const CAMPOS_PROTECCION = [
  ['max_req_dia', 'Mensajes al día (en total)'], ['max_req_ip_hora', 'Mensajes por hora y por IP'], ['max_req_sesion_hora', 'Mensajes por hora y por conversación'],
  ['max_turnos', 'Turnos por conversación'], ['max_chars', 'Letras por mensaje'], ['max_output_tokens', 'Largo máximo de la respuesta (tokens)'],
  ['duracion_max_min', 'Minutos por conversación'], ['presupuesto_dia_usd', 'Gasto máximo al día (USD)'], ['alerta_pct', 'Avisar al llegar al (% del gasto)'],
];

function htmlProteccionBot(b) {
  const p = b.proteccion;
  const u = b.uso30;
  const hoy = b.uso.find((x) => x.dia === new Date().toLocaleDateString('sv-SE'));
  const usoHtml = `${cifras([['Hoy', `${num(hoy?.peticiones ?? 0)} msgs · $${num(hoy?.coste_usd ?? 0)}`, 'destaca'], ['Mensajes (30 días)', num(u.peticiones)], ['Conversaciones', num(u.conversaciones)], ['Rechazados', num(u.rechazadas)], ['Gasto (30 días)', `$${num(u.costeUsd)}`]])}
    ${b.uso.length ? `<div class="tabla-scroll ct-alto"><table class="tabla-cliente"><thead><tr><th>Día</th><th>Mensajes</th><th>Conversaciones</th><th>Rechazados</th><th>Tokens</th><th>Gasto</th></tr></thead>
      <tbody>${b.uso.map((d) => `<tr><td>${escapar(d.dia)}</td><td>${num(d.peticiones)}</td><td>${num(d.conversaciones)}</td><td>${num(d.rechazadas)}</td><td>${num((d.prompt_tokens || 0) + (d.completion_tokens || 0))}</td><td>$${num(d.coste_usd)}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
  if (!p) return `${usoHtml}${vacio('Casa Tomás aún no tiene la protección del chat en su base (tabla chat_web_config).')}`;
  return `${usoHtml}<form class="ct-form" data-ct-proteccion><h3>Protección del chat</h3>
    <label class="ct-check"><input type="checkbox" name="activo"${p.activo ? ' checked' : ''}> Chat de la web encendido</label>
    <div class="ct-rejilla">${CAMPOS_PROTECCION.map(([k, t]) => `<label class="campo">${escapar(t)}<input name="${k}" type="number" min="0" step="${k === 'presupuesto_dia_usd' ? '0.01' : '1'}" value="${escapar(p[k] ?? '')}"></label>`).join('')}</div>
    <div class="campo-fila"><label class="campo">Teléfono que da el bot<input name="telefono" maxlength="30" value="${escapar(p.telefono || '')}"></label>
      <label class="campo">Página de reservas<input name="url_reservas" type="url" maxlength="500" value="${escapar(p.url_reservas || '')}"></label></div>
    <p class="error" data-ct-error role="alert" hidden></p>
    <div class="ct-pie"><button type="submit" class="btn btn--amber btn--mini">Guardar protección</button></div></form>`;
}

// ── Diálogo ──

function abrirDialogo(titulo, html) {
  dialogo.querySelector('[data-titulo]').textContent = titulo;
  dialogo.querySelector('[data-cuerpo]').innerHTML = html;
  if (!dialogo.open) dialogo.showModal();
}
const cerrarDialogo = () => dialogo.open && dialogo.close();

function mostrarError(form, mensaje) {
  const p = form.querySelector('[data-ct-error]');
  if (!p) return;
  p.textContent = mensaje || '';
  p.hidden = !mensaje;
  p.classList.toggle('ct-ok', false);
}
function mostrarOk(form, mensaje) {
  const p = form.querySelector('[data-ct-error]');
  if (!p) return;
  p.textContent = mensaje;
  p.hidden = false;
  p.classList.add('ct-ok');
  setTimeout(() => { if (p.textContent === mensaje) p.hidden = true; }, 4000);
}

const valores = (form) => Object.fromEntries([...new FormData(form).entries()]);

// ── Acciones ──

async function conBoton(boton, fn) {
  if (boton) boton.disabled = true;
  try { await fn(); } finally { if (boton) boton.disabled = false; }
}

async function alClic(e) {
  const b = e.target.closest('button');
  if (!b) return;
  const fila = b.closest('tr');
  if (b.matches('[data-ver-pedido]')) {
    abrirDialogo('Pedido', '<p class="cargando">Cargando…</p>');
    try {
      const { pedido } = await pedir('pedido', { pedidoId: fila.dataset.pedido });
      abrirDialogo(`Pedido ${pedido.numero_pedido || pedido.numero_ticket || ''}`, htmlPedido(pedido));
    } catch (error) { abrirDialogo('Pedido', `<p class="error">${escapar(error.message)}</p>`); }
    return;
  }
  if (b.matches('[data-ct-tipo]')) { filtros.productos = b.dataset.ctTipo; pintar(); return; }
  if (b.matches('[data-ct-nuevo-producto]')) { abrirDialogo('Nuevo producto', htmlFormProducto({}, filtros.productos)); return; }
  if (b.matches('[data-editar-producto]')) {
    const p = cache.productos.find((x) => x.id === fila.dataset.producto);
    if (p) abrirDialogo(`Editar ${p.nombre}`, htmlFormProducto(p, p.tipo));
    return;
  }
  if (b.matches('[data-ct-modo]')) {
    const modo = b.dataset.ctModo;
    if (!confirm(modo === 'bot' ? '¿Pasar las llamadas de Casa Tomás al bot? Las que entren desde ahora las atiende el bot.' : '¿Pasar las llamadas de Casa Tomás a una persona? Las que entren desde ahora las atiende el restaurante.')) return;
    await conBoton(b, async () => {
      try { await pedir('modo', { modo }); await pintar(); } catch (error) { alert(error.message); }
    });
    return;
  }
  if (b.matches('[data-ver-llamada]')) {
    abrirDialogo('Llamada', '<p class="cargando">Cargando…</p>');
    try { abrirDialogo('Llamada', htmlLlamada((await pedir('llamada', { llamadaId: fila.dataset.llamada })).llamada)); } catch (error) { abrirDialogo('Llamada', `<p class="error">${escapar(error.message)}</p>`); }
    return;
  }
  if (b.matches('[data-anadir-franja], [data-quitar-franja]')) {
    leerDias();
    const dia = cache.horario[Number(b.closest('[data-dia]').dataset.dia)];
    if (b.matches('[data-anadir-franja]')) dia.ranges.push({ start: '12:00', end: '16:00', mode: 'human' });
    else dia.ranges.splice(Number(b.closest('[data-franja]').dataset.franja), 1);
    cuerpo.querySelector('[data-ct-dias]').innerHTML = htmlDias();
    return;
  }
  if (b.matches('[data-ct-nuevo-espacio]')) { abrirDialogo('Nuevo espacio', htmlFormEspacio()); return; }
  if (b.matches('[data-editar-espacio]')) {
    const esp = cache.espacios.espacios.find((x) => x.id === fila.dataset.espacio);
    if (esp) abrirDialogo(`Editar ${esp.nombre}`, htmlFormEspacio(esp));
  }
}

function leerDias() {
  cuerpo.querySelectorAll('[data-dia]').forEach((d) => {
    const dia = cache.horario[Number(d.dataset.dia)];
    d.querySelectorAll('[data-franja]').forEach((f) => {
      const r = dia.ranges[Number(f.dataset.franja)];
      r.start = f.querySelector('[name="start"]').value;
      r.end = f.querySelector('[name="end"]').value;
      r.mode = f.querySelector('[name="mode"]').value;
    });
  });
}

async function alCambiar(e) {
  const sel = e.target.closest('[data-estado-pedido]');
  if (!sel) return;
  const fila = sel.closest('tr');
  const anterior = cache.pedidos.find((p) => p.id === fila.dataset.pedido)?.estado;
  if (!confirm(`¿Cambiar el pedido a «${ESTADOS_PEDIDO[sel.value]}»?`)) { sel.value = anterior; return; }
  sel.disabled = true;
  try {
    const { pedido } = await pedir('pedidoEstado', { pedidoId: fila.dataset.pedido, estado: sel.value });
    const p = cache.pedidos.find((x) => x.id === pedido.id);
    if (p) p.estado = pedido.estado;
  } catch (error) {
    sel.value = anterior;
    alert(error.message);
  } finally { sel.disabled = false; }
}

// Formularios de la vista y del diálogo.
async function alEnviar(e) {
  const form = e.target;
  if (!form.matches('form')) return;
  e.preventDefault();
  const boton = form.querySelector('button[type="submit"]');
  mostrarError(form, '');
  const v = valores(form);
  const check = (n) => form.elements[n]?.checked === true;
  await conBoton(boton, async () => {
    try {
      if (form.matches('[data-ct-filtro-pedidos]')) { Object.assign(filtros, { estado: v.estado, tipo: v.tipo, buscar: v.buscar }); await pintar(); }
      if (form.matches('[data-ct-filtro-llamadas]')) { Object.assign(filtros, { dias: Number(v.dias), llamadas: v.tipo }); await pintar(); }
      if (form.matches('[data-ct-seguimiento]')) {
        const { pedido } = await pedir('pedidoSeguimiento', { pedidoId: form.dataset.ctSeguimiento, notasInternas: v.notasInternas, transportista: v.transportista, numeroSeguimiento: v.numeroSeguimiento, pagado: check('pagado') });
        abrirDialogo(`Pedido ${pedido.numero_pedido || ''}`, htmlPedido(pedido));
        mostrarOk(dialogo.querySelector('form'), 'Guardado.');
        if (actual.sub === 'pedidos') pintar();
      }
      if (form.matches('[data-ct-producto]')) {
        const producto = { ...v, activado: check('activado'), featured: check('featured') };
        await pedir('producto', { tipo: form.dataset.tipo, productoId: form.dataset.ctProducto || undefined, producto });
        cerrarDialogo();
        await pintar();
      }
      if (form.matches('[data-ct-stock]')) {
        const [tipo, productoId] = v.producto.split(':');
        if (v.movimiento === 'ajuste' && !confirm(`¿Fijar el stock en ${v.cantidad}? Se apunta como ajuste.`)) return;
        const { stock } = await pedir('stock', { tipo, productoId, movimiento: v.movimiento, cantidad: Number(v.cantidad), motivo: v.motivo });
        await pintar();
        const f = cuerpo.querySelector('[data-ct-stock]');
        if (f) mostrarOk(f, `${stock.nombre}: ${stock.anterior} → ${stock.nuevo}.`);
      }
      if (form.matches('[data-ct-datos-telefono]')) { await pedir('datosTelefono', { datos: v }); mostrarOk(form, 'Guardado. El bot lo usa en la próxima llamada.'); }
      if (form.matches('[data-ct-horario]')) {
        leerDias();
        await pedir('horario', { activo: check('activo'), horario: cache.horario });
        mostrarOk(form, check('activo') ? 'Horario guardado: el bot y las personas se turnan según las franjas.' : 'Horario guardado (el cambio automático sigue apagado).');
      }
      if (form.matches('[data-ct-respuestas]')) { await pedir('respuestas', { respuestas: v }); mostrarOk(form, 'Textos guardados. El bot los usa en la próxima llamada.'); }
      if (form.matches('[data-ct-espacio]')) {
        await pedir('espacio', { espacioId: form.dataset.ctEspacio || undefined, espacio: { ...v, activa: check('activa') } });
        cerrarDialogo();
        await pintar();
      }
      if (form.matches('[data-ct-textos-bot]')) { await pedir('textosBot', { idioma: form.dataset.ctTextosBot, textos: v }); mostrarOk(form, 'Guardado. El bot de la web ya responde con estos textos.'); }
      if (form.matches('[data-ct-proteccion]')) {
        const proteccion = { ...v, activo: check('activo') };
        if (!proteccion.activo && !confirm('¿Apagar el chat de la web de Casa Tomás?')) return;
        await pedir('proteccionBot', { proteccion });
        mostrarOk(form, 'Guardado. Los nuevos límites ya se aplican al chat.');
      }
    } catch (error) {
      mostrarError(form, error.message);
    }
  });
}

async function alClicDialogo(e) {
  if (e.target.closest('[data-cerrar]')) { cerrarDialogo(); return; }
  const b = e.target.closest('button');
  if (!b) return;
  const form = b.closest('form');
  if (b.matches('[data-borrar-producto]')) {
    if (!confirm('¿Borrar este producto de la tienda de Casa Tomás? No se puede deshacer. Si solo quieres esconderlo, quita «Visible en la tienda».')) return;
    await conBoton(b, async () => {
      try { await pedir('borrarProducto', { tipo: form.dataset.tipo, productoId: form.dataset.ctProducto }); cerrarDialogo(); await pintar(); } catch (error) { mostrarError(form, error.message); }
    });
  }
  if (b.matches('[data-borrar-espacio]')) {
    if (!confirm('¿Borrar este espacio? Se borran también sus mesas y su plano, y no se puede deshacer. Si solo quieres que no admita reservas, quita «Activo».')) return;
    await conBoton(b, async () => {
      try { await pedir('borrarEspacio', { espacioId: form.dataset.ctEspacio }); cerrarDialogo(); await pintar(); } catch (error) { mostrarError(form, error.message); }
    });
  }
}

// ── Arranque ──

export function cargarCasaTomas(modulo = '', sub = '') {
  const m = Object.hasOwn(MODULOS, modulo) ? modulo : 'ecommerce';
  const subs = MODULOS[m].subs;
  const s = subs.some(([x]) => x === sub) ? sub : (subs[0]?.[0] || '');
  actual = { modulo: m, sub: s };
  avisos.innerHTML = '';
  pintar();
}

export function iniciarCasaTomas() {
  cuerpo.addEventListener('click', alClic);
  cuerpo.addEventListener('change', alCambiar);
  cuerpo.addEventListener('submit', alEnviar);
  dialogo.addEventListener('submit', alEnviar);
  dialogo.addEventListener('click', alClicDialogo);
  archivo.addEventListener('change', async () => {
    try { await cargarArchivoEnv(archivo.files[0]); } catch (error) { avisos.innerHTML = `<div class="aviso">${escapar(error.message)}</div>`; }
    archivo.value = '';
    if (!credenciales() && clientesEnv().length) avisos.innerHTML = '<div class="aviso">En ese .env no está Casa Tomás: hacen falta las líneas <strong>CASATOMAS__SUPABASE_URL</strong> y <strong>CASATOMAS__SUPABASE_ACCESS_TOKEN</strong>.</div>';
  });
  alCambiarEnv(() => { if (!vista.hidden) pintar(); });
}

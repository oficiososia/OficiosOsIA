// Portada de «Clientes»: una columna por cliente y una fila por tema, para verlo todo a la vez. Cada
// celda abre su sección. Los datos llegan de /api/clientes (acción «portada», lib/portada-cliente.js).
import { textoMovimiento } from './auditoria.js';
import { enlace, escapar, normalizar } from './util.js';

const LOGOS = { 'casa tomas': '/proyectos/casa-tomas.png' };
const TICKETS = [['nueva', 'nuevo', 'nuevos'], ['en_analisis', 'en análisis', 'en análisis'], ['aceptada', 'aceptado', 'aceptados']];
const GRAVEDAD = [['critico', 'crítica', 'críticas'], ['error', 'error', 'errores'], ['aviso', 'aviso', 'avisos'], ['info', 'leve', 'leves']];

const num = (n) => Number(n).toLocaleString('es-ES', { useGrouping: 'always' });
const eur = (n) => Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' });
const dia = (fecha) => new Date(`${fecha}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const cuando = (iso) => new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const plural = (n, uno, varios) => `${num(n)} ${n === 1 ? uno : varios}`;
// Los datos sueltos de un tema: [etiqueta, valor ya listo para HTML, clase]. Los que no hay no salen.
function datos(pares) {
  const con = pares.filter((p) => p && p[1] !== null && p[1] !== undefined);
  return con.length ? `<span class="portada__datos">${con.map(([t, v, clase = '']) => `<span>${escapar(t)} <b class="${clase}">${v}</b></span>`).join('')}</span>` : '';
}
// Lista corta de lo último: [texto, dato a la derecha]. El texto llega sin escapar.
function lista(filas) {
  return filas.length ? `<span class="portada__lista">${filas.map(([texto, dato]) => `<span class="portada__linea-lista"><span class="portada__recorte" title="${escapar(texto)}">${escapar(texto)}</span><small>${escapar(dato || '')}</small></span>`).join('')}</span>` : '';
}
const diaDe = (iso) => (iso ? new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'Europe/Madrid' }) : '');
const o0 = (n) => (n === null || n === undefined ? null : num(n));
const cifra = (texto, clase = '') => `<p class="portada__cifra ${clase}">${texto}</p>`;

function siglas(nombre) {
  const palabras = String(nombre).trim().split(/\s+/);
  const ultima = palabras.at(-1);
  if (palabras.length > 1 && /^\p{Lu}{2,3}$/u.test(ultima)) return ultima;
  return palabras.slice(0, 2).map((p) => p.charAt(0)).join('').toUpperCase();
}

function placa(nombre) {
  const logo = LOGOS[normalizar(nombre)];
  return logo ? `<span class="portada__placa portada__placa--logo"><img src="${logo}" alt=""></span>` : `<span class="portada__placa" aria-hidden="true">${escapar(siglas(nombre))}</span>`;
}

// Gráfica de visitas. Los días sin dato se saltan: la línea une los que sí lo tienen.
export function htmlGrafica(serie) {
  const conDato = serie.map((d, i) => ({ ...d, i })).filter((d) => d.visitas !== null);
  if (conDato.length < 2) return '';
  const alto = 74;
  const max = Math.max(1, ...conDato.map((d) => d.visitas)) * 1.08;
  const x = (i) => ((i / (serie.length - 1)) * 1000).toFixed(1);
  const puntos = conDato.map((d) => `${x(d.i)},${(alto - (d.visitas / max) * alto).toFixed(1)}`).join(' L');
  const mayor = conDato.reduce((a, b) => (b.visitas > a.visitas ? b : a));
  return `<svg class="portada__grafica" viewBox="0 0 1000 ${alto}" preserveAspectRatio="none" role="img" aria-label="Visitas por día. El día con más, ${dia(mayor.fecha)}: ${num(mayor.visitas)}">
      ${serie.map((d, i) => (d.visitas === null ? '' : `<rect x="${((i - 0.5) / (serie.length - 1)) * 1000}" y="0" width="${1000 / (serie.length - 1)}" height="${alto}" fill="transparent"><title>${dia(d.fecha)}: ${num(d.visitas)} visitas</title></rect>`)).join('')}
      <path class="portada__area" d="M${x(conDato[0].i)},${alto} L${puntos} L${x(conDato.at(-1).i)},${alto}Z"/><path class="portada__linea" d="M${puntos}"/></svg>
    <span class="portada__ejes"><span>${dia(serie[0].fecha)}</span><span>${dia(serie.at(-1).fecha)}</span></span>`;
}

function tramos(partes, nombres, tipo) {
  const con = nombres.map(([clave, uno, varios], i) => ({ n: partes[clave] || 0, i, uno, varios })).filter((p) => p.n);
  return `<span class="portada__tramos portada__tramos--${tipo}" aria-hidden="true">${con.map((p) => `<span class="t${p.i}" style="flex:${p.n}"></span>`).join('')}</span>
    <span class="portada__leyenda portada__tramos--${tipo}">${con.map((p) => `<span><i class="t${p.i}" aria-hidden="true"></i><b>${num(p.n)}</b> ${p.n === 1 ? p.uno : p.varios}</span>`).join('')}</span>`;
}

const DISPOSITIVOS = { mobile: 'Móvil', desktop: 'Ordenador', tablet: 'Tablet', movil: 'Móvil', escritorio: 'Ordenador' };

function htmlTickets(t) {
  return [cifra(num(t.total), t.total ? 'destaca' : ''), (t.total ? tramos(t.partes, TICKETS, 'tickets') : '<span class="portada__no">Todo atendido</span>')
    + datos([['Prioridad alta', t.urgentes ? num(t.urgentes) : null, 'destaca'], ['Hechos en 30 días', o0(t.hechos30)]])
    + lista(t.ultimos.map((x) => [x.titulo, diaDe(x.fecha)]))];
}

function htmlIncidencias(i) {
  return [cifra(num(i.total), i.total ? 'alerta' : ''), (i.total ? tramos(i.partes, GRAVEDAD, 'incidencias') : '<span class="portada__no">Ninguna abierta</span>')
    + datos([['Nuevas en 7 días', o0(i.nuevas7)]])
    + lista(i.peores.map((x) => [x.titulo, x.veces ? plural(x.veces, 'vez', 'veces') : diaDe(x.fecha)]))];
}

function htmlTienda(t) {
  return [`${cifra(`${eur(t.mes.ventas)}<span class="portada__unidad">€</span>`)}<small>${plural(t.mes.pedidos, 'pedido', 'pedidos')} este mes</small>`,
    datos([['Hoy', `${eur(t.hoy.ventas)} €`], ['Esta semana', `${eur(t.semana.ventas)} €`], ['Pedido medio', `${eur(t.ticketMedio)} €`], ['Pendientes', num(t.pendientes), t.pendientes ? 'destaca' : ''], ['Con poco stock', num(t.stockBajo), t.stockBajo ? 'destaca' : '']])
    + lista(t.masVendidos.map((x) => [x.nombre, plural(x.unidades, 'vendida', 'vendidas')]))];
}

function htmlTelefono(t) {
  const segundos = t.duracionMedia;
  return [`${cifra(num(t.llamadas))}<small>Atiende ${t.modo === 'bot' ? 'el bot' : 'una persona'}</small>`,
    t.llamadas ? datos([['Con reserva', `${num(t.reservasPct)} %`], ['Pasadas a una persona', `${num(t.transferidasPct)} %`], ['Duración media', `${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, '0')}`], ['Coste', `${eur(t.costeEur)} €`]]) : '<span class="portada__no">Sin llamadas en 7 días</span>'];
}

const htmlFacturas = (f) => [`${cifra(num(f.delMes))}<small>de ${num(f.total)} en total</small>`,
  datos([['Sin revisar', num(f.sinRevisar), f.sinRevisar ? 'destaca' : ''], ['Lecturas fallidas en 30 días', num(f.fallidas30), f.fallidas30 ? 'alerta' : ''], ['Productos sin clasificar', o0(f.sinClasificar)]])];

const htmlRedes = (x) => [`${cifra(num(x.publicadas30))}<small>publicadas en 30 días</small>`,
  datos([['Seguidores', o0(x.seguidores)], ['Programadas', num(x.programadas)], ['Próxima', x.proxima ? escapar(cuando(x.proxima)) : null], ['Con error', num(x.conError), x.conError ? 'alerta' : ''], ['Instagram', x.cuenta ? escapar(`@${x.cuenta.replace(/^@/, '')}`) : 'sin conectar', x.cuenta ? '' : 'destaca']])];

const htmlActividad = (a) => [`${cifra(num(a.cambios7))}<small>${a.cambios7 === 1 ? 'cambio' : 'cambios'} en 7 días</small>`,
  a.ultimos.length ? lista(a.ultimos.map((e) => [`${e.quien}: ${textoMovimiento(e)}`, diaDe(e.fecha)])) : '<span class="portada__no">Sin cambios esta semana</span>'];

function htmlVisitas(v) {
  const p = v.cambioPct;
  const cambio = p === null ? '' : `<small>${p === 0 ? 'Igual que' : `<span class="${p > 0 ? 'sube' : 'baja'}">${p > 0 ? '+' : '−'}${num(Math.abs(p))} %</span> frente a`} los 30 días de antes</small>`;
  return [`${cifra(num(v.total), 'portada__cifra--xl')}${cambio}`, htmlGrafica(v.serie)
    + datos([['Al día', o0(v.mediaDia)], v.dispositivo && [DISPOSITIVOS[v.dispositivo.valor] || v.dispositivo.valor, v.dispositivo.pct === null ? null : `${num(Math.round(v.dispositivo.pct))} %`], v.procedencia && ['Llegan de', escapar(v.procedencia.valor)]])
    + lista(v.paginas.map((x) => [x.ruta, plural(x.visitas, 'visita', 'visitas')]))];
}

function htmlGasto(g) {
  const dif = g.diferenciaEur;
  const mayor = Math.max(...g.servicios.map((s) => s.totalEur), 0);
  return [`${cifra(`${eur(g.totalEur)}<span class="portada__unidad">€</span>`)}
      ${dif === null ? '' : `<small>${dif === 0 ? 'Igual que' : `${dif > 0 ? '+' : '−'}${eur(Math.abs(dif))} € sobre`} el mes anterior</small>`}
      ${g.faltan ? `<small class="destaca">${g.faltan === 1 ? 'Falta 1 coste' : `Faltan ${num(g.faltan)} costes`} por meter</small>` : ''}`,
  (g.servicios.length ? `<span class="portada__servicios">${g.servicios.map((s) => `<span class="portada__servicio"><span class="portada__servicio-nombre">${escapar(s.nombre)}</span><b>${eur(s.totalEur)} €</b><span class="portada__barra" aria-hidden="true"><span style="width:${(s.totalEur / mayor) * 100}%"></span></span></span>`).join('')}</span>` : '<span class="portada__no">Sin gasto este mes</span>')
    + datos([['IA', g.ia?.acumuladoEur == null ? null : `${eur(g.ia.acumuladoEur)} €`], ['IA a fin de mes', g.ia?.proyeccionEur == null ? null : `${eur(g.ia.proyeccionEur)} €`], ['Último recibo', g.recibo ? `${escapar(g.recibo.numero)}, ${eur(g.recibo.total)} €` : null]])];
}

function htmlResenas(r) {
  const estrellas = r.media === null ? '' : `<span class="portada__estrellas" style="--nota:${(Math.min(5, r.media) / 5) * 100}%" aria-hidden="true">★★★★★</span>`;
  const pendientes = r.sinResponder ? `<b class="destaca">${num(r.sinResponder)} sin responder</b>` : 'Todas respondidas';
  return [cifra(r.media === null ? '—' : r.media.toLocaleString('es-ES', { maximumFractionDigits: 1 })), `${estrellas}<small>${pendientes}${r.total === null ? '' : `. ${num(r.total)} en Google`}</small>`
    + r.ultimas.map((x) => `<span class="portada__resena"><b>${num(x.estrellas || 0)}/5 ${escapar(x.nombre || 'Anónimo')}</b> ${x.texto ? escapar(x.texto) : 'Sin comentario'}<small>${escapar(diaDe(x.fecha))}${x.respondida ? '' : ', <span class="destaca">sin responder</span>'}</small></span>`).join('')];
}

function htmlEquipo(e) {
  const accesos = e.accesos7 === null ? '' : `<span>${num(e.accesos7)} acceso${e.accesos7 === 1 ? '' : 's'} en 7 días</span>`;
  return [cifra(num(e.usuarios)), `${accesos}`
    + (e.entraron.length ? lista(e.entraron.map((u) => [u.nombre, cuando(u.fecha)])) : e.ultimoAcceso ? `<small>Último, ${escapar(cuando(e.ultimoAcceso))}</small>` : '')];
}

const mesActual = () => new Date().toLocaleDateString('es-ES', { month: 'long' }).replace(/^./, (l) => l.toUpperCase());
const FILAS = [
  { clave: 'visitas', titulo: 'Visitas', nota: () => '30 días, hasta ayer', destino: 'trafico', pintar: htmlVisitas },
  { clave: 'tickets', titulo: 'Tickets', nota: () => 'Abiertos', destino: 'tickets', pintar: htmlTickets },
  { clave: 'incidencias', titulo: 'Incidencias', nota: () => 'De su web, abiertas', destino: 'logs', pintar: htmlIncidencias },
  { clave: 'gasto', titulo: 'Gasto', nota: () => `${mesActual()}, hasta hoy`, destino: 'gasto', pintar: htmlGasto },
  { clave: 'tienda', titulo: 'Tienda', nota: () => 'Ventas del mes', opcional: true, ruta: 'casatomas/ecommerce', pintar: htmlTienda },
  { clave: 'telefono', titulo: 'Teléfono', nota: () => 'Llamadas, 7 días', opcional: true, ruta: 'casatomas/asistente', pintar: htmlTelefono },
  { clave: 'facturas', titulo: 'Facturas', nota: () => 'De proveedores, este mes', opcional: true, destino: 'facturas', pintar: htmlFacturas },
  { clave: 'redes', titulo: 'Redes', nota: () => 'Instagram y Facebook', opcional: true, destino: 'rrss', pintar: htmlRedes },
  { clave: 'resenas', titulo: 'Reseñas', nota: () => 'De Google', destino: 'resenas', pintar: htmlResenas },
  { clave: 'equipo', titulo: 'Equipo', nota: () => 'Usuarios de su admin', ruta: 'paneles', pintar: htmlEquipo },
  { clave: 'actividad', titulo: 'Actividad', nota: () => 'Cambios en su admin', destino: 'auditoria', pintar: htmlActividad },
];

function htmlCelda(cliente, fila, estado) {
  const id = escapar(cliente.prefijo);
  let dentro;
  if (!estado) dentro = '<span class="portada__no">Leyendo…</span>';
  // El fallo de conexión se explica entero arriba, bajo el nombre; aquí no se repite.
  else if (estado.error) dentro = '<span class="portada__no">Sin datos</span>';
  else {
    const leido = estado.portada[fila.clave] ?? null;
    if (leido === null) dentro = '<span class="portada__no">No tiene este módulo</span>';
    else if (leido.error) dentro = `<span class="portada__fallo">No se ha podido leer: ${escapar(leido.error)}</span>`;
    else {
      const [izquierda, derecha] = fila.pintar(leido);
      const href = fila.destino ? `#clientes/${id}/${fila.destino}` : fila.ruta === 'paneles' ? `#paneles/${id}/usuarios` : `#${fila.ruta}`;
      return `<div class="portada__celda" role="cell"><a class="portada__dentro" href="${href}"><span>${izquierda}</span><span>${derecha}</span></a></div>`;
    }
  }
  return `<div class="portada__celda" role="cell"><div class="portada__dentro portada__dentro--texto">${dentro}</div></div>`;
}

function htmlCabeza(c, estado, seccion) {
  const web = enlace(c.datos?.web);
  const admin = enlace(c.datos?.adminUrl);
  const enlaces = [web && `<a href="${web}" target="_blank" rel="noopener">Web</a>`, admin && `<a href="${admin}" target="_blank" rel="noopener">Su admin</a>`].filter(Boolean).join('');
  return `<div class="portada__cabeza" role="columnheader">${placa(c.nombre)}<div><h2><a href="#clientes/${escapar(c.prefijo)}/${escapar(seccion)}">${escapar(c.nombre)}</a></h2>
    ${enlaces ? `<p class="portada__enlaces">${enlaces}</p>` : ''}${estado?.error ? `<p class="portada__fallo" role="alert">${escapar(estado.error)}</p>` : ''}</div></div>`;
}

// `estados`: prefijo → { portada } o { error }; sin entrada, aún se está leyendo.
export function htmlPortada(clientes, estados, seccion) {
  // Los temas que solo tiene algún cliente no ocupan una fila si no los tiene ninguno.
  const filas = FILAS.filter((f) => !f.opcional || clientes.some((c) => estados.get(c.prefijo)?.portada?.[f.clave]));
  return `<li class="portada"><div class="portada__tabla" role="table" aria-label="Todos los clientes" style="--clientes:${clientes.length}">
    <div class="portada__fila" role="row"><div class="portada__acciones" role="cell">
        <button type="button" class="boton-texto" data-portada="actualizar">Actualizar</button>
        <button type="button" class="boton-texto" data-portada="cargar">Cargar .env</button>
        <button type="button" class="boton-texto" data-portada="olvidar">Olvidar .env</button></div>
      ${clientes.map((c) => htmlCabeza(c, estados.get(c.prefijo), seccion)).join('')}</div>
    ${filas.map((f) => `<div class="portada__fila" role="row"><div class="portada__tema" role="rowheader"><h3>${f.titulo}</h3><small>${f.nota()}</small></div>${clientes.map((c) => htmlCelda(c, f, estados.get(c.prefijo))).join('')}</div>`).join('')}
  </div></li>`;
}

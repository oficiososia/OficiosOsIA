// Portada de «Clientes»: una columna por cliente y una fila por tema, para verlo todo a la vez. Cada
// celda abre su sección. Los datos llegan de /api/clientes (acción «portada», lib/portada-cliente.js).
import { enlace, escapar, normalizar } from './util.js';

const LOGOS = { 'casa tomas': '/proyectos/casa-tomas.png' };
const TICKETS = [['nueva', 'nuevo', 'nuevos'], ['en_analisis', 'en análisis', 'en análisis'], ['aceptada', 'aceptado', 'aceptados']];
const GRAVEDAD = [['critico', 'crítica', 'críticas'], ['error', 'error', 'errores'], ['aviso', 'aviso', 'avisos'], ['info', 'leve', 'leves']];

const num = (n) => Number(n).toLocaleString('es-ES', { useGrouping: 'always' });
const eur = (n) => Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' });
const dia = (fecha) => new Date(`${fecha}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const cuando = (iso) => new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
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

function htmlVisitas(v) {
  const p = v.cambioPct;
  const cambio = p === null ? '' : `<small>${p === 0 ? 'Igual que' : `<span class="${p > 0 ? 'sube' : 'baja'}">${p > 0 ? '+' : '−'}${num(Math.abs(p))} %</span> frente a`} los 30 días de antes</small>`;
  return [`${cifra(num(v.total), 'portada__cifra--xl')}${cambio}`, htmlGrafica(v.serie)];
}

function htmlGasto(g) {
  const dif = g.diferenciaEur;
  const mayor = Math.max(...g.servicios.map((s) => s.totalEur), 0);
  return [`${cifra(`${eur(g.totalEur)}<span class="portada__unidad">€</span>`)}
      ${dif === null ? '' : `<small>${dif === 0 ? 'Igual que' : `${dif > 0 ? '+' : '−'}${eur(Math.abs(dif))} € sobre`} el mes anterior</small>`}
      ${g.faltan ? `<small class="destaca">${g.faltan === 1 ? 'Falta 1 coste' : `Faltan ${num(g.faltan)} costes`} por meter</small>` : ''}`,
  g.servicios.length ? `<span class="portada__servicios">${g.servicios.map((s) => `<span class="portada__servicio"><span class="portada__servicio-nombre">${escapar(s.nombre)}</span><b>${eur(s.totalEur)} €</b><span class="portada__barra" aria-hidden="true"><span style="width:${(s.totalEur / mayor) * 100}%"></span></span></span>`).join('')}</span>` : '<span class="portada__no">Sin gasto este mes</span>'];
}

function htmlResenas(r) {
  const estrellas = r.media === null ? '' : `<span class="portada__estrellas" style="--nota:${(Math.min(5, r.media) / 5) * 100}%" aria-hidden="true">★★★★★</span>`;
  const pendientes = r.sinResponder ? `<b class="destaca">${num(r.sinResponder)} sin responder</b>` : 'Todas respondidas';
  return [cifra(r.media === null ? '—' : r.media.toLocaleString('es-ES', { maximumFractionDigits: 1 })), `${estrellas}<small>${pendientes}${r.total === null ? '' : `. ${num(r.total)} en Google`}</small>`];
}

function htmlEquipo(e) {
  const accesos = e.accesos7 === null ? '' : `<span>${num(e.accesos7)} acceso${e.accesos7 === 1 ? '' : 's'} en 7 días</span>`;
  return [cifra(num(e.usuarios)), `${accesos}${e.ultimoAcceso ? `<small>Último, ${escapar(cuando(e.ultimoAcceso))}</small>` : ''}`];
}

const mesActual = () => new Date().toLocaleDateString('es-ES', { month: 'long' }).replace(/^./, (l) => l.toUpperCase());
const FILAS = [
  { clave: 'visitas', titulo: 'Visitas', nota: () => '30 días, hasta ayer', destino: 'trafico', pintar: htmlVisitas },
  { clave: 'tickets', titulo: 'Tickets', nota: () => 'Abiertos', destino: 'tickets', pintar: (t) => [cifra(num(t.total), t.total ? 'destaca' : ''), t.total ? tramos(t.partes, TICKETS, 'tickets') : '<span class="portada__no">Todo atendido</span>'] },
  { clave: 'incidencias', titulo: 'Incidencias', nota: () => 'De su web, abiertas', destino: 'logs', pintar: (i) => [cifra(num(i.total), i.total ? 'alerta' : ''), i.total ? tramos(i.partes, GRAVEDAD, 'incidencias') : '<span class="portada__no">Ninguna abierta</span>'] },
  { clave: 'gasto', titulo: 'Gasto', nota: () => `${mesActual()}, hasta hoy`, destino: 'gasto', pintar: htmlGasto },
  { clave: 'resenas', titulo: 'Reseñas', nota: () => 'De Google', destino: 'resenas', pintar: htmlResenas },
  { clave: 'equipo', titulo: 'Equipo', nota: () => 'Usuarios de su admin', destino: null, pintar: htmlEquipo },
];

function htmlCelda(cliente, fila, estado) {
  const id = escapar(cliente.prefijo);
  let dentro;
  if (!estado) dentro = '<span class="portada__no">Leyendo…</span>';
  // El fallo de conexión se explica entero arriba, bajo el nombre; aquí no se repite.
  else if (estado.error) dentro = '<span class="portada__no">Sin datos</span>';
  else {
    const datos = estado.portada[fila.clave];
    if (datos === null) dentro = '<span class="portada__no">No tiene este módulo</span>';
    else if (datos.error) dentro = `<span class="portada__fallo">No se ha podido leer: ${escapar(datos.error)}</span>`;
    else {
      const [izquierda, derecha] = fila.pintar(datos);
      const href = fila.destino ? `#clientes/${id}/${fila.destino}` : `#paneles/${id}/usuarios`;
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
  return `<li class="portada"><div class="portada__tabla" role="table" aria-label="Todos los clientes" style="--clientes:${clientes.length}">
    <div class="portada__fila" role="row"><div class="portada__acciones" role="cell">
        <button type="button" class="boton-texto" data-portada="actualizar">Actualizar</button>
        <button type="button" class="boton-texto" data-portada="cargar">Cargar .env</button>
        <button type="button" class="boton-texto" data-portada="olvidar">Olvidar .env</button></div>
      ${clientes.map((c) => htmlCabeza(c, estados.get(c.prefijo), seccion)).join('')}</div>
    ${FILAS.map((f) => `<div class="portada__fila" role="row"><div class="portada__tema" role="rowheader"><h3>${f.titulo}</h3><small>${f.nota()}</small></div>${clientes.map((c) => htmlCelda(c, f, estados.get(c.prefijo))).join('')}</div>`).join('')}
  </div></li>`;
}

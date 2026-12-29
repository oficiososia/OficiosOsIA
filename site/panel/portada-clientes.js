// Portada de «Clientes»: cada apartado del menú (gasto, tickets, logs…) enseña solo su tema, con una
// tarjeta por cliente ya abierta; pulsar su cabecera la pliega. Los datos llegan de /api/clientes
// (acción «portada», lib/portada-cliente.js).
import { textoMovimiento } from './auditoria.js';
import { enlace, escapar, normalizar } from './util.js';

// El favicon de cada web, en PNG sin fondo (el de Casa Tomás, en claro: es negro y no se vería). Los que no están aquí se piden a su propia web (los del .env con WEB).
const LOGOS = {
  'casa tomas': '/proyectos/casa-tomas-favicon.png',
  'cristaleria bv': '/proyectos/cristaleria-bv-favicon.png',
  oficiososia: '/proyectos/oficiososia-favicon.png',
  nexo: '/proyectos/nexo-favicon.png',
};
const FAVICONES = ['favicon.ico', 'favicon.svg', 'favicon.png', 'icon.png', 'apple-touch-icon.png'];
const TICKETS = [['nueva', 'nuevo', 'nuevos'], ['en_analisis', 'en análisis', 'en análisis'], ['aceptada', 'aceptado', 'aceptados']];
const GRAVEDAD = [['critico', 'crítica', 'críticas'], ['error', 'error', 'errores'], ['aviso', 'aviso', 'avisos'], ['info', 'leve', 'leves']];
const DISPOSITIVOS = { mobile: 'el móvil', desktop: 'el ordenador', tablet: 'la tablet', movil: 'el móvil', escritorio: 'el ordenador' };

const num = (n) => Number(n).toLocaleString('es-ES', { useGrouping: 'always' });
const eur = (n) => `${Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' })} €`;
const plural = (n, uno, varios) => `${num(n)} ${n === 1 ? uno : varios}`;
const dia = (fecha) => new Date(`${fecha}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const diaDe = (iso) => (iso ? new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'Europe/Madrid' }) : '');
const cuando = (iso) => new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const mesActual = () => new Date().toLocaleDateString('es-ES', { month: 'long' }).replace(/^./, (l) => l.toUpperCase());
const hay = (n) => n !== null && n !== undefined;
const frases = (partes) => partes.filter(Boolean).map((p) => `${p}.`).join(' ');
const reparto = (partes, nombres) => nombres.filter(([k]) => partes[k]).map(([k, uno, varios]) => plural(partes[k], uno, varios)).join(', ');

function siglas(nombre) {
  const palabras = String(nombre).trim().split(/\s+/);
  const ultima = palabras.at(-1);
  if (palabras.length > 1 && /^\p{Lu}{2,3}$/u.test(ultima)) return ultima;
  return palabras.slice(0, 2).map((p) => p.charAt(0)).join('').toUpperCase();
}

// Favicones ya buscados: web → su dirección, o '' si no tiene. Así al repintar no se vuelve a probar.
const encontrados = new Map();

function placa(nombre, web = '') {
  const suya = enlace(web);
  const origen = suya && new URL(suya).origin;
  const logo = LOGOS[normalizar(nombre)] || encontrados.get(origen);
  if (logo) return `<span class="portada__placa portada__placa--logo"><img src="${escapar(logo)}" alt="" referrerpolicy="no-referrer"></span>`;
  const buscar = origen && !encontrados.has(origen);
  return `<span class="portada__placa">${escapar(siglas(nombre))}${buscar ? `<img src="${escapar(`${origen}/${FAVICONES[0]}`)}" alt="" referrerpolicy="no-referrer" data-favicon="0" hidden>` : ''}</span>`;
}

const PROPIOS = [{ id: 'oficiososia', nombre: 'OficiosOsIA' }, { id: 'nexo', nombre: 'Nexo' }];
// Si alguno está también en el .env como cliente, manda el cliente.
const propiosSin = (clientes) => PROPIOS.filter((p) => !clientes.some((c) => normalizar(c.nombre) === normalizar(p.nombre)));
export const esPropio = (id, clientes) => propiosSin(clientes).some((p) => p.id === id);

// Barra con todos los clientes para pasar de uno a otro sin salir del apartado; sin `id`, «Todos».
export function htmlSelector(clientes, grupo, id, seccion) {
  const actual = (si) => (si ? ' aria-current="page"' : '');
  // OficiosOsIA y Nexo solo tienen gasto: se abren ahí desde cualquier apartado, y en Paneles no salen.
  const propios = grupo === 'clientes' ? propiosSin(clientes).map((p) => `<a href="#clientes/${p.id}/gasto"${actual(p.id === id)}>${placa(p.nombre)}${p.nombre}</a>`).join('') : '';
  return `<a href="#${grupo}${grupo === 'clientes' ? `//${seccion}` : ''}" data-volver-clientes${actual(!id)}>Todos</a>${clientes.map((c) => `<a href="#${grupo}/${escapar(c.prefijo)}/${seccion}"${actual(c.prefijo === id)}>${placa(c.nombre, c.datos?.web)}${escapar(c.nombre)}</a>`).join('')}${propios}`;
}

// Se ven las siglas hasta que carga el favicon; si no está en un sitio, se prueba el siguiente.
export function faviconCargado(img) {
  encontrados.set(new URL(img.src).origin, img.src);
  img.hidden = false;
  img.closest('.portada__placa').classList.add('portada__placa--logo');
  img.parentElement.replaceChildren(img);
}
export function faviconFallido(img) {
  const i = Number(img.dataset.favicon) + 1;
  const { origin } = new URL(img.src);
  if (i < FAVICONES.length) {
    img.dataset.favicon = i;
    img.src = `${origin}/${FAVICONES[i]}`;
  } else {
    encontrados.set(origin, '');
    img.remove();
  }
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
      <path class="portada__area" d="M${x(conDato[0].i)},${alto} L${puntos} L${x(conDato.at(-1).i)},${alto}Z"/><path class="portada__trazo" d="M${puntos}"/></svg>
    <span class="portada__ejes"><span>${dia(serie[0].fecha)}</span><span>${dia(serie.at(-1).fecha)}</span></span>`;
}

// Lo que enseña la tarjeta de cada tema: { cifra, clase, linea, nota, filas, extra }. Son textos sin
// escapar (los escapa htmlTarjeta), salvo `extra`, que ya es HTML. Cada fila: [texto, dato, { parte, clase }].
function gasto(g) {
  const mayor = Math.max(...g.servicios.map((s) => s.totalEur), 0);
  const dif = g.diferenciaEur;
  return {
    cifra: eur(g.totalEur),
    linea: dif === null ? '' : dif === 0 ? 'Igual que el mes anterior' : `${eur(Math.abs(dif))} ${dif > 0 ? 'más' : 'menos'} que el mes anterior`,
    aviso: g.faltan ? `${g.faltan === 1 ? 'Falta 1 coste' : `Faltan ${num(g.faltan)} costes`} por meter` : '',
    filas: g.servicios.map((s) => [s.nombre, eur(s.totalEur), { parte: mayor ? s.totalEur / mayor : 0 }]),
    nota: frases([hay(g.ia?.proyeccionEur) && `La IA acabará el mes en ${eur(g.ia.proyeccionEur)}`, g.recibo && `Último recibo: ${g.recibo.numero}, ${eur(g.recibo.total)}`]),
  };
}

const informe = (p) => {
  const bien = (x) => x && !x.error;
  return {
    filas: [
      bien(p.visitas) && ['Visitas en 30 días', num(p.visitas.total)],
      bien(p.tickets) && ['Tickets abiertos', num(p.tickets.total)],
      bien(p.tickets) && hay(p.tickets.hechos30) && ['Tickets hechos en 30 días', num(p.tickets.hechos30)],
      bien(p.incidencias) && ['Incidencias abiertas', num(p.incidencias.total)],
      bien(p.tienda) && ['Ventas de la tienda este mes', eur(p.tienda.mes.ventas)],
      bien(p.telefono) && ['Llamadas en 7 días', num(p.telefono.llamadas)],
      bien(p.equipo) && ['Usuarios de su admin', num(p.equipo.usuarios)],
      bien(p.equipo) && p.equipo.ultimoAcceso && ['Último acceso', cuando(p.equipo.ultimoAcceso)],
    ].filter(Boolean),
  };
};

const logs = (i) => ({
  cifra: num(i.total),
  linea: i.total ? reparto(i.partes, GRAVEDAD) : 'Ninguna abierta',
  filas: i.peores.map((x) => [x.titulo, x.veces ? plural(x.veces, 'vez', 'veces') : diaDe(x.fecha)]),
  nota: i.nuevas7 ? frases([`${plural(i.nuevas7, 'nueva', 'nuevas')} en 7 días`]) : '',
});

const auditoria = (a) => ({
  cifra: num(a.cambios7),
  linea: a.cambios7 ? `${a.cambios7 === 1 ? 'Cambio' : 'Cambios'} en 7 días` : 'Sin cambios en 7 días',
  filas: a.ultimos.map((e) => [`${e.quien}: ${textoMovimiento(e)}`, diaDe(e.fecha)]),
});

function trafico(v) {
  const p = v.cambioPct;
  return {
    cifra: num(v.total),
    linea: p === null ? '' : p === 0 ? 'Igual que los 30 días de antes' : `${num(Math.abs(p))} % ${p > 0 ? 'más' : 'menos'} que los 30 días de antes`,
    extra: htmlGrafica(v.serie),
    filas: v.paginas.map((x) => [x.ruta, plural(x.visitas, 'visita', 'visitas')]),
    nota: frases([
      hay(v.mediaDia) && `${num(v.mediaDia)} al día`,
      hay(v.dispositivo?.pct) && `El ${num(Math.round(v.dispositivo.pct))} % desde ${DISPOSITIVOS[v.dispositivo.valor] || v.dispositivo.valor}`,
      v.procedencia && `Llegan sobre todo de ${v.procedencia.valor}`,
    ]),
  };
}

const resenas = (r) => ({
  cifra: r.media === null ? '—' : r.media.toLocaleString('es-ES', { maximumFractionDigits: 1 }),
  linea: r.sinResponder ? `${num(r.sinResponder)} sin responder` : 'Todas respondidas',
  extra: r.ultimas.map((x) => `<div class="portada__resena"><p>${x.texto ? escapar(x.texto) : 'Sin comentario'}</p><small>${escapar(x.nombre || 'Anónimo')}, ${num(x.estrellas || 0)} de 5, ${escapar(diaDe(x.fecha))}${x.respondida ? '' : '. Sin responder'}</small></div>`).join(''),
  nota: hay(r.total) ? frases([`${plural(r.total, 'reseña', 'reseñas')} en Google`]) : '',
});

const rrss = (x) => ({
  cifra: num(x.publicadas30),
  linea: `${x.publicadas30 === 1 ? 'Publicada' : 'Publicadas'} en 30 días`,
  filas: [
    hay(x.seguidores) && ['Seguidores', num(x.seguidores)],
    ['Programadas', num(x.programadas)],
    x.proxima && ['Próxima', cuando(x.proxima)],
    x.conError && ['Con error', num(x.conError), { clase: 'alerta' }],
    ['Instagram', x.cuenta ? `@${x.cuenta.replace(/^@/, '')}` : 'Sin conectar'],
  ].filter(Boolean),
});

const facturas = (f) => ({
  cifra: num(f.delMes),
  linea: `De ${num(f.total)} en total`,
  filas: [
    ['Sin revisar', num(f.sinRevisar)],
    ['Lecturas fallidas en 30 días', num(f.fallidas30), { clase: f.fallidas30 ? 'alerta' : '' }],
    hay(f.sinClasificar) && ['Productos sin clasificar', num(f.sinClasificar)],
  ].filter(Boolean),
});

const tickets = (t) => ({
  cifra: num(t.total),
  linea: t.total ? reparto(t.partes, TICKETS) : 'Todo atendido',
  filas: t.ultimos.map((x) => [x.titulo, diaDe(x.fecha)]),
  nota: frases([t.urgentes && `${num(t.urgentes)} con prioridad alta`, hay(t.hechos30) && `${plural(t.hechos30, 'hecho', 'hechos')} en 30 días`]),
});

// Los apartados de Clientes. `dato`: de qué parte de la portada sale; sin él, la usa entera.
export const APARTADOS = {
  gasto: { titulo: 'Control de gasto', nota: () => `${mesActual()}, hasta hoy`, dato: 'gasto', pintar: gasto, abrir: 'Ver el gasto', falta: 'control de gasto' },
  informe: { titulo: 'Informes', nota: () => 'Lo principal de cada cliente', pintar: informe, abrir: 'Ver los informes' },
  logs: { titulo: 'Logs', nota: () => 'Incidencias abiertas de su web', dato: 'incidencias', pintar: logs, abrir: 'Ver los logs', falta: 'logs' },
  auditoria: { titulo: 'Auditoría', nota: () => 'Cambios en su admin', dato: 'actividad', pintar: auditoria, abrir: 'Ver la auditoría', falta: 'auditoría' },
  trafico: { titulo: 'Tráfico web', nota: () => 'Visitas en 30 días, hasta ayer', dato: 'visitas', pintar: trafico, abrir: 'Ver el tráfico', falta: 'tráfico web' },
  resenas: { titulo: 'Reseñas', nota: () => 'Nota media en Google', dato: 'resenas', pintar: resenas, abrir: 'Ver las reseñas', falta: 'reseñas' },
  rrss: { titulo: 'Redes sociales', nota: () => 'Instagram y Facebook', dato: 'redes', pintar: rrss, abrir: 'Ver las redes', falta: 'redes sociales' },
  facturas: { titulo: 'Facturas', nota: () => 'De proveedores, este mes', dato: 'facturas', pintar: facturas, abrir: 'Ver las facturas', falta: 'facturas' },
  tickets: { titulo: 'Tickets', nota: () => 'Abiertos ahora', dato: 'tickets', pintar: tickets, abrir: 'Ver los tickets', falta: 'tickets' },
};

function htmlFila([texto, dato, { parte, clase = '' } = {}]) {
  return `<li><span>${escapar(texto)}</span><b class="${clase}">${escapar(dato)}</b>${hay(parte) ? `<span class="portada__barra" aria-hidden="true"><i style="width:${(parte * 100).toFixed(1)}%"></i></span>` : ''}</li>`;
}

function htmlTarjeta(c, estado, seccion) {
  const a = APARTADOS[seccion];
  const leido = estado?.portada && (a.dato ? estado.portada[a.dato] ?? null : estado.portada);
  let cifra = '';
  let dentro;
  if (!estado) dentro = '<p class="portada__nota">Leyendo…</p>';
  else if (estado.error || leido?.error) dentro = `<p class="portada__fallo" role="alert">${estado.error ? '' : 'No se ha podido leer: '}${escapar(estado.error || leido.error)}</p>`;
  else if (leido === null) dentro = `<p class="portada__nota">No tiene ${a.falta} en su admin.</p>`;
  else {
    const t = a.pintar(leido);
    cifra = t.cifra ? `<span class="portada__cifra">${escapar(t.cifra)}</span>` : '';
    dentro = `${t.linea ? `<p class="portada__linea">${escapar(t.linea)}</p>` : ''}${t.aviso ? `<p class="portada__aviso">${escapar(t.aviso)}</p>` : ''}${t.extra || ''}
      ${t.filas?.length ? `<ul class="portada__filas">${t.filas.map(htmlFila).join('')}</ul>` : ''}
      ${t.nota ? `<p class="portada__nota">${escapar(t.nota)}</p>` : ''}
      <a class="portada__abrir" href="#clientes/${escapar(c.prefijo)}/${seccion}" aria-label="${a.abrir} de ${escapar(c.nombre)}">${a.abrir}</a>`;
  }
  return `<details class="portada__tarjeta" open><summary>${placa(c.nombre, c.datos?.web)}<h3>${escapar(c.nombre)}</h3>${cifra}
      <svg class="portada__flecha" viewBox="0 0 14 9" aria-hidden="true"><path d="M1 1l6 6 6-6"/></svg></summary>
    <div class="portada__dentro">${dentro}</div></details>`;
}

// OficiosOsIA y Nexo, solo en Control de gasto: lo suyo se apunta aquí mismo (/api/gastos).
const CICLOS = { mensual: 'al mes', anual: 'al año', puntual: 'una vez' };
const importe = (g) => `${Number(g.importe).toLocaleString('es-ES', { minimumFractionDigits: 2 })} ${g.moneda === 'USD' ? '$' : '€'} ${CICLOS[g.ciclo]}`;

function htmlEditor(p, editando, error) {
  return `<details class="portada__editor" data-editor="${p.id}"${editando ? ' open' : ''}><summary>Editar gastos</summary>
    ${p.apuntados.length ? `<ul class="portada__apuntados">${p.apuntados.map((g) => `<li><span>${escapar(g.nombre)}<small>${importe(g)}${g.hasta ? '. De baja: el mes que viene ya no cuenta' : ''}</small></span>
      ${g.ciclo === 'puntual' || g.hasta ? '' : `<button type="button" data-gasto-baja="${escapar(g.id)}" aria-label="Dar de baja ${escapar(g.nombre)}">Dar de baja</button>`}
      <button type="button" data-gasto-borrar="${escapar(g.id)}" aria-label="Borrar ${escapar(g.nombre)}">Borrar</button></li>`).join('')}</ul>` : ''}
    <form data-form-gasto="${p.id}">
      <label>Servicio<input name="nombre" maxlength="80" required autocomplete="off"></label>
      <label>Importe<input name="importe" inputmode="decimal" required autocomplete="off"></label>
      <label>Moneda<select name="moneda"><option value="EUR">Euros</option><option value="USD">Dólares</option></select></label>
      <label>Se paga<select name="ciclo"><option value="mensual">Cada mes</option><option value="anual">Cada año</option><option value="puntual">Una sola vez</option></select></label>
      <button type="submit" class="btn btn--amber">Añadir gasto</button>
    </form>
    <p class="portada__fallo" role="alert">${escapar(error || '')}</p></details>`;
}

function htmlPropio(p, { disponible, editando, error }) {
  const t = gasto(p.gasto);
  const vacio = !p.gasto.servicios.length;
  return `<details class="portada__tarjeta" open><summary>${placa(p.nombre)}<h3>${escapar(p.nombre)}</h3>${vacio ? '' : `<span class="portada__cifra">${t.cifra}</span>`}
      <svg class="portada__flecha" viewBox="0 0 14 9" aria-hidden="true"><path d="M1 1l6 6 6-6"/></svg></summary>
    <div class="portada__dentro">
      ${vacio ? '<p class="portada__nota">Aún no hay ningún gasto apuntado este mes.</p>' : `${t.linea ? `<p class="portada__linea">${t.linea}</p>` : ''}<ul class="portada__filas">${t.filas.map(htmlFila).join('')}</ul>`}
      ${p.avisoClaude ? `<p class="portada__fallo">No se ha podido leer el gasto de Claude: ${escapar(p.avisoClaude)}</p>` : ''}
      ${disponible ? htmlEditor(p, editando === p.id, editando === p.id ? error : '') : '<p class="portada__nota">Para apuntar sus gastos falta pegar sql/gastos-propios.sql en Supabase.</p>'}
    </div></details>`;
}

function htmlPropios(propios, clientes, solo) {
  if (!propios) return solo ? '<p class="portada__nota">Leyendo su gasto…</p>' : '';
  if (propios.fallo) return `<p class="portada__fallo" role="alert">No se ha podido leer el gasto de OficiosOsIA y Nexo: ${escapar(propios.fallo)}</p>`;
  return propios.proyectos.filter((p) => (solo ? p.id === solo : esPropio(p.id, clientes))).map((p) => htmlPropio(p, propios)).join('');
}

// `estados`: prefijo → { portada } o { error }; sin entrada, aún se está leyendo.
// `propios`: lo de /api/gastos más { editando, error }, o { fallo }.
// `solo`: el proyecto propio abierto, que se ve sin los demás y solo tiene gasto.
export function htmlPortada(clientes, estados, seccion, propios = null, solo = '') {
  const a = APARTADOS[seccion];
  return `<li class="portada">
    <nav class="selector-clientes" aria-label="Clientes">${htmlSelector(clientes, 'clientes', solo, seccion)}</nav>
    <nav class="subpestanas ct-modulos portada__apartados" aria-label="Apartados de Clientes">${Object.entries(APARTADOS).filter(([s]) => !solo || s === 'gasto').map(([s, x]) => `<a href="#clientes/${solo}/${s}"${s === seccion ? ' aria-current="page"' : ''}>${x.titulo}</a>`).join('')}</nav>
    <div class="portada__cabeza"><h2>${a.titulo}</h2><p>${a.nota()}</p>
      <div class="portada__acciones">${seccion === 'tickets' ? '<a href="#clientes//bandeja">Todos juntos</a>' : ''}
        <button type="button" data-portada="actualizar">Actualizar</button>
        <button type="button" data-portada="cargar">Cargar .env</button>
        <button type="button" data-portada="olvidar">Olvidar .env</button></div></div>
    <div class="portada__tarjetas">${solo ? '' : clientes.map((c) => htmlTarjeta(c, estados.get(c.prefijo), seccion)).join('')}${seccion === 'gasto' ? htmlPropios(propios, clientes, solo) : ''}</div></li>`;
}

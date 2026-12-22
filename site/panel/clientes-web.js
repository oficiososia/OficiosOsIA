// Clientes › Tráfico web y Clientes › Logs: lo que tenían el Super Admin de Casa Tomás y el de
// Cristalería BV, hecho desde OficiosOsIA. Cada sección se monta en un bloque nuevo dentro de la
// ficha del cliente; al cambiar de sección el bloque desaparece con sus escuchas y su refresco.
// `pedir(accion, datos)` hace la petición a /api/clientes con las credenciales de ese cliente.
import { enlace, escapar } from './util.js';

// ── Utilidades de formato ──

const num = (n, decimales = 0) => (n == null || Number.isNaN(Number(n)) ? '—' : Number(n).toLocaleString('es-ES', { maximumFractionDigits: decimales }));
const pct = (n, decimales = 1) => (n == null ? '—' : `${num(n, decimales)} %`);
const delta = (actual, anterior) => (actual == null || !anterior ? null : ((actual - anterior) / anterior) * 100);
const bytes = (b) => {
  if (b == null) return '—';
  const unidades = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = Number(b);
  let i = 0;
  while (v >= 1000 && i < unidades.length - 1) { v /= 1000; i += 1; }
  return `${num(v, v < 10 && i ? 2 : 1)} ${unidades[i]}`;
};
const duracion = (s) => {
  if (s == null) return '—';
  const n = Math.round(Number(s));
  return n < 60 ? `${n} s` : `${Math.floor(n / 60)} min ${String(n % 60).padStart(2, '0')} s`;
};
const fecha = (iso, conHora = true) => (iso
  ? new Date(iso).toLocaleString('es-ES', conHora ? { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short', year: 'numeric' })
  : '—');
const dia = (f) => (f ? new Date(`${f}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }) : '—');
const hace = (iso) => {
  if (!iso) return 'nunca';
  const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (min < 1) return 'ahora mismo';
  if (min < 60) return `hace ${min} min`;
  if (min < 48 * 60) return `hace ${Math.round(min / 60)} h`;
  return `hace ${Math.round(min / 1440)} días`;
};
const vacio = (texto) => `<p class="cliente__vacio">${escapar(texto)}</p>`;
const aviso = (texto, fuerte = '') => `<div class="aviso">${fuerte ? `<strong>${escapar(fuerte)}</strong> ` : ''}${escapar(texto)}</div>`;
const opciones = (lista, valor) => lista.map(([v, t]) => `<option value="${escapar(v)}"${String(v) === String(valor) ? ' selected' : ''}>${escapar(t)}</option>`).join('');
const pestanas = (lista, activa, atributo) => `<div class="subpestanas web-pestanas" role="tablist">${lista.map(([v, t, contador]) => `<button type="button" role="tab" ${atributo}="${v}" aria-selected="${v === activa}">${escapar(t)}${contador ? ` <span class="web-contador">${num(contador)}</span>` : ''}</button>`).join('')}</div>`;
const kpi = (titulo, valor, extra = '') => `<div><dt>${escapar(titulo)}</dt><dd>${valor}</dd>${extra ? `<p>${extra}</p>` : ''}</div>`;
const conDelta = (d) => (d == null ? 'sin periodo anterior' : `<span class="${d >= 0 ? 'web-sube' : 'web-baja'}">${d >= 0 ? '▲' : '▼'} ${num(Math.abs(d), 1)} %</span> vs. el periodo anterior`);
const barras = (filas, { nombre = 'nombre', valor = 'visitas', extra } = {}) => {
  if (!filas?.length) return vacio('Sin datos.');
  const max = Math.max(1, ...filas.map((f) => Number(f[valor]) || 0));
  return `<ol class="barras">${filas.map((f) => `<li><span class="barras__nombre" title="${escapar(f[nombre])}">${escapar(f[nombre])}</span>
    <span class="barras__barra" style="--ancho:${Math.round(((Number(f[valor]) || 0) / max) * 100)}%"></span><span class="barras__num">${num(f[valor])}${extra ? ` <small>${extra(f)}</small>` : ''}</span></li>`).join('')}</ol>`;
};
const tabla = (cabeceras, filas, vacioTexto = 'Sin datos.') => (filas.length
  ? `<div class="tabla-scroll"><table class="tabla-cliente"><thead><tr>${cabeceras.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${filas.join('')}</tbody></table></div>`
  : vacio(vacioTexto));

// Monta una sección en un bloque nuevo de `cuerpo`. Devuelve el bloque y si sigue en pantalla.
function montar(cuerpo, clase) {
  cuerpo.innerHTML = '';
  const raiz = document.createElement('div');
  raiz.className = `web ${clase}`;
  cuerpo.append(raiz);
  return raiz;
}

// ════════════════════════════════ TRÁFICO WEB ════════════════════════════════

const NOMBRES_WEB = { 'casa-tomas-story': 'Casa Tomás', 'touza-restaurant-website': 'Touza', cristaleriabv: 'Cristalería BV' };
const nombreWeb = (p) => NOMBRES_WEB[p] || p;
const VISTAS_TRAFICO = [['visitas', 'Visitas'], ['anomalias', 'Anomalías'], ['transferencia', 'Transferencia'], ['paginas', 'Páginas'], ['desglose', 'Desglose'], ['comportamiento', 'Comportamiento'], ['pesos', 'Pesos de páginas']];

// Gráfica de visitas por día: barras, media de 7 días (línea) y anomalías en rojo.
function graficaVisitas(serie, proyeccion = []) {
  if (!serie.length) return vacio('Sin días en este periodo.');
  const puntos = [...serie.map((f) => ({ ...f, futuro: false })), ...proyeccion.map((p) => ({ fecha: p.fecha, visitas: null, proyectado: p.visitas, futuro: true }))];
  const max = Math.max(1, ...puntos.map((f) => Math.max(f.visitas ?? 0, f.media_7 ?? 0, f.proyectado ?? 0)));
  const ancho = 1000;
  const alto = 260;
  const paso = ancho / puntos.length;
  const y = (v) => alto - (v / max) * (alto - 12);
  const barrasSvg = puntos.map((f, i) => {
    if (f.futuro) return `<rect x="${(i * paso + paso * 0.15).toFixed(1)}" y="${y(f.proyectado).toFixed(1)}" width="${(paso * 0.7).toFixed(1)}" height="${(alto - y(f.proyectado)).toFixed(1)}" class="web-grafica__proyeccion"><title>${dia(f.fecha)}: ${num(f.proyectado)} visitas previstas</title></rect>`;
    if (f.visitas == null) return '';
    return `<rect x="${(i * paso + paso * 0.15).toFixed(1)}" y="${y(f.visitas).toFixed(1)}" width="${(paso * 0.7).toFixed(1)}" height="${Math.max(1, alto - y(f.visitas)).toFixed(1)}" class="${f.es_anomalia ? 'web-grafica__anomalia' : 'web-grafica__barra'}"><title>${dia(f.fecha)}: ${num(f.visitas)} visitas${f.visitantes != null ? ` · ${num(f.visitantes)} visitantes` : ''}${f.es_anomalia ? ` · fuera de lo normal (${pct(f.desviacion_pct, 0)})` : ''}</title></rect>`;
  }).join('');
  const linea = puntos.map((f, i) => (f.media_7 == null ? null : `${(i * paso + paso / 2).toFixed(1)},${y(f.media_7).toFixed(1)}`)).filter(Boolean).join(' ');
  const primero = puntos[0].fecha;
  const ultimo = puntos[puntos.length - 1].fecha;
  return `<figure class="web-grafica">
    <svg viewBox="0 0 ${ancho} ${alto}" preserveAspectRatio="none" role="img" aria-label="Visitas por día">${barrasSvg}${linea ? `<polyline points="${linea}" class="web-grafica__media" />` : ''}</svg>
    <figcaption><span>${dia(primero)}</span><span class="web-leyenda"><i class="web-leyenda__barra"></i> visitas <i class="web-leyenda__media"></i> media 7 días <i class="web-leyenda__anomalia"></i> fuera de lo normal${proyeccion.length ? ' <i class="web-leyenda__proyeccion"></i> previsión' : ''}</span><span>${dia(ultimo)}</span></figcaption>
  </figure>`;
}

function avisosSync(t) {
  const avisos = [];
  for (const s of t.sync || []) {
    const nombre = nombreWeb(s.proyecto);
    if (s.ultimo_error && s.fallos_consecutivos > 0) avisos.push(aviso(`${s.ultimo_error} (${s.fallos_consecutivos} ${s.fallos_consecutivos === 1 ? 'fallo seguido' : 'fallos seguidos'}).`, `La copia nocturna de ${nombre} está fallando:`));
    else if (!s.ultimo_ok_en || Date.now() - Date.parse(s.ultimo_ok_en) > 36 * 3600_000) avisos.push(aviso(`La última copia buena fue ${hace(s.ultimo_ok_en)}. Las visitas se copian cada noche desde Vercel Web Analytics.`, `${nombre}:`));
  }
  if (t.datosDesde && t.desde < t.datosDesde) avisos.push(aviso(`Se mide desde el ${dia(t.datosDesde)}: los días anteriores no son «0 visitas», es que aún no se medía.`));
  return avisos.join('');
}

function htmlTraficoCabecera(t) {
  const { actual, anterior } = t.resumen;
  const media = actual.visitas != null && actual.dias ? actual.visitas / actual.dias : null;
  const tend = t.tendencia;
  return `${avisosSync(t)}
    <dl class="tarjeta-cliente__cifras web-kpis">
      ${kpi('Visitas', num(actual.visitas), conDelta(delta(actual.visitas, anterior.visitas)))}
      ${kpi('Visitantes', num(actual.visitantes), conDelta(delta(actual.visitantes, anterior.visitantes)))}
      ${kpi('Media al día', num(media, 1), `${num(actual.dias)} días con dato`)}
      ${kpi('Tendencia', tend?.pendiente == null ? '—' : `${tend.pendiente >= 0 ? '+' : ''}${num(tend.pendiente, 1)}/día`, tend ? (tend.fiable ? `fiable (R² ${num(tend.r2, 2)})` : 'poco fiable: datos muy variables') : '')}
      ${kpi('Próximos 30 días', num(tend?.total30), 'visitas previstas')}
    </dl>`;
}

function htmlAnomalias(t) {
  return `<p class="cliente__nota web-nota-arriba">Días con visitas muy por encima o por debajo de lo normal para ese día de la semana.</p>${tabla(
    ['Día', 'Visitas', 'Lo normal ese día', 'Diferencia', 'Desviación'],
    t.anomalias.map((a) => `<tr><td>${dia(a.fecha)}</td><td><strong>${num(a.visitas)}</strong></td><td>${num(a.media_dow, 0)}</td>
      <td class="${(a.desviacion_pct ?? 0) >= 0 ? 'web-sube' : 'web-baja'}">${a.desviacion_pct == null ? '—' : `${a.desviacion_pct >= 0 ? '+' : ''}${num(a.desviacion_pct, 0)} %`}</td><td>${a.z_dow == null ? '—' : `${num(a.z_dow, 1)} σ`}</td></tr>`),
    'Ningún día fuera de lo normal en este periodo.',
  )}`;
}

function htmlTransferencia(t) {
  if (!t.fdt.length) return vacio('Aún no hay datos de transferencia de este mes.');
  return `<p class="cliente__nota web-nota-arriba">Transferencia de datos (Fast Data Transfer de Vercel) estimada con las visitas y el peso de cada página. Se paga por uso: no hay cupo.</p>${tabla(
    ['Web', 'Visitas del mes', 'Transferido', 'Por visita', 'Al cierre del mes (lineal)', 'Al cierre (tendencia)', 'Días'],
    t.fdt.map((f) => `<tr><td><strong>${escapar(nombreWeb(f.proyecto))}</strong></td><td>${num(f.visitas)}</td><td><strong>${bytes(f.bytes)}</strong></td><td>${bytes(f.bytesPorVisita)}</td>
      <td>${bytes(f.proyeccionLineal)}</td><td>${bytes(f.proyeccionRegresion)}</td><td><small>${num(f.diasConDato)} de ${num(f.diasMes)} (faltan ${num(f.diasRestantes)})</small></td></tr>`),
  )}<p class="cliente__nota">Si el peso de una página no es el real, corrígelo en «Pesos de páginas».</p>`;
}

function htmlPaginas(filas, orden) {
  if (filas === null) return vacio('Este cliente no tiene el top de páginas.');
  return `<div class="web-filtros"><label class="filtro">Ordenar por <select data-orden-paginas>${opciones([['visitas', 'Visitas'], ['bytes', 'Transferencia estimada']], orden)}</select></label></div>${tabla(
    ['Página', 'Web', 'Visitas', '% visitas', 'Transferencia', '% transferencia'],
    filas.map((f) => `<tr><td><strong>${escapar(f.ruta)}</strong></td><td><small>${escapar(nombreWeb(f.proyecto))}</small></td><td>${num(f.visitas)}</td><td>${pct(f.pctVisitas)}</td><td>${bytes(f.bytes)}</td><td>${pct(f.pctBytes)}</td></tr>`),
    'Sin páginas en este periodo.',
  )}`;
}

function htmlDesglose(d) {
  const extra = (f) => pct(f.pct, 0);
  return `<div class="trafico">
    <section class="trafico__bloque"><h3>Dispositivos</h3>${barras(d.dispositivos, { nombre: 'valor', extra })}</section>
    <section class="trafico__bloque"><h3>Países</h3>${barras(d.paises, { nombre: 'valor', extra })}</section>
    <section class="trafico__bloque"><h3>De dónde vienen</h3>${barras(d.procedencias, { nombre: 'valor', extra })}</section></div>`;
}

const ORIGENES_SESION = { directo: 'Directo', buscador: 'Buscador', social: 'Redes sociales', referido: 'Otra web', campana: 'Campaña', email: 'Email', interno: 'Interno' };
const DIAS_SEMANA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

function htmlComportamiento(c) {
  if (!c) return vacio('Este cliente no tiene las estadísticas de comportamiento (se recogen con los logs de su web).');
  const r = c.resumen || {};
  const a = c.anterior || {};
  const d = (k) => conDelta(delta(r[k], a[k]));
  const embudos = (c.embudos || []).filter((e) => e.entrada || e.inicio || e.fin);
  return `${c.datos_desde ? `<p class="cliente__nota web-nota-arriba">Del ${dia(c.periodo?.desde)} al ${dia(c.periodo?.hasta)} · se mide desde el ${dia(c.datos_desde.slice(0, 10))} · sin bots (${num(c.excluidas?.bots)}) ni visitas internas o de prueba (${num(c.excluidas?.internas_pruebas)}).</p>` : ''}
    <dl class="tarjeta-cliente__cifras web-kpis">
      ${kpi('Sesiones', num(r.sesiones), d('sesiones'))}
      ${kpi('Visitantes', num(r.visitantes_estimados), d('visitantes_estimados'))}
      ${kpi('Páginas por sesión', num(r.paginas_por_sesion, 1), `${num(r.sesiones_una_pagina)} se fueron tras una página`)}
      ${kpi('Tiempo activo', duracion(r.tiempo_activo_mediana_s), `mediana · media ${duracion(r.tiempo_activo_medio_s)}`)}
      ${kpi('Scroll medio', pct(r.scroll_medio, 0))}
      ${kpi('Conversiones', num(r.conversiones), `${num(r.sesiones_con_conversion)} sesiones · ${num(r.sesiones_inicio_operacion)} empezaron`)}
      ${kpi('Errores', num(r.errores), `${num(r.sesiones_con_error)} sesiones afectadas`)}
    </dl>
    <div class="trafico">
      <section class="trafico__bloque"><h3>Páginas más vistas</h3>${barras((c.paginas || []).slice(0, 10), { nombre: 'ruta', valor: 'vistas', extra: (f) => duracion(f.tiempo_medio_s) })}</section>
      <section class="trafico__bloque"><h3>De dónde llegan</h3>${barras((c.origenes || []).map((o) => ({ ...o, nombre: ORIGENES_SESION[o.origen_tipo] || o.origen_tipo })), { valor: 'sesiones', extra: (f) => `${num(f.sesiones_con_conversion)} conv.` })}</section>
      <section class="trafico__bloque"><h3>Dispositivos</h3>${barras(c.dispositivos || [], { nombre: 'dispositivo', valor: 'sesiones' })}</section>
      <section class="trafico__bloque"><h3>Qué tocan</h3>${barras((c.clics || []).slice(0, 10).map((x) => ({ ...x, nombre: `${x.objetivo}${x.accion ? ` (${x.accion})` : ''}` })), { valor: 'n' })}</section>
      <section class="trafico__bloque"><h3>Contactos</h3>${barras((c.contactos || []).map((x) => ({ ...x, nombre: x.accion })), { valor: 'n' })}</section>
      <section class="trafico__bloque"><h3>Por hora</h3>${barras((c.horas || []).map((h) => ({ ...h, nombre: `${String(h.hora).padStart(2, '0')}:00` })), { valor: 'sesiones' })}</section>
      <section class="trafico__bloque"><h3>Por día de la semana</h3>${barras((c.dias_semana || []).map((x) => ({ ...x, nombre: DIAS_SEMANA[x.dia] ?? x.dia })), { valor: 'sesiones' })}</section>
      <section class="trafico__bloque"><h3>Recorridos más comunes</h3>${barras((c.recorridos || []).slice(0, 8).map((x) => ({ ...x, nombre: x.recorrido })), { valor: 'sesiones' })}</section>
      <section class="trafico__bloque"><h3>Dónde se van</h3>${barras((c.ultimas_paginas || []).slice(0, 8), { nombre: 'ruta', valor: 'sesiones' })}</section>
    </div>
    ${embudos.length ? `<h3>Embudos</h3>${tabla(['Operación', 'Entran', 'Consultan', 'Empiezan', 'Envían', 'Terminan', 'Rechazos'], embudos.map((e) => `<tr><td><strong>${escapar(e.operacion)}</strong></td><td>${num(e.entrada)}</td><td>${num(e.consulta)}</td><td>${num(e.inicio)}</td><td>${num(e.envio)}</td><td><strong>${num(e.fin)}</strong></td><td>${num(e.rechazos)}</td></tr>`))}` : ''}
    ${(c.formularios || []).length ? `<h3>Formularios</h3>${tabla(['Formulario', 'Empiezan', 'Envían', 'Abandonan', 'Errores al validar'], c.formularios.map((f) => `<tr><td>${escapar(f.objetivo)}</td><td>${num(f.inicios)}</td><td>${num(f.envios)}</td><td>${num(f.abandonos)}</td><td>${num(f.errores_validacion)}</td></tr>`))}` : ''}
    ${(c.errores_por_ruta || []).length ? `<h3>Errores por página</h3>${tabla(['Página', 'Tipo', 'Veces', 'Sesiones'], c.errores_por_ruta.slice(0, 15).map((f) => `<tr><td>${escapar(f.ruta)}</td><td>${escapar(f.tipo)}</td><td>${num(f.n)}</td><td>${num(f.sesiones)}</td></tr>`))}` : ''}`;
}

function htmlPesos(pesos, webs) {
  if (pesos === null) return vacio('Este cliente no tiene pesos de páginas.');
  return `<p class="cliente__nota web-nota-arriba">Lo que pesa cada página (HTML, imágenes, scripts…) para estimar la transferencia. La página <strong>*</strong> es el peso medio de la web: se usa en las páginas sin peso propio.</p>
    ${tabla(['Web', 'Página', 'Peso por visita', 'Nota', 'Cambiado', ''], pesos.map((p) => `<tr data-peso data-proyecto="${escapar(p.proyecto)}" data-ruta="${escapar(p.ruta)}" data-bytes="${escapar(p.bytes_por_visita)}" data-nota="${escapar(p.nota || '')}">
      <td>${escapar(nombreWeb(p.proyecto))}</td><td><strong>${escapar(p.ruta)}</strong></td><td>${bytes(p.bytes_por_visita)}</td><td><small>${escapar(p.nota || '')}</small></td><td><small>${fecha(p.actualizado_en, false)}</small></td>
      <td><button type="button" class="btn btn--ghost btn--mini" data-editar-peso>Editar</button>${p.ruta === '*' ? '' : ' <button type="button" class="btn btn--ghost btn--mini" data-borrar-peso>Borrar</button>'}</td></tr>`), 'Aún no hay pesos.')}
    <form class="web-form" data-form-peso>
      <h3>Añadir o cambiar un peso</h3>
      <label class="filtro">Web <select name="proyecto" required>${opciones(webs.map((w) => [w, nombreWeb(w)]), webs[0])}</select></label>
      <label class="filtro">Página <input name="ruta" required placeholder="/carta o *" maxlength="2048"></label>
      <label class="filtro">Peso (KB) <input name="kb" type="number" min="1" step="1" required></label>
      <label class="filtro web-form__ancho">Nota <input name="nota" maxlength="500" placeholder="De dónde sale el dato (opcional)"></label>
      <button type="submit" class="btn btn--amber btn--mini">Guardar peso</button>
      <p class="error" data-error-peso role="alert" hidden></p>
    </form>`;
}

export function abrirTraficoWeb(cuerpo, pedir) {
  const raiz = montar(cuerpo, 'web--trafico');
  const estado = { proyecto: 'ambos', dias: 30, vista: 'visitas', orden: 'visitas', datos: null };
  let turno = 0;

  const filtros = () => `<div class="web-filtros">
      ${estado.datos?.webs?.length > 1 ? `<label class="filtro">Web <select data-filtro-trafico="proyecto">${opciones([['ambos', 'Todas'], ...estado.datos.webs.map((w) => [w, nombreWeb(w)])], estado.proyecto)}</select></label>` : ''}
      <label class="filtro">Periodo <select data-filtro-trafico="dias">${opciones([[7, '7 días'], [30, '30 días'], [90, '90 días'], [180, '6 meses'], [365, '1 año']], estado.dias)}</select></label>
      ${estado.datos ? `<p class="cliente__nota">Del ${dia(estado.datos.desde)} al ${dia(estado.datos.hasta)} (días cerrados).</p>` : ''}
    </div>`;

  async function pintarVista() {
    const yo = ++turno;
    const zona = raiz.querySelector('[data-zona-trafico]');
    const t = estado.datos;
    const sincronas = {
      visitas: () => graficaVisitas(t.serie, t.tendencia?.fiable ? t.tendencia.proyeccion.slice(0, 14) : []),
      anomalias: () => htmlAnomalias(t),
      transferencia: () => htmlTransferencia(t),
    };
    if (sincronas[estado.vista]) { zona.innerHTML = sincronas[estado.vista](); return; }
    zona.innerHTML = '<p class="cargando">Leyendo su base de datos…</p>';
    try {
      let html = '';
      if (estado.vista === 'paginas') html = htmlPaginas((await pedir('trafico_paginas', { proyecto: estado.proyecto, dias: estado.dias, orden: estado.orden })).paginas, estado.orden);
      if (estado.vista === 'desglose') html = htmlDesglose((await pedir('trafico_desglose', { proyecto: estado.proyecto, dias: estado.dias })).desglose);
      if (estado.vista === 'comportamiento') html = htmlComportamiento((await pedir('trafico_comportamiento', { dias: Math.min(estado.dias, 90), entorno: 'produccion' })).comportamiento);
      if (estado.vista === 'pesos') html = htmlPesos((await pedir('trafico_pesos')).pesos, t.webs);
      if (yo === turno && raiz.isConnected) zona.innerHTML = html;
    } catch (error) {
      if (yo === turno && raiz.isConnected) zona.innerHTML = aviso(error.message, 'No se ha podido leer.');
    }
  }

  function pintar() {
    const t = estado.datos;
    if (t === null) {
      raiz.innerHTML = vacio('Este cliente no tiene Tráfico web en su admin (faltan las tablas trafico_web_*).');
      return;
    }
    const vistas = VISTAS_TRAFICO.map(([v, n]) => [v, n, v === 'anomalias' ? t.anomalias.length : 0]);
    raiz.innerHTML = `${filtros()}${htmlTraficoCabecera(t)}${pestanas(vistas, estado.vista, 'data-vista-trafico')}<div class="web-zona" data-zona-trafico></div>`;
    pintarVista();
  }

  async function cargar() {
    const yo = ++turno;
    raiz.setAttribute('aria-busy', 'true');
    if (!estado.datos) raiz.innerHTML = '<p class="cargando">Leyendo su base de datos…</p>';
    try {
      const { trafico } = await pedir('trafico_web', { proyecto: estado.proyecto, dias: estado.dias });
      if (yo !== turno || !raiz.isConnected) return;
      estado.datos = trafico;
      pintar();
    } catch (error) {
      if (yo === turno && raiz.isConnected) raiz.innerHTML = aviso(error.message, 'No se ha podido leer el tráfico.');
    } finally {
      raiz.setAttribute('aria-busy', 'false');
    }
  }

  raiz.addEventListener('change', (e) => {
    const f = e.target.dataset.filtroTrafico;
    if (f) {
      estado[f] = f === 'dias' ? Number(e.target.value) : e.target.value;
      cargar();
    }
    if (e.target.matches('[data-orden-paginas]')) {
      estado.orden = e.target.value;
      pintarVista();
    }
  });
  raiz.addEventListener('click', async (e) => {
    const tab = e.target.closest('[data-vista-trafico]');
    if (tab) {
      estado.vista = tab.dataset.vistaTrafico;
      raiz.querySelectorAll('[data-vista-trafico]').forEach((b) => b.setAttribute('aria-selected', String(b === tab)));
      pintarVista();
      return;
    }
    const fila = e.target.closest('[data-peso]');
    if (fila && e.target.closest('[data-editar-peso]')) {
      const form = raiz.querySelector('[data-form-peso]');
      form.elements.proyecto.value = fila.dataset.proyecto;
      form.elements.ruta.value = fila.dataset.ruta;
      form.elements.kb.value = Math.round(Number(fila.dataset.bytes) / 1000) || 1;
      form.elements.nota.value = fila.dataset.nota;
      form.elements.kb.focus();
    }
    if (fila && e.target.closest('[data-borrar-peso]')) {
      if (!confirm(`¿Borrar el peso de ${fila.dataset.ruta}? Pasará a usar el peso medio de la web.`)) return;
      try {
        await pedir('trafico_borrar_peso', { proyecto: fila.dataset.proyecto, ruta: fila.dataset.ruta });
        pintarVista();
      } catch (error) { alert(error.message); }
    }
  });
  raiz.addEventListener('submit', async (e) => {
    if (!e.target.matches('[data-form-peso]')) return;
    e.preventDefault();
    const form = e.target;
    const error = form.querySelector('[data-error-peso]');
    const boton = form.querySelector('button[type="submit"]');
    boton.disabled = true;
    error.hidden = true;
    try {
      await pedir('trafico_guardar_peso', { proyecto: form.elements.proyecto.value, ruta: form.elements.ruta.value.trim(), bytes: Number(form.elements.kb.value) * 1000, nota: form.elements.nota.value });
      // El peso cambia la transferencia: se vuelve a leer todo y se queda en esta pestaña.
      await cargar();
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
      boton.disabled = false;
    }
  });

  cargar();
  return { recargar: cargar };
}

// ═══════════════════════════════════ LOGS ════════════════════════════════════

const ENTORNOS = [['produccion', 'Producción'], ['demo', 'Demo'], ['local', 'Local']];
const PERIODOS = [['1h', 'Última hora', 3600_000], ['24h', '24 horas', 86_400_000], ['7d', '7 días', 7 * 86_400_000], ['30d', '30 días', 30 * 86_400_000], ['90d', '90 días', 90 * 86_400_000]];
const ESTADOS_INC = { nueva: 'Nueva', abierta: 'Abierta', reabierta: 'Reabierta', resuelta: 'Resuelta', ignorada: 'Ignorada' };
const CLASE_INC = { nueva: 'pendiente', abierta: 'en-curso', reabierta: 'dudas', resuelta: 'hecha', ignorada: 'descartada' };
const GRAVEDAD = { info: 'Info', aviso: 'Aviso', error: 'Error', critico: 'Crítico' };
const ORIGEN = { web: 'Fallo de la web', externo: 'Servicio externo', conexion: 'Conexión del visitante', navegador: 'Navegador o extensión', version_antigua: 'Versión antigua (se arregló sola)', bots: 'Bots y pruebas' };
const FILTRO_ORIGEN = [['web_externos', 'Fallos de la web y externos'], ['web', 'Solo fallos de la web'], ['externo', 'Solo servicios externos'], ['no_depende', 'Lo que no depende de la web'], ['todos', 'Todo']];
const LINEAR_ESTADO = { sin_ticket: 'Sin ticket', pendiente: 'Ticket pendiente', creado: 'Ticket creado', error: 'Error al crear el ticket', no_aplica: 'No abre ticket' };
const CATEGORIAS = [['', 'Todas'], ['actividad', 'Actividad'], ['operacion', 'Operaciones'], ['tecnico', 'Técnico'], ['error', 'Errores']];

// Ajustes de la configuración, por subpestaña. [campo, tipo, etiqueta, ayuda]
const CONFIG = [
  ['recogida', 'Recogida', [
    ['recoger_actividad', 'bool', 'Actividad del navegador'],
    ['recoger_errores_navegador', 'bool', 'Errores del navegador'],
    ['recoger_peticiones', 'bool', 'Peticiones técnicas'],
    ['recoger_errores_servidor', 'bool', 'Errores de las funciones'],
    ['recoger_integraciones', 'bool', 'Integraciones y tareas programadas'],
    ['recoger_hosting', 'bool', 'Despliegues (Vercel)'],
    ['entornos_aceptados', 'entornos', 'Entornos que se recogen'],
    ['rutas_excluidas', 'textos', 'Páginas que no se recogen', 'Una por línea.'],
    ['mensajes_ignorados', 'textos', 'Mensajes de error que se ignoran', 'Uno por línea: si el error contiene ese texto, no se guarda.'],
  ]],
  ['incidencias', 'Incidencias y avisos', [
    ['umbral_ocurrencias', 'entero', 'Abre ticket a partir de (ocurrencias)'],
    ['umbral_sesiones', 'entero', 'y de (sesiones distintas)', 'No aplica a errores del servidor.'],
    ['umbral_ventana_horas', 'entero', 'en las últimas (horas)'],
    ['umbral_404_diario', 'entero', '404 en 24 horas para abrir ticket'],
    ['tickets_404', 'bool', 'Los 404 pueden abrir ticket (si superan su umbral)'],
    ['excluir_pruebas_tickets', 'bool', 'No contar pruebas automáticas ni tráfico interno para los umbrales'],
    ['linear_tickets_externos', 'bool', 'Los servicios externos (Google Maps, Instagram, Stripe, OpenAI…) también pueden abrir ticket'],
    ['linear_tanda_hora', 'hora', 'Tanda diaria de fallos a Linear', 'Los críticos abren ticket al momento siempre. Sin tanda, abren ticket al superar los umbrales.'],
    ['linear_tanda_sin_facturas', 'bool', 'La tanda no pasa sola los fallos de Facturas (se pueden pedir a mano)'],
    ['reapertura', ['reabrir', 'nuevo_ticket', 'ignorar'], 'Si vuelve a pasar algo ya resuelto', null, { reabrir: 'Reabrir su ticket', nuevo_ticket: 'Abrir un ticket nuevo', ignorar: 'No hacer nada' }],
    ['entornos_ticket', 'entornos', 'Entornos que abren ticket'],
  ]],
  ['linear', 'Linear', [
    ['linear_modo', ['desactivado', 'prueba', 'real'], 'Destino de los tickets', null, { desactivado: 'Desactivado', prueba: 'Destino de pruebas (no llega a Linear)', real: 'Linear de verdad' }],
    ['linear_max_tickets_dia', 'entero', 'Tickets nuevos por día (máx.)', 'Primero los más graves y con más visitantes afectados; el resto espera al día siguiente.'],
  ]],
  ['ia', 'IA y costes', [
    ['ia_activada', 'bool', 'IA en las incidencias (análisis para el ticket y explicación en sencillo)'],
    ['ia_max_analisis_dia', 'entero', 'Llamadas de IA por día'],
  ]],
  ['retencion', 'Retención y límites', [
    ['retencion_actividad_dias', 'entero', 'Guardar la actividad (días)'],
    ['retencion_errores_dias', 'entero', 'Guardar los errores (días)'],
    ['limite_eventos_dia', 'entero', 'Eventos por día (máx.)'],
    ['limite_eventos_sesion', 'entero', 'Eventos por sesión (máx.)'],
    ['limite_eventos_ip_minuto', 'entero', 'Eventos por IP y minuto (máx.)'],
  ]],
  ['estado', 'Estado y cobertura', []],
];

function rangoPeriodo(periodo) {
  const ms = PERIODOS.find((p) => p[0] === periodo)?.[2] ?? 86_400_000;
  const fin = Math.ceil(Date.now() / 60_000) * 60_000 + 60_000;
  return { desde: new Date(fin - ms - 60_000).toISOString(), hasta: new Date(fin).toISOString() };
}

function htmlEstadoRecogida(e, config) {
  if (!e) return '';
  const p = e.proceso || {};
  const avisos = [];
  if (p.ultimo_error && (!p.ultimo_proceso_ok || Date.parse(p.ultimo_proceso_fin || 0) >= Date.parse(p.ultimo_proceso_ok))) avisos.push(aviso(p.ultimo_error, 'La última pasada del proceso falló:'));
  else if (!p.ultimo_proceso_ok || Date.now() - Date.parse(p.ultimo_proceso_ok) > 30 * 60_000) avisos.push(aviso(`El proceso que agrupa los errores y abre los tickets pasó bien por última vez ${hace(p.ultimo_proceso_ok)} (va cada 5 minutos).`, 'Proceso parado:'));
  const sinNada = (e.fuentes || []).every((f) => !f.n_24h);
  if (sinNada) avisos.push(aviso('No ha llegado nada en las últimas 24 horas en este entorno.', 'Sin datos:'));
  const modo = { desactivado: 'Linear desactivado', prueba: 'Linear en pruebas', real: 'Linear de verdad' }[config?.linear_modo] || '';
  return `${avisos.join('')}<p class="cliente__nota web-nota-arriba">Último proceso bueno ${hace(p.ultimo_proceso_ok)} · ${(e.fuentes || []).map((f) => `${escapar(f.fuente)}: ${num(f.n_24h)} en 24 h`).join(' · ') || 'sin fuentes'}${modo ? ` · ${modo}` : ''}</p>`;
}

function htmlIncidencias(r, f) {
  const conteo = (clave, texto) => (r.conteos ? `<span class="estado ${clave === 'web' && r.conteos[clave] ? 'estado--dudas' : ''}">${texto}: ${num(r.conteos[clave])}</span>` : '');
  const filas = r.filas.map((i) => `<tr class="web-clic" data-incidencia="${escapar(i.id)}" tabindex="0">
      <td><strong>${escapar(i.titulo)}</strong><br><small>${escapar(i.tipo)} · ${escapar(i.fuente)}${i.origen ? ` · ${escapar(ORIGEN[i.origen] || i.origen)}${i.origen_proveedor ? ` (${escapar(i.origen_proveedor)})` : ''}` : ''}</small></td>
      <td><span class="estado ${['error', 'critico'].includes(i.gravedad) ? 'estado--dudas' : ''}">${escapar(GRAVEDAD[i.gravedad] || i.gravedad)}</span></td>
      <td><span class="estado estado--${CLASE_INC[i.estado] || 'pendiente'}">${escapar(ESTADOS_INC[i.estado] || i.estado)}</span></td>
      <td>${num(i.ocurrencias)}<br><small>${num(i.ocurrencias_24h)} en 24 h</small></td><td>${num(i.sesiones_afectadas)}</td>
      <td>${fecha(i.ultima_vez)}</td>
      <td><small>${i.linear_identificador ? (enlace(i.linear_url) ? `<a href="${enlace(i.linear_url)}" target="_blank" rel="noopener">${escapar(i.linear_identificador)}</a>` : escapar(i.linear_identificador)) : escapar(LINEAR_ESTADO[i.linear_estado] || '')}</small></td></tr>`);
  const paginas = Math.max(1, Math.ceil(r.total / r.tamPagina));
  return `<div class="web-filtros">
      <label class="filtro">Estado <select data-filtro-inc="estado">${opciones([['activas', 'Activas'], ['', 'Todas'], ...Object.entries(ESTADOS_INC)], f.estado)}</select></label>
      ${r.sinOrigen ? '' : `<label class="filtro">Origen <select data-filtro-inc="origen">${opciones(FILTRO_ORIGEN, f.origen)}</select></label>`}
      <label class="filtro">Gravedad <select data-filtro-inc="gravedad">${opciones([['', 'Todas'], ...Object.entries(GRAVEDAD)], f.gravedad)}</select></label>
      <label class="filtro">Orden <select data-filtro-inc="orden">${opciones([['recientes', 'Más recientes'], ['ocurrencias', 'Más veces'], ['sesiones', 'Más sesiones']], f.orden)}</select></label>
      <label class="filtro">Buscar <input type="search" data-filtro-inc="texto" value="${escapar(f.texto)}" placeholder="Título, mensaje o ticket"></label>
      <label class="web-check"><input type="checkbox" data-filtro-inc="ocultarRuido"${f.ocultarRuido ? ' checked' : ''}> Ocultar las de solo bots y pruebas</label>
    </div>
    ${r.conteos ? `<p class="web-conteos">${conteo('web', 'Fallos de la web')} ${conteo('externo', 'Servicios externos')} ${conteo('no_depende', 'No depende de la web')}</p>` : ''}
    ${tabla(['Incidencia', 'Gravedad', 'Estado', 'Veces', 'Sesiones', 'Última', 'Linear'], filas, 'No hay incidencias con estos filtros.')}
    ${r.total > r.tamPagina ? `<div class="web-paginador"><button type="button" class="btn btn--ghost btn--mini" data-pagina-inc="${r.pagina - 1}"${r.pagina ? '' : ' disabled'}>← Anteriores</button>
      <span>Página ${r.pagina + 1} de ${paginas} · ${num(r.total)} incidencias</span>
      <button type="button" class="btn btn--ghost btn--mini" data-pagina-inc="${r.pagina + 1}"${r.pagina + 1 < paginas ? '' : ' disabled'}>Siguientes →</button></div>` : `<p class="cliente__nota">${num(r.total)} incidencias.</p>`}`;
}

function htmlDetalleIncidencia({ incidencia: i, ocurrencias, pruebas }) {
  const ex = i.explicacion_ia;
  const an = i.analisis_ia;
  const lista = (titulo, items) => (items?.length ? `<p><strong>${titulo}</strong></p><ul class="lista-simple">${items.map((x) => `<li>${escapar(typeof x === 'string' ? x : x.texto)}${x?.confianza ? ` <small>(confianza ${escapar(x.confianza)})</small>` : ''}</li>`).join('')}</ul>` : '');
  const botonEstado = (estado, texto) => (i.estado === estado ? '' : `<button type="button" class="btn btn--ghost btn--mini" data-estado-inc="${estado}">${texto}</button>`);
  const paginas = Math.max(1, Math.ceil(ocurrencias.total / 10));
  return `<div class="web-detalle" data-detalle-incidencia="${escapar(i.id)}">
    <div class="web-detalle__cabeza"><button type="button" class="boton-texto" data-cerrar-detalle>← Volver a la lista</button>
      <h3>${escapar(i.titulo)}</h3>
      <span class="estado estado--${CLASE_INC[i.estado] || 'pendiente'}">${escapar(ESTADOS_INC[i.estado] || i.estado)}</span>
      <span class="estado ${['error', 'critico'].includes(i.gravedad) ? 'estado--dudas' : ''}">${escapar(GRAVEDAD[i.gravedad] || i.gravedad)}</span>
      ${i.origen ? `<span class="estado">${escapar(ORIGEN[i.origen] || i.origen)}</span>` : ''}</div>
    <dl class="tarjeta-cliente__cifras web-kpis">
      ${kpi('Veces', num(i.ocurrencias), `${num(i.ocurrencias_24h)} en 24 h`)}
      ${kpi('Sesiones', num(i.sesiones_afectadas))}
      ${kpi('Primera vez', fecha(i.primera_vez), i.version_primera ? `versión ${escapar(i.version_primera)}` : '')}
      ${kpi('Última vez', fecha(i.ultima_vez), i.version_ultima ? `versión ${escapar(i.version_ultima)}` : '')}
      ${kpi('Linear', i.linear_identificador ? (enlace(i.linear_url) ? `<a href="${enlace(i.linear_url)}" target="_blank" rel="noopener">${escapar(i.linear_identificador)}</a>` : escapar(i.linear_identificador)) : escapar(LINEAR_ESTADO[i.linear_estado] || '—'),
    [i.linear_destino === 'prueba' ? 'destino de pruebas' : '', i.linear_estado_remoto ? escapar(i.linear_estado_remoto) : '', i.linear_ultimo_error ? `<span class="web-baja">${escapar(i.linear_ultimo_error)}</span>` : '', i.motivo_ticket ? escapar(i.motivo_ticket) : ''].filter(Boolean).join(' · '))}
    </dl>
    <div class="web-acciones">
      ${botonEstado('resuelta', 'Marcar resuelta')} ${botonEstado('ignorada', 'Ignorar')} ${['resuelta', 'ignorada'].includes(i.estado) ? '<button type="button" class="btn btn--ghost btn--mini" data-estado-inc="abierta">Reabrir</button>' : ''}
      <button type="button" class="btn btn--amber btn--mini" data-pedir-ticket>${i.linear_estado === 'creado' ? 'Reenviar a Linear' : 'Pedir ticket en Linear'}</button>
      <p class="error" data-error-detalle role="alert" hidden></p>
    </div>
    ${ex ? `<section class="web-bloque"><h3>Qué ha pasado (explicado por la IA)</h3><p>${escapar(ex.que_paso)}</p><p><strong>A quién afecta:</strong> ${escapar(ex.a_quien_afecta)}</p><p><strong>Qué hacer:</strong> ${escapar(ex.que_hacer)}</p></section>` : ''}
    ${i.mensaje ? `<section class="web-bloque"><h3>Mensaje</h3><pre class="web-pre">${escapar(i.mensaje)}</pre></section>` : ''}
    ${i.pila ? `<details class="web-bloque"><summary>Pila del error</summary><pre class="web-pre">${escapar(i.pila)}</pre></details>` : ''}
    ${(i.rutas || []).length ? `<section class="web-bloque"><h3>Dónde pasa</h3>${barras(i.rutas.map((r) => ({ nombre: r.ruta, visitas: r.n })))}</section>` : ''}
    ${an ? `<details class="web-bloque"><summary>Análisis técnico de la IA (el que va al ticket)</summary><p>${escapar(an.impacto)}</p>${lista('Lo que se ve', an.hechos_observados)}${lista('Posibles causas', an.hipotesis)}${lista('Cómo reproducirlo', an.pasos_reproduccion)}${lista('Propuesta', an.propuesta)}${lista('Cómo comprobar el arreglo', an.validacion)}${lista('Falta saber', an.falta_contexto)}</details>` : ''}
    <section class="web-bloque"><h3>Nota interna</h3>
      <textarea class="web-nota" data-nota-inc maxlength="2000" rows="3" placeholder="Lo que sepas de esta incidencia">${escapar(i.nota || '')}</textarea>
      <button type="button" class="btn btn--ghost btn--mini" data-guardar-nota>Guardar nota</button></section>
    <section class="web-bloque"><h3>Últimas veces</h3>
      ${tabla(['Cuándo', 'Página', 'Qué', 'Navegador', 'Versión', ''], ocurrencias.filas.map((o) => `<tr><td>${fecha(o.ocurrido_en)}</td><td><small>${escapar(o.ruta || '—')}</small></td>
        <td><small>${escapar(o.mensaje || o.objetivo || o.tipo)}</small>${o.es_bot ? ' <span class="estado">bot</span>' : ''}${o.es_prueba || o.es_interno ? ' <span class="estado">prueba</span>' : ''}</td>
        <td><small>${escapar([o.navegador, o.so, o.dispositivo].filter(Boolean).join(' · '))}</small></td><td><small>${escapar(o.version || '')}</small></td>
        <td>${o.sesion_id ? `<button type="button" class="btn btn--ghost btn--mini" data-abrir-sesion="${escapar(o.sesion_id)}">Ver la sesión</button>` : ''} <button type="button" class="btn btn--ghost btn--mini" data-contexto="${escapar(o.id)}">Antes y después</button></td></tr>`))}
      ${ocurrencias.total > 10 ? `<div class="web-paginador"><button type="button" class="btn btn--ghost btn--mini" data-pagina-oc="${ocurrencias.pagina - 1}"${ocurrencias.pagina ? '' : ' disabled'}>← Más recientes</button><span>${ocurrencias.pagina + 1} de ${paginas}</span><button type="button" class="btn btn--ghost btn--mini" data-pagina-oc="${ocurrencias.pagina + 1}"${ocurrencias.pagina + 1 < paginas ? '' : ' disabled'}>Más antiguas →</button></div>` : ''}
      <div data-zona-contexto></div></section>
    ${pruebas?.length ? `<details class="web-bloque"><summary>Enviado al destino de pruebas de Linear (${pruebas.length})</summary>${pruebas.map((p) => `<p><strong>${fecha(p.creado_en)} · ${escapar(p.operacion)}</strong>${p.titulo ? ` · ${escapar(p.titulo)}` : ''}</p>${p.cuerpo ? `<pre class="web-pre">${escapar(p.cuerpo)}</pre>` : ''}`).join('')}</details>` : ''}
  </div>`;
}

const lineaEvento = (e) => `<li class="web-linea__evento web-linea__evento--${escapar(e.categoria || 'actividad')}">
  <time>${new Date(e.ocurrido_en).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time>
  <span><strong>${escapar(e.tipo)}</strong>${e.accion ? ` · ${escapar(e.accion)}` : ''}${e.ruta ? ` · <small>${escapar(e.ruta)}</small>` : ''}${e.objetivo ? `<br><small>${escapar(e.objetivo)}</small>` : ''}${e.mensaje ? `<br><small class="web-baja">${escapar(e.mensaje)}</small>` : ''}${e.incidencia_id ? ` <button type="button" class="boton-texto" data-incidencia="${escapar(e.incidencia_id)}">ver incidencia</button>` : ''}</span></li>`;

function htmlDetalleSesion({ sesion: s, eventos }) {
  if (!s) return `<div class="web-detalle"><button type="button" class="boton-texto" data-cerrar-detalle>← Volver</button>${vacio('Esa sesión ya no está (se borra con la retención de actividad).')}</div>`;
  return `<div class="web-detalle">
    <div class="web-detalle__cabeza"><button type="button" class="boton-texto" data-cerrar-detalle>← Volver</button>
      <h3>Sesión del ${fecha(s.inicio)}</h3>${s.es_bot ? '<span class="estado">bot</span>' : ''}${s.es_interno || s.es_prueba ? '<span class="estado">interna o de prueba</span>' : ''}</div>
    <dl class="tarjeta-cliente__cifras web-kpis">
      ${kpi('Entró por', escapar(s.pagina_entrada || '—'), escapar(ORIGENES_SESION[s.origen_tipo] || s.origen_tipo || ''))}
      ${kpi('Páginas', num(s.paginas_vistas), `${num(s.eventos)} eventos`)}
      ${kpi('Tiempo activo', duracion((s.tiempo_activo_ms || 0) / 1000), s.scroll_max != null ? `scroll ${pct(s.scroll_max, 0)}` : '')}
      ${kpi('Dispositivo', escapar(s.dispositivo || '—'), escapar([s.navegador, s.so].filter(Boolean).join(' · ')))}
      ${kpi('Conversiones', num(s.conversiones), s.inicio_operacion ? 'empezó una operación' : '')}
      ${kpi('Errores', num(s.errores))}
    </dl>
    <ol class="web-linea">${eventos.map(lineaEvento).join('')}</ol></div>`;
}

function htmlActividad(r, f) {
  const filtros = `<div class="web-filtros">
      <div class="web-segmento" role="group" aria-label="Qué ver"><button type="button" class="btn btn--mini ${f.modo === 'sesiones' ? 'btn--amber' : 'btn--ghost'}" data-modo-act="sesiones">Sesiones</button><button type="button" class="btn btn--mini ${f.modo === 'eventos' ? 'btn--amber' : 'btn--ghost'}" data-modo-act="eventos">Eventos</button></div>
      <label class="filtro">Buscar <input type="search" data-filtro-act="texto" value="${escapar(f.texto)}" placeholder="Página, objetivo o mensaje"></label>
      <label class="filtro">Dispositivo <select data-filtro-act="dispositivo">${opciones([['', 'Todos'], ['movil', 'Móvil'], ['tablet', 'Tablet'], ['escritorio', 'Escritorio']], f.dispositivo)}</select></label>
      ${f.modo === 'eventos' ? `<label class="filtro">Categoría <select data-filtro-act="categoria">${opciones(CATEGORIAS, f.categoria)}</select></label>` : `
      <label class="web-check"><input type="checkbox" data-filtro-act="conError"${f.conError ? ' checked' : ''}> Solo con errores</label>
      <label class="web-check"><input type="checkbox" data-filtro-act="conConversion"${f.conConversion ? ' checked' : ''}> Solo con conversión</label>`}
      <label class="web-check"><input type="checkbox" data-filtro-act="internos"${f.internos ? ' checked' : ''}> Incluir internas y pruebas</label>
      <label class="web-check"><input type="checkbox" data-filtro-act="bots"${f.bots ? ' checked' : ''}> Incluir bots</label>
    </div>`;
  const filas = f.modo === 'sesiones'
    ? r.filas.map((s) => `<tr class="web-clic" data-abrir-sesion="${escapar(s.sesion_id)}" tabindex="0"><td>${fecha(s.inicio)}</td><td><small>${escapar(s.pagina_entrada || '—')}</small></td>
        <td><small>${escapar(ORIGENES_SESION[s.origen_tipo] || s.origen_tipo || '—')}${s.origen_detalle ? ` · ${escapar(s.origen_detalle)}` : ''}</small></td><td><small>${escapar(s.dispositivo || '')}</small></td>
        <td>${num(s.paginas_vistas)}</td><td>${duracion((s.tiempo_activo_ms || 0) / 1000)}</td><td>${s.conversiones ? `<span class="estado estado--hecha">${num(s.conversiones)}</span>` : '—'}</td><td>${s.errores ? `<span class="estado estado--dudas">${num(s.errores)}</span>` : '—'}</td></tr>`)
    : r.filas.map((e) => `<tr${e.sesion_id ? ` class="web-clic" data-abrir-sesion="${escapar(e.sesion_id)}" tabindex="0"` : ''}><td>${fecha(e.ocurrido_en)}</td><td><strong>${escapar(e.tipo)}</strong>${e.accion ? `<br><small>${escapar(e.accion)}</small>` : ''}</td>
        <td><small>${escapar(e.ruta || '—')}</small></td><td><small>${escapar(e.mensaje || e.objetivo || '')}</small></td><td><small>${escapar(e.dispositivo || '')}</small></td></tr>`);
  const cab = f.modo === 'sesiones' ? ['Inicio', 'Entrada', 'Origen', 'Dispositivo', 'Páginas', 'Tiempo', 'Conversiones', 'Errores'] : ['Cuándo', 'Evento', 'Página', 'Detalle', 'Dispositivo'];
  const paginas = Math.max(1, Math.ceil(r.total / r.tamPagina));
  return `${filtros}${tabla(cab, filas, 'Nada en este periodo con estos filtros.')}
    ${r.total > r.tamPagina ? `<div class="web-paginador"><button type="button" class="btn btn--ghost btn--mini" data-pagina-act="${r.pagina - 1}"${r.pagina ? '' : ' disabled'}>← Más recientes</button><span>Página ${r.pagina + 1} de ${paginas} · ${num(r.total)}</span><button type="button" class="btn btn--ghost btn--mini" data-pagina-act="${r.pagina + 1}"${r.pagina + 1 < paginas ? '' : ' disabled'}>Más antiguas →</button></div>` : `<p class="cliente__nota">${num(r.total)} ${f.modo}.</p>`}`;
}

function htmlEstadisticas(r, dias) {
  const resumenes = r.resumenes || [];
  const ultimo = resumenes[0];
  const textoResumen = (x) => {
    const v = x?.resumen;
    if (!v) return '';
    if (typeof v === 'string') return `<p>${escapar(v)}</p>`;
    return Object.entries(v).map(([k, val]) => (Array.isArray(val) ? `<p><strong>${escapar(k.replace(/_/g, ' '))}</strong></p><ul class="lista-simple">${val.map((t) => `<li>${escapar(typeof t === 'string' ? t : JSON.stringify(t))}</li>`).join('')}</ul>` : `<p><strong>${escapar(k.replace(/_/g, ' '))}:</strong> ${escapar(typeof val === 'string' ? val : JSON.stringify(val))}</p>`)).join('');
  };
  return `<div class="web-filtros"><label class="filtro">Periodo <select data-dias-est>${opciones([[1, 'Hoy'], [7, '7 días'], [30, '30 días'], [90, '90 días']], dias)}</select></label>
      <button type="button" class="btn btn--amber btn--mini" data-resumen-ia>Resumen del periodo con IA</button></div>
    <div data-zona-resumen>${ultimo ? `<section class="web-bloque"><h3>Último resumen con IA (${dia(ultimo.desde)} – ${dia(ultimo.hasta)}, ${fecha(ultimo.creado_en)})</h3>${textoResumen(ultimo)}</section>` : ''}</div>
    ${htmlComportamiento(r.comportamiento)}`;
}

function campoConfig([campo, tipo, etiqueta, ayuda, nombres], valor) {
  const id = `cfg-${campo}`;
  const nota = ayuda ? `<small>${escapar(ayuda)}</small>` : '';
  if (tipo === 'bool') return `<label class="web-check web-cfg"><input type="checkbox" data-cfg="${campo}" data-tipo="bool"${valor ? ' checked' : ''}> ${escapar(etiqueta)}</label>${nota}`;
  if (tipo === 'entero') return `<label class="filtro web-cfg" for="${id}">${escapar(etiqueta)} <input id="${id}" type="number" min="0" step="1" data-cfg="${campo}" data-tipo="entero" value="${escapar(valor ?? '')}">${nota}</label>`;
  if (tipo === 'hora') return `<label class="filtro web-cfg" for="${id}">${escapar(etiqueta)} <select id="${id}" data-cfg="${campo}" data-tipo="hora">${opciones([['', 'Sin tanda: al superar los umbrales'], ...Array.from({ length: 24 }, (_, h) => [h, `Cada día a las ${String(h).padStart(2, '0')}:00`])], valor ?? '')}</select>${nota}</label>`;
  if (tipo === 'textos') return `<label class="filtro web-cfg web-form__ancho" for="${id}">${escapar(etiqueta)} <textarea id="${id}" rows="3" data-cfg="${campo}" data-tipo="textos">${escapar((valor || []).join('\n'))}</textarea>${nota}</label>`;
  if (tipo === 'entornos') return `<fieldset class="web-cfg"><legend>${escapar(etiqueta)}</legend>${ENTORNOS.map(([e, t]) => `<label class="web-check"><input type="checkbox" data-cfg="${campo}" data-tipo="entornos" value="${e}"${(valor || []).includes(e) ? ' checked' : ''}> ${t}</label>`).join('')}</fieldset>`;
  if (Array.isArray(tipo)) return `<label class="filtro web-cfg" for="${id}">${escapar(etiqueta)} <select id="${id}" data-cfg="${campo}" data-tipo="lista">${opciones(tipo.map((v) => [v, nombres?.[v] || v]), valor)}</select>${nota}</label>`;
  return '';
}

function htmlLinear(config, linear) {
  const equipos = linear?.ok ? linear.equipos : [];
  const equipo = equipos.find((e) => e.id === config.linear_equipo_id);
  const elegir = (campo, lista, valor, vacioTexto) => `<select data-cfg="${campo}" data-tipo="id">${opciones([['', vacioTexto], ...lista.map((x) => [x.id, x.nombre])], valor || '')}</select>`;
  const conexion = linear
    ? (linear.ok ? `<p class="web-sube">${escapar(linear.mensaje)}${linear.espacio ? ` · ${escapar(linear.espacio.nombre)}` : ''}</p>` : aviso(linear.mensaje, 'Linear no responde bien:'))
    : '<p class="cliente__nota">Pulsa «Probar conexión con Linear» para elegir el equipo, el proyecto, las etiquetas y el estado al reabrir.</p>';
  return `<section class="web-bloque"><h3>Conexión</h3>
      <button type="button" class="btn btn--ghost btn--mini" data-probar-linear>Probar conexión con Linear</button>${conexion}
      ${linear?.ok ? `<div class="web-form">
        <label class="filtro">Equipo ${elegir('linear_equipo_id', equipos, config.linear_equipo_id, 'Sin elegir')}</label>
        ${equipo ? `<label class="filtro">Proyecto ${elegir('linear_proyecto_id', equipo.proyectos, config.linear_proyecto_id, 'Sin proyecto')}</label>
        <label class="filtro">Estado al reabrir ${elegir('linear_estado_reabrir_id', equipo.estados, config.linear_estado_reabrir_id, equipo.estadoReabrirPorDefecto ? `Por defecto (${equipo.estadoReabrirPorDefecto.nombre})` : 'Por defecto')}</label>
        <fieldset class="web-cfg web-form__ancho"><legend>Etiquetas (hasta 10)</legend>${equipo.etiquetas.map((e) => `<label class="web-check"><input type="checkbox" data-cfg="linear_etiquetas" data-tipo="ids" value="${escapar(e.id)}"${(config.linear_etiquetas || []).includes(e.id) ? ' checked' : ''}> ${escapar(e.nombre)}</label>`).join('') || '<small>Este equipo no tiene etiquetas.</small>'}</fieldset>` : '<p class="cliente__nota">Elige el equipo y guarda para ver sus proyectos, estados y etiquetas.</p>'}
      </div>` : `<p class="cliente__nota">Equipo elegido: ${escapar(config.linear_equipo_id || 'ninguno')}.</p>`}
    </section>`;
}

function htmlEstadoCobertura(e, catalogo) {
  if (!e) return '';
  const ingesta = e.ingesta || [];
  return `<section class="web-bloque"><h3>Fuentes</h3>${tabla(['Fuente', 'Último recibido', 'Última hora', '24 horas'], (e.fuentes || []).map((f) => `<tr><td>${escapar(f.fuente)}</td><td>${fecha(f.ultimo_recibido)}</td><td>${num(f.n_1h)}</td><td>${num(f.n_24h)}</td></tr>`))}</section>
    <section class="web-bloque"><h3>Lo que ha llegado por día</h3>${tabla(['Día', 'Aceptados', 'Repetidos', 'Descartados', 'Rechazados', 'Bots', 'Lotes'], ingesta.map((d) => `<tr><td>${dia(d.dia)}</td><td>${num(d.aceptados)}</td><td>${num(d.duplicados)}</td><td>${num(d.descartados)}</td><td>${num(d.rechazados)}</td><td>${num(d.bots)}</td><td>${num(d.lotes)}</td></tr>`))}</section>
    <section class="web-bloque"><h3>Proceso</h3><p>Último inicio ${fecha(e.proceso?.ultimo_proceso_inicio)} · último bueno ${fecha(e.proceso?.ultimo_proceso_ok)} · última purga ${fecha(e.proceso?.ultima_purga)}${e.proceso?.ultimo_error ? `<br><span class="web-baja">Último error: ${escapar(e.proceso.ultimo_error)}</span>` : ''}</p>
      ${e.vercel_ultimo_dia ? `<p class="cliente__nota">Vercel Web Analytics: ${num(e.vercel_ultimo_dia.visitas)} visitas el ${dia(e.vercel_ultimo_dia.fecha)}.</p>` : ''}</section>
    ${catalogo?.length ? `<details class="web-bloque"><summary>Qué eventos se recogen (${catalogo.length})</summary>${tabla(['Evento', 'Categoría', 'Fuente', 'Desde', 'Qué es'], catalogo.map((c) => `<tr><td><strong>${escapar(c.tipo)}</strong></td><td>${escapar(c.categoria)}</td><td>${escapar(c.fuente)}</td><td><small>${fecha(e.primer_evento_por_tipo?.[c.tipo], false)}</small></td><td><small>${escapar(c.descripcion)}</small></td></tr>`))}</details>` : ''}`;
}

export function abrirLogs(cuerpo, pedir) {
  const raiz = montar(cuerpo, 'web--logs');
  const estado = {
    entorno: null, periodo: '24h', pestana: 'errores', auto: false, inicio: null,
    inc: { estado: 'activas', origen: 'web_externos', gravedad: '', orden: 'recientes', texto: '', ocultarRuido: true, pagina: 0 },
    act: { modo: 'sesiones', texto: '', dispositivo: '', categoria: '', conError: false, conConversion: false, internos: false, bots: false, pagina: 0 },
    diasEst: 7, sub: 'recogida', borrador: null, linear: null, catalogo: null,
    detalle: null,
  };
  let turno = 0;
  let reloj = null;

  const cabecera = () => {
    const activas = estado.inicio?.activas ?? 0;
    const conPeriodo = estado.pestana === 'actividad' || estado.pestana === 'errores';
    return `<div class="web-filtros">
        <label class="filtro">Entorno <select data-logs="entorno">${opciones(ENTORNOS, estado.entorno)}</select></label>
        ${conPeriodo ? `<label class="filtro">Periodo <select data-logs="periodo">${opciones(PERIODOS.map(([v, t]) => [v, t]), estado.periodo)}</select></label>` : ''}
        <label class="web-check"><input type="checkbox" data-logs="auto"${estado.auto ? ' checked' : ''}> Actualizar solo (30 s)</label>
        <button type="button" class="btn btn--ghost btn--mini" data-procesar>Procesar ahora</button>
        <span class="cliente__nota" data-resultado-procesar></span>
      </div>
      ${htmlEstadoRecogida(estado.inicio?.estado, estado.inicio?.config)}
      ${pestanas([['actividad', 'Actividad'], ['errores', 'Errores e incidencias', activas], ['estadisticas', 'Estadísticas'], ['configuracion', 'Configuración'],
    ...(estado.inicio?.fallos?.length ? [['fallos', 'Fallos del admin', estado.inicio.fallos.length]] : [])], estado.pestana, 'data-pestana-logs')}
      <div class="web-zona" data-zona-logs></div>`;
  };

  const zona = () => raiz.querySelector('[data-zona-logs]');
  const vigente = (yo) => yo === turno && raiz.isConnected;

  async function pintarZona({ silencioso = false } = {}) {
    const yo = ++turno;
    const z = zona();
    if (!z) return;
    if (estado.detalle) { pintarDetalle(); return; }
    if (!silencioso) z.innerHTML = '<p class="cargando">Leyendo su base de datos…</p>';
    try {
      const { desde, hasta } = rangoPeriodo(estado.periodo);
      if (estado.pestana === 'errores') {
        const { incidencias } = await pedir('logs_incidencias', { ...estado.inc, entorno: estado.entorno, conteos: true });
        if (vigente(yo)) z.innerHTML = htmlIncidencias(incidencias, estado.inc);
      } else if (estado.pestana === 'actividad') {
        const accion = estado.act.modo === 'sesiones' ? 'logs_sesiones' : 'logs_eventos';
        const r = await pedir(accion, { ...estado.act, entorno: estado.entorno, desde, hasta, conError: estado.act.conError || null, conConversion: estado.act.conConversion || null });
        if (vigente(yo)) z.innerHTML = htmlActividad(r[estado.act.modo], estado.act);
      } else if (estado.pestana === 'estadisticas') {
        const r = await pedir('logs_estadisticas', { dias: estado.diasEst, entorno: estado.entorno });
        if (vigente(yo)) z.innerHTML = htmlEstadisticas(r, estado.diasEst);
      } else if (estado.pestana === 'fallos') {
        z.innerHTML = `<p class="cliente__nota web-nota-arriba">Tareas internas de su admin que no terminaron bien (las últimas 50).</p>${tabla(['Cuándo', 'Qué', 'Quién', 'Error'],
          estado.inicio.fallos.map((f) => `<tr><td>${fecha(f.created_at)}</td><td><strong>${escapar(f.tipo)}</strong></td><td><small>${escapar(f.usuario || '—')}</small></td><td><small>${escapar(f.ultimo_error || '')}</small></td></tr>`))}`;
      } else if (estado.pestana === 'configuracion') {
        if (estado.sub === 'estado' && !estado.catalogo) estado.catalogo = (await pedir('logs_catalogo')).catalogo;
        if (vigente(yo)) z.innerHTML = htmlConfiguracion();
      }
    } catch (error) {
      if (vigente(yo)) z.innerHTML = aviso(error.message, 'No se ha podido leer.');
    }
  }

  function htmlConfiguracion() {
    const b = estado.borrador;
    const guardada = estado.inicio.config;
    const cambiados = Object.keys(b).filter((k) => JSON.stringify(b[k] ?? null) !== JSON.stringify(guardada[k] ?? null));
    const subs = CONFIG.map(([v, t, campos]) => [v, t + (campos.some(([c]) => cambiados.includes(c)) || (v === 'linear' && cambiados.some((c) => c.startsWith('linear_'))) ? ' •' : '')]);
    const [, , campos] = CONFIG.find(([v]) => v === estado.sub);
    const presentes = campos.filter(([c]) => c in guardada);
    let contenido = '';
    if (estado.sub === 'estado') contenido = htmlEstadoCobertura(estado.inicio.estado, estado.catalogo);
    else contenido = `<div class="web-form">${presentes.map((c) => campoConfig(c, b[c[0]])).join('')}</div>${estado.sub === 'linear' ? htmlLinear(b, estado.linear) : ''}`;
    return `${pestanas(subs, estado.sub, 'data-sub-config')}
      <div class="web-config">${contenido}</div>
      <div class="web-acciones web-acciones--fijas">
        <button type="button" class="btn btn--amber btn--mini" data-guardar-config${cambiados.length ? '' : ' disabled'}>Guardar configuración${cambiados.length ? ` (${cambiados.length})` : ''}</button>
        ${cambiados.length ? '<button type="button" class="btn btn--ghost btn--mini" data-descartar-config>Descartar cambios</button>' : ''}
        <span class="cliente__nota">Se guarda en la base de ${escapar(estado.entorno === guardada.entorno_bd ? 'este cliente' : 'este cliente')} (entorno ${escapar(guardada.entorno_bd)}). Cambiado por última vez ${fecha(guardada.actualizado_en)}.</span>
        <p class="error" data-error-config role="alert" hidden></p>
      </div>`;
  }

  async function pintarDetalle() {
    const yo = ++turno;
    const z = zona();
    z.innerHTML = '<p class="cargando">Leyendo su base de datos…</p>';
    try {
      if (estado.detalle.tipo === 'incidencia') {
        const r = await pedir('logs_incidencia', { id: estado.detalle.id, pagina: estado.detalle.pagina || 0 });
        if (vigente(yo)) z.innerHTML = htmlDetalleIncidencia(r);
      } else {
        const r = await pedir('logs_sesion', { sesionId: estado.detalle.id });
        if (vigente(yo)) z.innerHTML = htmlDetalleSesion(r);
      }
      if (vigente(yo)) raiz.scrollIntoView({ block: 'start', behavior: 'smooth' });
    } catch (error) {
      if (vigente(yo)) z.innerHTML = `<button type="button" class="boton-texto" data-cerrar-detalle>← Volver</button>${aviso(error.message, 'No se ha podido leer.')}`;
    }
  }

  function pintar() {
    if (estado.inicio === null) {
      raiz.innerHTML = vacio('Este cliente no tiene Logs en su admin (falta la migración de logs web: tablas web_*).');
      return;
    }
    raiz.innerHTML = cabecera();
    pintarZona();
  }

  async function cargarInicio({ silencioso = false } = {}) {
    if (!silencioso) raiz.innerHTML = '<p class="cargando">Leyendo su base de datos…</p>';
    try {
      const { logs } = await pedir('logs_inicio', { entorno: estado.entorno });
      if (!raiz.isConnected) return;
      estado.inicio = logs;
      if (logs) {
        estado.entorno = logs.entorno;
        if (!estado.borrador || !silencioso) estado.borrador = { ...logs.config };
      }
      if (silencioso && logs) {
        // Refresco automático: solo la cabecera y la lista, sin perder lo que se está escribiendo.
        const filtros = raiz.querySelector('[data-zona-logs]');
        if (filtros && estado.pestana !== 'configuracion' && !estado.detalle) {
          const contador = raiz.querySelector('[data-pestana-logs="errores"] .web-contador');
          if (contador) contador.textContent = num(logs.activas);
          pintarZona({ silencioso: true });
        }
        return;
      }
      pintar();
    } catch (error) {
      if (raiz.isConnected) raiz.innerHTML = aviso(error.message, 'No se han podido leer los logs.');
    }
  }

  function ponerAuto(activo) {
    estado.auto = activo;
    clearInterval(reloj);
    if (!activo) return;
    reloj = setInterval(() => {
      if (!raiz.isConnected) { clearInterval(reloj); return; }
      if (document.visibilityState === 'visible') cargarInicio({ silencioso: true });
    }, 30_000);
  }

  // Lo que el usuario cambia en la configuración va al borrador; se guarda todo junto.
  function leerCampo(el) {
    const campo = el.dataset.cfg;
    const tipo = el.dataset.tipo;
    if (tipo === 'bool') estado.borrador[campo] = el.checked;
    else if (tipo === 'entero') estado.borrador[campo] = el.value === '' ? null : Math.round(Number(el.value));
    else if (tipo === 'hora') estado.borrador[campo] = el.value === '' ? null : Number(el.value);
    else if (tipo === 'textos') estado.borrador[campo] = el.value.split('\n').map((t) => t.trim()).filter(Boolean);
    else if (tipo === 'entornos' || tipo === 'ids') {
      estado.borrador[campo] = [...raiz.querySelectorAll(`[data-cfg="${campo}"]:checked`)].map((x) => x.value);
      if (tipo === 'ids' && estado.borrador[campo].length > 10) { el.checked = false; estado.borrador[campo] = estado.borrador[campo].slice(0, 10); }
    } else if (tipo === 'id') {
      estado.borrador[campo] = el.value || null;
      if (campo === 'linear_equipo_id') Object.assign(estado.borrador, { linear_proyecto_id: null, linear_estado_reabrir_id: null, linear_etiquetas: [] });
    } else estado.borrador[campo] = el.value;
  }

  let buscar = null;
  raiz.addEventListener('input', (e) => {
    const t = e.target;
    if (t.matches('[data-filtro-inc="texto"], [data-filtro-act="texto"]')) {
      clearTimeout(buscar);
      buscar = setTimeout(() => {
        const grupo = t.dataset.filtroInc ? estado.inc : estado.act;
        grupo.texto = t.value;
        grupo.pagina = 0;
        const pos = t.selectionStart;
        pintarZona({ silencioso: true }).then(() => {
          const nuevo = raiz.querySelector(t.dataset.filtroInc ? '[data-filtro-inc="texto"]' : '[data-filtro-act="texto"]');
          if (nuevo) { nuevo.focus(); nuevo.setSelectionRange(pos, pos); }
        });
      }, 400);
    }
  });

  raiz.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.logs === 'entorno') { estado.entorno = t.value; estado.detalle = null; cargarInicio(); return; }
    if (t.dataset.logs === 'periodo') { estado.periodo = t.value; estado.inc.pagina = 0; estado.act.pagina = 0; pintarZona(); return; }
    if (t.dataset.logs === 'auto') { ponerAuto(t.checked); return; }
    if (t.dataset.filtroInc && t.dataset.filtroInc !== 'texto') {
      estado.inc[t.dataset.filtroInc] = t.type === 'checkbox' ? t.checked : t.value;
      estado.inc.pagina = 0;
      pintarZona();
      return;
    }
    if (t.dataset.filtroAct && t.dataset.filtroAct !== 'texto') {
      estado.act[t.dataset.filtroAct] = t.type === 'checkbox' ? t.checked : t.value;
      estado.act.pagina = 0;
      pintarZona();
      return;
    }
    if (t.matches('[data-dias-est]')) { estado.diasEst = Number(t.value); pintarZona(); return; }
    if (t.dataset.cfg) {
      leerCampo(t);
      // Al cambiar de equipo de Linear cambian sus proyectos, estados y etiquetas: se vuelve a pintar.
      const z = zona();
      const scroll = z.scrollTop;
      z.innerHTML = htmlConfiguracion();
      z.scrollTop = scroll;
    }
  });

  const abrirDetalle = (tipo, id) => { estado.detalle = { tipo, id, pagina: 0 }; pintarDetalle(); };

  raiz.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const fila = e.target.closest('tr[data-incidencia], tr[data-abrir-sesion]');
    if (fila) fila.click();
  });

  raiz.addEventListener('click', async (e) => {
    const t = e.target;
    const tab = t.closest('[data-pestana-logs]');
    if (tab) {
      if (estado.pestana === 'configuracion' && tab.dataset.pestanaLogs !== 'configuracion' && JSON.stringify(estado.borrador) !== JSON.stringify(estado.inicio.config)
        && !confirm('Tienes cambios sin guardar en Configuración. ¿Salir sin guardarlos?')) return;
      if (estado.pestana === 'configuracion') estado.borrador = { ...estado.inicio.config };
      estado.pestana = tab.dataset.pestanaLogs;
      estado.detalle = null;
      raiz.innerHTML = cabecera();
      pintarZona();
      return;
    }
    const sub = t.closest('[data-sub-config]');
    if (sub) { estado.sub = sub.dataset.subConfig; pintarZona(); return; }
    if (t.closest('[data-cerrar-detalle]')) { estado.detalle = null; pintarZona(); return; }
    const inc = t.closest('[data-incidencia]');
    if (inc) { abrirDetalle('incidencia', Number(inc.dataset.incidencia)); return; }
    const ses = t.closest('[data-abrir-sesion]');
    if (ses) { abrirDetalle('sesion', ses.dataset.abrirSesion); return; }
    const pagInc = t.closest('[data-pagina-inc]');
    if (pagInc) { estado.inc.pagina = Number(pagInc.dataset.paginaInc); pintarZona(); return; }
    const pagAct = t.closest('[data-pagina-act]');
    if (pagAct) { estado.act.pagina = Number(pagAct.dataset.paginaAct); pintarZona(); return; }
    const pagOc = t.closest('[data-pagina-oc]');
    if (pagOc) { estado.detalle.pagina = Number(pagOc.dataset.paginaOc); pintarDetalle(); return; }
    const modo = t.closest('[data-modo-act]');
    if (modo) { estado.act.modo = modo.dataset.modoAct; estado.act.pagina = 0; pintarZona(); return; }

    const errorDetalle = raiz.querySelector('[data-error-detalle]');
    const fallo = (err) => { if (errorDetalle) { errorDetalle.textContent = err.message; errorDetalle.hidden = false; } else alert(err.message); };
    const cambioEstado = t.closest('[data-estado-inc]');
    if (cambioEstado) {
      cambioEstado.disabled = true;
      try {
        await pedir('logs_cambiar_incidencia', { id: estado.detalle.id, estado: cambioEstado.dataset.estadoInc });
        pintarDetalle();
      } catch (err) { fallo(err); cambioEstado.disabled = false; }
      return;
    }
    if (t.closest('[data-guardar-nota]')) {
      const boton = t.closest('[data-guardar-nota]');
      boton.disabled = true;
      try {
        await pedir('logs_cambiar_incidencia', { id: estado.detalle.id, nota: raiz.querySelector('[data-nota-inc]').value });
        boton.textContent = 'Nota guardada';
      } catch (err) { fallo(err); }
      boton.disabled = false;
      return;
    }
    if (t.closest('[data-pedir-ticket]')) {
      const boton = t.closest('[data-pedir-ticket]');
      boton.disabled = true;
      try {
        const r = await pedir('logs_pedir_ticket', { id: estado.detalle.id });
        boton.textContent = r.pedido ? 'Pedido: se crea en la próxima pasada (o pulsa «Procesar ahora»)' : r.motivo;
      } catch (err) { fallo(err); boton.disabled = false; }
      return;
    }
    const ctx = t.closest('[data-contexto]');
    if (ctx) {
      const destino = raiz.querySelector('[data-zona-contexto]');
      destino.innerHTML = '<p class="cargando">Leyendo…</p>';
      try {
        const { eventos } = await pedir('logs_contexto', { eventoId: Number(ctx.dataset.contexto) });
        destino.innerHTML = `<h3>Antes y después en la misma sesión</h3><ol class="web-linea">${eventos.map((ev) => lineaEvento(ev).replace('<li class="', `<li class="${String(ev.id) === ctx.dataset.contexto ? 'web-linea__actual ' : ''}`)).join('')}</ol>`;
      } catch (err) { destino.innerHTML = aviso(err.message); }
      return;
    }
    if (t.closest('[data-procesar]')) {
      const boton = t.closest('[data-procesar]');
      const salida = raiz.querySelector('[data-resultado-procesar]');
      boton.disabled = true;
      salida.textContent = 'Procesando…';
      try {
        const { resultado } = await pedir('logs_procesar');
        salida.textContent = resultado?.ocupado ? 'Ya había una pasada en marcha; en un momento estará.' : 'Hecho.';
        await cargarInicio();
      } catch (err) {
        salida.textContent = err.message;
      } finally {
        boton.disabled = false;
      }
      return;
    }
    if (t.closest('[data-resumen-ia]')) {
      const boton = t.closest('[data-resumen-ia]');
      const destino = raiz.querySelector('[data-zona-resumen]');
      boton.disabled = true;
      destino.innerHTML = '<p class="cargando">La IA está leyendo las cifras del periodo…</p>';
      try {
        const { resumen } = await pedir('logs_resumen_ia', { dias: estado.diasEst, entorno: estado.entorno });
        pintarZona({ silencioso: true });
        if (resumen?.cache) boton.title = 'Es el resumen de hace menos de 6 horas.';
      } catch (err) { destino.innerHTML = aviso(err.message); boton.disabled = false; }
      return;
    }
    if (t.closest('[data-probar-linear]')) {
      const boton = t.closest('[data-probar-linear]');
      boton.disabled = true;
      boton.textContent = 'Probando…';
      try {
        estado.linear = (await pedir('logs_probar_linear')).linear;
      } catch (err) {
        estado.linear = { ok: false, mensaje: err.message };
      }
      zona().innerHTML = htmlConfiguracion();
      return;
    }
    if (t.closest('[data-descartar-config]')) { estado.borrador = { ...estado.inicio.config }; zona().innerHTML = htmlConfiguracion(); return; }
    if (t.closest('[data-guardar-config]')) {
      const boton = t.closest('[data-guardar-config]');
      const error = raiz.querySelector('[data-error-config]');
      const guardada = estado.inicio.config;
      const cambios = Object.fromEntries(Object.keys(estado.borrador).filter((k) => JSON.stringify(estado.borrador[k] ?? null) !== JSON.stringify(guardada[k] ?? null)).map((k) => [k, estado.borrador[k]]));
      if (Object.values(cambios).some((v) => v === null || Number.isNaN(v)) && Object.entries(cambios).some(([k, v]) => v === null && !['linear_tanda_hora', 'linear_equipo_id', 'linear_proyecto_id', 'linear_estado_reabrir_id'].includes(k))) {
        error.textContent = 'Hay un número vacío: rellénalo antes de guardar.';
        error.hidden = false;
        return;
      }
      boton.disabled = true;
      try {
        const { config } = await pedir('logs_guardar_config', { cambios });
        estado.inicio.config = config;
        estado.borrador = { ...config };
        zona().innerHTML = htmlConfiguracion();
      } catch (err) {
        error.textContent = err.message;
        error.hidden = false;
        boton.disabled = false;
      }
    }
  });

  cargarInicio();
  return { recargar: () => cargarInicio() };
}

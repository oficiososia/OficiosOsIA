// Vista «APIs»: el gasto del mes en la API de Claude de cada cuenta. Los importes salen de la API de
// uso y coste de Anthropic con la clave de administrador de cada cuenta, que vive solo en Vercel.
import { api, escapar } from './util.js';

const vista = document.querySelector('[data-vista="apis"]');
const lista = vista.querySelector('[data-cuentas-api]');
const avisos = vista.querySelector('[data-avisos-apis]');
const botonRecargar = vista.querySelector('[data-recargar-apis]');

let cargando = false;

// En dólares, que es como cobra Anthropic.
const dinero = (n, decimales = 2) => `${(n ?? 0).toLocaleString('es-ES', { minimumFractionDigits: decimales, maximumFractionDigits: decimales })} $`;
const porLlamada = (n) => (n === null || n === undefined ? '—' : dinero(n, n < 0.01 ? 4 : 3));
const entero = (n) => (n ?? 0).toLocaleString('es-ES', { useGrouping: 'always' });
// Tokens en corto: 1,2 M · 35,4 mil.
const corto = (n) => {
  if (n >= 1e6) return `${(n / 1e6).toLocaleString('es-ES', { maximumFractionDigits: 1 })} M`;
  if (n >= 1e4) return `${(n / 1e3).toLocaleString('es-ES', { maximumFractionDigits: 1 })} mil`;
  return entero(n);
};
const fechaHora = (iso) => (iso ? new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const diaCorto = (fecha) => new Date(`${fecha}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
const ESTADOS = {
  ok: ['estado--hecha', 'Dentro del límite'],
  aviso: ['estado--en-curso', 'Cerca del límite'],
  superado: ['estado--dudas', 'Límite superado'],
};

const cifra = (titulo, valor, extra = '', clase = '') => `<div><dt>${titulo}</dt><dd class="${clase}">${valor}</dd>${extra ? `<p>${extra}</p>` : ''}</div>`;

function grafica(dias) {
  const max = Math.max(...dias.map((d) => d.importe), 0.01);
  return `<div class="gasto-dias">
    <div class="grafica gasto-dias__barras" role="img" aria-label="Gasto por día">${dias.map((d) => `<span style="--alto:${Math.max(2, Math.round((d.importe / max) * 100))}%" title="${escapar(diaCorto(d.fecha))}: ${dinero(d.importe)} · ${entero(d.llamadas)} llamadas"></span>`).join('')}</div>
    <div class="gasto-dias__ejes"><span>${escapar(diaCorto(dias[0]?.fecha || ''))}</span><span>Máx. ${dinero(max)}</span><span>${escapar(diaCorto(dias.at(-1)?.fecha || ''))}</span></div>
  </div>`;
}

function tablaModelos(modelos) {
  if (!modelos.length) return '<p class="tarjeta-cliente__sub">Aún no hay gasto este mes.</p>';
  return `<div class="tabla-scroll"><table class="tabla-cliente tabla-gasto">
    <thead><tr><th>Modelo</th><th>Llamadas</th><th>Entrada</th><th>Caché (lee / escribe)</th><th>Salida</th><th>Coste</th><th>Por llamada</th></tr></thead>
    <tbody>${modelos.map((m) => `<tr><td>${escapar(m.modelo)}</td><td>${entero(m.llamadas)}</td><td>${corto(m.entrada)}</td>
      <td>${corto(m.cacheLectura)} / ${corto(m.cacheEscritura)}</td><td>${corto(m.salida)}</td><td><strong>${dinero(m.importe)}</strong></td><td>${porLlamada(m.porLlamada)}</td></tr>`).join('')}</tbody>
  </table></div>`;
}

function tablaClaves(claves) {
  if (!claves.length) return '<p class="tarjeta-cliente__sub">Ninguna clave ha gastado este mes.</p>';
  return `<div class="tabla-scroll"><table class="tabla-cliente tabla-gasto">
    <thead><tr><th>Clave de API</th><th>Llamadas</th><th>Coste</th><th>Por llamada</th></tr></thead>
    <tbody>${claves.map((k) => `<tr><td>${escapar(k.nombre)}${k.pista ? `<br><small>${escapar(k.pista)}</small>` : ''}${k.activa === false ? ' <span class="estado estado--dudas">Inactiva</span>' : ''}</td>
      <td>${entero(k.llamadas)}</td><td><strong>${dinero(k.importe)}</strong></td><td>${porLlamada(k.porLlamada)}</td></tr>`).join('')}</tbody>
  </table></div>`;
}

function htmlCuenta(c) {
  if (c.error) {
    return `<li><section class="tarjeta-cliente cuenta-api"><div class="tarjeta-cliente__cabeza"><h2>${escapar(c.nombre)}</h2>
      <span class="estado estado--dudas">Sin datos</span></div>
      <p class="tarjeta-cliente__error">${escapar(c.error)}</p></section></li>`;
  }
  const [clase, texto] = c.limite ? ESTADOS[c.estado] : ['estado--pendiente', 'Sin límite'];
  const barraLimite = c.limite
    ? `<div class="gasto-limite" role="img" aria-label="${c.porcentaje}% del límite gastado"><span class="gasto-limite__barra gasto-limite__barra--${escapar(c.estado)}" style="--ancho:${Math.min(100, c.porcentaje)}%"></span></div>`
    : '';
  const t = c.tokens;
  return `<li><section class="tarjeta-cliente cuenta-api" aria-label="${escapar(c.nombre)}">
    <div class="tarjeta-cliente__cabeza"><div><h2>${escapar(c.nombre)}</h2>
      <p class="tarjeta-cliente__sub">Datos de Anthropic hasta ${escapar(fechaHora(c.actualizado) || 'ahora')}</p></div>
      <span class="estado ${clase}">${texto}</span></div>
    <dl class="cuenta-api__cifras">
      ${cifra('Gastado este mes', dinero(c.total), c.limite ? `${c.porcentaje}% de ${dinero(c.limite, 0)}` : 'Sin límite puesto', c.estado === 'superado' ? 'alerta' : 'destaca')}
      ${cifra('Previsión fin de mes', dinero(c.prevision), `Media ${dinero(c.mediaDiaria)} al día`, c.limite && c.prevision > c.limite ? 'alerta' : '')}
      ${cifra('Hoy', dinero(c.hoy), 'Llega con unas horas de retraso')}
      ${cifra('Llamadas', entero(c.llamadas), c.busquedasWeb ? `${entero(c.busquedasWeb)} búsquedas web` : 'Peticiones a la API')}
      ${cifra('Coste por llamada', porLlamada(c.porLlamada), 'Media del mes')}
      ${cifra('Tokens', corto(t.total), `${corto(t.entrada)} entrada · ${corto(t.salida)} salida · ${corto(t.cacheLectura)} caché`)}
    </dl>
    ${barraLimite}
    <h3 class="gasto__titulo">Gasto por día</h3>
    ${grafica(c.dias)}
    <h3 class="gasto__titulo">Por modelo</h3>
    ${tablaModelos(c.modelos)}
    <h3 class="gasto__titulo">Por clave de API</h3>
    ${tablaClaves(c.claves)}
  </section></li>`;
}

export async function cargarApis({ recargar = false } = {}) {
  if (cargando) return;
  cargando = true;
  lista.setAttribute('aria-busy', 'true');
  botonRecargar.disabled = true;
  try {
    const datos = await api(`/api/apis${recargar ? '?recargar=1' : ''}`);
    avisos.innerHTML = (datos.avisos || []).map((a) => `<div class="aviso">${escapar(a)}</div>`).join('');
    lista.innerHTML = datos.cuentas.map(htmlCuenta).join('');
    // Aviso arriba del todo si alguna cuenta pasa o se acerca a su límite.
    const fuera = datos.cuentas.filter((c) => !c.error && c.limite && c.estado !== 'ok');
    if (fuera.length) {
      avisos.insertAdjacentHTML('afterbegin', fuera.map((c) => `<div class="aviso"><strong>${escapar(c.nombre)}:</strong> ${c.estado === 'superado'
        ? `ha gastado ${dinero(c.total)} y pasa su límite de ${dinero(c.limite)}.`
        : `lleva ${dinero(c.total)} (${c.porcentaje}% de ${dinero(c.limite)}) y al ritmo actual acabará el mes en ${dinero(c.prevision)}.`}</div>`).join(''));
    }
  } catch (error) {
    avisos.innerHTML = `<div class="aviso"><strong>No se puede leer el gasto.</strong> ${escapar(error.message)}</div>`;
  } finally {
    cargando = false;
    lista.setAttribute('aria-busy', 'false');
    botonRecargar.disabled = false;
  }
}

export function iniciarApis() {
  botonRecargar.addEventListener('click', () => cargarApis({ recargar: true }));
}

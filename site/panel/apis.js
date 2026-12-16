// Vista «APIs»: el gasto del mes en la API de Claude de cada cuenta. Los importes salen de la API de
// uso y coste de Anthropic con la clave de administrador de cada cuenta, que vive solo en Vercel.
import { api, escapar } from './util.js';

const vista = document.querySelector('[data-vista="apis"]');
const lista = vista.querySelector('[data-cuentas-api]');
const avisos = vista.querySelector('[data-avisos-apis]');
const botonRecargar = vista.querySelector('[data-recargar-apis]');

let cargando = false;

// En dólares, que es como cobra Anthropic.
const dinero = (n) => `${(n ?? 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
const fechaHora = (iso) => (iso ? new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const ESTADOS = {
  ok: ['estado--hecha', 'Dentro del límite'],
  aviso: ['estado--en-curso', 'Cerca del límite'],
  superado: ['estado--dudas', 'Límite superado'],
};

function htmlCuenta(c) {
  if (c.error) {
    return `<li><div class="tarjeta-cliente"><div class="tarjeta-cliente__cabeza"><h2>${escapar(c.nombre)}</h2>
      <span class="estado estado--dudas">Sin datos</span></div>
      <p class="tarjeta-cliente__error">${escapar(c.error)}</p></div></li>`;
  }
  const [clase, texto] = c.limite ? ESTADOS[c.estado] : ['estado--pendiente', 'Sin límite'];
  const max = Math.max(...c.dias.map((d) => d.importe), 0.01);
  const maxModelo = Math.max(...c.modelos.map((m) => m.importe), 0.01);
  const barraLimite = c.limite
    ? `<div class="gasto-limite" role="img" aria-label="${c.porcentaje}% del límite gastado"><span class="gasto-limite__barra gasto-limite__barra--${escapar(c.estado)}" style="--ancho:${Math.min(100, c.porcentaje)}%"></span></div>`
    : '';
  return `<li><div class="tarjeta-cliente">
    <div class="tarjeta-cliente__cabeza"><h2>${escapar(c.nombre)}</h2><span class="estado ${clase}">${texto}</span></div>
    <p class="tarjeta-cliente__sub">Datos de Anthropic hasta ${escapar(fechaHora(c.actualizado) || 'ahora')}</p>
    <dl class="tarjeta-cliente__cifras">
      <div><dt>Este mes</dt><dd class="${c.estado === 'superado' ? 'alerta' : 'destaca'}">${dinero(c.total)}</dd></div>
      <div><dt>Previsión</dt><dd class="${c.limite && c.prevision > c.limite ? 'alerta' : ''}">${dinero(c.prevision)}</dd></div>
      <div><dt>Límite</dt><dd>${c.limite ? dinero(c.limite) : '—'}</dd></div>
    </dl>
    ${barraLimite}
    <h3 class="gasto__titulo">Por día</h3>
    <div class="grafica" role="img" aria-label="Gasto por día">${c.dias.map((d) => `<span style="--alto:${Math.max(2, Math.round((d.importe / max) * 100))}%" title="${escapar(d.fecha)}: ${dinero(d.importe)}"></span>`).join('')}</div>
    <h3 class="gasto__titulo">Por modelo</h3>
    ${c.modelos.length
      ? `<ol class="barras">${c.modelos.map((m) => `<li><span class="barras__nombre" title="${escapar(m.modelo)}">${escapar(m.modelo)}</span>
        <span class="barras__barra" style="--ancho:${Math.round((m.importe / maxModelo) * 100)}%"></span><span class="barras__num">${dinero(m.importe)}</span></li>`).join('')}</ol>`
      : '<p class="tarjeta-cliente__sub">Aún no hay gasto este mes.</p>'}
  </div></li>`;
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

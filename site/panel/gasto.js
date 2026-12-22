// Clientes › Control de gasto de un cliente: lo que antes estaba en su Super Admin («Servicios»,
// sus costes, la IA y el «Gestor Gasto» de los recibos), en cuatro pestañas:
//   · Resumen: lo que cuesta el mes (por servicio, lo metido a mano manda), comparado con el anterior.
//   · Servicios: cada servicio con su plan, su precio y su consumo frente al límite; se editan.
//   · IA: el gasto de la IA por función y por modelo en un rango de días.
//   · Recibos: los recibos a este cliente (pago mensual = cuota + gastos del mes, o licencia).
// Todo se lee y se guarda en la base del cliente a través de /api/clientes (lib/gasto-clientes.js).
// `pedir(accion, extra)` lo pone quien monta la vista: lleva al servidor las credenciales del cliente.
import { enlace, escapar } from './util.js';

const PESTANAS = [['resumen', 'Resumen del mes'], ['servicios', 'Servicios'], ['ia', 'IA'], ['recibos', 'Recibos']];
const ORIGEN = { manual: ['Metido a mano', 'hecha'], estimado: ['Estimado', 'pendiente'], falta: ['Falta meterlo', 'dudas'], gratis: ['Gratis', 'descartada'] };
const FALTA = { sin_precio: 'falta el precio del plan', sin_coste_uso: 'falta el coste de uso del mes' };
const CICLOS = { mensual: 'Mensual', anual: 'Anual', gratuito: 'Gratis', por_uso: 'Por uso' };
const SEMAFORO = { verde: ['Bien', 'activo'], ambar: ['Cerca del límite', 'en-curso'], rojo: ['Al límite', 'dudas'], error: ['Sin lectura', 'dudas'] };

const eur = (n) => (n == null ? '—' : Number(n).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' }));
const usd = (n) => (n == null ? '—' : `${Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 4 })} US$`);
const cifra = (n, max = 2) => (n == null ? '—' : Number(n).toLocaleString('es-ES', { maximumFractionDigits: max }));
const fecha = (iso, hora = true) => (iso ? new Date(iso).toLocaleString('es-ES', hora ? { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const mesActual = () => new Date().toISOString().slice(0, 7);
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const textoMes = (mes) => { const [a, m] = String(mes || '').split('-').map(Number); return MESES[m - 1] ? `${MESES[m - 1]} de ${a}` : ''; };
const dif = (n, pct) => (n == null ? '' : `${n > 0 ? '+' : n < 0 ? '−' : ''}${eur(Math.abs(n))}${pct == null ? '' : ` (${pct > 0 ? '+' : ''}${cifra(pct, 1)} %)`}`);
const vacio = (t) => `<p class="cliente__vacio">${escapar(t)}</p>`;
const marca = (texto, clase) => `<span class="estado estado--${clase}">${escapar(texto)}</span>`;
const precioServicio = (s) => {
  if (s.ciclo === 'gratuito') return 'Gratis';
  if (s.ciclo === 'anual' && s.precio_anual != null) return `${cifra(s.precio_anual)} ${s.moneda} al año`;
  if (s.precio_mensual == null) return s.ciclo === 'por_uso' ? 'Por uso' : 'Sin precio';
  return `${cifra(s.precio_mensual)} ${s.moneda} al mes${s.ciclo === 'por_uso' ? ' + uso' : ''}`;
};

export function montarGasto(anfitrion, pedir, { pestana = 'resumen' } = {}) {
  // Raíz propia: el contenedor de la ficha se reutiliza entre secciones y clientes, y los eventos
  // de un cliente no pueden seguir vivos cuando ya se está mirando otro.
  const contenedor = document.createElement('div');
  anfitrion.replaceChildren(contenedor);
  const estado = { pestana: PESTANAS.some(([p]) => p === pestana) ? pestana : 'resumen', mes: mesActual(), datos: null, ia: null, recibos: null, editando: null, abierta: null };
  let turno = 0;

  contenedor.innerHTML = `<div class="gasto">
    <div class="gasto__barra">
      <div class="gasto__pestanas" role="tablist" aria-label="Control de gasto">${PESTANAS.map(([p, t]) => `<button type="button" role="tab" data-gasto-pestana="${p}">${t}</button>`).join('')}</div>
      <div class="gasto__herramientas" data-gasto-herramientas></div>
    </div>
    <div class="avisos avisos--compactos" data-gasto-avisos></div>
    <div class="gasto__cuerpo" data-gasto-cuerpo aria-live="polite"></div>
  </div>`;
  const cuerpo = contenedor.querySelector('[data-gasto-cuerpo]');
  const herramientas = contenedor.querySelector('[data-gasto-herramientas]');
  const avisos = contenedor.querySelector('[data-gasto-avisos]');
  const avisar = (texto, error = true) => { avisos.innerHTML = texto ? `<div class="aviso">${error ? '<strong>No se ha podido.</strong> ' : ''}${escapar(texto)}</div>` : ''; };

  // ── Carga ──

  async function cargar() {
    const yo = ++turno;
    contenedor.querySelectorAll('[data-gasto-pestana]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.gastoPestana === estado.pestana)));
    pintarHerramientas();
    cuerpo.setAttribute('aria-busy', 'true');
    cuerpo.innerHTML = '<p class="cargando">Leyendo su base de datos…</p>';
    try {
      if (estado.pestana === 'ia') {
        const r = await pedir('gastoIa', { desde: estado.desde, hasta: estado.hasta });
        if (yo !== turno) return;
        estado.ia = r.datos;
      } else if (estado.pestana === 'recibos') {
        const r = await pedir('recibos');
        if (yo !== turno) return;
        estado.recibos = r.datos;
      } else {
        const r = await pedir('gasto', { mes: estado.mes });
        if (yo !== turno) return;
        estado.datos = r.datos;
      }
      pintar();
    } catch (error) {
      if (yo !== turno) return;
      cuerpo.innerHTML = `<div class="aviso"><strong>No se ha podido leer.</strong> ${escapar(error.message)}</div>`;
    } finally {
      if (yo === turno) cuerpo.setAttribute('aria-busy', 'false');
    }
  }

  function pintarHerramientas() {
    if (estado.pestana === 'resumen' || estado.pestana === 'servicios') {
      herramientas.innerHTML = `<label class="filtro">Mes <input type="month" data-gasto-mes value="${escapar(estado.mes)}" max="${mesActual()}"></label>
        <button type="button" class="btn btn--ghost btn--mini" data-gasto-consumo title="Vuelve a leer el consumo de Vercel, Supabase, GitHub, Resend, Stripe, OpenAI…">Actualizar consumo</button>
        ${estado.pestana === 'resumen' ? '<button type="button" class="btn btn--ghost btn--mini" data-gasto-csv>Descargar CSV</button>' : ''}`;
    } else if (estado.pestana === 'ia') {
      herramientas.innerHTML = `<form class="gasto__rango" data-gasto-rango><label class="filtro">Desde <input type="date" name="desde" value="${escapar(estado.ia?.desde || estado.desde || '')}"></label>
        <label class="filtro">Hasta <input type="date" name="hasta" value="${escapar(estado.ia?.hasta || estado.hasta || '')}"></label>
        <button type="submit" class="btn btn--ghost btn--mini">Ver</button></form>`;
    } else {
      herramientas.innerHTML = `<label class="filtro">Mes del pago <input type="month" data-recibo-mes value="${escapar(estado.mesRecibo || mesActual())}"></label>
        <button type="button" class="btn btn--amber btn--mini" data-recibo-nuevo="mensual">＋ Pago mensual</button>
        <button type="button" class="btn btn--ghost btn--mini" data-recibo-nuevo="licencia">＋ Licencia</button>`;
    }
  }

  function pintar() {
    if (estado.pestana === 'resumen') cuerpo.innerHTML = htmlResumen(estado.datos);
    else if (estado.pestana === 'servicios') cuerpo.innerHTML = htmlServicios(estado.datos);
    else if (estado.pestana === 'ia') { cuerpo.innerHTML = htmlIa(estado.ia); pintarHerramientas(); }
    else cuerpo.innerHTML = estado.editando ? htmlEditor(estado.editando) : htmlRecibos(estado.recibos);
  }

  // ── Resumen ──

  function htmlResumen(d) {
    if (!d) return vacio('Este cliente no tiene «Servicios» en su admin (faltan sus tablas de servicios).');
    if (!d.informe) return vacio('Su admin aún no tiene los costes por mes (falta la migración de costes de Servicios).');
    const inf = d.informe;
    const comparacion = inf.totalAnteriorEur == null ? 'Sin datos del mes anterior' : `${eur(inf.totalAnteriorEur)} el mes anterior · ${dif(inf.diferenciaEur, inf.diferenciaPct)}`;
    const ia = d.ia ? `<div><dt>IA este mes</dt><dd>${eur(d.ia.acumuladoEur)}</dd><small>Previsión a fin de mes: ${eur(d.ia.proyeccionEur)}</small></div>` : '';
    const filas = inf.filas.map((f) => {
      const [texto, clase] = ORIGEN[f.origen];
      return `<tr data-proveedor="${escapar(f.proveedor)}">
        <td><strong>${escapar(f.nombre)}</strong>${f.categoria ? `<br><small>${escapar(f.categoria)}</small>` : ''}</td>
        <td>${eur(f.fijoEur)}</td><td>${eur(f.usoEur)}</td><td>${f.manual ? `${cifra(f.manual.importe)} ${escapar(f.manual.moneda)}${f.manual.nota ? `<br><small>${escapar(f.manual.nota)}</small>` : ''}` : '—'}</td>
        <td><strong>${eur(f.totalEur)}</strong></td><td>${eur(f.anteriorEur)}</td>
        <td>${marca(texto, clase)}${f.falta ? `<br><small>${FALTA[f.falta]}</small>` : ''}</td>
        <td><button type="button" class="btn btn--ghost btn--mini" data-coste-editar>${f.manual ? 'Cambiar' : 'Meter coste'}</button></td></tr>`;
    }).join('');
    return `<dl class="gasto__cifras">
        <div><dt>Total de ${escapar(d.textoMes)}${d.enCurso ? ' (en curso)' : ''}</dt><dd>${eur(inf.totalEur)}</dd><small>${escapar(comparacion)}</small></div>
        <div><dt>Metido a mano</dt><dd>${eur(inf.manualEur)}</dd><small>Estimado: ${eur(inf.estimadoEur)}</small></div>
        <div><dt>Faltan por meter</dt><dd class="${inf.faltan ? 'alerta' : ''}">${inf.faltan}</dd><small>Servicios sin precio o sin coste de uso</small></div>
        ${ia}
      </dl>
      <div class="tabla-scroll"><table class="tabla-cliente tabla-gasto">
        <thead><tr><th>Servicio</th><th>Cuota</th><th>Por uso</th><th>A mano</th><th>Total</th><th>Mes anterior</th><th>De dónde sale</th><th></th></tr></thead>
        <tbody>${filas || '<tr><td colspan="8">No hay servicios en uso.</td></tr>'}</tbody>
        <tfoot><tr><th>Total</th><td></td><td></td><td></td><td><strong>${eur(inf.totalEur)}</strong></td><td>${eur(inf.totalAnteriorEur)}</td><td colspan="2"></td></tr></tfoot>
      </table></div>
      <form class="gasto__cambio" data-gasto-cambio>
        <label class="filtro">Euros por 1 US$ <input name="eurPorUsd" inputmode="decimal" value="${escapar(String(d.cambio.eurPorUsd).replace('.', ','))}" required></label>
        <button type="submit" class="btn btn--ghost btn--mini">Guardar cambio</button>
        <small>${d.cambio.bce?.eurPorUsd ? `BCE del ${escapar(d.cambio.bce.fecha)}: ${cifra(d.cambio.bce.eurPorUsd, 4)} €` : 'Los precios en dólares se pasan a euros con este cambio.'}</small>
      </form>
      <p class="cliente__nota">Lo metido a mano (la factura del mes) manda; si no, se estima con la cuota del plan y el consumo leído. Última lectura del consumo: ${fecha(d.ultimaLectura)}.</p>`;
  }

  function abrirCoste(fila) {
    const f = estado.datos.informe.filas.find((x) => x.proveedor === fila.dataset.proveedor);
    if (!f || fila.nextElementSibling?.matches('[data-coste-form]')) return;
    const m = f.manual || {};
    fila.insertAdjacentHTML('afterend', `<tr data-coste-form><td colspan="8"><form class="gasto__coste" data-form-coste data-proveedor="${escapar(f.proveedor)}">
      <label class="filtro">Importe de ${escapar(f.nombre)} en ${escapar(estado.datos.textoMes)} <input name="importe" inputmode="decimal" value="${m.importe != null ? escapar(String(m.importe).replace('.', ',')) : ''}" placeholder="0,00" required></label>
      <label class="filtro">Moneda <select name="moneda">${['EUR', 'USD', 'GBP'].map((x) => `<option${x === (m.moneda || 'EUR') ? ' selected' : ''}>${x}</option>`).join('')}</select></label>
      <label class="filtro gasto__nota">Nota (opcional) <input name="nota" maxlength="300" value="${escapar(m.nota || '')}" placeholder="Factura n.º…"></label>
      <button type="submit" class="btn btn--amber btn--mini">Guardar</button>
      ${f.manual ? '<button type="button" class="btn btn--ghost btn--mini" data-coste-quitar>Quitar (volver a la estimación)</button>' : ''}
      <button type="button" class="btn btn--ghost btn--mini" data-coste-cancelar>Cancelar</button>
    </form></td></tr>`);
    fila.nextElementSibling.querySelector('input[name="importe"]').focus();
  }

  async function guardarCoste(form, quitar = false) {
    const valores = Object.fromEntries(new FormData(form));
    form.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    try {
      await pedir('gastoCosteMes', { proveedor: form.dataset.proveedor, mes: estado.mes, importe: quitar ? null : valores.importe, moneda: valores.moneda, nota: valores.nota });
      avisar('');
      await cargar();
    } catch (error) {
      avisar(error.message);
      form.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    }
  }

  function descargarCsv() {
    const d = estado.datos;
    if (!d?.informe) return;
    const n = (v) => (v == null ? '' : String(v).replace('.', ','));
    const filas = [['Servicio', 'Cuota (€)', 'Por uso (€)', 'A mano (€)', 'Total (€)', 'Mes anterior (€)', 'Origen', 'Nota'],
      ...d.informe.filas.map((f) => [f.nombre, n(f.fijoEur), n(f.usoEur), n(f.manualEur), n(f.totalEur), n(f.anteriorEur), ORIGEN[f.origen][0], f.manual?.nota || '']),
      ['Total', '', '', '', n(d.informe.totalEur), n(d.informe.totalAnteriorEur), '', '']];
    const csv = filas.map((f) => f.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' }));
    a.download = `gasto-${d.mes}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  // ── Servicios ──

  function htmlMetricas(l) {
    if (!l) return '<small>Sin lectura automática: se mira en su panel.</small>';
    if (l.error) return `<br><small class="alerta">${l.error === 'falta_secreto' ? `Falta la clave ${escapar(l.secreto || '')} en su Supabase` : l.error === 'credencial_rechazada' ? 'El proveedor rechaza su clave' : 'No se pudo leer'}</small>`;
    if (!l.metricas.length) return '<br><small>Leído, sin cifras con límite.</small>';
    return `<ul class="gasto__metricas">${l.metricas.map((m) => `<li><span>${escapar(m.etiqueta)}</span>
      ${m.porcentaje != null ? `<span class="gasto__medidor gasto__medidor--${m.porcentaje > 90 ? 'rojo' : m.porcentaje >= 70 ? 'ambar' : 'verde'}" style="--ancho:${Math.min(100, m.porcentaje)}%" role="img" aria-label="${cifra(m.porcentaje, 1)} % del límite"></span>` : ''}
      <small>${cifra(m.valor)} ${escapar(m.unidad)}${m.limite != null ? ` de ${cifra(m.limite)} ${escapar(m.unidadLimite)}` : ''}${m.porcentaje != null ? ` · ${cifra(m.porcentaje, 1)} %` : ''}</small></li>`).join('')}</ul>`;
  }

  function htmlServicios(d) {
    if (!d) return vacio('Este cliente no tiene «Servicios» en su admin.');
    const enUso = d.servicios.filter((s) => s.activo);
    const quitados = d.servicios.filter((s) => !s.activo);
    const fila = (s) => {
      const [texto, clase] = SEMAFORO[s.estado] || ['—', 'pausado'];
      const panel = enlace(s.panel_url);
      return `<tr data-proveedor="${escapar(s.proveedor)}">
        <td><strong>${escapar(s.nombre)}</strong><br><small>${escapar(s.categoriaTexto)}${s.cuenta ? ` · ${escapar(s.cuenta)}` : ''}</small>${panel ? `<br><a href="${panel}" target="_blank" rel="noopener">Su panel</a>` : ''}</td>
        <td>${escapar(s.plan || '—')}${s.por_confirmar ? '<br><small class="alerta">Por confirmar</small>' : ''}</td>
        <td>${escapar(precioServicio(s))}<br><small>${escapar(CICLOS[s.ciclo] || s.ciclo)}${s.renovacion ? ` · renueva ${fecha(s.renovacion, false)}` : ''}</small></td>
        <td>${s.estado ? marca(texto, clase) : ''}${htmlMetricas(s.lectura)}</td>
        <td><small>${fecha(s.lectura?.tomadoEn)}</small></td>
        <td><button type="button" class="btn btn--ghost btn--mini" data-servicio-editar>Editar</button>
          <button type="button" class="btn btn--ghost btn--mini" data-servicio-consumo title="Leer ahora solo este servicio">Leer</button></td></tr>`;
    };
    const urgentes = enUso.filter((s) => s.estado === 'rojo' || s.estado === 'error').length;
    return `${urgentes ? `<div class="aviso"><strong>${urgentes} ${urgentes === 1 ? 'servicio necesita' : 'servicios necesitan'} atención.</strong> Al límite o sin lectura.</div>` : ''}
      <div class="tabla-scroll"><table class="tabla-cliente tabla-servicios">
      <thead><tr><th>Servicio</th><th>Plan</th><th>Precio</th><th>Consumo</th><th>Leído</th><th></th></tr></thead>
      <tbody>${enUso.map(fila).join('') || '<tr><td colspan="6">No hay servicios en uso.</td></tr>'}</tbody></table></div>
      ${quitados.length ? `<details class="gasto__quitados"><summary>${quitados.length} sin usar (no suman al coste)</summary><table class="tabla-cliente"><tbody>${quitados.map(fila).join('')}</tbody></table></details>` : ''}`;
  }

  function editarServicio(proveedor) {
    const s = estado.datos.servicios.find((x) => x.proveedor === proveedor);
    if (!s) return;
    const dialogo = document.createElement('dialog');
    dialogo.className = 'dialogo';
    dialogo.innerHTML = `<form method="dialog" data-form-servicio>
      <div class="dialogo__cabecera"><h2>${escapar(s.nombre)}</h2><button type="button" class="dialogo__cerrar" data-cerrar aria-label="Cerrar">×</button></div>
      <div class="dialogo__cuerpo">
        <div class="campo-fila"><label class="campo">Plan<input name="plan" maxlength="80" value="${escapar(s.plan || '')}"></label>
          <label class="campo">Ciclo<select name="ciclo">${Object.entries(CICLOS).map(([v, t]) => `<option value="${v}"${v === s.ciclo ? ' selected' : ''}>${t}</option>`).join('')}</select></label></div>
        <div class="campo-fila"><label class="campo">Precio al mes<input name="precio_mensual" inputmode="decimal" value="${s.precio_mensual ?? ''}"></label>
          <label class="campo">Precio al año (si se paga anual)<input name="precio_anual" inputmode="decimal" value="${s.precio_anual ?? ''}"></label></div>
        <div class="campo-fila"><label class="campo">Moneda<select name="moneda">${['EUR', 'USD', 'GBP'].map((m) => `<option${m === s.moneda ? ' selected' : ''}>${m}</option>`).join('')}</select></label>
          <label class="campo">Renovación<input name="renovacion" type="date" value="${escapar(s.renovacion || '')}"></label></div>
        <label class="campo">Notas<textarea name="notas" maxlength="2000" style="min-height:80px">${escapar(s.notas || '')}</textarea></label>
        <label class="gasto__casilla"><input type="checkbox" name="activo"${s.activo ? ' checked' : ''}> Lo usamos (si no, ni se lee ni suma al coste)</label>
        <label class="gasto__casilla"><input type="checkbox" name="por_confirmar"${s.por_confirmar ? ' checked' : ''}> Plan y precio por confirmar</label>
        <p class="error" data-error role="alert" hidden></p>
      </div>
      <div class="dialogo__pie"><button type="button" class="btn btn--ghost" data-cerrar>Cancelar</button><button type="submit" class="btn btn--amber">Guardar</button></div>
    </form>`;
    document.body.append(dialogo);
    const form = dialogo.querySelector('form');
    const cerrar = () => { dialogo.close(); dialogo.remove(); };
    dialogo.querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', cerrar));
    dialogo.addEventListener('cancel', () => dialogo.remove());
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(form));
      const error = form.querySelector('[data-error]');
      const boton = form.querySelector('[type="submit"]');
      boton.disabled = true;
      try {
        await pedir('gastoServicio', {
          proveedor,
          cambios: {
            plan: v.plan, ciclo: v.ciclo, precio_mensual: v.precio_mensual, precio_anual: v.precio_anual, moneda: v.moneda,
            renovacion: v.renovacion, notas: v.notas, activo: Boolean(v.activo), por_confirmar: Boolean(v.por_confirmar),
          },
        });
        cerrar();
        cargar();
      } catch (err) {
        error.textContent = err.message;
        error.hidden = false;
        boton.disabled = false;
      }
    });
    dialogo.showModal();
  }

  async function actualizarConsumo(boton, proveedor) {
    boton.disabled = true;
    const texto = boton.textContent;
    boton.textContent = 'Leyendo…';
    try {
      await pedir('gastoConsumo', proveedor ? { proveedor } : {});
      avisar('');
      await cargar();
    } catch (error) {
      avisar(error.message);
      boton.disabled = false;
      boton.textContent = texto;
    }
  }

  // ── IA ──

  function htmlIa(d) {
    if (!d) return vacio('Este cliente no apunta el gasto de su IA (no tiene las tablas de costes de IA).');
    const avisosIa = [
      d.sinRegistro.length ? `<div class="aviso"><strong>${d.sinRegistro.length} ${d.sinRegistro.length === 1 ? 'función de IA no apunta' : 'funciones de IA no apuntan'} su gasto desde hace una semana o más:</strong> ${d.sinRegistro.map((f) => escapar(f.funcion)).join(', ')}.</div>` : '',
      d.modelosSinTarifa.length ? `<div class="aviso"><strong>Modelos sin tarifa</strong> (su coste sale a 0): ${d.modelosSinTarifa.map(escapar).join(', ')}.</div>` : '',
    ].join('');
    const funciones = d.porFuncion.filter((f) => f.llamadas || f.costeUsd);
    return `${avisosIa}<dl class="gasto__cifras">
        <div><dt>Gasto de IA del ${fecha(d.desde, false)} al ${fecha(d.hasta, false)}</dt><dd>${eur(d.totalEur)}</dd><small>${usd(d.totalUsd)} · 1 US$ = ${cifra(d.eurPorUsd, 4)} €</small></div>
      </dl>
      <h3 class="gasto__titulo">Por función</h3>
      ${funciones.length ? `<div class="tabla-scroll"><table class="tabla-cliente tabla-gasto"><thead><tr><th>Función</th><th>Llamadas</th><th>Errores</th><th>Coste</th><th>%</th></tr></thead>
        <tbody>${funciones.map((f) => `<tr><td><strong>${escapar(f.funcion)}</strong>${f.descripcion ? `<br><small>${escapar(f.descripcion)}</small>` : ''}</td>
          <td>${cifra(f.llamadas, 0)}</td><td>${f.errores ? `<span class="alerta">${cifra(f.errores, 0)}</span>` : '0'}</td><td>${eur(f.costeEur)}<br><small>${usd(f.costeUsd)}</small></td><td>${cifra(f.pct, 1)}</td></tr>`).join('')}</tbody></table></div>` : vacio('Sin uso de IA en esas fechas.')}
      <h3 class="gasto__titulo">Por modelo</h3>
      ${d.porModelo.length ? `<div class="tabla-scroll"><table class="tabla-cliente tabla-gasto"><thead><tr><th>Modelo</th><th>Llamadas</th><th>Tokens entrada</th><th>Tokens salida</th><th>Coste</th><th>%</th></tr></thead>
        <tbody>${d.porModelo.map((m) => `<tr><td><strong>${escapar(m.modelo)}</strong>${m.tarifado ? '' : ' <small class="alerta">sin tarifa</small>'}</td><td>${cifra(m.llamadas, 0)}</td>
          <td>${cifra(m.tokensEntrada, 0)}</td><td>${cifra(m.tokensSalida, 0)}</td><td>${eur(m.costeEur)}<br><small>${usd(m.costeUsd)}</small></td><td>${cifra(m.pct, 1)}</td></tr>`).join('')}</tbody></table></div>` : vacio('Sin uso de IA en esas fechas.')}`;
  }

  // ── Recibos ──

  const totales = (doc) => {
    const g = Number(doc.descuentoGlobal) || 0;
    const r = (n) => Math.round(n * 100) / 100;
    let subtotal = 0; let total = 0;
    for (const l of doc.lineas) {
      const bruto = r((Number(l.cantidad) || 0) * (Number(l.precio) || 0));
      const antes = r(bruto - r((bruto * (Number(l.descuento) || 0)) / 100));
      subtotal = r(subtotal + bruto);
      total = r(total + r(antes - r((antes * g) / 100)));
    }
    return { subtotal, descuentos: r(subtotal - total), total };
  };

  function htmlRecibos(d) {
    if (!d) return vacio('Este cliente no tiene recibos en su admin (faltan sus tablas de facturación).');
    const lista = (filas, vacioTexto) => (filas.length ? `<div class="tabla-scroll"><table class="tabla-cliente tabla-gasto"><thead><tr><th>Número</th><th>Recibo</th><th>Fecha</th><th>Total</th><th></th></tr></thead>
      <tbody>${filas.map((r) => `<tr data-recibo="${escapar(r.id)}" data-estado="${r.estado}"><td><strong>${escapar(r.numero)}</strong></td><td>${escapar(r.titulo)}<br><small>${escapar(r.cliente)}</small></td>
        <td>${escapar(r.fecha || '—')}</td><td><strong>${eur(r.total)}</strong></td>
        <td><button type="button" class="btn btn--ghost btn--mini" data-recibo-abrir>${r.estado === 'borrador' ? 'Seguir' : 'Abrir'}</button>
          <button type="button" class="btn btn--ghost btn--mini" data-recibo-ver>Imprimir</button>
          <button type="button" class="btn btn--ghost btn--mini" data-recibo-borrar>Borrar</button></td></tr>`).join('')}</tbody></table></div>` : vacio(vacioTexto));
    return `<h3 class="gasto__titulo">Borradores</h3>${lista(d.borradores, 'No hay borradores.')}
      <h3 class="gasto__titulo">Emitidos</h3>${lista(d.emitidos, 'Aún no hay recibos emitidos.')}
      <p class="cliente__nota">Son recibos, sin datos fiscales ni IVA. El pago mensual lleva la cuota fija (${eur(d.plantilla.cuotaMensual)}) y los gastos del mes de «Resumen del mes»; cada línea se puede cambiar o descontar.</p>`;
  }

  const htmlTotales = (t) => `<div><dt>Subtotal</dt><dd>${eur(t.subtotal)}</dd></div><div><dt>Descuentos</dt><dd>${t.descuentos ? `−${eur(t.descuentos)}` : eur(0)}</dd></div><div><dt>Total</dt><dd><strong>${eur(t.total)}</strong></dd></div>`;

  // Al cambiar una cifra se recalculan el importe de cada línea y los totales sin volver a pintar el
  // formulario (así no se pierde el foco ni el clic del botón que provocó el cambio).
  function refrescarTotales() {
    const d = leerEditor();
    if (!d) return;
    cuerpo.querySelectorAll('[data-linea]').forEach((tr) => {
      const l = d.lineas[Number(tr.dataset.linea)];
      const bruto = (Number(l.cantidad) || 0) * (Number(l.precio) || 0);
      tr.querySelector('[data-linea-importe]').textContent = eur(Math.round((bruto - (bruto * (Number(l.descuento) || 0)) / 100) * 100) / 100);
    });
    cuerpo.querySelector('[data-recibo-totales]').innerHTML = htmlTotales(totales(d));
  }

  function htmlEditor(e) {
    const d = e.documento;
    const t = totales(d);
    const faltan = (e.gastos || []).filter((g) => g.origen === 'falta');
    return `<form class="recibo" data-form-recibo>
      <div class="recibo__cabeza"><h3>${e.facturaId ? 'Editar recibo emitido' : e.borradorId ? 'Borrador' : 'Recibo nuevo'} · ${d.tipo === 'mensual' ? `Pago mensual de ${escapar(textoMes(d.mes))}` : 'Licencia global'}</h3>
        <button type="button" class="boton-texto" data-recibo-cerrar>← Volver a los recibos</button></div>
      ${faltan.length ? `<div class="aviso"><strong>Faltan por meter</strong> los costes de ${faltan.map((g) => escapar(g.nombre)).join(', ')}: no salen en el recibo hasta que se metan en «Resumen del mes».</div>` : ''}
      <div class="recibo__datos">
        <label class="campo">Número<input name="numero" required maxlength="60" value="${escapar(d.numero)}"></label>
        <label class="campo">Fecha<input name="fecha" type="date" required value="${escapar(d.fecha)}"></label>
        <label class="campo">Cliente<input name="cliente" required maxlength="120" value="${escapar(d.cliente?.nombre || '')}"></label>
        <label class="campo">Emisor<input name="emisor" maxlength="120" value="${escapar(d.emisor?.nombre || 'OficiosOsIA')}"></label>
      </div>
      <div class="tabla-scroll"><table class="tabla-cliente recibo__lineas"><thead><tr><th>Concepto</th><th>Cant.</th><th>Precio (€)</th><th>Dto. %</th><th>Importe</th><th></th></tr></thead>
        <tbody>${d.lineas.map((l, i) => {
          const bruto = (Number(l.cantidad) || 0) * (Number(l.precio) || 0);
          return `<tr data-linea="${i}"><td><input name="concepto" maxlength="300" required value="${escapar(l.concepto)}" aria-label="Concepto"></td>
            <td><input name="cantidad" inputmode="decimal" value="${escapar(String(l.cantidad))}" aria-label="Cantidad"></td>
            <td><input name="precio" inputmode="decimal" value="${escapar(String(l.precio).replace('.', ','))}" aria-label="Precio"></td>
            <td><input name="descuento" inputmode="decimal" value="${escapar(String(l.descuento || 0))}" aria-label="Descuento"></td>
            <td data-linea-importe>${eur(Math.round((bruto - (bruto * (Number(l.descuento) || 0)) / 100) * 100) / 100)}</td>
            <td><button type="button" class="btn btn--ghost btn--mini" data-linea-quitar aria-label="Quitar este concepto">×</button></td></tr>`;
        }).join('')}</tbody></table></div>
      <div class="recibo__acciones-lineas"><button type="button" class="btn btn--ghost btn--mini" data-linea-anadir>＋ Concepto</button>
        <label class="filtro">Descuento a todo (%) <input name="descuentoGlobal" inputmode="decimal" value="${escapar(String(d.descuentoGlobal || 0))}"></label></div>
      <dl class="recibo__totales" data-recibo-totales>${htmlTotales(t)}</dl>
      <div class="campo-fila"><label class="campo">Forma de pago<input name="pago" maxlength="500" value="${escapar(d.pago || '')}"></label>
        <label class="campo">Notas<input name="notas" maxlength="2000" value="${escapar(d.notas || '')}"></label></div>
      <div class="recibo__pie">
        <button type="button" class="btn btn--ghost btn--mini" data-recibo-imprimir>Vista para imprimir / PDF</button>
        <button type="button" class="btn btn--ghost btn--mini" data-recibo-guardar>Guardar borrador</button>
        <button type="submit" class="btn btn--amber btn--mini">${e.facturaId ? 'Guardar recibo emitido' : 'Emitir recibo'}</button>
      </div>
    </form>`;
  }

  // Pasa lo escrito en el formulario al documento que se está editando.
  function leerEditor() {
    const form = cuerpo.querySelector('[data-form-recibo]');
    if (!form || !estado.editando) return null;
    const d = estado.editando.documento;
    const decimal = (v) => Number(String(v ?? '').replace(',', '.'));
    d.numero = form.elements.numero.value.trim();
    d.fecha = form.elements.fecha.value;
    d.cliente = { ...d.cliente, nombre: form.elements.cliente.value.trim() };
    d.emisor = { ...d.emisor, nombre: form.elements.emisor.value.trim() || 'OficiosOsIA' };
    d.pago = form.elements.pago.value;
    d.notas = form.elements.notas.value;
    d.descuentoGlobal = decimal(form.elements.descuentoGlobal.value) || 0;
    form.querySelectorAll('[data-linea]').forEach((tr) => {
      const l = d.lineas[Number(tr.dataset.linea)];
      const campo = (n) => tr.querySelector(`[name="${n}"]`).value;
      l.concepto = campo('concepto');
      l.cantidad = decimal(campo('cantidad'));
      l.precio = decimal(campo('precio'));
      l.descuento = decimal(campo('descuento')) || 0;
    });
    return d;
  }

  async function nuevoRecibo(tipo) {
    avisar('');
    cuerpo.innerHTML = '<p class="cargando">Preparando el recibo con los gastos del mes…</p>';
    try {
      const mes = contenedor.querySelector('[data-recibo-mes]')?.value || mesActual();
      estado.mesRecibo = mes;
      const r = await pedir('reciboNuevo', { tipo, mes });
      estado.editando = { documento: r.documento, gastos: r.gastos, borradorId: null, version: null, facturaId: null };
      pintar();
    } catch (error) {
      avisar(error.message);
      pintar();
    }
  }

  function abrirRecibo(tr) {
    const lista = tr.dataset.estado === 'borrador' ? estado.recibos.borradores : estado.recibos.emitidos;
    const r = lista.find((x) => x.id === tr.dataset.recibo);
    if (!r) return;
    const documento = JSON.parse(JSON.stringify(r.documento));
    estado.editando = r.estado === 'borrador'
      ? { documento, gastos: [], borradorId: r.id, version: r.actualizadoEn, facturaId: r.facturaId }
      : { documento, gastos: [], borradorId: null, version: null, facturaId: r.id, versionFactura: r.actualizadoEn };
    pintar();
  }

  async function guardarEditor(emitir) {
    const d = leerEditor();
    if (!d) return;
    if (emitir && !estado.editando.facturaId && !confirm(`¿Emitir el recibo ${d.numero} por ${eur(totales(d).total)}? Pasará a la lista de emitidos.`)) return;
    cuerpo.querySelectorAll('[data-form-recibo] button').forEach((b) => { b.disabled = true; });
    try {
      const e = estado.editando;
      const r = await pedir('reciboGuardar', { documento: d, emitir, borradorId: e.borradorId, version: e.version, facturaId: e.facturaId, versionFactura: e.versionFactura });
      avisar('');
      if (emitir) {
        estado.editando = null;
        await cargar();
        avisos.innerHTML = `<div class="aviso">Recibo <strong>${escapar(r.recibo.numero)}</strong> guardado como emitido.</div>`;
      } else {
        Object.assign(e, { borradorId: r.recibo.id, version: r.recibo.actualizadoEn });
        avisos.innerHTML = `<div class="aviso">Borrador <strong>${escapar(r.recibo.numero)}</strong> guardado.</div>`;
        pintar();
      }
    } catch (error) {
      avisar(error.message);
      cuerpo.querySelectorAll('[data-form-recibo] button').forEach((b) => { b.disabled = false; });
    }
  }

  async function borrarRecibo(tr) {
    const emitido = tr.dataset.estado === 'emitida';
    if (!confirm(emitido ? '¿Borrar este recibo emitido? No se puede deshacer.' : '¿Borrar este borrador?')) return;
    try {
      await pedir('reciboBorrar', { id: tr.dataset.recibo, estado: tr.dataset.estado });
      avisar('');
      cargar();
    } catch (error) {
      avisar(error.message);
    }
  }

  // Vista para imprimir o guardar en PDF desde el navegador (Imprimir → Guardar como PDF).
  function imprimir(doc) {
    const t = totales(doc);
    const titulo = doc.tipo === 'mensual' ? `Pago mensual · ${doc.mes || ''}` : 'Licencia global';
    const ventana = window.open('', '_blank');
    if (!ventana) { avisar('El navegador ha bloqueado la ventana para imprimir.'); return; }
    ventana.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Recibo ${escapar(doc.numero)}</title>
      <style>body{font:14px/1.5 system-ui,sans-serif;color:#18191b;max-width:720px;margin:40px auto;padding:0 24px}h1{font-size:28px;margin:0}table{width:100%;border-collapse:collapse;margin:24px 0}th,td{text-align:left;padding:8px;border-bottom:1px solid #ddd}td:not(:first-child),th:not(:first-child){text-align:right}.tot{text-align:right;font-size:16px}.tot strong{font-size:22px}.meta{display:flex;justify-content:space-between;gap:24px;margin:24px 0}small{color:#666}</style></head>
      <body><h1>Recibo ${escapar(doc.numero)}</h1><p>${escapar(titulo)}</p>
      <div class="meta"><div><small>De</small><br><strong>${escapar(doc.emisor?.nombre || 'OficiosOsIA')}</strong></div><div><small>Para</small><br><strong>${escapar(doc.cliente?.nombre || '')}</strong></div><div><small>Fecha</small><br><strong>${escapar(doc.fecha)}</strong></div></div>
      <table><thead><tr><th>Concepto</th><th>Cant.</th><th>Precio</th><th>Dto.</th><th>Importe</th></tr></thead><tbody>
      ${doc.lineas.map((l) => { const b = (Number(l.cantidad) || 0) * (Number(l.precio) || 0); return `<tr><td>${escapar(l.concepto)}</td><td>${cifra(l.cantidad)}</td><td>${eur(l.precio)}</td><td>${l.descuento ? `${cifra(l.descuento)} %` : ''}</td><td>${eur(Math.round((b - (b * (Number(l.descuento) || 0)) / 100) * 100) / 100)}</td></tr>`; }).join('')}
      </tbody></table>
      <p class="tot">Subtotal ${eur(t.subtotal)}${t.descuentos ? ` · Descuentos −${eur(t.descuentos)}` : ''}<br><strong>Total ${eur(t.total)}</strong></p>
      ${doc.pago ? `<p><small>Forma de pago</small><br>${escapar(doc.pago)}</p>` : ''}${doc.notas ? `<p><small>Notas</small><br>${escapar(doc.notas)}</p>` : ''}
      <script>window.onload=()=>window.print()<\/script></body></html>`);
    ventana.document.close();
  }

  // ── Eventos ──

  contenedor.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.gastoPestana) {
      estado.pestana = b.dataset.gastoPestana;
      estado.editando = null;
      avisar('');
      cargar();
    } else if (b.matches('[data-gasto-consumo]')) actualizarConsumo(b);
    else if (b.matches('[data-servicio-consumo]')) actualizarConsumo(b, b.closest('[data-proveedor]').dataset.proveedor);
    else if (b.matches('[data-gasto-csv]')) descargarCsv();
    else if (b.matches('[data-coste-editar]')) abrirCoste(b.closest('tr'));
    else if (b.matches('[data-coste-cancelar]')) b.closest('tr').remove();
    else if (b.matches('[data-coste-quitar]')) guardarCoste(b.closest('form'), true);
    else if (b.matches('[data-servicio-editar]')) editarServicio(b.closest('[data-proveedor]').dataset.proveedor);
    else if (b.dataset.reciboNuevo) nuevoRecibo(b.dataset.reciboNuevo);
    else if (b.matches('[data-recibo-abrir]')) abrirRecibo(b.closest('tr'));
    else if (b.matches('[data-recibo-borrar]')) borrarRecibo(b.closest('tr'));
    else if (b.matches('[data-recibo-ver]')) {
      const tr = b.closest('tr');
      const r = [...estado.recibos.borradores, ...estado.recibos.emitidos].find((x) => x.id === tr.dataset.recibo);
      if (r) imprimir(r.documento);
    } else if (b.matches('[data-recibo-cerrar]')) { estado.editando = null; avisar(''); cargar(); }
    else if (b.matches('[data-recibo-imprimir]')) imprimir(leerEditor());
    else if (b.matches('[data-recibo-guardar]')) guardarEditor(false);
    else if (b.matches('[data-linea-anadir]')) {
      const d = leerEditor();
      const i = d.lineas.findIndex((l) => l.proveedor);
      const nueva = { id: crypto.randomUUID(), categoria: 'Otros', concepto: '', periodicidad: 'Puntual', cantidad: 1, precio: 0, descuento: 0, iva: 0 };
      if (i < 0) d.lineas.push(nueva); else d.lineas.splice(i, 0, nueva);
      pintar();
    } else if (b.matches('[data-linea-quitar]')) {
      const d = leerEditor();
      if (d.lineas.length > 1) d.lineas.splice(Number(b.closest('[data-linea]').dataset.linea), 1);
      pintar();
    }
  });

  contenedor.addEventListener('change', (ev) => {
    if (ev.target.matches('[data-gasto-mes]') && ev.target.value) { estado.mes = ev.target.value; cargar(); }
    // Al cambiar una cifra del recibo se vuelven a calcular el importe de la línea y los totales.
    if (ev.target.closest('[data-form-recibo]') && ['cantidad', 'precio', 'descuento', 'descuentoGlobal'].includes(ev.target.name)) refrescarTotales();
  });

  contenedor.addEventListener('submit', (ev) => {
    const form = ev.target;
    if (form.matches('[data-form-coste]')) { ev.preventDefault(); guardarCoste(form); }
    else if (form.matches('[data-gasto-rango]')) { ev.preventDefault(); estado.desde = form.elements.desde.value; estado.hasta = form.elements.hasta.value; cargar(); }
    else if (form.matches('[data-form-recibo]')) { ev.preventDefault(); guardarEditor(true); }
    else if (form.matches('[data-gasto-cambio]')) {
      ev.preventDefault();
      pedir('gastoCambio', { eurPorUsd: form.elements.eurPorUsd.value }).then(() => { avisar(''); cargar(); }).catch((e) => avisar(e.message));
    }
  });

  cargar();
  return { recargar: cargar };
}

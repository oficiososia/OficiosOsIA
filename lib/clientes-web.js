// Clientes › Tráfico web y Clientes › Logs: lo mismo que tenían el Super Admin de Casa Tomás y el de
// Cristalería BV (Tráfico web, y Logs con sus incidencias y su configuración), hecho desde el panel
// de OficiosOsIA. Todo se lee y se escribe en la base del cliente con su clave secreta (`db`, de
// abrirCliente): las mismas tablas web_* y trafico_web_* y las mismas RPC que usaban sus pantallas.
// Las acciones con efecto fuera (procesar los logs, probar Linear, resumen con IA) van a sus Edge
// Functions con la clave service_role, que ellas aceptan como «el panel de OficiosOsIA».
import { ErrorPeticion } from './http.js';
import { ErrorCliente } from './clientes.js';

// ── Utilidades ──

const ZONA = 'Europe/Madrid';
const DIA = 86_400_000;
// Fecha AAAA-MM-DD en la hora de Madrid (los clientes son de aquí; las RPC trabajan con días cerrados).
export const hoyMadrid = (ahora = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: ZONA }).format(ahora);
const sumarDias = (fecha, n) => new Date(Date.parse(`${fecha}T00:00:00Z`) + n * DIA).toISOString().slice(0, 10);

// PostgREST serializa numeric como número, pero por si acaso: NULL sigue siendo «sin dato», nunca 0.
const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

const rpc = (db, nombre, cuerpo = {}) => db.rest(`rpc/${nombre}`, { method: 'POST', body: cuerpo });

// ¿Le falta al cliente la tabla o la función (módulo que no tiene o migración sin aplicar)?
export const faltaMigracion = (error) => error instanceof ErrorCliente
  && (error.estado === 404 || /does not exist|Could not find the (table|function)|schema cache/i.test(error.message));
async function opcional(promesa, defecto) {
  try {
    return await promesa;
  } catch (error) {
    if (faltaMigracion(error)) return defecto;
    throw error;
  }
}

const unoDe = (valor, lista, defecto) => (lista.includes(valor) ? valor : defecto);
const entero = (valor, { min = 0, max = Number.MAX_SAFE_INTEGER, defecto = min } = {}) => {
  const n = Number(valor);
  return Number.isInteger(n) && n >= min && n <= max ? n : defecto;
};
// Texto libre para buscar: sin los caracteres que tienen significado en los filtros de PostgREST.
const textoBusqueda = (t) => String(t ?? '').replace(/[%*,().:"'\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
const PROYECTO = /^[a-z0-9][a-z0-9-]{0,62}$/;
const proyectoONull = (p) => {
  if (p === null || p === undefined || p === '' || p === 'ambos') return null;
  if (!PROYECTO.test(String(p))) throw new ErrorPeticion('Web no válida.');
  return String(p);
};
const fechaISO = (v, defecto) => {
  const t = String(v ?? '');
  return /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(t) && !Number.isNaN(Date.parse(t)) ? t : defecto;
};
const idIncidencia = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new ErrorPeticion('Falta la incidencia.');
  return n;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ════════════════════════════════ TRÁFICO WEB ════════════════════════════════

export const DIAS_TRAFICO = [7, 30, 90, 180, 365];

// Las webs del cliente (Casa Tomás tiene dos: la suya y la de Touza) y cómo va la copia nocturna.
async function websYSync(db) {
  const [sync, pesos] = await Promise.all([
    opcional(db.rest('trafico_web_sync_estado?select=*&order=proyecto'), null),
    opcional(db.rest('peso_paginas?select=proyecto&ruta=eq.*'), []),
  ]);
  if (sync === null) return null;
  const webs = [...new Set([...sync.map((s) => s.proyecto), ...pesos.map((p) => p.proyecto)])].sort();
  return { webs, sync };
}

const sumaSerie = (filas) => {
  const conDato = filas.filter((f) => f.visitas !== null);
  return {
    visitas: conDato.length ? conDato.reduce((s, f) => s + f.visitas, 0) : null,
    visitantes: conDato.some((f) => f.visitantes !== null) ? conDato.reduce((s, f) => s + (f.visitantes || 0), 0) : null,
    dias: conDato.length,
  };
};

// Pestañas Visitas, Anomalías y Transferencia: la serie diaria con sus medias y anomalías, el
// periodo anterior (para el Δ %), la tendencia con su proyección y el gasto de transferencia del mes.
export async function trafico(db, { proyecto, dias } = {}, ahora = new Date()) {
  const base = await websYSync(db);
  if (!base) return null;
  const p = proyectoONull(proyecto);
  const d = unoDe(Number(dias), DIAS_TRAFICO, 30);
  const hoy = hoyMadrid(ahora);
  const hasta = sumarDias(hoy, -1);
  const desde = sumarDias(hoy, -d);
  const [serie, tendencia, fdt, primerDia] = await Promise.all([
    rpc(db, 'trafico_web_serie', { p_proyecto: p, p_desde: sumarDias(hoy, -2 * d), p_hasta: hasta }),
    rpc(db, 'trafico_web_tendencia', { p_proyecto: p, p_dias: d }),
    rpc(db, 'trafico_web_fdt_mes', {}),
    db.rest(`trafico_web_diario?select=fecha&ruta=eq.*&visitas=gt.0${p ? `&proyecto=eq.${encodeURIComponent(p)}` : ''}&order=fecha.asc&limit=1`),
  ]);
  const filas = (serie || []).map((f) => ({
    fecha: f.fecha,
    visitas: num(f.visitas),
    visitantes: num(f.visitantes),
    media_7: num(f.media_7),
    media_30: num(f.media_30),
    media_dow: num(f.media_dow),
    desv_dow: num(f.desv_dow),
    z_dow: num(f.z_dow),
    desviacion_pct: num(f.desviacion_pct),
    es_anomalia: Boolean(f.es_anomalia),
  }));
  const actual = filas.filter((f) => f.fecha >= desde);
  const anterior = filas.filter((f) => f.fecha < desde);
  const t = tendencia?.[0] || null;
  return {
    ...base,
    proyecto: p,
    dias: d,
    desde,
    hasta,
    datosDesde: primerDia?.[0]?.fecha || null,
    serie: actual,
    resumen: { actual: sumaSerie(actual), anterior: sumaSerie(anterior) },
    anomalias: actual.filter((f) => f.es_anomalia).sort((a, b) => b.fecha.localeCompare(a.fecha)),
    tendencia: t && {
      pendiente: num(t.pendiente),
      r2: num(t.r2),
      n: num(t.n) ?? 0,
      fiable: Boolean(t.fiable),
      total30: num(t.total_30d),
      proyeccion: (Array.isArray(t.proyeccion) ? t.proyeccion : []).map((x) => ({ fecha: x?.fecha, visitas: num(x?.visitas) })).filter((x) => x.fecha && x.visitas !== null),
    },
    fdt: (fdt || []).map((f) => ({
      proyecto: f.proyecto,
      visitas: num(f.visitas_mes),
      bytes: num(f.bytes_acumulados),
      diasConDato: num(f.dias_con_dato),
      diasMes: num(f.dias_mes),
      diasRestantes: num(f.dias_restantes),
      bytesPorVisita: num(f.bytes_medios_por_visita),
      proyeccionLineal: num(f.bytes_proy_lineal),
      proyeccionRegresion: num(f.bytes_proy_regresion),
    })),
  };
}

// Pestaña Páginas: las más vistas, por visitas o por transferencia estimada.
export async function traficoPaginas(db, { proyecto, dias, orden } = {}, ahora = new Date()) {
  const d = unoDe(Number(dias), DIAS_TRAFICO, 30);
  const hoy = hoyMadrid(ahora);
  const filas = await opcional(rpc(db, 'trafico_web_top_paginas', {
    p_proyecto: proyectoONull(proyecto), p_desde: sumarDias(hoy, -d), p_hasta: sumarDias(hoy, -1),
    p_limite: 50, p_orden: unoDe(orden, ['visitas', 'bytes'], 'visitas'),
  }), null);
  if (filas === null) return null;
  return filas.map((f) => ({ proyecto: f.proyecto, ruta: f.ruta, visitas: num(f.visitas) ?? 0, bytes: num(f.bytes_estimados), pctVisitas: num(f.pct_visitas), pctBytes: num(f.pct_bytes) }));
}

// Pestaña Desglose: dispositivos, países y de dónde vienen.
export async function traficoDesglose(db, { proyecto, dias } = {}, ahora = new Date()) {
  const d = unoDe(Number(dias), DIAS_TRAFICO, 30);
  const hoy = hoyMadrid(ahora);
  const pedir = (dimension, limite) => rpc(db, 'trafico_web_desglose_resumen', {
    p_proyecto: proyectoONull(proyecto), p_dimension: dimension, p_desde: sumarDias(hoy, -d), p_hasta: sumarDias(hoy, -1), p_limite: limite,
  }).then((filas) => (filas || []).map((f) => ({ valor: f.valor, visitas: num(f.visitas) ?? 0, visitantes: num(f.visitantes), pct: num(f.pct) })));
  const [dispositivos, paises, procedencias] = await Promise.all([pedir('device', 10), pedir('country', 20), pedir('referrer', 20)]);
  return { dispositivos, paises, procedencias };
}

// Peso medio de cada página (para estimar la transferencia). La ruta «*» es el peso medio de la web.
export async function pesosPaginas(db) {
  return opcional(db.rest('peso_paginas?select=*&order=proyecto.asc,ruta.asc'), null);
}

export async function guardarPeso(db, { proyecto, ruta, bytes, nota } = {}) {
  const p = proyectoONull(proyecto);
  if (!p) throw new ErrorPeticion('Elige la web.');
  const r = String(ruta ?? '').trim();
  if (!r || r.length > 2048 || (r !== '*' && !r.startsWith('/'))) throw new ErrorPeticion('La página tiene que empezar por / (o ser * para el peso medio de la web).');
  const b = Math.round(Number(bytes));
  if (!Number.isFinite(b) || b < 1 || b > 1e10) throw new ErrorPeticion('El peso tiene que ser un número de bytes mayor que 0.');
  const n = String(nota ?? '').trim().slice(0, 500) || null;
  await db.rest('peso_paginas?on_conflict=proyecto,ruta', {
    method: 'POST',
    body: { proyecto: p, ruta: r, bytes_por_visita: b, nota: n, actualizado_en: new Date().toISOString() },
    prefer: 'resolution=merge-duplicates,return=minimal',
  });
  return { proyecto: p, ruta: r, bytes: b };
}

export async function borrarPeso(db, { proyecto, ruta } = {}) {
  const p = proyectoONull(proyecto);
  const r = String(ruta ?? '');
  if (!p || !r) throw new ErrorPeticion('Falta la página.');
  if (r === '*') throw new ErrorPeticion('El peso medio de la web (*) no se puede borrar: es el que se usa para las páginas sin peso propio.');
  await db.rest(`peso_paginas?proyecto=eq.${encodeURIComponent(p)}&ruta=eq.${encodeURIComponent(r)}`, { method: 'DELETE' });
  return true;
}

// ═══════════════════════════════════ LOGS ════════════════════════════════════

export const ENTORNOS = ['produccion', 'demo', 'local'];
const entornoONull = (e) => (ENTORNOS.includes(e) ? e : null);

// Comportamiento de los visitantes (estadísticas de Logs y pestaña Comportamiento de Tráfico web).
export async function comportamiento(db, { dias, entorno, internos } = {}, ahora = new Date()) {
  const d = unoDe(Number(dias), [1, 7, 30, 90], 30);
  const hoy = hoyMadrid(ahora);
  return opcional(rpc(db, 'web_comportamiento', {
    p_desde: sumarDias(hoy, -(d - 1)), p_hasta: hoy, p_entorno: entornoONull(entorno) || 'produccion', p_incluir_internos: Boolean(internos),
  }), null);
}

// Cabecera de Logs: la configuración (con el entorno de esta base), la salud de la recogida y las
// incidencias activas que son fallo nuestro (el número de la pestaña).
export async function logsInicio(db, { entorno } = {}) {
  const config = await opcional(db.rest('web_logs_config?select=*&id=eq.true'), null);
  if (!config?.[0]) return null;
  const e = entornoONull(entorno) || config[0].entorno_bd || 'produccion';
  const [estado, activas, fallos] = await Promise.all([
    rpc(db, 'web_logs_estado_recogida', { p_entorno: e }),
    contarIncidencias(db, { entorno: e, estado: 'activas', ocultarRuido: true, origen: 'web' }),
    // Fallos internos del admin (tareas que no terminaron), si el cliente los apunta.
    opcional(db.rest('fallos_internos?select=id,tipo,usuario,created_at,ultimo_error&order=created_at.desc&limit=50'), []),
  ]);
  return { entorno: e, config: config[0], estado, activas, fallos };
}

// ── Incidencias ──

export const TAM_PAGINA = 25;
export const ORIGENES = ['web_externos', 'web', 'externo', 'no_depende', 'todos'];

// Los filtros de la lista, en el idioma de PostgREST (como aplicarFiltrosIncidencias de los paneles).
export function filtrosIncidencias(f = {}, { conOrigen = true } = {}) {
  const q = [];
  const entorno = entornoONull(f.entorno);
  if (entorno) q.push(`entorno=eq.${entorno}`);
  if (f.estado === 'activas') q.push('estado=in.(nueva,abierta,reabierta)');
  else if (['nueva', 'abierta', 'resuelta', 'reabierta', 'ignorada'].includes(f.estado)) q.push(`estado=eq.${f.estado}`);
  if (['info', 'aviso', 'error', 'critico'].includes(f.gravedad)) q.push(`gravedad=eq.${f.gravedad}`);
  if (/^[a-z_]{1,40}$/.test(f.fuente || '')) q.push(`fuente=eq.${f.fuente}`);
  if (/^[a-z_]{1,40}$/.test(f.tipo || '')) q.push(`tipo=eq.${f.tipo}`);
  if (f.ocultarRuido) q.push('ocurrencias=gt.0');
  if (conOrigen) {
    const origen = unoDe(f.origen, ORIGENES, 'web_externos');
    if (origen === 'web' || origen === 'externo') q.push(`origen=eq.${origen}`);
    else if (origen === 'web_externos') q.push('origen_prioridad=lte.2');
    else if (origen === 'no_depende') q.push('origen_prioridad=eq.3');
    if (f.ocultarRuido && (origen === 'todos' || origen === 'no_depende')) q.push('origen=neq.bots');
  }
  const texto = textoBusqueda(f.texto);
  if (texto) {
    const t = encodeURIComponent(`*${texto}*`);
    q.push(`or=(titulo.ilike.${t},mensaje.ilike.${t},linear_identificador.ilike.${t},pila.ilike.${t})`);
  }
  return q.join('&');
}

const sinOrigen = (error) => error instanceof ErrorCliente && /origen/.test(error.message) && /does not exist|could not find|schema cache/i.test(error.message);

async function contarIncidencias(db, f) {
  try {
    return await db.contar(`web_incidencias?select=id&${filtrosIncidencias(f)}`);
  } catch (error) {
    if (!sinOrigen(error)) throw error;
    return db.contar(`web_incidencias?select=id&${filtrosIncidencias(f, { conOrigen: false })}`);
  }
}

const COLUMNAS_LISTA = 'id,entorno,titulo,tipo,fuente,proyecto,gravedad,estado,primera_vez,ultima_vez,ocurrencias,sesiones_afectadas,ocurrencias_24h,mensaje,linear_estado,linear_identificador,linear_url,origen,origen_proveedor,origen_prioridad,reabierta_veces';
const COLUMNAS_LISTA_SIN_ORIGEN = COLUMNAS_LISTA.replace(',origen,origen_proveedor,origen_prioridad', '');
const ORDEN = { recientes: 'ultima_vez', ocurrencias: 'ocurrencias', sesiones: 'sesiones_afectadas' };

export async function incidencias(db, f = {}) {
  const pagina = entero(f.pagina, { max: 10_000 });
  const columna = ORDEN[f.orden] || 'ultima_vez';
  const orden = (conOrigen) => [conOrigen ? 'origen_prioridad.asc' : null, `${columna}.desc`, columna !== 'ultima_vez' ? 'ultima_vez.desc' : null].filter(Boolean).join(',');
  const listar = (conOrigen) => {
    const filtros = filtrosIncidencias(f, { conOrigen });
    return Promise.all([
      db.rest(`web_incidencias?select=${conOrigen ? COLUMNAS_LISTA : COLUMNAS_LISTA_SIN_ORIGEN}&${filtros}${filtros ? '&' : ''}order=${orden(conOrigen)}&limit=${TAM_PAGINA}&offset=${pagina * TAM_PAGINA}`),
      db.contar(`web_incidencias?select=id${filtros ? `&${filtros}` : ''}`),
    ]);
  };
  try {
    const [filas, total] = await listar(true);
    const conteos = {};
    if (f.conteos) {
      const [web, externo, noDepende] = await Promise.all(['web', 'externo', 'no_depende'].map((origen) => contarIncidencias(db, { ...f, origen })));
      Object.assign(conteos, { web, externo, no_depende: noDepende });
    }
    return { filas, total, pagina, tamPagina: TAM_PAGINA, conteos: f.conteos ? conteos : null, sinOrigen: false };
  } catch (error) {
    if (!sinOrigen(error)) throw error;
    const [filas, total] = await listar(false);
    return { filas, total, pagina, tamPagina: TAM_PAGINA, conteos: null, sinOrigen: true };
  }
}

// Detalle de una incidencia: la fila entera, sus últimas ocurrencias y lo mandado al destino de pruebas de Linear.
export async function incidencia(db, { id, pagina } = {}) {
  const n = idIncidencia(id);
  const p = entero(pagina, { max: 10_000 });
  const [filas, ocurrencias, total, pruebas] = await Promise.all([
    db.rest(`web_incidencias?select=*&id=eq.${n}`),
    db.rest(`web_eventos?select=id,ocurrido_en,tipo,accion,ruta,objetivo,mensaje,navegador,so,dispositivo,version,sesion_id,es_bot,es_prueba,es_interno&incidencia_id=eq.${n}&order=ocurrido_en.desc&limit=10&offset=${p * 10}`),
    db.contar(`web_eventos?select=id&incidencia_id=eq.${n}`),
    opcional(db.rest(`web_linear_prueba?select=id,creado_en,operacion,titulo,cuerpo,prioridad&incidencia_id=eq.${n}&order=creado_en.desc&limit=20`), []),
  ]);
  if (!filas?.[0]) throw new ErrorPeticion('Esa incidencia ya no existe.', 404);
  return { incidencia: filas[0], ocurrencias: { filas: ocurrencias, total, pagina: p }, pruebas };
}

// Lo que pasó antes y después de un evento en la misma sesión.
export async function contextoEvento(db, { eventoId } = {}) {
  const id = idIncidencia(eventoId);
  const filas = await rpc(db, 'web_contexto_evento', { p_evento_id: id, p_antes: 15, p_despues: 10 });
  return (filas || []).sort((a, b) => String(a.ocurrido_en).localeCompare(String(b.ocurrido_en)) || (a.secuencia ?? 0) - (b.secuencia ?? 0) || a.id - b.id);
}

const ESTADOS_INCIDENCIA = ['nueva', 'abierta', 'resuelta', 'reabierta', 'ignorada'];

export async function cambiarIncidencia(db, { id, estado, nota } = {}) {
  const n = idIncidencia(id);
  const cambios = {};
  if (estado !== undefined) {
    if (!ESTADOS_INCIDENCIA.includes(estado)) throw new ErrorPeticion('Estado no válido.');
    cambios.estado = estado;
  }
  if (nota !== undefined) cambios.nota = String(nota ?? '').trim().slice(0, 2000) || null;
  if (!Object.keys(cambios).length) throw new ErrorPeticion('No hay nada que cambiar.');
  const filas = await db.rest(`web_incidencias?id=eq.${n}&select=id,estado,nota`, { method: 'PATCH', body: cambios, prefer: 'return=representation' });
  if (!filas?.length) throw new ErrorPeticion('Esa incidencia ya no existe.', 404);
  return filas[0];
}

export const MOTIVO_A_MANO = 'Pedido a mano desde OficiosOsIA › Logs';

// «Pedir ticket» o «Reenviar a Linear»: lo mismo que la función web_incidencia_pedir_ticket de su
// base (que solo deja a un super admin con sesión), hecho con la clave secreta. La próxima pasada
// de procesar-logs-web (cada 5 minutos, o «Procesar ahora») lo crea en Linear.
export async function pedirTicket(db, { id } = {}) {
  const n = idIncidencia(id);
  const [[config], [inc]] = await Promise.all([
    db.rest('web_logs_config?select=linear_modo&id=eq.true'),
    db.rest(`web_incidencias?select=id,estado,linear_estado,linear_destino,linear_uuid,linear_issue_id,motivo_ticket&id=eq.${n}`),
  ]);
  if (!inc) throw new ErrorPeticion('Esa incidencia ya no existe.', 404);
  const modo = config?.linear_modo || null;
  const otroDestino = inc.linear_destino != null && inc.linear_destino !== modo;
  if (inc.linear_estado === 'creado' && !otroDestino) return { pedido: false, motivo: 'Ya tiene ticket en Linear.' };
  const motivo = String(inc.motivo_ticket || '');
  const cambios = {
    requiere_ticket: true,
    linear_estado: 'pendiente',
    linear_proximo_intento: new Date().toISOString(),
    linear_intentos: 0,
    linear_ultimo_error: null,
    motivo_ticket: motivo.startsWith('Pedido a mano') ? motivo : `${MOTIVO_A_MANO}${motivo ? ` · ${motivo}` : ''}`.slice(0, 500),
  };
  if (otroDestino) Object.assign(cambios, { linear_uuid: crypto.randomUUID(), linear_issue_id: null });
  if (inc.estado === 'ignorada') cambios.estado = 'abierta';
  await db.rest(`web_incidencias?id=eq.${n}`, { method: 'PATCH', body: cambios, prefer: 'return=minimal' });
  return { pedido: true };
}

// ── Actividad (recorridos por sesión y eventos sueltos) ──

function filtrosActividad(f = {}, ahora = new Date()) {
  const hasta = fechaISO(f.hasta, new Date(ahora.getTime() + 60_000).toISOString());
  const desde = fechaISO(f.desde, new Date(Date.parse(hasta) - DIA).toISOString());
  const corto = (v, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
  return {
    p_desde: desde,
    p_hasta: hasta,
    p_entorno: entornoONull(f.entorno),
    p_texto: textoBusqueda(f.texto) || null,
    p_ruta: corto(f.ruta),
    p_tipo: /^[a-z_]{1,40}$/.test(f.tipo || '') ? f.tipo : null,
    p_dispositivo: unoDe(f.dispositivo, ['movil', 'tablet', 'escritorio'], null),
    p_incluir_internos: Boolean(f.internos),
    p_incluir_bots: Boolean(f.bots),
  };
}

export async function sesiones(db, f = {}, ahora = new Date()) {
  const pagina = entero(f.pagina, { max: 10_000 });
  const filas = await rpc(db, 'web_buscar_sesiones', {
    ...filtrosActividad(f, ahora),
    p_origen: /^[a-z_]{1,40}$/.test(f.origen || '') ? f.origen : null,
    p_con_error: f.conError === true ? true : null,
    p_con_conversion: f.conConversion === true ? true : null,
    p_limite: TAM_PAGINA,
    p_offset: pagina * TAM_PAGINA,
  });
  return { filas: (filas || []).map((x) => x.sesion), total: Number(filas?.[0]?.total ?? 0), pagina, tamPagina: TAM_PAGINA };
}

export async function eventos(db, f = {}, ahora = new Date()) {
  const pagina = entero(f.pagina, { max: 10_000 });
  const tam = 50;
  const filas = await rpc(db, 'web_buscar_eventos', {
    ...filtrosActividad(f, ahora),
    p_categoria: unoDe(f.categoria, ['actividad', 'operacion', 'tecnico', 'error'], null),
    p_fuente: /^[a-z_]{1,40}$/.test(f.fuente || '') ? f.fuente : null,
    p_gravedad: unoDe(f.gravedad, ['info', 'aviso', 'error', 'critico'], null),
    p_limite: tam,
    p_offset: pagina * tam,
  });
  return { filas: (filas || []).map((x) => x.evento), total: Number(filas?.[0]?.total ?? 0), pagina, tamPagina: tam };
}

// Una sesión entera, en orden (hora y, a igualdad, la secuencia del navegador).
export async function sesion(db, { sesionId } = {}) {
  if (!UUID.test(String(sesionId ?? ''))) throw new ErrorPeticion('Falta la sesión.');
  const id = encodeURIComponent(sesionId);
  const [s, e] = await Promise.all([
    db.rest(`web_sesiones?select=*&sesion_id=eq.${id}`),
    db.rest(`web_eventos?select=id,ocurrido_en,secuencia,categoria,tipo,accion,ruta,objetivo,valor,mensaje,gravedad,incidencia_id,propiedades&sesion_id=eq.${id}&order=ocurrido_en.asc,secuencia.asc.nullslast,id.asc&limit=1000`),
  ]);
  return { sesion: s?.[0] || null, eventos: e || [] };
}

// ── Configuración ──

// Lo que su base pone sola y no se guarda desde la pantalla.
const SOLO_LECTURA = ['id', 'entorno_bd', 'actualizado_en', 'actualizado_por'];

// Qué tipo tiene cada campo editable, para validar lo que llega (la base vuelve a comprobarlo con sus CHECK).
export const CAMPOS_CONFIG = {
  recoger_actividad: 'bool', recoger_errores_navegador: 'bool', recoger_peticiones: 'bool', recoger_errores_servidor: 'bool',
  recoger_integraciones: 'bool', recoger_hosting: 'bool', entornos_aceptados: 'entornos', rutas_excluidas: 'textos', mensajes_ignorados: 'textos',
  umbral_ocurrencias: 'entero', umbral_sesiones: 'entero', umbral_ventana_horas: 'entero', umbral_404_diario: 'entero', tickets_404: 'bool',
  excluir_pruebas_tickets: 'bool', reapertura: ['reabrir', 'nuevo_ticket', 'ignorar'], entornos_ticket: 'entornos', linear_tickets_externos: 'bool',
  linear_tanda_hora: 'hora', linear_tanda_sin_facturas: 'bool',
  linear_modo: ['desactivado', 'prueba', 'real'], linear_equipo_id: 'id', linear_proyecto_id: 'id', linear_etiquetas: 'textos',
  linear_estado_reabrir_id: 'id', linear_max_tickets_dia: 'entero', ia_activada: 'bool', ia_max_analisis_dia: 'entero',
  retencion_actividad_dias: 'entero', retencion_errores_dias: 'entero', limite_eventos_dia: 'entero', limite_eventos_sesion: 'entero', limite_eventos_ip_minuto: 'entero',
};

export function validarCambiosConfig(cambios) {
  if (!cambios || typeof cambios !== 'object' || Array.isArray(cambios)) throw new ErrorPeticion('No hay cambios que guardar.');
  const limpio = {};
  for (const [campo, valor] of Object.entries(cambios)) {
    if (SOLO_LECTURA.includes(campo)) continue;
    const tipo = CAMPOS_CONFIG[campo];
    if (!tipo) throw new ErrorPeticion(`Ese ajuste (${campo}) no se puede cambiar desde aquí.`);
    const mal = () => { throw new ErrorPeticion(`El valor de «${campo}» no es válido.`); };
    if (Array.isArray(tipo)) limpio[campo] = tipo.includes(valor) ? valor : mal();
    else if (tipo === 'bool') limpio[campo] = typeof valor === 'boolean' ? valor : mal();
    else if (tipo === 'entero') limpio[campo] = Number.isInteger(valor) && valor >= 0 && valor <= 10_000_000 ? valor : mal();
    else if (tipo === 'hora') limpio[campo] = valor === null || (Number.isInteger(valor) && valor >= 0 && valor <= 23) ? valor : mal();
    else if (tipo === 'id') limpio[campo] = valor === null || (typeof valor === 'string' && valor.length <= 100) ? (valor || null) : mal();
    else if (tipo === 'entornos') limpio[campo] = Array.isArray(valor) && valor.every((e) => ENTORNOS.includes(e)) ? [...new Set(valor)] : mal();
    else if (tipo === 'textos') {
      if (!Array.isArray(valor) || valor.length > 200 || !valor.every((t) => typeof t === 'string' && t.length <= 500)) mal();
      limpio[campo] = valor.map((t) => t.trim()).filter(Boolean);
    }
  }
  if (!Object.keys(limpio).length) throw new ErrorPeticion('No hay cambios que guardar.');
  return limpio;
}

export async function guardarConfig(db, { cambios } = {}) {
  const limpio = validarCambiosConfig(cambios);
  const filas = await db.rest('web_logs_config?id=eq.true&select=*', { method: 'PATCH', body: limpio, prefer: 'return=representation' });
  if (!filas?.length) throw new ErrorPeticion('Este cliente no tiene la configuración de Logs.', 404);
  return filas[0];
}

export async function catalogoEventos(db) {
  return opcional(db.rest('web_eventos_catalogo?select=*&order=orden'), []);
}

// ── Acciones en sus Edge Functions ──

// Traduce lo que responden sus funciones a algo que se entienda (el código de error llega en el mensaje).
export function mensajeFuncion(nombre, error) {
  const codigo = String(error?.message || '');
  if (error?.estado === 0) return `No se llega a la función «${nombre}» de su Supabase.`;
  if (error?.estado === 404 && !/sin_/.test(codigo)) return `Su Supabase no tiene la función «${nombre}» desplegada.`;
  if (error?.estado === 401 || error?.estado === 403) return `La función «${nombre}» no deja entrar al panel: hace falta su versión nueva (sale con la release de este cambio) y la clave service_role (eyJ…) de su Supabase.`;
  if (codigo === 'sin_clave_ia') return 'Su servidor no tiene clave de IA configurada.';
  if (codigo === 'sin_datos') return 'No hay sesiones registradas en este periodo ni en el anterior.';
  if (codigo === 'ia_fallo') return 'La IA no ha respondido. Inténtalo más tarde.';
  if (codigo === 'estadisticas_no_disponibles') return 'Su base no tiene las estadísticas de comportamiento.';
  return `La función «${nombre}» ha fallado (${codigo || error?.estado || 'sin detalle'}).`;
}

async function llamarFuncion(db, nombre, cuerpo) {
  try {
    return await db.funcion(nombre, cuerpo);
  } catch (error) {
    if (error instanceof ErrorCliente) throw new ErrorPeticion(mensajeFuncion(nombre, error), 502);
    throw error;
  }
}

// «Procesar ahora»: agrupa los errores en incidencias, abre o reabre tickets y purga lo viejo.
export const procesarAhora = (db) => llamarFuncion(db, 'procesar-logs-web', { origen: 'panel' });

// «Probar conexión con Linear»: dice si su clave de Linear funciona y trae equipos, proyectos, estados y etiquetas.
export async function probarLinear(db) {
  const r = await llamarFuncion(db, 'procesar-logs-web', { accion: 'probar_linear' });
  if (!r || typeof r !== 'object' || !('estado' in r)) throw new ErrorPeticion('Su función procesar-logs-web aún no sabe probar Linear: hay que desplegar la versión nueva.');
  return r;
}

// Resumen del periodo con IA (solo cifras agregadas). Si hay uno de las últimas 6 horas, lo reutiliza.
export async function resumenIa(db, { dias, entorno, forzar } = {}, ahora = new Date()) {
  const d = unoDe(Number(dias), [1, 7, 30, 90], 7);
  const hoy = hoyMadrid(ahora);
  return llamarFuncion(db, 'resumen-logs-web', { desde: sumarDias(hoy, -(d - 1)), hasta: hoy, entorno: entornoONull(entorno) || 'produccion', forzar: Boolean(forzar) });
}

export async function resumenesIa(db, { entorno } = {}) {
  return opcional(db.rest(`web_resumenes_ia?select=id,creado_en,desde,hasta,entorno,modelo,resumen&estado=eq.ok&entorno=eq.${entornoONull(entorno) || 'produccion'}&order=creado_en.desc&limit=10`), []);
}

// ── Las acciones de la API (lib/api/clientes.js): async (db, cuerpo) → JSON ──

export const ACCIONES_WEB = {
  trafico_web: async (db, c) => ({ trafico: await trafico(db, c) }),
  trafico_paginas: async (db, c) => ({ paginas: await traficoPaginas(db, c) }),
  trafico_desglose: async (db, c) => ({ desglose: await traficoDesglose(db, c) }),
  trafico_comportamiento: async (db, c) => ({ comportamiento: await comportamiento(db, c) }),
  trafico_pesos: async (db) => ({ pesos: await pesosPaginas(db) }),
  trafico_guardar_peso: async (db, c) => ({ peso: await guardarPeso(db, c) }),
  trafico_borrar_peso: async (db, c) => ({ borrado: await borrarPeso(db, c) }),
  logs_inicio: async (db, c) => ({ logs: await logsInicio(db, c) }),
  logs_incidencias: async (db, c) => ({ incidencias: await incidencias(db, c) }),
  logs_incidencia: (db, c) => incidencia(db, c),
  logs_contexto: async (db, c) => ({ eventos: await contextoEvento(db, c) }),
  logs_cambiar_incidencia: async (db, c) => ({ incidencia: await cambiarIncidencia(db, c) }),
  logs_pedir_ticket: (db, c) => pedirTicket(db, c),
  logs_sesiones: async (db, c) => ({ sesiones: await sesiones(db, c) }),
  logs_eventos: async (db, c) => ({ eventos: await eventos(db, c) }),
  logs_sesion: (db, c) => sesion(db, c),
  logs_estadisticas: async (db, c) => ({ comportamiento: await comportamiento(db, c), resumenes: await resumenesIa(db, c) }),
  logs_catalogo: async (db) => ({ catalogo: await catalogoEventos(db) }),
  logs_guardar_config: async (db, c) => ({ config: await guardarConfig(db, c) }),
  logs_procesar: async (db) => ({ resultado: await procesarAhora(db) }),
  logs_probar_linear: async (db) => ({ linear: await probarLinear(db) }),
  logs_resumen_ia: async (db, c) => ({ resumen: await resumenIa(db, c) }),
};

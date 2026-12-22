// Clientes › Control de gasto: lo que antes estaba en el Super Admin de cada cliente («Servicios»
// con sus pestañas Estado, Servicios y Costes, la IA y el «Gestor Gasto» de los recibos), leído y
// escrito desde el panel en la base de datos de cada cliente con su clave secreta (lib/clientes.js).
// El cálculo del coste de un mes es el mismo que el de sus admins (src/lib/informeServicios.ts):
//   1. Lo metido a mano para ese mes (`servicios_costes_mes`) manda.
//   2. Si no, la estimación: cuota del plan (precio de hoy) + lo gastado por uso según la última
//      lectura del mes (`servicios_uso.coste_variable`).
//   Falta meterlo si el servicio de pago no tiene precio, o si es por uso y ese mes no hay lectura.
import { ErrorPeticion } from './http.js';
import { eq } from './supabase.js';

export const CAMBIO_POR_DEFECTO = 0.92;

const CATEGORIAS = {
  alojamiento: 'Webs y alojamiento', base_datos: 'Base de datos', codigo: 'Código y pruebas', correo: 'Correo',
  pagos: 'Cobros', ia: 'Inteligencia artificial', telefonia: 'Teléfono', mapas: 'Mapas y reseñas', archivos: 'Archivos',
  dominio: 'Dominio y correo propio', otros: 'Otros',
};
const CICLOS = ['mensual', 'anual', 'gratuito', 'por_uso'];
const MONEDAS = ['EUR', 'USD', 'GBP'];

const COLUMNAS_BASE = 'proveedor,nombre,plan,precio_mensual,moneda,ciclo,renovacion,cuenta,panel_url,limites,notas,actualizado_en';
const COLUMNAS = `${COLUMNAS_BASE},categoria,orden,activo,por_confirmar,precio_anual,fuente_precio`;
const COLUMNAS_INVENTARIO = `${COLUMNAS},para_que,precio_confirmado_en,plan_siguiente,precio_siguiente,si_se_pasa`;

const r2 = (n) => Math.round(n * 100) / 100;
const num = (v) => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
};
const sinTabla = (e) => e?.estado === 404 || /does not exist|could not find|schema cache/i.test(e?.message || '');
const sinColumna = (e) => /column .* does not exist|could not find the .* column/i.test(e?.message || '');
const rpc = (db, nombre, cuerpo = {}) => db.rest(`rpc/${nombre}`, { method: 'POST', body: cuerpo });
// Lo que no tiene el cliente (tabla o función que no existe) sale como null, no como error.
const opcional = (p) => p.catch((e) => { if (sinTabla(e)) return null; throw e; });

// ── Meses ──

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const mesDe = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
export function mesAnterior(mes, n = 1) {
  const [a, m] = mes.split('-').map(Number);
  return mesDe(new Date(Date.UTC(a, m - 1 - n, 1)));
}
export const textoMes = (mes) => {
  const [a, m] = String(mes).split('-').map(Number);
  return MESES[m - 1] ? `${MESES[m - 1]} de ${a}` : '';
};
function validarMes(mes, ahora) {
  if (mes == null || mes === '') return mesDe(ahora);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(mes))) throw new ErrorPeticion('El mes tiene que ser AAAA-MM.');
  return String(mes);
}

// ── Cálculo (igual que src/lib/servicios.ts e informeServicios.ts de los admins) ──

export function aEur(importe, moneda, eurPorUsd) {
  const m = String(moneda ?? '').trim().toUpperCase();
  if (m === 'EUR') return importe;
  if (m === 'USD') return importe * eurPorUsd;
  return null;
}

export function cuotaMensual(s) {
  const moneda = s.moneda || 'EUR';
  if (s.ciclo === 'gratuito' || s.ciclo === 'por_uso') return { importe: s.precio_mensual ?? 0, moneda };
  if (s.ciclo === 'anual') {
    if (s.precio_anual != null) return { importe: s.precio_anual / 12, moneda };
    return s.precio_mensual == null ? null : { importe: s.precio_mensual, moneda };
  }
  return s.precio_mensual == null ? null : { importe: s.precio_mensual, moneda };
}

const costeVariableDe = (c) => (c && typeof c.importe === 'number' && Number.isFinite(c.importe) && typeof c.moneda === 'string' ? c : null);
const sinAclaracion = (nombre) => String(nombre || '').replace(/\s*\([^)]*\)\s*$/, '').trim() || String(nombre || '');

export function costeServicioMes(s, fila, eurPorUsd) {
  const cuota = cuotaMensual(s);
  const fijoEur = cuota ? aEur(cuota.importe, cuota.moneda, eurPorUsd) : null;
  const variable = costeVariableDe(fila?.coste_variable);
  const usoEur = variable ? aEur(variable.importe, variable.moneda, eurPorUsd) : null;
  const manualEur = fila?.manual_importe != null ? aEur(fila.manual_importe, fila.manual_moneda ?? 'EUR', eurPorUsd) : null;
  let falta = null;
  if (manualEur == null) {
    if (cuota == null) falta = 'sin_precio';
    else if (s.ciclo === 'por_uso' && variable == null) falta = 'sin_coste_uso';
  }
  const gratis = cuota != null && cuota.importe === 0 && s.ciclo !== 'por_uso';
  const origen = manualEur != null ? 'manual' : falta ? 'falta' : gratis && !usoEur ? 'gratis' : 'estimado';
  return {
    proveedor: s.proveedor,
    nombre: sinAclaracion(s.nombre),
    categoria: CATEGORIAS[s.categoria] || null,
    fijoEur: fijoEur == null ? null : r2(fijoEur),
    usoEur: usoEur == null ? null : r2(usoEur),
    manualEur: manualEur == null ? null : r2(manualEur),
    manual: fila?.manual_importe != null ? { importe: fila.manual_importe, moneda: fila.manual_moneda ?? 'EUR', nota: fila.manual_nota ?? null } : null,
    totalEur: r2(manualEur ?? (fijoEur ?? 0) + (usoEur ?? 0)),
    origen,
    falta,
  };
}

export function informeMes({ mes, servicios, resumen, resumenAnterior, eurPorUsd }) {
  const fila = (lista, p) => lista?.find((f) => f.proveedor === p) ?? null;
  const anteriorConDatos = !!resumenAnterior?.some((f) => f.lecturas > 0 || f.manual_importe != null);
  const filas = servicios
    .filter((s) => s.activo !== false)
    .map((s) => {
      const c = costeServicioMes(s, fila(resumen, s.proveedor), eurPorUsd);
      const anteriorEur = anteriorConDatos ? costeServicioMes(s, fila(resumenAnterior, s.proveedor), eurPorUsd).totalEur : null;
      return { ...c, anteriorEur, diferenciaEur: anteriorEur == null ? null : r2(c.totalEur - anteriorEur) };
    })
    .sort((a, b) => b.totalEur - a.totalEur || a.nombre.localeCompare(b.nombre, 'es'));
  const totalEur = r2(filas.reduce((t, f) => t + f.totalEur, 0));
  const totalAnteriorEur = anteriorConDatos ? r2(filas.reduce((t, f) => t + (f.anteriorEur ?? 0), 0)) : null;
  const diferenciaEur = totalAnteriorEur == null ? null : r2(totalEur - totalAnteriorEur);
  return {
    mes,
    anterior: mesAnterior(mes),
    filas,
    totalEur,
    totalAnteriorEur,
    diferenciaEur,
    diferenciaPct: totalAnteriorEur && diferenciaEur != null ? Math.round((diferenciaEur / totalAnteriorEur) * 1000) / 10 : null,
    manualEur: r2(filas.filter((f) => f.origen === 'manual').reduce((t, f) => t + f.totalEur, 0)),
    estimadoEur: r2(filas.filter((f) => f.origen === 'estimado').reduce((t, f) => t + f.totalEur, 0)),
    faltan: filas.filter((f) => f.origen === 'falta').length,
  };
}

// ── Lectura de la base del cliente ──

function normalizarServicio(s) {
  return {
    ...s,
    precio_mensual: num(s.precio_mensual),
    precio_anual: num(s.precio_anual),
    precio_siguiente: num(s.precio_siguiente),
    limites: s.limites && typeof s.limites === 'object' ? s.limites : {},
    categoria: s.categoria ?? 'otros',
    orden: typeof s.orden === 'number' ? s.orden : 100,
    activo: s.activo !== false,
    por_confirmar: s.por_confirmar === true,
  };
}

// Las tablas cambian de forma con las migraciones de cada admin: se prueba de la más nueva a la más vieja.
export async function leerServicios(db) {
  for (const columnas of [COLUMNAS_INVENTARIO, COLUMNAS, COLUMNAS_BASE]) {
    try {
      const filas = await db.rest(`servicios_contratados?select=${columnas}&order=proveedor.asc`);
      return { servicios: filas.map(normalizarServicio), costes: columnas !== COLUMNAS_BASE };
    } catch (e) {
      if (sinColumna(e)) continue;
      if (sinTabla(e)) return null;
      throw e;
    }
  }
  return null;
}

async function leerCambio(db) {
  const [config, bce] = await Promise.all([
    opcional(db.rest('servicios_config?select=eur_por_usd,actualizado_en&limit=1')).catch(() => null),
    opcional(db.rest('tipo_cambio_usd_eur?select=fecha,eur_por_usd&order=fecha.desc&limit=1')).catch(() => null),
  ]);
  const guardado = num(config?.[0]?.eur_por_usd);
  return {
    eurPorUsd: guardado ?? CAMBIO_POR_DEFECTO,
    guardado: Boolean(config?.length),
    actualizadoEn: config?.[0]?.actualizado_en ?? null,
    bce: bce?.[0] ? { eurPorUsd: num(bce[0].eur_por_usd), fecha: bce[0].fecha } : null,
  };
}

const normalizarResumen = (filas) => (Array.isArray(filas) ? filas : []).map((f) => ({
  proveedor: String(f.proveedor),
  manual_importe: num(f.manual_importe),
  manual_moneda: f.manual_moneda ?? null,
  manual_nota: f.manual_nota ?? null,
  coste_variable: costeVariableDe(f.coste_variable),
  ultima_lectura: f.ultima_lectura ?? null,
  lecturas: num(f.lecturas) ?? 0,
}));

const resumenMes = async (db, mes) => {
  const filas = await opcional(rpc(db, 'servicios_resumen_mes', { p_mes: `${mes}-01` }));
  return filas == null ? null : normalizarResumen(filas);
};

// Lo leído de cada servicio frente a su límite, para pintar las barras (sin secretos: la lectura
// guardada nunca los lleva).
function resumenLectura(l) {
  if (!l) return null;
  const metricas = Object.entries(l.metricas || {})
    .map(([clave, m]) => {
      const valor = num(m?.valor);
      const limite = num(m?.limite);
      return {
        clave,
        etiqueta: m?.etiqueta || clave,
        valor,
        unidad: m?.unidad || '',
        limite,
        unidadLimite: m?.unidad_limite || m?.unidad || '',
        periodo: m?.periodo || null,
        orden: num(m?.orden) ?? 100,
        porcentaje: valor != null && limite ? Math.round((valor / limite) * 1000) / 10 : null,
      };
    })
    .sort((a, b) => a.orden - b.orden);
  return { tomadoEn: l.tomado_en, error: l.error || null, secreto: l.detalles?.secreto || null, metricas, costeVariable: costeVariableDe(l.coste_variable) };
}

const semaforo = (p) => (p == null ? null : p > 90 ? 'rojo' : p >= 70 ? 'ambar' : 'verde');

// Pestañas «Resumen» y «Servicios» a la vez: lo que se gasta en el mes elegido y cómo va cada servicio.
export async function gasto(db, { mes: mesPedido, ahora = new Date() } = {}) {
  const mes = validarMes(mesPedido, ahora);
  const base = await leerServicios(db);
  if (!base) return null;
  const [cambio, resumen, resumenAnt, lecturas, ia] = await Promise.all([
    leerCambio(db),
    base.costes ? resumenMes(db, mes) : null,
    base.costes ? resumenMes(db, mesAnterior(mes)) : null,
    opcional(rpc(db, 'servicios_uso_ultimas')).catch(() => []),
    mes === mesDe(ahora) ? opcional(rpc(db, 'ia_coste_mes')).catch(() => null) : null,
  ]);
  const porProveedor = new Map((lecturas || []).map((l) => [l.proveedor, l]));
  const servicios = [...base.servicios]
    .sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, 'es'))
    .map((s) => {
      const lectura = resumenLectura(porProveedor.get(s.proveedor));
      const peor = Math.max(-1, ...(lectura?.metricas || []).map((m) => m.porcentaje ?? -1));
      return {
        ...s,
        categoriaTexto: CATEGORIAS[s.categoria] || 'Otros',
        lectura,
        estado: lectura?.error ? 'error' : semaforo(peor < 0 ? null : peor),
        maxPorcentaje: peor < 0 ? null : peor,
      };
    });
  const iaMes = ia?.[0]
    ? {
      acumuladoUsd: num(ia[0].coste_acumulado_usd),
      proyeccionUsd: num(ia[0].proy_media7_usd) ?? num(ia[0].proy_lineal_usd),
      peticiones: num(ia[0].peticiones),
      diasRestantes: num(ia[0].dias_restantes),
      acumuladoEur: num(ia[0].coste_acumulado_usd) == null ? null : r2(num(ia[0].coste_acumulado_usd) * cambio.eurPorUsd),
      proyeccionEur: (num(ia[0].proy_media7_usd) ?? num(ia[0].proy_lineal_usd)) == null ? null : r2((num(ia[0].proy_media7_usd) ?? num(ia[0].proy_lineal_usd)) * cambio.eurPorUsd),
    }
    : null;
  return {
    mes,
    textoMes: textoMes(mes),
    enCurso: mes === mesDe(ahora),
    costes: base.costes,
    cambio,
    informe: resumen ? informeMes({ mes, servicios: base.servicios, resumen, resumenAnterior: resumenAnt, eurPorUsd: cambio.eurPorUsd }) : null,
    servicios,
    ultimaLectura: [...porProveedor.values()].map((l) => l.tomado_en).filter(Boolean).sort().at(-1) || null,
    ia: iaMes,
  };
}

// Pestaña «IA»: el gasto por función y por modelo en un rango de días, y las funciones que no apuntan su gasto.
export async function gastoIa(db, { desde, hasta, ahora = new Date() } = {}) {
  const dia = /^\d{4}-\d{2}-\d{2}$/;
  const fin = dia.test(String(hasta || '')) ? hasta : ahora.toISOString().slice(0, 10);
  const inicio = dia.test(String(desde || '')) ? desde : new Date(Date.parse(`${fin}T00:00:00Z`) - 29 * 86400000).toISOString().slice(0, 10);
  if (inicio > fin) throw new ErrorPeticion('La fecha de inicio va después de la de fin.');
  const [funciones, modelos, sinRegistro, cambio] = await Promise.all([
    opcional(rpc(db, 'ia_coste_por_funcion', { p_desde: inicio, p_hasta: fin })),
    opcional(rpc(db, 'ia_coste_por_modelo', { p_desde: inicio, p_hasta: fin })),
    opcional(rpc(db, 'ia_funciones_sin_registro', { p_dias: 7 })).catch(() => null),
    leerCambio(db),
  ]);
  if (funciones == null && modelos == null) return null;
  const eur = (usd) => (num(usd) == null ? null : r2(num(usd) * cambio.eurPorUsd));
  const porFuncion = (funciones || []).map((f) => ({
    funcion: f.funcion, descripcion: f.descripcion || null, instrumentada: f.instrumentada !== false,
    llamadas: num(f.llamadas) ?? 0, peticiones: num(f.peticiones) ?? 0, errores: num(f.errores) ?? 0,
    costeUsd: num(f.coste_usd), costeEur: eur(f.coste_usd), pct: num(f.pct),
  })).sort((a, b) => (b.costeUsd ?? 0) - (a.costeUsd ?? 0) || a.funcion.localeCompare(b.funcion));
  const porModelo = (modelos || []).map((m) => ({
    modelo: m.modelo, llamadas: num(m.llamadas) ?? 0, peticiones: num(m.peticiones) ?? 0,
    tokensEntrada: num(m.prompt_tokens) ?? 0, tokensSalida: num(m.completion_tokens) ?? 0,
    costeUsd: num(m.coste_usd), costeEur: eur(m.coste_usd), pct: num(m.pct), tarifado: m.tarifado !== false,
  })).sort((a, b) => (b.costeUsd ?? 0) - (a.costeUsd ?? 0));
  const totalUsd = porModelo.reduce((t, m) => t + (m.costeUsd ?? 0), 0);
  return {
    desde: inicio,
    hasta: fin,
    eurPorUsd: cambio.eurPorUsd,
    totalUsd: Math.round(totalUsd * 10000) / 10000,
    totalEur: r2(totalUsd * cambio.eurPorUsd),
    porFuncion,
    porModelo,
    sinRegistro: (sinRegistro || []).filter((f) => f.instrumentada && (f.ultima_fila == null || (num(f.dias_sin_registro) ?? 0) >= 7))
      .map((f) => ({ funcion: f.funcion, descripcion: f.descripcion || null, ultima: f.ultima_fila ?? null, dias: num(f.dias_sin_registro) })),
    modelosSinTarifa: porModelo.filter((m) => !m.tarifado).map((m) => m.modelo),
  };
}

// ── Acciones ──

const PROVEEDOR = /^[a-z0-9_-]{2,40}$/;
const textoONull = (v, max, campo) => {
  if (v == null) return null;
  const t = String(v).trim();
  if (!t) return null;
  if (t.length > max) throw new ErrorPeticion(`${campo}: como mucho ${max} caracteres.`);
  return t;
};
const importeONull = (v, campo, max = 100000) => {
  if (v == null || v === '') return null;
  const n = Number(String(v).replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > max) throw new ErrorPeticion(`${campo} tiene que ser un número entre 0 y ${max.toLocaleString('es-ES')}.`);
  return Math.round(n * 100) / 100;
};

// Lo que se puede cambiar de un servicio desde el panel (las mismas columnas que su ficha en el admin).
export function validarCambiosServicio(c = {}) {
  const fuera = {};
  if ('nombre' in c) {
    const nombre = textoONull(c.nombre, 80, 'Nombre');
    if (!nombre) throw new ErrorPeticion('El servicio necesita un nombre.');
    fuera.nombre = nombre;
  }
  if ('plan' in c) fuera.plan = textoONull(c.plan, 80, 'Plan');
  if ('precio_mensual' in c) fuera.precio_mensual = importeONull(c.precio_mensual, 'El precio al mes');
  if ('precio_anual' in c) fuera.precio_anual = importeONull(c.precio_anual, 'El precio al año', 1000000);
  if ('moneda' in c) {
    const m = String(c.moneda || '').toUpperCase();
    if (!MONEDAS.includes(m)) throw new ErrorPeticion('La moneda tiene que ser EUR, USD o GBP.');
    fuera.moneda = m;
  }
  if ('ciclo' in c) {
    if (!CICLOS.includes(c.ciclo)) throw new ErrorPeticion('El ciclo tiene que ser mensual, anual, gratuito o por uso.');
    fuera.ciclo = c.ciclo;
  }
  if ('renovacion' in c) {
    const r = textoONull(c.renovacion, 10, 'Renovación');
    if (r && !/^\d{4}-\d{2}-\d{2}$/.test(r)) throw new ErrorPeticion('La renovación tiene que ser una fecha.');
    fuera.renovacion = r;
  }
  if ('notas' in c) fuera.notas = textoONull(c.notas, 2000, 'Notas');
  if ('activo' in c) fuera.activo = Boolean(c.activo);
  if ('por_confirmar' in c) fuera.por_confirmar = Boolean(c.por_confirmar);
  if (!Object.keys(fuera).length) throw new ErrorPeticion('No hay nada que cambiar.');
  return fuera;
}

export async function guardarServicio(db, { proveedor, cambios }) {
  if (!PROVEEDOR.test(String(proveedor || ''))) throw new ErrorPeticion('Falta el servicio.');
  const fila = validarCambiosServicio(cambios);
  const [editado] = await db.rest(`servicios_contratados?proveedor=${eq(proveedor)}&select=proveedor`, { method: 'PATCH', body: fila, prefer: 'return=representation' });
  if (!editado) throw new ErrorPeticion('Ese servicio ya no existe.', 404);
  return { proveedor, ...fila };
}

// Coste real de un servicio en un mes (factura, cargo en la tarjeta…). Sin importe, se borra y vuelve la estimación.
export async function guardarCosteMes(db, { proveedor, mes, importe, moneda = 'EUR', nota }) {
  if (!PROVEEDOR.test(String(proveedor || ''))) throw new ErrorPeticion('Falta el servicio.');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(mes || ''))) throw new ErrorPeticion('El mes tiene que ser AAAA-MM.');
  const valor = importeONull(importe, 'El importe', 999999);
  if (valor == null) {
    await db.rest(`servicios_costes_mes?proveedor=${eq(proveedor)}&mes=${eq(`${mes}-01`)}`, { method: 'DELETE' });
    return { proveedor, mes, importe: null };
  }
  const m = String(moneda || 'EUR').toUpperCase();
  if (!MONEDAS.includes(m)) throw new ErrorPeticion('La moneda tiene que ser EUR, USD o GBP.');
  const fila = { proveedor, mes: `${mes}-01`, importe: valor, moneda: m, nota: textoONull(nota, 300, 'La nota') };
  await db.rest('servicios_costes_mes?on_conflict=proveedor,mes', { method: 'POST', body: fila, prefer: 'resolution=merge-duplicates,return=minimal' });
  return { ...fila, mes };
}

export async function guardarCambio(db, { eurPorUsd }) {
  const n = Number(String(eurPorUsd ?? '').replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0.2 || n >= 5) throw new ErrorPeticion('El cambio tiene que estar entre 0,2 y 5 euros por dólar.');
  const valor = Math.round(n * 1e6) / 1e6;
  await db.rest('servicios_config?on_conflict=id', { method: 'POST', body: { id: true, eur_por_usd: valor }, prefer: 'resolution=merge-duplicates,return=minimal' });
  return { eurPorUsd: valor };
}

// «Actualizar consumo»: pide a la función servicios-uso del cliente que vuelva a leer los proveedores.
// Su admin tiene que aceptar la clave secreta como llamada del panel (ver docs/control-gasto.md).
export async function actualizarConsumo(db, { proveedor } = {}) {
  if (proveedor != null && !PROVEEDOR.test(String(proveedor))) throw new ErrorPeticion('Servicio no válido.');
  try {
    const r = await db.funcion('servicios-uso', proveedor ? { forzar: true, proveedor } : { forzar: true });
    return { lecturas: Array.isArray(r?.lecturas) ? r.lecturas.length : 0, generadoEn: r?.generado_en ?? null };
  } catch (e) {
    if (e.estado === 401 || e.estado === 403) {
      throw new ErrorPeticion('La función «servicios-uso» de este cliente aún no acepta llamadas del panel. Hay que subir a su admin el cambio que la abre al panel (está preparado); mientras tanto se ven las últimas lecturas guardadas.', 409);
    }
    if (e.estado === 404) throw new ErrorPeticion('Este cliente no tiene desplegada la función «servicios-uso».', 409);
    throw e;
  }
}

// ── Recibos (el antiguo «Gestor Gasto» de su Super Admin) ──
// Se guardan en las mismas tablas que usaba su admin (oficiososia_facturacion_config,
// oficiososia_facturas y oficiososia_borradores) y con la misma forma de documento, así que lo
// emitido antes se sigue viendo y lo de ahora lo puede leer su admin. Son recibos: sin IVA ni retención.

const CATEGORIAS_LINEA = ['Instalación', 'Licencia', 'Módulo', 'Soporte', 'Servicio', 'Otros'];
const PERIODICIDADES = ['Puntual', 'Mensual', 'Anual'];
export const ID_CUOTA_MENSUAL = 'cuota-mensual';

const redondear = (n) => {
  const c = Math.round(Number((Math.abs(n) * 100).toPrecision(15)));
  return c === 0 ? 0 : (n < 0 ? -c : c) / 100;
};

export function totalesRecibo(doc) {
  const global = num(doc?.descuentoGlobal) ?? 0;
  const lineas = (doc?.lineas || []).map((l) => {
    const bruto = redondear((num(l.cantidad) ?? 0) * (num(l.precio) ?? 0));
    const descuento = redondear((bruto * (num(l.descuento) ?? 0)) / 100);
    const antes = redondear(bruto - descuento);
    const descGlobal = redondear((antes * global) / 100);
    return { id: l.id, bruto, descuento, base: redondear(antes - descGlobal), descGlobal };
  });
  const subtotal = redondear(lineas.reduce((s, l) => s + l.bruto, 0));
  const descuentos = redondear(lineas.reduce((s, l) => s + l.descuento + l.descGlobal, 0));
  return { lineas, subtotal, descuentos, total: redondear(lineas.reduce((s, l) => s + l.base, 0)) };
}

export function tituloRecibo(doc) {
  if ((doc?.tipo ?? 'licencia') === 'mensual') return `Pago mensual${doc.mes ? ` · ${textoMes(doc.mes)}` : ''}`;
  return 'Licencia global';
}

const parte = (p) => ({ nombre: String(p?.nombre ?? '').trim().slice(0, 120), nif: '', direccion: '', email: '' });

// El documento tal como lo guarda su admin (facturaSchema), ya limpio de datos fiscales.
export function validarRecibo(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new ErrorPeticion('Falta el recibo.');
  const numero = String(doc.numero ?? '').trim();
  if (!numero || numero.length > 60) throw new ErrorPeticion('Pon el número del recibo.');
  const fecha = String(doc.fecha ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(`${fecha}T12:00:00Z`))) throw new ErrorPeticion('Pon una fecha válida.');
  const cliente = parte(doc.cliente);
  if (!cliente.nombre) throw new ErrorPeticion('Pon el nombre del cliente.');
  const tipo = doc.tipo === 'mensual' ? 'mensual' : 'licencia';
  const mes = tipo === 'mensual' ? String(doc.mes ?? '') : undefined;
  if (tipo === 'mensual' && !/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) throw new ErrorPeticion('Pon el mes que se paga.');
  const lineas = (Array.isArray(doc.lineas) ? doc.lineas : []).map((l) => {
    const concepto = String(l?.concepto ?? '').trim();
    if (!concepto || concepto.length > 300) throw new ErrorPeticion('Todos los conceptos necesitan una descripción (hasta 300 caracteres).');
    const cantidad = num(Number(l.cantidad));
    const precio = num(Number(l.precio));
    const descuento = num(Number(l.descuento ?? 0));
    if (cantidad == null || cantidad <= 0 || cantidad > 100000) throw new ErrorPeticion(`«${concepto}»: la cantidad no es válida.`);
    if (precio == null || precio < 0 || precio > 1000000) throw new ErrorPeticion(`«${concepto}»: el precio no es válido.`);
    if (descuento == null || descuento < 0 || descuento > 100) throw new ErrorPeticion(`«${concepto}»: el descuento va de 0 a 100.`);
    const linea = {
      id: /^[\w-]{1,64}$/.test(String(l.id ?? '')) ? String(l.id) : crypto.randomUUID(),
      categoria: CATEGORIAS_LINEA.includes(l.categoria) ? l.categoria : 'Otros',
      concepto,
      periodicidad: PERIODICIDADES.includes(l.periodicidad) ? l.periodicidad : 'Mensual',
      cantidad, precio: redondear(precio), descuento, iva: 0,
    };
    if (typeof l.productoId === 'string' && l.productoId.length <= 80) linea.productoId = l.productoId;
    if (typeof l.paqueteId === 'string' && l.paqueteId.length <= 80) linea.paqueteId = l.paqueteId;
    if (typeof l.proveedor === 'string' && PROVEEDOR.test(l.proveedor)) linea.proveedor = l.proveedor;
    return linea;
  });
  if (lineas.length < 1 || lineas.length > 100) throw new ErrorPeticion('Un recibo lleva entre 1 y 100 conceptos.');
  const global = num(Number(doc.descuentoGlobal ?? 0));
  if (global == null || global < 0 || global > 100) throw new ErrorPeticion('El descuento global va de 0 a 100.');
  const limpio = {
    numero, fecha, vencimiento: /^\d{4}-\d{2}-\d{2}$/.test(String(doc.vencimiento ?? '')) ? doc.vencimiento : fecha,
    emisor: parte(doc.emisor?.nombre ? doc.emisor : { nombre: 'OficiosOsIA' }), cliente, lineas,
    retencion: 0, descuentoGlobal: global, aplicarIva: false,
    pago: String(doc.pago ?? '').slice(0, 500), notas: String(doc.notas ?? '').slice(0, 2000), tipo,
  };
  if (mes) limpio.mes = mes;
  if (doc.catalogo && typeof doc.catalogo === 'object') limpio.catalogo = doc.catalogo;
  if (JSON.stringify(limpio).length > 200000) throw new ErrorPeticion('El recibo es demasiado grande.');
  return limpio;
}

const resumenDoc = (fila, estado) => ({
  id: fila.id,
  estado,
  numero: fila.numero,
  facturaId: fila.factura_id ?? null,
  creadoEn: fila.creado_en,
  actualizadoEn: fila.actualizado_en,
  titulo: tituloRecibo(fila.documento),
  fecha: fila.documento?.fecha ?? null,
  cliente: fila.documento?.cliente?.nombre ?? '',
  total: totalesRecibo(fila.documento).total,
  documento: fila.documento,
});

export function siguienteNumero(numeros, fecha) {
  const prefijo = `R-${String(fecha).slice(0, 4)}-`;
  const n = Math.max(0, ...numeros.filter((x) => String(x).startsWith(prefijo)).map((x) => {
    const resto = String(x).slice(prefijo.length);
    return /^\d+$/.test(resto) ? Number(resto) : 0;
  }));
  return `${prefijo}${String(n + 1).padStart(3, '0')}`;
}

export async function recibos(db, { ahora = new Date() } = {}) {
  const [config, facturas, borradores] = await Promise.all([
    opcional(db.rest('oficiososia_facturacion_config?select=documento,actualizado_en&limit=1')),
    opcional(db.rest('oficiososia_facturas?select=id,numero,documento,creado_en,actualizado_en&order=creado_en.desc&limit=500')),
    opcional(db.rest('oficiososia_borradores?select=id,numero,documento,factura_id,creado_en,actualizado_en&order=actualizado_en.desc&limit=200')),
  ]);
  if (facturas == null) return null;
  const base = config?.[0]?.documento || {};
  const hoy = ahora.toISOString().slice(0, 10);
  return {
    emitidos: facturas.map((f) => resumenDoc(f, 'emitida')),
    borradores: (borradores || []).map((b) => resumenDoc(b, 'borrador')),
    plantilla: {
      emisor: base.emisor?.nombre || 'OficiosOsIA',
      cliente: base.cliente?.nombre || '',
      pago: base.pago || '',
      cuotaMensual: num(base.catalogo?.cuotaMensual) ?? 0,
      catalogo: base.catalogo || null,
    },
    siguienteNumero: siguienteNumero([...facturas, ...(borradores || [])].map((f) => f.numero), hoy),
  };
}

// Un recibo nuevo listo para revisar (no se guarda): mensual = cuota fija + los gastos de ese mes
// tal como salen en Control de gasto (lo que cuesta 0 € no entra); licencia = una línea vacía.
export async function nuevoRecibo(db, { tipo = 'mensual', mes, ahora = new Date() } = {}) {
  const r = await recibos(db, { ahora });
  if (!r) throw new ErrorPeticion('Este cliente no tiene recibos en su admin.', 409);
  const fecha = ahora.toISOString().slice(0, 10);
  const doc = {
    numero: r.siguienteNumero, fecha, vencimiento: fecha,
    emisor: { nombre: r.plantilla.emisor }, cliente: { nombre: r.plantilla.cliente },
    lineas: [], retencion: 0, descuentoGlobal: 0, aplicarIva: false, pago: r.plantilla.pago, notas: '',
    tipo: tipo === 'licencia' ? 'licencia' : 'mensual',
  };
  if (r.plantilla.catalogo) doc.catalogo = r.plantilla.catalogo;
  if (doc.tipo === 'licencia') {
    doc.lineas = [{ id: crypto.randomUUID(), categoria: 'Licencia', concepto: 'Licencia del panel', periodicidad: 'Puntual', cantidad: 1, precio: 0, descuento: 0, iva: 0 }];
    return { documento: doc, gastos: [] };
  }
  doc.mes = validarMes(mes, ahora);
  doc.lineas.push({ id: crypto.randomUUID(), categoria: 'Licencia', concepto: `Cuota mensual · ${textoMes(doc.mes)}`, periodicidad: 'Mensual', cantidad: 1, precio: r.plantilla.cuotaMensual, descuento: 0, iva: 0, productoId: ID_CUOTA_MENSUAL });
  const g = await gasto(db, { mes: doc.mes, ahora });
  const gastos = (g?.informe?.filas || []).map((f) => ({ proveedor: f.proveedor, nombre: f.nombre, categoria: f.categoria, importe: f.totalEur, origen: f.origen }));
  for (const f of gastos.filter((x) => x.importe > 0)) {
    doc.lineas.push({ id: crypto.randomUUID(), categoria: 'Servicio', concepto: f.categoria ? `${f.nombre} · ${f.categoria}` : f.nombre, periodicidad: 'Mensual', cantidad: 1, precio: redondear(f.importe), descuento: 0, iva: 0, proveedor: f.proveedor });
  }
  return { documento: doc, gastos };
}

const versionDistinta = (a, b) => b != null && a !== b && Date.parse(a) !== Date.parse(b);

// Guardar como borrador (se puede seguir editando) o emitir (pasa a la lista de emitidos con su número).
export async function guardarRecibo(db, { documento, emitir = false, borradorId = null, version = null, facturaId = null, versionFactura = null }) {
  const doc = validarRecibo(documento);
  if (borradorId != null && !/^[0-9a-f-]{36}$/i.test(String(borradorId))) throw new ErrorPeticion('Borrador no válido.');
  if (facturaId != null && !/^[0-9a-f-]{36}$/i.test(String(facturaId))) throw new ErrorPeticion('Recibo no válido.');
  if (borradorId) {
    const [b] = await db.rest(`oficiososia_borradores?id=${eq(borradorId)}&select=actualizado_en`);
    if (b && versionDistinta(b.actualizado_en, version)) throw new ErrorPeticion('Ese borrador ha cambiado mientras lo editabas. Recarga antes de guardar.', 409);
  }
  const ahoraIso = new Date().toISOString();
  if (!emitir) {
    const id = borradorId || crypto.randomUUID();
    const [fila] = await db.rest('oficiososia_borradores?on_conflict=id&select=id,numero,documento,factura_id,creado_en,actualizado_en', {
      method: 'POST', body: { id, numero: doc.numero, documento: doc, factura_id: facturaId, actualizado_en: ahoraIso }, prefer: 'resolution=merge-duplicates,return=representation',
    });
    return { recibo: resumenDoc(fila, 'borrador') };
  }
  const id = facturaId || crypto.randomUUID();
  if (facturaId) {
    const [f] = await db.rest(`oficiososia_facturas?id=${eq(facturaId)}&select=actualizado_en`);
    if (f && versionDistinta(f.actualizado_en, versionFactura)) throw new ErrorPeticion('Ese recibo ha cambiado mientras lo editabas. Recarga antes de emitir.', 409);
  }
  const repetido = await db.rest(`oficiososia_facturas?numero=${eq(doc.numero)}&select=id`);
  if (repetido.some((f) => f.id !== id)) throw new ErrorPeticion(`Ya hay un recibo emitido con el número ${doc.numero}.`, 409);
  const [fila] = await db.rest('oficiososia_facturas?on_conflict=id&select=id,numero,documento,creado_en,actualizado_en', {
    method: 'POST', body: { id, numero: doc.numero, documento: doc, actualizado_en: ahoraIso }, prefer: 'resolution=merge-duplicates,return=representation',
  });
  // Como su admin: el último documento guardado queda de plantilla (cliente, forma de pago, tarifas).
  await db.rest('oficiososia_facturacion_config?on_conflict=id', { method: 'POST', body: { id: true, documento: doc, actualizado_en: ahoraIso }, prefer: 'resolution=merge-duplicates,return=minimal' });
  if (borradorId) await db.rest(`oficiososia_borradores?id=${eq(borradorId)}`, { method: 'DELETE' });
  return { recibo: resumenDoc(fila, 'emitida') };
}

export async function borrarRecibo(db, { id, estado }) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) throw new ErrorPeticion('Falta el recibo.');
  if (estado === 'borrador') {
    await db.rest(`oficiososia_borradores?id=${eq(id)}`, { method: 'DELETE' });
  } else if (estado === 'emitida') {
    await db.rest(`oficiososia_borradores?factura_id=${eq(id)}`, { method: 'PATCH', body: { factura_id: null }, prefer: 'return=minimal' });
    await db.rest(`oficiososia_facturas?id=${eq(id)}`, { method: 'DELETE' });
  } else {
    throw new ErrorPeticion('Estado de recibo no válido.');
  }
  return { id, borrado: true };
}

// Las acciones de Control de gasto para /api/clientes: POST {accion, credenciales, …}.
export const ACCIONES_GASTO = {
  gasto: async (db, c) => ({ datos: await gasto(db, { mes: c.mes }) }),
  gastoIa: async (db, c) => ({ datos: await gastoIa(db, { desde: c.desde, hasta: c.hasta }) }),
  gastoServicio: async (db, c) => ({ servicio: await guardarServicio(db, c) }),
  gastoCosteMes: async (db, c) => ({ coste: await guardarCosteMes(db, c) }),
  gastoCambio: async (db, c) => guardarCambio(db, c),
  gastoConsumo: async (db, c) => actualizarConsumo(db, c),
  recibos: async (db) => ({ datos: await recibos(db) }),
  reciboNuevo: async (db, c) => nuevoRecibo(db, { tipo: c.tipo, mes: c.mes }),
  reciboGuardar: async (db, c) => guardarRecibo(db, c),
  reciboBorrar: async (db, c) => borrarRecibo(db, c),
};

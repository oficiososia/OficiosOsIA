// Gasto de la API de Claude de cada cuenta (organización de Claude Console), para la vista «APIs».
//
// Cada cuenta se configura en Vercel con tres variables (N = 1, 2, 3…):
//   CLAUDE_ADMIN_N_NOMBRE  nombre que se ve en el panel («OficiosOsIA», «Pablo»…)
//   CLAUDE_ADMIN_N_CLAVE   clave de administrador de esa organización (sk-ant-admin01-…)
//   CLAUDE_ADMIN_N_LIMITE  presupuesto del mes en dólares (opcional)
// La clave solo se usa aquí, en el servidor, y nunca vuelve al navegador. Con ella se lee la API
// de uso y coste de Anthropic (/v1/organizations/analytics/cost y /usage, en beta) y la lista de
// claves de API (para poner nombre a cada una): solo lectura.

import { ErrorPeticion } from './http.js';

const ANTHROPIC = 'https://api.anthropic.com/v1/organizations';
const CABECERAS_FIJAS = {
  'anthropic-version': '2023-06-01',
  'anthropic-beta': 'analytics-usage-cost-2026-08-24',
  'User-Agent': 'oficiososia-panel/1.0',
};
const MAX_CUENTAS = 9;
const MAX_PAGINAS = 20;
// Anthropic pide no consultar más de una vez por minuto; sus datos tardan horas en llegar.
const CACHE_MS = 5 * 60 * 1000;
const CLAVE_ADMIN = /^sk-ant-admin\d*-[A-Za-z0-9_-]{16,400}$/;
const SIN_MODELO = 'Otros (búsquedas web, código…)';
const SIN_CLAVE = 'Sin clave (Console, Claude Code…)';

export function cuentasConfiguradas(entorno = process.env) {
  const cuentas = [];
  for (let n = 1; n <= MAX_CUENTAS; n += 1) {
    const clave = (entorno[`CLAUDE_ADMIN_${n}_CLAVE`] || '').trim();
    const nombre = (entorno[`CLAUDE_ADMIN_${n}_NOMBRE`] || '').trim();
    if (!clave && !nombre) continue;
    const limite = Number(String(entorno[`CLAUDE_ADMIN_${n}_LIMITE`] || '').replace(',', '.'));
    cuentas.push({
      id: String(n),
      nombre: nombre || `Cuenta ${n}`,
      clave,
      limite: Number.isFinite(limite) && limite > 0 ? limite : null,
      claveValida: CLAVE_ADMIN.test(clave),
    });
  }
  return cuentas;
}

// Del día 1 del mes (UTC) hasta ahora.
export function rangoMes(ahora = new Date()) {
  const inicio = new Date(Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), 1));
  const fin = new Date(Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth() + 1, 1));
  return { inicio, fin, diasMes: Math.round((fin - inicio) / 86_400_000) };
}

function motivo(estado, datos) {
  const detalle = datos?.error?.message ? ` (${datos.error.message})` : '';
  if (estado === 401) return 'La clave no vale: genera una clave de administrador nueva en Claude Console y cámbiala en Vercel.';
  if (estado === 403) return `La clave no tiene permiso para leer el gasto: tiene que ser una clave de administrador (sk-ant-admin…) de la organización${detalle}.`;
  if (estado === 404) return `Anthropic no ofrece la API de gasto a esta organización${detalle}.`;
  if (estado === 429) return 'Anthropic pide esperar un poco antes de volver a consultar el gasto.';
  return `Anthropic no ha respondido bien (${estado})${detalle}.`;
}

const iso = (fecha) => fecha.toISOString().replace(/\.\d{3}Z$/, 'Z');

async function pedir(clave, ruta, parametros) {
  const url = new URL(`${ANTHROPIC}/${ruta}`);
  for (const [nombre, valor] of parametros) url.searchParams.append(nombre, valor);
  let respuesta;
  try {
    respuesta = await fetch(url, { headers: { ...CABECERAS_FIJAS, 'x-api-key': clave }, signal: AbortSignal.timeout(20_000) });
  } catch (error) {
    throw new ErrorPeticion(`No se ha podido hablar con Anthropic (${error.name === 'TimeoutError' ? 'tarda demasiado' : error.message}).`, 502);
  }
  const datos = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) throw new ErrorPeticion(motivo(respuesta.status, datos), 502);
  return datos;
}

// Analítica de uso o coste, siguiendo «next_page» mientras haya más.
async function analitica(clave, tipo, parametros) {
  const filas = [];
  let pagina = null;
  let refrescado = null;
  for (let i = 0; i < MAX_PAGINAS; i += 1) {
    const datos = await pedir(clave, `analytics/${tipo}`, pagina ? [...parametros, ['page', pagina]] : parametros);
    filas.push(...(Array.isArray(datos.data) ? datos.data : []));
    refrescado = datos.data_refreshed_at || refrescado;
    if (!datos.has_more || !datos.next_page) break;
    pagina = datos.next_page;
  }
  return { filas, refrescado };
}

// Nombre de cada clave de API de la organización. Si falla, el panel enseña solo el final del id.
async function nombresClaves(clave) {
  const nombres = new Map();
  try {
    let despues = null;
    for (let i = 0; i < 5; i += 1) {
      const datos = await pedir(clave, 'api_keys', [['limit', '100'], ...(despues ? [['after_id', despues]] : [])]);
      for (const k of datos.data || []) if (k?.id) nombres.set(k.id, { nombre: k.name || k.id, activa: k.status === 'active', pista: k.partial_key_hint || '' });
      if (!datos.has_more || !datos.last_id) break;
      despues = datos.last_id;
    }
  } catch (error) {
    if (!(error instanceof ErrorPeticion)) throw error;
  }
  return nombres;
}

async function leerCuenta(clave, inicio, ahora) {
  const rango = [['starting_at', iso(inicio)], ['ending_at', iso(ahora)], ['group_by[]', 'model'], ['group_by[]', 'api_key_id'], ['limit', '1000']];
  const [coste, uso, claves] = await Promise.all([
    // Por horas: con «1d» el final se redondea a medianoche y no saldría nada de hoy.
    analitica(clave, 'cost', [...rango, ['time_bucket_width', '1h'], ['order_by', 'time'], ['order', 'asc']]),
    analitica(clave, 'usage', rango),
    nombresClaves(clave),
  ]);
  return { coste: coste.filas, uso: uso.filas, claves, refrescado: coste.refrescado || uso.refrescado };
}

// Amounts vienen en céntimos de dólar como texto con decimales: «41280.000000» son 412,80 $.
const dolares = (texto) => (Number(texto) || 0) / 100;
const n = (v) => Number(v) || 0;

function acumular(mapa, clave, base) {
  if (!mapa.has(clave)) mapa.set(clave, { ...base, importe: 0, llamadas: 0, entrada: 0, cacheEscritura: 0, cacheLectura: 0, salida: 0 });
  return mapa.get(clave);
}

const porLlamada = (importe, llamadas) => (llamadas ? Math.round((importe / llamadas) * 10000) / 10000 : null);

// Junta las filas de coste (hora × modelo × clave) y de uso (modelo × clave) en el resumen del panel.
export function resumir(filasCoste, { limite, ahora = new Date(), filasUso = [], claves = new Map() } = {}) {
  const { inicio, diasMes } = rangoMes(ahora);
  const hoyIso = ahora.toISOString().slice(0, 10);
  const porDia = new Map();
  const porModelo = new Map();
  const porClave = new Map();
  const tokens = { entrada: 0, cacheEscritura: 0, cacheLectura: 0, salida: 0 };
  let total = 0;
  let llamadas = 0;
  let busquedasWeb = 0;
  for (const fila of filasCoste) {
    const importe = dolares(fila?.cost?.amount);
    const peticiones = n(fila?.cost?.requests);
    if (!importe && !peticiones) continue;
    total += importe;
    const dia = String(fila.starting_at || '').slice(0, 10);
    const d = porDia.get(dia) || { importe: 0, llamadas: 0 };
    d.importe += importe;
    d.llamadas += peticiones;
    porDia.set(dia, d);
    acumular(porModelo, fila.group?.model || SIN_MODELO, { modelo: fila.group?.model || SIN_MODELO }).importe += importe;
    const idClave = fila.group?.api_key_id || '';
    acumular(porClave, idClave, { id: idClave }).importe += importe;
  }
  for (const fila of filasUso) {
    const u = fila?.usage || {};
    const t = {
      llamadas: n(u.requests),
      entrada: n(u.uncached_input_tokens),
      cacheEscritura: n(u.cache_creation?.ephemeral_5m_input_tokens) + n(u.cache_creation?.ephemeral_1h_input_tokens),
      cacheLectura: n(u.cache_read_input_tokens),
      salida: n(u.output_tokens),
    };
    busquedasWeb += n(u.server_tool_use?.web_search_requests);
    llamadas += t.llamadas;
    for (const k of ['entrada', 'cacheEscritura', 'cacheLectura', 'salida']) tokens[k] += t[k];
    const modelo = fila.group?.model || SIN_MODELO;
    const idClave = fila.group?.api_key_id || '';
    for (const destino of [acumular(porModelo, modelo, { modelo }), acumular(porClave, idClave, { id: idClave })]) {
      for (const k of Object.keys(t)) destino[k] += t[k];
    }
  }
  const hoy = ahora.getUTCDate();
  const dias = [];
  for (let d = 1; d <= hoy; d += 1) {
    const fecha = new Date(inicio.getTime() + (d - 1) * 86_400_000).toISOString().slice(0, 10);
    const dia = porDia.get(fecha) || { importe: 0, llamadas: 0 };
    dias.push({ fecha, importe: redondear(dia.importe), llamadas: dia.llamadas });
  }
  // Previsión a fin de mes con el ritmo de los días transcurridos (el de hoy cuenta a medias).
  const transcurridos = Math.max(hoy - 1 + (ahora.getUTCHours() + ahora.getUTCMinutes() / 60) / 24, 0.5);
  const prevision = (total / transcurridos) * diasMes;
  const porcentaje = limite ? (total / limite) * 100 : null;
  let estado = 'ok';
  if (limite && total >= limite) estado = 'superado';
  else if (limite && (porcentaje >= 80 || prevision > limite)) estado = 'aviso';
  const fila = (f) => ({ ...f, importe: redondear(f.importe), porLlamada: porLlamada(f.importe, f.llamadas) });
  return {
    total: redondear(total),
    hoy: redondear(porDia.get(hoyIso)?.importe || 0),
    prevision: redondear(prevision),
    mediaDiaria: redondear(total / transcurridos),
    limite,
    porcentaje: porcentaje === null ? null : Math.round(porcentaje),
    estado,
    llamadas,
    porLlamada: porLlamada(total, llamadas),
    tokens: { ...tokens, total: tokens.entrada + tokens.cacheEscritura + tokens.cacheLectura + tokens.salida },
    busquedasWeb,
    dias,
    modelos: [...porModelo.values()].map(fila).sort((a, b) => b.importe - a.importe || b.llamadas - a.llamadas),
    claves: [...porClave.values()].map((c) => {
      const info = claves.get(c.id);
      return fila({ ...c, nombre: c.id ? info?.nombre || `Clave …${c.id.slice(-6)}` : SIN_CLAVE, pista: info?.pista || '', activa: info ? info.activa : null });
    }).sort((a, b) => b.importe - a.importe || b.llamadas - a.llamadas),
  };
}

const redondear = (n) => Math.round(n * 100) / 100;

const cache = new Map();

export async function gastoCuenta(cuenta, { ahora = new Date(), forzar = false } = {}) {
  const base = { id: cuenta.id, nombre: cuenta.nombre, limite: cuenta.limite };
  if (!cuenta.clave) return { ...base, error: `Falta CLAUDE_ADMIN_${cuenta.id}_CLAVE en Vercel.` };
  if (!cuenta.claveValida) return { ...base, error: `CLAUDE_ADMIN_${cuenta.id}_CLAVE no es una clave de administrador (empieza por sk-ant-admin).` };
  const guardado = cache.get(cuenta.id);
  if (!forzar && guardado && guardado.clave === cuenta.clave && ahora - guardado.cuando < CACHE_MS) return guardado.resultado;
  const { inicio } = rangoMes(ahora);
  try {
    // En la primera hora del mes aún no hay ningún tramo cerrado que pedir.
    const leido = ahora - inicio < 3_600_000 ? { coste: [], uso: [], claves: new Map(), refrescado: null } : await leerCuenta(cuenta.clave, inicio, ahora);
    const resumen = resumir(leido.coste, { limite: cuenta.limite, ahora, filasUso: leido.uso, claves: leido.claves });
    const resultado = { ...base, ...resumen, actualizado: leido.refrescado, consultado: ahora.toISOString() };
    cache.set(cuenta.id, { clave: cuenta.clave, cuando: ahora, resultado });
    return resultado;
  } catch (error) {
    if (error instanceof ErrorPeticion) return { ...base, error: error.message };
    throw error;
  }
}

export function vaciarCache() {
  cache.clear();
}

// Gasto de la API de Claude de cada cuenta (organización de Claude Console), para la vista «APIs».
//
// Cada cuenta se configura en Vercel con tres variables (N = 1, 2, 3…):
//   CLAUDE_ADMIN_N_NOMBRE  nombre que se ve en el panel («OficiosOsIA», «Pablo»…)
//   CLAUDE_ADMIN_N_CLAVE   clave de administrador de esa organización (sk-ant-admin01-…)
//   CLAUDE_ADMIN_N_LIMITE  presupuesto del mes en dólares (opcional)
// La clave solo se usa aquí, en el servidor, y nunca vuelve al navegador. Con ella se lee la API
// de uso y coste de Anthropic (GET /v1/organizations/analytics/cost, en beta): solo lectura.

import { ErrorPeticion } from './http.js';

const BASE = 'https://api.anthropic.com/v1/organizations/analytics/cost';
const CABECERAS_FIJAS = {
  'anthropic-version': '2023-06-01',
  'anthropic-beta': 'analytics-usage-cost-2026-08-24',
  'User-Agent': 'oficiososia-panel/1.0',
};
const MAX_CUENTAS = 9;
const MAX_PAGINAS = 10;
// Anthropic pide no consultar más de una vez por minuto; sus datos tardan horas en llegar.
const CACHE_MS = 5 * 60 * 1000;
const CLAVE_ADMIN = /^sk-ant-admin\d*-[A-Za-z0-9_-]{16,400}$/;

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

// Amounts vienen en céntimos de dólar como texto con decimales: «41280.000000» son 412,80 $.
const dolares = (texto) => (Number(texto) || 0) / 100;

async function filasCoste(clave, inicio, fin) {
  const filas = [];
  let pagina = null;
  let refrescado = null;
  for (let i = 0; i < MAX_PAGINAS; i += 1) {
    const url = new URL(BASE);
    url.searchParams.set('starting_at', inicio.toISOString().replace(/\.\d{3}Z$/, 'Z'));
    url.searchParams.set('ending_at', fin.toISOString().replace(/\.\d{3}Z$/, 'Z'));
    // Por horas: con «1d» el final se redondea a medianoche y no saldría nada de hoy.
    url.searchParams.set('time_bucket_width', '1h');
    url.searchParams.append('group_by[]', 'model');
    url.searchParams.set('order_by', 'time');
    url.searchParams.set('order', 'asc');
    url.searchParams.set('limit', '1000');
    if (pagina) url.searchParams.set('page', pagina);
    let respuesta;
    try {
      respuesta = await fetch(url, { headers: { ...CABECERAS_FIJAS, 'x-api-key': clave }, signal: AbortSignal.timeout(20_000) });
    } catch (error) {
      throw new ErrorPeticion(`No se ha podido hablar con Anthropic (${error.name === 'TimeoutError' ? 'tarda demasiado' : error.message}).`, 502);
    }
    const datos = await respuesta.json().catch(() => ({}));
    if (!respuesta.ok) throw new ErrorPeticion(motivo(respuesta.status, datos), 502);
    filas.push(...(Array.isArray(datos.data) ? datos.data : []));
    refrescado = datos.data_refreshed_at || refrescado;
    if (!datos.has_more || !datos.next_page) break;
    pagina = datos.next_page;
  }
  return { filas, refrescado };
}

// Junta las filas (un día × un modelo) en el resumen que pinta el panel.
export function resumir(filas, { limite, ahora = new Date() } = {}) {
  const { inicio, diasMes } = rangoMes(ahora);
  const porDia = new Map();
  const porModelo = new Map();
  let total = 0;
  for (const fila of filas) {
    const importe = dolares(fila?.cost?.amount);
    if (!importe) continue;
    total += importe;
    const dia = String(fila.starting_at || '').slice(0, 10);
    porDia.set(dia, (porDia.get(dia) || 0) + importe);
    const modelo = fila.group?.model || 'Otros (herramientas, sesiones…)';
    porModelo.set(modelo, (porModelo.get(modelo) || 0) + importe);
  }
  const hoy = ahora.getUTCDate();
  const dias = [];
  for (let d = 1; d <= hoy; d += 1) {
    const fecha = new Date(inicio.getTime() + (d - 1) * 86_400_000).toISOString().slice(0, 10);
    dias.push({ fecha, importe: redondear(porDia.get(fecha) || 0) });
  }
  // Previsión a fin de mes con el ritmo de los días transcurridos (el de hoy cuenta a medias).
  const transcurridos = Math.max(hoy - 1 + (ahora.getUTCHours() + ahora.getUTCMinutes() / 60) / 24, 0.5);
  const prevision = (total / transcurridos) * diasMes;
  const porcentaje = limite ? (total / limite) * 100 : null;
  let estado = 'ok';
  if (limite && total >= limite) estado = 'superado';
  else if (limite && (porcentaje >= 80 || prevision > limite)) estado = 'aviso';
  return {
    total: redondear(total),
    prevision: redondear(prevision),
    limite,
    porcentaje: porcentaje === null ? null : Math.round(porcentaje),
    estado,
    dias,
    modelos: [...porModelo].map(([modelo, importe]) => ({ modelo, importe: redondear(importe) })).sort((a, b) => b.importe - a.importe),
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
    const { filas, refrescado } = ahora - inicio < 3_600_000 ? { filas: [], refrescado: null } : await filasCoste(cuenta.clave, inicio, ahora);
    const resultado = { ...base, ...resumir(filas, { limite: cuenta.limite, ahora }), actualizado: refrescado, consultado: ahora.toISOString() };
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

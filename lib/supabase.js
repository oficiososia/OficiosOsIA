// Cliente mínimo de la API REST de Supabase (PostgREST) para el espacio propio del panel.
// Entra con la clave secreta, solo desde las funciones de Vercel: nunca llega al navegador.
import { ErrorConfiguracion } from './http.js';

export class ErrorBase extends Error {
  constructor(estado, mensaje) {
    super(`La base de datos respondió ${estado}: ${mensaje}`);
    this.estado = estado;
  }
}

function configuracion() {
  const url = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const clave = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !clave) {
    throw new ErrorConfiguracion('Faltan SUPABASE_URL y SUPABASE_SECRET_KEY en Vercel: el espacio no puede guardar nada.');
  }
  return { url, clave };
}

// Las claves nuevas (sb_secret_…) no son JWT: van solo en «apikey». Las antiguas (service_role)
// son JWT y van también en Authorization.
export function cabeceras(clave) {
  const h = { apikey: clave, 'Content-Type': 'application/json' };
  if (clave.startsWith('eyJ')) h.Authorization = `Bearer ${clave}`;
  return h;
}

export async function rest(ruta, { method = 'GET', body, prefer } = {}) {
  const { url, clave } = configuracion();
  const h = cabeceras(clave);
  if (prefer) h.Prefer = prefer;
  const respuesta = await fetch(`${url}/rest/v1/${ruta}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const textoRespuesta = await respuesta.text();
  let datos = null;
  try { datos = textoRespuesta ? JSON.parse(textoRespuesta) : null; } catch { datos = textoRespuesta; }
  if (!respuesta.ok) throw new ErrorBase(respuesta.status, datos?.message || respuesta.statusText);
  return datos;
}

// Para filtros de PostgREST: «eq.<valor>» con el valor escapado.
export const eq = (valor) => `eq.${encodeURIComponent(valor)}`;

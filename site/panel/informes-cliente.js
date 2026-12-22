// Clientes › Informes de un cliente: los informes de su Super Admin, con su propio código empaquetado
// en site/panel/informes/<paquete>/ (scripts/informes.mjs). Las lecturas de su base de datos pasan
// por /api/clientes {accion: 'proxy'} con las credenciales de su .env (lib/informes.js).
import { normalizar } from './util.js';

// Qué paquete es cada cliente: por el prefijo del .env, su nombre o su repositorio.
const PAQUETES = [
  ['casatomas', /casa ?tomas/],
  ['cristaleriabv', /cristaleria/],
];

export function paqueteDe(cliente) {
  if (!cliente) return null;
  const textos = [cliente.prefijo, cliente.nombre, cliente.credenciales?.GITHUB_REPO].map((t) => normalizar(t).replace(/[_-]+/g, ' '));
  return PAQUETES.find(([, patron]) => textos.some((t) => patron.test(t)))?.[0] || null;
}

let desmontar = null;
let estilos = false;

function cargarEstilos() {
  if (estilos) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'panel/informes/informes.css';
  document.head.append(link);
  estilos = true;
}

export function desmontarInformes() {
  try { desmontar?.(); } finally { desmontar = null; }
}

// Pinta los informes de un cliente en `contenedor`. Devuelve false si el panel no tiene su paquete.
export async function pintarInformes(contenedor, cliente, { inicial = null, alElegir, vigente = () => true } = {}) {
  desmontarInformes();
  const paquete = paqueteDe(cliente);
  if (!paquete) return false;
  const url = String(cliente.credenciales?.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/i.test(url)) throw new Error('Falta SUPABASE_URL de este cliente en tu .env.');
  cargarEstilos();
  const modulo = await import(`./informes/${paquete}/informes.js`);
  if (!vigente()) return true;
  const raiz = document.createElement('div');
  raiz.className = 'inf-raiz';
  contenedor.replaceChildren(raiz);
  desmontar = modulo.montar(raiz, { credenciales: cliente.credenciales, url }, { cliente: cliente.nombre, inicial, alElegir });
  return true;
}

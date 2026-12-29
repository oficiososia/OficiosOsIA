// El .env de clientes cargado en esta pestaña, compartido por todas las vistas del panel (Clientes,
// Paneles, Superadmin…). Se lee en el navegador y vive en la memoria de la pestaña: al recargar o
// cerrar se olvida. Si se quiere, env-cifrado.js lo guarda cifrado con una contraseña para abrirlo
// en cualquier dispositivo. Cada petición al servidor lleva solo las
// credenciales del cliente con el que se trabaja: `{ credenciales: clienteEnv(prefijo).credenciales }`.
import { leerEnv } from './env.js';

const TAMANO_MAXIMO = 512 * 1024;
let estado = { clientes: [], ignoradas: [], archivo: '' };
const oyentes = new Set();

// [{ prefijo, nombre, credenciales, variables, datos: { web, adminUrl, oficina } }]
export const clientesEnv = () => estado.clientes;
export const clienteEnv = (prefijo) => estado.clientes.find((c) => c.prefijo === prefijo) || null;
export const envCargado = () => estado.clientes.length > 0;
export const archivoEnv = () => estado.archivo;
export const ignoradasEnv = () => estado.ignoradas;

// Avisa cada vez que se carga u olvida el .env. Devuelve la función para dejar de escuchar.
export function alCambiarEnv(fn) {
  oyentes.add(fn);
  return () => oyentes.delete(fn);
}
const avisar = () => oyentes.forEach((fn) => { try { fn(estado); } catch (error) { console.error(error); } });

export function cargarEnv(texto, archivo = '.env') {
  const { clientes, ignoradas } = leerEnv(texto);
  estado = { clientes, ignoradas, archivo };
  avisar();
  return estado;
}

export function olvidarEnv() {
  estado = { clientes: [], ignoradas: [], archivo: '' };
  avisar();
}

// Avisa cuando se carga un archivo (no al abrir el guardado), con su texto: { texto, archivo }.
let alLeer = null;
export function alLeerArchivoEnv(fn) { alLeer = fn; }

export async function cargarArchivoEnv(file) {
  if (!file) return null;
  if (file.size > TAMANO_MAXIMO) throw new Error('Ese archivo es demasiado grande para ser un .env.');
  const texto = await file.text();
  const cargado = cargarEnv(texto, file.name);
  if (cargado.clientes.length) alLeer?.({ texto, archivo: file.name });
  return cargado;
}

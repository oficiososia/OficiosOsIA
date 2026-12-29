// El .env de clientes de quien está en el panel, para que salga cargado al iniciar sesión. En la base
// solo hay texto cifrado (AES-256-GCM): la clave sale de un secreto que vive en Vercel, así que una
// copia de la base de datos no basta para leerlo. Cada uno ve y toca solo el suyo (el de la sesión).
import { ErrorPeticion, json, leerJson, rutaPanel } from '../http.js';
import { secretoSesion } from '../sesion.js';
import { ErrorBase, eq, rest } from '../supabase.js';
import { leerEnv } from '../../site/panel/env.js';

const MAX_TEXTO = 512 * 1024;
const codificador = new TextEncoder();

// CONEXIONES_SECRETO si está; si no, el mismo secreto que firma las sesiones. Al leer se prueban los
// dos, para que añadir CONEXIONES_SECRETO más tarde no deje ilegible lo ya guardado.
const secretos = () => [...new Set([process.env.CONEXIONES_SECRETO, secretoSesion()].filter(Boolean))];

async function claveDe(secreto, sal) {
  const base = await crypto.subtle.importKey('raw', codificador.encode(secreto), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: sal, info: codificador.encode('oficiososia:credenciales-env') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const asociado = (usuario) => codificador.encode(`credenciales-env:${usuario}`);
const b64 = (bytes) => Buffer.from(bytes).toString('base64url');

export async function cifrarTexto(texto, usuario) {
  const sal = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const datos = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: asociado(usuario) }, await claveDe(secretos()[0], sal), codificador.encode(texto));
  return { v: 1, modo: 'servidor', sal: b64(sal), iv: b64(iv), datos: b64(datos) };
}

// El texto, o null si no se puede leer (otro secreto, otra persona o el formato antiguo con contraseña).
export async function descifrarTexto(sobre, usuario) {
  if (sobre?.modo !== 'servidor') return null;
  const de = (campo) => Buffer.from(sobre[campo], 'base64url');
  for (const secreto of secretos()) {
    try {
      return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: de('iv'), additionalData: asociado(usuario) }, await claveDe(secreto, de('sal')), de('datos')));
    } catch { /* con el siguiente secreto */ }
  }
  return null;
}

// Mientras no se pegue sql/credenciales.sql, la tabla no existe.
const sinTabla = (error) => error instanceof ErrorBase && error.estado === 404;

export default rutaPanel({
  async GET(_request, { usuario }) {
    try {
      const [fila] = await rest(`credenciales_env?usuario=${eq(usuario)}&select=sobre,editada_en`);
      const texto = fila ? await descifrarTexto(fila.sobre, usuario) : null;
      return json({ texto, guardado: texto === null ? null : fila.editada_en });
    } catch (error) {
      if (sinTabla(error)) return json({ texto: null, guardado: null });
      throw error;
    }
  },

  async PUT(request, { usuario }) {
    const { texto } = await leerJson(request);
    if (typeof texto !== 'string' || !texto.trim()) throw new ErrorPeticion('Falta el .env.');
    if (codificador.encode(texto).length > MAX_TEXTO) throw new ErrorPeticion('Ese archivo es demasiado grande para ser un .env.');
    if (!leerEnv(texto).clientes.length) throw new ErrorPeticion('En ese .env no hay ningún cliente (líneas CLIENTE__CLAVE=valor).');
    try {
      const [fila] = await rest('credenciales_env?on_conflict=usuario', {
        method: 'POST', body: { usuario, sobre: await cifrarTexto(texto, usuario), editada_en: new Date().toISOString() }, prefer: 'resolution=merge-duplicates,return=representation',
      });
      return json({ guardado: fila.editada_en });
    } catch (error) {
      if (sinTabla(error)) throw new ErrorPeticion('falta crear su tabla, pega sql/credenciales.sql en el SQL Editor de Supabase.', 409);
      throw error;
    }
  },

  async DELETE(_request, { usuario }) {
    try {
      const borradas = await rest(`credenciales_env?usuario=${eq(usuario)}`, { method: 'DELETE', prefer: 'return=representation' });
      return json({ borrado: Boolean(borradas?.length) });
    } catch (error) {
      if (sinTabla(error)) return json({ borrado: false });
      throw error;
    }
  },
});

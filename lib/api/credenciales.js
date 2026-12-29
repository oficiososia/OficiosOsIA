// El .env de clientes de quien está en el panel, cifrado en su navegador (site/panel/env-cifrado.js),
// para abrirlo desde cualquier dispositivo. Aquí solo se guarda y se devuelve el sobre: la contraseña
// no llega nunca al servidor. Cada uno ve y toca solo el suyo (el de la sesión).
import { ErrorPeticion, json, leerJson, rutaPanel } from '../http.js';
import { ErrorBase, eq, rest } from '../supabase.js';

const B64 = /^[A-Za-z0-9_-]+$/;
const MAX_DATOS = 1_000_000; // un .env de 512 KB cifrado, con margen
const ITERACIONES = 600_000;

// Solo pasan los campos del sobre, con su forma: nada en claro puede colarse por aquí.
export function validarSobre(sobre) {
  const b64 = (v, min, max) => typeof v === 'string' && v.length >= min && v.length <= max && B64.test(v);
  if (!sobre || typeof sobre !== 'object' || sobre.v !== 1) throw new ErrorPeticion('Falta el .env cifrado.');
  if (!Number.isInteger(sobre.iter) || sobre.iter < ITERACIONES || sobre.iter > 10_000_000) throw new ErrorPeticion('El cifrado no es válido.');
  if (!b64(sobre.sal, 22, 22) || !b64(sobre.iv, 16, 16) || !b64(sobre.datos, 22, MAX_DATOS)) throw new ErrorPeticion('El cifrado no es válido.');
  return { v: 1, iter: sobre.iter, sal: sobre.sal, iv: sobre.iv, datos: sobre.datos };
}

// Mientras no se pegue sql/credenciales.sql, la tabla no existe.
const sinTabla = (error) => error instanceof ErrorBase && error.estado === 404;
async function conTabla(hacer) {
  try {
    return await hacer();
  } catch (error) {
    if (sinTabla(error)) throw new ErrorPeticion('Falta crear su tabla: pega sql/credenciales.sql en el SQL Editor de Supabase.', 409);
    throw error;
  }
}

export default rutaPanel({
  async GET(_request, { usuario }) {
    try {
      const [fila] = await rest(`credenciales_env?usuario=${eq(usuario)}&select=sobre,editada_en`);
      return json({ usuario, disponible: true, sobre: fila?.sobre || null, guardado: fila?.editada_en || null });
    } catch (error) {
      if (sinTabla(error)) return json({ usuario, disponible: false, sobre: null, guardado: null });
      throw error;
    }
  },

  async PUT(request, { usuario }) {
    const sobre = validarSobre((await leerJson(request)).sobre);
    const [fila] = await conTabla(() => rest('credenciales_env?on_conflict=usuario', {
      method: 'POST', body: { usuario, sobre, editada_en: new Date().toISOString() }, prefer: 'resolution=merge-duplicates,return=representation',
    }));
    return json({ guardado: fila.editada_en });
  },

  async DELETE(_request, { usuario }) {
    const borradas = await conTabla(() => rest(`credenciales_env?usuario=${eq(usuario)}`, { method: 'DELETE', prefer: 'return=representation' }));
    return json({ borrado: Boolean(borradas?.length) });
  },
});

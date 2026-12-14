// Comentarios de las páginas y filas del espacio (issues incluidos).
import { ErrorPeticion, json, leerJson, rutaPanel } from '../lib/http.js';
import { esId } from '../lib/espacio.js';
import { eq, rest } from '../lib/supabase.js';

export const MAXIMO = 5000;

export default rutaPanel({
  async POST(request, { usuario }) {
    const { pagina, texto } = await leerJson(request);
    if (!esId(pagina)) throw new ErrorPeticion('Página no válida.');
    if (typeof texto !== 'string' || !texto.trim()) throw new ErrorPeticion('Escribe un comentario.');
    if (texto.length > MAXIMO) throw new ErrorPeticion(`El comentario es demasiado largo (máximo ${MAXIMO} caracteres).`);
    const [comentario] = await rest('espacio_comentarios', { method: 'POST', body: { pagina_id: pagina, autor: usuario, texto: texto.trim() }, prefer: 'return=representation' });
    return json({ comentario }, 201);
  },

  // Cada uno borra solo sus comentarios.
  async DELETE(request, { usuario }) {
    const id = new URL(request.url).searchParams.get('id');
    if (!esId(id)) throw new ErrorPeticion('Comentario no válido.');
    const borrados = await rest(`espacio_comentarios?id=${eq(id)}&autor=${eq(usuario)}`, { method: 'DELETE', prefer: 'return=representation' });
    if (!borrados?.length) throw new ErrorPeticion('Solo puedes borrar tus comentarios.', 403);
    return json({ borrado: id });
  },
});

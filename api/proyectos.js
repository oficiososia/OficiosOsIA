// Crear y editar proyectos (las oficinas) desde el panel: nombre, clave de las tareas,
// repositorio, color, logo y orden. El equipo se guarda aparte (api/equipos.js).
import { json, leerJson, rutaPanel } from '../lib/http.js';
import { guardarProyecto } from '../lib/datos.js';

export default rutaPanel({
  async POST(request) {
    const { id, ...resto } = await leerJson(request);
    return json({ proyecto: await guardarProyecto(resto) }, 201);
  },

  async PATCH(request) {
    const entrada = await leerJson(request);
    if (!entrada.id) return json({ error: 'Falta el proyecto.' }, 400);
    return json({ proyecto: await guardarProyecto(entrada) });
  },
});

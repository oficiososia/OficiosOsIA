// Tareas: la ficha de cada tarea, crearlas, editarlas y comentarlas desde el panel.
// GET ?id=…           ficha entera (campos, descripción, subtareas, comentarios y registro de entregas)
// POST {tarea}        crea una tarea (o una subtarea con padre_id)
// POST {id, comentario} comenta una tarea
// PATCH {id, cambios} cambia solo los campos que llegan
// DELETE ?comentario=… borra un comentario propio
import { ErrorPeticion, json, leerJson, rutaPanel } from '../lib/http.js';
import { AREAS, ESTADOS, FASES, PRIORIDADES, TIPOS, actualizarTarea, borrarComentarioTarea, comentarTarea, crearTarea, fichaTarea, leerProyectos } from '../lib/datos.js';

export const OPCIONES = { estados: ESTADOS, fases: FASES, prioridades: PRIORIDADES, tipos: TIPOS, areas: AREAS };

export default rutaPanel({
  async GET(request) {
    const id = new URL(request.url).searchParams.get('id');
    if (!id) throw new ErrorPeticion('Falta la tarea.');
    const [ficha, proyectos] = await Promise.all([fichaTarea(id), leerProyectos().catch(() => [])]);
    return json({ ...ficha, proyectos: proyectos.map((p) => ({ nombre: p.nombre, clave: p.clave })), opciones: OPCIONES });
  },

  async POST(request, { usuario }) {
    const cuerpo = await leerJson(request);
    if ('comentario' in cuerpo) {
      const comentario = await comentarTarea(cuerpo.id, usuario, cuerpo.comentario);
      return json({ comentario }, 201);
    }
    const tarea = await crearTarea(cuerpo.tarea, usuario);
    return json({ tarea }, 201);
  },

  async PATCH(request) {
    const { id, cambios } = await leerJson(request);
    const tarea = await actualizarTarea(id, cambios);
    return json({ tarea });
  },

  async DELETE(request, { usuario }) {
    const id = new URL(request.url).searchParams.get('comentario');
    await borrarComentarioTarea(id, usuario);
    return json({ borrado: id });
  },
});

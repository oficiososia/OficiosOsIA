// Copia única de Notion a la base de datos del panel (ver lib/migrar.js). Solo funciona mientras
// NOTION_TOKEN siga en Vercel: después de copiar, se quita y el botón desaparece.
import { ErrorPeticion, json, leerJson, rutaPanel } from '../lib/http.js';
import { PASOS, migrar, recuento } from '../lib/migrar.js';

export default rutaPanel({
  async GET() {
    const disponible = Boolean(process.env.NOTION_TOKEN);
    return json({ disponible, pasos: PASOS, recuento: disponible ? await recuento() : null });
  },

  async POST(request) {
    if (!process.env.NOTION_TOKEN) throw new ErrorPeticion('Falta NOTION_TOKEN en Vercel: no hay nada que copiar.', 409);
    const { paso, desde = 0 } = await leerJson(request);
    if (!PASOS.includes(paso)) throw new ErrorPeticion('Paso desconocido.');
    if (!Number.isInteger(desde) || desde < 0) throw new ErrorPeticion('Posición no válida.');
    return json(await migrar(paso, desde));
  },
});

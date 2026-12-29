// Lo que gastan OficiosOsIA y Nexo (lib/gastos-propios.js). Cada cambio devuelve todo ya actualizado.
import { apuntar, borrar, darDeBaja, leerPropios } from '../gastos-propios.js';
import { json, leerJson, rutaPanel } from '../http.js';

export default rutaPanel({
  GET: async () => json(await leerPropios()),
  async POST(request, { usuario }) {
    await apuntar(await leerJson(request), usuario);
    return json(await leerPropios());
  },
  async PATCH(request) {
    await darDeBaja((await leerJson(request)).id);
    return json(await leerPropios());
  },
  async DELETE(request) {
    await borrar((await leerJson(request)).id);
    return json(await leerPropios());
  },
});
